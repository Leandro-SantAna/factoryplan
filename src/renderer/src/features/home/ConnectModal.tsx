import { useEffect, useState } from 'react'
import type { JoinProgress, JoinResult } from '@shared/types'
import { useWorkspace } from '../../workspace'
import { Icon } from '../../components/Icon'
import { avisar } from '../../components/Toast'
import { colorIdOf, hexOf, IdentityFields, useEscape } from './NewWorkspaceModal'
import { t } from '../../i18n'

type Step = 'codigo' | 'buscando' | 'ninguem'
type Props = { onClose: () => void }

/** Só letras e números, sem o prefixo: "fplan-7k3f x9qm-2c8d" → "7K3FX9QM2C8D". */
const normalize = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^FPLAN/, '')

// Entrar no workspace de outra pessoa com o código de convite (P2P, sem servidor): procura
// quem está com o workspace aberto, pede para entrar, espera a aprovação e baixa a cópia
// completa. Se o workspace já existe aqui (mesmo ID), as duas cópias são mescladas.
export function ConnectModal({ onClose }: Props) {
  const config = useWorkspace((s) => s.config)
  const saveMe = useWorkspace((s) => s.saveMe)
  const openWs = useWorkspace((s) => s.open)
  const refresh = useWorkspace((s) => s.refresh)
  const [step, setStep] = useState<Step>('codigo')
  const [code, setCode] = useState('')
  const [me, setMe] = useState(config?.me.name ?? '')
  const [color, setColor] = useState(colorIdOf(config?.me.color))
  const [phase, setPhase] = useState<JoinProgress>('procurando')
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    if (step === 'buscando') void window.factoryplan?.p2p.cancelJoin()
    onClose()
  }
  useEscape(close)

  const valid = normalize(code).length === 12

  useEffect(() => window.factoryplan?.p2p.onJoinProgress((p) => setPhase(p)), [])

  const search = async () => {
    if (!valid) return
    setError(null)
    const who = { name: me.trim() || t('Você'), color: hexOf(color) }
    // Guarda como você aparece: as próximas vezes já vêm preenchidas.
    if (me.trim()) void saveMe(who)
    setPhase('procurando')
    setStep('buscando')
    const r: JoinResult = window.factoryplan ? await window.factoryplan.p2p.join(code, who) : { status: 'erro', message: t('A conexão só existe no app') }
    if (r.status === 'ok') {
      onClose()
      // Abre direto (sem atualizar a lista antes: a tela inicial abriria o workspace uma segunda vez).
      await openWs(r.summary.id)
      void refresh()
      avisar(
        r.already
          ? t('Você já participa de {nome}', { nome: r.summary.name })
          : r.merged
            ? t('Workspace sincronizado: {nome}', { nome: r.summary.name })
            : t('Você entrou em {nome}', { nome: r.summary.name }),
        3000
      )
      return
    }
    if (r.status === 'cancelado') return
    if (r.status === 'ninguem') return setStep('ninguem')
    setStep('codigo')
    setError(r.status === 'membro' ? t('Você já participa deste workspace.') : r.status === 'recusado' ? t('O pedido foi recusado.') : (r.message ?? t('Não foi possível entrar.')))
  }

  const stepIdx = step === 'codigo' ? 1 : phase === 'baixando' ? 3 : 2

  return (
    <div className="dialog-backdrop" onClick={close}>
      <div className="dialog" role="dialog" aria-labelledby="con-title" style={{ width: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head bordered">
          <div className="row-between">
            <h2 id="con-title">{t('Conectar a um workspace')}</h2>
            <button type="button" className="btn-icon" aria-label={t('Fechar')} onClick={close}>
              <Icon name="close" stroke={2.2} />
            </button>
          </div>
          <ol className="stepper-steps">
            {[t('Código'), t('Encontrar'), t('Entrar')].map((label, i) => {
              const n = i + 1
              const state = step === 'ninguem' && n === 2 ? 'erro' : n < stepIdx ? 'feito' : n === stepIdx ? 'atual' : 'futuro'
              return (
                <li key={label} className={state}>
                  <span className="step-dot">{state === 'feito' ? '✓' : n}</span>
                  <span className="step-label">{label}</span>
                  {n < 3 && <span className="step-line" />}
                </li>
              )
            })}
          </ol>
        </div>

        {step === 'codigo' && (
          <>
            <div className="dialog-body">
              <label className="label">
                <span>{t('Código de convite')}</span>
                <input
                  className={`field code-input mono${valid ? ' valid' : ''}`}
                  autoFocus
                  type="text"
                  placeholder="FPLAN-XXXX-XXXX-XXXX"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value)
                    setError(null)
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && void search()}
                />
                {error && <span className="code-bad">{error}</span>}
              </label>

              <IdentityFields me={me} setMe={setMe} color={color} setColor={setColor} />
            </div>
            <div className="dialog-foot">
              <button type="button" className="btn-ghost" onClick={close}>
                {t('Cancelar')}
              </button>
              <button type="button" className="btn-primary" disabled={!valid} onClick={() => void search()}>
                {t('Procurar')}
              </button>
            </div>
          </>
        )}

        {step === 'buscando' && (
          <>
            <div className="dialog-body" style={{ gap: 4 }}>
              <CheckRow
                state={phase === 'procurando' ? 'wait' : 'ok'}
                title={phase === 'procurando' ? t('Procurando participantes online…') : t('Participante online encontrado')}
                sub={phase === 'procurando' ? t('Alguém do grupo precisa estar com este workspace aberto') : t('Alguém do grupo está com este workspace aberto agora')}
              />
              {phase !== 'procurando' && (
                <CheckRow
                  state={phase === 'aguardando' ? 'wait' : 'ok'}
                  title={phase === 'aguardando' ? t('Aguardando aprovação') : t('Pedido aceito')}
                  sub={phase === 'aguardando' ? t('Quem está com o workspace aberto recebeu seu pedido. Basta um participante aceitar.') : t('Baixando a cópia do workspace…')}
                />
              )}
            </div>
            <div className="dialog-foot between">
              <span className="muted small">{t('Conexão direta · sem servidor')}</span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  void window.factoryplan?.p2p.cancelJoin()
                  setStep('codigo')
                }}
              >
                {t('Cancelar pedido')}
              </button>
            </div>
          </>
        )}

        {step === 'ninguem' && (
          <>
            <div className="dialog-body nobody">
              <span className="nobody-icon">
                <Icon name="wifiOff" size={24} />
              </span>
              <b style={{ fontSize: 15 }}>{t('Ninguém com este workspace está online agora')}</b>
              <span className="muted" style={{ fontSize: 12, lineHeight: 1.55, maxWidth: 400 }}>
                {t('É preciso que pelo menos um participante esteja com o app e este workspace abertos para receber o pedido.')}
              </span>
            </div>
            <div className="dialog-foot">
              <button type="button" className="btn-ghost" onClick={close}>
                {t('Fechar')}
              </button>
              <button type="button" className="btn-primary" onClick={() => void search()}>
                {t('Tentar de novo')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function CheckRow({ state, title, sub }: { state: 'ok' | 'wait'; title: string; sub: React.ReactNode }) {
  return (
    <div className="check-row">
      {state === 'ok' ? (
        <span className="check-ok">
          <Icon name="check" size={14} stroke={2.6} />
        </span>
      ) : (
        <span className="check-wait">
          <Icon name="spinner" size={20} stroke={2.6} color="#F5A524" />
        </span>
      )}
      <span className="grow" style={{ gap: 2 }}>
        <b style={{ fontWeight: 500 }}>{title}</b>
        <span className="muted" style={{ fontSize: 12 }}>
          {sub}
        </span>
      </span>
    </div>
  )
}
