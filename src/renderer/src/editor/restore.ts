// Restaurar um backup por item: compara o backup com o workspace atual e volta só o que foi
// marcado (blueprints, estações, trens, pastas). É uma edição normal do Yjs: salva no disco, entra
// no desfazer (Ctrl+Z) e, com o P2P, sincroniza com o grupo. A identidade do workspace (meta), os
// participantes e as configurações de acesso nunca mudam.
//
// Um blueprint é restaurado inteiro: o próprio blueprint, os cards, os fios e os grupos dele.
// Item criado depois do backup: restaurar manda para a lixeira (como excluir à mão).
import * as Y from 'yjs'
import { compareText, N_, t } from '../i18n'

type YM = Y.Map<unknown>
export type UnitKind = 'blueprints' | 'stations' | 'trains' | 'folders'
export type Change = 'alterado' | 'excluido' | 'novo'
export type Unit = { key: string; kind: UnitKind; id: string; name: string; change: Change; detail: string }

const PARTS = ['cards', 'links', 'groups'] as const

const json = (v: unknown) => JSON.stringify(v instanceof Y.AbstractType ? v.toJSON() : v)
const copy = (v: unknown) => (v instanceof Y.AbstractType ? v.clone() : v)
const live = (m: YM | undefined): m is YM => !!m && !m.get('deletedAt')
const cardsTxt = (n: number) => (n === 1 ? t('{n} card', { n }) : t('{n} cards', { n }))
const linksTxt = (n: number) => (n === 1 ? t('{n} fio', { n }) : t('{n} fios', { n }))
const groupsTxt = (n: number) => (n === 1 ? t('{n} grupo', { n }) : t('{n} grupos', { n }))

/** Cards, fios ou grupos de um blueprint: id → item. */
function partsOf(doc: Y.Doc, part: (typeof PARTS)[number], bpId: string): Map<string, YM> {
  const out = new Map<string, YM>()
  doc.getMap<YM>(part).forEach((m, id) => {
    if (m.get('blueprintId') === bpId) out.set(id, m)
  })
  return out
}

/** Quantos itens diferem entre dois conjuntos (incluídos, excluídos ou alterados). */
function countDiff(a: Map<string, YM>, b: Map<string, YM>): number {
  let n = 0
  for (const [id, m] of a) if (!b.has(id) || json(m) !== json(b.get(id))) n++
  for (const id of b.keys()) if (!a.has(id)) n++
  return n
}

/** Campos de uma estação, trem ou pasta que mudaram (marcados com N_, traduzidos com t() ao usar). */
const FIELDS: Record<string, string> = {
  name: N_('nome'),
  blueprintId: N_('blueprint'),
  platforms: N_('plataformas'),
  mapPos: N_('posição no mapa'),
  color: N_('cor'),
  locos: N_('locomotivas'),
  wagons: N_('vagões'),
  route: N_('rota'),
  routeMode: N_('percurso'),
  parentId: N_('pasta-mãe'),
  order: N_('ordem')
}
function changedFields(a: YM, b: YM): string {
  const keys = new Set([...a.keys(), ...b.keys()])
  const out: string[] = []
  for (const k of keys) if (k !== 'deletedAt' && json(a.get(k)) !== json(b.get(k))) out.push(FIELDS[k] ? t(FIELDS[k]) : k)
  if (!out.length) return t('dados diferentes')
  const txt = out.join(', ')
  const campos = `${txt.charAt(0).toUpperCase()}${txt.slice(1)}`
  return out.length === 1 ? t('{campos} diferente', { campos }) : t('{campos} diferentes', { campos })
}

function bpDetail(cur: Y.Doc, bak: Y.Doc, id: string, change: Change): string {
  if (change === 'excluido') return cardsTxt(partsOf(bak, 'cards', id).size)
  if (change === 'novo') return cardsTxt(partsOf(cur, 'cards', id).size)
  const cards = countDiff(partsOf(cur, 'cards', id), partsOf(bak, 'cards', id))
  const links = countDiff(partsOf(cur, 'links', id), partsOf(bak, 'links', id))
  const groups = countDiff(partsOf(cur, 'groups', id), partsOf(bak, 'groups', id))
  const parts = [cards && cardsTxt(cards), links && linksTxt(links), groups && groupsTxt(groups)].filter(Boolean) as string[]
  if (!parts.length) return t('Nome, ícone ou pasta diferente')
  const itens = parts.length > 1 ? t('{lista} e {ultimo}', { lista: parts.slice(0, -1).join(', '), ultimo: parts[parts.length - 1] }) : parts[0]
  return parts.length === 1 && (cards === 1 || links === 1 || groups === 1) ? t('{itens} diferente', { itens }) : t('{itens} diferentes', { itens })
}

