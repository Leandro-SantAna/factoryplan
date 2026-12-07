import { create } from 'zustand'
import type { PeerPresence, Presence } from '@shared/types'

// Presença (P2P): onde cada pessoa está no workspace aberto e o ponteiro do mouse dela.
// Nada disso é salvo: vai direto para quem está conectado e some quando a pessoa sai.

/** Quem está conectado ao workspace aberto agora (sem você). */
export const usePresence = create<{ peers: PeerPresence[] }>(() => ({ peers: [] }))

type Mine = { wsId: string; memberId: string; name: string; color: string; screen: string; blueprintId: string | null; cursor: Presence['cursor'] }
let mine: Mine | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let lastSent = 0
const INTERVAL = 50 // no máximo ~20 envios por segundo (o ponteiro dos outros é suavizado)

function flush(): void {
  timer = null
  lastSent = Date.now()
  if (!mine || !window.factoryplan?.p2p) return
  const { wsId, ...p } = mine
  window.factoryplan.p2p.setPresence(wsId, p)
}

/** Atualiza a minha presença (onde estou, ponteiro) e envia, sem passar de ~20 por segundo. */
export function updatePresence(patch: Partial<Omit<Mine, 'wsId'>>): void {
  if (!mine) return
  mine = { ...mine, ...patch }
  if (timer) return
  const wait = Math.max(0, INTERVAL - (Date.now() - lastSent))
  timer = setTimeout(flush, wait)
}

/** Workspace aberto: começa a receber a presença dos outros e a enviar a minha. Devolve o "parar". */
export function startPresence(wsId: string, me: { memberId: string; name: string; color: string }): () => void {
  mine = { wsId, ...me, screen: 'blueprints', blueprintId: null, cursor: null }
  usePresence.setState({ peers: [] })
  const off = window.factoryplan?.p2p.onPresence((id, list) => {
    if (id === wsId) usePresence.setState({ peers: list })
  })
  flush()
  return () => {
    off?.()
    if (timer) clearTimeout(timer)
    timer = null
    window.factoryplan?.p2p.setPresence(wsId, null)
    mine = null
    usePresence.setState({ peers: [] })
  }
}
