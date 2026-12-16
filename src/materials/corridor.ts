import { keyShadows, shadowShader } from './shadows.ts'
import { surfaceProfile } from './surfaces.ts'
import * as T from 'three'
import {
  createReflections,
  reflectionShader,
  probeUniforms,
  type BakedProbe,
} from './reflections.ts'
import manifest from '../../docs/assets.json' with { type: 'json' }
import type { Batch } from '../runtime/batches.ts'

export const sceneTime = { value: 0 }
export const lowMemory =
  typeof location !== 'undefined' && new URLSearchParams(location.search).has('lite')
export const highQuality =
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('quality') === 'high'

type CachedTexture = {
  texture: T.Texture
  bytes: number
  refs: number
}
const textureCache = new Map<string, CachedTexture>()

export function residentTextureBytes() {
  let total = 0
  for (const entry of textureCache.values()) total += entry.bytes
  return total
}

type Surface = {
  source: string
  origin?: number[]
  scale?: number
  offset: number
  vertices: number
  count: number
  base: number
  normal: number
  mr: number
  glow: number
  color: number[]
  emission: number[]
  metal: number
  rough: number
  cutoff: number
  blend: boolean
}
type Pack = {
  version: number
  lighting: number
  textures: number
  probes: BakedProbe[]
  meshOffset: number
  images: {
    offset: number
    size: number
    width: number
    height: number
    channels?: number
    hash?: string
  }[]
  maps: number[]
  lights: {
    position: number[]
    direction: number[]
    power: number[]
    mode: string
    shadows: string
    strength: number
  }[]
  batches: Surface[]
}

// Positions and both UV sets are already in the web scene's coordinate system.
// UV floats may start at a two-byte boundary, so copy that stream.
function corridorGeometry(data: ArrayBuffer, surface: Surface) {
  const { offset, vertices: n, count } = surface
  const g = new T.BufferGeometry()
  const packed = new Uint16Array(data, offset, n * 3)
  const pos = new Float32Array(n * 3)
  const { origin = [48, -20, 148], scale = 0.0005 } = surface
  for (let i = 0; i < pos.length; i++) pos[i] = packed[i] * scale + origin[i % 3]
  g.setAttribute('position', new T.BufferAttribute(pos, 3))
  g.setAttribute(
    'normal',
    new T.BufferAttribute(new Int8Array(data, offset + n * 6, 3 * n), 3, true),
  )
  g.setAttribute('atlas', new T.BufferAttribute(new Int8Array(data, offset + n * 9, n), 1))
  const uv = new Float32Array(data.slice(offset + n * 10, offset + n * 18))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setAttribute(
    'baked',
    new T.BufferAttribute(new Uint16Array(data, offset + n * 18, 2 * n), 2, true),
  )
  g.setIndex(new T.BufferAttribute(new Uint16Array(data, offset + n * 22, count), 1))
  g.computeBoundingBox()
  return g
}

// Split large material batches along their longest axis. Attribute buffers
// stay shared. Bounds must contain every indexed vertex, including long faces.
export function artGeometry(data: ArrayBuffer, b: Surface) {
  const source = corridorGeometry(data, b)
  if (b.count < 9000) return [source]
  const pos = source.getAttribute('position')
  const pieces: T.BufferGeometry[] = []
  const point = new T.Vector3()
  function split(indices: ArrayLike<number>, depth: number) {
    const box = new T.Box3()
    for (let i = 0; i < indices.length; i++)
      box.expandByPoint(point.fromBufferAttribute(pos, indices[i]))
    const size = box.getSize(point)
    const axis = size.y >= size.x && size.y >= size.z ? 1 : size.x >= size.z ? 0 : 2
    if (depth < 5 && indices.length > 7800 && size.getComponent(axis) > 3) {
      const mid = box.getCenter(point).getComponent(axis)
      const left: number[] = [],
        right: number[] = []
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i],
          b = indices[i + 1],
          c = indices[i + 2]
        const sum =
          pos.getComponent(a, axis) + pos.getComponent(b, axis) + pos.getComponent(c, axis)
        const group = sum < 3 * mid ? left : right
        group.push(a, b, c)
      }
      if (left.length && right.length) {
        split(left, depth + 1)
        split(right, depth + 1)
        return
      }
    }
    const part = new T.BufferGeometry()
    part.attributes = source.attributes
    part.setIndex(new T.BufferAttribute(new Uint16Array(indices), 1))
    part.boundingBox = box
    part.boundingSphere = box.getBoundingSphere(new T.Sphere())
    pieces.push(part)
  }
  split(source.index!.array, 0)
  return pieces
}

