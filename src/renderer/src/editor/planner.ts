import { create } from 'zustand'
import type * as Y from 'yjs'
import { extractors, generators, isLiquid, onGameDataChange, purityFactor, recipes } from '../game'
import type { Purity } from './model'

// Estado do planejador de produção, por blueprint. Fica guardado enquanto o app está aberto
// (fechar e reabrir o painel, trocar de blueprint e voltar: continua preenchido). "Reiniciar" limpa.

export type PlanRow = { itemId: string; rate: number }
/** Pedido de energia: quantos MW, com qual gerador e qual combustível. */
export type PowerRow = { generatorId: string; fuelId: string; mw: number }
export type PlanGoal = 'recursos' | 'maquinas' | 'energia'
export type MinerLevel = 1 | 2 | 3

export type PlanState = {
  /** O que produzir, com a quantidade por minuto. */
  goals: PlanRow[]
  /** Energia a produzir (alternativa ou junto com os itens): os geradores e o que os alimenta. */
  power: PowerRow[]
  /** Itens marcados como "vem de fora" (de outro blueprint ou de trem): não são produzidos aqui. */
  external: string[]
  /** Mineradora disponível no seu nível do jogo (v.1, v.2 ou v.3). */
  miner: MinerLevel
  /** Nós de cada minério que você tem disponíveis, por pureza (ex.: 3 impuros e 1 normal). */
  nodes: Record<string, NodeCount>
  /** Receitas alternativas liberadas (as normais estão sempre liberadas). */
  alts: string[]
  /** Liberadas que NÃO entram neste planejamento (por blueprint; por padrão usa todas as liberadas). */
  skipAlts: string[]
  goal: PlanGoal
  /** Permite receitas do Conversor (transformar um recurso em outro, ex.: enxofre + MAE → calcário). */
  allowConverter: boolean
  /** Recursos brutos que não quer usar (o planejador nunca usa). */
  blockedRaws: string[]
}

export type NodeCount = Record<Purity, number>
export const noNodes = (): NodeCount => ({ impuro: 0, normal: 0, puro: 0 })

export const emptyPlan = (): PlanState => ({ goals: [], power: [], external: [], miner: 1, nodes: {}, alts: [], skipAlts: [], goal: 'recursos', allowConverter: false, blockedRaws: [] })

/**
 * Configurações que valem para o WORKSPACE inteiro (todos os blueprints e planejamentos), salvas no
 * documento: as receitas alternativas liberadas (progresso no jogo) e as do Priorizar. Num
 * workspace compartilhado, valem para o grupo. O "Reiniciar" do planejador não mexe nelas.
 */
export const SHARED_KEYS = ['alts', 'goal', 'allowConverter', 'blockedRaws'] as const
export type SharedPlan = Pick<PlanState, (typeof SHARED_KEYS)[number]>

export function readSharedPlan(doc: Y.Doc): SharedPlan {
  const raw = (doc.getMap('settings').get('planner') ?? {}) as Partial<SharedPlan>
  const d = emptyPlan()
  return {
    alts: Array.isArray(raw.alts) ? raw.alts : d.alts,
    goal: raw.goal === 'maquinas' || raw.goal === 'energia' || raw.goal === 'recursos' ? raw.goal : d.goal,
    allowConverter: typeof raw.allowConverter === 'boolean' ? raw.allowConverter : d.allowConverter,
    blockedRaws: Array.isArray(raw.blockedRaws) ? raw.blockedRaws : d.blockedRaws
  }
}

export function writeSharedPlan(doc: Y.Doc, patch: Partial<SharedPlan>): void {
  doc.getMap('settings').set('planner', { ...readSharedPlan(doc), ...patch })
}

/** Alternativas que o solver pode usar neste planejamento: as liberadas, menos as desmarcadas aqui. */
export const usableAlts = (plan: PlanState): string[] => plan.alts.filter((id) => !plan.skipAlts.includes(id))

/** Quanto um nó entrega por minuto com a mineradora (v.1, v.2, v.3) e a pureza, a 100% de clock. */
export function nodeRate(miner: MinerLevel, purity: Purity): number {
  const x = extractors[`Desc_MinerMk${miner}_C`]
  return (x?.perMinNormal ?? 0) * purityFactor[purity]
}

/** Total por minuto que os nós disponíveis entregam. */
export const nodesTotal = (miner: MinerLevel, n: NodeCount) => (Object.keys(n) as Purity[]).reduce((t, p) => t + n[p] * nodeRate(miner, p), 0)

/** Tem algo pedido (itens ou energia). */
export const hasRequest = (plan: PlanState) => plan.goals.length > 0 || plan.power.some((p) => p.mw > 0)

/** Geradores (a 100%) para entregar os MW pedidos. */
export const generatorCount = (p: PowerRow) => p.mw / (generators[p.generatorId]?.power || 1)

