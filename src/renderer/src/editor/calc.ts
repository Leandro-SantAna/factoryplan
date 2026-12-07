// Cálculo em cascata de um blueprint (plano.md, decisão 15; checklist seção 5).
//
// - Origem: a mina e o "Recebe" entregam a sua quantidade.
// - Produção: cada máquina produz conforme o ingrediente mais escasso (eficiência).
// - Propagação: cada saída divide o que produz entre os fios dela. Fio com valor fixado leva o
//   valor fixado; o restante é dividido igualmente entre os outros destinos, e o que um destino
//   não consegue consumir vai para os outros, como no jogo.
// - Só é sobra o que ninguém absorve. A máquina não reduz a produção por falta de destino: a
//   sobra aparece no pino de saída.
//
// Nada disto é salvo: é recalculado a partir do documento sempre que algo muda.
import type * as Y from 'yjs'
import { extractors, generators, items, purityFactor, recipes, somersloopBoost } from '../game'
import { connectionProducts, readCard, readCards, readLinks, type Card, type Link } from './model'
import { fmtNumber, t } from '../i18n'

export type PinCalc = {
  /** Necessidade (entrada) ou capacidade (saída) por minuto; null = sem limite definido. */
  nominal: number | null
  /** Entrada: o que chega pelos fios. Saída: o que é produzido de fato (já com a eficiência). */
  amount: number
  /** Saída: o que os fios levam adiante. */
  delivered: number
  /** Entrada: quanto falta para a necessidade. Saída: quanto os fios fixados pedem além do que ela produz. */
  short: number
  /** Saída: o que é produzido e ninguém absorve. Entrada: o que chega além do que o card consome (excesso). */
  surplus: number
  /** Quantos fios ligados a este pino. */
  links: number
}
export type CardCalc = {
  /** Eficiência da máquina (0 a 1), limitada pelo ingrediente mais escasso. null = não se aplica. */
  eff: number | null
  ins: Record<string, PinCalc>
  outs: Record<string, PinCalc>
}
export type BlueprintCalc = { cards: Record<string, CardCalc>; links: Record<string, number> }

const EPS = 1e-6
const key = (cardId: string, itemId: string) => `${cardId}|${itemId}`

/** Necessidade nominal por minuto de cada entrada; null = absorve tudo o que chegar. */
function needs(card: Card): Record<string, number | null> {
  const k = card.count * (card.clock / 100)
  if (card.kind === 'maquina' && card.recipeId && recipes[card.recipeId]) return Object.fromEntries(recipes[card.recipeId].ins.map((a) => [a.item, a.perMin * k]))
  // Gerador: combustível e água que consome no clock definido (escala junto com a energia).
  if (card.kind === 'gerador' && card.buildingId && card.fuelId) {
    const g = generators[card.buildingId]
    if (!g) return {}
    const out: Record<string, number | null> = { [card.fuelId]: (g.fuelPerMin[card.fuelId] ?? 0) * k }
    if (g.needsWater) out['Desc_Water_C'] = g.waterPerMin * k
    return out
  }
  if (card.kind === 'conexao' && card.dir === 'envia') return Object.fromEntries(card.products.map((p) => [p.itemId, p.rate]))
  return {}
}

/** Capacidade nominal por minuto de cada saída. */
function capacities(doc: Y.Doc, card: Card, depth: number): Record<string, number | null> {
  const k = card.count * (card.clock / 100)
  if (card.kind === 'maquina' && card.recipeId && recipes[card.recipeId]) {
    // Somersloops aumentam só as saídas.
    const boost = somersloopBoost(card.buildingId, card.somersloops)
    return Object.fromEntries(recipes[card.recipeId].outs.map((a) => [a.item, a.perMin * k * boost]))
  }
  if (card.kind === 'gerador' && card.buildingId && card.fuelId) {
    const by = generators[card.buildingId]?.byproduct[card.fuelId]
    return by ? { [by.item]: by.perMin * k } : {}
  }
  if (card.kind === 'mina' && card.buildingId && card.resourceId) {
    const x = extractors[card.buildingId]
    return x ? { [card.resourceId]: x.perMinNormal * (x.usesPurity ? purityFactor[card.purity] : 1) * k } : {}
  }
  if (card.kind === 'conexao' && card.dir === 'recebe') {
    const pair = readCard(doc, card.pairId)
    const products = connectionProducts(doc, card)
    if (!pair) return Object.fromEntries(products.map((p) => [p.itemId, p.rate]))
    // Com par: a quantidade combinada no "Envia"; sem ela, o que chega ao "Envia" pela cascata do outro blueprint.
    const other = products.some((p) => p.rate === null) && depth <= 6 ? calcBlueprint(doc, pair.blueprintId, depth + 1) : null
    return Object.fromEntries(products.map((p) => [p.itemId, p.rate !== null ? p.rate : other ? (other.cards[pair.id]?.ins[p.itemId]?.amount ?? 0) : null]))
  }
  return {}
}

