import * as T from 'three'

export function createDust(time: T.IUniform<number>) {
  const positions: number[] = []
  let seed = 376
  function random() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  // Keep the pools and the lower stair edge clear.
  for (let i = 0; i < 480; i++) {
    const t = random()
    positions.push(31 + t * 18, 12.8 + random() * 2.8, 179 + 2.5 * random())
    positions.push(54 + random() * 9, 1 + random() * 13, 176 + 9 * random())
    positions.push(62 + t * 11 + random() * 3 - 1.5, -15.7 + random() * 3, 173 - t * 19)
    if (i % 3 === 0) positions.push(59 + random() * 3, -15.7 + random() * 3, 162 + random() * 3)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { time },
    vertexShader: `
      uniform float time;
      varying float strength;
      void main(){
        float phase=dot(position,vec3(4.3,7.1,8.2));
        vec3 p=position+.13*sin(phase+time*vec3(.33,.54,.29));
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float d=-eye.z;
        strength=.21*smoothstep(.4,1.2,d)*(1.-smoothstep(2.,6.,d));
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(4./max(.1,d),1.,3.);
      }`,
    fragmentShader: `
      varying float strength;
      void main(){
        gl_FragColor=vec4(.78,.91,.9,strength*(1.-smoothstep(.0,.5,length(gl_PointCoord-.5))));
      }`,
  })
  return new T.Points(geometry, material)
}
