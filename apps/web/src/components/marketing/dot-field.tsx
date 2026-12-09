import { useEffect, useRef } from 'react'

const SPACING = 22
const BASE_STRENGTH = 0.1
const SCROLL_PARALLAX = 0.4
const TARGET_COVERAGE = 0.58
const EDGE_FALLOFF = 0.52
const TIME_SCALE = 6
const DRIFT = 0.09

// Anchor points (fractions of width and of one vertical period) spread so each viewport holds
// two or three clusters with open space between them.
const CLUSTERS = [
  { x: 0.2, y: 0.18 },
  { x: 0.74, y: 0.4 },
  { x: 0.4, y: 0.8 },
]

function hash(ix: number, iy: number, iz: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

const smooth = (t: number) => t * t * (3 - 2 * t)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function noise3(x: number, y: number, z: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const iz = Math.floor(z)
  const fx = smooth(x - ix)
  const fy = smooth(y - iy)
  const fz = smooth(z - iz)

  const x00 = lerp(hash(ix, iy, iz), hash(ix + 1, iy, iz), fx)
  const x10 = lerp(hash(ix, iy + 1, iz), hash(ix + 1, iy + 1, iz), fx)
  const x01 = lerp(hash(ix, iy, iz + 1), hash(ix + 1, iy, iz + 1), fx)
  const x11 = lerp(hash(ix, iy + 1, iz + 1), hash(ix + 1, iy + 1, iz + 1), fx)

  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz)
}

/**
 * A fixed dot lattice behind the page. A few soft clusters, spread across the viewport, slowly
 * drift and breathe; their edges are warped by noise so they read as organic patches. The clusters
 * repeat every viewport height and are sampled at a scroll-shifted offset, so the dots stay put
 * while the patches glide as you scroll.
 */
export function DotField({ contained = false }: { contained?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const scroller = canvas.closest('main') ?? document.documentElement
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let width = 0
    let height = 0
    let frame = 0

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    }

    const draw = (now: number) => {
      if (!width || !height) return

      const dark = canvas.closest('.dark') !== null
      const scroll = contained ? 0 : scroller.scrollTop
      const time = motion.matches ? 0 : (now / 1000) * TIME_SCALE
      const shift = scroll * SCROLL_PARALLAX

      const period = Math.max(height, 640)
      const baseRadius = Math.sqrt((width * height * TARGET_COVERAGE) / (CLUSTERS.length * Math.PI * EDGE_FALLOFF))

      const centers = CLUSTERS.map((cluster, i) => ({
        x: (cluster.x + DRIFT * Math.sin(time * (0.045 + i * 0.008) + i * 2.1)) * width,
        y: (cluster.y + DRIFT * Math.cos(time * (0.038 + i * 0.007) + i * 1.3)) * period,
        radius: baseRadius * (1 + 0.1 * Math.sin(time * 0.05 + i * 1.7)),
      }))

      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = dark ? 'rgb(235 235 235)' : 'rgb(95 95 95)'
      const peakAlpha = dark ? 0.22 : 0.28

      const columns = Math.ceil(width / SPACING) + 1
      const rows = Math.ceil(height / SPACING) + 1

      for (let row = 0; row < rows; row++) {
        const y = row * SPACING
        const worldY = y + shift
        for (let column = 0; column < columns; column++) {
          const x = column * SPACING

          let strength = BASE_STRENGTH
          for (let i = 0; i < centers.length; i++) {
            const center = centers[i]
            const dx = x - center.x
            const dy = ((((worldY - center.y) % period) + period * 1.5) % period) - period / 2
            const warp = 1 + (noise3(x / 240 + i * 5, worldY / 240, time * 0.03) - 0.5) * 0.7
            const t = 1 - Math.sqrt(dx * dx + dy * dy) / (center.radius * warp)
            if (t > 0) strength = Math.max(strength, smooth(Math.min(1, t * 1.15)))
          }

          ctx.globalAlpha = strength * peakAlpha
          ctx.beginPath()
          ctx.arc(x, y, 0.5 + strength * 0.7, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1
    }

    const loop = (now: number) => {
      draw(now)
      frame = requestAnimationFrame(loop)
    }

    const redraw = () => draw(performance.now())

    const start = () => {
      cancelAnimationFrame(frame)
      redraw()
      if (!motion.matches) frame = requestAnimationFrame(loop)
    }

    resize()
    start()

    const observer = new ResizeObserver(() => {
      resize()
      redraw()
    })
    observer.observe(canvas)
    scroller.addEventListener('scroll', redraw, { passive: true })
    // Safari before 14 only supports the legacy addListener API on MediaQueryList.
    if (motion.addEventListener) motion.addEventListener('change', start)
    else motion.addListener(start)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      scroller.removeEventListener('scroll', redraw)
      if (motion.removeEventListener) motion.removeEventListener('change', start)
      else motion.removeListener(start)
    }
  }, [contained])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none inset-0 -z-10 size-full ${contained ? 'absolute' : 'fixed'}`}
    />
  )
}
