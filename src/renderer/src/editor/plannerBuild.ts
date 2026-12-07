// Planejador de produção — monta no blueprint a linha que o solver calculou: cards, fios e um
// grupo novo, numa área livre à direita do que já existe (sem mexer em nada).
//
// - Cada receita vira um card de máquina. "4,5 máquinas" viram dois cards: 4 a 100% e 1 a 50%.
// - Minérios viram cards de mina com a mineradora escolhida, usando os nós informados (os mais
//   puros primeiro); se faltar nó, entra um card de nós normais com o que falta ("a confirmar").
// - Água, petróleo e gases viram os extratores deles.
// - Energia pedida vira cards de gerador (mesma divisão das máquinas), com combustível e água.
// - O que vem de fora vira um "Recebe"; os produtos pedidos chegam a um "Envia".
// - Fios: de cada card que produz um item para cada card que consome (o cálculo em cascata divide).
// - Colunas por etapa: extração à esquerda, produto final à direita.
import type * as Y from 'yjs'
import { buildingName, extractors, generators, itemName, recipes } from '../game'
import { fmtNumber, t } from '../i18n'
import { addCard, addLink, createGroup, productsPatch, readCards, updateCard, updateGroup, type Purity } from './model'
import { generatorCount, minedResources, nodeRate, noNodes, type PlanState } from './planner'
import type { SolveResult } from './plannerSolve'

type Built = { cardId: string; outs: string[]; ins: string[]; col: number; height: number }

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d
/** Altura aproximada do card no canvas (cabeçalho + uma linha por pino), para empilhar sem sobrepor. */
const heightOf = (pins: number) => 120 + 30 * Math.max(1, pins)

/** Extrator de um recurso que não sai com mineradora (água, petróleo, gases). */
function extractorFor(itemId: string): string | null {
  if (itemId === 'Desc_Water_C') return 'Desc_WaterPump_C'
  if (extractors['Desc_OilPump_C']?.resources.includes(itemId)) return 'Desc_OilPump_C'
  return Object.values(extractors).find((x) => x.resources.includes(itemId))?.id ?? null
}

/**
 * Cria a linha no blueprint. Tudo dentro de uma transação só (o histórico registra como uma ação).
 * Devolve os cards criados e o grupo.
 */
