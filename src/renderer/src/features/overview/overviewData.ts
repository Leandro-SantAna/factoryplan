// Dados da Visão geral, calculados a partir dos blueprints do workspace (nada é salvo).
//
// Uma linha = um produto que um blueprint entrega (pelos cards "Envia") ou deixa sobrando:
// - Enviado: o que chega aos "Envia" pela cascata do blueprint de origem.
// - Parado na origem: o que as máquinas e minas produzem e ninguém absorve (não é enviado).
// - Produzido = enviado + parado na origem. A tela mostra Produzido, Enviado, De trem e Sobra.
// - Consumido: no destino, o que o "Recebe" pareado repassa aos cards de lá. "Envia" sem destino
//   (fora dos blueprints) conta como entregue.
// - Sobra no destino: o que chega ao "Recebe" e ninguém usa.
// - Em falta: o "Envia" pede mais do que o blueprint consegue mandar.
// O que entra por um "Recebe" sem origem (vem de fora) aparece no grupo "Fora dos blueprints".
import type * as Y from 'yjs'
import { calcBlueprint, type BlueprintCalc } from '../../editor/calc'
import { connectionProducts, readBlueprints, readCard, readCards, type Blueprint } from '../../editor/model'
import { readTrains, type Train } from '../../editor/rail'

/** Destino (ou origem) que não é um blueprint: fora dos blueprints. */
export const FORA = 'fora'

export type OvStatus = 'ok' | 'sobra' | 'falta'
export type OvRow = {
  key: string
  /** Blueprint que produz (FORA = entra de fora, por um "Recebe" sem origem). */
  from: string
  itemId: string
  prod: number
  sent: number
  /** Parado na origem: produzido e não enviado nem usado. */
  origin: number
  /** Enviado para cada destino (blueprint ou FORA). */
  sentTo: Record<string, number>
  /** Quanto vai de trem, por trem. */
  trains: Record<string, number>
  train: number
  /** Consumido em cada destino (blueprint ou FORA). */
  cons: Record<string, number>
  consumed: number
  /** Sobra no destino, por destino. */
  destSurplus: Record<string, number>
  surplus: number
  /** Quanto falta para o combinado nos "Envia". */
  short: number
  status: OvStatus
}

export type Overview = {
  rows: OvRow[]
  blueprints: Blueprint[]
  trains: Record<string, Train>
  /** Destinos que recebem algo, na ordem da lista de blueprints (FORA por último). */
  consumers: string[]
}

const EPS = 0.01
const add = (rec: Record<string, number>, k: string, v: number) => {
  if (v > 1e-6) rec[k] = (rec[k] ?? 0) + v
}

export function buildOverview(doc: Y.Doc): Overview {
  const blueprints = readBlueprints(doc)
  const trains = Object.fromEntries(readTrains(doc).map((t) => [t.id, t]))
  const calcs = new Map<string, BlueprintCalc>()
  const calcOf = (bpId: string) => {
    if (!calcs.has(bpId)) calcs.set(bpId, calcBlueprint(doc, bpId))
    return calcs.get(bpId)!
  }
  const rows = new Map<string, OvRow>()
  const rowOf = (from: string, itemId: string) => {
    const key = `${from}|${itemId}`
    let r = rows.get(key)
    if (!r) {
      r = { key, from, itemId, prod: 0, sent: 0, origin: 0, sentTo: {}, trains: {}, train: 0, cons: {}, consumed: 0, destSurplus: {}, surplus: 0, short: 0, status: 'ok' }
      rows.set(key, r)
    }
    return r
  }

  for (const bp of blueprints) {
    const calc = calcOf(bp.id)
    for (const card of readCards(doc, bp.id)) {
      const cc = calc.cards[card.id]
      if (!cc) continue
      if (card.kind !== 'conexao') {
        // Parado na origem: saída de máquina/mina/gerador que ninguém absorve.
        for (const [it, p] of Object.entries(cc.outs)) if (p.surplus > EPS) rowOf(bp.id, it).origin += p.surplus
        continue
      }
      if (card.dir === 'envia') {
        const pair = readCard(doc, card.pairId)
        const dest = card.peerBlueprintId && pair ? card.peerBlueprintId : FORA
        const there = pair ? calcOf(pair.blueprintId).cards[pair.id] : null
        for (const p of card.products) {
          const r = rowOf(bp.id, p.itemId)
          const pin = cc.ins[p.itemId]
          const sent = pin?.amount ?? 0
          r.sent += sent
          r.short += pin?.short ?? 0
          add(r.sentTo, dest, sent)
          if (card.transport.mode === 'trem' && card.transport.trainId) add(r.trains, card.transport.trainId, sent)
          if (dest === FORA) add(r.cons, FORA, sent)
          else {
            const out = there?.outs[p.itemId]
            add(r.cons, dest, out?.delivered ?? 0)
            add(r.destSurplus, dest, out?.surplus ?? 0)
          }
        }
      } else if (!readCard(doc, card.pairId)) {
        // "Recebe" sem origem: entra de fora dos blueprints.
        for (const p of connectionProducts(doc, card)) {
          const out = cc.outs[p.itemId]
          if (!out) continue
          const r = rowOf(FORA, p.itemId)
          r.sent += out.amount
          add(r.sentTo, bp.id, out.amount)
          add(r.cons, bp.id, out.delivered)
          add(r.destSurplus, bp.id, out.surplus)
        }
      }
    }
  }

  const list = [...rows.values()]
    .map((r) => {
      const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)
      const consumed = sum(r.cons)
      const surplus = r.origin + sum(r.destSurplus)
      const status: OvStatus = r.short > EPS ? 'falta' : surplus > EPS ? 'sobra' : 'ok'
      return { ...r, prod: r.sent + r.origin, train: sum(r.trains), consumed, surplus, status }
    })
    .filter((r) => r.prod > EPS || r.short > EPS || r.consumed > EPS)

  const order = new Map(blueprints.map((b, i) => [b.id, i]))
  const used = new Set(list.flatMap((r) => Object.keys(r.sentTo)))
  const consumers = [...used].sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9))
  return { rows: list, blueprints, trains, consumers }
}
