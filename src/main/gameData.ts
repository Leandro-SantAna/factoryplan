// Versões dos dados do jogo adicionadas pela pessoa (Configurações › Versão do jogo › Adicionar).
//
// O app lê direto da pasta onde o Satisfactory está instalado, sem internet:
// - a versão e o build: Engine/Binaries/Win64/FactoryGame*.version (JSON do Unreal; "BranchName"
//   traz "rel-main-1.2.6" e "BuildId" o build). O campo "GameVersion" desse arquivo NÃO é confiável
//   (na 1.2.6 diz 1.2.5.2), por isso a versão sai do BranchName;
// - os dados: CommunityResources/Docs/en-US.json e pt-BR.json (o Docs oficial que a Coffee Stain
//   publica para ferramentas da comunidade, UTF-16).
// A conversão é a mesma usada para gerar a versão que vem com o app.
// O resultado fica em <dados do app>/versoes/<versão>.json, no mesmo formato das versões do app.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { GameDataFile, GameFolderResult } from '@shared/types'
import { dataDir } from './paths'
import { t } from './i18n'

const versionsDir = () => join(dataDir(), 'versoes')
const safeName = (v: string) => v.replace(/[^\w.-]/g, '_')

export function listImportedGameData(): GameDataFile[] {
  const dir = versionsDir()
  if (!existsSync(dir)) return []
  const out: GameDataFile[] = []
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue
    try {
      const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as GameDataFile
      if (d?.versao && d.receitas && d.itens) out.push({ ...d, importado: true })
    } catch {
      // Arquivo corrompido: ignora (não impede o app de abrir).
    }
  }
  return out
}

export function saveGameData(data: GameDataFile): void {
  if (!data?.versao || !data.receitas || !data.itens) throw new Error(t('Dados do jogo inválidos.'))
  mkdirSync(versionsDir(), { recursive: true })
  writeFileSync(join(versionsDir(), `${safeName(data.versao)}.json`), JSON.stringify({ ...data, importado: true }))
}

export function removeGameData(versao: string): void {
  rmSync(join(versionsDir(), `${safeName(versao)}.json`), { force: true })
}

// ---------- Onde o jogo está instalado ----------