export function buildPlan(doc: Y.Doc, bpId: string, plan: PlanState, res: Extract<SolveResult, { ok: true }>, withGroup = true): { cardIds: string[]; groupId: string | null } {
  const built: Built[] = []
  const at = { x: 0, y: 0 }
  let groupId: string | null = null

  doc.transact(() => {
    // ---------- Máquinas ----------
    for (const m of res.machines) {
      const r = recipes[m.recipeId]
      if (!r) continue
      const full = Math.floor(m.count + 1e-6)
      const frac = m.count - full
      const parts: [number, number][] = []
      if (full > 0) parts.push([full, 100])
      if (frac > 1e-4) parts.push([1, round(frac * 100)])
      for (const [count, clock] of parts) {
        const id = addCard(doc, bpId, 'maquina', r.building, at)
        updateCard(doc, id, { recipeId: r.id, count, clock })
        built.push({ cardId: id, outs: r.outs.map((o) => o.item), ins: r.ins.map((i) => i.item), col: 0, height: heightOf(r.ins.length + r.outs.length) })
      }
    }

    // ---------- Geradores (energia pedida) ----------
    for (const p of plan.power) {
      const g = generators[p.generatorId]
      if (!g || p.mw <= 0) continue
      const n = generatorCount(p)
      const full = Math.floor(n + 1e-6)
      const frac = n - full
      const parts: [number, number][] = []
      if (full > 0) parts.push([full, 100])
      if (frac > 1e-4) parts.push([1, round(frac * 100)])
      const by = g.byproduct[p.fuelId]
      const ins = [p.fuelId, ...(g.needsWater ? ['Desc_Water_C'] : [])]
      for (const [count, clock] of parts) {
        const id = addCard(doc, bpId, 'gerador', p.generatorId, at)
        updateCard(doc, id, { fuelId: p.fuelId, count, clock })
        built.push({ cardId: id, outs: by ? [by.item] : [], ins, col: 0, height: heightOf(ins.length + (by ? 1 : 0)) })
      }
    }

    // ---------- Extração ----------
    for (const raw of res.raws) {
      const mined = minedResources.has(raw.itemId)
      const building = mined ? `Desc_MinerMk${plan.miner}_C` : extractorFor(raw.itemId)
      if (!building) continue
      const addMine = (purity: Purity, count: number, rate: number, nick = '') => {
        // Clock para entregar só o necessário (as minas da última faixa podem ficar abaixo de 100%).
        const clock = round(Math.min(100, (rate / (count * (mined ? nodeRate(plan.miner, purity) : (extractors[building]?.perMinNormal ?? 1)))) * 100))
        const id = addCard(doc, bpId, 'mina', building, at)
        updateCard(doc, id, { resourceId: raw.itemId, purity, count, clock, nick })
        built.push({ cardId: id, outs: [raw.itemId], ins: [], col: 0, height: heightOf(1) })
      }
      if (!mined) {
        const per = extractors[building]?.perMinNormal ?? 1
        const count = Math.max(1, Math.ceil(raw.rate / per - 1e-6))
        addMine('normal', count, raw.rate)
        continue
      }
      // Minério: usa os nós informados, dos mais puros para os menos puros.
      let left = raw.rate
      const nodes = plan.nodes[raw.itemId] ?? noNodes()
      for (const p of ['puro', 'normal', 'impuro'] as Purity[]) {
        if (left <= 1e-6 || nodes[p] <= 0) continue
        const per = nodeRate(plan.miner, p)
        const use = Math.min(nodes[p], Math.ceil(left / per - 1e-6))
        const give = Math.min(left, use * per)
        addMine(p, use, give)
        left -= give
      }
      // Sem nós suficientes informados: nós normais com o que falta, para confirmar no jogo.
      if (left > 1e-6) {
        const per = nodeRate(plan.miner, 'normal')
        const count = Math.ceil(left / per - 1e-6)
        addMine('normal', count, left, t('{item}: nós a confirmar', { item: itemName(raw.itemId) }))
      }
    }

    // ---------- Entradas de fora (Recebe) e produtos (Envia) ----------
    for (const imp of res.imports) {
      const id = addCard(doc, bpId, 'conexao', null, at, 'recebe')
      updateCard(doc, id, { ...productsPatch([{ itemId: imp.itemId, rate: round(imp.rate, 2) }]) })
      built.push({ cardId: id, outs: [imp.itemId], ins: [], col: 0, height: heightOf(1) })
    }
    // Só energia pedida: sem Envia (a energia vai para a rede, não por esteira).
    const envia = plan.goals.length ? addCard(doc, bpId, 'conexao', null, at, 'envia') : null
    if (envia) {
      updateCard(doc, envia, productsPatch(plan.goals.map((g) => ({ itemId: g.itemId, rate: g.rate }))))
      built.push({ cardId: envia, outs: [], ins: plan.goals.map((g) => g.itemId), col: 0, height: heightOf(plan.goals.length + 1) })
    }

    // ---------- Fios ----------
    for (const to of built) {
      for (const item of to.ins) {
        for (const from of built) {
          // Não liga um card nele mesmo.
          if (from === to || !from.outs.includes(item)) continue
          addLink(doc, bpId, { cardId: from.cardId, itemId: item }, { cardId: to.cardId, itemId: item })
        }
      }
    }

    // ---------- Colunas (profundidade a partir da extração) ----------
    for (let pass = 0; pass < built.length; pass++) {
      let changed = false
      for (const b of built) {
        const deps = built.filter((o) => o !== b && o.outs.some((it) => b.ins.includes(it)))
        const col = deps.length ? Math.max(...deps.map((d) => d.col)) + 1 : 0
        if (col !== b.col && col < built.length) {
          b.col = col
          changed = true
        }
      }
      if (!changed) break
    }
    const env = built.find((b) => b.cardId === envia)
    if (env) env.col = Math.max(...built.filter((b) => b !== env).map((b) => b.col), 0) + 1

    // ---------- Posição: à direita do que já existe ----------
    const others = readCards(doc, bpId).filter((c) => !built.some((b) => b.cardId === c.id))
    const startX = others.length ? Math.max(...others.map((c) => c.pos.x)) + 420 : 0
    const startY = others.length ? Math.min(...others.map((c) => c.pos.y)) : 0
    const colY = new Map<number, number>()
    for (const b of [...built].sort((a, z) => a.col - z.col)) {
      const y = colY.get(b.col) ?? startY
      updateCard(doc, b.cardId, { pos: { x: startX + b.col * 340, y } })
      colY.set(b.col, y + b.height + 40)
    }

    // ---------- Grupo novo com tudo ----------
    if (withGroup) {
      groupId = createGroup(doc, bpId, built.map((b) => b.cardId))
      if (groupId) updateGroup(doc, groupId, { name: t('Planejador · {titulo}', { titulo: planTitle(plan) }) })
    }
  })

  return { cardIds: built.map((b) => b.cardId), groupId }
}

/** Nome curto do que foi pedido (itens e energia), para o grupo e a prévia. */
export function planTitle(plan: PlanState): string {
  const fmtMw = (n: number) => fmtNumber(n, { maximumFractionDigits: 1 })
  return [
    ...plan.goals.map((g) => itemName(g.itemId)),
    ...plan.power.filter((p) => p.mw > 0).map((p) => `${fmtMw(p.mw)} MW (${buildingName(p.generatorId)})`)
  ].join(', ')
}
