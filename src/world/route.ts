import { steps } from '../scenes/steps.ts'

export type Point = readonly [number, number, number]
export type Node = { x: number; y: number; z: number; s: number }
export const path: Node[] = []
const top = 12.59,
  bottom = -15.9
function add([x, y, z]: Point) {
  const last = path.at(-1)
  const s = last ? last.s + Math.hypot(x - last.x, z - last.z) : 0
  path.push({ x, y, z, s })
  return s
}
const entry = add([30.6, top, 180.25])
add([42.6, top, 180.25])
add([49.22, top, 180.32])
const shaft = add([52.8, top, 180.32])
add([54.3, top, 180.4])
add([55.83, top, 180.65])
add([55.55, top, 181.53])
add([56.85, top, 181.95])
add([57.48, top, 182.34])
add([60.9, top, 182.47])
add([62.1, top, 181.2])
add([62.17, top, 179.5])
add([63.45, top, 179.35])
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
add([55.1, bottom, 176.35])
add([59.7, bottom, 175.9])
const exit = add([62.45, bottom, 173.08])
add([65, bottom, 168.5])
add([68.56, bottom, 163.31])
add([70, bottom, 159.8])
add([71.2, bottom, 157.8])
const end = add([73.42, bottom, 153.92])
export const stops = { entry, shaft, descent, base, exit, end }
function sideRoom(label: string, point: Point, yaw: number) {
  return { label, point, yaw, s: nearest(...point).s }
}
export const stations: { label: string; s: number; point?: Point; yaw?: number }[] = [
  { label: '过渡走道', s: entry },
  { label: '竖井上层', s: shaft },
  { label: '竖井底层', s: base },
  { label: '走廊 2', s: exit + 0.65 },
  sideRoom('设备间', [60.4, -15.89, 163.87], -1.04),
]
export function spawn(index: number) {
  const { s, point } = stations[index]
  if (!point) return sample(s)
  const [x, y, z] = point
  return { x, y, z, s }
}

const titles = {
  'transition-01': '过渡走道',
  shaft: '竖井',
  'corridor-02': '走廊 2',
  utility: '设备间',
}

export function zoneAt({ x, z, s }: Node): keyof typeof titles {
  if (s < shaft - 3.57) return 'transition-01'
  if (s < exit - 2 || (z > 171 && (x - 62.45) * 0.5 - (z - 173.08) * Math.sqrt(0.75) < 0))
    return 'shaft'
  // Signed distance across the corridor, measured from the utility threshold.
  if ((x - 62.45) * Math.sqrt(0.75) + (z - 165.06) * 0.5 < 0) return 'utility'
  return 'corridor-02'
}

export function locationName(p: Node) {
  return titles[zoneAt(p)]
}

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
    s,
  }
}

// Navigation is independent of the tour. Only its progress indicator and the
// smooth elevation along the original spiral need the nearest tour segment.
export function nearest(x: number, y: number, z: number) {
  let best = Infinity,
    s = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    const dx = b.x - a.x,
      dz = b.z - a.z
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)))
    const distance =
      (x - a.x - t * dx) ** 2 +
      (z - a.z - t * dz) ** 2 +
      Math.max(0, Math.abs(y - a.y - t * (b.y - a.y)) - 0.32) ** 2
    if (distance < best) {
      best = distance
      s = a.s + t * (b.s - a.s)
    }
  }
  return sample(s)
}
