import { steps } from '../scenes/steps.ts'

export type Point = readonly [number, number, number]
export type Node = { x: number; y: number; z: number; width: number; s: number }
export const path: Node[] = []
const top = 12.59,
  bottom = -15.9
function add([x, y, z]: Point, width = 0.43) {
  const last = path.at(-1)
  const s = last ? last.s + Math.hypot(x - last.x, z - last.z) : 0
  path.push({ x, y, z, width, s })
  return s
}
const entry = add([30.6, top, 180.25], 0.82)
add([42.6, top, 180.25], 0.82)
add([49.22, top, 180.32], 0.95)
const shaft = add([52.8, top, 180.32], 0.95)
add([54.3, top, 180.4], 0.65)
add([56.85, top, 180.65], 0.28)
add([57.1, top, 181.6], 0.16)
add([57.48, top, 182.34], 0.34)
add([60.9, top, 182.47], 0.44)
add([62.1, top, 181.2], 0.44)
add([62.17, top, 179.5], 0.45)
add([63.45, top, 179.35], 0.45)
const descent = add([63.55, top, 180.12])
// Interpolate around each curved landing, never cut across the lift void.
for (const step of steps) {
  const prev = path.at(-1)!
  const [x, y, z] = step
  if (Math.hypot(x - prev.x, z - prev.z) > 1) {
    const start = Math.atan2(prev.z - 180.22, prev.x - 58.47)
    let angle = Math.atan2(z - 180.22, x - 58.47) - start
    if (angle < 0) angle += Math.PI * 2
    for (let i = 1; i < 22; i++) {
      const a = start + (angle * i) / 22
      add([58.47 + 5.12 * Math.cos(a), (prev.y + y) / 2, 180.22 + 5.12 * Math.sin(a)])
    }
  }
  add(step)
}
const base = add([53.46, bottom, 179.62])
add([55.1, bottom, 176.35], 0.65)
add([59.7, bottom, 175.9], 0.94)
const exit = add([62.45, bottom, 173.08], 0.88)
add([65, bottom, 168.5], 1.18)
add([70, bottom, 159.8], 1.15)
add([71.2, bottom, 157.8], 0.81)
const end = add([73.42, bottom, 153.92], 0.83)
export const stops = { entry, shaft, descent, base, exit, end }
export const stations = [
  { label: '过渡走道', s: entry },
  { label: '竖井上层', s: shaft },
  { label: '竖井底层', s: base },
  { label: '走廊 2', s: exit + 0.65 },
]
export const zones = [
  { id: 'transition-01', title: '过渡走道', start: 0 },
  { id: 'shaft', title: '竖井', start: shaft - 3.6 },
  { id: 'corridor-02', title: '走廊 2', start: exit },
]
export function sample(s: number): Node {
  s = Math.max(0, Math.min(end, s))
  let lo = 0,
    hi = path.length - 1
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1
    if (path[mid].s <= s) lo = mid
    else hi = mid
  }
  const a = path[lo],
    b = path[hi],
    t = (s - a.s) / (b.s - a.s)
  return {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
    z: a.z + t * (b.z - a.z),
    width: a.width + t * (b.width - a.width),
    s,
  }
}
