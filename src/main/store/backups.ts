import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import * as Y from 'yjs'
import type { BackupInfo, BackupKind } from '@shared/types'
import { workspaceBackups } from '../paths'

// Backups locais de cada workspace (pasta backups\ dentro do workspace), conforme o plano:
// - de hora em hora, enquanto houver alterações: mantém os 5 mais recentes;
// - um por dia (o estado de quando o workspace foi aberto): mantém os 5 mais recentes;
// - manual (botão "Fazer backup agora"): mantém os 5 mais recentes;
// - antes de operações de risco (restaurar, nova versão dos dados do jogo e, com o P2P, mesclar):
//   mantém os 5 mais recentes.
// Cada backup é um SQLite no mesmo formato do workspace.db (tabela updates com o estado inteiro),
// mais uma tabela info com o tipo, a data, o motivo e o "state vector" do Yjs. O state vector diz
// se o documento mudou desde o último backup: sem mudança, não se cria outro igual.

const KEEP: Record<BackupKind, number> = { hora: 5, dia: 5, manual: 5, antes: 5 }
const HOUR = 60 * 60 * 1000

const pad = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const stamp = (d: Date) => `${day(d)}T${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`

function dir(id: string): string {
  const d = workspaceBackups(id)
  mkdirSync(d, { recursive: true })
  return d
}

// Conta só o que não está na lixeira.
function countLive(m: Y.Map<unknown>): number {
  let n = 0
  m.forEach((v) => {
    if (!(v instanceof Y.Map) || !v.get('deletedAt')) n++
  })
  return n
}

type Row = { key: string; value: Buffer | string }

/** Lê as informações de um arquivo de backup (sem abrir o documento inteiro). */
function readInfo(id: string, file: string): (BackupInfo & { sv: Buffer | null }) | null {
  const path = join(workspaceBackups(id), file)
  try {
    const db = new Database(path, { readonly: true, fileMustExist: true })
    const rows = db.prepare('SELECT key, value FROM info').all() as Row[]
    db.close()
    const get = (k: string) => rows.find((r) => r.key === k)?.value
    const counts = JSON.parse(String(get('counts') ?? '{}'))
    const reason = (get('reason') as string | undefined) ?? null
    // Backups manuais antigos foram gravados como "antes" com o motivo "manual".
    const kind = (get('kind') === 'antes' && reason === 'manual' ? 'manual' : String(get('kind'))) as BackupKind
    return {
      file,
      kind,
      reason,
      createdAt: String(get('createdAt')),
      name: String(get('name') ?? ''),
      counts: { blueprints: counts.blueprints ?? 0, stations: counts.stations ?? 0, trains: counts.trains ?? 0 },
      size: statSync(path).size,
      sv: (get('sv') as Buffer | undefined) ?? null
    }
  } catch {
    return null
  }
}

function allInfo(id: string): (BackupInfo & { sv: Buffer | null })[] {
  const d = workspaceBackups(id)
  if (!existsSync(d)) return []
  return readdirSync(d)
    .filter((f) => f.endsWith('.db'))
    .map((f) => readInfo(id, f))
    .filter((b): b is BackupInfo & { sv: Buffer | null } => !!b)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/** Mantém só os mais recentes de cada tipo (inclusive os que sobraram de limites antigos). */
function prune(id: string): void {
  const seen: Record<string, number> = {}
  for (const b of allInfo(id)) {
    // "Antes de operação de risco": os 5 mais recentes de cada operação (as sincronizações, que são
    // frequentes, não tiram o lugar do backup de antes de restaurar ou de trocar a versão do jogo).
    const key = b.kind === 'antes' ? `antes:${b.reason ?? ''}` : b.kind
    seen[key] = (seen[key] ?? 0) + 1
    if (seen[key] > KEEP[b.kind]) unlinkSync(join(workspaceBackups(id), b.file))
  }
}

/** Backups do workspace, do mais recente para o mais antigo. */
export function listBackups(id: string): BackupInfo[] {
  prune(id)
  return allInfo(id).map(({ sv: _sv, ...b }) => b)
}

/**
 * Grava um backup do documento. Para "hora" e "dia", não grava se nada mudou desde o backup mais
 * recente (de qualquer tipo). "antes" grava sempre.
 */
export function writeBackup(id: string, doc: Y.Doc, kind: BackupKind, reason: string | null = null): BackupInfo | null {
  const sv = Buffer.from(Y.encodeStateVector(doc))
  const existing = allInfo(id)
  if ((kind === 'hora' || kind === 'dia') && existing[0]?.sv && Buffer.compare(existing[0].sv, sv) === 0) return null

  const now = new Date()
  const file = kind === 'dia' ? `dia-${day(now)}.db` : kind === 'hora' ? `hora-${stamp(now)}.db` : kind === 'manual' ? `manual-${stamp(now)}.db` : `antes-${(reason ?? 'operacao').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${stamp(now)}.db`
  const path = join(dir(id), file)
  if (existsSync(path)) unlinkSync(path)
  const db = new Database(path)
  db.exec('CREATE TABLE updates (id INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB NOT NULL)')
  db.exec('CREATE TABLE info (key TEXT PRIMARY KEY, value)')
  const meta = doc.getMap('meta')
  const counts = { blueprints: countLive(doc.getMap('blueprints')), stations: countLive(doc.getMap('stations')), trains: countLive(doc.getMap('trains')) }
  db.transaction(() => {
    db.prepare('INSERT INTO updates (data) VALUES (?)').run(Buffer.from(Y.encodeStateAsUpdate(doc)))
    const put = db.prepare('INSERT INTO info (key, value) VALUES (?, ?)')
    put.run('kind', kind)
    put.run('reason', reason)
    put.run('createdAt', now.toISOString())
    put.run('name', String(meta.get('name') ?? ''))
    put.run('counts', JSON.stringify(counts))
    put.run('sv', sv)
  })()
  db.pragma('user_version = 1')
  db.close()

  prune(id)
  return readInfo(id, file)
}

/** Estado completo do Yjs guardado no backup. */
export function readBackupState(id: string, file: string): Uint8Array {
  if (file.includes('/') || file.includes('\\') || !file.endsWith('.db')) throw new Error('Arquivo de backup inválido')
  const db = new Database(join(workspaceBackups(id), file), { readonly: true, fileMustExist: true })
  const rows = db.prepare('SELECT data FROM updates ORDER BY id').all() as { data: Buffer }[]
  db.close()
  const tmp = new Y.Doc()
  for (const r of rows) Y.applyUpdate(tmp, r.data)
  const state = Y.encodeStateAsUpdate(tmp)
  tmp.destroy()
  return state
}

/**
 * Backups automáticos de um workspace aberto: o diário (o primeiro do dia, com o estado de quando
 * foi aberto) e o de hora em hora (quando houve alterações e o último tem uma hora ou mais).
 */
export function autoBackup(id: string, doc: Y.Doc): void {
  const list = allInfo(id)
  const today = day(new Date())
  if (!list.some((b) => b.kind === 'dia' && day(new Date(b.createdAt)) === today)) writeBackup(id, doc, 'dia')
  const lastHour = list.find((b) => b.kind === 'hora')
  if (!lastHour || Date.now() - new Date(lastHour.createdAt).getTime() >= HOUR) writeBackup(id, doc, 'hora')
}
