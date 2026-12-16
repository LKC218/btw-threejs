import './ui/style.css'
import { createOptics } from './runtime/optics.ts'
import { createSound } from './runtime/audio.ts'
import { createLook } from './player/look.ts'
import { walkingMotion, followAngle } from './player/motion.ts'
import { frameBudget } from './runtime/adaptive.ts'
import { createDust } from './runtime/dust.ts'
import transition from './scenes/views/transition.json'
import shaft from './scenes/views/shaft.json'
import { sceneTime, lowMemory } from './materials/corridor.ts'
import { views } from './scenes/views/corridor.json'
import * as T from 'three'
import { assemble } from './materials/blockout.ts'
import { nearest, sample, stops, stations, spawn } from './world/route.ts'
import type { createWalker } from './player/walk.ts'
import { el, drawHud, setHud, ticket, prepareHud } from './ui/interface.ts'
import { whereabouts } from './ui/navigation.ts'

const canvas = el('view') as HTMLCanvasElement
const go = el('go') as HTMLButtonElement,
  tour = el('tour') as HTMLButtonElement
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(72, 1, 0.035, 100)
const renderer = new T.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, lowMemory ? 1 : 1.6))
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.12
const white = new URLSearchParams(location.search).has('white')
let optics = lowMemory || white ? null : createOptics(renderer, camera)
const sound = createSound(el('sound') as HTMLButtonElement)
const quality = el('quality') as HTMLSelectElement
quality.value = lowMemory
  ? 'lite'
  : new URLSearchParams(location.search).get('quality') === 'high'
    ? 'high'
    : 'auto'
quality.onchange = () => {
  const url = new URL(location.href)
  url.searchParams.delete('lite')
  url.searchParams.delete('quality')
  if (quality.value === 'lite') url.searchParams.set('lite', '1')
  if (quality.value === 'high') url.searchParams.set('quality', 'high')
  location.assign(url)
}
const reviewParams = new URLSearchParams(location.search)
const reviewId = reviewParams.get('review')
const review = [...views, ...transition.views, ...shaft.views].find(({ id }) => id === reviewId)
const reviewTime = review && location.hash.startsWith('#time=')
const dust = optics && !reviewTime ? createDust(sceneTime) : null
if (dust) scene.add(dust)
const motion = walkingMotion()
const budget = frameBudget()
document.body.dataset.effects = optics ? 'high' : 'off'
function adapt(ms: number) {
  if (!optics || quality.value !== 'auto' || !budget.overloaded(ms)) return
  optics.dispose()
  optics = null
  if (dust) {
    scene.remove(dust)
    dust.geometry.dispose()
    dust.material.dispose()
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1))
  document.body.dataset.effects = 'balanced'
}
const keys = new Set<string>()
let head: T.PointLight
let visibility: Awaited<ReturnType<typeof assemble>>['visibility']
let walker: ReturnType<typeof createWalker>
let mode: 'menu' | 'walk' | 'tour' | 'guide' = 'menu'
let pos = sample(0),
  yaw = 0,
  pitch = 0,
  start = 0,
  direction = 1,
  ready = false
