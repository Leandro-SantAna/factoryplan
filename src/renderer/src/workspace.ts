import { create } from 'zustand'
import * as Y from 'yjs'
import type { AppConfig, CreateWorkspaceInput, FactoryPlanApi, WorkspaceLocal, WorkspaceSummary } from '@shared/types'
import { useUi } from './store'
import { trackVersions } from './editor/model'
import { createHistory } from './editor/history'
import { startPresence } from './presence'
import { embedGameData, embeddedGameData, gameVersionChange, missingGameRefs, setGameVersion, workspaceGameVersion } from './editor/gameVersion'
import { applyGameVersion, hasGameVersion, registerGameData } from './game'
import { perguntar } from './components/ConfirmDialog'
import { createElement } from 'react'
import { t } from './i18n'

// Workspace aberto na interface: uma cópia do documento Yjs que conversa com o processo principal.
// Toda alteração feita aqui vai para o principal (que salva no disco); alterações que chegam de
// fora (outros participantes, no futuro) são aplicadas aqui.

export const api: FactoryPlanApi = window.factoryplan ?? memoryApi()

/** history: desfazer/refazer das suas alterações (últimas 10). */
type Current = { summary: WorkspaceSummary; local: WorkspaceLocal; doc: Y.Doc; history: Y.UndoManager }

