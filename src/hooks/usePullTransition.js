import { useCallback, useEffect, useRef } from 'react'
import { createDrainRenderer } from '../utils/drainRenderer'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const DURATION = 1500
const COMMIT_AT = 0.88

function solidSnapshot(color) {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1, 1)
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const width = window.innerWidth
  const height = window.innerHeight
  return {
    canvas,
    width,
    height,
    dpr,
    backingWidth: Math.max(1, Math.round(width * dpr)),
    backingHeight: Math.max(1, Math.round(height * dpr)),
  }
}

export default function usePullTransition() {
  const busyRef = useRef(false)
  const cancelRef = useRef(null)
  const rendererRef = useRef(null)
  const mountedRef = useRef(false)

  const ensureRenderer = useCallback(() => {
    if (rendererRef.current) return rendererRef.current
    const renderer = createDrainRenderer({
      onContextLost: () => {
        if (rendererRef.current === renderer) {
          rendererRef.current = null
          renderer.destroy()
        }
        cancelRef.current?.()
      },
    })
    if (renderer) rendererRef.current = renderer
    return renderer
  }, [])

  const destroyRenderer = useCallback(() => {
    const renderer = rendererRef.current
    rendererRef.current = null
    renderer?.destroy()
  }, [])

  const cancel = useCallback(() => {
    cancelRef.current?.()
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

  useEffect(() => {
    mountedRef.current = true
    let disposed = false
    let idleId = null
    let timeoutId = null

    const prewarm = () => {
      if (disposed || !mountedRef.current) return
      const renderer = ensureRenderer()
      if (renderer) {
        renderer.setSnapshot(solidSnapshot('#000000'))
        renderer.setOrigin(window.innerWidth / 2, window.innerHeight / 2)
        renderer.render(0)
      }
    }

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(prewarm, { timeout: 2500 })
    } else {
      timeoutId = window.setTimeout(prewarm, 800)
    }

    return () => {
      disposed = true
      mountedRef.current = false
      if (idleId && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId)
      }
      if (timeoutId) window.clearTimeout(timeoutId)
      destroyRenderer()
    }
  }, [ensureRenderer, destroyRenderer])

  const run = useCallback(
    ({ origin, fromColor, beginBackground, commitTheme, abortBackground, fallback }) => {
      if (busyRef.current) return false

      const vw = window.innerWidth
      const vh = window.innerHeight
      const hasOrigin = Number.isFinite(origin?.x) && Number.isFinite(origin?.y)
      const x = hasOrigin ? clamp(origin.x, 0, vw) : vw / 2
      const y = hasOrigin ? clamp(origin.y, 0, vh) : vh / 2
      const color = fromColor || getComputedStyle(document.body).backgroundColor

      busyRef.current = true

      let finished = false
      let rafId = 0
      let drain = null
      let committed = false
      let backgroundStarted = false

      const cleanup = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
        if (drain) {
          drain.hide()
          drain = null
        }
        if (backgroundStarted && !committed) abortBackground?.()
      }

      const finish = () => {
        if (finished) return
        finished = true
        cleanup()
        cancelRef.current = null
        busyRef.current = false
      }

      const fail = () => {
        if (finished) return
        finished = true
        cleanup()
        cancelRef.current = null
        busyRef.current = false
        fallback?.()
      }

      try {
        drain = ensureRenderer()
        if (!drain) {
          fail()
          return false
        }
        drain.setSnapshot(solidSnapshot(color))
        drain.setOrigin(x, y)
        if (!drain.show()) {
          drain = null
          fail()
          return false
        }
        drain.render(0)
        backgroundStarted = true
        beginBackground?.()
      } catch (error) {
        console.error(error)
        fail()
        return false
      }

      cancelRef.current = finish
      const start = performance.now()
      const tick = (now) => {
        if (finished || !drain) return
        const t = Math.min(1, (now - start) / DURATION)
        drain.render(t)
        if (!committed && t >= COMMIT_AT) {
          committed = true
          try {
            commitTheme?.()
          } catch (error) {
            console.error(error)
          }
        }
        if (t < 1) rafId = window.requestAnimationFrame(tick)
        else finish()
      }
      rafId = window.requestAnimationFrame(tick)
      return true
    },
    [ensureRenderer]
  )

  return { run }
}
