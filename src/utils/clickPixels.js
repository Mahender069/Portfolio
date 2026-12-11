const MIN_PIXELS = 12
const MAX_PIXELS = 18
const MAX_PARTICLES = 240
const MIN_TRAVEL = 28
const MAX_TRAVEL = 62
const MIN_DURATION = 500
const MAX_DURATION = 800
const MIN_SIZE = 3
const MAX_SIZE = 8
const MIN_GRAVITY = 10
const MAX_GRAVITY = 28

let canvas = null
let ctx = null
let rafId = null
let particles = []
let resizeBound = false

function resize() {
  if (!canvas || !ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.floor(window.innerWidth * dpr)
  canvas.height = Math.floor(window.innerHeight * dpr)
  canvas.style.width = `${window.innerWidth}px`
  canvas.style.height = `${window.innerHeight}px`
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}

function ensureCanvas() {
  if (canvas && document.body.contains(canvas)) return ctx

  canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.position = 'fixed'
  canvas.style.inset = '0'
  canvas.style.pointerEvents = 'none'
  canvas.style.zIndex = '9999'
  ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas = null
    return null
  }

  document.body.appendChild(canvas)
  resize()

  if (!resizeBound) {
    resizeBound = true
    window.addEventListener('resize', resize)
  }
  return ctx
}

function getColors() {
  const styles = window.getComputedStyle(document.documentElement)
  const foreground = styles.getPropertyValue('--foreground').trim()
  const muted = styles.getPropertyValue('--foreground-muted').trim()
  return [foreground || '#0a0a0a', muted || foreground || '#6b7280']
}

function frame(now) {
  rafId = null
  if (!ctx) return

  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
  particles = particles.filter((particle) => now - particle.start < particle.duration)

  for (const particle of particles) {
    const t = (now - particle.start) / particle.duration
    const eased = 1 - Math.pow(1 - t, 3)
    const distance = particle.travel * eased
    const x = particle.x + Math.cos(particle.angle) * distance
    const y = particle.y + Math.sin(particle.angle) * distance + particle.gravity * eased * eased
    const size = particle.size * (1 - t * 0.6)

    ctx.save()
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, (t - 0.55) / 0.45))
    ctx.fillStyle = particle.color
    ctx.fillRect(x - size / 2, y - size / 2, size, size)
    ctx.restore()
  }

  if (particles.length > 0) {
    rafId = window.requestAnimationFrame(frame)
  }
}

export function clearClickPixels() {
  particles = []
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId)
    rafId = null
  }
  if (ctx) ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
}

export function spawnClickPixels(clientX, clientY) {
  try {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return
    if (document.documentElement.classList.contains('theme-vt')) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (particles.length >= MAX_PARTICLES) return
    if (!ensureCanvas()) return

    const [foreground, muted] = getColors()
    const count = MIN_PIXELS + Math.floor(Math.random() * (MAX_PIXELS - MIN_PIXELS + 1))
    const now = performance.now()

    for (let index = 0; index < count; index += 1) {
      if (particles.length >= MAX_PARTICLES) break
      particles.push({
        x: clientX,
        y: clientY,
        angle: Math.random() * Math.PI * 2,
        travel: MIN_TRAVEL + Math.random() * (MAX_TRAVEL - MIN_TRAVEL),
        size: MIN_SIZE + Math.random() * (MAX_SIZE - MIN_SIZE),
        gravity: MIN_GRAVITY + Math.random() * (MAX_GRAVITY - MIN_GRAVITY),
        duration: MIN_DURATION + Math.random() * (MAX_DURATION - MIN_DURATION),
        start: now,
        color: Math.random() < 0.7 ? foreground : muted,
      })
    }

    if (rafId === null && particles.length > 0) {
      rafId = window.requestAnimationFrame(frame)
    }
  } catch {}
}
