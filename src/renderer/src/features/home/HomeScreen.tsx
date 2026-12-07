import { useEffect, useState } from 'react'
import { useWorkspace } from '../../workspace'
import { Icon } from '../../components/Icon'
import { NewWorkspaceModal } from './NewWorkspaceModal'
import { ConnectModal } from './ConnectModal'
import { WorkspaceRows } from '../../components/WorkspaceMenu'
import { useUi } from '../../store'
import { t } from '../../i18n'

type Modal = 'none' | 'novo' | 'conectar'

// Tela de abertura (sempre a primeira ao abrir o app): criar, abrir um workspace deste computador
// ou entrar no de outra pessoa.
export function HomeScreen() {
  const list = useWorkspace((s) => s.list)
  const openWs = useWorkspace((s) => s.open)
  const refresh = useWorkspace((s) => s.refresh)
  const loadConfig = useWorkspace((s) => s.loadConfig)
  const [modal, setModal] = useState<Modal>('none')

  useEffect(() => {
    refresh()
    loadConfig()
  }, [refresh, loadConfig])

  return (
    <div className="home">
      <HomeBar />

      <main className="home-main home-simple">
        <div className="home-start">
          {/* Esquerda: criar ou entrar com código. */}
          <div className="home-start-actions">
            <button type="button" className="home-action" onClick={() => setModal('novo')}>
              <span className="home-action-icon accent">
                <Icon name="plus" size={20} stroke={2.4} />
              </span>
              <span className="grow" style={{ gap: 4 }}>
                <b>{t('Novo workspace')}</b>
                <span>{t('Comece uma fábrica do zero')}</span>
              </span>
            </button>
            <button type="button" className="home-action dashed" onClick={() => setModal('conectar')}>
              <span className="home-action-icon link">
                <Icon name="link" size={20} />
              </span>
              <span className="grow" style={{ gap: 4 }}>
                <b>{t('Conectar workspace')}</b>
                <span>{t('Entre com um código de convite')}</span>
              </span>
            </button>
          </div>
          {/* Direita: os workspaces deste computador (igual ao menu da barra). */}
          <span className="home-ws-title">{t('Workspaces')}</span>
          <section className="ws-menu-card home-ws-list">
            {list.length === 0 ? <span className="ws-menu-empty">{t('Nenhum workspace por aqui ainda.')}</span> : <WorkspaceRows list={list} onOpen={(id) => void openWs(id)} />}
          </section>
        </div>
      </main>

      {modal === 'novo' && <NewWorkspaceModal onClose={() => setModal('none')} />}
      {modal === 'conectar' && <ConnectModal onClose={() => setModal('none')} />}
    </div>
  )
}

/** Barra da tela inicial (e das Configurações do app abertas sem workspace): marca e Configurações/Voltar. */
export function HomeBar({ back }: { back?: boolean }) {
  const setScreen = useUi((s) => s.setScreen)
  return (
    <header className="home-bar">
      <span className="home-logo">
        <Icon name="logo" size={14} color="#121418" />
      </span>
      <span className="home-brand">FactoryPlan</span>
      <span className="spacer" />
      {back ? (
        <button type="button" className="home-bar-btn" onClick={() => setScreen('inicio')}>
          <Icon name="chevronLeft" size={15} />
          {t('Início')}
        </button>
      ) : (
        <button type="button" className="home-bar-btn" onClick={() => setScreen('app')}>
          <Icon name="gear" size={15} />
          {t('Configurações')}
        </button>
      )}
    </header>
  )
}
