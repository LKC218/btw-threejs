import * as T from 'three'
import type { ArtZone } from './corridor.ts'

// Each streamed layer owns two stationary probes. Half extents follow the
// room axes (the second corridor and its side room are rotated by 30 degrees).
const rooms = {
  'transition-01': [
    [34.5, 14.15, 180.3, 5.7, 1.65, 1.72],
    [43.8, 14.15, 180.3, 5.7, 1.65, 1.72],
  ],
  shaft: [
    [54.3, 14.12, 180.4, 6, 3.5, 7],
    [55.1, -14.3, 176.35, 7, 3.5, 6],
  ],
  'corridor-02': [
    [66.75, -14.35, 165.6, 2.65, 1.65, 13],
    [60.4, -14.35, 163.87, 2.48, 1.65, 3.8],
  ],
} as const

export type BakedProbe = {
  map: number
  center: number[]
  half: number[]
  gain: number
  blend: number
}

export function probeUniforms(probes: BakedProbe[], images: T.Texture[]) {
  if (probes.length !== 3) throw Error('Unexpected reflection probe layout')
  return {
    probeCenters: {
      value: probes.map((p) => new T.Vector4(p.center[0], p.center[1], p.center[2], p.gain)),
    },
    probeBoxes: {
      value: probes.map((p) => new T.Vector4(p.half[0], p.half[1], p.half[2], p.blend)),
    },
    skyA: { value: images[probes[0].map] },
    skyB: { value: images[probes[1].map] },
    skyC: { value: images[probes[2].map] },
  }
}

export function createReflections(zone: ArtZone, lite: boolean) {
  const size = lite ? 64 : 128
  const probes = rooms[zone].map(([x, y, z, w, h, d]) => {
    const target = new T.WebGLCubeRenderTarget(size, {
      colorSpace: T.SRGBColorSpace,
      generateMipmaps: true,
      minFilter: T.LinearMipmapLinearFilter,
    })
    const camera = new T.CubeCamera(0.045, 56, target)
    camera.position.set(x, y, z)
    return { target, camera, half: new T.Vector3(w, h, d) }
  })
  const [a, b] = probes
  const uniforms = {
    roomA: { value: null as T.CubeTexture | null },
    roomB: { value: null as T.CubeTexture | null },
    centerA: { value: a.camera.position },
    centerB: { value: b.camera.position },
    halfA: { value: a.half },
    halfB: { value: b.half },
    maxLod: { value: Math.log2(size) },
    reflecting: { value: false },
  }
  return {
    uniforms,
    // Include the full mip chains, matching the art layer's RGBA8 estimate.
    bytes: ((probes.length * 6 * (size * size * 4 - 1)) / 3) * 4,
    async capture(
      renderer: T.WebGLRenderer,
      scene: T.Scene,
      signal: AbortSignal,
      background: boolean,
    ) {
      // In direct-to-screen modes the layer was precompiled for sRGB output.
      // Prewarm the linear probe variant too, restoring the screen before yielding.
      if (!renderer.getRenderTarget()) {
        let ready
        renderer.setRenderTarget(a.target)
        try {
          ready = renderer.compileAsync(scene, new T.Camera())
        } finally {
          renderer.setRenderTarget(null)
        }
        await ready
        signal.throwIfAborted()
      }
      // Leave both sampler uniforms empty until all faces have been drawn.
      // This also prevents feedback and makes the captures independent of order.
      for (const { camera, target } of probes) {
        if (!background) {
          signal.throwIfAborted()
          camera.update(renderer, scene)
          continue
        }
        if (camera.parent === null) camera.updateMatrixWorld()
        if (camera.coordinateSystem !== renderer.coordinateSystem) {
          camera.coordinateSystem = renderer.coordinateSystem
          camera.updateCoordinateSystem()
        }
        const faces = camera.children as T.PerspectiveCamera[]
        for (let face = 0; face < 6; face++) {
          if (face % 2 === 0) {
            await new Promise(requestAnimationFrame)
            signal.throwIfAborted()
          }
          const previous = renderer.getRenderTarget()
          const activeFace = renderer.getActiveCubeFace()
          const activeMip = renderer.getActiveMipmapLevel()
          const xr = renderer.xr.enabled
          renderer.xr.enabled = false
          target.texture.generateMipmaps = face === 5
          try {
            renderer.setRenderTarget(target, face, 0)
            renderer.render(scene, faces[face])
          } finally {
            target.texture.generateMipmaps = true
            renderer.setRenderTarget(previous, activeFace, activeMip)
            renderer.xr.enabled = xr
          }
        }
        target.texture.needsPMREMUpdate = true
      }
      uniforms.roomA.value = a.target.texture
      uniforms.roomB.value = b.target.texture
      uniforms.reflecting.value = true
    },
    dispose() {
      for (const { target } of probes) target.dispose()
    },
  }
}

