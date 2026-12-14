import './style.css'
import * as T from 'three'
import { assemble } from './materials/blockout.ts'
import { sample, stops, stations, zones } from './world/route.ts'
import { walk } from './player/walk.ts'

const el = (id: string) => document.getElementById(id)!
const canvas = el('view') as HTMLCanvasElement
const go = el('go') as HTMLButtonElement,
  tour = el('tour') as HTMLButtonElement
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(72, 1, 0.035, 100)
const renderer = new T.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.12
const keys = new Set<string>()
let head: T.PointLight
let mode: 'menu' | 'walk' | 'tour' = 'menu'
let pos = sample(0),
  yaw = 0,
  pitch = 0,
  start = 0,
  direction = 1,
  drag = false,
  ready = false
let dirty = true
const buttons = stations.map(({ label, s }, i) => {
  const b = document.createElement('button')
  b.innerHTML = '<span>0' + (i + 1) + '</span>' + label
  b.onclick = () => {
    reset(s)
    go.textContent = '进入漫游'
    el('msg').textContent = ''
  }
  document.querySelector('nav')!.append(b)
  return b
})
function reset(s: number) {
  start = s
  pos = sample(s)
  pitch = -0.06
  direction = 1
  const q = sample(s + 1.6)
  yaw = Math.atan2(q.x - pos.x, pos.z - q.z)
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(stations[i].s === s)))
  dirty = true
}
function resize() {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight, false)
  dirty = true
}
function setMode(next: typeof mode) {
  mode = next
  keys.clear()
  drag = false
  dirty = true
  document.body.classList.toggle('active', mode !== 'menu')
  el('hud').hidden = mode === 'menu'
  el('pause').hidden = mode === 'walk' && document.pointerLockElement === canvas
  if (mode === 'menu') {
    if (document.pointerLockElement) document.exitPointerLock()
    go.textContent = '继续漫游'
  }
}
function pause() {
  if (mode !== 'menu') setMode('menu')
}
go.onclick = async () => {
  setMode('walk')
  canvas.focus()
  try {
    await canvas.requestPointerLock?.()
  } catch {
    /* Also support drag to look. */
  }
}
tour.onclick = () => {
  if (pos.s >= stops.end - 0.01) direction = -1
  if (pos.s < 0.01) direction = 1
  setMode('tour')
}
el('pause').onclick = pause
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) el('pause').hidden = true
  else if (mode === 'walk') pause()
})
window.addEventListener('blur', pause)
window.addEventListener('keydown', (e) => {
  if (!ready || e.repeat) return
  if (e.code === 'Escape') pause()
  if (e.code === 'KeyR') reset(start)
  if (mode === 'menu') return
  if (e.code === 'Space') {
    e.preventDefault()
    if (mode === 'tour') direction *= -1
  }
  keys.add(e.code)
})
window.addEventListener('keyup', (e) => keys.delete(e.code))
canvas.onpointerdown = (e) => {
  drag = true
  canvas.setPointerCapture(e.pointerId)
}
canvas.onpointerup = () => {
  drag = false
}
document.addEventListener('mousemove', (e) => {
  if (mode !== 'walk' || (!drag && !document.pointerLockElement)) return
  yaw += e.movementX * 0.0022
  pitch = T.MathUtils.clamp(pitch - e.movementY * 0.0022, -1.48, 1.48)
})
function move(dt: number) {
  if (mode === 'tour') {
    const s = pos.s + direction * dt * (keys.has('ShiftLeft') ? 8 : 2.55)
    pos = sample(s)
    if (s >= stops.end || s <= 0) {
      direction *= -1
      pause()
    }
    return
  }
  const axis = (a: string, b: string) => Number(keys.has(a)) - Number(keys.has(b))
  const f = axis('KeyW', 'KeyS'),
    right = axis('KeyD', 'KeyA')
  if (!f && !right) return
  const speed =
    (dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4.8 : 2.55)) / Math.hypot(f, right)
  pos = walk(
    pos,
    (f * Math.sin(yaw) + right * Math.cos(yaw)) * speed,
    (-f * Math.cos(yaw) + right * Math.sin(yaw)) * speed,
  )
}
function draw() {
  const { x, y, z, s } = pos
  camera.position.set(x, y + 1.62, z)
  if (mode === 'tour') {
    const a = sample(s - direction * 0.45),
      b = sample(s + direction * 1.55)
    yaw = Math.atan2(b.x - a.x, a.z - b.z)
    pitch = Math.atan2(b.y - a.y, 2) * 0.78 - 0.12
  }
  camera.rotation.set(pitch, -yaw, 0, 'YXZ')
  head.position.copy(camera.position)
  const zone = zones.filter((v) => s >= v.start).at(-1)!
  el('location').textContent = zone.title
  el('height').textContent = 'EL  ' + (y > 0 ? '+' : '') + y.toFixed(2) + ' m'
  el('mode').textContent =
    mode === 'tour'
      ? '自动巡游　空格折返 · Esc 暂停'
      : (document.pointerLockElement ? 'WASD 移动' : '拖动视角 · WASD 移动') + '　R 复位 · Esc 暂停'
  document.querySelector<HTMLElement>('#progress div')!.style.width = (100 * s) / stops.end + '%'
  renderer.render(scene, camera)
  canvas.dataset.station = s.toFixed(2)
  dirty = false
}
let then = performance.now()
function frame(now: number) {
  const dt = Math.min(0.075, (now - then) / 1000)
  then = now
  if (mode !== 'menu') move(dt)
  if (mode !== 'menu' || dirty) draw()
  requestAnimationFrame(frame)
}
window.addEventListener('resize', resize)
reset(0)
resize()
assemble(scene)
  .then((light) => {
    head = light
    draw()
    ready = true
    go.disabled = tour.disabled = false
    go.textContent = '进入漫游'
    document.body.dataset.ready = 'true'
    requestAnimationFrame(frame)
  })
  .catch((error) => {
    console.error(error)
    el('msg').textContent = '场景加载失败，请检查资源后刷新页面。'
  })
