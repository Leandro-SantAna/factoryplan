import { useState } from 'react'
import { Icon } from '../components/Icon'
import { AlertDetail } from '../features/checks/AlertDetail'
import { useUi } from '../store'
import { tipos, type Problema } from '../features/checks/checksData'
import { t } from '../i18n'

const tipoLabel = Object.fromEntries(tipos)

// Painel direito com os problemas deste blueprint: os de dentro dele (cálculo em cascata) e os dos
// envios que saem dele. São alertas da Verificação, cada um pertence a um só blueprint.
// Clicar leva o board até o card e abre o alerta completo aqui mesmo ("‹ Verificação" volta à lista).
type Tab = 'erro' | 'aviso'
export function ProblemsPanel({ bpId, problems, tab, onTab, onFocus, onClose }: { bpId: string; problems: Problema[]; tab: Tab; onTab: (tab: Tab) => void; onFocus: (cardId: string) => void; onClose: () => void }) {
  const erros = problems.filter((p) => p.sev === 'erro').length
  const avisos = problems.length - erros
  const list = problems.filter((p) => p.sev === tab)
  const [aberto, setAberto] = useState<string | null>(null)
  // Alerta aberto que deixou de existir (foi resolvido): volta para a lista.
  const det = problems.find((p) => p.id === aberto) ?? null
  if (det)
    return (
      <aside className="card-panel problems-panel detail">
        <div className="card-panel-head">
          <button type="button" className="problems-back" onClick={() => setAberto(null)}>
            <Icon name="chevronLeft" size={14} stroke={2.4} />
            {t('Verificação')}
          </button>
          <button type="button" className="close-btn" title={t('Fechar o painel')} onClick={onClose}>
            {t('Fechar')}
            <Icon name="close" size={13} stroke={2.4} />
          </button>
        </div>
        <div className="card-panel-body problems-detail-body">
          <AlertDetail p={det} compact />
        </div>
      </aside>
    )
  const verificacao = (id: string) => {
    useUi.getState().setChecksSel(id)
    useUi.getState().setScreen('verificacao')
  }
  return (
    <aside className="card-panel problems-panel">
      <div className="card-panel-head">
        <h2>{t('Verificação')}</h2>
        <button type="button" className="close-btn" title={t('Fechar o painel')} onClick={onClose}>
          {t('Fechar')}
          <Icon name="close" size={13} stroke={2.4} />
        </button>
      </div>
      <div className="card-panel-body">
        <div className="segmented problems-tabs">
          <button type="button" aria-pressed={tab === 'erro'} onClick={() => onTab('erro')}>
            {t('Erros')} <span className="mono">{erros}</span>
          </button>
          <button type="button" aria-pressed={tab === 'aviso'} onClick={() => onTab('aviso')}>
            {t('Avisos')} <span className="mono">{avisos}</span>
          </button>
        </div>
        <span className="muted small">
          {t('Só os alertas deste blueprint. A aba Verificação mostra os de todos.')}
          {list.length > 0 && ` ${t('Clique para ir até o card.')}`}
        </span>
        {list.length === 0 && (
          <div className="problems-empty">
            <Icon name="check" size={18} stroke={2.4} />
            {tab === 'erro' ? t('Nenhum erro neste blueprint.') : t('Nenhum aviso neste blueprint.')}
          </div>
        )}
        {list.map((p) => {
          const card = p.alvos?.[bpId] ?? null
          return (
            <div key={p.id} className={`problem-row ${p.sev}`} role="button" tabIndex={0} onClick={() => {
                if (card) onFocus(card)
                setAberto(p.id)
              }}>
              <span className="problem-icon">
                <Icon name={p.sev === 'erro' ? 'alert' : 'info'} size={14} stroke={2.2} />
              </span>
              <span className="grow problem-text">
                <b>{p.titulo}</b>
                <span className="muted small">{p.resumo}</span>
                <span className="problem-foot">
                  <span className="problem-kind">{t(tipoLabel[p.tipo])}</span>
                  <button
                    type="button"
                    className="problem-open"
                    title={t('Ver o alerta completo na Verificação')}
                    onClick={(e) => {
                      e.stopPropagation()
                      verificacao(p.id)
                    }}
                  >
                    {t('Abrir na Verificação')}
                    <Icon name="external" size={11} stroke={2.4} />
                  </button>
                </span>
              </span>
              {card && <Icon name="chevronRight" size={14} />}
            </div>
          )
        })}
      </div>
    </aside>
  )
}
