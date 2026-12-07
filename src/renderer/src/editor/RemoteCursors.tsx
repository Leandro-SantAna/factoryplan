import { ViewportPortal, useStore } from '@xyflow/react'
import { usePresence } from '../presence'

// Ponteiros das outras pessoas no canvas do blueprint (P2P). A posição chega em coordenadas do
// canvas, então aparece no lugar certo mesmo com zoom e enquadramento diferentes. O tamanho não
// muda com o zoom, e o movimento é suavizado entre uma atualização e outra.
export function RemoteCursors({ bpId }: { bpId: string }) {
  const peers = usePresence((s) => s.peers)
  const zoom = useStore((s) => s.transform[2])
  const here = peers.filter((p) => p.screen === 'blueprints' && p.blueprintId === bpId && p.cursor)
  if (!here.length) return null
  return (
    <ViewportPortal>
      {here.map((p) => (
        <div
          key={p.peer}
          className="remote-cursor"
          style={{ transform: `translate(${p.cursor!.x}px, ${p.cursor!.y}px) scale(${1 / zoom})`, color: p.color }}
        >
          <svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true">
            <path d="M1 1l6.5 17 2.6-7.2L17 8.2z" fill="currentColor" stroke="#121418" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
          <span className="remote-cursor-name" style={{ background: p.color }}>
            {p.name}
          </span>
        </div>
      ))}
    </ViewportPortal>
  )
}
