// Planejador de produção — o cálculo do "Gerar" (programação linear, sem IA).
//
// Para cada item do jogo, uma equação de balanço:
//   (o que as receitas produzem) − (o que as receitas consomem) + (extração) + (o que vem de fora) ≥ pedido
// As incógnitas são quantas máquinas (a 100%) rodam cada receita liberada, quanto de cada recurso
// bruto é extraído e quanto de cada item marcado "de fora" chega. O solver acha a combinação que
// minimiza o critério escolhido (menos recursos, menos máquinas ou menos energia).
import solver from 'javascript-lp-solver'
import { buildings, recipes } from '../game'
import { t } from '../i18n'
import { hasRequest, powerNeeds, rawResources, usableAlts, type PlanState } from './planner'

export type SolveResult =
  | { ok: true; machines: { recipeId: string; count: number }[]; raws: { itemId: string; rate: number }[]; imports: { itemId: string; rate: number }[] }
  | { ok: false; reason: string }

const EPS = 1e-6

/**
 * Peso de cada recurso bruto em "menos recursos", pela raridade no mapa: quanto existe no mundo
 * inteiro (por minuto, todos os nós com a melhor mineradora). Ferro (o mais abundante) pesa 1;
 * urânio, por exemplo, pesa ~44. Assim o planejador evita gastar recurso raro para economizar
 * um comum. Água é praticamente ilimitada.
 */
const WORLD: Record<string, number> = {
  Desc_OreIron_C: 92100,
  Desc_Stone_C: 69300,
  Desc_Coal_C: 42300,
  Desc_OreCopper_C: 36900,
  Desc_OreGold_C: 15000,
  Desc_RawQuartz_C: 13500,
  Desc_LiquidOil_C: 12600,
  Desc_OreBauxite_C: 12300,
  Desc_NitrogenGas_C: 12000,
  Desc_Sulfur_C: 10800,
  Desc_SAM_C: 10200,
  Desc_OreUranium_C: 2100
}
const rawWeight = (itemId: string) => (itemId === 'Desc_Water_C' ? 0.01 : 92100 / (WORLD[itemId] ?? 10000))

export function solvePlan(plan: PlanState): SolveResult {
  if (!hasRequest(plan)) return { ok: false, reason: t('Adicione pelo menos um produto ou energia na etapa 1.') }
  const external = new Set(plan.external)
  // Liberadas no jogo, menos as que você tirou deste planejamento.
  const alts = new Set(usableAlts(plan))
  const constraints: Record<string, { min: number }> = {}
  const variables: Record<string, Record<string, number>> = {}
  const touch = (item: string) => (constraints[`i:${item}`] ??= { min: 0 })

  // Receitas liberadas: as normais e as alternativas marcadas.
  for (const r of Object.values(recipes)) {
    if (r.alternate && !alts.has(r.id)) continue
    // Conversor (um recurso vira outro): só se permitido.
    if (r.building === 'Desc_Converter_C' && !plan.allowConverter) continue
    const power = buildings[r.building]?.power ?? 0
    const cost = plan.goal === 'maquinas' ? 1 : plan.goal === 'energia' ? Math.max(power, 0.1) : 0.001
    const v: Record<string, number> = { cost }
    for (const o of r.outs) {
      touch(o.item)
      v[`i:${o.item}`] = (v[`i:${o.item}`] ?? 0) + o.perMin
    }
    for (const i of r.ins) {
      touch(i.item)
      v[`i:${i.item}`] = (v[`i:${i.item}`] ?? 0) - i.perMin
    }
    variables[`r:${r.id}`] = v
  }
  // Recursos brutos: extraídos do mapa (custam, em "menos recursos").
  const blocked = new Set(plan.blockedRaws)
  for (const item of rawResources) {
    touch(item)
    // Recurso que você não quer usar: sem extração (só se vier de fora).
    if (blocked.has(item)) continue
    const w = plan.goal === 'recursos' ? rawWeight(item) : 0.0001 * rawWeight(item)
    variables[`x:${item}`] = { cost: w, [`i:${item}`]: 1 }
  }
  // O que vem de fora: chega pronto, sem custo.
  for (const item of external) {
    touch(item)
    variables[`e:${item}`] = { cost: 0, [`i:${item}`]: 1 }
  }
  // O pedido.
  for (const g of plan.goals) touch(g.itemId).min += g.rate
  // Energia: o combustível e a água que os geradores consomem entram como pedido.
  for (const n of powerNeeds(plan.power)) touch(n.itemId).min += n.rate

  const res = solver.Solve({ optimize: 'cost', opType: 'min', constraints, variables }) as Record<string, number | boolean>
  if (!res.feasible) return { ok: false, reason: t('Não há como produzir isso com o que está liberado (tente liberar recursos, alternativas ou o Conversor, ou marcar itens como “de fora”).') }

  const machines: { recipeId: string; count: number }[] = []
  const raws: { itemId: string; rate: number }[] = []
  const imports: { itemId: string; rate: number }[] = []
  for (const [k, v] of Object.entries(res)) {
    if (typeof v !== 'number' || v < EPS) continue
    if (k.startsWith('r:')) machines.push({ recipeId: k.slice(2), count: v })
    else if (k.startsWith('x:')) raws.push({ itemId: k.slice(2), rate: v })
    else if (k.startsWith('e:')) imports.push({ itemId: k.slice(2), rate: v })
  }
  return { ok: true, machines, raws, imports }
}