// A fully faded decal cannot pass alpha testing, even at maximum texel alpha.
export function isVisibleSurface(b: Surface) {
  return b.color[3] >= b.cutoff
}

const vertexShader = `
  attribute float atlas;
  attribute vec2 baked;
  varying vec2 tex;
  varying vec3 lightUV, world, norm, probeLight;
  void main() {
    world = position;
    norm = normal;
    tex = uv;
    lightUV = vec3(baked, atlas);
    // For atlas -1 the two uint16 fields contain four little-endian bytes.
    // Decode before interpolation so irradiance blends in linear space.
    probeLight = vec3(.04);
    if (atlas < -.5) {
      vec2 words = floor(baked*65535. + .5);
      vec4 data = vec4(mod(words.x,256.),floor(words.x/256.),
                       mod(words.y,256.),floor(words.y/256.))/255.;
      probeLight = mix(probeLight, (exp2(data.rgb*10.)-1.)/128., data.a);
    }
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
  }`

const fragmentShader = `
  uniform sampler2D baseMap, normalMap, mrMap, glowMap, light0, light1, light2, light3, light4;
  uniform vec4 lampPos[LAMPS], lampDir[LAMPS], power[LAMPS];
  uniform float lampGain[LAMPS];
  uniform vec4 tint;
  uniform vec3 emission;
  uniform vec4 response; // minimum roughness, dielectric/metal probe gains, packed AO
  uniform float metallic, roughness, cutoff;
  uniform float elapsed;
  uniform vec4 flow;
  uniform bool glass, poolWater, useBase, useGlow, useNormal, useMR, blend;
  varying vec2 tex;
  varying vec3 lightUV, world, norm, probeLight;

  ${reflectionShader}
  ${shadowShader}

  #if SHAFT
    vec2 ripple(vec2 uv) {
      return texture2D(normalMap, vec2(uv.x,-uv.y)).rg * 2. - 1.;
    }
    vec3 waterNormal(vec3 pos) {
      // Unity world Z runs in the opposite direction. Swizzles xy/zw
      // sample two moving fields and two larger scales of the same fields.
      vec4 uv = pos.xzxz * vec4(.3,-.3,.2,-.47) + elapsed*vec4(0.,.01,.01,0.);
      vec4 wide = uv * vec4(.17,.19,-.13,.23);
      vec2 slope = ripple(uv.xy) + ripple(uv.zw) + ripple(wide.xy) + ripple(wide.zw);
      float nearWeight = 1. - smoothstep(6., 22., distance(pos,cameraPosition));
      return normalize(vec3(slope.x*nearWeight, 1., -slope.y*nearWeight));
    }
  #endif
  // Tangent frame from the UV gradients, including mirrored UV islands.
  vec3 detailNormal(vec3 n) {
    vec3 a = cross(dFdy(world), n), b = cross(n, dFdx(world));
    vec2 dx = dFdx(tex), dy = dFdy(tex);
    vec3 t = a * dx.x + b * dy.x;
    vec3 s = a * dx.y + b * dy.y;
    float scale = inversesqrt(max(1.e-12, max(dot(t,t),dot(s,s))));
    vec2 xy = texture2D(normalMap, tex).rg * 2. - 1.;
    float nz = sqrt(max(0., 1. - dot(xy, xy)));
    return normalize(n * nz + (t * xy.x - s * xy.y) * scale);
  }
  // Rotate hue in HSV without altering value or saturation. The original
  // Hue node drives only the base colour, independent of the emission UV.
  vec3 shiftHue(vec3 c, float degrees) {
    float high = max(c.r,max(c.g,c.b));
    float chroma = high - min(c.r,min(c.g,c.b));
    if (chroma < 1.e-7) return c;
    float sector = high == c.r ? (c.g-c.b)/chroma
                 : high == c.g ? (c.b-c.r)/chroma + 2. : (c.r-c.g)/chroma + 4.;
    float h = sector/6. + degrees/360.;
    vec3 wave = abs(fract(h + vec3(0., 2./3., 1./3.))*6. - 3.);
    return high - chroma * (1. - clamp(wave - 1., 0., 1.));
  }

  void main() {
    vec4 albedo = (useBase ? texture2D(baseMap, tex) : vec4(1.)) * tint;
    vec3 n = normalize(norm) * (gl_FrontFacing ? 1. : -1.);
    vec3 surface = useNormal ? detailNormal(n) : n;
    vec3 orm = useMR ? texture2D(mrMap, tex).rgb : vec3(1.);
    float ao = mix(1., orm.r, response.w);
    float roughTex = response.w > .5 ? orm.g : orm.r;
    float metalTex = response.w > .5 ? orm.b : orm.g;
    float metal = clamp(metallic * metalTex, 0., 1.);
    float rough = clamp(roughness * roughTex, response.x, 1.);
    float gain = mix(response.y, response.z, metal);
    if (flow.z != 0.) albedo.rgb = shiftHue(albedo.rgb, elapsed * flow.z);
    vec2 glowUV = tex + fract(elapsed * flow.xy);
    vec3 glow = (useGlow ? texture2D(glowMap, glowUV).rgb : vec3(1.)) * emission * flow.w;
    vec3 light = min(probeLight, vec3(1.5));
    if (lightUV.z > -.5) {
      vec3 packedLight = lightUV.z < .5 ? texture2D(light0, lightUV.xy).rgb
                                      : lightUV.z < 1.5 ? texture2D(light1, lightUV.xy).rgb
                       : lightUV.z < 2.5 ? texture2D(light2, lightUV.xy).rgb
                       : lightUV.z < 3.5 ? texture2D(light3, lightUV.xy).rgb
                                         : texture2D(light4, lightUV.xy).rgb;
      light = (exp2(packedLight * 16.) - 1.) / 128.;
    }
    if (albedo.a < cutoff) discard;
    vec3 viewDir = normalize(cameraPosition - world);
    #if SHAFT
      if (poolWater) {
        surface = waterNormal(world);
        // Approximate optical path from the pool footprint instead of
        // sampling the scene colour/depth while writing to the same target.
        vec2 border = vec2(1.761) - abs(world.xz - vec2(58.866,179.771));
        float depth = smoothstep(0., .65, min(border.x,border.y));
        float facing = clamp(dot(surface, viewDir), 0., 1.);
        vec3 shallow = pow(vec3(.7294,.3333,.8275),vec3(2.2));
        vec3 deep = pow(vec3(.5412,.1686,.8863),vec3(2.2));
        albedo = vec4(mix(shallow, deep, depth), mix(.48,.84,depth));
        vec3 energy = pow(vec3(.8773,.2196,.9059),vec3(2.2)) * 1.5;
        glow = energy * shallow * (.04 + .09 * facing);
      }
    #endif
    float nv = clamp(dot(surface, viewDir), 0., 1.);
    vec3 f0 = mix(vec3(.04), albedo.rgb, metal);
    vec3 specular = f0 + (1. - f0) * pow(1. - nv, 5.);
    float relief = clamp(1. + dot(surface - n, vec3(.45,.8,.2)), .4, 1.5);
    vec3 diffuse = albedo.rgb * (1. - .74 * metal) * relief;
    vec3 dndx = dFdx(surface), dndy = dFdy(surface);
    float specAA = clamp(dot(dndx, dndx) + dot(dndy, dndy), 0., 1.);
    float specRough = clamp(sqrt(rough * rough + specAA * .16), response.x, 1.);
    // All 31 fixtures use Mixed / IndirectOnly. Only the direct term casts a shadow here.
    vec3 direct = vec3(0.);
    vec3 halo = vec3(0.);
    for (int i = 0; i < LAMPS; ++i) {
      vec3 delta = lampPos[i].xyz - world;
      float d2 = max(dot(delta, delta), .0001);
      vec3 l = delta * inversesqrt(d2);
      float radialRatio = d2 * lampPos[i].w;
      float range = max(0., 1. - radialRatio*radialRatio);
      bool point = lampDir[i].w < -1.;
      float angle = -dot(l, lampDir[i].xyz);
      float ramp = clamp((angle-lampDir[i].w)/max(power[i].w-lampDir[i].w,.001),0.,1.);
      float cone = point ? 1. : ramp*ramp;
      if (!point && (range <= 0. || cone <= 0.)) continue;
      float weight = lampGain[i];
      float litFraction = 1.;
      #if KEY_SHADOWS
        if (!point) litFraction = visibility(i,n,dot(n,l));
      #endif
      #if SHAFT
        // Narrow pool of light on the tread below each spiral fixture.
        if (lampPos[i].y < 11. && lampPos[i].y > -12.) {
          float pool = max(0., 1. - d2 * .12);
          direct += power[i].rgb * pool * pool * cone * litFraction * max(0., n.y) * .085;
        }
      #endif
      if (point) {
        // Scatter around a stick only along the visible portion of the ray.
        float along = clamp(dot(delta, viewDir), 0., length(cameraPosition - world));
        vec3 radial = delta - along * viewDir;
        halo += power[i].rgb * (.003 / (.01 + dot(radial,radial)));
      }
      float nl = max(dot(surface, l), 0.);
      float nh = max(dot(surface, normalize(viewDir + l)), 0.);
      float highlight = pow(nh, mix(90., 5., specRough)) * (1. - specRough);
      direct += power[i].rgb * range * range * cone * litFraction * weight / (d2 + .025)
              * nl * (diffuse + specular * highlight);
    }
    vec3 ambient = vec3(.021,.029,.027);
    float floorFacing = smoothstep(.84, .98, n.y);
    #if SHAFT
      ambient = vec3(.023,.023,.028);
      diffuse *= vec3(1.16,.93,1.05);
    #elif HALL
      ambient = vec3(.025,.031,.022);
    #else
      diffuse *= mix(vec3(.92,1.,.97), vec3(1.02,1.65,1.45), floorFacing);
    #endif
    vec3 indirect = (light + ambient) * ao;
    vec3 gloss = specular * (1. - .8 * rough) * indirect * (.25 + .52*gain);
    vec3 rgb = diffuse * indirect + gloss + direct + glow + halo;
    #if SHAFT
      // Tint and transmission affect the pane, not its front-surface reflection.
      if (glass) {
        rgb *= .68;
        albedo.a *= .7;
      }
    #endif
    if (reflecting && gain > 0.) {
      float blur = poolWater ? .13 : specRough;
      vec3 env = environment(world, reflect(-viewDir,surface), blur);
      vec3 fresnel = mix(f0, max(f0,vec3(1.-blur)), pow(1.-nv,5.));
      // Replace part of the old isotropic highlight with directional radiance.
      float lower = 1. - smoothstep(-14., -9., world.y);
      rgb -= gloss * mix(.42,.15,lower) * gain;
      // Recover dim reflections in the basement without blowing out lamps.
      vec3 radiance = env * (1.23 + 2.65 * env + lower * 2.05 * (1. - env));
      // Alpha compositing attenuates the reflection of the glass along
      // with its diffuse colour. Preserve the front surface highlight.
      float coating = glass ? 1. / max(albedo.a, .22) : 1.;
      rgb += radiance * fresnel * (1.-.8*blur) * gain * ao * coating;
    }
    #if SHAFT
      float deck = smoothstep(7., 12., world.y);
      // Spill from the ceiling fixtures and the strip lights inside the lift.
      float lift = exp(-.105 * dot(world.xz - vec2(58.8,179.9), world.xz - vec2(58.8,179.9)));
      rgb *= mix(vec3(1.), vec3(1.06,1.15,.96), deck);
      float center = exp(-.45 * pow(abs(world.z - 180.2), 2.));
      rgb += deck * lift * vec3(.023,.023,.01) * (glass ? .68 : 1.);
      float middle = (1.-deck) * smoothstep(-13.,-8.,world.y);
      rgb *= mix(vec3(1.),vec3(.68,.76,.69),middle);
      rgb += vec3(.0006,.0017,.001) * middle;
      rgb += deck * floorFacing * center * vec3(.085,.098,.132);
      rgb += deck * (1. - floorFacing) * (1. - lift) * vec3(.007,.008,.007);
      rgb *= 1. - .36 * deck * smoothstep(15., 17., world.y) * (1. - lift);
    #elif HALL
      rgb *= vec3(.93,1.12,.9) * mix(1.,.75,smoothstep(40.,46.,world.x));
    #else
      rgb *= vec3(.89,.86,.83);
      // Light scatters off the pale jamb on the shaft side of the corridor.
      float threshold = smoothstep(166.,172.,world.z);
      float facing = smoothstep(0.,.7,n.x) * (1.-abs(n.y));
      rgb += vec3(.0015,.0015,.001) + vec3(.0045 + .015 * facing)*threshold;
    #endif
    rgb = max(vec3(0.), (rgb - .002) * 1.06);
    rgb = rgb / (1. + .55 * rgb);
    // Mild aerial perspective only across long views, in linear colour.
    float haze = .065 * smoothstep(10., 31., length(cameraPosition - world));
    #if !HALL && !SHAFT
      haze += .12 * smoothstep(4., 21., length(cameraPosition - world));
    #endif
    #if SHAFT
      haze += .042 * smoothstep(5.,22.,abs(cameraPosition.y-world.y));
    #endif
    rgb = mix(rgb, vec3(.035,.052,.062), haze);
    gl_FragColor = vec4(rgb, blend ? albedo.a : 1.);
    #include <colorspace_fragment>
  }`