type WorkspaceState = {
  list: WorkspaceSummary[]
  loaded: boolean
  config: AppConfig | null
  current: Current | null
  /** Abrindo (ou trocando de) workspace: a tela inicial não reage enquanto isso. */
  opening: boolean
  refresh: () => Promise<void>
  loadConfig: () => Promise<void>
  saveMe: (me: AppConfig['me']) => Promise<void>
  create: (input: CreateWorkspaceInput) => Promise<void>
  open: (id: string) => Promise<void>
  close: () => Promise<void>
  rename: (id: string, name: string) => Promise<void>
  /** Exclui só deste computador (vai para a lixeira do app). */
  remove: (id: string) => Promise<void>
  /** Sair do grupo do workspace aberto: excluir deste computador ou manter como workspace só seu. */
  leave: (keep: boolean) => Promise<void>
  /** Remove um participante do grupo do workspace aberto. */
  removeMember: (memberId: string) => Promise<void>
  /** Você foi removido do workspace aberto por outra pessoa: o app pergunta o que fazer com a cópia. */
  removedFrom: string | null
  /** Preferências locais deste workspace (pastas abertas, favoritos…); salvas em local.json. */
  updateLocal: (fn: (ui: WorkspaceLocal['ui']) => Partial<WorkspaceLocal['ui']>) => void
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

let stopRemote: (() => void) | null = null
let stopPresence: (() => void) | null = null
/** Saindo do grupo por conta própria (não mostra o aviso de "você foi removido"). */
let leaving = false
/** Workspace que está sendo aberto agora. */
let openingId: string | null = null

/** Solta o workspace aberto na interface: histórico, documento e o do processo principal. */
async function release(cur: Current): Promise<void> {
  stopRemote?.()
  stopRemote = null
  stopPresence?.()
  stopPresence = null
  cur.history.destroy()
  cur.doc.destroy()
  await api.workspaces.close(cur.summary.id)
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  list: [],
  loaded: false,
  config: null,
  current: null,
  opening: false,
  removedFrom: null,

  refresh: async () => set({ list: await api.workspaces.list(), loaded: true }),

  loadConfig: async () => set({ config: await api.config.get() }),

  saveMe: async (me) => {
    const config = { ...(get().config ?? (await api.config.get())), me }
    await api.config.save(config)
    set({ config })
  },

  create: async (input) => {
    const summary = await api.workspaces.create(input)
    await get().saveMe(input.me)
    await get().open(summary.id)
  },

  open: async (id) => {
    // Já abrindo (ou aberto) este mesmo workspace: não abre de novo.
    if (get().opening && openingId === id) return
    if (get().current?.summary.id === id) return
    openingId = id
    // Trocar de workspace: solta o atual sem passar pela tela inicial (que abriria o último usado).
    set({ opening: true })
    try {
      const prev = get().current
      if (prev) {
        set({ current: null })
        await release(prev)
      }
      const opened = await api.workspaces.open(id)
      const doc = new Y.Doc()
      trackVersions(doc)
      Y.applyUpdate(doc, opened.state, 'main')
      doc.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== 'main') api.workspaces.pushUpdate(id, update)
      })
      stopRemote = api.workspaces.onRemoteUpdate((wsId, update) => {
        if (wsId === id) Y.applyUpdate(doc, update, 'main')
      })
      // Participantes mudam (alguém entrou pelo convite): o resumo acompanha (ícone de compartilhado).
      doc.getMap('members').observeDeep(() => {
        const cur = get().current
        if (cur?.doc !== doc) return
        const members: WorkspaceSummary['members'] = []
        doc.getMap<Y.Map<unknown>>('members').forEach((m, mid) => {
          if (!m.get('removed')) members.push({ id: mid, name: String(m.get('name') ?? ''), color: String(m.get('color') ?? '#9AA1AC'), me: mid === cur.local.memberId })
        })
        members.sort((a, b) => Number(b.me) - Number(a.me))
        // Outra pessoa me removeu do grupo: o app pergunta o que fazer com a cópia.
        const mine = doc.getMap<Y.Map<unknown>>('members').get(cur.local.memberId)
        const removedFrom = mine?.get('removed') && !leaving ? cur.summary.name : get().removedFrom
        set({ current: { ...cur, summary: { ...cur.summary, members } }, removedFrom })
      })
      // Nome, cor e ícone (Configurações do workspace, ou outra pessoa do grupo): o resumo acompanha.
      doc.getMap('meta').observe(() => {
        const cur = get().current
        if (cur?.doc !== doc) return
        const meta = doc.getMap('meta')
        // Versão do jogo trocada (aqui ou por outra pessoa do grupo): recarrega os dados e recalcula.
        adoptGameData(doc)
        applyGameVersion(workspaceGameVersion(doc))
        const summary = { ...cur.summary, name: String(meta.get('name') ?? cur.summary.name), color: String(meta.get('color') ?? cur.summary.color), icon: meta.get('icon') ? String(meta.get('icon')) : null }
        set({ current: { ...cur, summary } })
        // A lista (menu e tela inicial) vem do processo principal: relê depois que ele gravar a mudança.
        setTimeout(() => void get().refresh(), 400)
      })
      // O histórico começa depois de carregar: abrir o workspace não é uma ação que se desfaz.
      const history = createHistory(doc)
      // Presença: quem está conectado, onde está e o ponteiro do mouse (com o meu nome e cor aqui).
      // Começa ANTES de mostrar o workspace: a tela do blueprint já informa onde estou ao montar.
      const meM = doc.getMap<Y.Map<unknown>>('members').get(opened.local.memberId)
      const cfg = get().config
      stopPresence = startPresence(id, {
        memberId: opened.local.memberId,
        name: String(meM?.get('name') ?? cfg?.me.name ?? t('Você')),
        color: String(meM?.get('color') ?? cfg?.me.color ?? '#F5A524')
      })
      // Removido do grupo enquanto o app estava fechado: o aviso aparece ao abrir.
      const removedNow = !!doc.getMap<Y.Map<unknown>>('members').get(opened.local.memberId)?.get('removed')
      // Versão adicionada por outra pessoa do grupo (veio dentro do workspace): passa a existir aqui.
      adoptGameData(doc)
      // Os dados de uma versão adicionada que se usa aqui vão junto no workspace (para o grupo).
      embedGameData(doc)
      // Dados do jogo na versão do workspace ANTES de mostrar qualquer tela (cálculos e nomes).
      applyGameVersion(workspaceGameVersion(doc))
      // Os dados da versão podem chegar depois (sincronização): ao chegar, registra e recalcula.
      doc.getMap('settings').observe((e) => {
        if (!e.keysChanged.has('gameData') || get().current?.doc !== doc) return
        if (adoptGameData(doc)) applyGameVersion(workspaceGameVersion(doc))
      })
      set({ current: { summary: opened.summary, local: opened.local, doc, history }, removedFrom: removedNow ? opened.summary.name : null })
      useUi.getState().setScreen('blueprints')
      checkGameVersion(id, doc)
    } finally {
      set({ opening: false })
    }
  },

  close: async () => {
    const cur = get().current
    set({ current: null })
    if (cur) await release(cur)
    useUi.getState().setScreen('inicio')
    await get().refresh()
  },

  rename: async (id, name) => {
    const cur = get().current
    // Aberto: muda no documento da interface (salva e, com o P2P, sincroniza).
    if (cur?.summary.id === id) {
      cur.doc.getMap('meta').set('name', name.trim())
      set({ current: { ...cur, summary: { ...cur.summary, name: name.trim() } } })
    } else await api.workspaces.rename(id, name)
    await get().refresh()
  },

  remove: async (id) => {
    const cur = get().current
    if (cur?.summary.id !== id) {
      await api.workspaces.remove(id)
      await get().refresh()
      return
    }
    // Excluir o workspace aberto: solta, exclui e volta para a tela inicial (não abre outro).
    set({ opening: true, current: null })
    try {
      await release(cur)
      await api.workspaces.remove(id)
      await get().refresh()
    } finally {
      set({ opening: false })
    }
    useUi.getState().setScreen('inicio')
  },

  leave: async (keep) => {
    const cur = get().current
    if (!cur) return
    const me = cur.doc.getMap<Y.Map<unknown>>('members').get(cur.local.memberId)
    // Avisa o grupo que saí (só se saí por conta própria; quem foi removido já está marcado).
    if (me && !me.get('removed')) {
      leaving = true
      me.set('removed', true)
      me.set('left', true)
      // Dá tempo da alteração chegar a quem está conectado.
      await new Promise((r) => setTimeout(r, 400))
    }
    set({ opening: true, current: null, removedFrom: null })
    let next: string | null = null
    try {
      await release(cur)
      const local = await api.workspaces.leave(cur.summary.id, keep)
      next = local?.id ?? null
      await get().refresh()
    } finally {
      leaving = false
      set({ opening: false })
    }
    // Manteve a cópia: abre ela. Excluiu: volta para a tela inicial (como ao excluir).
    if (next) await get().open(next)
    else useUi.getState().setScreen('inicio')
  },

  removeMember: async (memberId) => {
    const cur = get().current
    const m = cur?.doc.getMap<Y.Map<unknown>>('members').get(memberId)
    if (!cur || !m) return
    m.set('removed', true)
    m.set('removedBy', cur.local.memberId)
    // A remoção chega primeiro a quem foi removido (para o aviso); depois a conexão para de sincronizar.
    await new Promise((r) => setTimeout(r, 600))
    await api.p2p.drop(cur.summary.id, memberId)
    // Código de convite novo: quem foi removido não consegue pedir para entrar com o antigo.
    await api.p2p.share(cur.summary.id, true)
  },

  updateLocal: (fn) => {
    const cur = get().current
    if (!cur) return
    const local = { ...cur.local, ui: { ...cur.local.ui, ...fn(cur.local.ui) } }
    set({ current: { ...cur, local } })
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => api.workspaces.saveLocal(cur.summary.id, local), 400)
  }
}))

