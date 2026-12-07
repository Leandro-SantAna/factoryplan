// Leitura e alteração dos dados do workspace (documento Yjs).
// Toda alteração passa por aqui; o Yjs avisa o processo principal, que salva no disco.
import { useSyncExternalStore } from 'react'
import * as Y from 'yjs'
import { extractors, generators, recipes, type BuildingKind } from '../game'
import { t } from '../i18n'

export type CardKind = BuildingKind | 'conexao'
export type Purity = 'impuro' | 'normal' | 'puro'

export type Folder = { id: string; name: string; order: number }
export type Blueprint = { id: string; name: string; folderId: string | null; order: number; pinned: boolean; icon: string | null }
export type Card = {
  id: string
  blueprintId: string
  kind: CardKind
  pos: { x: number; y: number }
  nick: string
  buildingId: string | null
  recipeId: string | null
  count: number
  clock: number
  somersloops: number
  resourceId: string | null
  purity: Purity
  fuelId: string | null
  mode: 'estoque' | 'passagem'
  dir: 'envia' | 'recebe'
  pairId: string | null
  peerBlueprintId: string | null
  itemId: string | null
  /** Quantidade por minuto combinada (no "envia", ou no "recebe" de origem externa). */
  rate: number | null
  /** "Recebe" sem blueprint de origem: de onde vem (ex.: "mina de calcário perto da base"). */
  originNote: string
  /** Produto de um "recebe" que perdeu o par (origem removida). */
  lostItemId: string | null
  /**
   * Produtos da conexão, cada um com a quantidade combinada (só no "envia" e no "recebe" sem par).
   * Workspaces antigos têm só itemId/rate: viram uma lista de um produto. itemId/rate continuam
   * gravados com o primeiro produto, por compatibilidade.
   */
  products: Product[]
  /** Transporte do "envia": direto, ou por trem (plataforma de carga na origem, de descarga no destino). */
  transport: Transport
}
export type Transport = { mode: 'direto' } | { mode: 'trem'; trainId: string | null; fromPlatformId: string | null; toPlatformId: string | null }
export type Product = { itemId: string; rate: number | null }
export type Link = { id: string; blueprintId: string; from: { cardId: string; itemId: string }; to: { cardId: string; itemId: string }; manualRate: number | null }

/** Um pino de entrada ou saída de um card. "*" aceita qualquer item (armazém). */
export type Pin = { itemId: string; dir: 'in' | 'out' }

const shortId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
type YM = Y.Map<unknown>

// ---------- Reatividade: re-renderiza quando o documento muda ----------
export function useDoc(doc: Y.Doc): number {
  return useSyncExternalStore(
    (cb) => {
      doc.on('update', cb)
      return () => doc.off('update', cb)
    },
    () => (doc as unknown as { __v?: number }).__v ?? 0
  )
}
// Conta versões do documento para o useSyncExternalStore saber quando algo mudou.
export function trackVersions(doc: Y.Doc): void {
  const d = doc as unknown as { __v?: number }
  d.__v = 0
  doc.on('update', () => {
    d.__v = (d.__v ?? 0) + 1
  })
}

// ---------- Leitura ----------
const live = (m: YM) => !m.get('deletedAt')

export function readFolders(doc: Y.Doc): Folder[] {
  const out: Folder[] = []
  doc.getMap<YM>('folders').forEach((m, id) => live(m) && out.push({ id, name: String(m.get('name') ?? ''), order: Number(m.get('order') ?? 0) }))
  return out.sort((a, b) => a.order - b.order)
}

export function readBlueprints(doc: Y.Doc): Blueprint[] {
  const out: Blueprint[] = []
  doc.getMap<YM>('blueprints').forEach((m, id) => {
    if (!live(m)) return
    out.push({ id, name: String(m.get('name') ?? ''), folderId: (m.get('folderId') as string | null) ?? null, order: Number(m.get('order') ?? 0), pinned: !!m.get('pinned'), icon: (m.get('icon') as string | null) ?? null })
  })
  return out.sort((a, b) => a.order - b.order)
}

function readProducts(m: YM): Product[] {
  const raw = m.get('products')
  if (Array.isArray(raw)) return raw.filter((p) => p && typeof p.itemId === 'string').map((p) => ({ itemId: p.itemId, rate: typeof p.rate === 'number' ? p.rate : null }))
  const itemId = m.get('itemId') as string | null
  return itemId ? [{ itemId, rate: (m.get('rate') as number) ?? null }] : []
}

