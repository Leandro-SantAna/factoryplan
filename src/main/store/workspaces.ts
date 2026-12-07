import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import * as Y from 'yjs'
import { shell } from 'electron'
import type { CreateWorkspaceInput, OpenedWorkspace, TrashedWorkspace, WorkspaceLocal, WorkspaceSummary } from '@shared/types'
import { dataDir, trashDir, trashedDir, workspaceDb, workspaceDir, workspaceLocal, workspacesDir } from '../paths'
import { join } from 'node:path'
import { YStore } from './ydb'
import { t } from '../i18n'
import { readConfig } from './config'
import { autoBackup, readBackupState, writeBackup } from './backups'
import { normalizeCode, P2P } from '../p2p'

// Workspaces locais: uma pasta por workspace (nome = UUID), com workspace.db e local.json.

const open = new Map<string, YStore>()

const newMemberId = () => 'm_' + randomBytes(6).toString('hex')

function defaultLocal(memberId: string): WorkspaceLocal {
  return {
    memberId,
    lastOpenedAt: null,
    ui: { activeBlueprintId: null, openFolders: [], favorites: [], viewports: {}, railMapExpanded: false, listPinned: true, dockCategory: 'producao' }
  }
}

function readLocal(id: string, file = workspaceLocal(id)): WorkspaceLocal {
  if (!existsSync(file)) return defaultLocal(newMemberId())
  try {
    const raw = JSON.parse(readFileSync(file, 'utf-8')) as WorkspaceLocal
    return { ...defaultLocal(raw.memberId ?? newMemberId()), ...raw, ui: { ...defaultLocal('').ui, ...raw.ui } }
  } catch {
    return defaultLocal(newMemberId())
  }
}

function writeLocal(id: string, local: WorkspaceLocal): void {
  writeFileSync(workspaceLocal(id), JSON.stringify(local, null, 2), 'utf-8')
}

// Conta só o que não está na lixeira.
function countLive(m: Y.Map<unknown>): number {
  let n = 0
  m.forEach((v) => {
    if (!(v instanceof Y.Map) || !v.get('deletedAt')) n++
  })
  return n
}

function summarize(doc: Y.Doc, local: WorkspaceLocal): WorkspaceSummary {
  const meta = doc.getMap('meta')
  const members: WorkspaceSummary['members'] = []
  doc.getMap('members').forEach((v, id) => {
    const m = v as Y.Map<unknown>
    if (m.get('removed')) return
    members.push({ id, name: String(m.get('name') ?? ''), color: String(m.get('color') ?? '#9AA1AC'), me: id === local.memberId })
  })
  members.sort((a, b) => Number(b.me) - Number(a.me))
  return {
    id: String(meta.get('id')),
    name: String(meta.get('name') ?? 'Sem nome'),
    color: String(meta.get('color') ?? '#F5A524'),
    icon: meta.get('icon') ? String(meta.get('icon')) : null,
    gameDataVersion: meta.get('gameDataVersion') ? String(meta.get('gameDataVersion')) : null,
    counts: {
      blueprints: countLive(doc.getMap('blueprints')),
      stations: countLive(doc.getMap('stations')),
      trains: countLive(doc.getMap('trains'))
    },
    members,
    lastOpenedAt: local.lastOpenedAt
  }
}

function store(id: string, create = false): YStore {
  let s = open.get(id)
  if (!s) {
    if (!create && !existsSync(workspaceDb(id))) throw new Error(`Workspace não encontrado: ${id}`)
    s = new YStore(workspaceDb(id))
    open.set(id, s)
  }
  return s
}

/** Lista os workspaces deste computador, do aberto mais recentemente para o mais antigo. */
export function listWorkspaces(): WorkspaceSummary[] {
  const ids = readdirSync(workspacesDir(), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(workspaceDb(d.name)))
    .map((d) => d.name)
  const out: WorkspaceSummary[] = []
  for (const id of ids) {
    const local = readLocal(id)
    const cached = open.get(id)
    if (cached) {
      out.push(summarize(cached.doc, local))
      continue
    }
    const tmp = new YStore(workspaceDb(id))
    out.push(summarize(tmp.doc, local))
    tmp.close()
  }
  return out.sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''))
}

