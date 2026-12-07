// Dados do jogo usados pela interface: itens, receitas e máquinas.
// Fonte: assets/dados/versoes/<versão>.json, cada um convertido do Docs oficial do jogo (en-US + pt-BR)
// para um formato nosso, sempre COMPLETO (nunca diferença de outra versão). O app não depende do
// jogo instalado: só destes arquivos. Os IDs são os do jogo e são eles que ficam salvos nos
// workspaces; o nome (no idioma escolhido nas Configurações do app) é só o que aparece na tela.
//
// Cada workspace guarda a versão do jogo que usa (meta.gameDataVersion). Ao abrir o workspace (ou
// trocar a versão nas Configurações), `applyGameVersion(v)` recarrega tudo abaixo NO LUGAR: os objetos
// e listas exportados continuam os mesmos, só o conteúdo muda. O cálculo usa só a versão escolhida;
// nomes e ícones vêm do catálogo de todas as versões (um item que não existe na versão escolhida
// continua com nome e ícone, para o alerta poder dizer o que é).
//
// Além das versões que vêm com o app, a pessoa pode ADICIONAR versões lidas da pasta do jogo
// (Configurações › Versão do jogo). Elas ficam na pasta de dados do app e são registradas aqui ao
// iniciar (antes de abrir qualquer workspace) e ao adicionar.
import { create } from 'zustand'
import type { GameDataFile } from '@shared/types'
import { compareText, GAME_NAMES, gameNameFromFile, onLanguageChange, t } from '../i18n'

type Nome = { en: string; pt: string }
type Qtd = { item: string; qtd: number }
type JogoJson = GameDataFile

// ---------- Versões disponíveis no app ----------
const files = import.meta.glob('@gamedata/versoes/*.json', { eager: true, import: 'default' }) as Record<string, JogoJson>
const cmpVersion = (a: string, b: string) => {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}
const byVersion: Record<string, JogoJson> = Object.fromEntries(Object.values(files).map((d) => [d.versao, d]))
/** As que vêm com o app (não podem ser removidas). */
const BUNDLED = new Set(Object.keys(byVersion))
// As adicionadas pela pessoa (lidas da pasta do jogo), já gravadas neste computador.
const fp = (window as unknown as { factoryplan?: { gameData?: { imported?: () => JogoJson[] } } }).factoryplan
for (const d of fp?.gameData?.imported?.() ?? []) if (!BUNDLED.has(d.versao)) byVersion[d.versao] = { ...d, importado: true }

/** Versões dos dados do jogo que o app tem, da mais nova para a mais antiga (muda ao adicionar/remover). */
export const GAME_VERSIONS: string[] = []
/** A mais nova: workspaces novos nascem com ela. */
export let LATEST_GAME_VERSION = ''
export const hasGameVersion = (v: string | null | undefined): v is string => !!v && !!byVersion[v]
export const gameData = (v: string): JogoJson | null => byVersion[v] ?? null
/** Versão adicionada pela pessoa (não veio com o app). */
export const isImportedVersion = (v: string | null | undefined) => !!v && !!byVersion[v] && !BUNDLED.has(v)

/**
 * Ajustes manuais de nomes, por ID do jogo, quando a tradução oficial não for a preferida.
 * Ex.: 'Desc_IronIngot_C': 'Lingote de Ferro'
 */
const NOMES_AJUSTADOS: Record<string, string> = {}
/** Nome no idioma do app: pt-BR (com os ajustes acima), inglês, ou o de um arquivo de tradução (sem ele, o inglês). */
const nome = (id: string, n: Nome) =>
  GAME_NAMES === 'pt' ? (NOMES_AJUSTADOS[id] ?? n.pt ?? n.en) : GAME_NAMES === 'en' ? (n.en ?? n.pt) : (gameNameFromFile(id) ?? n.en ?? n.pt)

