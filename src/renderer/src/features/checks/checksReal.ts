// Verificação com os dados reais do workspace: cruza os cards Envia/Recebe dos blueprints com os
// trens (rota, vagões) e as plataformas das estações. Nada é salvo: recalcula a cada alteração.
//
// Regras (uma linha por problema; o id é estável para lembrar o alerta escolhido e os ignorados):
// - semtransp: "Envia" por trem sem trem ou sem plataforma de carga/descarga (ou com eles excluídos).
// - vagao: carrega numa plataforma e descarrega em outra de número diferente (o vagão N só para na
//   plataforma N), ou a plataforma não tem vagão no trem.
// - sentido: a plataforma de origem não é de Carga, ou a de destino não é de Descarga.
// - tipo: produto líquido em vagão/plataforma de Item (ou o contrário).
// - rota: o trem não para na estação de origem ou na de destino.
// - desvio: no caminho entre a origem e o destino, uma parada descarrega o produto na mesma plataforma.
// - produto: a plataforma de origem/destino é de outro blueprint.
// - orfa: plataforma de Carga/Descarga que nenhum "Envia" usa.
// - qtd: o blueprint não consegue mandar o combinado, ou o destino precisa de mais do que chega.
// - origem: "Recebe" cujo "Envia" foi excluído.
//
// Os textos dos alertas saem no idioma escolhido (t()); os ids não dependem do idioma.
import { useMemo } from 'react'
import * as Y from 'yjs'
import { blueprintProblems, calcBlueprint, type BlueprintCalc, type Problem } from '../../editor/calc'
import { connectionProducts, isOrphan, readBlueprints, readCard, readCards, readLinks, useDoc, type Card } from '../../editor/model'
import { cargoLabel, platformItems, readStations, readTrains, type Platform, type Station, type Train } from '../../editor/rail'
import { buildingName, buildings, catalogName, catalogNamePt, GAME_DATA_VERSION, hasGameVersion, isLiquid, itemName, items, recipeIn, recipeName, recipes, versionsWith, type Recipe } from '../../game'
import { useWorkspace } from '../../workspace'
import { useUi } from '../../store'
import { currentLanguage, fmtNumber, N_, t } from '../../i18n'
import type { Campo, CardDetalhe, Destino, Parada, Problema } from './checksData'

const EPS = 0.01
const MODO_NOME = { carga: N_('Carga'), descarga: N_('Descarga'), vazia: N_('Vazia') } as const
/** Modo da plataforma em minúsculas, no meio da frase ("uma plataforma de descarga"). */
const MODO_MIN = { carga: N_('carga'), descarga: N_('descarga'), vazia: N_('vazia') } as const
const modoNome = (m: keyof typeof MODO_NOME) => t(MODO_NOME[m])
const modoMin = (m: keyof typeof MODO_MIN) => t(MODO_MIN[m])

const num = (n: number) => fmtNumber(n, { maximumFractionDigits: 2 })
const taxa = (item: string, n: number) => `${num(n)}${isLiquid(item) ? ' m³' : ''}/min`
/** "Estação · plataforma N". */
const platRot = (estacao: string, n: number) => t('{estacao} · plataforma {n}', { estacao, n })

/** Nome do card: apelido, ou máquina e receita. */
/**
 * Título do problema de blueprint em pt-BR, só para o id do alerta (os ignorados ficam salvos pelo id):
 * o mesmo de antes da tradução, e não muda ao trocar o idioma.
 */
function tituloPt(pr: Problem): string {
  const n = pr.itemId ? catalogNamePt(pr.itemId) : ''
  switch (pr.code) {
    case 'falta': return `Falta ${n}`
    case 'semfio': return `${n} sem fio`
    case 'excesso': return `Excesso de ${n}`
    case 'fixados': return 'Fios fixados acima da produção'
    case 'sobra': return `Sobra de ${n}`
    default: return 'Origem removida'
  }
}

export function cardTitle(c: Card): string {
  if (c.nick) return c.nick
  if (c.kind === 'conexao') return c.dir === 'envia' ? t('Envia') : t('Recebe')
  const r = c.kind === 'maquina' && c.recipeId ? recipes[c.recipeId] : null
  if (c.kind === 'maquina' && c.recipeId && !r) return `${buildingName(c.buildingId)} · ${recipeName(c.recipeId)}`
  return r ? `${buildingName(c.buildingId)} · ${r.name}` : buildingName(c.buildingId)
}

/** Estações por onde o trem passa saindo de `from` até chegar em `to` (inclusive); null se não chega. */
function caminho(trem: Train, from: string, to: string): string[] | null {
  const seq = trem.routeMode === 'circular' ? trem.route : [...trem.route, ...trem.route.slice(1, -1).reverse()]
  const a = seq.indexOf(from)
  if (a < 0 || from === to) return null
  const out = [from]
  for (let k = 1; k <= seq.length; k++) {
    const s = seq[(a + k) % seq.length]
    out.push(s)
    if (s === to) return out
  }
  return null
}