export function createWorkspace(input: CreateWorkspaceInput): WorkspaceSummary {
  const id = randomUUID()
  mkdirSync(workspaceDir(id), { recursive: true })
  const local = defaultLocal(newMemberId())
  writeLocal(id, local)
  const s = store(id, true)
  s.doc.transact(() => {
    const meta = s.doc.getMap('meta')
    meta.set('id', id)
    meta.set('name', input.name.trim() || 'Nova fábrica')
    meta.set('color', input.me.color)
    meta.set('schemaVersion', 1)
    // A versão dos dados do jogo é registrada pela interface ao abrir (ela é quem conhece os dados).
    meta.set('gameDataVersion', null)
    meta.set('accessEpoch', 0)
    meta.set('createdAt', new Date().toISOString())
    s.doc.getMap('settings').set('requireApproval', true)
    s.doc.getMap('members').set(local.memberId, new Y.Map<unknown>(Object.entries({ name: input.me.name, color: input.me.color, joinedAt: new Date().toISOString() })))
  })
  return summarize(s.doc, local)
}

export function openWorkspace(id: string): OpenedWorkspace {
  const s = store(id)
  // Compartilhado: entra na rede e sincroniza com quem estiver online.
  p2p.attach(id, s.doc)
  // Backup do dia (o estado de quando foi aberto) e, se for a hora, o de hora em hora.
  autoBackup(id, s.doc)
  const local = readLocal(id)
  local.lastOpenedAt = new Date().toISOString()
  writeLocal(id, local)
  // O segredo do grupo fica só no processo principal.
  const { access: _secret, ...ui } = local
  return { summary: summarize(s.doc, local), state: Y.encodeStateAsUpdate(s.doc), local: ui }
}

/** Saiu da tela. Compartilhado continua na rede em segundo plano; local é fechado de verdade. */
export function closeWorkspace(id: string): void {
  const s = open.get(id)
  if (s) autoBackup(id, s.doc)
  if (readLocal(id).access && existsSync(workspaceDir(id))) return
  p2p.detach(id)
  s?.close()
  open.delete(id)
}

/** Fecha de verdade (saindo do app, excluindo, saindo do grupo). */
function shutWorkspace(id: string): void {
  const s = open.get(id)
  p2p.detach(id)
  if (s) autoBackup(id, s.doc)
  s?.close()
  open.delete(id)
}

export function closeAll(): void {
  for (const id of [...open.keys()]) shutWorkspace(id)
}

/**
 * Ao abrir o app: os workspaces compartilhados entram na rede em segundo plano. Assim recebem e
 * salvam as alterações do grupo (e entregam as suas) mesmo sem estarem abertos na tela.
 */
export function startBackgroundSync(): void {
  for (const d of readdirSync(workspacesDir(), { withFileTypes: true })) {
    if (!d.isDirectory() || !existsSync(workspaceDb(d.name)) || !readLocal(d.name).access) continue
    try {
      p2p.attach(d.name, store(d.name).doc)
    } catch (err) {
      console.error('P2P: não foi possível colocar na rede', d.name, err)
    }
  }
}

/** Alteração feita na interface: aplica no documento do processo principal, que salva no disco. */
export function pushUpdate(id: string, update: Uint8Array): void {
  Y.applyUpdate(store(id).doc, update, 'renderer')
}

/** Muda o nome do workspace (fica no documento: com o P2P, vale para todos do grupo). */
export function renameWorkspace(id: string, name: string): WorkspaceSummary {
  const clean = name.trim()
  const wasOpen = open.has(id)
  const s = store(id)
  if (clean) s.doc.getMap('meta').set('name', clean)
  const summary = summarize(s.doc, readLocal(id))
  // Aberto só para renomear: fecha sem os backups automáticos de quando se fecha um workspace.
  if (!wasOpen) {
    s.close()
    open.delete(id)
  }
  return summary
}

const validId = (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('ID de workspace inválido')
}
const TRASHED_FILE = 'trashed.json'

/**
 * Exclui o workspace deste computador (nunca dos outros participantes): a pasta inteira, com os
 * backups, vai para a lixeira do app (Configurações do app › Lixeira), de onde dá para restaurar.
 */
export async function deleteWorkspace(id: string): Promise<void> {
  validId(id)
  const dir = workspaceDir(id)
  if (!existsSync(dir)) return
  p2p.detach(id)
  const s = open.get(id)
  s?.close()
  open.delete(id)
  const dest = trashedDir(id)
  // Já havia uma cópia antiga dele na lixeira: a antiga vai para a Lixeira do sistema.
  if (existsSync(dest)) await shell.trashItem(dest)
  renameSync(dir, dest)
  writeFileSync(join(dest, TRASHED_FILE), JSON.stringify({ deletedAt: new Date().toISOString() }), 'utf-8')
}

