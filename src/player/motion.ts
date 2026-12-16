// Integrate exponential velocity analytically so braking distance is independent of FPS.
export function walkingMotion() {
  let vx = 0,
    vz = 0
  return {
    reset() {
      vx = vz = 0
    },
    step(x: number, z: number, dt: number, reduced: boolean) {
      const tau = reduced ? 0 : x || z ? 0.078 : 0.04
      const change = tau ? -Math.expm1(-dt / tau) : 1
      const dx = x * dt + (vx - x) * tau * change
      const dz = z * dt + (vz - z) * tau * change
      vx += (x - vx) * change
      vz += (z - vz) * change
      if (!x && !z && Math.hypot(vx, vz) < 0.008) vx = vz = 0
      return { dx, dz }
    },
  }
}

export function followAngle(from: number, to: number, dt: number) {
  const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + turn * (1 - Math.exp(-dt * 9))
}