/** Ordem de cálculo: das origens para os destinos (os ciclos ficam por último, da esquerda para a direita). */
function order(cards: Card[], links: Link[]): Card[] {
  const indeg = new Map(cards.map((c) => [c.id, 0]))
  for (const l of links) if (indeg.has(l.to.cardId) && l.from.cardId !== l.to.cardId) indeg.set(l.to.cardId, indeg.get(l.to.cardId)! + 1)
  const byX = [...cards].sort((a, b) => a.pos.x - b.pos.x || a.pos.y - b.pos.y)
  const out: Card[] = []
  const done = new Set<string>()
  while (out.length < cards.length) {
    const next = byX.find((c) => !done.has(c.id) && indeg.get(c.id) === 0) ?? byX.find((c) => !done.has(c.id))!
    done.add(next.id)
    out.push(next)
    for (const l of links) if (l.from.cardId === next.id && !done.has(l.to.cardId)) indeg.set(l.to.cardId, indeg.get(l.to.cardId)! - 1)
  }
  return out
}

export function calcBlueprint(doc: Y.Doc, blueprintId: string, depth = 0): BlueprintCalc {
  const cards = readCards(doc, blueprintId)
  const links = readLinks(doc, blueprintId)
  const byId = new Map(cards.map((c) => [c.id, c]))
  const seq = order(cards, links)
  const pos = new Map(seq.map((c, i) => [c.id, i]))
  const need = new Map(cards.map((c) => [c.id, needs(c)]))
  const cap = new Map(cards.map((c) => [c.id, capacities(doc, c, depth)]))
  const outLinks = new Map<string, Link[]>()
  for (const l of links) if (byId.has(l.from.cardId) && byId.has(l.to.cardId)) (outLinks.get(key(l.from.cardId, l.from.itemId)) ?? outLinks.set(key(l.from.cardId, l.from.itemId), []).get(key(l.from.cardId, l.from.itemId))!).push(l)

  // Fração atendida de cada entrada (recebido ÷ necessidade), da passada anterior.
  let ratio = new Map<string, number>()
  // Demanda por item de um armazém de passagem (o que os destinos dele pedem), da passada anterior.
  let passDemand = new Map<string, number>()
  let flows = new Map<string, number>()
  let recv = new Map<string, number>()
  let eff = new Map<string, number>()

  /** Quanto uma entrada ainda consome, considerando o limite imposto pelas outras entradas do card. */
  const demandOf = (card: Card, item: string): number => {
    if (card.kind === 'armazem') return card.mode === 'passagem' ? (passDemand.get(key(card.id, item)) ?? Infinity) : Infinity
    const n = need.get(card.id)![item]
    if (n === undefined) return 0
    if (n === null) return Infinity
    let others = 1
    for (const it of Object.keys(need.get(card.id)!)) if (it !== item) others = Math.min(others, ratio.get(key(card.id, it)) ?? 1)
    return n * others
  }

  for (let pass = 0; pass < 40; pass++) {
    const nextFlows = new Map<string, number>()
    const nextRecv = new Map<string, number>()
    const nextEff = new Map<string, number>()
    // Fios que voltam (ciclos) usam o valor da passada anterior.
    for (const l of links) {
      if ((pos.get(l.from.cardId) ?? 0) >= (pos.get(l.to.cardId) ?? 0)) {
        const k = key(l.to.cardId, l.to.itemId)
        nextRecv.set(k, (nextRecv.get(k) ?? 0) + (flows.get(l.id) ?? 0))
      }
    }
    for (const card of seq) {
      // Eficiência: o ingrediente mais escasso.
      let e = 1
      const n = need.get(card.id)!
      if (card.kind === 'maquina' || card.kind === 'gerador') {
        for (const [it, v] of Object.entries(n)) if (v && v > EPS) e = Math.min(e, (nextRecv.get(key(card.id, it)) ?? 0) / v)
        if (card.kind === 'maquina' ? !card.recipeId : !card.fuelId) e = 0
      }
      nextEff.set(card.id, e)

      // O que cada saída tem para entregar.
      const supply = new Map<string, number>()
      if (card.kind === 'armazem' && card.mode === 'passagem') {
        for (const [k, ls] of outLinks) if (k.startsWith(card.id + '|')) for (const l of ls) supply.set(l.from.itemId, nextRecv.get(key(card.id, l.from.itemId)) ?? 0)
      } else {
        for (const [it, v] of Object.entries(cap.get(card.id)!)) supply.set(it, v === null ? Infinity : card.kind === 'maquina' || card.kind === 'gerador' ? v * e : v)
      }

      for (const [item, total] of supply) {
        const ls = outLinks.get(key(card.id, item)) ?? []
        let left = total
        const auto: { l: Link; room: number }[] = []
        for (const l of ls) {
          const target = byId.get(l.to.cardId)!
          const room = Math.max(0, demandOf(target, l.to.itemId) - (nextRecv.get(key(l.to.cardId, l.to.itemId)) ?? 0))
          // Fio fixado leva sempre o valor fixado (é o planejado). Se a saída não dá conta de
          // todos os fios fixados, o card que envia mostra o aviso (short na saída).
          if (l.manualRate !== null) {
            nextFlows.set(l.id, l.manualRate)
            left -= l.manualRate
          } else auto.push({ l, room })
        }
        left = Math.max(0, left)
        // Divisão igual entre os destinos; o que um não consome vai para os outros.
        let active = auto
        while (active.length && left > EPS) {
          const share = left / active.length
          const small = active.filter((a) => a.room <= share)
          if (!small.length || share === Infinity) {
            for (const a of active) {
              const f = Number.isFinite(share) ? share : Number.isFinite(a.room) ? a.room : 0
              nextFlows.set(a.l.id, (nextFlows.get(a.l.id) ?? 0) + f)
            }
            left = Number.isFinite(share) ? 0 : left
            break
          }
          for (const a of small) {
            nextFlows.set(a.l.id, (nextFlows.get(a.l.id) ?? 0) + a.room)
            left -= a.room
          }
          active = active.filter((a) => a.room > share)
        }
        for (const a of auto) if (!nextFlows.has(a.l.id)) nextFlows.set(a.l.id, 0)
        for (const l of ls) {
          if ((pos.get(l.from.cardId) ?? 0) >= (pos.get(l.to.cardId) ?? 0)) continue
          const k = key(l.to.cardId, l.to.itemId)
          nextRecv.set(k, (nextRecv.get(k) ?? 0) + (nextFlows.get(l.id) ?? 0))
        }
      }
    }

    // Prepara a próxima passada e para quando nada muda.
    const nextRatio = new Map<string, number>()
    for (const card of cards) for (const [it, v] of Object.entries(need.get(card.id)!)) if (v && v > EPS) nextRatio.set(key(card.id, it), Math.min(1, (nextRecv.get(key(card.id, it)) ?? 0) / v))
    const nextPass = new Map<string, number>()
    for (const l of links) {
      const src = byId.get(l.from.cardId)
      if (src?.kind !== 'armazem' || src.mode !== 'passagem') continue
      const t = byId.get(l.to.cardId)
      if (!t) continue
      const k = key(src.id, l.from.itemId)
      nextPass.set(k, (nextPass.get(k) ?? 0) + demandOf(t, l.to.itemId))
    }
    let diff = 0
    for (const [id, f] of nextFlows) diff = Math.max(diff, Math.abs(f - (flows.get(id) ?? 0)))
    flows = nextFlows
    recv = nextRecv
    eff = nextEff
    ratio = nextRatio
    passDemand = nextPass
    if (pass > 0 && diff < EPS) break
  }

  // Resultado por card e por pino: primeiro as saídas (sobras), depois as entradas.
  const result: BlueprintCalc = { cards: {}, links: Object.fromEntries(flows) }
  for (const card of cards) {
    const e = eff.get(card.id) ?? 1
    const cc: CardCalc = { eff: (card.kind === 'maquina' && card.recipeId) || (card.kind === 'gerador' && card.fuelId) ? e : null, ins: {}, outs: {} }
    const outItems = card.kind === 'armazem' ? [...new Set(links.filter((l) => l.from.cardId === card.id).map((l) => l.from.itemId))] : Object.keys(cap.get(card.id)!)
    for (const it of outItems) {
      const nominal = card.kind === 'armazem' ? null : (cap.get(card.id)![it] ?? null)
      const ls = outLinks.get(key(card.id, it)) ?? []
      const delivered = ls.reduce((s, l) => s + (flows.get(l.id) ?? 0), 0)
      const amount = card.kind === 'armazem' ? (recv.get(key(card.id, it)) ?? 0) : nominal === null ? delivered : card.kind === 'maquina' || card.kind === 'gerador' ? nominal * e : nominal
      // Fios fixados pedindo mais do que a saída produz: falta na saída.
      const fixed = ls.reduce((s, l) => s + (l.manualRate ?? 0), 0)
      cc.outs[it] = { nominal, amount, delivered, short: Math.max(0, fixed - amount), surplus: Math.max(0, amount - delivered), links: ls.length }
    }
    result.cards[card.id] = cc
  }
  for (const card of cards) {
    const cc = result.cards[card.id]
    const inLinks = links.filter((l) => l.to.cardId === card.id && byId.has(l.from.cardId))
    const inItems = new Set([...Object.keys(need.get(card.id)!), ...inLinks.map((l) => l.to.itemId)])
    for (const it of inItems) {
      const nominal = need.get(card.id)![it] ?? null
      const amount = recv.get(key(card.id, it)) ?? 0
      const mine = inLinks.filter((l) => l.to.itemId === it)
      // Só é falta se a origem não tem mais para dar. Se ela tem sobra (por um fio automático),
      // a entrada recebe menos porque outro insumo limita a máquina.
      const spare = mine.filter((l) => l.manualRate === null).reduce((s, l) => s + (result.cards[l.from.cardId]?.outs[l.from.itemId]?.surplus ?? 0), 0)
      const short = nominal !== null && spare < EPS * 1000 ? Math.max(0, nominal - amount) : 0
      // Excesso: chega mais do que o card consome (só acontece com fio fixado). Na máquina, o consumo
      // é a necessidade vezes a eficiência; no "Envia", a quantidade combinada.
      const uses = nominal === null ? null : card.kind === 'maquina' || card.kind === 'gerador' ? nominal * (cc.eff ?? 1) : nominal
      const excess = uses === null ? 0 : Math.max(0, amount - uses)
      cc.ins[it] = { nominal, amount, delivered: 0, short, surplus: excess, links: mine.length }
    }
  }
  return result
}