// Catálogo de nomes de todas as versões (a mais nova vence): itens, máquinas e receitas.
const catalog: Record<string, Nome> = {}
function rebuildVersions() {
  GAME_VERSIONS.splice(0, GAME_VERSIONS.length, ...Object.keys(byVersion).sort((a, b) => cmpVersion(b, a)))
  LATEST_GAME_VERSION = GAME_VERSIONS[0]
  for (const k of Object.keys(catalog)) delete catalog[k]
  for (const v of [...GAME_VERSIONS].reverse()) {
    const d = byVersion[v]
    for (const [id, n] of [...Object.entries(d.itens), ...Object.entries(d.maquinas), ...Object.entries(d.receitas)]) catalog[id] = { en: n.en, pt: n.pt }
  }
}
rebuildVersions()
/** Nome em pt-BR, qualquer que seja o idioma (para ids que já existiam antes da tradução). */
export const catalogNamePt = (id: string) => (catalog[id] ? (NOMES_AJUSTADOS[id] ?? catalog[id].pt ?? catalog[id].en) : id)
/** Todos os IDs com nome (de todas as versões), com o nome em pt e em en: para o arquivo de tradução. */
export const allGameNames = (): Record<string, Nome> => ({ ...catalog })
/** Nome de qualquer ID que já existiu em alguma versão (mesmo fora da versão em uso). */
export const catalogName = (id: string | null | undefined) => (id ? (catalog[id] ? nome(id, catalog[id]) : id) : '—')
/** Versões em que um ID (item, máquina ou receita) existe. */
export const versionsWith = (id: string) => GAME_VERSIONS.filter((v) => {
  const d = byVersion[v]
  return !!(d.itens[id] ?? d.maquinas[id] ?? d.receitas[id])
})

// ---------- Estado: versão em uso ----------
export let GAME_DATA_VERSION = LATEST_GAME_VERSION
/** Muda a cada troca de versão: a interface usa como chave para remontar e recalcular. */
export const useGameData = create<{ version: string; tick: number; versions: number }>(() => ({ version: LATEST_GAME_VERSION, tick: 0, versions: 0 }))

/**
 * Registra uma versão adicionada (da pasta do jogo ou recebida num workspace compartilhado).
 * Não troca a versão em uso: só passa a existir na lista.
 */
export function registerGameData(d: JogoJson): void {
  if (BUNDLED.has(d.versao)) return
  byVersion[d.versao] = { ...d, importado: true }
  rebuildVersions()
  useGameData.setState((s) => ({ versions: s.versions + 1 }))
}

/** Tira uma versão adicionada da lista (as que vêm com o app ficam). */
export function unregisterGameData(v: string): void {
  if (BUNDLED.has(v) || !byVersion[v] || v === GAME_DATA_VERSION) return
  delete byVersion[v]
  rebuildVersions()
  useGameData.setState((s) => ({ versions: s.versions + 1 }))
}
const listeners: (() => void)[] = []
/** Outros módulos que derivam listas dos dados do jogo se recalculam aqui (troca de versão). */
export function onGameDataChange(fn: () => void): void {
  listeners.push(fn)
  fn()
}

// ---------- Itens ----------
export type Item = { id: string; name: string; liquid: boolean }
export const items: Record<string, Item> = {}
export const itemName = (id: string | null | undefined) => (id ? (items[id]?.name ?? catalogName(id)) : '—')
export const isLiquid = (id: string | null | undefined) => {
  if (!id) return false
  if (items[id]) return items[id].liquid
  for (const v of GAME_VERSIONS) if (byVersion[v].itens[id]) return byVersion[v].itens[id].liquido
  return false
}

// ---------- Receitas ----------
export type Amount = { item: string; perMin: number }
export type Recipe = { id: string; name: string; alternate: boolean; building: string; ins: Amount[]; outs: Amount[] }
export const recipes: Record<string, Recipe> = {}
export const recipesByBuilding: Record<string, Recipe[]> = {}
export const recipeName = (id: string | null | undefined) => (id ? (recipes[id]?.name ?? catalogName(id)) : '—')
/** Receita de uma versão qualquer (para comparar quantidades entre versões). */
export function recipeIn(v: string, id: string): Recipe | null {
  const r = byVersion[v]?.receitas[id]
  if (!r) return null
  const perMin = (a: Qtd) => ({ item: a.item, perMin: (a.qtd * 60) / r.tempo })
  return { id, name: nome(id, r), alternate: r.alternativa, building: r.maquina, ins: r.entradas.map(perMin), outs: r.saidas.map(perMin) }
}

// ---------- Construções ----------
export type BuildingKind = 'maquina' | 'mina' | 'gerador' | 'armazem'
/** somersloopSlots: vagas de Somersloop (0 = não aceita); somersloopExp: expoente da energia. */
export type Building = { id: string; name: string; kind: BuildingKind; power: number; somersloopSlots: number; somersloopExp: number }
export const buildings: Record<string, Building> = {}
export const productionBuildings: string[] = []

// Extratores: mineradoras, petróleo, poço de recursos e bomba d'água.
export type Extractor = { id: string; resources: string[]; perMinNormal: number; usesPurity: boolean }
export const extractors: Record<string, Extractor> = {}
export const purityFactor = { impuro: 0.5, normal: 1, puro: 2 } as const