/** Workspaces na lixeira do app, do excluído mais recentemente para o mais antigo. */
export function listTrash(): TrashedWorkspace[] {
  const out: TrashedWorkspace[] = []
  for (const d of readdirSync(trashDir(), { withFileTypes: true })) {
    const dir = trashedDir(d.name)
    const db = join(dir, 'workspace.db')
    if (!d.isDirectory() || !existsSync(db)) continue
    let deletedAt = ''
    try {
      deletedAt = String(JSON.parse(readFileSync(join(dir, TRASHED_FILE), 'utf-8')).deletedAt ?? '')
    } catch {
      /* sem data */
    }
    const tmp = new YStore(db)
    out.push({ ...summarize(tmp.doc, readLocal(d.name, join(dir, 'local.json'))), id: d.name, deletedAt })
    tmp.close()
  }
  return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}

/** Volta da lixeira do app para a lista de workspaces, como estava (compartilhado volta à rede). */
export function restoreWorkspace(id: string): WorkspaceSummary {
  validId(id)
  const src = trashedDir(id)
  if (!existsSync(src)) throw new Error(t('Este workspace não está mais na lixeira.'))
  if (existsSync(workspaceDir(id))) throw new Error(t('Já existe um workspace com este mesmo ID neste computador.'))
  renameSync(src, workspaceDir(id))
  rmSync(join(workspaceDir(id), TRASHED_FILE), { force: true })
  const local = readLocal(id)
  if (local.access) {
    try {
      p2p.attach(id, store(id).doc)
    } catch (err) {
      console.error('P2P: não foi possível colocar na rede', id, err)
    }
  }
  const s = open.get(id)
  if (s) return summarize(s.doc, local)
  const tmp = new YStore(workspaceDb(id))
  const summary = summarize(tmp.doc, local)
  tmp.close()
  return summary
}

/** Exclui permanentemente da lixeira do app (a pasta vai para a Lixeira do sistema, último recurso). */
export async function purgeWorkspace(id: string): Promise<void> {
  validId(id)
  const dir = trashedDir(id)
  if (existsSync(dir)) await shell.trashItem(dir)
}

// ---------- P2P ----------
/** Colaboração com outras pessoas (ver p2p.ts). */
export const p2p = new P2P({
  readAccess: (id) => readLocal(id).access ?? null,
  backup: (id, doc, reason) => void writeBackup(id, doc, 'antes', reason),
  writeAccess: (id, access) => writeLocal(id, { ...readLocal(id), access }),
  requireApproval: (doc) => doc.getMap('settings').get('requireApproval') !== false,
  findByInviteCode: (code) => {
    for (const w of listWorkspaces()) {
      const c = readLocal(w.id).access?.inviteCode
      if (c && normalizeCode(c) === code) return { status: 'ok', summary: w, merged: false, already: true }
    }
    return null
  },
  addMember: (id, memberId, name, color, key) => {
    const doc = store(id).doc
    doc.transact(() => {
      doc.getMap('members').set(memberId, new Y.Map<unknown>(Object.entries({ name, color, key, joinedAt: new Date().toISOString() })))
    }, 'p2p')
  },
  myMember: (id) => {
    const memberId = readLocal(id).memberId
    const m = store(id).doc.getMap<Y.Map<unknown>>('members').get(memberId)
    return m ? { memberId, name: String(m.get('name') ?? ''), color: String(m.get('color') ?? '#9AA1AC') } : null
  },
  ensureMyKey: (id, key) => {
    const doc = store(id).doc
    const me = doc.getMap<Y.Map<unknown>>('members').get(readLocal(id).memberId)
    if (me && me.get('key') !== key) doc.transact(() => me.set('key', key), 'p2p')
  },
  identitySeed: () => {
    // Identidade desta instalação (chave da conexão P2P): criada uma vez e guardada nos dados do app.
    const file = join(dataDir(), 'identity.key')
    if (existsSync(file)) {
      const hex = readFileSync(file, 'utf-8').trim()
      if (/^[0-9a-f]{64}$/.test(hex)) return Buffer.from(hex, 'hex')
    }
    const seed = randomBytes(32)
    writeFileSync(file, seed.toString('hex'), 'utf-8')
    return seed
  },
  importWorkspace: (wsId, state, memberId, access) => {
    if (!/^[0-9a-f-]{36}$/i.test(wsId)) return { status: 'erro', message: 'ID de workspace inválido' }
    const exists = existsSync(workspaceDb(wsId))
    const wasOpen = open.has(wsId)
    if (!exists) mkdirSync(workspaceDir(wsId), { recursive: true })
    const s = store(wsId, true)
    // Já existe aqui (mesmo UUID): backup antes de mesclar. O Yjs combina as duas cópias.
    if (exists) writeBackup(wsId, s.doc, 'antes', 'mesclar')
    Y.applyUpdate(s.doc, state, 'p2p')
    const local = exists ? readLocal(wsId) : defaultLocal(memberId)
    writeLocal(wsId, { ...local, memberId, access })
    const summary = summarize(s.doc, readLocal(wsId))
    if (!wasOpen) {
      s.close()
      open.delete(wsId)
    }
    return { status: 'ok', summary, merged: exists }
  }
})

