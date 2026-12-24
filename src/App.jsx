import { useState, useEffect, useCallback, useMemo } from 'react'
import { flushSync } from 'react-dom'
import Dock from './components/Dock'
import MainLayout from './layouts/MainLayout'
import usePullTransition from './hooks/usePullTransition'
import { playClickSound } from './utils/clickSound'
import { clearClickPixels, spawnClickPixels } from './utils/clickPixels'
import Hero from './sections/Hero'
import Experience from './sections/Experience'
import Projects from './sections/Projects'
import Skills from './sections/Skills'
import Contact from './sections/Contact'
import Footer from './sections/Footer'

const THEME_COLOR = { dark: '#101010', light: '#F5F7FA' }
const SITE_TITLE = 'Mahender'

function getInitialTheme() {
  if (typeof window === 'undefined') return 'dark'
  let stored = null
  try {
    stored = localStorage.getItem('theme')
  } catch {}
  if (stored === 'light' || stored === 'dark') return stored
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function syncTheme(theme) {
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  try {
    localStorage.setItem('theme', theme)
  } catch {}
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute('content', THEME_COLOR[theme])
  })
}

export default function App() {
  const [theme, setThemeState] = useState(getInitialTheme)
  const { run: runPullTransition } = usePullTransition()

  useEffect(() => {
    syncTheme(theme)
  }, [theme])

  useEffect(() => {
    const handleVisibilityChange = () => {
      document.title =
        document.visibilityState === 'hidden' ? "I'm waiting for you..." : SITE_TITLE
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    handleVisibilityChange()
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  useEffect(() => {
    const onClick = (e) => {
      if (!e.isTrusted) return
      playClickSound(e.clientX)
    }
    const onPointerDown = (e) => {
      if (!e.isTrusted || e.button !== 0) return
      if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
      if (e.target?.closest?.('[data-theme-toggle]')) return
      spawnClickPixels(e.clientX, e.clientY)
    }
    document.addEventListener('click', onClick, { capture: true })
    document.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => {
      document.removeEventListener('click', onClick, { capture: true })
      document.removeEventListener('pointerdown', onPointerDown, { capture: true })
    }
  }, [])

  useEffect(() => {
    let timeoutId = null
    let idleId = null

    const loadSwarm = () => {
      if (document.querySelector('script[data-swarm-cursors]')) return
      const script = document.createElement('script')
      script.src = '/swarm-cursors.js'
      script.async = true
      script.dataset.swarmCursors = ''
      document.body.appendChild(script)
    }

    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(loadSwarm, { timeout: 5000 })
    } else {
      timeoutId = window.setTimeout(loadSwarm, 3000)
    }

    return () => {
      if (idleId && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId)
      if (timeoutId) window.clearTimeout(timeoutId)
    }
  }, [])

  const toggleTheme = useCallback(
    (event) => {
      const next = theme === 'dark' ? 'light' : 'dark'
      const root = document.documentElement
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

      const applyImmediately = () => {
        root.classList.add('theme-vt')
        flushSync(() => setThemeState(next))
        syncTheme(next)
        requestAnimationFrame(() => root.classList.remove('theme-vt'))
      }

      if (reduce) {
        applyImmediately()
        return
      }

      let x = event?.clientX
      let y = event?.clientY
      if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) {
        const rect = event?.currentTarget?.getBoundingClientRect?.()
        x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
        y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
      }

      clearClickPixels()

      const beginBackground = () => {
        root.classList.add('theme-vt')
        document.body.style.backgroundColor = THEME_COLOR[next]
      }

      const commitTheme = () => {
        document.body.style.backgroundColor = ''
        root.classList.remove('theme-vt')
        flushSync(() => setThemeState(next))
        syncTheme(next)
      }

      const abortBackground = () => {
        document.body.style.backgroundColor = ''
        root.classList.remove('theme-vt')
      }

      runPullTransition({
        origin: { x, y },
        fromColor: THEME_COLOR[theme],
        beginBackground,
        commitTheme,
        abortBackground,
        fallback: applyImmediately,
      })
    },
    [theme, runPullTransition]
  )

  const page = useMemo(
    () => (
      <MainLayout>
        <main
          id="content"
          tabIndex={-1}
          className="flex w-full flex-1 flex-col gap-12 md:gap-16"
        >
          <Hero />
          <Experience />
          <Projects />
          <Skills />
          <Contact />
        </main>
        <Footer />
      </MainLayout>
    ),
    []
  )

  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:border focus:border-[var(--border)] focus:bg-[var(--surface)] focus:px-4 focus:py-2 focus:font-mono focus:text-meta focus:text-[var(--foreground)]"
      >
        Skip to content
      </a>
      <Dock onToggleTheme={toggleTheme} theme={theme} />
      {page}
    </>
  )
}