/**
 * Gerador a 100% de clock: combustível por minuto (cada combustível rende diferente), água por
 * minuto (m³) e subproduto por combustível (ex.: resíduo nuclear). Tudo escala com o clock.
 */
export type Generator = { id: string; fuels: string[]; power: number; needsWater: boolean; fuelPerMin: Record<string, number>; waterPerMin: number; byproduct: Record<string, { item: string; perMin: number }> }
export const generators: Record<string, Generator> = {}

export const storages = ['Desc_StorageContainerMk1_C', 'Desc_StorageContainerMk2_C', 'Desc_PipeStorageTank_C', 'Desc_IndustrialTank_C']

/** Fragmentos de energia por máquina para o clock: cada fragmento libera +50% acima de 100% (máx. 3, 250%). */
export function powerShardsFor(clock: number): number {
  return clock > 100 ? Math.min(3, Math.ceil((clock - 100 - 1e-9) / 50)) : 0
}

/**
 * Amplificação dos Somersloops na máquina: com todas as vagas ocupadas a produção dobra
 * (fator 1 + usados ÷ vagas) e a energia sobe com o quadrado desse fator (até 4×). As entradas não mudam.
 */
export function somersloopBoost(buildingId: string | null | undefined, used: number): number {
  const slots = buildingId ? (buildings[buildingId]?.somersloopSlots ?? 0) : 0
  return slots > 0 ? 1 + Math.min(Math.max(used, 0), slots) / slots : 1
}

export const buildingName = (id: string | null | undefined) => (id ? (buildings[id]?.name ?? catalogName(id)) : '—')

// ---------- Ícones ----------
// Ícones em assets/icons, com o nome do item em inglês (ex.: iron-plate.png).
const iconFiles = import.meta.glob('@icons/**/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const iconBySlug: Record<string, string> = {}
for (const [path, url] of Object.entries(iconFiles)) iconBySlug[path.split('/').pop()!.replace('.png', '')] = url
const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, ' ')
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')

export function iconOf(id: string | null | undefined): string | null {
  if (!id) return null
  // Os arquivos de ícone usam o nome em inglês do item ou da máquina (de qualquer versão).
  const name = catalog[id]?.en
  if (!name) return null
  // Alguns arquivos estão no plural ou no singular em relação aos dados (ex.: "Screw" → screws.png).
  const s = slug(name)
  return iconBySlug[s] ?? iconBySlug[`${s}s`] ?? (s.endsWith('s') ? iconBySlug[s.slice(0, -1)] : undefined) ?? null
}

// ---------- Dock ----------
export type DockEntry = { key: string; kind: BuildingKind | 'conexao'; buildingId: string | null; name: string; dir?: 'envia' | 'recebe' }
export type DockGroup = { id: string; label: string; icon: string; entries: DockEntry[] }

const entry = (id: string): DockEntry => ({ key: id, kind: buildings[id].kind, buildingId: id, name: buildings[id].name })
const order = [
  'Desc_SmelterMk1_C', 'Desc_FoundryMk1_C', 'Desc_ConstructorMk1_C', 'Desc_AssemblerMk1_C', 'Desc_ManufacturerMk1_C',
  'Desc_OilRefinery_C', 'Desc_Blender_C', 'Desc_Packager_C', 'Desc_HadronCollider_C', 'Desc_QuantumEncoder_C', 'Desc_Converter_C'
]
export const dockGroups: DockGroup[] = []
export const dockEntries: Record<string, DockEntry> = {}

/** Itens que podem atravessar uma conexão entre blueprints, em ordem alfabética. */
export const transferableItems: Item[] = []

// ---------- Carga de uma versão (no lugar: mesmos objetos, conteúdo novo) ----------
const clear = (o: Record<string, unknown>) => {
  for (const k of Object.keys(o)) delete o[k]
}