function readTransport(m: YM): Transport {
  const t = m.get('transport') as Partial<Extract<Transport, { mode: 'trem' }>> | undefined
  if (t?.mode !== 'trem') return { mode: 'direto' }
  return { mode: 'trem', trainId: t.trainId ?? null, fromPlatformId: t.fromPlatformId ?? null, toPlatformId: t.toPlatformId ?? null }
}

function toCard(id: string, m: YM): Card {
  return {
    id,
    blueprintId: String(m.get('blueprintId')),
    kind: m.get('kind') as CardKind,
    pos: (m.get('pos') as Card['pos']) ?? { x: 0, y: 0 },
    nick: String(m.get('nick') ?? ''),
    buildingId: (m.get('buildingId') as string) ?? null,
    recipeId: (m.get('recipeId') as string) ?? null,
    count: Number(m.get('count') ?? 1),
    clock: Number(m.get('clock') ?? 100),
    somersloops: Number(m.get('somersloops') ?? 0),
    resourceId: (m.get('resourceId') as string) ?? null,
    purity: (m.get('purity') as Purity) ?? 'normal',
    fuelId: (m.get('fuelId') as string) ?? null,
    mode: (m.get('mode') as Card['mode']) ?? 'estoque',
    dir: (m.get('dir') as Card['dir']) ?? 'envia',
    pairId: (m.get('pairId') as string) ?? null,
    peerBlueprintId: (m.get('peerBlueprintId') as string) ?? null,
    itemId: (m.get('itemId') as string) ?? null,
    rate: (m.get('rate') as number) ?? null,
    originNote: String(m.get('originNote') ?? ''),
    lostItemId: (m.get('lostItemId') as string) ?? null,
    products: readProducts(m),
    transport: readTransport(m)
  }
}

export function readCards(doc: Y.Doc, blueprintId?: string): Card[] {
  const out: Card[] = []
  doc.getMap<YM>('cards').forEach((m, id) => {
    if (!blueprintId || m.get('blueprintId') === blueprintId) out.push(toCard(id, m))
  })
  return out
}

export function readCard(doc: Y.Doc, id: string | null): Card | null {
  const m = id ? doc.getMap<YM>('cards').get(id) : undefined
  return m && id ? toCard(id, m) : null
}

export function readLinks(doc: Y.Doc, blueprintId: string): Link[] {
  const out: Link[] = []
  doc.getMap<YM>('links').forEach((m, id) => {
    if (m.get('blueprintId') !== blueprintId) return
    out.push({ id, blueprintId, from: m.get('from') as Link['from'], to: m.get('to') as Link['to'], manualRate: (m.get('manualRate') as number) ?? null })
  })
  return out
}

/**
 * Produto de uma conexão. Com par, quem manda é o "envia"; um "recebe" sem par (origem externa
 * ou origem removida) usa o próprio produto.
 */
export function connectionItem(doc: Y.Doc, card: Card): string | null {
  return connectionProducts(doc, card)[0]?.itemId ?? null
}

/** Quantidade combinada do primeiro produto da conexão (o "recebe" com par lê do "envia"). */
export function connectionRate(doc: Y.Doc, card: Card): number | null {
  return connectionProducts(doc, card)[0]?.rate ?? null
}

/**
 * Produtos de uma conexão, com a quantidade combinada de cada um. Com par, quem manda é o
 * "envia"; um "recebe" sem par usa os próprios produtos (ou o que tinha, se a origem foi removida).
 */
export function connectionProducts(doc: Y.Doc, card: Card): Product[] {
  if (card.kind !== 'conexao') return []
  if (card.dir === 'envia') return card.products
  const pair = readCard(doc, card.pairId)
  if (pair) return pair.products
  if (card.products.length) return card.products
  return card.lostItemId ? [{ itemId: card.lostItemId, rate: null }] : []
}

/** Campos para gravar a lista de produtos de uma conexão (itemId/rate = primeiro, por compatibilidade). */
export const productsPatch = (list: Product[]) => ({ products: list.map((p) => ({ itemId: p.itemId, rate: p.rate })), itemId: list[0]?.itemId ?? null, rate: list[0]?.rate ?? null })

