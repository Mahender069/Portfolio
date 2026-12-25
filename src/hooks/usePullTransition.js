import { useCallback, useEffect, useRef } from 'react'
import { captureScreenSnapshot, snapshotSignature } from '../utils/screenSnapshot'
import { createDrainRenderer } from '../utils/drainRenderer'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const DURATION = 2300

export default function usePullTransition() {
  const busyRef = useRef(false)
  const cancelRef = useRef(null)
  const snapshotRef = useRef(null)
  const rendererRef = useRef(null)
  const mountedRef = useRef(false)
  const primeSeqRef = useRef(0)
  const scheduledPrimeRef = useRef(null)

  const cancelScheduledPrime = useCallback(() => {
    const pending = scheduledPrimeRef.current
    if (!pending) return
    scheduledPrimeRef.current = null
    if (pending.type === 'idle') window.cancelIdleCallback?.(pending.id)
    else window.clearTimeout(pending.id)
  }, [])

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

  const prime = useCallback(() => {
    if (!mountedRef.current || busyRef.current) return
    const seq = ++primeSeqRef.current
    captureScreenSnapshot()
      .then((snapshot) => {
        if (!mountedRef.current || busyRef.current) return
        if (seq !== primeSeqRef.current) return
        if (snapshot.signature !== snapshotSignature()) return
        snapshotRef.current = snapshot
        const renderer = ensureRenderer()
        if (renderer) {
          renderer.setSnapshot(snapshot)
          renderer.setOrigin(window.innerWidth / 2, window.innerHeight / 2)
          renderer.render(0)
        }
      })
      .catch(() => {})
  }, [ensureRenderer])

  const schedulePrime = useCallback(
    (delay = 0) => {
      if (!mountedRef.current) return
      cancelScheduledPrime()
      const run = () => {
        scheduledPrimeRef.current = null
        prime()
      }
      if (delay > 0) {
        scheduledPrimeRef.current = { type: 'timeout', id: window.setTimeout(run, delay) }
      } else if (typeof window.requestIdleCallback === 'function') {
        scheduledPrimeRef.current = {
          type: 'idle',
          id: window.requestIdleCallback(run, { timeout: 2000 }),
        }
      } else {
        scheduledPrimeRef.current = { type: 'timeout', id: window.setTimeout(run, 500) }
      }
    },
    [prime, cancelScheduledPrime]
  )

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
    let scrollTimer = 0

    const startInitialPrime = () => {
      const fonts = document.fonts ? document.fonts.ready : Promise.resolve()
      fonts.then(() => {
        if (!disposed) schedulePrime(0)
      })
    }

    if (document.readyState === 'complete') startInitialPrime()
    else window.addEventListener('load', startInitialPrime, { once: true })

    const onScroll = () => {
      if (scrollTimer) window.clearTimeout(scrollTimer)
      scrollTimer = window.setTimeout(() => {
        scrollTimer = 0
        schedulePrime(200)
      }, 100)
    }
    const onResize = () => schedulePrime(250)

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)

    return () => {
      disposed = true
      window.removeEventListener('load', startInitialPrime)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      if (scrollTimer) window.clearTimeout(scrollTimer)
      mountedRef.current = false
      primeSeqRef.current += 1
      cancelScheduledPrime()
      snapshotRef.current = null
      destroyRenderer()
    }
  }, [schedulePrime, cancelScheduledPrime, destroyRenderer])

  const run = useCallback(
    ({ applyTheme, onDone, fallback, origin }) => {
      if (busyRef.current) return false

      const vw = window.innerWidth
      const vh = window.innerHeight
      const hasOrigin = Number.isFinite(origin?.x) && Number.isFinite(origin?.y)
      const x = hasOrigin ? clamp(origin.x, 0, vw) : vw / 2
      const y = hasOrigin ? clamp(origin.y, 0, vh) : vh / 2

      busyRef.current = true
      primeSeqRef.current += 1
      cancelScheduledPrime()

      let finished = false
      let rafId = 0
      let drain = null

      const cleanup = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
        if (drain) {
          drain.hide()
          drain = null
        }
      }

      const finish = () => {
        if (finished) return
        finished = true
        cleanup()
        cancelRef.current = null
        busyRef.current = false
        onDone?.()
        schedulePrime(0)
      }

      const fail = () => {
        if (finished) return
        finished = true
        cleanup()
        cancelRef.current = null
        busyRef.current = false
        fallback?.()
        schedulePrime(0)
      }

      const abortPending = () => {
        if (finished) return
        finished = true
        cancelRef.current = null
        busyRef.current = false
        schedulePrime(0)
      }

      const begin = (snapshot) => {
        drain = ensureRenderer()
        if (!drain) return false
        try {
          drain.setSnapshot(snapshot)
          drain.setOrigin(x, y)
          if (!drain.show()) {
            drain = null
            return false
          }
          drain.render(0)
          applyTheme?.()
        } catch (error) {
          console.error(error)
          cleanup()
          return false
        }

        cancelRef.current = finish
        const start = performance.now()
        const tick = (now) => {
          if (finished || !drain) return
          const t = Math.min(1, (now - start) / DURATION)
          drain.render(t)
          if (t < 1) rafId = window.requestAnimationFrame(tick)
          else finish()
        }
        rafId = window.requestAnimationFrame(tick)
        return true
      }

      const cached = snapshotRef.current
      if (cached && cached.signature === snapshotSignature()) {
        if (begin(cached)) return true
        fail()
        return false
      }

      cancelRef.current = abortPending
      captureScreenSnapshot()
        .then((snapshot) => {
          if (finished) return
          if (snapshot.signature !== snapshotSignature()) {
            fail()
            return
          }
          snapshotRef.current = snapshot
          if (!begin(snapshot)) fail()
        })
        .catch(() => fail())

      return true
    },
    [ensureRenderer, schedulePrime, cancelScheduledPrime]
  )

  return { run }
}
