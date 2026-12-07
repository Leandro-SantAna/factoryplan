import { create } from 'zustand'

export type Screen = 'inicio' | 'blueprints' | 'ferrovia' | 'visao' | 'verificacao' | 'config' | 'app'
export type RailSelection = { kind: 'trem' | 'estacao'; id: string }

// Estado só de interface. Os dados do workspace (Yjs) entram depois.
type UiState = {
  screen: Screen
  setScreen: (screen: Screen) => void

  activeBlueprint: string
  pickBlueprint: (id: string) => void
  listPinned: boolean
  setListPinned: (pinned: boolean) => void

  selectedCard: string | null
  selectCard: (id: string | null) => void

  dockCategory: string | null
  setDockCategory: (id: string | null) => void
  favorites: string[]
  toggleFavorite: (id: string) => void

  recipesOpen: boolean
  setRecipesOpen: (open: boolean) => void
  /** Onde a busca de receitas procura: nome da receita, produto que sai, ou em tudo. */
  recipeScope: 'receita' | 'produz' | 'tudo'
  /** Alertas ignorados na Verificação, por workspace (só nesta sessão). */
  checksIgnored: Record<string, string[]>
  toggleCheckIgnored: (wsId: string, id: string) => void
  /** Tira dos ignorados os alertas que deixaram de existir (resolvidos): se voltarem, aparecem de novo. */
  pruneCheckIgnored: (wsId: string, live: Set<string>) => void
  /** Seção aberta nas Configurações do workspace (continua ao sair e voltar). */
  settingsSection: 'geral' | 'versao' | 'alternativas' | 'lixeira'
  setSettingsSection: (s: 'geral' | 'versao' | 'alternativas' | 'lixeira') => void
  /** Alerta aberto na Verificação (continua aberto ao sair e voltar para a tela, se ainda existir). */
  checksSel: string | null
  setChecksSel: (id: string | null) => void
  /** Pedido para a tela da ferrovia abrir já com um trem ou estação selecionado (ela limpa ao usar). */
  railFocus: { kind: 'trem' | 'estacao'; id: string } | null
  /** Pedido para o editor de blueprint ir até um card ao abrir (ele limpa ao usar). */
  cardFocus: string | null
  setCardFocus: (id: string | null) => void
  setRailFocus: (f: { kind: 'trem' | 'estacao'; id: string } | null) => void
  setRecipeScope: (scope: 'receita' | 'produz' | 'tudo') => void
  /** Há um board de blueprint aberto (a janela de receitas pode adicionar cards nele). */
  boardReady: boolean
  setBoardReady: (ready: boolean) => void
  /** Pedido da janela de receitas: o board aberto cria o card da máquina com esta receita. */
  addRequest: { recipeId: string } | null
  requestAdd: (recipeId: string) => void
  clearAdd: () => void

  /** Resumo do blueprint (painel da esquerda) oculto; salvo neste computador. */
  summaryHidden: boolean
  toggleSummary: () => void
  /** Quadros do painel do card que ficam fechados (vale para todos os cards; salvo neste computador). */
  closedBoxes: string[]
  toggleBox: (id: string) => void

  railTab: 'trens' | 'estacoes'
  setRailTab: (tab: 'trens' | 'estacoes') => void
  railSelection: RailSelection
  selectRail: (sel: RailSelection) => void
  mapExpanded: boolean
  setMapExpanded: (expanded: boolean) => void
}

const SUMMARY_KEY = 'factoryplan.resumoOculto'
function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}
const BOXES_KEY = 'factoryplan.painel.quadrosFechados'
function readClosedBoxes(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(BOXES_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

export const useUi = create<UiState>((set) => ({
  screen: 'inicio',
  setScreen: (screen) => set({ screen }),

  activeBlueprint: 'placas',
  pickBlueprint: (id) => set({ activeBlueprint: id }),
  listPinned: true,
  setListPinned: (listPinned) => set({ listPinned }),

  selectedCard: null,
  selectCard: (selectedCard) => set({ selectedCard }),

  dockCategory: 'favoritos',
  setDockCategory: (dockCategory) => set({ dockCategory }),
  favorites: ['construtor', 'montadora', 'fundidora', 'minerioFerro', 'divisor'],
  toggleFavorite: (id) =>
    set((s) => ({ favorites: s.favorites.includes(id) ? s.favorites.filter((f) => f !== id) : [...s.favorites, id] })),

  recipesOpen: false,
  setRecipesOpen: (recipesOpen) => set({ recipesOpen }),
  recipeScope: 'receita',
  checksIgnored: {},
  settingsSection: 'geral',
  setSettingsSection: (settingsSection) => set({ settingsSection }),
  checksSel: null,
  setChecksSel: (checksSel) => set({ checksSel }),
  railFocus: null,
  cardFocus: null,
  setCardFocus: (cardFocus) => set({ cardFocus }),
  setRailFocus: (railFocus) => set({ railFocus }),
  toggleCheckIgnored: (wsId, id) =>
    set((s) => {
      const list = s.checksIgnored[wsId] ?? []
      return { checksIgnored: { ...s.checksIgnored, [wsId]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] } }
    }),
  pruneCheckIgnored: (wsId, live) =>
    set((s) => {
      const list = s.checksIgnored[wsId] ?? []
      const keep = list.filter((id) => live.has(id))
      return keep.length === list.length ? s : { checksIgnored: { ...s.checksIgnored, [wsId]: keep } }
    }),
  setRecipeScope: (recipeScope) => set({ recipeScope }),
  boardReady: false,
  setBoardReady: (boardReady) => set({ boardReady }),
  addRequest: null,
  requestAdd: (recipeId) => set({ addRequest: { recipeId } }),
  clearAdd: () => set({ addRequest: null }),

  summaryHidden: readFlag(SUMMARY_KEY),
  toggleSummary: () =>
    set((s) => {
      try {
        localStorage.setItem(SUMMARY_KEY, s.summaryHidden ? '0' : '1')
      } catch {
        // Sem armazenamento local: vale só até fechar o app.
      }
      return { summaryHidden: !s.summaryHidden }
    }),
  closedBoxes: readClosedBoxes(),
  toggleBox: (id) =>
    set((s) => {
      const closedBoxes = s.closedBoxes.includes(id) ? s.closedBoxes.filter((x) => x !== id) : [...s.closedBoxes, id]
      try {
        localStorage.setItem(BOXES_KEY, JSON.stringify(closedBoxes))
      } catch {
        // Sem armazenamento local: a escolha vale só até fechar o app.
      }
      return { closedBoxes }
    }),

  railTab: 'trens',
  setRailTab: (railTab) => set({ railTab }),
  railSelection: { kind: 'trem', id: 't1' },
  selectRail: (railSelection) => set({ railSelection, railTab: railSelection.kind === 'trem' ? 'trens' : 'estacoes' }),
  mapExpanded: false,
  setMapExpanded: (mapExpanded) => set({ mapExpanded })
}))