export const reflectionShader = `
  uniform samplerCube roomA, roomB;
  uniform vec3 centerA, centerB, halfA, halfB;
  uniform float maxLod;
  uniform bool reflecting;

  #if HALL || SHAFT
    const mat3 toRoom = mat3(1.);
  #else
    const mat3 toRoom = mat3(.8660254,0.,-.5, 0.,1.,0., .5,0.,.8660254);
  #endif

  // Intersect the reflected ray with a local room box. Clamp the start for
  // geometry outside the proxy, e.g. an inset panel or the round stairwell.
  vec3 projected(vec3 offset, vec3 extent, vec3 ray) {
    vec3 p = clamp(offset, -extent+.015, extent-.015);
    vec3 t = (extent - sign(ray)*p) / max(abs(ray), vec3(.00001));
    return transpose(toRoom) * (p + ray * min(t.x,min(t.y,t.z)));
  }
  #if BAKED_PROBES
    uniform sampler2D skyA,skyB,skyC;
    uniform vec4 probeCenters[3], probeBoxes[3];
    float influence(vec3 p, vec4 center, vec4 box) {
      vec3 margin = box.xyz - abs(p - center.xyz);
      float edge = min(margin.x,min(margin.y,margin.z));
      return smoothstep(-.15,max(box.w,.05),edge)*center.w;
    }
    vec3 bakedSpecular(vec3 point,vec3 ray,float lod,vec3 local) {
      vec3 w = vec3(influence(point,probeCenters[0],probeBoxes[0]),
                    influence(point,probeCenters[1],probeBoxes[1]),
                    influence(point,probeCenters[2],probeBoxes[2]));
      float total = dot(w,vec3(1.));
      if (total < .001) return local;
      // Source probes have box projection disabled. Box bounds control
      // blending only. Horizontal repeat keeps the longitude seam closed.
      vec2 uv = vec2(.5 + atan(ray.z,ray.x)*.15915494, .5 - asin(clamp(ray.y,-1.,1.))*.31830989);
      vec3 sum = vec3(0.);
      if (w.x>0.) sum += w.x*(exp2(textureLod(skyA,uv,lod).rgb*16.)-1.);
      if (w.y>0.) sum += w.y*(exp2(textureLod(skyB,uv,lod).rgb*16.)-1.);
      if (w.z>0.) sum += w.z*(exp2(textureLod(skyC,uv,lod).rgb*16.)-1.);
      vec3 hdr = sum/(128.*total);
      return mix(local, hdr/(1.+.65*hdr), .68*min(total,1.));
    }
  #endif
  vec3 environment(vec3 point, vec3 direction, float rough) {
    vec3 ray = toRoom * direction;
    vec3 a = toRoom * (point - centerA);
    vec3 b = toRoom * (point - centerB);
    #if HALL
      float f = smoothstep(38.,40.5,point.x);
    #elif SHAFT
      float f = 1. - smoothstep(-10.,10.,point.y);
    #else
      float f = 1. - smoothstep(-.25,.25, (toRoom * (point - vec3(62.45,-15.89,165.06))).x);
    #endif
    float lod = maxLod * rough * rough;
    vec3 color = vec3(0.);
    if (f < 1.) color += (1.-f) * textureLod(roomA, projected(a,halfA,ray), lod).rgb;
    if (f > 0.) color += f * textureLod(roomB, projected(b,halfB,ray), lod).rgb;
    #if SHAFT
      // Neither landing is a good brightness match for the unlit middle flights.
      color *= .18 + .82 * smoothstep(8.,13.,abs(point.y));
    #endif
    #if BAKED_PROBES
      color = bakedSpecular(point,direction,lod,color);
    #endif
    return color;
  }
`
