import * as T from 'three'

// One oversized triangle covers the screen without a diagonal interpolation seam.
const vertexShader = `
  varying vec2 v;
  void main() {
    v = position.xy * .5 + .5;
    gl_Position = vec4(position.xy, 0., 1.);
  }`
const blur = `
  varying vec2 v;
  uniform sampler2D source;
  uniform vec2 strideUV;
  uniform bool extract;
  vec3 tap(float offset) {
    vec3 c = texture2D(source, v + strideUV * offset).rgb;
    float peak = max(c.r, max(c.g, c.b));
    return extract ? c * smoothstep(.32, .91, peak) : c;
  }
  void main() {
    vec3 c = .2 * tap(0.);
    c += .21 * (tap(-1.38) + tap(1.38));
    c += .12 * (tap(-3.25) + tap(3.25));
    c += .07 * (tap(-5.3) + tap(5.3));
    gl_FragColor = vec4(c,1.);
  }`
const grade = `
  varying vec2 v;
  uniform sampler2D colorMap, depthMap, bloom;
  uniform vec2 clipPlanes, pixel;
  uniform vec3 balance;
  uniform vec2 vignette;
  float depth(vec2 p) {
    float z = texture2D(depthMap,p).x;
    return clipPlanes.x * clipPlanes.y / mix(clipPlanes.y, clipPlanes.x, z);
  }
  // Opposite samples cancel the slope of a flat wall. Reject foreground
  // silhouettes that are too far from the receiving surface to cast contact shade.
  float cavity(vec2 d,float center) {
    vec2 dz = center - vec2(depth(v-d),depth(v+d));
    vec2 weight = 1. - smoothstep(vec2(.06),vec2(.32),abs(dz));
    return clamp(dot(weight,clamp(dz*32.,-.95,.95))-.06,0.,1.);
  }
  void main() {
    float z = depth(v);
    vec2 stepUV = pixel * clamp(.026 / (z*pixel.y), 1.5, 13.);
    float ao = cavity(vec2(stepUV.x,0.),z) + cavity(vec2(0.,stepUV.y),z)
             + cavity(stepUV*.42,z) + cavity(stepUV*vec2(-.42,.42),z);
    vec3 c = texture2D(colorMap,v).rgb;
    vec3 adjacent = .25 * (texture2D(colorMap,v+pixel).rgb + texture2D(colorMap,v-pixel).rgb
                       + texture2D(colorMap,v+vec2(pixel.x,-pixel.y)).rgb
                       + texture2D(colorMap,v+vec2(-pixel.x,pixel.y)).rgb);
    c += .32 * clamp(c-adjacent, -c*.6, c*.6);
    c *= 1. - ao*.107 * (1. - smoothstep(6.,14.,z));
    c = c * balance + texture2D(bloom,v).rgb * .31;
    // Grade in linear space. Limit falloff at the screen corners.
    c *= max(.36, vignette.x - vignette.y * dot(v-.5,v-.5));
    gl_FragColor = vec4(c,1.);
    #include <colorspace_fragment>
  }`

export function createOptics(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
  const target = new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  const horizontal = new T.WebGLRenderTarget(1, 1, { depthBuffer: false })
  const vertical = horizontal.clone()
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  const pixel = new T.Vector2(),
    vignette = new T.Vector2(),
    balance = new T.Vector3()
  const material = (fragmentShader: string, uniforms: Record<string, T.IUniform>) =>
    new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    })
  const blurPass = material(blur, {
    source: { value: target.texture },
    strideUV: { value: new T.Vector2() },
    extract: { value: true },
  })
  const finish = material(grade, {
    pixel: { value: pixel },
    balance: { value: balance },
    vignette: { value: vignette },
    clipPlanes: { value: new T.Vector2(camera.near, camera.far) },
    colorMap: { value: target.texture },
    depthMap: { value: target.depthTexture },
    bloom: { value: vertical.texture },
  })
  const screen = new T.Mesh(geom, blurPass)
  screen.frustumCulled = false
  const lens = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  function pass(output: T.WebGLRenderTarget | null, shader: T.ShaderMaterial) {
    screen.material = shader
    renderer.setRenderTarget(output)
    renderer.render(screen, lens)
  }
  // Three chooses shader variants from the current render target. Keep the
  // scene target bound between frames so streamed packs precompile in linear space.
  renderer.setRenderTarget(target)
  return {
    draw(scene: T.Scene) {
      const { width, height } = renderer.domElement
      const w = Math.ceil(width / 4),
        h = Math.ceil(height / 4)
      target.setSize(width, height)
      horizontal.setSize(w, h)
      vertical.setSize(w, h)
      pixel.set(1 / width, 1 / height)
      const { x, y, z } = camera.position
      const lower = 1 - T.MathUtils.smoothstep(y, -14, 9)
      const cool = T.MathUtils.smoothstep(x, 50, 58) * (1 - T.MathUtils.smoothstep(z, 174, 179))
      const hall = 1 - T.MathUtils.smoothstep(x, 45, 51)
      const deep = lower * (1 - T.MathUtils.smoothstep(z, 171, 177))
      vignette.set(1.22 + 0.07 * hall + 0.1 * deep, 1.34 + 0.44 * hall + 0.84 * deep)
      balance.set(0.99 - 0.042 * lower, 1.015 + 0.035 * cool, 1.0 + 0.042 * lower)
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      const u = blurPass.uniforms
      u.source.value = target.texture
      u.strideUV.value.set(1 / w, 0)
      u.extract.value = true
      pass(horizontal, blurPass)
      u.source.value = horizontal.texture
      u.strideUV.value.set(0, 1 / h)
      u.extract.value = false
      pass(vertical, blurPass)
      pass(null, finish)
      renderer.setRenderTarget(target)
    },
    dispose() {
      renderer.setRenderTarget(null)
      for (const item of [target, horizontal, vertical, geom, blurPass, finish]) item.dispose()
    },
  }
}