/** O que os geradores consomem por minuto: combustível e água. */
export function powerNeeds(power: PowerRow[]): { itemId: string; rate: number }[] {
  const m = new Map<string, number>()
  for (const p of power) {
    const g = generators[p.generatorId]
    if (!g || p.mw <= 0) continue
    const n = generatorCount(p)
    m.set(p.fuelId, (m.get(p.fuelId) ?? 0) + n * (g.fuelPerMin[p.fuelId] ?? 0))
    if (g.needsWater) m.set('Desc_Water_C', (m.get('Desc_Water_C') ?? 0) + n * g.waterPerMin)
  }
  return [...m].filter(([, rate]) => rate > 0).map(([itemId, rate]) => ({ itemId, rate }))
}

/** Combustíveis que a linha consegue fazer (alguma receita produz ou é recurso bruto). */
export function usableFuels(generatorId: string): string[] {
  const g = generators[generatorId]
  if (!g) return []
  return g.fuels.filter((f) => rawResources.has(f) || Object.values(recipes).some((r) => r.outs.some((o) => o.item === f)))
}

/** Blueprint do documento temporário da prévia. */
export const PREVIEW_BP = 'previa'

/**
 * Prévia aberta: o esquema gerado num DOCUMENTO TEMPORÁRIO (separado do workspace), com histórico
 * próprio. Dá para editar à vontade; só vai para o blueprint ao inserir.
 */
export type PlanSession = { bpId: string; doc: Y.Doc; history: Y.UndoManager; title: string }

export const usePlanner = create<{
  plans: Record<string, PlanState>
  session: PlanSession | null
  set: (bpId: string, patch: Partial<PlanState>) => void
  reset: (bpId: string) => void
  setSession: (s: PlanSession | null) => void
}>((set) => ({
  plans: {},
  session: null,
  setSession: (session) =>
    set((s) => {
      // A sessão anterior (se houver) é descartada: o documento temporário some.
      if (s.session && s.session !== session) {
        s.session.history.destroy()
        s.session.doc.destroy()
      }
      // Só em desenvolvimento: acesso à prévia pelo console, para testes.
      if (import.meta.env.DEV) (window as unknown as { __previa: unknown }).__previa = session
      return { session }
    }),
  set: (bpId, patch) => set((s) => ({ plans: { ...s.plans, [bpId]: { ...(s.plans[bpId] ?? emptyPlan()), ...patch } } })),
  reset: (bpId) =>
    set((s) => {
      const plans = { ...s.plans }
      delete plans[bpId]
      return { plans }
    })
}))

/** Recursos brutos: o que os extratores tiram do mapa (minérios, água, petróleo…). */
export const rawResources = new Set<string>()
/** Recursos que saem com mineradora (v.1, v.2, v.3): os minérios. */
export const minedResources = new Set<string>()
onGameDataChange(() => {
  rawResources.clear()
  for (const x of Object.values(extractors)) x.resources.forEach((r) => rawResources.add(r))
  minedResources.clear()
  for (const r of extractors['Desc_MinerMk1_C']?.resources ?? []) minedResources.add(r)
})

/** Receita "padrão" de um item: a normal cujo produto principal é ele (sem alternativas). */
function defaultRecipe(itemId: string) {
  const all = Object.values(recipes)
  return (
    all.find((r) => !r.alternate && r.outs[0]?.item === itemId) ??
    all.find((r) => !r.alternate && r.outs.some((o) => o.item === itemId)) ??
    null
  )
}

export type Need = { itemId: string; rate: number; raw: boolean }

/**
 * PRÉVIA do que a linha precisa (intermediários e recursos brutos), seguindo só as receitas
 * normais, para a pessoa marcar o que vem de fora. O cálculo de verdade (solver, alternativas e
 * prioridade) vem no "Gerar". O que foi marcado como externo não é aberto em ingredientes.
 */
export function previewNeeds(goals: PlanRow[], external: string[]): Need[] {
  const total = new Map<string, number>()
  const ext = new Set(external)
  const visit = (itemId: string, rate: number, depth: number) => {
    if (depth > 0) total.set(itemId, (total.get(itemId) ?? 0) + rate)
    if (depth > 12 || rawResources.has(itemId) || (depth > 0 && ext.has(itemId))) return
    const r = defaultRecipe(itemId)
    if (!r) return
    const out = r.outs.find((o) => o.item === itemId)!
    const machines = rate / out.perMin
    for (const i of r.ins) visit(i.item, i.perMin * machines, depth + 1)
  }
  for (const g of goals) visit(g.itemId, g.rate, 0)
  return [...total]
    .map(([itemId, rate]) => ({ itemId, rate, raw: rawResources.has(itemId) }))
    .sort((a, b) => Number(a.raw) - Number(b.raw) || b.rate - a.rate)
}

export const rateUnit = (id: string) => (isLiquid(id) ? 'm³/min' : '/min')