/** "Recebe" que tinha um par e o perdeu. Um "recebe" criado sem par é de origem externa. */
export const isOrphan = (doc: Y.Doc, card: Card) => card.kind === 'conexao' && card.dir === 'recebe' && !readCard(doc, card.pairId) && !!card.lostItemId

/** Pinos do card, derivados da receita, do recurso, do combustível ou do produto da conexão. */
export function pinsOf(doc: Y.Doc, card: Card): { ins: Pin[]; outs: Pin[] } {
  switch (card.kind) {
    case 'maquina': {
      const r = card.recipeId ? recipes[card.recipeId] : null
      return { ins: r ? r.ins.map((a) => ({ itemId: a.item, dir: 'in' })) : [], outs: r ? r.outs.map((a) => ({ itemId: a.item, dir: 'out' })) : [] }
    }
    case 'mina':
      return { ins: [], outs: card.resourceId ? [{ itemId: card.resourceId, dir: 'out' }] : [] }
    case 'gerador': {
      const g = card.buildingId ? generators[card.buildingId] : null
      const ins: Pin[] = card.fuelId ? [{ itemId: card.fuelId, dir: 'in' }] : []
      if (g?.needsWater) ins.push({ itemId: 'Desc_Water_C', dir: 'in' })
      // Subproduto do combustível (ex.: resíduo nuclear) sai por um pino próprio.
      const by = card.fuelId ? g?.byproduct[card.fuelId] : undefined
      return { ins, outs: by ? [{ itemId: by.item, dir: 'out' }] : [] }
    }
    case 'armazem': {
      // Um pino por produto que chega (vem dos fios) e, embaixo, um pino vazio para ligar mais um.
      // Na passagem, cada produto recebido sai pelo seu próprio pino.
      const items = [...new Set(readLinks(doc, card.blueprintId).filter((l) => l.to.cardId === card.id).map((l) => l.to.itemId))]
      return {
        ins: [...items.map((itemId): Pin => ({ itemId, dir: 'in' })), { itemId: '*', dir: 'in' }],
        outs: card.mode === 'passagem' ? items.map((itemId): Pin => ({ itemId, dir: 'out' })) : []
      }
    }
    case 'conexao': {
      const products = connectionProducts(doc, card)
      // O "envia" tem sempre um pino vazio a mais embaixo: ligar um produto nele acrescenta o produto.
      if (card.dir === 'envia') return { ins: [...products.map((p): Pin => ({ itemId: p.itemId, dir: 'in' })), { itemId: '*', dir: 'in' }], outs: [] }
      return { ins: [], outs: products.map((p) => ({ itemId: p.itemId, dir: 'out' })) }
    }
  }
}

// ---------- Alterações ----------
const map = (obj: Record<string, unknown>) => new Y.Map<unknown>(Object.entries(obj))
const nextOrder = (list: { order: number }[]) => (list.length ? Math.max(...list.map((x) => x.order)) + 1 : 1)

export function createBlueprint(doc: Y.Doc, name: string, folderId: string | null = null): string {
  const id = shortId('bp')
  const order = nextOrder(readBlueprints(doc).filter((b) => b.folderId === folderId))
  doc.getMap('blueprints').set(id, map({ name, icon: null, folderId, order, pinned: false, notes: new Y.Text(), checklist: new Y.Array() }))
  return id
}

export function updateBlueprint(doc: Y.Doc, id: string, patch: Partial<Pick<Blueprint, 'name' | 'pinned' | 'folderId' | 'order' | 'icon'>>): void {
  const m = doc.getMap<YM>('blueprints').get(id)
  if (!m) return
  doc.transact(() => Object.entries(patch).forEach(([k, v]) => m.set(k, v)))
}

/**
 * Duplica o blueprint logo abaixo do original: cards, fios, grupos, notas e checklist.
 * Conexões com outros blueprints viram envios/recebimentos sem par (como no copiar e colar),
 * para não criar pares duplicados. Devolve o ID da cópia.
 */
