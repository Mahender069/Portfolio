import { useCallback, useEffect, useRef } from 'react'

const REVEAL_MS = 1800
const WAVE_BIAS = 0.96
const JITTER = 0.03
const FEATHER = 0.2

const smootherstep = (t) => t * t * t * (t * (t * 6 - 15) + 10)

function noise(col, row, seed) {
  const value = Math.sin(col * 127.1 + row * 311.7 + seed * 74.7) * 43758.5453
  return value - Math.floor(value)
}

export default function usePixelTransition() {
  const busyRef = useRef(false)
  const cancelRef = useRef(null)

  const cancel = useCallback(() => {
    const skip = cancelRef.current
    if (skip) skip()
  }, [])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') cancel()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      cancel()
    }
  }, [cancel])

  const run = useCallback(({ applyTheme, onDone }) => {
    if (busyRef.current) return false
    if (typeof document.startViewTransition !== 'function') return false

    const root = document.documentElement
    const vw = window.innerWidth
    const vh = window.innerHeight
    const cell = Math.max(6, Math.min(10, Math.round(vw / 160)))
    const cols = Math.ceil(vw / cell)
    const rows = Math.ceil(vh / cell)
    const total = cols * rows

    const mask = document.createElement('canvas')
    mask.width = cols
    mask.height = rows
    const ctx = mask.getContext('2d')

    if (!ctx) {
      applyTheme?.()
      requestAnimationFrame(() => onDone?.())
      return false
    }

    busyRef.current = true

    const image = ctx.createImageData(cols, rows)
    const seed = Math.random() * 997
    const duration = REVEAL_MS + Math.random() * 350
    const thresholds = new Float32Array(total)

    const diagonal = Math.SQRT1_2
    const maxExtent = (vw + vh) * diagonal

    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const x = (col + 0.5) * cell
        const y = (row + 0.5) * cell
        const sweep = Math.min(1, Math.max(0, ((x + y) * diagonal) / maxExtent))
        thresholds[row * cols + col] = Math.min(
          1,
          sweep * WAVE_BIAS + noise(col, row, seed) * JITTER
        )
      }
    }

    const data = image.data

    const publishMask = () => {
      ctx.putImageData(image, 0, 0)
      root.style.setProperty('--theme-mask', `url(${mask.toDataURL('image/png')})`)
    }

    root.style.setProperty('--theme-duration', `${duration}ms`)
    publishMask()

    let raf = 0
    let transition
    let finished = false

    const cleanup = () => {
      if (finished) return
      finished = true
      if (raf) window.cancelAnimationFrame(raf)
      raf = 0
      cancelRef.current = null
      busyRef.current = false
      root.style.removeProperty('--theme-mask')
      root.style.removeProperty('--theme-duration')
      onDone?.()
    }

    const skip = () => {
      transition?.skipTransition()
      cleanup()
    }

    cancelRef.current = skip

    try {
      transition = document.startViewTransition(() => {
        root.classList.add('theme-vt')
        applyTheme?.()
      })
    } catch (error) {
      console.error(error)
      cleanup()
      return false
    }

    transition.ready
      .then(() => {
        if (finished) return
        const startedAt = performance.now()

        const step = (now) => {
          const t = Math.min(1, (now - startedAt) / duration)
          const progress = smootherstep(t)
          let changed = false

          for (let idx = 0; idx < total; idx += 1) {
            const alpha = idx * 4 + 3
            const target =
              t >= 1
                ? 255
                : Math.round(
                    Math.min(1, Math.max(0, (progress - thresholds[idx]) / FEATHER)) * 255
                  )

            if (data[alpha] !== target) {
              data[alpha] = target
              changed = true
            }
          }

          if (changed) publishMask()

          if (t < 1) {
            raf = window.requestAnimationFrame(step)
          } else {
            raf = 0
          }
        }

        raf = window.requestAnimationFrame(step)
      })
      .catch(() => {})

    transition.finished.then(cleanup, cleanup)

    return true
  }, [])

  return { run }
}
