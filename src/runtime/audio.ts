import type { Node as Position } from '../world/route.ts'
import { zoneAt } from '../world/route.ts'

function soundscape(ctx: AudioContext) {
  const master = ctx.createGain()
  master.gain.value = 0.55
  master.connect(ctx.destination)
  const mix = ctx.createGain()
  mix.connect(master)
  const wet = ctx.createGain()
  const room = ctx.createConvolver()
  function noise(seconds: number, impulse = false) {
    const b = ctx.createBuffer(impulse ? 2 : 1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate)
    let seed = 1783
    for (let j = 0; j < b.numberOfChannels; j++) {
      const samples = b.getChannelData(j)
      const decay = impulse ? Math.exp(-6 / b.length) : 1
      let amplitude = 1
      for (let i = 0; i < b.length; i++) {
        seed ^= seed << 13
        seed ^= seed >>> 17
        seed ^= seed << 5
        samples[i] = (seed / 2147483648) * amplitude
        amplitude *= decay
      }
    }
    return b
  }
  wet.gain.value = 0.16
  mix.connect(room).connect(wet).connect(master)
  const reverbTimer = setTimeout(() => {
    try {
      if (ctx.state !== 'closed') room.buffer = noise(1.65, true)
    } catch {
      /* AudioContext closed or unavailable */
    }
  }, 0)
  function sourceAt(x: number, y: number, z: number) {
    const emitter = ctx.createPanner()
    emitter.positionX.value = x
    emitter.positionY.value = y
    emitter.positionZ.value = z
    emitter.refDistance = 2
    emitter.connect(mix)
    return emitter
  }
  const motor = sourceAt(59, -14.6, 163)
  const drip = sourceAt(55, -15, 178)
  function tone(out: AudioNode, hz: number, volume: number, duration?: number) {
    const osc = ctx.createOscillator()
    osc.frequency.value = hz
    const level = ctx.createGain()
    level.gain.value = volume
    osc.connect(level).connect(out)
    osc.start()
    if (duration) {
      level.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration)
      osc.stop(ctx.currentTime + duration)
      osc.onended = () => level.disconnect()
    }
    return osc
  }
  tone(motor, 64, 0.095)
  tone(motor, 129, 0.034)
  const air = ctx.createBufferSource()
  air.buffer = noise(3)
  air.loop = true
  const filter = ctx.createBiquadFilter()
  filter.frequency.value = 330
  const vent = ctx.createGain()
  vent.gain.value = 0.12
  air.connect(filter).connect(vent).connect(mix)
  air.start()
  let walked = 0,
    nextDrop = 0,
    left = true
  const ear = ctx.listener
  let lastShaft: boolean | undefined, lastHeight = Infinity
  return {
    dispose() {
      clearTimeout(reverbTimer)
    },
    reset() {
      walked = 0
    },
    update(p: Position, yaw: number, pitch: number, distance: number) {
      const now = ctx.currentTime
      const shaft = zoneAt(p) === 'shaft'
      ear.positionX.value = p.x
      ear.positionY.value = p.y + 1.62
      ear.positionZ.value = p.z
      ear.forwardX.value = Math.sin(yaw) * Math.cos(pitch)
      ear.forwardY.value = Math.sin(pitch)
      ear.forwardZ.value = -Math.cos(yaw) * Math.cos(pitch)
      if (lastShaft !== shaft || Math.abs(p.y - lastHeight) > 0.25) {
        wet.gain.setTargetAtTime(shaft ? 0.48 - 0.008 * p.y : 0.16, now, 0.28)
        vent.gain.setTargetAtTime(shaft ? 0.18 : 0.12, now, 0.2)
        lastShaft = shaft
        lastHeight = p.y
      }
      if (shaft && p.y < -9 && now >= nextDrop) {
        const drop = tone(drip, 870, 0.085, 0.23)
        drop.frequency.exponentialRampToValueAtTime(1610, now + 0.052)
        nextDrop = now + 2.3 + Math.random() * 3
      }
      walked += distance
      const stride = shaft ? 0.62 : 0.79
      if (walked >= stride) {
        walked %= stride
        left = !left
        const thud = tone(mix, left ? 92 : 84, 0.125, 0.16)
        thud.frequency.exponentialRampToValueAtTime(46, now + 0.09)
        // A short burst from the ventilation noise supplies the shoe impact.
        const impact = ctx.createBufferSource()
        impact.buffer = air.buffer
        const envelope = ctx.createGain()
        envelope.gain.value = shaft ? 0.052 : 0.035
        envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.075)
        impact.connect(envelope).connect(mix)
        impact.start(now, left ? 0.3 : 0.8, 0.08)
        impact.onended = () => envelope.disconnect()
        if (shaft) tone(mix, left ? 682 : 728, 0.032, 0.19)
        else tone(mix, 215, 0.038, 0.084)
      }
    },
  }
}

export function createSound(button: HTMLButtonElement) {
  let ctx: AudioContext | undefined
  let graph: ReturnType<typeof soundscape> | undefined
  let muted = false,
    active = false
  try {
    muted = localStorage.getItem('btw-muted') === '1'
  } catch {
    /* storage disabled */
  }
  function label() {
    button.setAttribute('aria-pressed', String(!muted))
    button.textContent = muted ? '声音 关' : '声音 开'
  }
  function unavailable() {
    button.textContent = '无音频'
    button.disabled = true
    graph?.dispose()
    if (ctx) void ctx.close().catch(() => {})
    ctx = graph = undefined
  }
  function sync() {
    if (button.disabled) return
    graph?.reset()
    if (muted || !active) {
      if (ctx) void ctx.suspend().catch(unavailable)
      return
    }
    try {
      if (!ctx) {
        ctx = new AudioContext({ sampleRate: 48000 })
        graph = soundscape(ctx)
      }
      void ctx.resume().catch(unavailable)
    } catch {
      unavailable()
    }
  }
  button.onclick = () => {
    muted = !muted
    try {
      localStorage.setItem('btw-muted', muted ? '1' : '0')
    } catch {
      /* session only */
    }
    label()
    sync()
  }
  label()
  return {
    play(value: boolean) {
      active = value
      sync()
    },
    reset() {
      graph?.reset()
    },
    update(p: Position, yaw: number, pitch: number, distance: number) {
      if (active && !muted) graph?.update(p, yaw, pitch, distance)
    },
  }
}