export function duplicateBlueprint(doc: Y.Doc, id: string): string | null {
  const src = readBlueprints(doc).find((b) => b.id === id)
  if (!src) return null
  let copy = ''
  doc.transact(() => {
    copy = createBlueprint(doc, t('{nome} (cópia)', { nome: src.name }), src.folderId)
    updateBlueprint(doc, copy, { icon: src.icon })
    const next = readBlueprints(doc).filter((b) => b.folderId === src.folderId && b.id !== copy).find((b) => b.order > src.order)
    moveBlueprint(doc, copy, src.folderId, next?.id ?? null)
    blueprintNotes(doc, copy)?.insert(0, blueprintNotes(doc, id)?.toString() ?? '')
    const list = blueprintChecklist(doc, copy)
    for (const c of readChecklist(blueprintChecklist(doc, id) ?? new Y.Array())) list?.push([map({ id: shortId('ck'), label: c.label, done: c.done })])
    const clip = copyCards(doc, readCards(doc, id).map((c) => c.id))
    // Colar já recria os fios e os grupos entre os cards copiados.
    if (clip) pasteCards(doc, copy, clip, { x: 0, y: 0 })
  })
  return copy
}

/** Vai para a lixeira (Configurações do workspace). */
export function trashBlueprint(doc: Y.Doc, id: string): void {
  doc.getMap<YM>('blueprints').get(id)?.set('deletedAt', new Date().toISOString())
}

/** Move um blueprint para uma pasta, antes de outro blueprint (ou para o fim). */
export function moveBlueprint(doc: Y.Doc, id: string, folderId: string | null, beforeId: string | null): void {
  const siblings = readBlueprints(doc).filter((b) => b.folderId === folderId && b.id !== id)
  let order: number
  if (beforeId) {
    const i = siblings.findIndex((b) => b.id === beforeId)
    const next = siblings[i]?.order ?? nextOrder(siblings)
    const prev = i > 0 ? siblings[i - 1].order : next - 1
    order = (prev + next) / 2
  } else {
    order = nextOrder(siblings)
  }
  updateBlueprint(doc, id, { folderId, order })
}

export function createFolder(doc: Y.Doc, name: string): string {
  const id = shortId('fd')
  doc.getMap('folders').set(id, map({ name, parentId: null, order: nextOrder(readFolders(doc)) }))
  return id
}

export function renameFolder(doc: Y.Doc, id: string, name: string): void {
  doc.getMap<YM>('folders').get(id)?.set('name', name)
}

/** Exclui a pasta; os blueprints dela ficam sem pasta. */
export function trashFolder(doc: Y.Doc, id: string): void {
  doc.transact(() => {
    for (const b of readBlueprints(doc)) if (b.folderId === id) updateBlueprint(doc, b.id, { folderId: null })
    doc.getMap<YM>('folders').get(id)?.set('deletedAt', new Date().toISOString())
  })
}

export function blueprintNotes(doc: Y.Doc, id: string): Y.Text | null {
  const m = doc.getMap<YM>('blueprints').get(id)
  if (!m) return null
  let t = m.get('notes') as Y.Text | undefined
  if (!(t instanceof Y.Text)) {
    t = new Y.Text()
    m.set('notes', t)
  }
  return t
}

/** Anotação livre do card (texto sincronizado). */
export function cardNotes(doc: Y.Doc, id: string): Y.Text | null {
  const m = doc.getMap<YM>('cards').get(id)
  if (!m) return null
  let t = m.get('notes') as Y.Text | undefined
  if (!(t instanceof Y.Text)) {
    t = new Y.Text()
    m.set('notes', t)
  }
  return t
}

export type CheckItem = { id: string; label: string; done: boolean }
export function blueprintChecklist(doc: Y.Doc, id: string): Y.Array<YM> | null {
  const m = doc.getMap<YM>('blueprints').get(id)
  if (!m) return null
  let a = m.get('checklist') as Y.Array<YM> | undefined
  if (!(a instanceof Y.Array)) {
    a = new Y.Array<YM>()
    m.set('checklist', a)
  }
  return a
}
export const readChecklist = (a: Y.Array<YM>): CheckItem[] => a.toArray().map((m) => ({ id: String(m.get('id')), label: String(m.get('label') ?? ''), done: !!m.get('done') }))