let dirty = true
const look = createLook(
  canvas,
  () => mode === 'walk',
  (dx, dy) => {
    yaw += dx
    pitch = T.MathUtils.clamp(pitch - dy, -1.48, 1.48)
  },
  pause,
)
const guide = el('guide') as HTMLDialogElement
let resumeMode: 'tour' | 'walk' = 'walk'
const coords = [
  [14, 20],
  [45, 20],
  [45, 78],
  [82, 78],
  [82, 20],
]
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const buttons = stations.map(({ label }, i) => {
  const b = document.createElement('button')
  const serial = document.createElement('span')
  serial.textContent = String(i + 1).padStart(2, '0')
  b.append(serial, label)
  b.onclick = () => reset(i)
  document.querySelector('nav')!.append(b)
  const pin = document.createElement('button')
  pin.style.left = coords[i][0] + '%'
  pin.style.top = coords[i][1] + '%'
  pin.textContent = label
  pin.onclick = () => {
    reset(i)
    resume(resumeMode === 'tour' && !stations[i].point ? 'tour' : 'walk')
  }
  guide.querySelector('.diagram')!.append(pin)
  return b
})
function reset(index: number) {
  motion.reset()
  look.reset()
  sound.reset()
  start = index
  const { s, point, yaw: facing } = stations[index]
  pos = spawn(index)
  if (ready) go.textContent = '自由探索'
  tour.textContent = point ? '回主路巡游' : '自动巡游'
  pitch = -0.06
  direction = 1
  const q = sample(s + 1.6)
  yaw = facing ?? Math.atan2(q.x - pos.x, pos.z - q.z)
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === start)))
  if (mode === 'menu') ticket(pos, false)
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
  sound.play(next === 'walk' || next === 'tour')
  motion.reset()
  budget.reset()
  keys.clear()
  look.reset()
  dirty = true
  if (guide.open && next !== 'guide') guide.close()
  if (next !== 'walk' && document.pointerLockElement === canvas) document.exitPointerLock()
  document.body.classList.toggle('active', mode !== 'menu')
  document.querySelector('main')!.inert = mode !== 'menu'
  setHud(mode)
}
function pause() {
  if (mode !== 'walk' && mode !== 'tour') return
  const auto = mode === 'tour'
  setMode('menu')
  ticket(pos, true)
  go.textContent = '继续探索'
  const q = sample(pos.s)
  const offRoute = Math.hypot(q.x - pos.x, q.y - pos.y, q.z - pos.z) > 0.2
  tour.textContent = offRoute ? '回主路巡游' : auto ? '继续巡游' : '自动巡游'
}
function openGuide() {
  if (mode !== 'walk' && mode !== 'tour') return
  resumeMode = mode
  setMode('guide')
  const { index, name } = whereabouts(pos)
  el('here').textContent = '当前位置　' + name + '　 /　EL ' + pos.y.toFixed(2) + ' m'
  guide
    .querySelectorAll('.diagram button')
    .forEach((b, i) => b.setAttribute('aria-current', String(index === i)))
  guide.showModal()
}
function resume(next: 'walk' | 'tour') {
  if (next === 'tour') {
    if (pos.s >= stops.end - 0.01) direction = -1
    if (pos.s < 0.01) direction = 1
    pos = sample(pos.s)
  }
  setMode(next)
  canvas.focus()
  if (next === 'walk') void look.lock()
}
function toggleMode() {
  resume(mode === 'tour' ? 'walk' : 'tour')
}
go.onclick = () => resume('walk')
tour.onclick = () => resume('tour')
el('mode').onclick = toggleMode
el('pause').onclick = pause
el('map').onclick = openGuide
el('resume').onclick = () => resume(resumeMode)
guide.oncancel = (e) => {
  e.preventDefault()
  resume(resumeMode)
}
el('reverse').onclick = () => {
  direction *= -1
  canvas.focus()
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas
  el('hud').classList.toggle('locked', locked)
})
window.addEventListener('blur', pause)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
})
window.addEventListener('keydown', (e) => {
  if (!ready || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'KeyV') return el('sound').click()
  if (mode === 'guide') {
    if (e.code === 'KeyM') resume(resumeMode)
    return
  }
  if (e.code === 'Escape') pause()
  if (e.code === 'KeyR') reset(start)
  if (mode === 'menu') return
  if (mode === 'walk' && e.code === 'KeyL') return look.toggle()
  if (e.code === 'KeyM') return openGuide()
  if (e.code === 'KeyT') return toggleMode()
  if (e.code === 'KeyH') {
    el('hud').hidden = !el('hud').hidden
    canvas.focus()
    return
  }
  if (e.code === 'Space') {
    if (e.target instanceof HTMLButtonElement) return
    e.preventDefault()
    if (mode === 'tour') direction *= -1
  }
  keys.add(e.code)
})
window.addEventListener('keyup', (e) => keys.delete(e.code))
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
  const speed =
    (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4.8 : 2.55) /
    Math.max(1, Math.hypot(f, right))
  const { dx, dz } = motion.step(
    (f * Math.sin(yaw) + right * Math.cos(yaw)) * speed,
    (-f * Math.cos(yaw) + right * Math.sin(yaw)) * speed,
    dt,
    reducedMotion.matches,
  )
  if (dx || dz) pos = walker.walk(pos, dx, dz)
}
function draw(distance = 0, dt = 0) {
  const { x, y, z, s } = pos
  camera.position.set(x, y + 1.62, z)
  if (mode === 'tour') {
    const a = sample(s - direction * 0.45),
      b = sample(s + direction * 1.55)
    const targetYaw = Math.atan2(b.x - a.x, a.z - b.z)
    const targetPitch = Math.atan2(b.y - a.y, 2) * 0.78 - 0.12
    yaw = reducedMotion.matches ? targetYaw : followAngle(yaw, targetYaw, dt)
    pitch = reducedMotion.matches ? targetPitch : followAngle(pitch, targetPitch, dt)
  }
  camera.rotation.set(pitch, -yaw, 0, 'YXZ')
  sound.update(pos, yaw, pitch, distance)
  head.position.copy(camera.position)
  drawHud(pos, direction)
  visibility(camera, pos, ready)
  if (optics) optics.draw(scene)
  else renderer.render(scene, camera)
  canvas.dataset.position = [x, y, z].map((n) => n.toFixed(3)).join(',')
  canvas.dataset.station = s.toFixed(2)
  dirty = false
}
let then = performance.now()
function frame(now: number) {
  const ms = now - then
  const dt = Math.max(0, Math.min(0.075, ms / 1000))
  then = now
  const playing = mode === 'walk' || mode === 'tour'
  const previous = pos
  if (playing) {
    if (!reducedMotion.matches) sceneTime.value += dt
    if (mode === 'walk') look.update(dt)
    adapt(ms)
    move(dt)
  }
  if (playing || dirty) draw(Math.hypot(pos.x - previous.x, pos.z - previous.z), dt)
  requestAnimationFrame(frame)
}
window.addEventListener('resize', resize)
reset(review && views.includes(review) ? 3 : review && shaft.views.includes(review) ? 1 : 0)
if (review) {
  const { x, y, z } = review
  pos = { x, y: y - 1.62, z, s: nearest(x, y - 1.62, z).s }
  const pool = review.id === 'base' && reviewParams.has('pool')
  yaw = pool ? 1.65287 : review.yaw
  pitch = pool ? -0.412 : review.pitch
  // Only the stationary inspection view can scrub time. Playing resumes
  // the normal clock, including reduced motion and pause handling.
  if (reviewTime) {
    const sample = () => {
      const seconds = Number(location.hash.slice(6))
      if (
        location.hash.startsWith('#time=') &&
        mode === 'menu' &&
        Number.isFinite(seconds) &&
        seconds >= 0 &&
        seconds <= 600
      ) {
        sceneTime.value = seconds
        dirty = true
      }
    }
    sample()
    window.addEventListener('hashchange', sample)
  }
}
resize()
const finishHud = prepareHud(pos)
assemble(scene, renderer, pos, () => {
  dirty = true
})
  .then(async (result) => {
    await renderer.compileAsync(scene, camera)
    head = result.head
    visibility = result.visibility
    walker = result.walker
    draw()
    // compileAsync covers shaders. Also wait for the initial texture uploads
    // and draw to finish without blocking the browser's main thread.
    const gl = renderer.getContext() as WebGL2RenderingContext
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (fence) {
      gl.flush()
      while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED)
        await new Promise(requestAnimationFrame)
      gl.deleteSync(fence)
    }
    finishHud()
    then = performance.now()
    ready = true
    dirty = true
    go.disabled = tour.disabled = false
    go.textContent = '自由探索'
    document.body.dataset.ready = 'true'
    requestAnimationFrame(frame)
  })
  .catch((error) => {
    finishHud()
    console.error(error)
    el('msg').textContent = '场景加载失败，请检查资源后刷新页面。'
  })