// ---------- Problemas do blueprint ----------
// Erro: falta (entrada que não recebe o que precisa), fios fixados acima do que a saída produz,
// entrada sem fio e "Recebe" que perdeu a origem. Aviso: produção em excesso (saída com sobra que
// ninguém consome) e entrada recebendo mais do que consome.
/** code: o tipo do problema, fixo (não muda com o idioma), para identificar o alerta. */
export type ProblemCode = 'origem' | 'falta' | 'semfio' | 'excesso' | 'fixados' | 'sobra'
export type Problem = { cardId: string; code: ProblemCode; severity: 'erro' | 'aviso'; title: string; detail: string; itemId?: string }

export function blueprintProblems(doc: Y.Doc, blueprintId: string, calc = calcBlueprint(doc, blueprintId)): Problem[] {
  const out: Problem[] = []
  const name = (id: string) => items[id]?.name ?? id
  const f = (n: number) => fmtNumber(Math.round(n * 100) / 100)
  for (const card of readCards(doc, blueprintId)) {
    const cc = calc.cards[card.id]
    if (card.kind === 'conexao' && card.dir === 'recebe' && !readCard(doc, card.pairId) && card.lostItemId) {
      out.push({ cardId: card.id, code: 'origem', severity: 'erro', title: t('Origem removida'), detail: t('O “Envia” de {item} que alimentava este card não existe mais.', { item: name(card.lostItemId) }) })
    }
    if (!cc) continue
    for (const [it, p] of Object.entries(cc.ins)) {
      if (p.short > 0.005) {
        out.push(
          p.links
            ? { cardId: card.id, itemId: it, code: 'falta', severity: 'erro', title: t('Falta {item}', { item: name(it) }), detail: t('Chegam {a} de {b}/min · faltam {c}', { a: f(p.amount), b: f(p.nominal ?? 0), c: f(p.short) }) }
            : { cardId: card.id, itemId: it, code: 'semfio', severity: 'erro', title: t('{item} sem fio', { item: name(it) }), detail: t('Precisa de {n}/min e nenhum fio chega nesta entrada.', { n: f(p.nominal ?? 0) }) }
        )
      } else if (p.surplus > 0.005) {
        out.push({ cardId: card.id, itemId: it, code: 'excesso', severity: 'aviso', title: t('Excesso de {item}', { item: name(it) }), detail: t('Chegam {a} de {b}/min · excesso de {c}', { a: f(p.amount), b: f(p.amount - p.surplus), c: f(p.surplus) }) })
      }
    }
    for (const [it, p] of Object.entries(cc.outs)) {
      if (p.short > 0.005) out.push({ cardId: card.id, itemId: it, code: 'fixados', severity: 'erro', title: t('Fios fixados acima da produção'), detail: t('{item}: fios pedem {a}, sai {b}/min · faltam {c}', { item: name(it), a: f(p.amount + p.short), b: f(p.amount), c: f(p.short) }) })
      else if (p.surplus > 0.005)
        out.push({
          cardId: card.id,
          itemId: it,
          code: 'sobra',
          severity: 'aviso',
          title: t('Sobra de {item}', { item: name(it) }),
          detail: p.links ? t('Produz {a}/min e os fios levam {b} · sobram {c}', { a: f(p.amount), b: f(p.delivered), c: f(p.surplus) }) : t('Produz {n}/min e nenhum fio leva adiante.', { n: f(p.surplus) })
        })
    }
  }
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'erro' ? -1 : 1))
}
