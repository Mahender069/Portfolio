let ctx = null
let noiseBuffer = null

function ensureCtx() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext
  if (!AudioCtor) return null
  if (!ctx || ctx.state === 'closed') ctx = new AudioCtor()
  return ctx
}

function getNoiseBuffer(audio) {
  if (noiseBuffer) return noiseBuffer

  const length = Math.floor(audio.sampleRate * 0.2)
  const buffer = audio.createBuffer(1, length, audio.sampleRate)
  const data = buffer.getChannelData(0)

  for (let index = 0; index < length; index += 1) {
    data[index] = Math.random() * 2 - 1
  }

  noiseBuffer = buffer
  return buffer
}

function addNoise(audio, destination, when, duration, frequency, q, volume) {
  const source = audio.createBufferSource()
  const buffer = getNoiseBuffer(audio)
  source.buffer = buffer

  const maxOffset = Math.max(0, buffer.duration - duration)
  const offset = Math.random() * maxOffset

  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(frequency, when)
  filter.Q.setValueAtTime(q, when)

  const gain = audio.createGain()
  gain.gain.setValueAtTime(volume, when)
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration)

  source.connect(filter).connect(gain).connect(destination)
  source.start(when, offset, duration)
  source.stop(when + duration + 0.005)
}

function addTone(audio, destination, when, duration, startFrequency, endFrequency, type, volume) {
  const oscillator = audio.createOscillator()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(startFrequency, when)
  oscillator.frequency.exponentialRampToValueAtTime(endFrequency, when + duration * 0.7)

  const gain = audio.createGain()
  gain.gain.setValueAtTime(volume, when)
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration)

  oscillator.connect(gain).connect(destination)
  oscillator.start(when)
  oscillator.stop(when + duration + 0.005)
}

function scheduleClick(audio, pan) {
  const now = audio.currentTime + 0.001
  const variation = 0.97 + Math.random() * 0.06

  const master = audio.createGain()
  master.gain.setValueAtTime(0.58, now)

  if (typeof audio.createStereoPanner === 'function') {
    const panner = audio.createStereoPanner()
    panner.pan.setValueAtTime(pan, now)
    master.connect(panner).connect(audio.destination)
  } else {
    master.connect(audio.destination)
  }

  addNoise(audio, master, now, 0.016, 3400 * variation, 0.75, 0.13)
  addTone(audio, master, now + 0.002, 0.065, 205 * variation, 158 * variation, 'sine', 0.17)
  addTone(audio, master, now + 0.006, 0.028, 1510 * variation, 1420 * variation, 'triangle', 0.05)
}

export function playClickSound(clientX) {
  try {
    const audio = ensureCtx()
    if (!audio) return

    const viewportWidth = window.innerWidth || 1
    const position = Number.isFinite(clientX) ? clientX / viewportWidth - 0.5 : 0
    const pan = Math.max(-0.35, Math.min(0.35, position * 0.7))

    if (audio.state === 'suspended') {
      audio.resume().then(() => scheduleClick(audio, pan)).catch(() => {})
      return
    }

    scheduleClick(audio, pan)
  } catch {}
}
