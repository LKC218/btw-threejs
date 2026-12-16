import { locationName, stations, stops, zoneAt, type Node } from '../world/route.ts'

const zones = {
  'transition-01': [0, '前方通往竖井上平台'],
  shaft: [1, '沿电梯右侧进入螺旋梯'],
  'corridor-02': [3, '设备间是走廊唯一开放的侧门'],
  utility: [4, '原路返回走廊 2'],
} as const

export function whereabouts(p: Node) {
  const zone = zoneAt(p)
  if (zone === 'shaft') {
    if (p.s >= stops.base - 0.3)
      return { index: 2, name: stations[2].label, hint: '井底出口通往走廊 2' }
    if (p.s > stops.descent)
      return { index: 1, name: '竖井 · 螺旋梯', hint: '上下平台高差 28.49 米' }
    return { index: 1, name: stations[1].label, hint: zones.shaft[1] }
  }
  const [index, hint] = zones[zone]
  return { index, name: locationName(p), hint }
}

const forward = stations.filter((station) => !station.point)
const backward = [...forward].reverse()
export function nextStop(s: number, direction: number) {
  const path = direction > 0 ? forward : backward
  return (
    path.find((station) => direction * (station.s - s) > 0)?.label ??
    (direction > 0 && s < stops.end ? '走廊尽头' : '终点')
  )
}
