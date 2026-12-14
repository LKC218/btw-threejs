import { path, sample, type Node } from '../world/route.ts'

// Project a short move onto the local walk strip. Nearby turns on other floors
// must never become candidates merely because their XZ coordinates overlap.
function advance(p: Node, dx: number, dz: number): Node {
  const x = p.x + dx,
    z = p.z + dz
  let best = Infinity,
    point = p
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    if (a.s > p.s + 2.6 || b.s < p.s - 2.6) continue
    const t = Math.max(
      0,
      Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (b.s - a.s) ** 2),
    )
    const cx = a.x + (b.x - a.x) * t,
      cz = a.z + (b.z - a.z) * t
    const dist = Math.hypot(x - cx, z - cz)
    if (dist >= best) continue
    const q = sample(a.s + t * (b.s - a.s))
    if (Math.abs(q.y - p.y) > 0.23) continue
    best = dist
    const k = Math.min(1, q.width / (dist || 1))
    point = { ...q, x: cx + (x - cx) * k, z: cz + (z - cz) * k }
  }
  return point
}
export function walk(p: Node, dx: number, dz: number) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.07))
  for (let i = 0; i < n; i++) p = advance(p, dx / n, dz / n)
  return p
}