/** Pastas do jogo neste computador (Epic e Steam), só as que passam na validação. */
export function detectGameFolders(): string[] {
  const found = new Set<string>()
  // Epic: um manifesto JSON por jogo instalado.
  const epic = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests'
  try {
    for (const f of readdirSync(epic)) {
      if (!f.endsWith('.item')) continue
      try {
        const m = JSON.parse(readFileSync(join(epic, f), 'utf8')) as { DisplayName?: string; InstallLocation?: string }
        if (m.InstallLocation && /satisfactory/i.test(`${m.DisplayName} ${m.InstallLocation}`)) found.add(m.InstallLocation)
      } catch {
        // manifesto ilegível
      }
    }
  } catch {
    // sem Epic
  }
  // Steam: bibliotecas listadas no libraryfolders.vdf.
  for (const steam of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']) {
    try {
      const vdf = readFileSync(join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8')
      const libs = [steam, ...[...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\'))]
      for (const lib of libs) for (const name of ['Satisfactory', 'SatisfactoryExperimental']) found.add(join(lib, 'steamapps', 'common', name))
    } catch {
      // sem Steam nesse caminho
    }
  }
  return [...found].filter((d) => findGameRoot(d) === d)
}

const docsOf = (root: string) => join(root, 'CommunityResources', 'Docs')
const binOf = (root: string) => join(root, 'Engine', 'Binaries', 'Win64')
const files = (dir: string) => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/** É a pasta do jogo? (o executável FactoryGame*.exe na raiz e o arquivo de versão do Unreal). */
function isGameRoot(dir: string): boolean {
  return files(dir).some((f) => /^FactoryGame.*\.exe$/i.test(f)) && files(binOf(dir)).some((f) => /^FactoryGame.*\.version$/i.test(f))
}

/** A pasta escolhida ou uma acima dela (a pessoa pode ter escolhido uma subpasta, como Docs). */
function findGameRoot(folder: string): string | null {
  let dir = folder
  for (let i = 0; i < 6; i++) {
    if (isGameRoot(dir)) return dir
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return null
}

/** Versão e build do jogo instalado. */
function readGameVersion(root: string): { versao: string; build: string } | null {
  const f = files(binOf(root)).find((n) => /^FactoryGame.*\.version$/i.test(n))
  if (!f) return null
  try {
    const v = JSON.parse(readFileSync(join(binOf(root), f), 'utf8')) as { BranchName?: string; BuildId?: string; Changelist?: number; GameVersion?: string }
    const fromBranch = /(\d+\.\d+(?:\.\d+)*)/.exec(v.BranchName ?? '')?.[1]
    const versao = fromBranch ?? v.GameVersion
    if (!versao) return null
    return { versao, build: String(v.BuildId ?? v.Changelist ?? '') }
  } catch {
    return null
  }
}

/** Valida a pasta, lê a versão e converte os dados (não salva nada). */
export function inspectGameFolder(folder: string): GameFolderResult {
  const root = findGameRoot(folder)
  if (!root) return { ok: false, error: t('Esta pasta não é a do Satisfactory: não encontrei o executável do jogo (FactoryGame…exe) nem o arquivo de versão. Escolha a pasta onde o jogo está instalado (ex.: …\\Epic\\Satisfactory ou …\\steamapps\\common\\Satisfactory).') }
  const ver = readGameVersion(root)
  if (!ver) return { ok: false, error: t('Encontrei o jogo, mas não consegui ler a versão dele (Engine\\Binaries\\Win64\\FactoryGame….version).') }
  const en = join(docsOf(root), 'en-US.json')
  if (!existsSync(en)) return { ok: false, error: t('Encontrei o jogo, mas faltam os dados oficiais (CommunityResources\\Docs\\en-US.json). Verifique os arquivos do jogo no launcher.') }
  try {
    const pt = join(docsOf(root), 'pt-BR.json')
    const data = convertDocs(readDocs(en), existsSync(pt) ? readDocs(pt) : null, ver.versao, ver.build)
    const problem = sanityCheck(data)
    if (problem) return { ok: false, error: t('Os dados do jogo vieram num formato diferente do esperado ({problem}). Esta versão do jogo ainda não é suportada.', { problem }) }
    return { ok: true, root, data }
  } catch (e) {
    return { ok: false, error: t('Não consegui ler os dados do jogo: {erro}', { erro: (e as Error).message }) }
  }
}

/** Confere se a conversão faz sentido (formato do Docs mudou = melhor recusar do que gravar errado). */
function sanityCheck(d: GameDataFile): string | null {
  if (Object.keys(d.receitas).length < 100) return 'poucas receitas'
  if (Object.keys(d.itens).length < 50) return 'poucos itens'
  for (const id of ['Desc_IronPlate_C', 'Desc_OreIron_C', 'Desc_Water_C']) if (!d.itens[id]) return `sem o item ${id}`
  for (const id of ['Desc_SmelterMk1_C', 'Desc_ConstructorMk1_C', 'Desc_MinerMk1_C']) if (!d.maquinas[id]) return `sem a máquina ${id}`
  if (!Object.keys(d.extratores).length) return 'sem extratores'
  if (!Object.keys(d.geradores).length) return 'sem geradores'
  return null
}

// ---------- Conversão (mesma do gerar_jogo.py) ----------
type DocClass = Record<string, unknown> & { ClassName: string }
type Docs = Record<string, DocClass[]>

function readDocs(file: string): Docs {
  const buf = readFileSync(file)
  // O Docs vem em UTF-16 (com BOM); por garantia, aceita UTF-8 também.
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('utf8')
  const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as { NativeClass: string; Classes: DocClass[] }[]
  const out: Docs = {}
  for (const b of raw) {
    const name = /FactoryGame\.(\w+)'$/.exec(b.NativeClass)?.[1] ?? b.NativeClass
    out[name] = b.Classes
  }
  return out
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (v === undefined || v === null || v === '' ? 0 : Number(v)) || 0
const r6 = (x: number) => Math.round(x * 1e6) / 1e6
const desc = (build: string) => build.replace(/^Build_/, 'Desc_')
const paths = (s: unknown) => [...str(s).matchAll(/[\w/.-]+\.(\w+_C)/g)].map((m) => m[1])
const sortKeys = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

function convertDocs(en: Docs, ptDocs: Docs | null, versao: string, build: string): GameDataFile {
  const ptAll: Record<string, string> = {}
  if (ptDocs) for (const cl of Object.values(ptDocs)) for (const c of cl) ptAll[c.ClassName] = str(c.mDisplayName)
  const pt = (id: string, fallback: string) => ptAll[id] || fallback

  // ---------- itens ----------
  const FORMS = new Set(['RF_SOLID', 'RF_LIQUID', 'RF_GAS'])
  let itens: GameDataFile['itens'] = {}
  for (const cl of Object.values(en))
    for (const c of cl)
      if (FORMS.has(str(c.mForm)) && str(c.mDisplayName)) itens[c.ClassName] = { en: str(c.mDisplayName), pt: pt(c.ClassName, str(c.mDisplayName)), liquido: c.mForm !== 'RF_SOLID' }
  const fluid = new Set(Object.entries(itens).filter(([, v]) => v.liquido).map(([k]) => k))
  const amounts = (s: unknown) =>
    [...str(s).matchAll(/\.(\w+_C)'"?,Amount=([\d.]+)/g)].map((m) => ({ item: m[1], qtd: r6(fluid.has(m[1]) ? Number(m[2]) / 1000 : Number(m[2])) }))

  // ---------- máquinas de produção e receitas ----------
  const machines: Record<string, DocClass> = {}
  for (const nc of ['FGBuildableManufacturer', 'FGBuildableManufacturerVariablePower']) for (const c of en[nc] ?? []) machines[c.ClassName] = c
  const EVENTO = /Xmas|Snow|Fireworks|CandyCane/i
  const ALT_PT = /^Alternativ[ao]:\s*/i
  const ALT_EN = /^Alternate:\s*/i
  const receitas: GameDataFile['receitas'] = {}
  for (const r of en.FGRecipe ?? []) {
    const madeIn = paths(r.mProducedIn).filter((m) => machines[m])
    if (!madeIn.length || EVENTO.test(r.ClassName)) continue
    const id = r.ClassName
    const name = str(r.mDisplayName)
    receitas[id] = {
      en: name.replace(ALT_EN, ''),
      pt: pt(id, name).replace(ALT_PT, ''),
      alternativa: id.startsWith('Recipe_Alternate_') || ALT_EN.test(name),
      maquina: desc(madeIn[0]),
      tempo: num(r.mManufactoringDuration),
      entradas: amounts(r.mIngredients),
      saidas: amounts(r.mProduct)
    }
  }

  const maquinas: GameDataFile['maquinas'] = {}
  const addMachine = (c: DocClass | undefined) => {
    if (!c) return
    const id = desc(c.ClassName)
    maquinas[id] = { en: str(c.mDisplayName), pt: pt(c.ClassName, str(c.mDisplayName)), energia: num(c.mPowerConsumption) }
    // Vagas de Somersloop: tamanho 0 com a amplificação liberada = 1 vaga (padrão do jogo).
    if (c.mCanChangeProductionBoost === 'True') {
      maquinas[id].somersloops = Math.trunc(num(c.mProductionShardSlotSize)) || 1
      maquinas[id].somersloopExpoente = num(c.mProductionBoostPowerConsumptionExponent) || 2
    }
  }
  Object.values(machines).forEach(addMachine)

  // ---------- extratores ----------
  const recursos = (en.FGResourceDescriptor ?? []).map((c) => c.ClassName)
  const solidos = recursos.filter((r) => itens[r] && !itens[r].liquido)
  const extratores: GameDataFile['extratores'] = {}
  for (const nc of ['FGBuildableResourceExtractor', 'FGBuildableWaterPump', 'FGBuildableFrackingExtractor']) {
    for (const c of en[nc] ?? []) {
      const allowed = c.mOnlyAllowCertainResources === 'True' ? paths(c.mAllowedResources) : solidos
      const liquido = !str(c.mAllowedResourceForms).includes('RF_SOLID')
      extratores[desc(c.ClassName)] = {
        recursos: allowed,
        porCiclo: r6(num(c.mItemsPerCycle) / (liquido ? 1000 : 1)),
        ciclo: num(c.mExtractCycleTime),
        pureza: c.ClassName !== 'Build_WaterPump_C'
      }
      addMachine(c)
    }
  }

  // ---------- geradores ----------
  const allItems: Record<string, DocClass> = {}
  for (const cl of Object.values(en)) for (const c of cl) if (FORMS.has(str(c.mForm))) allItems[c.ClassName] = c
  const geradores: GameDataFile['geradores'] = {}
  for (const nc of ['FGBuildableGeneratorFuel', 'FGBuildableGeneratorNuclear']) {
    for (const c of en[nc] ?? []) {
      // Combustível/min = energia (MW = MJ/s) ÷ energia do item (MJ) × 60; líquidos por litro (× 1000).
      // Água/min (m³) = energia × mSupplementalToPowerRatio (L/s por MW) × 60 ÷ 1000.
      const energia = num(c.mPowerProduction)
      const fuels = (Array.isArray(c.mFuel) ? c.mFuel : []) as { mFuelClass: string; mByproduct?: string; mByproductAmount?: string }[]
      const consumo: Record<string, number> = {}
      const subproduto: Record<string, { item: string; porMin: number }> = {}
      for (const f of fuels) {
        const mj = num(allItems[f.mFuelClass]?.mEnergyValue)
        if (mj <= 0) continue
        const porMin = (energia / (mj * (fluid.has(f.mFuelClass) ? 1000 : 1))) * 60
        consumo[f.mFuelClass] = r6(porMin)
        if (f.mByproduct) subproduto[f.mFuelClass] = { item: f.mByproduct, porMin: r6(porMin * num(f.mByproductAmount)) }
      }
      const ratio = num(c.mSupplementalToPowerRatio)
      geradores[desc(c.ClassName)] = {
        combustiveis: fuels.map((f) => f.mFuelClass),
        energia,
        agua: ratio > 0,
        consumo,
        aguaPorMin: r6((energia * ratio * 60) / 1000),
        subproduto
      }
      addMachine(c)
    }
  }

  // ---------- armazéns ----------
  const allEn: Record<string, DocClass> = {}
  for (const cl of Object.values(en)) for (const c of cl) allEn[c.ClassName] = c
  for (const b of ['Build_StorageContainerMk1_C', 'Build_StorageContainerMk2_C', 'Build_PipeStorageTank_C', 'Build_IndustrialTank_C']) addMachine(allEn[b])

  // ---------- só os itens que o app usa ----------
  const usados = new Set<string>()
  for (const r of Object.values(receitas)) for (const a of [...r.entradas, ...r.saidas]) usados.add(a.item)
  for (const x of Object.values(extratores)) x.recursos.forEach((i) => usados.add(i))
  for (const g of Object.values(geradores)) {
    g.combustiveis.forEach((i) => usados.add(i))
    Object.values(g.subproduto).forEach((s) => usados.add(s.item))
  }
  itens = Object.fromEntries(Object.entries(itens).filter(([k]) => usados.has(k)))

  return {
    versao,
    build,
    importado: true,
    importadoEm: new Date().toISOString(),
    fonte: 'Docs oficial do Satisfactory (CommunityResources/Docs), en-US e pt-BR, lido da pasta do jogo pelo FactoryPlan.',
    itens: sortKeys(itens),
    receitas: sortKeys(receitas),
    maquinas: sortKeys(maquinas),
    extratores,
    geradores
  }
}