/**
 * Versão adicionada que veio dentro do workspace (outra pessoa do grupo adicionou) e este computador
 * ainda não tem: registra e guarda, para ficar disponível também nos outros workspaces.
 */
function adoptGameData(doc: Y.Doc): boolean {
  const d = embeddedGameData(doc)
  if (!d || hasGameVersion(d.versao)) return false
  registerGameData(d)
  void api.gameData.save(d).catch(() => undefined)
  return true
}

/**
 * Dados do jogo do app diferentes dos registrados no workspace: backup antes, aviso do que deixou
 * de existir (se houver) e registro da versão nova.
 */
async function checkGameVersion(id: string, doc: Y.Doc): Promise<void> {
  const change = gameVersionChange(doc)
  if (!change) return
  // Workspace novo (sem versão e sem cards): só registra a versão.
  if (change.from === null && doc.getMap('cards').size === 0) return setGameVersion(doc)
  await api.backups.create(id, 'dados-do-jogo')
  const missing = missingGameRefs(doc)
  setGameVersion(doc)
  if (!missing.length) return
  const h = createElement
  const kindName = { receita: t('receita'), item: t('item'), máquina: t('máquina') }
  await perguntar({
    titulo: t('Versão do jogo indisponível'),
    mensagem: h(
      'div',
      { className: 'game-missing' },
      h(
        'p',
        null,
        t('Este workspace usava a versão {de} do jogo, que o app não tem; passou para a {para}. Estes itens usados no workspace não existem nela e precisam ser trocados (um backup foi feito antes):', {
          de: change.from ?? t('(sem versão)'),
          para: change.to
        })
      ),
      h(
        'ul',
        null,
        missing.slice(0, 12).map((m) => h('li', { key: m.kind + m.id }, h('b', null, m.id), ` ${t('— {tipo}, em {onde}', { tipo: kindName[m.kind], onde: m.where })}`))
      ),
      missing.length > 12 ? h('p', null, t('…e mais {n}.', { n: missing.length - 12 })) : null
    ),
    confirmar: t('Entendi'),
    cancelar: null,
    perigo: true
  })
}

// Só em desenvolvimento: acesso ao workspace aberto pelo console, para testes.
if (import.meta.env.DEV) (window as unknown as { __fp: unknown }).__fp = useWorkspace