/** Cria um card no canvas. Valores padrão conforme o tipo. */
export function addCard(doc: Y.Doc, blueprintId: string, kind: CardKind, buildingId: string | null, pos: { x: number; y: number }, dir: 'envia' | 'recebe' = 'envia'): string {
  const id = shortId('cd')
  const base: Record<string, unknown> = { blueprintId, kind, pos, nick: '', notes: new Y.Text(), buildingId, count: 1, clock: 100 }
  if (kind === 'maquina') Object.assign(base, { recipeId: null, somersloops: 0 })
  if (kind === 'mina') {
    const x = buildingId ? extractors[buildingId] : null
    Object.assign(base, { resourceId: x && x.resources.length === 1 ? x.resources[0] : null, purity: 'normal' })
  }
  if (kind === 'gerador') Object.assign(base, { fuelId: buildingId ? (generators[buildingId]?.fuels[0] ?? null) : null })
  if (kind === 'armazem') Object.assign(base, { mode: 'estoque' })
  if (kind === 'conexao') Object.assign(base, { dir, itemId: null, pairId: null, peerBlueprintId: null, rate: null, originNote: '', transport: { mode: 'direto' } })
  doc.getMap('cards').set(id, map(base))
  return id
}

export function updateCard(doc: Y.Doc, id: string, patch: Record<string, unknown>): void {
  const m = doc.getMap<YM>('cards').get(id)
  if (!m) return
  doc.transact(() => Object.entries(patch).forEach(([k, v]) => m.set(k, v)))
}

/** Remove os fios ligados a um card cujo produto deixou de existir nos pinos dele. */
export function pruneLinks(doc: Y.Doc, cardId: string): number {
  const card = readCard(doc, cardId)
  if (!card) return 0
  const pins = pinsOf(doc, card)
  const has = (list: Pin[], item: string) => list.some((p) => p.itemId === item || p.itemId === '*')
  let removed = 0
  doc.getMap<YM>('links').forEach((m, id) => {
    const l = { from: m.get('from') as Link['from'], to: m.get('to') as Link['to'] }
    const bad = (l.from.cardId === cardId && !has(pins.outs, l.from.itemId)) || (l.to.cardId === cardId && !has(pins.ins, l.to.itemId))
    if (bad) {
      doc.getMap('links').delete(id)
      removed++
    }
  })
  return removed
}

/** Quantos fios seriam removidos se o card passasse a ter estes pinos. */
export function linksLostIf(doc: Y.Doc, cardId: string, next: { ins: Pin[]; outs: Pin[] }): number {
  const has = (list: Pin[], item: string) => list.some((p) => p.itemId === item || p.itemId === '*')
  let n = 0
  doc.getMap<YM>('links').forEach((m) => {
    const from = m.get('from') as Link['from']
    const to = m.get('to') as Link['to']
    if ((from.cardId === cardId && !has(next.outs, from.itemId)) || (to.cardId === cardId && !has(next.ins, to.itemId))) n++
  })
  return n
}

export function deleteCards(doc: Y.Doc, ids: string[]): void {
  const set = new Set(ids)
  doc.transact(() => {
    removeFromGroups(doc, ids)
    const targets: string[] = []
    doc.getMap<YM>('links').forEach((m, id) => {
      const from = m.get('from') as Link['from']
      const to = m.get('to') as Link['to']
      if (set.has(from.cardId) || set.has(to.cardId)) {
        doc.getMap('links').delete(id)
        if (!set.has(to.cardId)) targets.push(to.cardId)
      }
    })
    dropUnlinkedProducts(doc, targets)
    for (const id of ids) {
      // Um "recebe" cujo "envia" foi excluído continua lá, marcado como "origem removida".
      const c = readCard(doc, id)
      if (c?.kind === 'conexao' && c.dir === 'envia' && c.pairId) {
        const pair = doc.getMap<YM>('cards').get(c.pairId)
        pair?.set('pairId', null)
        if (c.itemId) pair?.set('lostItemId', c.itemId)
        // O "recebe" guarda a lista que vinha, para continuar mostrando os produtos.
        if (c.products.length) pair?.set('products', productsPatch(c.products).products)
      }
      // Excluir um "recebe" solta o "envia" do outro lado (ele recria o par se for editado).
      if (c?.kind === 'conexao' && c.dir === 'recebe' && c.pairId) doc.getMap<YM>('cards').get(c.pairId)?.set('pairId', null)
      doc.getMap('cards').delete(id)
    }
  })
}

export function addLink(doc: Y.Doc, blueprintId: string, from: Link['from'], to: Link['to']): void {
  const exists = readLinks(doc, blueprintId).some((l) => l.from.cardId === from.cardId && l.from.itemId === from.itemId && l.to.cardId === to.cardId && l.to.itemId === to.itemId)
  if (exists) return
  doc.transact(() => {
    doc.getMap('links').set(shortId('lk'), map({ blueprintId, from, to, manualRate: null }))
    enviaAddProduct(doc, to)
  })
}

