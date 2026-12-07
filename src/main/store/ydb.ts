import Database from 'better-sqlite3'
import * as Y from 'yjs'

// Guarda o documento Yjs de um workspace num SQLite (workspace.db).
// Cada alteração vira uma linha nova; de tempos em tempos as linhas são juntadas num estado único.
// O SQLite garante que uma gravação interrompida (queda de energia) não corrompe o arquivo.

const COMPACT_AFTER = 300

export class YStore {
  readonly doc = new Y.Doc()
  private db: Database.Database
  private insert: Database.Statement<[Uint8Array]>
  private pending = 0

  constructor(file: string) {
    this.db = new Database(file)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('synchronous = NORMAL')
    this.db.exec('CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB NOT NULL)')
    if (this.db.pragma('user_version', { simple: true }) === 0) this.db.pragma('user_version = 1')
    this.insert = this.db.prepare('INSERT INTO updates (data) VALUES (?)')

    const rows = this.db.prepare('SELECT data FROM updates ORDER BY id').all() as { data: Buffer }[]
    Y.transact(this.doc, () => {
      for (const r of rows) Y.applyUpdate(this.doc, r.data)
    }, 'load')
    this.pending = rows.length

    // Toda alteração aplicada ao documento (da interface ou, no futuro, de outra pessoa) é salva.
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'load') return
      this.insert.run(update)
      if (++this.pending > COMPACT_AFTER) this.compact()
    })
    if (this.pending > COMPACT_AFTER) this.compact()
  }

  /** Junta todas as alterações num estado único. */
  compact(): void {
    const state = Y.encodeStateAsUpdate(this.doc)
    this.db.transaction(() => {
      this.db.exec('DELETE FROM updates')
      this.insert.run(state)
    })()
    this.pending = 1
  }

  close(): void {
    this.compact()
    this.doc.destroy()
    this.db.close()
  }
}
