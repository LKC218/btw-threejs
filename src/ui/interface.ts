import { stations, stops, type Node } from '../world/route.ts'
import { nextStop, whereabouts } from './navigation.ts'

export const el = (id: string) => document.getElementById(id)!
const number = (index: number) => String(index + 1).padStart(2, '0')
const elevation = (y: number) => (y > 0 ? '+' : '') + y.toFixed(2) + ' m'
const stamp = el('stamp')
const hud = el('hud')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let lastZone = ''
let stampTimer = 0

// Chrome defers rasterizing the clipped paper, grain and shadows until the
// HUD participates in a paint. Do this during scene loading, outside input
// and accessibility navigation. Zero opacity skips rasterization entirely.
export function prepareHud(pos: Node) {
  hud.inert = true
  hud.style.opacity = '0.004'
  setHud('tour')
  drawHud(pos, 1)
  return () => {
    clearTimeout(stampTimer)
    setHud('menu')
    hud.style.removeProperty('opacity')
    hud.inert = false
  }
}

export function ticket(pos: Node, paused: boolean) {
  const { index, name } = whereabouts(pos)
  el('preview-label').textContent = paused ? '已暂停' : '起点预览'
  el('counter').textContent = number(index) + ' / ' + stations.length.toString().padStart(2, '0')
  el('serial').textContent = number(index)
  el('destination').textContent = name
  el('elevation').textContent = 'EL ' + elevation(pos.y)
  if (!reduced.matches && !paused)
    el('ticket').animate(
      [
        { transform: 'translate(14px,28px) rotate(5deg)' },
        { transform: 'translate(-2px,-4px)' },
        { transform: 'none' },
      ],
      { duration: 250 },
    )
}

function announce(name: string, index: number, hint: string) {
  clearTimeout(stampTimer)
  stamp.classList.remove('show')
  el('signed').textContent = 'ZONE ' + number(index) + ' / 已进入'
  const title = name.split(' · ').at(-1)!
  el('stamp-title').replaceChildren(
    ...[...title.replaceAll(' ', '')].map((letter) => {
      const cutout = document.createElement('i')
      cutout.className = 'paper'
      cutout.textContent = letter
      return cutout
    }),
  )
  el('desc').textContent = hint
  // Restart the impact even on a quick return across the same threshold.
  void stamp.offsetWidth
  stamp.classList.add('show')
  stampTimer = window.setTimeout(() => stamp.classList.remove('show'), 2400)
}

export function setHud(mode: 'menu' | 'walk' | 'tour' | 'guide') {
  const auto = mode === 'tour'
  hud.hidden = mode === 'menu' || mode === 'guide'
  hud.classList.toggle('tour', auto)
  stamp.classList.remove('show')
  if (mode === 'menu') lastZone = ''
  if (hud.hidden) return
  el('modetext').textContent = auto ? '自动巡游' : '自由探索'
  el('modeen').textContent = auto ? 'AUTO TOUR' : 'FREE WALK'
  el('icon').innerHTML = auto
    ? '<path d="M14 16L34 31 14 46ZM34 16L54 31 34 46Z"/>'
    : '<circle cx="37" cy="14" r="5"/><path stroke="var(--blk)" fill="none" stroke-width="6" stroke-linecap="square" d="M18 30L23 24 33 22 29 34 37 40 39 49M34 23L40 30 48 31M28 35L24 43 15 47"/>'
}

function update(id: string, value: string) {
  const target = el(id)
  if (target.textContent !== value) target.textContent = value
}

export function drawHud(pos: Node, direction: number) {
  const { index, name, hint } = whereabouts(pos)
  update('location', name)
  update('num', number(index))
  update('height-value', elevation(pos.y))
  if (hud.hidden) return
  if (name !== lastZone) {
    announce(name, index, hint)
    lastZone = name
  }
  if (hud.classList.contains('tour')) {
    const percent = (100 * pos.s) / stops.end
    update('pct', Math.round(percent) + '%')
    update('next', (direction > 0 ? '▶ ' : '◀ ') + '下一站 · ' + nextStop(pos.s, direction))
    el('fill').style.width = percent.toFixed(2) + '%'
  }
}
