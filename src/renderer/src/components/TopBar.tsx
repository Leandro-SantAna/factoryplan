import { useEffect, useState } from 'react'
import { useUi } from '../store'
import { useWorkspace } from '../workspace'
import { useJoinRequests } from './JoinRequests'
import { usePresence } from '../presence'
import { LeaveDialog } from './LeaveDialog'
import { perguntar } from './ConfirmDialog'
import type { ShareInfo } from '@shared/types'
import { Icon } from './Icon'
import { WsBadge } from './WsBadge'
import { BackupsDialog } from './BackupsDialog'
import { WorkspaceMenu } from './WorkspaceMenu'
import { NewWorkspaceModal } from '../features/home/NewWorkspaceModal'
import { ConnectModal } from '../features/home/ConnectModal'
import { useChecks, useIgnored } from '../features/checks/checksReal'
import { t } from '../i18n'

type Popup = 'none' | 'menu' | 'invite'

export function TopBar() {
  const screen = useUi((s) => s.screen)
  const setScreen = useUi((s) => s.setScreen)
  const current = useWorkspace((s) => s.current)
  const list = useWorkspace((s) => s.list)
  const refresh = useWorkspace((s) => s.refresh)
  const openWs = useWorkspace((s) => s.open)
  const closeWs = useWorkspace((s) => s.close)
  const [popup, setPopup] = useState<Popup>('none')
  const [backupsOpen, setBackupsOpen] = useState(false)
  const [wsModal, setWsModal] = useState<'none' | 'novo' | 'conectar'>('none')
  // Compartilhar: código de convite real (criado na primeira vez) e quantos estão conectados.
  const [share, setShare] = useState<ShareInfo | null>(null)
  const [approve, setApproveState] = useState(true)
  const requests = useJoinRequests((s) => s.list)
  const peers = usePresence((s) => s.peers)
  // Conexão com a rede P2P (o processo principal avisa quando muda).
  const [netOnline, setNetOnline] = useState(true)
  useEffect(() => {
    const api = window.factoryplan?.p2p
    if (!api) return
    void api.status().then((st) => setNetOnline(st.online))
    return api.onStatus((st) => setNetOnline(st.online))
  }, [])
  const removeMember = useWorkspace((s) => s.removeMember)
  const removedFrom = useWorkspace((s) => s.removedFrom)
  const [personMenu, setPersonMenu] = useState<string | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const ws = current?.summary
  // Selo da Verificação: erros ativos.
  const reais = useChecks()
  const { ign: checksIgnored } = useIgnored()
  const errosAtivos = reais.filter((p) => p.sev === 'erro' && !checksIgnored.includes(p.id)).length
  // Ignorado que deixou de existir (o problema foi resolvido) sai da lista: se voltar, aparece de novo.
  const wsIdAtual = current?.summary.id
  useEffect(() => {
    if (!wsIdAtual) return
    useUi.getState().pruneCheckIgnored(wsIdAtual, new Set(reais.map((p) => p.id)))
  }, [wsIdAtual, reais])

  useEffect(() => {
    if (popup === 'menu') refresh()
  }, [popup, refresh])

  // Popup do convite aberto: garante o código e acompanha quantos participantes estão conectados.
  const wsId = current?.summary.id
  useEffect(() => {
    if (popup !== 'invite' || !wsId || !window.factoryplan?.p2p) return
    setApproveState(current?.doc.getMap('settings').get('requireApproval') !== false)
    void window.factoryplan.p2p.share(wsId).then(setShare)
    const timer = setInterval(() => void window.factoryplan.p2p.peers(wsId).then((peers) => setShare((s) => (s ? { ...s, peers } : s))), 2000)
    return () => clearInterval(timer)
  }, [popup, wsId, current])

  if (!ws) return null

  // Sem a conexão P2P, só você aparece online.
  const people = ws.members.map((m) => {
        // Online de verdade: quem está conectado a este workspace agora (presença P2P).
        const on = m.me || peers.some((p) => p.memberId === m.id)
        return { id: m.id, me: m.me, ini: m.me ? t('EU') : m.name.slice(0, 2).toUpperCase(), name: m.me ? t('Você') : m.name, color: m.color, sub: m.me ? t('Este computador') : on ? t('Conectado') : t('Fora do app'), online: on }
      })
  const inviteCode = share?.inviteCode ?? t('Gerando…')
  const setApprove = (v: boolean) => {
    setApproveState(v)
    current?.doc.getMap('settings').set('requireApproval', v)
  }
  const regenerate = async () => {
    if (!window.factoryplan?.p2p) return
    setShare(await window.factoryplan.p2p.share(ws.id, true))
  }
  const others = list.filter((w) => w.id !== ws.id)
  const online = people.filter((p) => p.online)
  const toggle = (p: Popup) => setPopup((cur) => (cur === p ? 'none' : p))

  return (
    <>
      <header className="topbar">
        <button type="button" className="ws-switch" aria-expanded={popup === 'menu'} onClick={() => toggle('menu')}>
          <WsBadge ws={ws} />
          <span className="ws-name">{ws.name}</span>
          <Icon name="chevronDown" size={14} stroke={2.2} color="#9AA1AC" />
        </button>

        <nav className="tabs" aria-label={t('Seções')}>
          <button type="button" aria-pressed={screen === 'blueprints'} onClick={() => setScreen('blueprints')}>
            <Icon name="grid" />
            {t('Blueprints')}
          </button>
          <button type="button" aria-pressed={screen === 'ferrovia'} onClick={() => setScreen('ferrovia')}>
            <Icon name="train" />
            {t('Trens e estações')}
          </button>
          <button type="button" aria-pressed={screen === 'visao'} onClick={() => setScreen('visao')}>
            <Icon name="chart" />
            {t('Visão geral')}
          </button>
          <button type="button" aria-pressed={screen === 'verificacao'} onClick={() => setScreen('verificacao')}>
            <Icon name="shield" />
            {t('Verificação')}
            {errosAtivos > 0 && (
              <span className="tab-badge mono" title={errosAtivos === 1 ? t('{n} erro', { n: 1 }) : t('{n} erros', { n: errosAtivos })}>
                {errosAtivos}
              </span>
            )}
          </button>
          <button type="button" aria-pressed={screen === 'config'} onClick={() => setScreen('config')}>
            <Icon name="gear" />
            {t('Configurações')}
          </button>
        </nav>

        <span className="spacer" />

        <div className="avatars" aria-label={t('Pessoas conectadas')}>
          {online.map((p) => (
            <span key={p.ini} className="avatar" title={p.name} style={{ background: p.color }}>
              {p.ini}
            </span>
          ))}
        </div>
        {/* Sem conexão com a rede (só em workspace compartilhado): sinal discreto ao lado dos avatares. */}
        {!netOnline && ws.members.length > 1 && (
          <span className="net-off" title={t('Sem conexão com a rede. Suas alterações ficam salvas aqui e sincronizam quando a conexão voltar.')}>
            <Icon name="wifiOff" size={15} />
          </span>
        )}
        <button type="button" className="invite-btn" aria-expanded={popup === 'invite'} onClick={() => toggle('invite')}>
          <Icon name="userPlus" size={15} stroke={2.2} />
          {t('Compartilhar')}
          {requests.length > 0 && <span className="invite-badge">{requests.length}</span>}
        </button>
      </header>

      {popup !== 'none' && <div className="popup-backdrop" onClick={() => setPopup('none')} />}

      {popup === 'menu' && (
        <WorkspaceMenu onClose={() => setPopup('none')} onBackups={() => setBackupsOpen(true)} onNew={() => setWsModal('novo')} onConnect={() => setWsModal('conectar')} />
      )}

      {wsModal === 'novo' && <NewWorkspaceModal onClose={() => setWsModal('none')} />}
      {wsModal === 'conectar' && <ConnectModal onClose={() => setWsModal('none')} />}
      {backupsOpen && <BackupsDialog onClose={() => setBackupsOpen(false)} />}

      {popup === 'invite' && (
        <div className="popup invite" role="dialog" aria-labelledby="invite-title">
          <div className="invite-head">
            <h2 id="invite-title">{t('Compartilhar {nome}', { nome: ws.name })}</h2>
            <span className="muted">{t('Quem entrar recebe uma cópia completa e passa a sincronizar com quem estiver online.')}</span>
          </div>
          <div className="invite-body">
            <div className="invite-code-row">
              <span className="invite-code mono">{inviteCode}</span>
              <button type="button" className="btn-primary" onClick={() => navigator.clipboard?.writeText(inviteCode)}>
                {t('Copiar')}
              </button>
            </div>
            <div className="invite-hint">
              <span>{t('Vale para este workspace · qualquer participante online recebe')}</span>
              <button type="button" className="link-btn" onClick={() => void regenerate()} title={t('O código anterior deixa de valer')}>
                {t('Gerar novo')}
              </button>
            </div>
            <div className="invite-approve">
              <span className="grow">
                <b>{t('Aprovar antes de entrar')}</b>
                <span className="muted small">
                  {approve ? t('Qualquer participante online pode aceitar o pedido') : t('Quem tiver o código entra direto')}
                </span>
              </span>
              <button type="button" role="switch" className="switch" aria-checked={approve} aria-label={t('Aprovar antes de entrar')} onClick={() => setApprove(!approve)} />
            </div>
          </div>

          <div className="invite-people">
            <span className="invite-people-title">
              {people.length === 1
                ? t('Participantes · {n} pessoa · {online} online', { n: 1, online: online.length })
                : t('Participantes · {n} pessoas · {online} online', { n: people.length, online: online.length })}
            </span>
            {people.map((p) => (
              <div key={p.id} className="person-row">
                <span className="avatar md" style={{ background: p.color, opacity: p.online ? 1 : 0.45 }}>
                  {p.ini}
                </span>
                <span className="grow">
                  <span>{p.name}</span>
                  <span className="muted small">{p.sub}</span>
                </span>
                <span className="person-status" style={{ color: p.online ? '#8FE0B2' : '#7D848F' }}>
                  <span className="dot" style={{ background: p.online ? 'var(--ok)' : '#5A616C' }} />
                  {p.online ? t('online') : t('offline')}
                </span>
                {/* ⋯ de cada participante (menos você): remover do grupo. */}
                {!p.me && (
                  <span className="ws-more-wrap">
                    <button type="button" className="ws-more sm" aria-label={t('Opções de {nome}', { nome: p.name })} aria-expanded={personMenu === p.id} onClick={() => setPersonMenu(personMenu === p.id ? null : p.id)}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="5" cy="12" r="1.8" />
                        <circle cx="12" cy="12" r="1.8" />
                        <circle cx="19" cy="12" r="1.8" />
                      </svg>
                    </button>
                    {personMenu === p.id && (
                      <div className="popup ws-row-menu" role="menu">
                        <button
                          type="button"
                          className="menu-item danger"
                          role="menuitem"
                          onClick={async () => {
                            setPersonMenu(null)
                            const ok = await perguntar({
                              titulo: t('Remover {nome} do grupo?', { nome: p.name }),
                              mensagem: t('{nome} deixa de sincronizar com este workspace e recebe um aviso para excluir ou manter a cópia dela como um workspace separado.', { nome: p.name }),
                              confirmar: t('Remover'),
                              perigo: true
                            })
                            if (ok) void removeMember(p.id)
                          }}
                        >
                          <Icon name="trash" />
                          {t('Remover do grupo')}
                        </button>
                      </div>
                    )}
                  </span>
                )}
              </div>
            ))}
          </div>
          {/* Sair do grupo: só faz sentido com mais alguém no workspace. */}
          {ws.members.length > 1 && (
            <div className="invite-leave">
              <button
                type="button"
                className="menu-item danger"
                onClick={() => {
                  setPopup('none')
                  setLeaveOpen(true)
                }}
              >
                <Icon name="logout" />
                {t('Sair do grupo…')}
              </button>
            </div>
          )}
        </div>
      )}

      {leaveOpen && <LeaveDialog removed={false} wsName={ws.name} onClose={() => setLeaveOpen(false)} />}
      {removedFrom && <LeaveDialog removed wsName={removedFrom} />}
    </>
  )
}
