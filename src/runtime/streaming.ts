import type { Camera, Scene, WebGLRenderer } from 'three'
import {
  artFiles,
  loadArt,
  residentTextureBytes,
  type ArtZone,
  type PreparedPack,
} from '../materials/corridor.ts'
import { zoneAt, type Node } from '../world/route.ts'
import { createVisibility } from './visibility.ts'
import type { Batch } from './batches.ts'

const zones = Object.keys(artFiles) as ArtZone[]
const labels = {
  'transition-01': 'transition',
  shaft: 'shaft',
  'corridor-02': 'corridor',
}

// Keep both ends of an open doorway ready, even when looking away.
// The middle of the helix separates the two prefetch windows.
export function demand(p: Node): ArtZone[] {
  const zone = zoneAt(p)
  if (zone === 'transition-01') return ['transition-01', 'shaft']
  if (zone === 'shaft') {
    if (p.y >= 2) return ['shaft', 'transition-01']
    if (p.y <= -6) return ['shaft', 'corridor-02']
    return ['shaft']
  }
  return ['corridor-02', 'shaft']
}

export function needsDoorFallback(zone: ArtZone, target: ArtZone[], p: Node) {
  if (zone === target[0]) return true
  if (zone === 'shaft' && target.includes('shaft')) return true
  if (zone === 'transition-01' && target.includes('transition-01') && p.y >= 10) return true
  return zone === 'corridor-02' && target.includes('corridor-02') && p.y <= -13
}

type Layer = Awaited<ReturnType<typeof loadArt>>
type InitialPrepared = { zone: ArtZone; promise: Promise<PreparedPack>; abort: () => void } | null

export async function streamArt(
  scene: Scene,
  renderer: WebGLRenderer,
  permanent: Batch[],
  fallbackFor: (zone: ArtZone) => Batch[],
  start: Node,
  invalidate: () => void,
  white: boolean,
  initialPrepared: InitialPrepared = null,
) {
  const active: Batch[] = []
  const cull = createVisibility(active)
  const resident = new Map<ArtZone, Layer>()
  const pending = new Map<ArtZone, AbortController>()
  const failed = new Set<ArtZone>()
  const timers = new Map<ArtZone, number>()
  const status = document.body.dataset
  const builtFallback = new Set<ArtZone>()
  let currentPos = start
  let currentTarget = demand(start)
  const initial = currentTarget[0]
  let startupPending = !white && !!initial

  function ensureFallback(zone: ArtZone) {
    builtFallback.add(zone)
    return fallbackFor(zone)
  }

  function needsWhiteNow(zone: ArtZone) {
    if (white || builtFallback.has(zone) || failed.has(zone)) return true
    if (zone === initial && startupPending) return false
    return needsDoorFallback(zone, currentTarget, currentPos)
  }

  function syncTextureBytes() {
    let bytes = residentTextureBytes()
    for (const layer of resident.values()) bytes += layer.localBytes
    const next = String(Math.round(bytes))
    if (status.textureBytes !== next) status.textureBytes = next
  }

  function refresh() {
    active.length = 0
    active.push(...permanent)
    for (const zone of zones) {
      const layer = resident.get(zone)
      if (layer) {
        if (builtFallback.has(zone)) for (const b of fallbackFor(zone)) b.mesh.visible = false
        active.push(...layer.batches)
        status[labels[zone]] = 'art'
      } else {
        if (needsWhiteNow(zone)) active.push(...ensureFallback(zone))
        status[labels[zone]] = pending.has(zone) ? 'loading' : 'white'
      }
    }
    syncTextureBytes()
    invalidate()
  }

  function release(zone: ArtZone) {
    clearTimeout(timers.get(zone))
    timers.delete(zone)
    const layer = resident.get(zone)
    if (!layer || layer.batches.some((b) => b.mesh.visible)) return
    layer.dispose()
    resident.delete(zone)
    refresh()
  }

  async function request(zone: ArtZone, background = true, prepared?: Promise<PreparedPack>) {
    if (resident.has(zone) || pending.has(zone) || failed.has(zone)) return
    const controller = new AbortController()
    if (prepared && initialPrepared?.zone === zone) {
      controller.signal.addEventListener('abort', () => initialPrepared.abort(), { once: true })
    }
    pending.set(zone, controller)
    status[labels[zone]] = 'loading'
    // A stalled optional transfer must not hold the startup screen indefinitely.
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    try {
      const layer = await loadArt(
        renderer,
        zone,
        controller.signal,
        background,
        prepared,
        () => clearTimeout(timeout),
      )
      if (controller.signal.aborted) return layer.dispose()
      for (const b of layer.batches) scene.add(b.mesh)
      resident.set(zone, layer)
    } catch (error) {
      if (pending.get(zone) === controller) {
        failed.add(zone)
        console.warn(zone + ' 视觉资源不可用，已切换到白模', error)
      }
    } finally {
      clearTimeout(timeout)
      if (pending.get(zone) === controller) {
        pending.delete(zone)
        if (zone === initial) startupPending = false
        refresh()
      } else {
        syncTextureBytes()
      }
    }
  }

  refresh()
  if (!white && initial)
    await request(initial, false, initialPrepared?.zone === initial ? initialPrepared.promise : undefined)
  startupPending = false
  return (camera: Camera, p: Node, ready: boolean) => {
    const target = demand(p)
    currentPos = p
    currentTarget = target
    if (!white && target.some((zone) => !resident.has(zone) && !builtFallback.has(zone) && needsWhiteNow(zone)))
      refresh()
    cull(camera, p)
    if (white || !ready) return
    for (const zone of zones) {
      const layer = resident.get(zone)
      if (target.includes(zone) || layer?.batches.some((b) => b.mesh.visible)) {
        clearTimeout(timers.get(zone))
        timers.delete(zone)
        continue
      }
      failed.delete(zone)
      if (pending.has(zone)) {
        pending.get(zone)!.abort()
        pending.delete(zone)
        status[labels[zone]] = 'white'
      }
      if (layer && !timers.has(zone))
        timers.set(
          zone,
          window.setTimeout(() => release(zone), 1500),
        )
    }
    for (const zone of target) {
      if (resident.has(zone) || failed.has(zone)) continue
      if (pending.has(zone)) break
      // A station jump can bypass the entire stairwell. Reclaim a hidden
      // layer early if waiting for its timer would load all three packs.
      if (resident.size + pending.size >= 2) {
        const hidden = timers.keys().next().value
        if (hidden) release(hidden)
      }
      void request(zone)
      break
    }
  }
}