/** Ligar um produto novo no pino vazio do "envia" acrescenta o produto à lista dele. */
function enviaAddProduct(doc: Y.Doc, to: Link['to']): void {
  const target = readCard(doc, to.cardId)
  if (target?.kind === 'conexao' && target.dir === 'envia' && to.itemId !== '*' && !target.products.some((p) => p.itemId === to.itemId)) {
    updateCard(doc, target.id, productsPatch([...target.products, { itemId: to.itemId, rate: null }]))
    syncConnectionPair(doc, target.id)
  }
}

/**
 * Depois de desligar fios: o produto do "envia" que ficou sem nenhum fio chegando sai da lista
 * (e o "recebe" do outro lado perde o pino dele, com os fios que saíam de lá).
 */
function dropUnlinkedProducts(doc: Y.Doc, cardIds: Iterable<string>): void {
  for (const id of new Set(cardIds)) {
    const c = readCard(doc, id)
    if (c?.kind !== 'conexao' || c.dir !== 'envia' || !c.products.length) continue
    const linked = new Set(readLinks(doc, c.blueprintId).filter((l) => l.to.cardId === id).map((l) => l.to.itemId))
    const keep = c.products.filter((p) => linked.has(p.itemId))
    if (keep.length === c.products.length) continue
    updateCard(doc, id, productsPatch(keep))
    if (c.pairId) pruneLinks(doc, c.pairId)
  }
}

export function deleteLinks(doc: Y.Doc, ids: string[]): void {
  doc.transact(() => {
    const targets = ids.map((id) => (doc.getMap<YM>('links').get(id)?.get('to') as Link['to'] | undefined)?.cardId).filter((x): x is string => !!x)
    ids.forEach((id) => doc.getMap('links').delete(id))
    dropUnlinkedProducts(doc, targets)
  })
}

/**
 * Mantém o par de uma conexão entre blueprints:
 * - "Envia" com produto e destino: garante o "Recebe" no blueprint de destino.
 * - "Recebe" criado à mão com produto e blueprint de origem: garante o "Envia" no blueprint de origem.
 * Trocar o blueprint do outro lado desliga o par antigo (que fica como "origem removida").
 * Um "Recebe" sem blueprint de origem é de origem externa e não tem par.
 */
export function syncConnectionPair(doc: Y.Doc, cardId: string): void {
  const c = readCard(doc, cardId)
  if (!c || c.kind !== 'conexao') return
  doc.transact(() => {
    const cards = doc.getMap<YM>('cards')
    const pair = c.pairId ? cards.get(c.pairId) : undefined
    const item = c.products[0]?.itemId ?? (c.dir === 'recebe' ? ((pair?.get('itemId') as string | null) ?? null) : null)
    if (pair && pair.get('blueprintId') !== c.peerBlueprintId) {
      pair.set('pairId', null)
      if (item) pair.set('lostItemId', item)
      updateCard(doc, cardId, { pairId: null })
    }
    if (!c.peerBlueprintId || !item) return
    if (pair && pair.get('blueprintId') === c.peerBlueprintId) return
    // Posição livre no canvas do outro lado: à esquerda para quem recebe, à direita para quem envia.
    const there = readCards(doc, c.peerBlueprintId)
    const x = c.dir === 'envia' ? 40 : there.reduce((acc, k) => Math.max(acc, k.pos.x + 260), 400)
    const y = there.filter((k) => Math.abs(k.pos.x - x) < 200).reduce((acc, k) => Math.max(acc, k.pos.y + 200), 40)
    const id = shortId('cd')
    const other = c.dir === 'envia' ? 'recebe' : 'envia'
    const fields: Record<string, unknown> = { blueprintId: c.peerBlueprintId, kind: 'conexao', pos: { x, y }, nick: '', notes: new Y.Text(), dir: other, pairId: cardId, peerBlueprintId: c.blueprintId, originNote: '', transport: { mode: 'direto' } }
    // O produto e a quantidade passam a morar no "envia".
    if (other === 'envia') Object.assign(fields, productsPatch(c.products))
    else Object.assign(fields, { itemId: null, rate: null, products: [] })
    cards.set(id, map(fields))
    updateCard(doc, cardId, c.dir === 'recebe' ? { pairId: id, itemId: null, rate: null, products: [], lostItemId: null } : { pairId: id })
  })
}

