// Tipos compartilhados entre o processo principal, o preload e a interface.
import type { TranslationFile } from './i18n/translate'

/** Resumo de um workspace para a tela inicial (lido do documento salvo). */
/** Workspace na lixeira do app. */
export type TrashedWorkspace = WorkspaceSummary & { deletedAt: string }

export type WorkspaceSummary = {
  id: string
  name: string
  color: string
  /** Ícone do jogo (item ou máquina) no quadrado do workspace; sem ícone, mostra a inicial do nome. */
  icon: string | null
  /** Versão dos dados do jogo que o workspace usa (null = ainda sem versão). */
  gameDataVersion: string | null
  counts: { blueprints: number; stations: number; trains: number }
  members: { id: string; name: string; color: string; me: boolean }[]
  lastOpenedAt: string | null
}

/** Estado local de uma pessoa num workspace (local.json). Não sincroniza. */
export type WorkspaceLocal = {
  memberId: string
  /** Acesso ao grupo (P2P): segredo, código de convite e a versão dele. Só neste computador. */
  access?: { secret: string; inviteCode: string; epoch?: number }
  lastOpenedAt: string | null
  ui: {
    activeBlueprintId: string | null
    openFolders: string[]
    favorites: string[]
    viewports: Record<string, { x: number; y: number; zoom: number }>
    railMapExpanded: boolean
    listPinned: boolean
    dockCategory: string | null
  }
}

/** Resultado de abrir um workspace: o estado completo do Yjs para montar a cópia na interface. */
export type OpenedWorkspace = {
  summary: WorkspaceSummary
  state: Uint8Array
  local: WorkspaceLocal
}

/** Configuração do app (config.json). Não sincroniza. */
export type AppConfig = {
  me: { name: string; color: string }
  showSomersloops: boolean
  /** Idioma do app (interface e nomes do jogo), por computador: 'pt-BR' (padrão), 'en' ou um carregado. */
  language?: string
}

/**
 * Atualização automática (pelas Releases do GitHub). Ao abrir o app instalado ele procura uma versão
 * nova; se houver, a interface pergunta antes de baixar e instalar.
 * - dev: rodando em desenvolvimento (não há o que atualizar);
 * - none: já está na mais nova; available: há versão nova (ainda não baixada);
 * - downloading: baixando (percent 0–100); ready: baixada, pronta para instalar.
 */
export type UpdateState = {
  status: 'idle' | 'dev' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'
  /** Versão instalada. */
  current: string
  /** Versão nova encontrada. */
  version?: string
  percent?: number
  error?: string
  /** A última busca foi pedida pela pessoa (mostra o resultado mesmo quando não há versão nova). */
  manual?: boolean
}

export type CreateWorkspaceInput = {
  name: string
  me: { name: string; color: string }
}

/** Tipo do backup: de hora em hora, diário, manual (a pedido) ou antes de uma operação de risco. */
export type BackupKind = 'hora' | 'dia' | 'manual' | 'antes'

/** Um backup local de um workspace (pasta backups\ do workspace). */
export type BackupInfo = {
  file: string
  kind: BackupKind
  /** Motivo do backup "antes" (ex.: "restaurar", "dados-do-jogo", "manual"). */
  reason: string | null
  createdAt: string
  name: string
  counts: { blueprints: number; stations: number; trains: number }
  size: number
}

/**
 * Presença de uma pessoa num workspace (não é salva): onde está e o ponteiro do mouse.
 * cursor está em coordenadas do canvas do blueprint (não da tela), ou null fora do canvas.
 */
export type Presence = { memberId: string; name: string; color: string; screen: string; blueprintId: string | null; cursor: { x: number; y: number } | null }
/** Presença de quem está conectado, com a chave de quem enviou (uma por conexão). */
export type PeerPresence = Presence & { peer: string }

/** Compartilhar um workspace: o código de convite e quantos participantes estão conectados agora. */
export type ShareInfo = { inviteCode: string; peers: number }

/** Pedido de entrada recebido por quem tem o workspace aberto. */
export type JoinRequest = { requestId: string; wsId: string; wsName: string; name: string; color: string }

/** Andamento de quem está entrando. */
export type JoinProgress = 'procurando' | 'aguardando' | 'baixando'

/** Resultado de entrar com um código. */
export type JoinResult =
  | { status: 'ok'; summary: WorkspaceSummary; merged: boolean; host?: string; already?: boolean }
  | { status: 'ninguem' | 'recusado' | 'membro' | 'cancelado' | 'erro'; message?: string }

/** API exposta pelo preload em window.factoryplan. */
// ---------- Dados do jogo (uma versão completa, convertida do Docs oficial) ----------
type GameName = { en: string; pt: string }
type GameQty = { item: string; qtd: number }
export type GameDataFile = {
  versao: string
  /** Build do jogo (ex.: "523335"); distingue hotfixes com o mesmo número de versão. */
  build?: string
  /** true = adicionada pela pessoa (lida da pasta do jogo); sem isso, veio com o app. */
  importado?: boolean
  /** Quando foi adicionada (ISO). */
  importadoEm?: string
  fonte?: string
  itens: Record<string, GameName & { liquido: boolean }>
  receitas: Record<string, GameName & { alternativa: boolean; maquina: string; tempo: number; entradas: GameQty[]; saidas: GameQty[] }>
  maquinas: Record<string, GameName & { energia: number; somersloops?: number; somersloopExpoente?: number }>
  extratores: Record<string, { recursos: string[]; porCiclo: number; ciclo: number; pureza: boolean }>
  geradores: Record<string, { combustiveis: string[]; energia: number; agua: boolean; consumo: Record<string, number>; aguaPorMin: number; subproduto: Record<string, { item: string; porMin: number }> }>
}

