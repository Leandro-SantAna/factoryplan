// Estações e trens do workspace (documento Yjs).
// Toda alteração passa por aqui; o Yjs avisa o processo principal, que salva no disco.
import * as Y from 'yjs'
import { connectionProducts, readCards } from './model'
import { compareText, N_, t } from '../i18n'

type YM = Y.Map<unknown>
const shortId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`

export type CargoType = 'item' | 'liquido'
export type PlatMode = 'carga' | 'descarga' | 'vazia'

/** Plataforma da estação. A plataforma N recebe o vagão N do trem. */
export type Platform = {
  id: string
  type: CargoType
  mode: PlatMode
  itemIds: string[]
  /** "Todos": tudo o que o blueprint da plataforma produz. */
  allItems: boolean
  /** Blueprint de origem (carga) ou de destino (descarga) desta plataforma. */
  blueprintId: string | null
}
export type Station = { id: string; name: string; blueprintId: string | null; mapPos: { x: number; y: number } | null; platforms: Platform[] }
/** Percurso: circular (depois da última parada volta à primeira) ou vai e volta (refaz a rota ao contrário). */
export type RouteMode = 'circular' | 'vaivem'
export type Train = { id: string; name: string; color: string; locos: number; wagons: CargoType[]; route: string[]; routeMode: RouteMode }

export const LINE_COLORS = ['#F5A524', '#6FB7E8', '#B79CF5', '#6FD39A', '#F48C8C', '#E5C15A', '#7FE3D9', '#E08A4F']

export const MODE_STYLE: Record<PlatMode, { label: string; arrow: string; fg: string; bg: string; bd: string }> = {
  carga: { label: N_('Carga'), arrow: '↓', fg: '#6FD39A', bg: '#16241D', bd: '#24432F' },
  descarga: { label: N_('Descarga'), arrow: '↑', fg: '#7CC4F0', bg: '#16212B', bd: '#23405A' },
  vazia: { label: N_('Vazia'), arrow: '—', fg: '#8C939E', bg: '#1C1F24', bd: '#2E333B' }
}
export const cargoLabel = (c: CargoType) => (c === 'item' ? t('Item') : t('Líquido'))

const live = (m: YM) => !m.get('deletedAt')
const map = (obj: Record<string, unknown>) => new Y.Map<unknown>(Object.entries(obj))

// ---------- Leitura ----------
function toPlatform(m: YM): Platform {
  return {
    id: String(m.get('id')),
    type: (m.get('type') as CargoType) ?? 'item',
    mode: (m.get('mode') as PlatMode) ?? 'vazia',
    itemIds: ((m.get('itemIds') as string[]) ?? []).slice(),
    allItems: !!m.get('allItems'),
    blueprintId: (m.get('blueprintId') as string) ?? null
  }
}

export function readStations(doc: Y.Doc): Station[] {
  const out: Station[] = []
  doc.getMap<YM>('stations').forEach((m, id) => {
    if (!live(m)) return
    const plats = m.get('platforms') as Y.Array<YM> | undefined
    out.push({
      id,
      name: String(m.get('name') ?? ''),
      blueprintId: (m.get('blueprintId') as string) ?? null,
      mapPos: (m.get('mapPos') as Station['mapPos']) ?? null,
      platforms: plats instanceof Y.Array ? plats.toArray().map(toPlatform) : []
    })
  })
  return out.sort((a, b) => compareText(a.name, b.name))
}

/** Lista guardada como array simples; aceita também Y.Array (formato de versões antigas). */
const listOf = <T,>(v: unknown): T[] => (v instanceof Y.Array ? (v.toArray() as T[]) : Array.isArray(v) ? (v.slice() as T[]) : [])

export function readTrains(doc: Y.Doc): Train[] {
  const stations = new Set(readStations(doc).map((s) => s.id))
  const out: Train[] = []
  doc.getMap<YM>('trains').forEach((m, id) => {
    if (!live(m)) return
    out.push({
      id,
      name: String(m.get('name') ?? ''),
      color: String(m.get('color') ?? LINE_COLORS[0]),
      locos: Number(m.get('locos') ?? 1),
      wagons: listOf<CargoType>(m.get('wagons')),
      routeMode: m.get('routeMode') === 'vaivem' ? 'vaivem' : 'circular',
      // Estações excluídas somem da rota (continuam no documento, na lixeira).
      route: listOf<string>(m.get('route')).filter((s) => stations.has(s))
    })
  })
  return out.sort((a, b) => compareText(a.name, b.name))
}

// ---------- Estações ----------
const newPlatform = (): YM => map({ id: shortId('pl'), type: 'item', mode: 'vazia', itemIds: [], allItems: false, blueprintId: null })

export function createStation(doc: Y.Doc, name: string): string {
  const id = shortId('st')
  const plats = new Y.Array<YM>()
  plats.push([newPlatform()])
  doc.getMap('stations').set(id, map({ name, blueprintId: null, platforms: plats }))
  return id
}

export function updateStation(doc: Y.Doc, id: string, patch: Partial<Pick<Station, 'name' | 'blueprintId' | 'mapPos'>>): void {
  const m = doc.getMap<YM>('stations').get(id)
  if (!m) return
  doc.transact(() => Object.entries(patch).forEach(([k, v]) => m.set(k, v)))
}

/** Vai para a lixeira (Configurações do workspace); some das rotas dos trens. */
export function trashStation(doc: Y.Doc, id: string): void {
  doc.getMap<YM>('stations').get(id)?.set('deletedAt', new Date().toISOString())
}

function platformsOf(doc: Y.Doc, stationId: string): Y.Array<YM> | null {
  const m = doc.getMap<YM>('stations').get(stationId)
  if (!m) return null
  let a = m.get('platforms') as Y.Array<YM> | undefined
  if (!(a instanceof Y.Array)) {
    a = new Y.Array<YM>()
    m.set('platforms', a)
  }
  return a
}

export function addPlatform(doc: Y.Doc, stationId: string): void {
  platformsOf(doc, stationId)?.push([newPlatform()])
}

export function updatePlatform(doc: Y.Doc, stationId: string, index: number, patch: Partial<Omit<Platform, 'id'>>): void {
  const p = platformsOf(doc, stationId)?.get(index)
  if (!p) return
  doc.transact(() => Object.entries(patch).forEach(([k, v]) => p.set(k, v)))
}

export function removePlatform(doc: Y.Doc, stationId: string, index: number): void {
  platformsOf(doc, stationId)?.delete(index, 1)
}

/** Muda a plataforma de posição (a ordem define qual vagão para nela). */
export function movePlatform(doc: Y.Doc, stationId: string, from: number, to: number): void {
  const a = platformsOf(doc, stationId)
  if (!a || from === to || to < 0 || to >= a.length) return
  const data = toPlatform(a.get(from))
  doc.transact(() => {
    a.delete(from, 1)
    a.insert(to, [map({ ...data })])
  })
}

// ---------- Trens ----------
export function createTrain(doc: Y.Doc, name: string): string {
  const id = shortId('tr')
  const used = new Set(readTrains(doc).map((t) => t.color))
  const color = LINE_COLORS.find((c) => !used.has(c)) ?? LINE_COLORS[readTrains(doc).length % LINE_COLORS.length]
  doc.getMap('trains').set(id, map({ name, color, locos: 1, wagons: ['item'], route: [], routeMode: 'circular' }))
  return id
}

export function updateTrain(doc: Y.Doc, id: string, patch: Partial<Omit<Train, 'id'>>): void {
  const m = doc.getMap<YM>('trains').get(id)
  if (!m) return
  doc.transact(() => Object.entries(patch).forEach(([k, v]) => m.set(k, v)))
}

export function trashTrain(doc: Y.Doc, id: string): void {
  doc.getMap<YM>('trains').get(id)?.set('deletedAt', new Date().toISOString())
}

/**
 * Produtos dos cards "Envia" (de qualquer blueprint) cujo transporte por trem aponta para a
 * plataforma, agrupados pelo blueprint de origem (o do card "Envia").
 */
export function enviaGroupsFor(doc: Y.Doc, p: Platform): { blueprintId: string; items: string[] }[] {
  if (p.mode === 'vazia') return []
  const key = p.mode === 'carga' ? 'fromPlatformId' : 'toPlatformId'
  const groups = new Map<string, Set<string>>()
  for (const c of readCards(doc)) {
    if (c.kind !== 'conexao' || c.dir !== 'envia' || c.transport.mode !== 'trem' || c.transport[key] !== p.id) continue
    const g = groups.get(c.blueprintId) ?? new Set<string>()
    for (const prod of connectionProducts(doc, c)) g.add(prod.itemId)
    groups.set(c.blueprintId, g)
  }
  return [...groups].map(([blueprintId, items]) => ({ blueprintId, items: [...items] }))
}

export const enviaItemsFor = (doc: Y.Doc, p: Platform): string[] => [...new Set(enviaGroupsFor(doc, p).flatMap((g) => g.items))]

/** Produtos que passam pela plataforma: os dos "Envia" marcados para ela e os escolhidos à mão nela. */
export function platformItems(doc: Y.Doc, p: Platform): string[] {
  if (p.mode === 'vazia') return []
  return [...new Set([...enviaItemsFor(doc, p), ...p.itemIds])]
}

/** Trens que param na estação. */
export const trainsAt = (trains: Train[], stationId: string) => trains.filter((t) => t.route.includes(stationId))
