import { memo } from 'react'
import { Handle, Position, useInternalNode, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import { MODE_STYLE, type PlatMode } from '../../editor/rail'
import { t } from '../../i18n'

// ---------- Estação (nó arrastável) ----------
export type StationNodeData = {
  name: string
  /** Ícone (do blueprint da estação); sem ícone, aparece a inicial do nome. */
  icon: string | null
  /** Modo de cada plataforma, na ordem (faixa colorida embaixo do nome). */
  modes: PlatMode[]
  routeNum: number | null
  numColor: string
  dim: boolean
  selected: boolean
}
export type StationNode = Node<StationNodeData, 'station'>

const hidden = { opacity: 0, top: '50%', left: '50%', width: 1, height: 1, minWidth: 0, minHeight: 0, border: 'none' }

export const StationPill = memo(function StationPill({ data }: NodeProps<StationNode>) {
  return (
    <div className={`map-pill${data.selected ? ' selected' : ''}`} style={{ opacity: data.dim ? 0.4 : 1 }}>
      <Handle type="source" position={Position.Top} style={hidden} isConnectable={false} />
      <Handle type="target" position={Position.Top} style={hidden} isConnectable={false} />
      {data.routeNum != null && (
        <span className="stop-num" aria-label={t('Parada {n}', { n: data.routeNum })} style={{ background: data.numColor }}>
          {data.routeNum}
        </span>
      )}
      {data.icon ? <img src={data.icon} alt="" /> : <span className="map-pill-letter">{data.name.trim().charAt(0).toUpperCase() || '?'}</span>}
      <span className="grow" style={{ gap: 3 }}>
        <span className="map-pill-name">{data.name || t('Sem nome')}</span>
        <span className="plat-strip sm">
          {data.modes.map((m, i) => (
            <span key={i} style={{ background: MODE_STYLE[m].fg }} />
          ))}
        </span>
      </span>
    </div>
  )
})

// ---------- Trecho de linha (ligação entre duas paradas) ----------
export type LineEdgeData = {
  color: string
  // Volta da última parada para a primeira: tracejada e curvada para o lado.
  returnLeg: boolean
  // Deslocamento lateral quando duas linhas passam pelo mesmo trecho.
  lane: number
  op: number
  /** Vai e volta: o trecho é percorrido nos dois sentidos (duas setas, uma para cada lado). */
  both?: boolean
}
export type LineEdge = Edge<LineEdgeData, 'line'>

function center(node: ReturnType<typeof useInternalNode>) {
  if (!node) return null
  const { x, y } = node.internals.positionAbsolute
  return { x: x + (node.measured.width ?? 150) / 2, y: y + (node.measured.height ?? 40) / 2 }
}

export const TrainLine = memo(function TrainLine({ source, target, data }: EdgeProps<LineEdge>) {
  const a = center(useInternalNode(source))
  const b = center(useInternalNode(target))
  if (!a || !b || !data) return null

  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  // Normal "para baixo" em relação ao sentido do trecho.
  const nx = dy / len
  const ny = -dx / len
  const bend = data.returnLeg ? Math.min(90, len * 0.3) : 0
  const lane = data.lane * 7
  const s = { x: a.x + nx * lane, y: a.y + ny * lane }
  const t = { x: b.x + nx * lane, y: b.y + ny * lane }
  const c = { x: (s.x + t.x) / 2 + nx * bend, y: (s.y + t.y) / 2 + ny * bend }

  // Seta no meio da curva, apontando no sentido do trem.
  const mid = { x: 0.25 * s.x + 0.5 * c.x + 0.25 * t.x, y: 0.25 * s.y + 0.5 * c.y + 0.25 * t.y }
  const angle = (Math.atan2(t.y - s.y, t.x - s.x) * 180) / Math.PI
  const arrow = data.returnLeg ? '-6,-5 6,0 -6,5' : '-8,-7 8,0 -8,7'

  return (
    <g style={{ opacity: data.op, transition: 'opacity 0.2s ease' }}>
      <path
        d={`M ${s.x} ${s.y} Q ${c.x} ${c.y} ${t.x} ${t.y}`}
        fill="none"
        stroke={data.color}
        strokeWidth={data.returnLeg ? 2 : 4}
        strokeLinecap="round"
        strokeDasharray={data.returnLeg ? '5 6' : undefined}
      />
      {data.both ? (
        <>
          <polygon points={arrow} fill={data.color} stroke="#121418" strokeWidth="1.5" transform={`translate(${s.x + (t.x - s.x) * 0.35} ${s.y + (t.y - s.y) * 0.35}) rotate(${angle})`} />
          <polygon points={arrow} fill={data.color} stroke="#121418" strokeWidth="1.5" transform={`translate(${s.x + (t.x - s.x) * 0.65} ${s.y + (t.y - s.y) * 0.65}) rotate(${angle + 180})`} />
        </>
      ) : (
        <polygon points={arrow} fill={data.color} stroke="#121418" strokeWidth="1.5" transform={`translate(${mid.x} ${mid.y}) rotate(${angle})`} />
      )}
    </g>
  )
})
