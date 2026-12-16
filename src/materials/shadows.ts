import * as T from 'three'
import type { ArtZone } from './corridor.ts'

// The fixtures and opaque casters are stationary. Render once on layer load,
// then evaluate visibility at each fragment, including moving water normals.
const keyLights = {
  'transition-01': [0, 1, 2],
  shaft: [1, 7, 9, 12],
  'corridor-02': [0, 2, 3, 4],
} as const

type Lamp = { position: number[]; direction: number[]; shadows: string; strength: number }
export function keyShadows(zone: ArtZone, lamps: Lamp[], lite: boolean) {
  const size = 512
  const tile = size * 2
  const atlas = lite
    ? null
    : new T.WebGLRenderTarget(tile, tile, {
        depthTexture: new T.DepthTexture(tile, tile, T.UnsignedIntType),
      })
  const slots = lamps.map(() => -1)
  const projections = Array.from({ length: 4 }, () => new T.Matrix4())
  const cameras: T.PerspectiveCamera[] = []
  if (atlas)
    for (const i of keyLights[zone]) {
      const l = lamps[i]
      if (l.shadows === 'None' || l.direction[3] < 0) continue
      const fov = Math.min(122, (2 * Math.acos(l.direction[3]) * 180) / Math.PI)
      const c = new T.PerspectiveCamera(fov, 1, 0.07, 1 / Math.sqrt(l.position[3]))
      c.position.fromArray(l.position)
      c.up.set(0, 0, 1)
      c.lookAt(new T.Vector3().fromArray(l.direction).add(c.position))
      c.updateMatrixWorld()
      const id = cameras.length
      slots[i] = id
      projections[id].multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
      cameras.push(c)
    }
  return {
    bytes: atlas ? tile * tile * 8 : 0,
    uniforms: {
      shadowAtlas: { value: atlas?.depthTexture ?? null },
      projection: { value: projections },
      slot: { value: slots },
      opacity: { value: lamps.map((l) => l.strength) },
    },
    async capture(
      renderer: T.WebGLRenderer,
      scene: T.Scene,
      signal?: AbortSignal,
      background = false,
    ) {
      if (!atlas) return
      const depth = new T.MeshDepthMaterial({ side: T.DoubleSide, colorWrite: false })
      const hidden = scene.children.filter((o) => {
        const m = (o as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material
        return o.visible && (m.transparent || m.uniforms.cutoff.value > 0)
      })
      try {
        for (let i = 0; i < cameras.length; i++) {
          if (background) {
            await new Promise(requestAnimationFrame)
            signal?.throwIfAborted()
          }
          const previous = renderer.getRenderTarget(),
            clear = renderer.autoClear
          try {
            for (const mesh of hidden) mesh.visible = false
            scene.overrideMaterial = depth
            renderer.autoClear = false
            renderer.setRenderTarget(atlas)
            if (i === 0) renderer.clear()
            atlas.viewport.set((i % 2) * size, Math.floor(i / 2) * size, size, size)
            renderer.setRenderTarget(atlas)
            renderer.render(scene, cameras[i])
          } finally {
            scene.overrideMaterial = null
            for (const mesh of hidden) mesh.visible = true
            renderer.autoClear = clear
            renderer.setRenderTarget(previous)
          }
        }
      } finally {
        depth.dispose()
      }
    },
    dispose() {
      atlas?.dispose()
    },
  }
}

export const shadowShader = `
  #if KEY_SHADOWS
    uniform sampler2D shadowAtlas;
    uniform mat4 projection[4];
    uniform float slot[LAMPS],opacity[LAMPS];
    float visibility(int i,vec3 n,float nl) {
      if (slot[i]<0. || nl<=0.) return 1.;
      int id=int(slot[i]);
      vec4 p=projection[id]*vec4(world+n*.018,1.);
      if (p.w<=0.) return 1.;
      vec3 uvz=p.xyz/p.w;
      float edge=max(abs(uvz.x),abs(uvz.y));
      if (edge>=.99 || abs(uvz.z)>=1.) return 1.;
      vec2 uv=(uvz.xy+1.)*.25+vec2(float(id%2),float(id/2))*.5;
      float compare=(uvz.z+1.)*.5 - (.00012+.00036*(1.-nl))/max(p.w,.3);
      vec2 px=uv*1024.-.5;
      ivec2 base=ivec2(floor(px));
      vec2 f=fract(px);
      vec4 z=vec4(texelFetch(shadowAtlas,base,0).r,
                  texelFetch(shadowAtlas,base+ivec2(1,0),0).r,
                  texelFetch(shadowAtlas,base+ivec2(0,1),0).r,
                  texelFetch(shadowAtlas,base+ivec2(1,1),0).r);
      vec4 v=step(compare,z);
      float lit=mix(mix(v.x,v.y,f.x),mix(v.z,v.w,f.x),f.y);
      return 1.-(1.-lit)*opacity[i]*(1.-smoothstep(.79,.99,edge));
    }
  #endif
`
