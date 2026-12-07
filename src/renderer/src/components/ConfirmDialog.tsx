import { useEffect, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import { Icon } from './Icon'
import { t } from '../i18n'

// Diálogo de confirmação no visual do app (no lugar do confirm() nativo).
// Uso: if (await perguntar({ titulo: 'Excluir…', mensagem: '…', confirmar: 'Excluir', perigo: true })) …
export type Pergunta = {
  titulo: string
  mensagem: ReactNode
  /** Texto do botão de confirmar. Padrão: "Continuar". */
  confirmar?: string
  /** Texto do botão de cancelar. Padrão: "Cancelar". null = só um botão (aviso). */
  cancelar?: string | null
  /** Ação destrutiva: botão vermelho e ícone de alerta. */
  perigo?: boolean
}

type Pendente = Pergunta & { responder: (ok: boolean) => void }
const useConfirm = create<{ atual: Pendente | null }>(() => ({ atual: null }))

export function perguntar(p: Pergunta): Promise<boolean> {
  return new Promise((resolve) => {
    // Uma pergunta por vez: se já havia outra aberta, ela é cancelada.
    useConfirm.getState().atual?.responder(false)
    useConfirm.setState({
      atual: {
        ...p,
        responder: (ok) => {
          useConfirm.setState({ atual: null })
          resolve(ok)
        }
      }
    })
  })
}

/** Fica montado uma vez no App. */
export function ConfirmHost() {
  const atual = useConfirm((s) => s.atual)
  const okRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!atual) return
    okRef.current?.focus()
    // Enquanto o diálogo está aberto, nenhuma tecla chega ao resto do app (ex.: Delete no canvas).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        atual.responder(false)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        // Enter confirma só com o foco no botão de confirmar (no Cancelar, cancela).
        atual.responder(document.activeElement !== cancelRef.current)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [atual])

  if (!atual) return null
  return (
    <div className="dialog-backdrop" onMouseDown={() => atual.responder(false)}>
      <div className="dialog confirm-dialog" role="alertdialog" aria-labelledby="confirm-title" aria-describedby="confirm-msg" onMouseDown={(e) => e.stopPropagation()}>
        <div className="confirm-main">
          <span className={`confirm-icon${atual.perigo ? ' danger' : ''}`} aria-hidden="true">
            <Icon name={atual.perigo ? (atual.cancelar === null ? 'alert' : 'trash') : 'info'} size={18} />
          </span>
          <div className="confirm-text">
            <h2 id="confirm-title">{atual.titulo}</h2>
            <div id="confirm-msg" className="confirm-msg">
              {atual.mensagem}
            </div>
          </div>
        </div>
        <div className="dialog-foot">
          {atual.cancelar !== null && (
            <button ref={cancelRef} type="button" className="btn-ghost" onClick={() => atual.responder(false)}>
              {atual.cancelar ?? t('Cancelar')}
            </button>
          )}
          <button ref={okRef} type="button" className={atual.perigo ? 'btn-solid-danger' : 'btn-primary'} onClick={() => atual.responder(true)}>
            {atual.confirmar ?? t('Continuar')}
          </button>
        </div>
      </div>
    </div>
  )
}