/**
 * Sair do grupo (ou foi removido): o workspace deixa de sincronizar com os outros.
 * - keep = false: exclui deste computador (vai para a lixeira do app);
 * - keep = true: vira um workspace só seu, com UUID novo (nunca mais mescla com o do grupo), só
 *   com você entre os participantes e sem o acesso ao grupo. A pasta antiga vai para a Lixeira do sistema.
 */
export async function leaveWorkspace(id: string, keep: boolean): Promise<WorkspaceSummary | null> {
  p2p.detach(id)
  if (!keep) {
    await deleteWorkspace(id)
    return null
  }
  const wasOpen = open.has(id)
  const s = store(id)
  const local = readLocal(id)
  const state = Y.encodeStateAsUpdate(s.doc)
  if (!wasOpen) {
    s.close()
    open.delete(id)
  }
  const newId = randomUUID()
  mkdirSync(workspaceDir(newId), { recursive: true })
  const { access: _grupo, ...rest } = local
  writeLocal(newId, { ...rest, lastOpenedAt: null })
  const ns = store(newId, true)
  Y.applyUpdate(ns.doc, state)
  ns.doc.transact(() => {
    ns.doc.getMap('meta').set('id', newId)
    const members = ns.doc.getMap<Y.Map<unknown>>('members')
    for (const mid of [...members.keys()]) if (mid !== local.memberId) members.delete(mid)
    members.get(local.memberId)?.delete('removed')
  })
  const summary = summarize(ns.doc, readLocal(newId))
  ns.close()
  open.delete(newId)
  // A cópia antiga (a do grupo) não vai para a lixeira do app: já virou a nova, só sua.
  shutWorkspace(id)
  if (existsSync(workspaceDir(id))) await shell.trashItem(workspaceDir(id))
  return summary
}

/** Novo participante: um ID para quem está entrando (fica no local.json depois de aceito). */
export const newJoinMemberId = newMemberId

/** Backups automáticos dos workspaces abertos: confere a cada minuto. */
export function startBackupTimer(): void {
  setInterval(() => {
    for (const [id, s] of open) {
      try {
        autoBackup(id, s.doc)
      } catch (err) {
        console.error('Falha no backup automático', id, err)
      }
    }
  }, 60_000)
}

/** Backup feito a pedido (botão) ou antes de uma operação de risco. */
export function createBackup(id: string, reason: string) {
  return reason === 'manual' ? writeBackup(id, store(id).doc, 'manual') : writeBackup(id, store(id).doc, 'antes', reason)
}

/**
 * Abre um backup como cópia separada: um workspace novo, com UUID próprio, só neste computador.
 * Não mexe no workspace original (nem, com o P2P, no grupo).
 */
export function openBackupAsCopy(id: string, file: string): WorkspaceSummary {
  const state = readBackupState(id, file)
  const newId = randomUUID()
  mkdirSync(workspaceDir(newId), { recursive: true })
  // A cópia é só deste computador: sem o acesso ao grupo (nunca entra na rede do original).
  const { access: _grupo, ...rest } = readLocal(id)
  const local = { ...rest, lastOpenedAt: null }
  writeLocal(newId, local)
  const s = store(newId, true)
  Y.applyUpdate(s.doc, state)
  const when = (() => {
    const m = /(\d{4})-(\d{2})-(\d{2})(?:T(\d{2})-(\d{2}))?/.exec(file)
    return m ? `${m[3]}/${m[2]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}` : 'backup'
  })()
  s.doc.transact(() => {
    const meta = s.doc.getMap('meta')
    meta.set('id', newId)
    meta.set('name', `${String(meta.get('name') ?? 'Workspace')} (backup ${when})`)
  })
  const summary = summarize(s.doc, local)
  closeWorkspace(newId)
  return summary
}

export function saveLocal(id: string, local: WorkspaceLocal): void {
  // Workspace excluído enquanto ainda havia preferências para salvar: não há mais onde gravar.
  if (!existsSync(workspaceDir(id))) return
  // A interface não conhece o acesso ao grupo (segredo e código): ele é sempre o que está no disco.
  const { access: _ignored, ...ui } = local
  const access = readLocal(id).access
  writeLocal(id, access ? { ...ui, access } : ui)
}