/** Resultado da leitura de uma pasta do jogo: os dados convertidos, ou o motivo de não servir. */
export type GameFolderResult = { ok: true; root: string; data: GameDataFile } | { ok: false; error: string }

export type FactoryPlanApi = {
  platform: string
  config: {
    get: () => Promise<AppConfig>
    save: (config: AppConfig) => Promise<void>
  }
  workspaces: {
    list: () => Promise<WorkspaceSummary[]>
    create: (input: CreateWorkspaceInput) => Promise<WorkspaceSummary>
    open: (id: string) => Promise<OpenedWorkspace>
    close: (id: string) => Promise<void>
    /** Alteração do Yjs feita na interface, para salvar (e, no futuro, enviar aos outros). */
    pushUpdate: (id: string, update: Uint8Array) => void
    saveLocal: (id: string, local: WorkspaceLocal) => Promise<void>
    rename: (id: string, name: string) => Promise<WorkspaceSummary>
    /** Exclui só deste computador: a pasta vai para a lixeira do app. */
    remove: (id: string) => Promise<void>
    /** Sair do grupo: excluir deste computador ou manter como workspace só seu (UUID novo). */
    leave: (id: string, keep: boolean) => Promise<WorkspaceSummary | null>
    /** Alterações vindas de fora da interface (outros participantes, no futuro). */
    onRemoteUpdate: (listener: (id: string, update: Uint8Array) => void) => () => void
  }
  /** Lixeira do app (workspaces excluídos deste computador). */
  trash: {
    list: () => Promise<TrashedWorkspace[]>
    restore: (id: string) => Promise<WorkspaceSummary>
    /** Exclui permanentemente: a pasta vai para a Lixeira do sistema. */
    purge: (id: string) => Promise<void>
  }
  p2p: {
    /** Compartilhar (cria o código na primeira vez); regenerate troca o código (o antigo deixa de valer). */
    share: (id: string, regenerate?: boolean) => Promise<ShareInfo>
    peers: (id: string) => Promise<number>
    /** Entrar com um código de convite. */
    join: (code: string, me: { name: string; color: string }) => Promise<JoinResult>
    cancelJoin: () => Promise<void>
    onJoinProgress: (listener: (p: JoinProgress) => void) => () => void
    /** Pedido de entrada para aprovar (aceitar ou recusar). */
    onRequest: (listener: (r: JoinRequest) => void) => () => void
    /** Quem pediu desistiu antes da resposta. */
    onRequestGone: (listener: (requestId: string) => void) => () => void
    respond: (requestId: string, ok: boolean) => Promise<void>
    /** Conexão com a rede (sem rede, nada sincroniza; as alterações ficam salvas aqui). */
    status: () => Promise<{ online: boolean }>
    onStatus: (listener: (s: { online: boolean }) => void) => () => void
    /** Participante removido: para de sincronizar com ele. */
    drop: (wsId: string, memberId: string) => Promise<void>
    /** Minha presença neste workspace (enviada aos conectados; null ao sair). */
    setPresence: (wsId: string, p: Presence | null) => void
    /** Presença de quem está conectado ao workspace (a lista inteira a cada mudança). */
    onPresence: (listener: (wsId: string, list: PeerPresence[]) => void) => () => void
  }
  gameData: {
    /** Versões adicionadas pela pessoa (síncrono: a interface precisa delas antes de abrir qualquer workspace). */
    imported: () => GameDataFile[]
    /** Pastas do jogo encontradas neste computador (Epic e Steam), já validadas. */
    detect: () => Promise<string[]>
    /** Janela para escolher a pasta do jogo. null = cancelou. */
    pickFolder: (defaultPath?: string) => Promise<string | null>
    /** Valida a pasta (é mesmo do Satisfactory?), lê a versão e converte os dados. Não salva. */
    inspect: (folder: string) => Promise<GameFolderResult>
    /** Guarda uma versão (importada ou recebida dentro de um workspace compartilhado). */
    save: (data: GameDataFile) => Promise<void>
    remove: (versao: string) => Promise<void>
  }
  /** Idioma do app e arquivos de tradução. */
  update: {
    /** Situação da atualização agora (a versão nova encontrada, o progresso do download…). */
    get: () => Promise<UpdateState>
    /** Procura uma versão nova (manual = pedida pela pessoa, na tela Versão). */
    check: (manual: boolean) => Promise<void>
    /** Baixa a versão encontrada (depois que a pessoa confirma). */
    download: () => Promise<void>
    /** Fecha o app, instala a versão baixada e abre de novo. */
    install: () => Promise<void>
    onState: (listener: (state: UpdateState) => void) => () => void
  }
  i18n: {
    /** Idioma escolhido e idiomas carregados (síncrono: a interface precisa antes de desenhar). */
    state: () => { language: string; imported: TranslationFile[] }
    /** Salva o arquivo de tradução (janela para escolher onde). null = cancelou; senão o caminho. */
    exportFile: (content: string, suggestedName: string) => Promise<string | null>
    /** Escolhe e confere um arquivo traduzido e guarda como idioma novo. null = cancelou. */
    importFile: () => Promise<{ ok: true; data: TranslationFile } | { ok: false; error: string } | null>
    remove: (code: string) => Promise<void>
  }
  backups: {
    list: (id: string) => Promise<BackupInfo[]>
    /** Backup agora (a pedido ou antes de uma operação de risco). */
    create: (id: string, reason: string) => Promise<BackupInfo | null>
    /** Estado completo do Yjs guardado no backup (para restaurar para todos). */
    state: (id: string, file: string) => Promise<Uint8Array>
    /** Cria um workspace novo, separado, a partir do backup. */
    openCopy: (id: string, file: string) => Promise<WorkspaceSummary>
  }
}
