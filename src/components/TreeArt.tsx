import { useEffect, useMemo, useRef } from 'react'

interface Node {
  x: number
  y: number
  r: number
  hot: boolean
}
interface Edge {
  a: number
  b: number
  w: number
}

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

/** A tweet thread branching into YES and NO nodes. Orange density marks where the money sits. */
function build(): { nodes: Node[]; edges: Edge[] } {
  const rand = rng(7)
  const nodes: Node[] = [{ x: 50, y: 96, r: 2.6, hot: true }]
  const edges: Edge[] = []
  const grow = (from: number, angle: number, len: number, depth: number) => {
    if (depth > 6) return
    const p = nodes[from]
    const x = p.x + Math.cos(angle) * len
    const y = p.y + Math.sin(angle) * len
    const idx = nodes.length
    nodes.push({ x, y, r: Math.max(0.5, 2.2 - depth * 0.3), hot: rand() > 0.55 })
    edges.push({ a: from, b: idx, w: Math.max(0.25, 1.4 - depth * 0.2) })
    const kids = depth < 2 ? 2 : rand() > 0.35 ? 2 : 1
    for (let k = 0; k < kids; k++) {
      const spread = (k === 0 ? -1 : 1) * (0.35 + rand() * 0.35)
      grow(idx, angle + spread, len * (0.72 + rand() * 0.12), depth + 1)
    }
  }
  grow(0, -Math.PI / 2, 15, 0)
  return { nodes, edges }
}

export default function TreeArt({ className = '' }: { className?: string }) {
  const { nodes, edges } = useMemo(() => build(), [])
  const ref = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      const dx = (e.clientX - (r.left + r.width / 2)) / window.innerWidth
      const dy = (e.clientY - (r.top + r.height / 2)) / window.innerHeight
      el.style.transform = `perspective(900px) rotateY(${dx * 8}deg) rotateX(${-dy * 6}deg)`
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  return (
    <svg
      ref={ref}
      viewBox="0 0 100 100"
      className={className}
      style={{ transition: 'transform 0.25s ease-out' }}
      role="img"
      aria-label="A tweet thread branching into YES and NO outcomes"
    >
      <defs>
        <radialGradient id="glow">
          <stop offset="0%" stopColor="#ff5a1f" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#ff5a1f" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="branch" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#ff5a1f" />
          <stop offset="100%" stopColor="#6f6e69" />
        </linearGradient>
      </defs>
      {edges.map((e, i) => (
        <line
          key={i}
          x1={nodes[e.a].x}
          y1={nodes[e.a].y}
          x2={nodes[e.b].x}
          y2={nodes[e.b].y}
          stroke="url(#branch)"
          strokeWidth={e.w}
          strokeLinecap="square"
          opacity={0.85}
        />
      ))}
      {nodes.map((n, i) =>
        n.hot ? (
          <g key={i}>
            <circle cx={n.x} cy={n.y} r={n.r * 3.2} fill="url(#glow)" opacity={0.55} />
            <rect x={n.x - n.r / 2} y={n.y - n.r / 2} width={n.r} height={n.r} fill="#ff5a1f" />
          </g>
        ) : (
          <rect key={i} x={n.x - n.r / 2} y={n.y - n.r / 2} width={n.r} height={n.r} fill="#b9c2cf" opacity={0.7} />
        ),
      )}
    </svg>
  )
}
