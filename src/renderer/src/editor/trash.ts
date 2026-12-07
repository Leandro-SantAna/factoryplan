// Lixeira do workspace: o que foi excluído continua no documento, marcado com "deletedAt".
// Restaurar tira a marca; excluir permanentemente apaga do documento (para todos, se compartilhado).
import * as Y from 'yjs'
import { N_, t } from '../i18n'

type YM = Y.Map<unknown>

export type TrashKind = 'blueprints' | 'folders' | 'stations' | 'trains'
export type WsTrashItem = { kind: TrashKind; id: string; name: string; deletedAt: string; icon: string | null; color: string | null; detail: string }

/** Grupos da lixeira, na ordem em que aparecem. */
export const TRASH_GROUPS: { kind: TrashKind; title: string }[] = [
  { kind: 'blueprints', title: N_('Blueprints') },
  { kind: 'folders', title: N_('Pastas') },
  { kind: 'stations', title: N_('Estações') },
  { kind: 'trains', title: N_('Trens') }
]

/** "3 cards", "1 plataforma", "2 vagões"… no idioma escolhido. */
function countText(n: number, what: 'cards' | 'plataformas' | 'vagoes'): string {
  if (what === 'cards') return n === 1 ? t('{n} card', { n }) : t('{n} cards', { n })
  if (what === 'plataformas') return n === 1 ? t('{n} plataforma', { n }) : t('{n} plataformas', { n })
  return n === 1 ? t('{n} vagão', { n }) : t('{n} vagões', { n })
}

export function readWsTrash(doc: Y.Doc): WsTrashItem[] {
  const cardsPer = new Map<string, number>()
  doc.getMap<YM>('cards').forEach((m) => {
    const bp = String(m.get('blueprintId') ?? '')
    cardsPer.set(bp, (cardsPer.get(bp) ?? 0) + 1)
  })
  const out: WsTrashItem[] = []
  for (const { kind } of TRASH_GROUPS) {
    doc.getMap<YM>(kind).forEach((m, id) => {
      const deletedAt = m.get('deletedAt')
      if (!deletedAt) return
      const plats = m.get('platforms')
      const detail =
        kind === 'blueprints'
          ? countText(cardsPer.get(id) ?? 0, 'cards')
          : kind === 'stations'
            ? countText(plats instanceof Y.Array ? plats.length : 0, 'plataformas')
            : kind === 'trains'
              ? countText(((m.get('wagons') as unknown[]) ?? []).length, 'vagoes')
              : ''
      out.push({
        kind,
        id,
        name: String(m.get('name') ?? t('Sem nome')),
        deletedAt: String(deletedAt),
        icon: kind === 'blueprints' ? ((m.get('icon') as string) ?? null) : null,
        color: kind === 'trains' ? String(m.get('color') ?? '') : null,
        detail
      })
    })
  }
  return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}

export function restoreWsItem(doc: Y.Doc, kind: TrashKind, id: string): void {
  const m = doc.getMap<YM>(kind).get(id)
  if (!m) return
  doc.transact(() => {
    m.delete('deletedAt')
    // A pasta dele ainda está na lixeira (ou já não existe): volta sem pasta.
    if (kind === 'blueprints') {
      const folder = m.get('folderId') as string | null
      const f = folder ? doc.getMap<YM>('folders').get(folder) : null
      if (folder && (!f || f.get('deletedAt'))) m.set('folderId', null)
    }
  })
}

/** Apaga do documento. Blueprint leva junto os cards, fios e grupos dele. */
export function purgeWsItem(doc: Y.Doc, kind: TrashKind, id: string): void {
  doc.transact(() => {
    if (kind === 'blueprints') {
      for (const name of ['cards', 'links', 'groups']) {
        const map = doc.getMap<YM>(name)
        for (const [k, m] of [...map.entries()]) if (m.get('blueprintId') === id) map.delete(k)
      }
    }
    doc.getMap(kind).delete(id)
  })
}
