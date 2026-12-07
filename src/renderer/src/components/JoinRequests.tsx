import { useEffect } from 'react'
import { create } from 'zustand'
import type { JoinRequest } from '@shared/types'
import { avisar } from './Toast'
import { t } from '../i18n'

// Pedidos de entrada (P2P): alguém usou o código de convite de um workspace aberto aqui e
// "Aprovar antes de entrar" está ligado. Aparecem num cartão no canto, com Aceitar e Recusar.
// Basta um participante online responder.

export const useJoinRequests = create<{ list: JoinRequest[] }>(() => ({ list: [] }))

const remove = (id: string) => useJoinRequests.setState((s) => ({ list: s.list.filter((r) => r.requestId !== id) }))

/** Fica montado uma vez no App. */
export function JoinRequestsHost() {
  const list = useJoinRequests((s) => s.list)

  useEffect(() => {
    const api = window.factoryplan?.p2p
    if (!api) return
    const off1 = api.onRequest((r) => useJoinRequests.setState((s) => ({ list: [...s.list, r] })))
    const off2 = api.onRequestGone((id) => remove(id))
    return () => {
      off1()
      off2()
    }
  }, [])

  if (!list.length) return null
  const answer = (r: JoinRequest, ok: boolean) => {
    remove(r.requestId)
    void window.factoryplan.p2p.respond(r.requestId, ok)
    avisar(ok ? t('{nome} entrou em {ws}', { nome: r.name, ws: r.wsName }) : t('Pedido de {nome} recusado', { nome: r.name }), 2500)
  }

  return (
    <div className="join-requests" role="region" aria-label={t('Pedidos de entrada')}>
      {list.map((r) => (
        <div key={r.requestId} className="join-request" role="alertdialog" aria-labelledby={`jr-${r.requestId}`}>
          <span className="avatar lg" style={{ background: r.color }}>
            {r.name.slice(0, 2).toUpperCase()}
          </span>
          <span className="grow">
            <b id={`jr-${r.requestId}`}>{t('{nome} quer entrar', { nome: r.name })}</b>
            <span className="muted small">{t('em {ws} · com o código de convite', { ws: r.wsName })}</span>
          </span>
          <button type="button" className="btn-ghost-sm" onClick={() => answer(r, false)}>
            {t('Recusar')}
          </button>
          <button type="button" className="btn-primary sm" onClick={() => answer(r, true)}>
            {t('Aceitar')}
          </button>
        </div>
      ))}
    </div>
  )
}