function load(v: string) {
  const data = byVersion[v] ?? byVersion[LATEST_GAME_VERSION]
  GAME_DATA_VERSION = data.versao
  for (const o of [items, recipes, recipesByBuilding, buildings, extractors, generators, dockEntries]) clear(o)
  productionBuildings.length = 0
  dockGroups.length = 0
  transferableItems.length = 0

  for (const [id, it] of Object.entries(data.itens)) items[id] = { id, name: nome(id, it), liquid: it.liquido }

  for (const [id, r] of Object.entries(data.receitas)) {
    const perMin = (a: Qtd) => ({ item: a.item, perMin: (a.qtd * 60) / r.tempo })
    const rec: Recipe = { id, name: nome(id, r), alternate: r.alternativa, building: r.maquina, ins: r.entradas.map(perMin), outs: r.saidas.map(perMin) }
    recipes[id] = rec
    ;(recipesByBuilding[rec.building] ??= []).push(rec)
  }
  for (const list of Object.values(recipesByBuilding)) list.sort((a, b) => Number(a.alternate) - Number(b.alternate) || compareText(a.name, b.name))

  const addBuilding = (id: string, kind: BuildingKind) => {
    const b = data.maquinas[id]
    if (b) buildings[id] = { id, name: nome(id, b), kind, power: b.energia, somersloopSlots: b.somersloops ?? 0, somersloopExp: b.somersloopExpoente ?? 2 }
  }
  // Máquina de produção só existe se a versão tem a máquina E alguma receita para ela.
  productionBuildings.push(...Object.keys(recipesByBuilding).filter((id) => data.maquinas[id]))
  productionBuildings.forEach((id) => addBuilding(id, 'maquina'))
  for (const [id, x] of Object.entries(data.extratores)) {
    if (!data.maquinas[id]) continue
    extractors[id] = { id, resources: x.recursos, perMinNormal: x.porCiclo * (60 / x.ciclo), usesPurity: x.pureza }
    addBuilding(id, 'mina')
  }
  for (const [id, g] of Object.entries(data.geradores)) {
    if (!data.maquinas[id]) continue
    const byproduct = Object.fromEntries(Object.entries(g.subproduto ?? {}).map(([f, s]) => [f, { item: s.item, perMin: s.porMin }]))
    generators[id] = { id, fuels: g.combustiveis, power: g.energia, needsWater: g.agua, fuelPerMin: g.consumo ?? {}, waterPerMin: g.aguaPorMin ?? 0, byproduct }
    addBuilding(id, 'gerador')
  }
  storages.forEach((id) => addBuilding(id, 'armazem'))

  dockGroups.push(
    {
      id: 'extracao', label: t('Extração'), icon: 'Desc_MinerMk1_C',
      entries: [
        { key: 'conexao-recebe', kind: 'conexao', buildingId: null, name: t('Recebe'), dir: 'recebe' },
        { key: 'conexao-envia', kind: 'conexao', buildingId: null, name: t('Envia'), dir: 'envia' },
        ...['Desc_MinerMk1_C', 'Desc_MinerMk2_C', 'Desc_MinerMk3_C', 'Desc_WaterPump_C', 'Desc_OilPump_C', 'Desc_FrackingExtractor_C'].filter((id) => buildings[id]).map(entry)
      ]
    },
    { id: 'producao', label: t('Produção'), icon: 'Desc_ConstructorMk1_C', entries: order.filter((id) => buildings[id]).map(entry) },
    { id: 'energia', label: t('Energia'), icon: 'Desc_GeneratorCoal_C', entries: Object.keys(generators).filter((id) => buildings[id]).map(entry) },
    { id: 'logistica', label: t('Logística'), icon: 'Desc_StorageContainerMk1_C', entries: storages.filter((id) => buildings[id]).map(entry) }
  )
  for (const g of dockGroups) for (const e of g.entries) dockEntries[e.key] = e

  transferableItems.push(
    ...Object.values(items)
      .filter((i) => Object.values(recipes).some((r) => r.outs.some((o) => o.item === i.id)) || Object.values(extractors).some((x) => x.resources.includes(i.id)))
      .sort((a, b) => compareText(a.name, b.name))
  )
}
load(LATEST_GAME_VERSION)

/**
 * Passa a usar outra versão dos dados do jogo (a do workspace aberto). Sem efeito se já for ela.
 * Versão que o app não tem: usa a mais nova.
 */
export function applyGameVersion(v: string | null | undefined): void {
  const want = hasGameVersion(v) ? v : LATEST_GAME_VERSION
  if (want === GAME_DATA_VERSION) return
  load(want)
  for (const fn of listeners) fn()
  useGameData.setState((s) => ({ version: want, tick: s.tick + 1 }))
}

// Trocou o idioma do app: recarrega a versão em uso com os nomes novos (mesmos objetos) e avisa quem
// deriva listas ordenadas pelo nome.
onLanguageChange(() => {
  load(GAME_DATA_VERSION)
  for (const fn of listeners) fn()
  useGameData.setState((s) => ({ tick: s.tick + 1 }))
})