function otherDetail(kind: UnitKind, cur: YM | undefined, bak: YM | undefined, change: Change): string {
  if (change === 'alterado') return changedFields(cur!, bak!)
  const m = (change === 'excluido' ? bak : cur)!
  if (kind === 'stations') {
    const p = m.get('platforms')
    const n = p instanceof Y.Array ? p.length : 0
    return n === 1 ? t('{n} plataforma', { n }) : t('{n} plataformas', { n })
  }
  if (kind === 'trains') {
    const n = ((m.get('route') as string[]) ?? []).length
    return n === 1 ? t('{n} parada', { n }) : t('{n} paradas', { n })
  }
  return t('Pasta')
}

/** Diferenças entre o backup e o workspace atual, item por item. */
export function diffUnits(doc: Y.Doc, state: Uint8Array): Unit[] {
  const bak = new Y.Doc()
  Y.applyUpdate(bak, state)
  const out: Unit[] = []
  for (const kind of ['blueprints', 'stations', 'trains', 'folders'] as const) {
    const curMap = doc.getMap<YM>(kind)
    const bakMap = bak.getMap<YM>(kind)
    const ids = new Set([...curMap.keys(), ...bakMap.keys()])
    for (const id of ids) {
      const c = curMap.get(id)
      const b = bakMap.get(id)
      let change: Change | null = null
      if (live(c) && live(b)) {
        const same = json(c) === json(b) && (kind !== 'blueprints' || PARTS.every((p) => countDiff(partsOf(doc, p, id), partsOf(bak, p, id)) === 0))
        if (!same) change = 'alterado'
      } else if (live(b)) change = 'excluido'
      else if (live(c)) change = 'novo'
      if (!change) continue
      const curName = String((live(c) ? c : b)!.get('name') ?? '') || t('Sem nome')
      const oldName = change === 'alterado' ? String(b!.get('name') ?? '') : curName
      const name = oldName && oldName !== curName ? t('{nome} (no backup: {antigo})', { nome: curName, antigo: oldName }) : curName
      const detail = kind === 'blueprints' ? bpDetail(doc, bak, id, change) : otherDetail(kind, c, b, change)
      out.push({ key: `${kind}:${id}`, kind, id, name, change, detail })
    }
  }
  bak.destroy()
  return out.sort((a, b) => compareText(a.name, b.name))
}

/** Volta ao estado do backup só os itens escolhidos (chaves de diffUnits). */
export function restoreUnits(doc: Y.Doc, state: Uint8Array, keys: string[]): void {
  const bak = new Y.Doc()
  Y.applyUpdate(bak, state)
  const now = new Date().toISOString()
  doc.transact(() => {
    for (const key of keys) {
      const [kind, id] = key.split(':') as [UnitKind, string]
      const curMap = doc.getMap<YM>(kind)
      const b = bak.getMap<YM>(kind).get(id)
      // Não existia (ou estava na lixeira) no backup: vai para a lixeira agora.
      if (!live(b)) {
        curMap.get(id)?.set('deletedAt', now)
        continue
      }
      if (json(b) !== json(curMap.get(id))) curMap.set(id, copy(b) as YM)
      if (kind !== 'blueprints') continue
      // Blueprint: cards, fios e grupos dele também voltam a ser os do backup.
      for (const part of PARTS) {
        const cur = partsOf(doc, part, id)
        const old = partsOf(bak, part, id)
        const map = doc.getMap<YM>(part)
        for (const pid of cur.keys()) if (!old.has(pid)) map.delete(pid)
        for (const [pid, m] of old) if (json(m) !== json(cur.get(pid))) map.set(pid, copy(m) as YM)
      }
    }
  })
  bak.destroy()
}
