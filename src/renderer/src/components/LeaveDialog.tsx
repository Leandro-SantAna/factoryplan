import { useEffect, useState } from 'react'
import { useWorkspace } from '../workspace'
import { Icon } from './Icon'
import { t } from '../i18n'

// Sair do grupo (por conta própria) ou aviso de que outra pessoa te removeu. Nos dois casos a cópia
// deste computador para de sincronizar, e você escolhe o que fazer com ela:
// - excluir deste computador (vai para a Lixeira);
// - manter como workspace só seu (ganha um ID novo e nunca mais mistura com o do grupo).

export function LeaveDialog({ removed, wsName, onClose }: { removed: boolean; wsName: string; onClose?: () => void }) {
  const leave = useWorkspace((s) => s.leave)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (removed || !onClose) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [removed, onClose])

  const go = async (keep: boolean) => {
    setBusy(true)
    try {
      await leave(keep)
    } finally {
      setBusy(false)
      onClose?.()
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={() => !removed && onClose?.()}>
      <div className="dialog confirm-dialog leave-dialog" role="alertdialog" aria-labelledby="leave-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="confirm-main">
          <span className="confirm-icon danger" aria-hidden="true">
            <Icon name={removed ? 'alert' : 'logout'} size={18} />
          </span>
          <div className="confirm-text">
            <h2 id="leave-title">{removed ? t('Você foi removido de “{ws}”', { ws: wsName }) : t('Sair do grupo de “{ws}”?', { ws: wsName })}</h2>
            <div className="confirm-msg">
              {removed
                ? t('Outro participante te removeu do grupo. A sua cópia não sincroniza mais com os outros. O que fazer com ela?')
                : t('A sua cópia deixa de sincronizar com os outros participantes, e eles continuam com o workspace deles. O que fazer com a sua cópia?')}
            </div>
            <div className="leave-options">
              <button type="button" className="leave-option" disabled={busy} onClick={() => void go(true)}>
                <Icon name="desktop" size={18} />
                <span className="grow">
                  <b>{t('Manter como workspace só meu')}</b>
                  <span className="muted small">{t('Fica neste computador, com tudo o que tem hoje, separado do grupo.')}</span>
                </span>
              </button>
              <button type="button" className="leave-option danger" disabled={busy} onClick={() => void go(false)}>
                <Icon name="trash" size={18} />
                <span className="grow">
                  <b>{t('Excluir deste computador')}</b>
                  <span className="muted small">{t('Vai para a Lixeira (Configurações do app), de onde dá para restaurar.')}</span>
                </span>
              </button>
            </div>
          </div>
        </div>
        {!removed && (
          <div className="dialog-foot">
            <button type="button" className="btn-ghost" disabled={busy} onClick={onClose}>
              {t('Cancelar')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
