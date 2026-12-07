import { Fragment } from 'react'
import { useGameData } from './game'
import { ConfirmHost, perguntar } from './components/ConfirmDialog'
import { JoinRequestsHost } from './components/JoinRequests'
import { updatePresence } from './presence'
import { ToastHost, avisar } from './components/Toast'
import { UpdateHost, startUpdates } from './features/settings/updates'
import { stepHistory } from './editor/history'
import { useEffect } from 'react'
import { useUi } from './store'
import { TopBar } from './components/TopBar'
import { RecipeSearch } from './components/RecipeSearch'
import { OverviewScreen } from './features/overview/OverviewScreen'
import { ChecksScreen } from './features/checks/ChecksScreen'
import { HomeBar, HomeScreen } from './features/home/HomeScreen'
import { EmptyWorkspace } from './features/home/EmptyWorkspace'
import { SettingsScreen } from './features/settings/SettingsScreen'
import { EditorScreen } from './editor/EditorScreen'
import { RailScreen } from './features/rail/RailScreen'
import { useWorkspace } from './workspace'
import { t, useLang } from './i18n'

/** Trocou o idioma (Configurações do app): a interface inteira remonta já traduzida. */
export function App() {
  const langTick = useLang((s) => s.tick)
  return <AppScreens key={langTick} />
}

function AppScreens() {
  const screen = useUi((s) => s.screen)
  const recipesOpen = useUi((s) => s.recipesOpen)
  const setRecipesOpen = useUi((s) => s.setRecipesOpen)
  const current = useWorkspace((s) => s.current)
  const gameTick = useGameData((s) => s.tick)
  const opening = useWorkspace((s) => s.opening)

  // Ctrl+Z desfaz e Ctrl+Y (ou Ctrl+Shift+Z) refaz as suas alterações. Dentro de um campo de
  // texto, vale o desfazer do próprio campo.
  useEffect(() => {
    if (!current) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      const redo = k === 'y' || (k === 'z' && e.shiftKey)
      if (k !== 'z' && !redo) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      e.preventDefault()
      const r = stepHistory(current.history, current.doc, redo)
      if (r === 'vazio') avisar(redo ? t('Nada para refazer') : t('Nada para desfazer (o histórico guarda as últimas 10 ações)'))
      else if (r === 'ok') avisar(redo ? t('Refeito') : current.history.undoStack.length === 1 ? t('Desfeito · {n} ação restante', { n: 1 }) : t('Desfeito · {n} ações restantes', { n: current.history.undoStack.length }))
      else
        void perguntar({
          titulo: redo ? t('Não foi possível refazer') : t('Não foi possível desfazer'),
          mensagem: t('O que você alterou foi mudado ou removido depois por outra pessoa do workspace. Essa ação saiu do histórico; as alterações dos outros continuam valendo.'),
          confirmar: t('Entendi'),
          cancelar: null,
          perigo: true
        })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current])

  // Presença: em qual aba estou (os outros veem meu ponteiro só se estiverem no mesmo lugar).
  useEffect(() => {
    if (current) updatePresence({ screen, cursor: null })
  }, [screen, current])

  // Ctrl+K abre a busca de receitas (só na aba Blueprints, onde ela fica); Esc fecha.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (useUi.getState().screen !== 'blueprints') return
        e.preventDefault()
        setRecipesOpen(true)
      } else if (e.key === 'Escape') {
        setRecipesOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setRecipesOpen])

  // Trocando de workspace: nada por um instante (sem piscar a tela inicial).
  if (!current && opening) return <div className="app-blank" />
  if (screen === 'inicio' || !current) {
    // Configurações do app também abrem sem workspace (pela tela inicial).
    const settings = screen === 'app'
    return (
      <div className="app">
        {settings ? (
          <>
            <HomeBar back />
            <SettingsScreen scope="app" />
          </>
        ) : (
          <HomeScreen />
        )}
        <ConfirmHost />
        <JoinRequestsHost />
        <ToastHost />
        <UpdateHost />
      </div>
    )
  }

  return (
    <div className="app">
      <TopBar />
      {/* Trocou a versão do jogo: a tela remonta e tudo é recalculado com os dados novos. */}
      <Fragment key={gameTick}>
      {screen === 'visao' ? (
        <OverviewScreen />
      ) : screen === 'verificacao' ? (
        <ChecksScreen />
      ) : screen === 'config' ? (
        <SettingsScreen scope="workspace" />
      ) : screen === 'app' ? (
        <SettingsScreen scope="app" />
      ) : screen === 'blueprints' ? (
        <EditorScreen />
      ) : screen === 'ferrovia' ? (
        <RailScreen />
      ) : (
        <EmptyWorkspace screen={screen} />
      )}
      </Fragment>
      {recipesOpen && <RecipeSearch />}
      <ConfirmHost />
      <JoinRequestsHost />
      <ToastHost />
      <UpdateHost />
    </div>
  )
}
