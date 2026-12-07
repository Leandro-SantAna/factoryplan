// Versão dos dados do jogo usada pelo workspace (meta.gameDataVersion). O workspace continua na
// versão dele mesmo quando o app traz uma mais nova (a troca é nas Configurações › Versão do jogo).
// Só quando a versão dele não existe no app (ex.: removida): backup, aviso do que deixou de existir e
// passa para a mais nova.
import type * as Y from 'yjs'
import type { GameDataFile } from '@shared/types'
import { buildings, gameData, hasGameVersion, isImportedVersion, items, LATEST_GAME_VERSION, recipes } from '../game'
import { readCards, readBlueprints } from './model'
import { readStations } from './rail'
import { t } from '../i18n'

export type Missing = { kind: 'receita' | 'item' | 'máquina'; id: string; where: string }

/** O que o workspace usa e não existe nos dados do jogo do app. */
export function missingGameRefs(doc: Y.Doc): Missing[] {
  const out = new Map<string, Missing>()
  const add = (kind: Missing['kind'], id: string | null | undefined, where: string) => {
    if (!id || id === '*') return
    const ok = kind === 'receita' ? !!recipes[id] : kind === 'item' ? !!items[id] : !!buildings[id]
    if (!ok && !out.has(kind + id)) out.set(kind + id, { kind, id, where })
  }
  const bps = Object.fromEntries(readBlueprints(doc).map((b) => [b.id, b.name]))
  for (const c of readCards(doc)) {
    const where = bps[c.blueprintId] ?? t('blueprint removido')
    add('máquina', c.buildingId, where)
    add('receita', c.recipeId, where)
    add('item', c.resourceId, where)
    add('item', c.fuelId, where)
    add('item', c.itemId, where)
    add('item', c.lostItemId, where)
    c.products.forEach((p) => add('item', p.itemId, where))
  }
  for (const st of readStations(doc)) st.platforms.forEach((p) => p.itemIds.forEach((id) => add('item', id, st.name)))
  return [...out.values()]
}

/** Versão registrada no workspace (null = ainda sem versão). */
export const workspaceGameVersion = (doc: Y.Doc): string | null => (doc.getMap('meta').get('gameDataVersion') as string | undefined) ?? null

/** Versão do workspace que o app não tem (ou nenhuma): precisa passar para a mais nova. null = ok. */
export function gameVersionChange(doc: Y.Doc): { from: string | null; to: string } | null {
  const from = workspaceGameVersion(doc)
  return hasGameVersion(from) ? null : { from, to: LATEST_GAME_VERSION }
}

/** Registra a versão do jogo do workspace (vale para o grupo). Guarda a anterior para os alertas de receitas alteradas. */
export function setGameVersion(doc: Y.Doc, v: string = LATEST_GAME_VERSION): void {
  const meta = doc.getMap('meta')
  const prev = workspaceGameVersion(doc)
  doc.transact(() => {
    if (prev && prev !== v && hasGameVersion(prev)) meta.set('gameDataPrevVersion', prev)
    meta.set('gameDataVersion', v)
    embedGameData(doc)
  })
}

// ---------- Versão adicionada viaja dentro do workspace ----------
// Uma versão adicionada da pasta do jogo só existe no computador de quem adicionou. Para o grupo
// todo usar, os dados dela vão junto no workspace (settings.gameData, ~150 KB): quem abre e não tem
// essa versão recebe e passa a tê-la. Versões que vêm com o app não precisam ir junto.
const EMBED = 'gameData'
type Embedded = { versao: string; build?: string; json: string }

/** Os dados da versão adicionada que estão dentro do workspace (se houver). */
export function embeddedGameData(doc: Y.Doc): GameDataFile | null {
  const e = doc.getMap('settings').get(EMBED) as Embedded | undefined
  if (!e?.json) return null
  try {
    return JSON.parse(e.json) as GameDataFile
  } catch {
    return null
  }
}

/** Põe no workspace os dados da versão em uso, se for uma adicionada (e tira, se não for). */
export function embedGameData(doc: Y.Doc): void {
  const v = workspaceGameVersion(doc)
  const settings = doc.getMap('settings')
  const cur = settings.get(EMBED) as Embedded | undefined
  if (v && isImportedVersion(v)) {
    const d = gameData(v)!
    // Mesma versão com outro build (adicionada de novo depois de um hotfix): atualiza também.
    if (cur?.versao !== v || (cur.build ?? '') !== (d.build ?? '')) settings.set(EMBED, { versao: v, build: d.build ?? '', json: JSON.stringify(d) })
  } else if (cur && v && hasGameVersion(v)) settings.delete(EMBED)
}