export const artFiles = {
  'transition-01': 'transition-art.bin',
  shaft: 'shaft-art.bin',
  'corridor-02': 'corridor-art.bin',
} as const
export type ArtZone = keyof typeof artFiles

async function readPack(file: keyof typeof manifest.files, signal: AbortSignal) {
  const response = await fetch('./assets/' + file, { signal })
  if (!response.ok) throw Error(file + ' HTTP ' + response.status)
  const data = await response.arrayBuffer()
  if (crypto.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    if (
      Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('') !== manifest.files[file]
    )
      throw Error(file + ' SHA-256 mismatch')
  }
  signal.throwIfAborted()
  const start = 4 + new DataView(data).getUint32(0, true)
  const pack = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, start - 4)))
  if (pack.version !== 1 || pack.lighting !== 1 || pack.textures !== 1)
    throw Error('Invalid art pack')
  const blob = new Blob([data])
  const stream = blob
    .slice(start + pack.meshOffset)
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return { pack, start, blob, buffer: await new Response(stream).arrayBuffer() }
}

export type PreparedPack = Awaited<ReturnType<typeof readPack>>

export function preparePack(zone: ArtZone, signal: AbortSignal) {
  return readPack(artFiles[zone], signal)
}

export async function loadArt(
  renderer: T.WebGLRenderer,
  zone: ArtZone,
  signal: AbortSignal,
  background = false,
  prepared?: Promise<PreparedPack> | null,
  onTransferDone?: () => void,
) {
  const resource = await (prepared ?? preparePack(zone, signal))
  onTransferDone?.()
  signal.throwIfAborted()
  const { start, blob, buffer } = resource
  const pack: Pack = resource.pack
  if (!pack.batches.length) throw Error('Empty art pack')
  const surfaces = pack.batches.filter(isVisibleSurface)
  const colors = new Set(surfaces.flatMap((b) => [b.base, b.glow]))
  const probeMaps = pack.probes.map((p) => p.map)
  const used = new Set([
    ...pack.maps,
    ...probeMaps,
    ...colors,
    ...surfaces.flatMap((b) => [b.normal, b.mr]),
  ])
  const images: T.Texture[] = []
  const acquiredKeys: string[] = []
  const pendingBitmaps = new Set<ImageBitmap>()
  const batches: Batch[] = []
  const reflections = createReflections(zone, lowMemory)
  const clock = { value: 0 }
  const shadows = keyShadows(zone, pack.lights, lowMemory)
  const localBytes = reflections.bytes + shadows.bytes
  const maxAniso = Math.min(
    renderer.capabilities.getMaxAnisotropy(),
    lowMemory ? 4 : highQuality ? 16 : 8,
  )
  function dispose() {
    for (const bitmap of pendingBitmaps) bitmap.close()
    pendingBitmaps.clear()
    shadows.dispose()
    reflections.dispose()
    for (const key of acquiredKeys) {
      const entry = textureCache.get(key)
      if (!entry) continue
      entry.refs--
      if (entry.refs <= 0) {
        entry.texture.dispose()
        textureCache.delete(key)
      }
    }
    acquiredKeys.length = 0
    const materials = new Set<T.Material>()
    for (const { mesh } of batches) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      materials.add(mesh.material as T.Material)
    }
    for (const material of materials) material.dispose()
  }
  try {
    // Reuse resident cross-zone GPU textures by content hash and sampler state;
    // decode and upload only cache misses, then release decoded ImageBitmaps.
    const acquiredSet = new Set<string>()
    const missByKey = new Map<string, number[]>()
    const missKeys: string[] = []
    for (const i of [...used].filter((id) => id >= 0)) {
      const meta = pack.images[i]
      const channels = meta.channels ?? 4
      const isColor = colors.has(i)
      const isProbe = probeMaps.includes(i)
      const isLight = pack.maps.includes(i)
      const wrap = isProbe ? 's' : !isLight ? 'r' : 'c'
      const aniso = !isProbe && !isLight ? maxAniso : 1
      const key = `${meta.hash ?? `${zone}:${i}`}:${isColor ? 's' : 'l'}:${channels}:${wrap}:${aniso}:${lowMemory ? 1 : 0}`
      if (acquiredSet.has(key)) {
        images[i] = textureCache.get(key)!.texture
        continue
      }
      const cached = textureCache.get(key)
      if (cached) {
        cached.refs++
        acquiredKeys.push(key)
        acquiredSet.add(key)
        images[i] = cached.texture
        continue
      }
      let ids = missByKey.get(key)
      if (!ids) {
        ids = []
        missByKey.set(key, ids)
        missKeys.push(key)
      }
      ids.push(i)
    }
    const bitmaps = new Map<string, ImageBitmap>()
    for (let offset = 0; offset < missKeys.length; offset += 12) {
      signal.throwIfAborted()
      const group = missKeys.slice(offset, offset + 12)
      const results = await Promise.allSettled(
        group.map(async (key) => {
          const primary = missByKey.get(key)![0]
          const { offset, size, width, height } = pack.images[primary]
          const image = await createImageBitmap(
            blob.slice(start + offset, start + offset + size, 'image/webp'),
            {
              colorSpaceConversion: 'none',
              premultiplyAlpha: 'none',
              resizeWidth: lowMemory ? Math.max(1, width >> 1) : undefined,
              resizeHeight: lowMemory ? Math.max(1, height >> 1) : undefined,
            },
          )
          pendingBitmaps.add(image)
          bitmaps.set(key, image)
        }),
      )
      for (const result of results) if (result.status === 'rejected') throw result.reason
      signal.throwIfAborted()
      let pixels = 0
      let slice = performance.now()
      for (const key of group) {
        const ids = missByKey.get(key)!
        const image = bitmaps.get(key)!
        bitmaps.delete(key)
        const existing = textureCache.get(key)
        if (existing) {
          image.close()
          pendingBitmaps.delete(image)
          existing.refs++
          acquiredKeys.push(key)
          acquiredSet.add(key)
          for (const id of ids) images[id] = existing.texture
          continue
        }
        const primary = ids[0]
        const meta = pack.images[primary]
        const channels = meta.channels ?? 4
        const w = image.width,
          h = image.height
        if (
          background &&
          pixels > 0 &&
          (pixels + w * h > 512 ** 2 || performance.now() - slice > 3.5)
        ) {
          await new Promise(requestAnimationFrame)
          signal.throwIfAborted()
          pixels = 0
          slice = performance.now()
        }
        const texture = new T.Texture(image)
        texture.flipY = false
        if (channels === 2) {
          texture.format = T.RGFormat
          texture.type = T.UnsignedByteType
        }
        if (colors.has(primary)) texture.colorSpace = T.SRGBColorSpace
        if (probeMaps.includes(primary)) texture.wrapS = T.RepeatWrapping
        else if (!pack.maps.includes(primary)) {
          texture.wrapS = texture.wrapT = T.RepeatWrapping
          texture.anisotropy = maxAniso
        }
        texture.needsUpdate = true
        try {
          renderer.initTexture(texture)
        } catch (error) {
          texture.dispose()
          throw error
        }
        image.close()
        pendingBitmaps.delete(image)
        const texBytes = (w * h * (channels === 2 ? 2 : 4) * 4) / 3
        textureCache.set(key, { texture, bytes: texBytes, refs: 1 })
        acquiredKeys.push(key)
        acquiredSet.add(key)
        for (const id of ids) images[id] = texture
        pixels += w * h
      }
    }
    const lamps = pack.lights.map((l) => new T.Vector4(...l.position))
    const directions = pack.lights.map((l) => new T.Vector4(...l.direction))
    const baked = probeUniforms(pack.probes, images)
    const gains = pack.lights.map((l) => {
      if (l.direction[3] < -1) return 1.65
      if (zone === 'transition-01') return 1.24
      if (zone === 'shaft') return 0.52
      return l.position[2] > 170 ? 0.14 : 0.07
    })
    const powers = pack.lights.map((l) => new T.Vector4(...l.power))
    let since = performance.now()
    for (const b of surfaces) {
      if (background && performance.now() - since > 4) {
        await new Promise(requestAnimationFrame)
        signal.throwIfAborted()
        since = performance.now()
      }
      const profile = surfaceProfile(zone, b.source)
      const poolWater = b.source === 'Assets/Arts/Material/Water1.mat'
      const material = new T.ShaderMaterial({
        defines: {
          KEY_SHADOWS: lowMemory ? 0 : 1,
          LAMPS: lamps.length,
          BAKED_PROBES: pack.probes.length,
          HALL: zone === 'transition-01' ? 1 : 0,
          SHAFT: zone === 'shaft' ? 1 : 0,
        },
        vertexShader,
        fragmentShader,
        side: T.DoubleSide,
        transparent: b.blend,
        depthWrite: !b.blend,
        forceSinglePass: true,
        polygonOffset: b.blend || b.cutoff > 0,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          lampPos: { value: lamps },
          lampDir: { value: directions },
          lampGain: { value: gains },
          power: { value: powers },
          baseMap: { value: images[b.base] ?? null },
          normalMap: { value: images[b.normal] ?? null },
          mrMap: { value: images[b.mr] ?? null },
          glowMap: { value: images[b.glow] ?? null },
          light0: { value: images[pack.maps[0]] },
          light1: { value: images[pack.maps[1]] },
          light2: { value: images[pack.maps[2]] ?? null },
          light3: { value: images[pack.maps[3]] ?? null },
          light4: { value: images[pack.maps[4]] ?? null },
          ...reflections.uniforms,
          ...baked,
          ...shadows.uniforms,
          elapsed: clock,
          response: { value: new T.Vector4(...profile.response, Number(profile.ao)) },
          glass: { value: profile.finish === 'glass' },
          poolWater: { value: poolWater },
          flow: {
            value: profile.flow ? new T.Vector4(...profile.flow) : new T.Vector4(0, 0, 0, 2.4),
          },
          useBase: { value: b.base >= 0 },
          useGlow: { value: b.glow >= 0 },
          useNormal: { value: b.normal >= 0 && !poolWater },
          useMR: { value: b.mr >= 0 },
          tint: { value: new T.Vector4(...b.color) },
          emission: { value: new T.Vector3(...b.emission) },
          metallic: { value: profile.finish === 'glass' || profile.finish === 'wet' ? 0 : b.metal },
          roughness: { value: b.rough },
          cutoff: { value: b.cutoff },
          blend: { value: b.blend },
        },
      })
      for (const part of artGeometry(buffer, b)) {
        const mesh = new T.Mesh(part, material)
        mesh.name = b.source
        batches.push({ mesh, section: zone })
      }
    }
    const group = new T.Scene()
    group.add(...batches.map((b) => b.mesh))
    await shadows.capture(renderer, group, signal, background)
    signal.throwIfAborted()
    await renderer.compileAsync(group, new T.Camera())
    signal.throwIfAborted()
    await reflections.capture(renderer, group, signal, background)
    for (const { mesh } of batches) (mesh.material as T.ShaderMaterial).uniforms.elapsed = sceneTime
    return { batches, dispose, localBytes }
  } catch (error) {
    dispose()
    throw error
  }
}
