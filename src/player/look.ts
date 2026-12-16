// Browser pointer lock can report cursor warps as motion. Never carry excess
// motion into a later frame or integrate it as angular velocity.
export function relativeMotion() {
  let x = 0,
    y = 0,
    jumps = 0,
    idle = 0,
    sweepX = 0,
    sweepY = 0
  function reset() {
    x = y = jumps = idle = sweepX = sweepY = 0
  }
  return {
    reset,
    add(dx: number, dy: number) {
      if (!Number.isFinite(dx + dy) || Math.hypot(dx, dy) > 240) {
        jumps++
        return
      }
      x += dx * 0.0016
      y += dy * 0.0016
    },
    take(dt: number) {
      if (x || y) idle = 0
      else idle += dt
      // Forget older deltas so a deliberate slow 360° turn never unlocks.
      const decay = Math.exp(-dt / 0.32)
      sweepX = sweepX * decay + x
      sweepY = sweepY * decay + y
      const runaway = jumps >= 3 || Math.hypot(sweepX, sweepY) > Math.PI * 1.6
      const limit = 2 * Math.PI * Math.min(dt, 1 / 30)
      const scale = Math.min(1, limit / Math.max(Math.hypot(x, y), 1e-9))
      const step = { yaw: x * scale, pitch: y * scale, runaway }
      x = y = 0
      if (idle > 0.18 || runaway) reset()
      return step
    },
  }
}

export function createLook(
  canvas: HTMLCanvasElement,
  walking: () => boolean,
  turn: (x: number, y: number) => void,
  onUnlock: () => void,
) {
  const motion = relativeMotion()
  let drag: { id: number; x: number; y: number } | undefined
  let locked = false,
    dragOnly = false
  function reset() {
    motion.reset()
    const id = drag?.id
    drag = undefined
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
  }
  async function lock() {
    if (!walking() || dragOnly || document.pointerLockElement || !canvas.requestPointerLock) return
    try {
      await canvas.requestPointerLock({ unadjustedMovement: true })
    } catch (error) {
      if (
        error instanceof DOMException &&
        error.name === 'NotSupportedError' &&
        walking() &&
        !dragOnly
      ) {
        try {
          await canvas.requestPointerLock()
        } catch {
          /* drag remains available */
        }
      }
    }
  }
  function release() {
    dragOnly = true
    reset()
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  document.addEventListener('pointerlockchange', () => {
    const wasLocked = locked
    locked = document.pointerLockElement === canvas
    reset()
    if (locked && (!walking() || dragOnly)) document.exitPointerLock()
    if (wasLocked && !locked && walking() && !dragOnly) onUnlock()
  })
  document.addEventListener('mousemove', (e) => {
    if (walking() && locked && !dragOnly && document.pointerLockElement === canvas)
      motion.add(e.movementX, e.movementY)
  })
  // Unlocked drag only uses coordinates of the captured pointer. Ignore the
  // compatibility mouse events and clear capture on all cancellation paths.
  canvas.addEventListener('pointerdown', (e) => {
    if (!walking() || document.pointerLockElement || drag || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !walking() || document.pointerLockElement) return
    if (!(e.buttons & 1)) return reset()
    turn((e.clientX - drag.x) * 0.0022, (e.clientY - drag.y) * 0.0022)
    drag.x = e.clientX
    drag.y = e.clientY
  })
  function cancel(e: PointerEvent) {
    if (e.pointerId === drag?.id) reset()
  }
  canvas.addEventListener('pointerup', cancel)
  canvas.addEventListener('pointercancel', cancel)
  canvas.addEventListener('lostpointercapture', cancel)
  return {
    lock,
    reset,
    toggle() {
      if (locked) return release()
      dragOnly = false
      reset()
      void lock()
    },
    update(dt: number) {
      if (!locked || dragOnly) return
      const step = motion.take(dt)
      if (step.runaway) return release()
      turn(step.yaw, step.pitch)
    },
  }
}