// ---------- Copiar, colar, duplicar ----------
/** Cópia de cards (e dos fios entre eles), independente do documento. */
export type Clipboard = {
  cards: { id: string; fields: Record<string, unknown> }[]
  links: { from: Link['from']; to: Link['to']; manualRate: number | null }[]
  /** Grupos com pelo menos 2 cards copiados: a cópia nasce agrupada, com o mesmo nome, cor e travas. */
  groups: { cardIds: string[]; name: string; color: string; lockCards: boolean; lockGroup: boolean }[]
}

export function copyCards(doc: Y.Doc, ids: string[]): Clipboard | null {
  const set = new Set(ids)
  const cards: Clipboard['cards'] = []
  for (const id of ids) {
    const m = doc.getMap<YM>('cards').get(id)
    if (!m) continue
    const fields = m.toJSON() as Record<string, unknown>
    // Conexões copiadas nascem sem par: o "envia" perde o destino e o "recebe" vira de origem
    // externa, com o produto e a quantidade que tinha. Assim a cópia não cria pares duplicados.
    if (fields.kind === 'conexao') {
      const card = toCard(id, m)
      Object.assign(fields, productsPatch(connectionProducts(doc, card)))
      fields.pairId = null
      fields.peerBlueprintId = null
      fields.lostItemId = null
    }
    cards.push({ id, fields })
  }
  if (!cards.length) return null
  const links: Clipboard['links'] = []
  doc.getMap<YM>('links').forEach((m) => {
    const from = m.get('from') as Link['from']
    const to = m.get('to') as Link['to']
    if (set.has(from.cardId) && set.has(to.cardId)) links.push({ from, to, manualRate: (m.get('manualRate') as number) ?? null })
  })
  const bpId = String(doc.getMap<YM>('cards').get(cards[0].id)?.get('blueprintId') ?? '')
  const groups: Clipboard['groups'] = readGroups(doc, bpId)
    .map((g) => ({ cardIds: g.cardIds.filter((id) => set.has(id)), name: g.name, color: g.color, lockCards: g.lockCards, lockGroup: g.lockGroup }))
    .filter((g) => g.cardIds.length >= 2)
  return { cards, links, groups }
}

/** Cola os cards no blueprint, deslocados; devolve os IDs novos. */
export function pasteCards(doc: Y.Doc, blueprintId: string, clip: Clipboard, offset: { x: number; y: number }): string[] {
  const ids = new Map<string, string>()
  doc.transact(() => {
    for (const c of clip.cards) {
      const id = shortId('cd')
      ids.set(c.id, id)
      const f = { ...c.fields }
      const pos = f.pos as { x: number; y: number }
      f.blueprintId = blueprintId
      f.pos = { x: Math.round(pos.x + offset.x), y: Math.round(pos.y + offset.y) }
      f.notes = new Y.Text(String(f.notes ?? ''))
      doc.getMap('cards').set(id, map(f))
    }
    for (const l of clip.links) {
      const from = ids.get(l.from.cardId)
      const to = ids.get(l.to.cardId)
      if (from && to) doc.getMap('links').set(shortId('lk'), map({ blueprintId, from: { ...l.from, cardId: from }, to: { ...l.to, cardId: to }, manualRate: l.manualRate }))
    }
    for (const g of clip.groups ?? []) {
      const cardIds = g.cardIds.map((id) => ids.get(id)).filter((x): x is string => !!x)
      if (cardIds.length >= 2) doc.getMap('groups').set(shortId('gr'), map({ blueprintId, cardIds, name: g.name, color: g.color, lockCards: g.lockCards, lockGroup: g.lockGroup }))
    }
  })
  return [...ids.values()]
}

/** Fixa quanto passa pelo fio, por minuto (null = automático, pelo cálculo em cascata). */
export function setLinkRate(doc: Y.Doc, id: string, rate: number | null): void {
  doc.getMap<YM>('links').get(id)?.set('manualRate', rate)
}