export function buildChecks(doc: Y.Doc): Problema[] {
  const out: Problema[] = []
  const bps = new Map(readBlueprints(doc).map((b) => [b.id, b.name]))
  const bpName = (id: string | null | undefined) => (id ? (bps.get(id) ?? t('Blueprint excluído')) : '—')
  const noBp = (id: string | null | undefined) => t('no blueprint {nome}', { nome: bpName(id) })
  const stations = readStations(doc)
  const trains = readTrains(doc)
  const platIndex = new Map<string, { st: Station; p: Platform; n: number }>()
  for (const st of stations) st.platforms.forEach((p, i) => platIndex.set(p.id, { st, p, n: i + 1 }))
  const calcs = new Map<string, BlueprintCalc>()
  const calcOf = (bpId: string) => {
    if (!calcs.has(bpId)) calcs.set(bpId, calcBlueprint(doc, bpId))
    return calcs.get(bpId)!
  }
  // Só os cards de blueprints que existem (os da lixeira não contam).
  const cards = readCards(doc).filter((c) => bps.has(c.blueprintId))
  const envias = cards.filter((c) => c.kind === 'conexao' && c.dir === 'envia')

  // Com o card, o link abre o blueprint já com ele selecionado.
  const toBp = (id: string | null, card?: string): Destino | undefined => (id && bps.has(id) ? { bp: id, card } : undefined)
  const toTrain = (trem: Train): Destino => ({ rail: { kind: 'trem', id: trem.id } })
  const toStation = (st: Station): Destino => ({ rail: { kind: 'estacao', id: st.id } })

  for (const c of envias) {
    const pair = readCard(doc, c.pairId)
    const dst = pair ? pair.blueprintId : null
    const dstNome = dst ? bpName(dst) : t('fora dos blueprints')
    // O alerta do envio é do blueprint de origem: é lá que fica o card Envia (transporte e quantidade).
    const alvosEnv: Record<string, string | null> = { [c.blueprintId]: c.id }
    for (const prod of connectionProducts(doc, c)) {
      const item = prod.itemId
      const nome = itemName(item)
      const rotulo = `${bpName(c.blueprintId)} → ${dstNome}`
      const envioOnde: [string, string, Destino?] = [t('Envio'), `${bpName(c.blueprintId)} › ${nome}`, toBp(c.blueprintId, c.id)]
      const destOnde: [string, string, Destino?][] = dst ? [[t('Destino'), bpName(dst), toBp(dst, pair?.id)]] : []

      // ---------- Quantidade ----------
      const pin = calcOf(c.blueprintId).cards[c.id]?.ins[item]
      const sent = pin?.amount ?? 0
      if (pin && pin.short > EPS) {
        out.push({
          id: `qtd-origem:${c.id}:${item}`,
          sev: 'aviso',
          tipo: 'qtd',
          alvos: alvosEnv,
          titulo: t('{nome}: {bp} manda {enviado}, mas o combinado é {combinado}', { nome, bp: bpName(c.blueprintId), enviado: taxa(item, sent), combinado: taxa(item, sent + pin.short) }),
          resumo: rotulo,
          explic: t('O card Envia de {nome} no blueprint {bp} combina {combinado}, mas o blueprint só consegue mandar {enviado}. Faltam {falta}.', { nome, bp: bpName(c.blueprintId), combinado: taxa(item, sent + pin.short), enviado: taxa(item, sent), falta: taxa(item, pin.short) }),
          ondes: [envioOnde, ...destOnde],
          cards: [{ tag: t('ENVIA'), tipo: 'envia', onde: noBp(c.blueprintId), campos: [[t('Produto'), nome], [t('Combinado'), taxa(item, sent + pin.short)], [t('Chega ao Envia'), taxa(item, sent), true]] }],
          acoes: [
            [t('Produzir mais no blueprint de origem'), t('Aumentar as máquinas (ou o clock) que alimentam o Envia.')],
            [t('Combinar menos no Envia'), t('Baixar a quantidade combinada para {q}.', { q: taxa(item, sent) })]
          ]
        })
      }
      if (pair) {
        const there = calcOf(pair.blueprintId)
        const falta = readLinks(doc, pair.blueprintId)
          .filter((l) => l.from.cardId === pair.id && l.from.itemId === item)
          .reduce((acc, l) => acc + (there.cards[l.to.cardId]?.ins[item]?.short ?? 0), 0)
        if (falta > EPS) {
          out.push({
            id: `qtd:${c.id}:${item}`,
            sev: 'erro',
            tipo: 'qtd',
            // A falta acontece no destino: o alerta é do blueprint que recebe.
            alvos: { [pair.blueprintId]: pair.id },
            titulo: t('{nome}: envia {enviado}, mas o destino espera {espera}', { nome, enviado: taxa(item, sent), espera: taxa(item, sent + falta) }),
            resumo: rotulo,
            explic: t('O blueprint {destino} consome {espera} de {nome}, mas o Envia em {origem} manda só {enviado}. Faltam {falta} no destino.', { destino: bpName(pair.blueprintId), espera: taxa(item, sent + falta), nome, origem: bpName(c.blueprintId), enviado: taxa(item, sent), falta: taxa(item, falta) }),
            ondes: [envioOnde, ...destOnde],
            cards: [
              { tag: t('ENVIA'), tipo: 'envia', onde: noBp(c.blueprintId), campos: [[t('Produto'), nome], [t('Quantidade'), taxa(item, sent), true]] },
              { tag: t('RECEBE'), tipo: 'recebe', onde: noBp(pair.blueprintId), campos: [[t('Produto'), nome], [t('Espera'), taxa(item, sent + falta), true], [t('Diferença'), `−${taxa(item, falta)}`, true]] }
            ],
            acoes: [
              [t('Aumentar o envio para {q}', { q: taxa(item, sent + falta) }), t('No card Envia do blueprint {bp}.', { bp: bpName(c.blueprintId) })],
              [t('Reduzir o consumo em {bp}', { bp: bpName(pair.blueprintId) }), t('Ajustar a quantidade ou o clock dos cards que usam {nome}.', { nome })]
            ]
          })
        }
      }

      // ---------- Transporte por trem ----------
      if (c.transport.mode !== 'trem') continue
      const tr = c.transport
      const trem = trains.find((x) => x.id === tr.trainId) ?? null
      const from = tr.fromPlatformId ? platIndex.get(tr.fromPlatformId) : undefined
      const to = tr.toPlatformId ? platIndex.get(tr.toPlatformId) : undefined
      if (!trem || !from || !to) {
        const faltando = [
          !trem && (tr.trainId ? t('o trem foi excluído') : t('sem trem')),
          !from && (tr.fromPlatformId ? t('a plataforma de carga não existe mais') : t('sem plataforma de carga')),
          !to && (tr.toPlatformId ? t('a plataforma de descarga não existe mais') : t('sem plataforma de descarga'))
        ].filter(Boolean) as string[]
        out.push({
          id: `semtransp:${c.id}:${item}`,
          sev: 'aviso',
          tipo: 'semtransp',
          alvos: alvosEnv,
          titulo: t('Envio de {nome} sem transporte', { nome }),
          resumo: rotulo,
          explic: t('O card Envia de {nome} está marcado para ir de trem, mas falta escolher: {lista}.', { nome, lista: faltando.join(', ') }),
          ondes: [envioOnde, ...destOnde, ...(trem ? [[t('Linha'), trem.name, toTrain(trem)] as [string, string, Destino]] : [])],
          cards: [{ tag: t('ENVIA'), tipo: 'envia', onde: noBp(c.blueprintId), campos: [[t('Produto'), nome], [t('Quantidade'), taxa(item, sent)], [t('Trem'), trem?.name ?? t('Não definido'), !trem], [t('Carga'), from ? platRot(from.st.name, from.n) : t('Não definida'), !from], [t('Descarga'), to ? platRot(to.st.name, to.n) : t('Não definida'), !to]] }],
          acoes: [
            [t('Escolher trem e plataformas'), t('No card Envia do blueprint {bp}.', { bp: bpName(c.blueprintId) })],
            [t('Marcar como entrega direta'), t('Para blueprints na mesma base, sem trem.')]
          ]
        })
        continue
      }

      const vagao = from.n
      const linha: [string, string, Destino?] = [t('Linha'), trem.name, toTrain(trem)]
      const envCard = (extra: [string, string, boolean?][] = []): CardDetalhe => ({
        tag: t('ENVIA'),
        tipo: 'envia',
        onde: noBp(c.blueprintId),
        campos: [[t('Produto'), nome], [t('Quantidade'), taxa(item, sent)], [t('Transporte'), t('{trem} · vagão {n}', { trem: trem.name, n: vagao })], ...extra]
      })
      const platCard = (x: { st: Station; p: Platform; n: number }, extra: [string, string, boolean?][]): CardDetalhe => ({
        tag: t('PLATAFORMA'),
        tipo: 'plat',
        onde: platRot(x.st.name, x.n),
        campos: [[t('Modo'), modoNome(x.p.mode)], [t('Tipo'), cargoLabel(x.p.type)], [t('Blueprint'), bpName(x.p.blueprintId)], ...extra]
      })
      const comVagao = `${rotulo} · ${t('{trem} · vagão {n}', { trem: trem.name, n: vagao })}`

      // Vagão: o vagão N só para na plataforma N de cada estação.
      if (from.n !== to.n) {
        out.push({
          id: `vagao:${c.id}:${item}`,
          sev: 'erro',
          tipo: 'vagao',
          alvos: alvosEnv,
          titulo: t('{nome} embarca na plataforma {a}, mas desembarca na {b}', { nome, a: from.n, b: to.n }),
          resumo: `${rotulo} · ${trem.name}`,
          explic: t('Cada vagão para sempre na plataforma do mesmo número. O {nome} embarca no vagão {a} (plataforma {a} de {origem}), então só pode descarregar na plataforma {a} de {destino}, e não na {b}.', { nome, a: from.n, origem: from.st.name, destino: to.st.name, b: to.n }),
          ondes: [envioOnde, linha, [t('Carga'), platRot(from.st.name, from.n), toStation(from.st)], [t('Descarga'), platRot(to.st.name, to.n), toStation(to.st)]],
          cards: [envCard([[t('Carga'), platRot(from.st.name, from.n)], [t('Descarga'), platRot(to.st.name, to.n), true]])],
          acoes: [
            [t('Descarregar na plataforma {n} de {estacao}', { n: from.n, estacao: to.st.name }), t('Trocar a plataforma de descarga no card Envia.')],
            [t('Carregar na plataforma {n} de {estacao}', { n: to.n, estacao: from.st.name }), t('Trocar a plataforma de carga no card Envia.')]
          ]
        })
        continue
      }
      if (vagao > trem.wagons.length) {
        const nv = trem.wagons.length
        out.push({
          id: `vagao-falta:${c.id}:${item}`,
          sev: 'erro',
          tipo: 'vagao',
          alvos: alvosEnv,
          titulo: t('O trem {trem} não tem vagão {n}', { trem: trem.name, n: vagao }),
          resumo: `${rotulo} · ${trem.name}`,
          explic:
            nv === 1
              ? t('O {nome} usa a plataforma {n}, mas o trem {trem} tem {v} vagão. Nenhum vagão para nessa plataforma.', { nome, n: vagao, trem: trem.name, v: nv })
              : t('O {nome} usa a plataforma {n}, mas o trem {trem} tem {v} vagões. Nenhum vagão para nessa plataforma.', { nome, n: vagao, trem: trem.name, v: nv }),
          ondes: [envioOnde, linha],
          cards: [envCard([[t('Vagões do trem'), String(nv), true]])],
          acoes: [[t('Acrescentar vagões ao trem {trem}', { trem: trem.name }), t('Até ter {n} vagões.', { n: vagao })], [t('Usar uma plataforma com vagão'), t('Trocar as plataformas no card Envia.')]]
        })
        continue
      }

      // Sentido: embarca em Carga, desembarca em Descarga.
      if (from.p.mode !== 'carga') {
        out.push({
          id: `sentido-origem:${c.id}:${item}`,
          sev: 'erro',
          tipo: 'sentido',
          alvos: alvosEnv,
          titulo: t('Envio de {nome} ligado a uma plataforma de {modo}', { nome, modo: modoMin(from.p.mode) }),
          resumo: `${rotulo} · ${platRot(from.st.name, from.n)}`,
          explic: t('O card Envia de {nome} usa a plataforma {n} da estação {estacao} para embarcar, mas ela está como {modo}. Nada é carregado no vagão {v}.', { nome, n: from.n, estacao: from.st.name, modo: modoNome(from.p.mode), v: vagao }),
          ondes: [envioOnde, linha, [t('Estação'), platRot(from.st.name, from.n), toStation(from.st)]],
          cards: [envCard([[t('Plataforma'), modoNome(from.p.mode), true]])],
          acoes: [[t('Trocar a plataforma {n} de {estacao} para Carga', { n: from.n, estacao: from.st.name }), t('Ela passa a embarcar o {nome} no vagão {v}.', { nome, v: vagao })], [t('Abrir a estação {estacao}', { estacao: from.st.name }), t('Revisar as plataformas.')]]
        })
      }
      if (to.p.mode !== 'descarga') {
        out.push({
          id: `sentido-destino:${c.id}:${item}`,
          sev: 'erro',
          tipo: 'sentido',
          alvos: alvosEnv,
          titulo: t('{nome} chega numa plataforma de {modo}', { nome, modo: modoMin(to.p.mode) }),
          resumo: `${rotulo} · ${platRot(to.st.name, to.n)}`,
          explic: t('O {nome} deveria desembarcar na plataforma {n} da estação {estacao}, mas ela está como {modo}. O vagão {v} passa sem descarregar.', { nome, n: to.n, estacao: to.st.name, modo: modoNome(to.p.mode), v: vagao }),
          ondes: [envioOnde, ...destOnde, linha, [t('Estação'), platRot(to.st.name, to.n), toStation(to.st)]],
          cards: [envCard(), platCard(to, [[t('Deveria ser'), t('Descarga'), true]])],
          acoes: [[t('Trocar a plataforma {n} de {estacao} para Descarga', { n: to.n, estacao: to.st.name }), t('Ela passa a descarregar o {nome}.', { nome })], [t('Abrir a estação {estacao}', { estacao: to.st.name }), t('Revisar as plataformas.')]]
        })
      }

      // Tipo de carga: líquido × item.
      const quer = isLiquid(item) ? 'liquido' : 'item'
      const errados = [
        trem.wagons[vagao - 1] !== quer && t('vagão {v} do trem {trem}', { v: vagao, trem: trem.name }),
        from.p.type !== quer && t('plataforma {n} de {estacao}', { n: from.n, estacao: from.st.name }),
        to.p.type !== quer && t('plataforma {n} de {estacao}', { n: to.n, estacao: to.st.name })
      ].filter(Boolean) as string[]
      if (errados.length) {
        const liq = quer === 'liquido'
        const outro = cargoLabel(liq ? 'item' : 'liquido')
        out.push({
          id: `tipo:${c.id}:${item}`,
          sev: 'erro',
          tipo: 'tipo',
          alvos: alvosEnv,
          titulo: liq ? t('{nome} (líquido) em carga de Item', { nome }) : t('{nome} (sólido) em carga de Líquido', { nome }),
          resumo: `${rotulo} · ${t('{trem} · vagão {n}', { trem: trem.name, n: vagao })}`,
          explic: liq
            ? errados.length === 1
              ? t('{nome} é líquido, mas {lista} é de {tipo}.', { nome, lista: errados.join(', '), tipo: outro })
              : t('{nome} é líquido, mas {lista} são de {tipo}.', { nome, lista: errados.join(', '), tipo: outro })
            : errados.length === 1
              ? t('{nome} é sólido, mas {lista} é de {tipo}.', { nome, lista: errados.join(', '), tipo: outro })
              : t('{nome} é sólido, mas {lista} são de {tipo}.', { nome, lista: errados.join(', '), tipo: outro }),
          ondes: [envioOnde, linha, [t('Vagão'), `${vagao} · ${cargoLabel(trem.wagons[vagao - 1])}`, toTrain(trem)]],
          cards: [envCard([[t('Vagão'), cargoLabel(trem.wagons[vagao - 1]), trem.wagons[vagao - 1] !== quer]]), platCard(from, [[t('Tipo certo'), cargoLabel(quer), from.p.type !== quer]]), platCard(to, [[t('Tipo certo'), cargoLabel(quer), to.p.type !== quer]])],
          acoes: [[t('Trocar para {tipo}', { tipo: cargoLabel(quer) }), t('O vagão {v} e as plataformas {v} das paradas.', { v: vagao })], [t('Usar outro vagão'), t('Um vagão de {tipo} no card Envia.', { tipo: cargoLabel(quer) })]]
        })
      }

      // Rota e paradas no caminho.
      const paradaDe = (stId: string, papel: string, st: Parada['st'], nota: string): Parada => {
        const s = stations.find((x) => x.id === stId)
        const p = s?.platforms[vagao - 1]
        return { estacao: s?.name ?? '?', papel, plat: vagao, modo: p?.mode ?? 'vazia', produto: p && p.mode !== 'vazia' ? (platformItems(doc, p).map(itemName).join(', ') || '—') : '—', bp: p?.blueprintId ? t('Blueprint {nome}', { nome: bpName(p.blueprintId) }) : t('Sem blueprint'), st, nota }
      }
      const naRota = (st: Station) => trem.route.includes(st.id)
      if (!naRota(from.st) || !naRota(to.st)) {
        const fora = [!naRota(from.st) && from.st, !naRota(to.st) && to.st].filter(Boolean) as Station[]
        const paradas = trem.route.map((s) => stations.find((x) => x.id === s)?.name ?? '?').join(', ')
        out.push({
          id: `rota:${c.id}:${item}`,
          sev: 'erro',
          tipo: 'rota',
          alvos: alvosEnv,
          titulo: fora.length === 1 ? t('O trem {trem} não passa por {a}', { trem: trem.name, a: fora[0].name }) : t('O trem {trem} não passa por {a} nem por {b}', { trem: trem.name, a: fora[0].name, b: fora[1].name }),
          resumo: comVagao,
          explic: trem.route.length
            ? t('O {nome} vai de {origem} para {destino} pelo trem {trem}, mas a rota dele só para em {paradas}.', { nome, origem: from.st.name, destino: to.st.name, trem: trem.name, paradas })
            : t('O {nome} vai de {origem} para {destino} pelo trem {trem}, mas a rota dele não tem paradas.', { nome, origem: from.st.name, destino: to.st.name, trem: trem.name }),
          ondes: [envioOnde, ...destOnde, linha],
          linhaCor: trem.color,
          rotaTitulo: trem.name,
          rotaSub: t('Paradas da linha e o que ficou de fora'),
          rota: [...trem.route.map((s) => paradaDe(s, s === from.st.id ? t('Origem do envio') : s === to.st.id ? t('Destino do envio') : t('Parada'), s === from.st.id || s === to.st.id ? 'ok' : 'neutro', '')), ...fora.map((s) => paradaDe(s.id, s === from.st ? t('Origem · fora da rota') : t('Destino · fora da rota'), 'fora', t('A linha não para aqui.')))],
          volta: false,
          cards: [envCard([[fora.includes(to.st) ? t('Destino') : t('Origem'), t('{estacao} (fora da rota)', { estacao: fora[0].name }), true]])],
          acoes: [
            [
              fora.length === 1 ? t('Adicionar {a} às paradas do trem {trem}', { a: fora[0].name, trem: trem.name }) : t('Adicionar {a} e {b} às paradas do trem {trem}', { a: fora[0].name, b: fora[1].name, trem: trem.name }),
              t('Na lista de paradas do trem.')
            ],
            [t('Mandar por outro trem'), t('Um que já passe pelas duas estações.')]
          ]
        })
        continue
      }
      const cam = caminho(trem, from.st.id, to.st.id)
      if (cam) {
        const meio = cam.slice(1, -1)
        const perde = meio.find((sid) => {
          const p = stations.find((x) => x.id === sid)?.platforms[vagao - 1]
          return p && p.mode === 'descarga' && (p.allItems || platformItems(doc, p).includes(item))
        })
        if (perde) {
          const ps = stations.find((x) => x.id === perde)!
          out.push({
            id: `desvio:${c.id}:${item}`,
            sev: 'erro',
            tipo: 'desvio',
            alvos: alvosEnv,
            titulo: t('{nome} é descarregado em {parada} antes de chegar em {destino}', { nome, parada: ps.name, destino: to.st.name }),
            resumo: comVagao,
            explic: t('O {nome} sai de {origem} pelo vagão {v} do trem {trem} com destino a {destino}. No caminho, o trem para em {parada}, e a plataforma {v} de lá descarrega {nome}. O vagão chega vazio (ou com menos) em {destino}.', { nome, origem: from.st.name, v: vagao, trem: trem.name, destino: to.st.name, parada: ps.name }),
            ondes: [envioOnde, ...destOnde, linha, [t('Estação'), platRot(ps.name, vagao), toStation(ps)]],
            linhaCor: trem.color,
            rotaTitulo: trem.name,
            rotaSub: t('Caminho do vagão {n}, na ordem das paradas', { n: vagao }),
            rota: cam.map((sid, i) =>
              i === 0
                ? paradaDe(sid, t('Origem do envio'), 'ok', t('Carrega {q} de {nome}.', { q: taxa(item, sent), nome }))
                : i === cam.length - 1
                  ? paradaDe(sid, t('Destino do envio'), 'aviso', t('O vagão chega sem o produto.'))
                  : sid === perde
                    ? paradaDe(sid, t('Parada no caminho'), 'erro', t('Descarrega o {nome} aqui.', { nome }))
                    : paradaDe(sid, t('Parada no caminho'), 'neutro', '')
            ),
            volta: trem.routeMode === 'circular',
            cards: [envCard(), platCard({ st: ps, p: ps.platforms[vagao - 1], n: vagao }, [[t('Descarrega'), nome, true]])],
            acoes: [
              [t('Deixar a plataforma {v} de {parada} como Vazia', { v: vagao, parada: ps.name }), t('O vagão {v} passa direto e descarrega só em {destino}.', { v: vagao, destino: to.st.name })],
              [t('Tirar {nome} da plataforma {v} de {parada}', { nome, v: vagao, parada: ps.name }), t('Se ela descarrega outros produtos.')],
              [t('Mudar a ordem das paradas do trem {trem}', { trem: trem.name }), t('Colocar {destino} antes de {parada}.', { destino: to.st.name, parada: ps.name })]
            ]
          })
        }
      }

      // Plataforma de outro blueprint.
      const outroBp = (x: { st: Station; p: Platform; n: number }, dono: string | null, lado: 'origem' | 'destino') => {
        if (!x.p.blueprintId || !dono || x.p.blueprintId === dono) return
        const vars = { nome, n: x.n, estacao: x.st.name, de: bpName(x.p.blueprintId), dono: bpName(dono) }
        out.push({
          id: `produto-${lado}:${c.id}:${item}`,
          sev: 'aviso',
          tipo: 'produto',
          alvos: alvosEnv,
          titulo: lado === 'origem' ? t('{nome} sai pela plataforma {n} de {estacao}, que é de {de}', vars) : t('{nome} chega pela plataforma {n} de {estacao}, que é de {de}', vars),
          resumo: comVagao,
          explic:
            lado === 'origem'
              ? t('A plataforma {n} da estação {estacao} é do blueprint {de}, mas o {nome} sai de {dono} por ela.', vars)
              : t('A plataforma {n} da estação {estacao} é do blueprint {de}, mas o {nome} vai para {dono} por ela.', vars),
          ondes: [envioOnde, ...destOnde, [t('Estação'), platRot(x.st.name, x.n), toStation(x.st)]],
          cards: [envCard(), platCard(x, [[t('Esperado'), bpName(dono), true]])],
          acoes: [[t('Usar uma plataforma de {dono}', vars), t('Trocar a plataforma no card Envia.')], [t('Marcar a plataforma {n} como de {dono}', vars), t('Na estação {estacao}.', vars)]]
        })
      }
      outroBp(from, c.blueprintId, 'origem')
      outroBp(to, dst, 'destino')
    }
  }

  // ---------- Plataformas sem envio ----------
  const usadas = new Set(envias.flatMap((c) => (c.transport.mode === 'trem' ? [c.transport.fromPlatformId, c.transport.toPlatformId] : [])))
  for (const st of stations) {
    st.platforms.forEach((p, i) => {
      if (p.mode === 'vazia' || usadas.has(p.id)) return
      const n = i + 1
      const linhas = trains.filter((trem) => trem.route.includes(st.id))
      const desc = p.mode === 'descarga'
      const modo = modoNome(p.mode)
      const prods = p.itemIds.map(itemName).join(', ')
      out.push({
        id: `orfa:${p.id}`,
        alvos: p.blueprintId ? { [p.blueprintId]: null } : {},
        sev: 'aviso',
        tipo: 'orfa',
        titulo: desc ? t('Plataforma {n} de {estacao} descarrega, mas nenhum envio usa', { n, estacao: st.name }) : t('Plataforma {n} de {estacao} carrega, mas nenhum envio usa', { n, estacao: st.name }),
        resumo: t('{estacao} · plataforma {n} · {modo}', { estacao: st.name, n, modo }),
        explic: p.itemIds.length
          ? desc
            ? t('A plataforma está como {modo} ({produtos}), mas nenhum card Envia descarrega nela.', { modo, produtos: prods })
            : t('A plataforma está como {modo} ({produtos}), mas nenhum card Envia carrega nela.', { modo, produtos: prods })
          : desc
            ? t('A plataforma está como {modo}, mas nenhum card Envia descarrega nela.', { modo })
            : t('A plataforma está como {modo}, mas nenhum card Envia carrega nela.', { modo }),
        ondes: [[t('Estação'), platRot(st.name, n), toStation(st)], ...linhas.map((trem) => [t('Linha'), trem.name, toTrain(trem)] as [string, string, Destino])],
        cards: [{ tag: t('PLATAFORMA'), tipo: 'plat', onde: platRot(st.name, n), campos: [[t('Modo'), modo], [t('Produtos'), prods || '—'], [t('Blueprint'), bpName(p.blueprintId)], [t('Envios'), t('Nenhum card'), true]] }],
        acoes: [[t('Escolher esta plataforma num card Envia'), desc ? t('Como plataforma de descarga.') : t('Como plataforma de carga.')], [t('Deixar a plataforma como Vazia'), t('Se ela não é mais usada.')]]
      })
    })
  }

  // ---------- Recebe cujo envio foi excluído ----------
  for (const c of cards) {
    if (!isOrphan(doc, c)) continue
    const item = c.lostItemId!
    const nome = itemName(item)
    const espera = calcOf(c.blueprintId).cards[c.id]?.outs[item]?.amount ?? 0
    const peer = c.peerBlueprintId
    out.push({
      id: `origem:${c.id}`,
      alvos: { [c.blueprintId]: c.id },
      sev: 'aviso',
      tipo: 'origem',
      titulo: t('Recebe de {nome} sem envio do outro lado', { nome }),
      resumo: t('{bp} ← {origem} (envio excluído)', { bp: bpName(c.blueprintId), origem: peer ? bpName(peer) : '?' }),
      explic: peer
        ? t('O card Recebe de {nome} no blueprint {bp} estava ligado a um Envia no blueprint {origem}, que foi excluído.', { nome, bp: bpName(c.blueprintId), origem: bpName(peer) })
        : t('O card Recebe de {nome} no blueprint {bp} estava ligado a um Envia, que foi excluído.', { nome, bp: bpName(c.blueprintId) }),
      ondes: [[t('Recebe'), `${bpName(c.blueprintId)} › ${nome}`, toBp(c.blueprintId, c.id)], ...(peer ? [[t('Origem'), bpName(peer), toBp(peer)] as [string, string, Destino?]] : [])],
      cards: [{ tag: t('RECEBE'), tipo: 'recebe', onde: noBp(c.blueprintId), campos: [[t('Produto'), nome], ...(espera > EPS ? [[t('Espera'), taxa(item, espera)] as [string, string]] : []), [t('Origem'), t('Excluída'), true]] }],
      acoes: [[peer ? t('Recriar o envio em {bp}', { bp: bpName(peer) }) : t('Recriar o envio'), t('Escolher de novo o blueprint de origem no card Recebe.')], [t('Excluir este card Recebe'), t('Se o {nome} não é mais necessário.', { nome })]]
    })
  }

  // ---------- Versão do jogo ----------
  // O que o card usa e não existe na versão do jogo do workspace (o card não calcula).
  const v = GAME_DATA_VERSION
  const emQue = (id: string) => {
    const vs = versionsWith(id)
    return vs.length ? t('existe na {versoes}', { versoes: vs.join(', ') }) : t('não existe em nenhuma versão do app')
  }
  for (const c of cards) {
    const nomeBp = bpName(c.blueprintId)
    // O tipo (1º valor) é a chave em pt-BR (N_); traduz ao mostrar.
    const faltam: [string, string][] = []
    const ver = (kind: string, id: string | null | undefined, ok: (id: string) => boolean) => {
      if (id && id !== '*' && !ok(id) && !faltam.some(([, x]) => x === id)) faltam.push([kind, id])
    }
    ver(N_('Máquina'), c.buildingId, (id) => !!buildings[id])
    ver(N_('Receita'), c.recipeId, (id) => !!recipes[id])
    ver(N_('Recurso'), c.resourceId, (id) => !!items[id])
    ver(N_('Combustível'), c.fuelId, (id) => !!items[id])
    ver(N_('Item'), c.itemId, (id) => !!items[id])
    c.products.forEach((p) => ver(N_('Produto'), p.itemId, (id) => !!items[id]))
    if (!faltam.length) continue
    const quem = cardTitle(c)
    const usa = faltam.map(([k, id]) => `${t(k).toLowerCase()} ${catalogName(id)}`).join(', ')
    out.push({
      id: `versao:${c.id}:${faltam.map(([, id]) => id).join(',')}`,
      alvos: { [c.blueprintId]: c.id },
      sev: 'erro',
      tipo: 'versao',
      titulo: t('{nome} não existe na versão {v}', { nome: catalogName(faltam[0][1]), v }),
      resumo: `${nomeBp} · ${quem}`,
      explic:
        faltam.length === 1
          ? t('O card {card} usa {lista}, que não existe na versão {v} do jogo escolhida para o workspace. O card fica sem calcular.', { card: quem, lista: usa, v })
          : t('O card {card} usa {lista}, que não existem na versão {v} do jogo escolhida para o workspace. O card fica sem calcular.', { card: quem, lista: usa, v }),
      ondes: [[t('Blueprint'), nomeBp, { bp: c.blueprintId, card: c.id }]],
      cards: [{ tag: t('CARD'), tipo: 'versao', onde: t('no blueprint {nome}', { nome: nomeBp }), campos: faltam.map(([k, id]) => [t(k), `${catalogName(id)} · ${emQue(id)}`, true] as Campo) }],
      acoes: [
        [t('Trocar no card'), t('Escolher outra {tipo} que exista na versão {v}.', { tipo: t(faltam[0][0]).toLowerCase(), v })],
        [t('Escolher outra versão do jogo'), t('Em Configurações › Versão do jogo.')]
      ]
    })
  }
  for (const st of stations) {
    st.platforms.forEach((p, i) => {
      const fora = p.itemIds.filter((id) => !items[id])
      if (!fora.length) return
      const n = i + 1
      const lista = fora.map(catalogName).join(', ')
      out.push({
        id: `versao-plat:${p.id}:${fora.join(',')}`,
        alvos: p.blueprintId && bps.has(p.blueprintId) ? { [p.blueprintId]: null } : undefined,
        sev: 'aviso',
        tipo: 'versao',
        titulo: t('Plataforma {n} de {estacao} com produto fora da versão {v}', { n, estacao: st.name, v }),
        resumo: platRot(st.name, n),
        explic:
          fora.length === 1
            ? t('A plataforma {n} da estação {estacao} está marcada com {lista}, que não existe na versão {v} do jogo.', { n, estacao: st.name, lista, v })
            : t('A plataforma {n} da estação {estacao} está marcada com {lista}, que não existem na versão {v} do jogo.', { n, estacao: st.name, lista, v }),
        ondes: [[t('Estação'), platRot(st.name, n), toStation(st)]],
        cards: [{ tag: t('PLATAFORMA'), tipo: 'plat', onde: platRot(st.name, n), campos: fora.map((id) => [t('Produto'), `${catalogName(id)} · ${emQue(id)}`, true] as Campo) }],
        acoes: [[t('Tirar o produto da plataforma'), t('Na estação {estacao}.', { estacao: st.name })], [t('Escolher outra versão do jogo'), t('Em Configurações › Versão do jogo.')]]
      })
    })
  }
  // Receitas usadas que mudaram de quantidade desde a versão anterior do workspace (aviso: dá para ignorar).
  const prev = doc.getMap('meta').get('gameDataPrevVersion') as string | undefined
  if (prev && prev !== v && hasGameVersion(prev)) {
    const qtd = (r: Recipe) => [...r.ins.map((a) => `in:${a.item}:${a.perMin.toFixed(4)}`), ...r.outs.map((a) => `out:${a.item}:${a.perMin.toFixed(4)}`)].join('|')
    const lista = (as: { item: string; perMin: number }[]) => as.map((a) => `${num(a.perMin)} ${itemName(a.item)}`).join(', ') || '—'
    for (const c of cards) {
      if (c.kind !== 'maquina' || !c.recipeId || !recipes[c.recipeId]) continue
      const antes = recipeIn(prev, c.recipeId)
      const agora = recipes[c.recipeId]
      if (!antes || qtd(antes) === qtd(agora)) continue
      const nomeBp = bpName(c.blueprintId)
      const mudouIn = lista(antes.ins) !== lista(agora.ins)
      const mudouOut = lista(antes.outs) !== lista(agora.outs)
      out.push({
        id: `receita-mudou:${c.id}:${c.recipeId}:${prev}>${v}`,
        alvos: { [c.blueprintId]: c.id },
        sev: 'aviso',
        tipo: 'versao',
        titulo: t('Receita {receita} mudou na versão {v}', { receita: agora.name, v }),
        resumo: `${nomeBp} · ${cardTitle(c)}`,
        explic: t('O workspace passou da versão {antes} para a {v} do jogo, e as quantidades da receita {receita} mudaram. O blueprint {bp} já foi recalculado com os números novos; confira se as máquinas e os fios ainda dão conta.', { antes: prev, v, receita: agora.name, bp: nomeBp }),
        ondes: [[t('Blueprint'), nomeBp, { bp: c.blueprintId, card: c.id }]],
        cards: [
          { tag: t('VERSÃO {v}', { v: prev }), tipo: 'versao', onde: t('por máquina, a 100%'), campos: [[t('Entradas /min'), lista(antes.ins)], [t('Saídas /min'), lista(antes.outs)]] },
          { tag: t('VERSÃO {v}', { v }), tipo: 'versao', onde: t('por máquina, a 100%'), campos: [[t('Entradas /min'), lista(agora.ins), mudouIn], [t('Saídas /min'), lista(agora.outs), mudouOut]] }
        ],
        acoes: [[t('Ajustar o card'), t('Quantidade de máquinas ou clock.')], [t('Ignorar'), t('Se as quantidades novas já estão certas.')]]
      })
    }
  }

  // ---------- Dentro de cada blueprint (cálculo em cascata) ----------
  // Fica de fora o que já aparece acima: "origem removida" (envio excluído) e a falta de um insumo
  // que só chega por um "Recebe" ligado a outro blueprint (quantidade não bate).
  for (const [bpId, nomeBp] of bps) {
    const calc = calcOf(bpId)
    const links = readLinks(doc, bpId)
    for (const pr of blueprintProblems(doc, bpId, calc)) {
      const card = readCard(doc, pr.cardId)
      if (!card || pr.code === 'origem') continue
      const falta = pr.severity === 'erro'
      if (falta && pr.itemId) {
        const deFora = links.filter((l) => l.to.cardId === card.id && l.to.itemId === pr.itemId).map((l) => readCard(doc, l.from.cardId))
        if (deFora.length && deFora.every((f) => f?.kind === 'conexao' && f.dir === 'recebe' && readCard(doc, f.pairId))) continue
      }
      const quem = cardTitle(card)
      out.push({
        id: `bp:${card.id}:${tituloPt(pr)}:${pr.itemId ?? ''}`,
        alvos: { [bpId]: card.id },
        sev: pr.severity,
        tipo: falta ? 'falta' : 'sobra',
        titulo: t('{problema} em {bp}', { problema: pr.title, bp: nomeBp }),
        resumo: `${nomeBp} · ${quem}`,
        explic: `${quem}: ${pr.detail}`,
        ondes: [[t('Blueprint'), nomeBp, { bp: bpId, card: card.id }]],
        cards: [],
        acoes: falta
          ? [[t('Ligar ou aumentar o que alimenta este card'), t('Mais máquinas, outro fio ou um Recebe.')], [t('Reduzir este card'), t('Menos máquinas ou clock mais baixo.')]]
          : [[t('Levar a sobra adiante'), t('Ligar a saída a outro card ou a um Envia.')], [t('Produzir menos'), t('Menos máquinas ou clock mais baixo.')]]
      })
    }
  }

  const ordem = { erro: 0, aviso: 1 }
  return out.sort((a, b) => ordem[a.sev] - ordem[b.sev])
}

const DUMMY = new Y.Doc()

const NENHUM: string[] = []
/** Alertas ignorados no workspace aberto e como ignorar/voltar a mostrar. */
export function useIgnored(): { ign: string[]; toggle: (id: string) => void } {
  const wsId = useWorkspace((s) => s.current?.summary.id ?? '')
  const ign = useUi((s) => s.checksIgnored[wsId] ?? NENHUM)
  return { ign, toggle: (id) => useUi.getState().toggleCheckIgnored(wsId, id) }
}

// Uma conta por versão do documento (e idioma), compartilhada entre a aba, a tela e o blueprint aberto.
const cache = new WeakMap<Y.Doc, { v: number; lang: string; list: Problema[] }>()

/** Problemas do workspace aberto (recalcula quando o documento ou o idioma muda). */
export function useChecks(): Problema[] {
  const doc = useWorkspace((s) => s.current?.doc ?? null)
  const v = useDoc(doc ?? DUMMY)
  return useMemo(() => {
    if (!doc) return []
    const lang = currentLanguage()
    const hit = cache.get(doc)
    if (hit && hit.v === v && hit.lang === lang) return hit.list
    const list = buildChecks(doc)
    cache.set(doc, { v, lang, list })
    return list
  }, [doc, v])
}