/** Código de convite exibido (a geração e validação reais chegam com a conexão P2P). */
export function inviteCodeFor(id: string): string {
  const hex = id.replace(/-/g, '').toUpperCase()
  return `FPLAN-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`
}

/** "hoje", "ontem", "há 3 dias"… */
export function openedAgo(iso: string | null): string {
  if (!iso) return t('nunca aberto')
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days <= 0) return t('aberto hoje')
  if (days === 1) return t('aberto ontem')
  return t('aberto há {n} dias', { n: days })
}

// Fora do Electron (pré-visualização no navegador) não há processo principal: usa uma versão
// em memória, que não salva nada, só para a interface funcionar.
function memoryApi(): FactoryPlanApi {
  const docs = new Map<string, { doc: Y.Doc; local: WorkspaceLocal }>()
  let config: AppConfig = { me: { name: t('Você'), color: '#F5A524' }, showSomersloops: false }
  const summary = (id: string): WorkspaceSummary => {
    const { doc, local } = docs.get(id)!
    const meta = doc.getMap('meta')
    return {
      id,
      name: String(meta.get('name')),
      color: String(meta.get('color')),
      icon: meta.get('icon') ? String(meta.get('icon')) : null,
      gameDataVersion: meta.get('gameDataVersion') ? String(meta.get('gameDataVersion')) : null,
      counts: { blueprints: doc.getMap('blueprints').size, stations: doc.getMap('stations').size, trains: doc.getMap('trains').size },
      members: [{ id: local.memberId, name: config.me.name, color: config.me.color, me: true }],
      lastOpenedAt: local.lastOpenedAt
    }
  }
  return {
    platform: 'browser',
    config: { get: async () => config, save: async (c) => void (config = c) },
    workspaces: {
      list: async () => [...docs.keys()].map(summary),
      create: async (input) => {
        const id = crypto.randomUUID()
        const doc = new Y.Doc()
        doc.getMap('meta').set('name', input.name)
        doc.getMap('meta').set('color', input.me.color)
        docs.set(id, {
          doc,
          local: { memberId: 'm_local', lastOpenedAt: null, ui: { activeBlueprintId: null, openFolders: [], favorites: [], viewports: {}, railMapExpanded: false, listPinned: true, dockCategory: 'producao' } }
        })
        return summary(id)
      },
      open: async (id) => {
        const entry = docs.get(id)!
        entry.local.lastOpenedAt = new Date().toISOString()
        return { summary: summary(id), state: Y.encodeStateAsUpdate(entry.doc), local: entry.local }
      },
      close: async () => {},
      pushUpdate: (id, update) => Y.applyUpdate(docs.get(id)!.doc, update),
      saveLocal: async () => {},
      rename: async (id, name) => {
        docs.get(id)!.doc.getMap('meta').set('name', name)
        return summary(id)
      },
      remove: async (id) => void docs.delete(id),
      leave: async (id) => {
        docs.delete(id)
        return null
      },
      onRemoteUpdate: () => () => {}
    },
    // Sem lixeira fora do app (excluir é definitivo).
    trash: {
      list: async () => [],
      restore: async () => {
        throw new Error(t('A lixeira só existe no app'))
      },
      purge: async () => {}
    },
    // Sem rede fora do app.
    p2p: {
      share: async () => ({ inviteCode: 'FPLAN-0000-0000-0000', peers: 0 }),
      peers: async () => 0,
      join: async () => ({ status: 'erro', message: t('A conexão só existe no app') }),
      cancelJoin: async () => {},
      onJoinProgress: () => () => {},
      onRequest: () => () => {},
      onRequestGone: () => () => {},
      respond: async () => {},
      drop: async () => {},
      status: async () => ({ online: true }),
      onStatus: () => () => {},
      setPresence: () => {},
      onPresence: () => () => {}
    },
    // Sem disco, sem backups.
    gameData: {
      imported: () => [],
      detect: async () => [],
      pickFolder: async () => null,
      inspect: async () => ({ ok: false, error: t('Só no app instalado.') }),
      save: async () => undefined,
      remove: async () => undefined
    },
    update: {
      get: async () => ({ status: 'dev', current: __APP_VERSION__ }),
      check: async () => undefined,
      download: async () => undefined,
      install: async () => undefined,
      onState: () => () => undefined
    },
    i18n: {
      state: () => ({ language: config.language ?? 'pt-BR', imported: [] }),
      exportFile: async () => null,
      importFile: async () => null,
      remove: async () => undefined
    },
    backups: {
      list: async () => [],
      create: async () => null,
      state: async () => new Uint8Array(),
      openCopy: async () => {
        throw new Error(t('Backups só existem no app'))
      }
    }
  }
}