/** Religa um fio a outra origem ou outro destino. */
export function updateLink(doc: Y.Doc, id: string, from: Link['from'], to: Link['to']): void {
  const m = doc.getMap<YM>('links').get(id)
  if (!m) return
  const blueprintId = String(m.get('blueprintId'))
  const dup = readLinks(doc, blueprintId).some((l) => l.id !== id && l.from.cardId === from.cardId && l.from.itemId === from.itemId && l.to.cardId === to.cardId && l.to.itemId === to.itemId)
  const oldTarget = (m.get('to') as Link['to']).cardId
  doc.transact(() => {
    if (dup) doc.getMap('links').delete(id)
    else {
      m.set('from', from)
      m.set('to', to)
      enviaAddProduct(doc, to)
    }
    dropUnlinkedProducts(doc, [oldTarget])
  })
}

// ---------- Grupos (Ctrl+G) ----------
// Um grupo junta cards do mesmo blueprint: aparece com fundo tracejado em volta e move todos
// juntos. Cada card pertence a no máximo um grupo; um grupo com menos de 2 cards deixa de existir.
export type Group = {
  id: string
  blueprintId: string
  cardIds: string[]
  name: string
  color: string
  /** Cards do grupo não podem ser arrastados sozinhos (movem só junto com o grupo). */
  lockCards: boolean
  /** O fundo do grupo não arrasta. */
  lockGroup: boolean
}

export function readGroups(doc: Y.Doc, blueprintId: string): Group[] {
  const out: Group[] = []
  const cards = doc.getMap<YM>('cards')
  doc.getMap<YM>('groups').forEach((m, id) => {
    if (m.get('blueprintId') !== blueprintId) return
    const cardIds = ((m.get('cardIds') as string[]) ?? []).filter((c) => cards.has(c))
    if (cardIds.length >= 2) out.push({ id, blueprintId, cardIds, name: String(m.get('name') ?? ''), color: String(m.get('color') ?? ''), lockCards: !!m.get('lockCards'), lockGroup: !!m.get('lockGroup') })
  })
  return out
}

export function groupOf(doc: Y.Doc, blueprintId: string, cardId: string): Group | null {
  return readGroups(doc, blueprintId).find((g) => g.cardIds.includes(cardId)) ?? null
}

/** Agrupa os cards (tirando-os de grupos anteriores). Devolve o ID do grupo novo. */
export function createGroup(doc: Y.Doc, blueprintId: string, cardIds: string[]): string | null {
  if (cardIds.length < 2) return null
  const id = shortId('gr')
  doc.transact(() => {
    removeFromGroups(doc, cardIds)
    doc.getMap('groups').set(id, map({ blueprintId, cardIds: [...cardIds] }))
  })
  return id
}

/** Acrescenta cards a um grupo existente (mantém nome, cor e travas). */
export function addToGroup(doc: Y.Doc, groupId: string, cardIds: string[]): void {
  const m = doc.getMap<YM>('groups').get(groupId)
  if (!m) return
  const cur = (m.get('cardIds') as string[]) ?? []
  const extra = cardIds.filter((id) => !cur.includes(id))
  if (!extra.length) return
  doc.transact(() => {
    removeFromGroups(doc, extra)
    m.set('cardIds', [...cur, ...extra])
  })
}

export function readGroup(doc: Y.Doc, id: string): Group | null {
  const bp = doc.getMap<YM>('groups').get(id)?.get('blueprintId') as string | undefined
  return bp ? (readGroups(doc, bp).find((g) => g.id === id) ?? null) : null
}

/** Nome e cor de fundo do grupo (cor vazia = padrão). */
export function updateGroup(doc: Y.Doc, id: string, patch: Partial<Pick<Group, 'name' | 'color' | 'lockCards' | 'lockGroup'>>): void {
  const m = doc.getMap<YM>('groups').get(id)
  if (!m) return
  doc.transact(() => Object.entries(patch).forEach(([k, v]) => m.set(k, v)))
}

export function renameGroup(doc: Y.Doc, id: string, name: string): void {
  updateGroup(doc, id, { name })
}

export function deleteGroup(doc: Y.Doc, id: string): void {
  doc.getMap('groups').delete(id)
}

/** Tira cards dos grupos; grupos que ficam com menos de 2 cards são desfeitos. */
export function removeFromGroups(doc: Y.Doc, cardIds: string[]): void {
  const set = new Set(cardIds)
  const groups = doc.getMap<YM>('groups')
  groups.forEach((m, id) => {
    const cur = (m.get('cardIds') as string[]) ?? []
    const next = cur.filter((c) => !set.has(c))
    if (next.length === cur.length) return
    if (next.length < 2) groups.delete(id)
    else m.set('cardIds', next)
  })
}
