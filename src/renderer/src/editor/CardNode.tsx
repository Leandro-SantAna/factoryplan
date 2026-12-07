import { RecipeSelect } from './RecipeSelect'
import { Fragment, memo, useState, type CSSProperties } from 'react'
import { Handle, Position, useConnection, type Node, type NodeProps } from '@xyflow/react'
import { buildingName, buildings, extractors, generators, iconOf, itemName, purityFactor, recipes, recipesByBuilding, somersloopBoost } from '../game'
import type { Card, Pin, Product } from './model'
import type { CardCalc, PinCalc } from './calc'
import { Icon } from '../components/Icon'
import { fmtNumber, N_, t } from '../i18n'

export type CardData = {
  card: Card
  ins: Pin[]
  outs: Pin[]
  /** Produto da conexão (o "recebe" lê do par). */
  connItem: string | null
  /** Quantidade combinada da conexão, por minuto (primeiro produto). */
  connRate: number | null
  /** Produtos da conexão, cada um com a quantidade combinada. */
  connProducts: Product[]
  peerName: string | null
  /** Ícone do blueprint do outro lado da conexão. */
  peerIcon: string | null
  /** Linha de trem que leva a conexão (null = direto). */
  train: { name: string; color: string; platform: number | null; station: string | null; issue: { sev: 'erro' | 'aviso'; titulo: string } | null } | null
  orphan: boolean
  onRecipe: (cardId: string, recipeId: string | null) => void
  /** Card travado no grupo: não arrasta e o arraste sobre ele não move o board. */
  locked?: boolean
  /** Resultado do cálculo em cascata. */
  calc?: CardCalc
}
export type CardNodeT = Node<CardData, 'card'>

// `label` marcado com N_: traduzir com t(cat.label) ao mostrar.
export const CATEGORY: Record<string, { color: string; head: string; label: string }> = {
  mina: { color: '#3FA7D6', head: '#1E3442', label: N_('EXTRAÇÃO') },
  maquina: { color: '#F5A524', head: '#3A2E17', label: N_('MÁQUINA') },
  montagem: { color: '#B79CF5', head: '#2E2842', label: N_('MÁQUINA') },
  gerador: { color: '#E5C15A', head: '#3A3317', label: N_('GERADOR') },
  armazem: { color: '#9FB3C8', head: '#232A33', label: N_('ARMAZÉM') },
  conexao: { color: '#4FD1C5', head: '#173634', label: N_('CONEXÃO') },
  // "Recebe" em azul, como a descarga dos trens ("Envia" fica no verde-água, perto da carga).
  recebe: { color: '#7CC4F0', head: '#16283A', label: N_('CONEXÃO') }
}
/** Pureza do nó como aparece no card (o valor guardado é o ID). */
const PURITY_TEXT: Record<string, string> = { impuro: N_('impuro'), normal: N_('normal'), puro: N_('puro') }
const ASSEMBLY = new Set(['Desc_AssemblerMk1_C', 'Desc_ManufacturerMk1_C', 'Desc_QuantumEncoder_C', 'Desc_HadronCollider_C'])
export const categoryOf = (c: Card) => (c.kind === 'maquina' && c.buildingId && ASSEMBLY.has(c.buildingId) ? 'montagem' : c.kind === 'conexao' && c.dir === 'recebe' ? 'recebe' : c.kind)

/** Cor do fio e do pino por item (líquidos em azul). */
export function itemColor(itemId: string): string {
  if (itemId === '*') return '#9FB3C8'
  if (itemId === 'Desc_Water_C') return '#7CC4F0'
  const palette = ['#C9CED6', '#E08A4F', '#F0B27A', '#9FB3C8', '#E5C15A', '#B79CF5', '#6FD39A', '#F48C8C', '#7FE3D9', '#D7A86E']
  let h = 0
  for (const ch of itemId) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return palette[h % palette.length]
}

/** Quantidade nominal por minuto de um pino (capacidade do card, sem o cálculo em cascata). */
export function nominalRate(card: Card, pin: Pin): number | null {
  const k = card.count * (card.clock / 100)
  if (card.kind === 'maquina' && card.recipeId) {
    const r = recipes[card.recipeId]
    if (!r) return null
    const a = (pin.dir === 'in' ? r.ins : r.outs).find((x) => x.item === pin.itemId)
    return a ? a.perMin * k * (pin.dir === 'out' ? somersloopBoost(card.buildingId, card.somersloops) : 1) : null
  }
  if (card.kind === 'mina' && card.buildingId) {
    const x = extractors[card.buildingId]
    return x ? x.perMinNormal * (x.usesPurity ? purityFactor[card.purity] : 1) * k : null
  }
  if (card.kind === 'gerador' && card.buildingId && card.fuelId) {
    const g = generators[card.buildingId]
    if (!g) return null
    if (pin.dir === 'in') return pin.itemId === 'Desc_Water_C' ? g.waterPerMin * k : pin.itemId === card.fuelId ? (g.fuelPerMin[card.fuelId] ?? 0) * k : null
    const by = g.byproduct[card.fuelId]
    return by && by.item === pin.itemId ? by.perMin * k : null
  }
  return null
}

export const fmt = (n: number) => fmtNumber(Math.round(n * 100) / 100 || 0)

export function powerOf(card: Card): number {
  const k = card.count
  const clock = card.clock / 100
  if (card.kind === 'gerador' && card.buildingId) return (generators[card.buildingId]?.power ?? 0) * k * clock
  const b = card.buildingId ? buildings[card.buildingId] : undefined
  const p = b?.power ?? 0
  // Somersloops: a energia sobe com o fator de produção elevado ao expoente (2 = até 4×).
  const sloop = card.kind === 'maquina' ? Math.pow(somersloopBoost(card.buildingId, card.somersloops), b?.somersloopExp ?? 2) : 1
  return -p * k * Math.pow(clock, 1.321929) * sloop
}

/**
 * Durante uma ligação (arrastando a partir de um pino): diz se este pino pode ser a outra ponta.
 * Mesmas regras do canvas: saída → entrada, mesmo produto ("*" aceita qualquer um), outro card.
 */
export type LinkHint = 'origin' | 'ok' | 'no' | null
function linkHint(from: string | null, card: Card, pin: Pin): LinkHint {
  if (!from) return null
  const [nodeId, handleId] = from.split('|')
  const [dir, ...rest] = handleId.split(':')
  const item = rest.join(':')
  const mine = `${pin.dir}:${pin.itemId}`
  if (nodeId === card.id) return mine === handleId ? 'origin' : 'no'
  if (dir === pin.dir) return 'no'
  if (item === '*' && pin.itemId === '*') return 'no'
  return item === pin.itemId || item === '*' || pin.itemId === '*' ? 'ok' : 'no'
}

export const CardNode = memo(function CardNode({ data, selected }: NodeProps<CardNodeT>) {
  const { card, ins, outs, connItem } = data
  // Ligação em andamento: de qual card e pino ela saiu (só muda ao começar e ao terminar).
  const from = useConnection((c) => (c.inProgress && c.fromHandle?.id ? `${c.fromNode.id}|${c.fromHandle.id}` : null))
  const canReceive = !!from && [...ins, ...outs].some((p) => linkHint(from, card, p) === 'ok')
  const cat = CATEGORY[categoryOf(card)]
  const title = card.kind === 'conexao' ? (card.dir === 'envia' ? t('Envia') : t('Recebe')) : buildingName(card.buildingId)
  const icon = card.kind === 'conexao' ? iconOf(connItem) : iconOf(card.buildingId)
  // Energia real: a máquina que trabalha abaixo de 100% (falta insumo) gasta proporcionalmente menos.
  const powerMax = powerOf(card)
  const eff = card.kind === 'maquina' || card.kind === 'gerador' ? (data.calc?.eff ?? 1) : 1
  const power = powerMax * eff
  const alerts = alertsOf(card, data.calc)
  // "Recebe" de fora dos blueprints, sem descrição: a linha "Origem externa" não diz nada.
  const hidePeer = card.kind === 'conexao' && card.dir === 'recebe' && !data.orphan && !!connItem && !data.peerName && !card.originNote

  return (
    <div className={`fnode${selected ? ' selected' : ''}${from && !canReceive && !from.startsWith(card.id + '|') ? ' link-dim' : ''}${canReceive ? ' link-target' : ''}${data.locked ? ' nopan' : ''}${alerts.length || [...Object.values(data.calc?.outs ?? {}), ...Object.values(data.calc?.ins ?? {})].some((o) => o.short > EPS) ? ' short' : ''}`}>
      <div className="fnode-head" style={{ background: cat.head }}>
        <span className="fnode-icon">{icon ? <img src={icon} alt="" /> : <Icon name={card.kind === 'conexao' ? 'link' : 'box'} size={18} color={cat.color} />}</span>
        <span className="fnode-name" title={card.nick || title}>
          {card.nick || title}
        </span>
        <span className="fnode-badge mono" style={{ color: cat.color }}>
          {card.kind === 'conexao' ? (card.dir === 'envia' ? t('ENVIA') : t('RECEBE')) : card.kind === 'armazem' ? (card.mode === 'estoque' ? t('ESTOQUE') : t('PASSA')) : `×${card.count}`}
        </span>
      </div>

      {/* "Recebe" de origem externa sem descrição e sem trem: nada a mostrar, a área some. */}
      {!hidePeer || data.train ? (
      <div className="fnode-recipe">
        {card.kind === 'maquina' && card.buildingId && (
          <RecipeSelect size="node" buildingId={card.buildingId} value={card.recipeId} onChange={(id) => data.onRecipe(card.id, id)} />
        )}
        {card.kind === 'mina' && <span className="node-line">{card.resourceId ? `${itemName(card.resourceId)} · ${PURITY_TEXT[card.purity] ? t(PURITY_TEXT[card.purity]) : card.purity}` : t('Escolha o recurso no painel')}</span>}
        {card.kind === 'gerador' && <span className="node-line">{card.fuelId ? t('Combustível: {item}', { item: itemName(card.fuelId) }) : t('Escolha o combustível')}</span>}
        {card.kind === 'armazem' && <span className="node-line">{buildingName(card.buildingId)}</span>}
        {card.kind === 'conexao' && (
          <>
            {/* Destino (Envia) ou origem (Recebe), com o ícone do blueprint. */}
            {!hidePeer && <span className="node-line conn-peer" style={{ color: data.orphan ? '#F48C8C' : card.dir === 'recebe' ? '#A9D9F5' : 'var(--teal-2)' }}>
              {!data.orphan && connItem && data.peerName && (data.peerIcon ? <img src={data.peerIcon} alt="" /> : <span className="peer-letter">{data.peerName.trim().charAt(0).toUpperCase() || '?'}</span>)}
              <span className="ellipsis">
                {data.orphan
                  ? t('Origem removida')
                  : !connItem
                    ? t('Escolha o produto no painel')
                    : card.dir === 'envia'
                      ? (data.peerName ?? t('Escolha o destino'))
                      : (data.peerName ?? (card.originNote || t('Origem externa')))}
              </span>
            </span>}
            {/* Linha de trem que leva a conexão, na cor da linha, com a plataforma. */}
            {data.train && (
              <span
                className={`node-train${data.train.issue ? ` issue ${data.train.issue.sev}` : ''}`}
                style={{ color: data.train.color, borderLeftColor: data.train.color }}
                title={`${t('Por trem: {linha}', { linha: data.train.name })}${data.train.station ? ` · ${data.train.station}` : ''}${data.train.platform ? ` · ${t('plataforma {n}', { n: data.train.platform })}` : ''}${data.train.issue ? `
${data.train.issue.titulo}` : ''}`}
              >
                <Icon name="train" size={12} stroke={2.2} />
                <span className="node-train-name">{data.train.name}</span>
                <span className="node-train-plat">{data.train.platform ? t('Plataforma {n}', { n: data.train.platform }) : t('sem plataforma')}</span>
                {data.train.issue && <span className="node-train-issue"><Icon name="alert" size={12} stroke={2.4} /></span>}
              </span>
            )}
          </>
        )}
      </div>
      ) : null}

      {alerts.map((a) => (
        <div key={a.text} className="fnode-alert" title={a.tip}>
          <Icon name="info" size={12} stroke={2.2} />
          <span>{a.text}</span>
        </div>
      ))}

      {/* Entradas e saídas em linhas separadas: cada produto ocupa a largura toda do card. */}
      {(ins.length > 0 || outs.length > 0) && (
        <div className="pin-list">
          {ins.map((p) => {
            const pc = pinCalc(data.calc, p, card)
            return (
              <Fragment key={`in${p.itemId}`}>
                <PinRow card={card} pin={p} connRate={card.kind === 'conexao' ? (data.connProducts.find((x) => x.itemId === p.itemId)?.rate ?? null) : null} calc={pc} hasProducts={ins.length > 1} hint={linkHint(from, card, p)} />
                {pc && pc.short <= EPS && pc.surplus > EPS && (
                  <div className="pin-over-msg in excess" title={t('O que chega além do consumo fica parado na esteira (volta para a origem).')}>
                    <Icon name="info" size={10} stroke={2.2} />
                    {t('Chegam {a} de {b} · excesso {c}', { a: fmt(pc.amount), b: fmt(pc.amount - pc.surplus), c: fmt(pc.surplus) })}
                  </div>
                )}
                {pc && pc.short > EPS && (
                  <div className="pin-over-msg in" title={pc.links ? t('Chegam {a} de {b}/min', { a: fmt(pc.amount), b: fmt(pc.nominal ?? 0) }) : t('Nenhum fio ligado a esta entrada')}>
                    <Icon name="info" size={10} stroke={2.2} />
                    {pc.links ? t('Chegam {a} de {b} · faltam {c}', { a: fmt(pc.amount), b: fmt(pc.nominal ?? 0), c: fmt(pc.short) }) : t('Sem fio ligado · faltam {n}', { n: fmt(pc.short) })}
                  </div>
                )}
              </Fragment>
            )
          })}
          {ins.length > 0 && outs.length > 0 && <span className="pin-sep" aria-hidden="true" />}
          {outs.map((p) => {
            const pc = pinCalc(data.calc, p, card)
            return (
              <Fragment key={`out${p.itemId}`}>
                <PinRow card={card} pin={p} connRate={card.kind === 'conexao' ? (data.connProducts.find((x) => x.itemId === p.itemId)?.rate ?? null) : null} calc={pc} hasProducts={ins.length > 1} hint={linkHint(from, card, p)} />
                {pc && pc.short > EPS && (
                  <div className="pin-over-msg" title={t('A saída produz {a}/min, mas os fios fixados somam {b}/min', { a: fmt(pc.amount), b: fmt(pc.amount + pc.short) })}>
                    <Icon name="info" size={10} stroke={2.2} />
                    {t('Fios fixados pedem {a} · faltam {b}', { a: fmt(pc.amount + pc.short), b: fmt(pc.short) })}
                  </div>
                )}
              </Fragment>
            )
          })}
        </div>
      )}

      <div className="fnode-foot">
        <span style={{ color: power > 0 ? '#E5C15A' : undefined }} title={eff < 0.9999 && powerMax !== 0 ? t('Gasta {a} MW agora · {b} MW a 100%', { a: fmt(Math.abs(power)), b: fmt(Math.abs(powerMax)) }) : undefined}>
          {powerMax !== 0 ? `${power > 0 ? '+' : ''}${fmt(power)} MW` : ''}
          {eff < 0.9999 && powerMax !== 0 && <span className="foot-max"> / {fmt(powerMax)}</span>}
        </span>
        <span>
          {card.kind === 'maquina' || card.kind === 'mina' || card.kind === 'gerador' ? t('Clock {n}%', { n: fmt(card.clock) }) : ''}
          {card.kind === 'maquina' && card.somersloops > 0 && (
            <span className="foot-sloop" title={card.somersloops > 1 ? t('{n} Somersloops por máquina · produção ×{x}', { n: card.somersloops, x: fmt(somersloopBoost(card.buildingId, card.somersloops)) }) : t('{n} Somersloop por máquina · produção ×{x}', { n: card.somersloops, x: fmt(somersloopBoost(card.buildingId, card.somersloops)) })}>
              {' '}· ✦{card.somersloops}
            </span>
          )}
        </span>
      </div>
    </div>
  )
})

const EPS = 0.005

/** Resultado do pino; o "*" do armazém soma todos os itens que passam por ele. */
function pinCalc(calc: CardCalc | undefined, pin: Pin, card?: Card): PinCalc | undefined {
  if (!calc) return undefined
  // O pino vazio do "envia" e do armazém (para acrescentar um produto) não tem cálculo.
  if (pin.itemId === '*' && (card?.kind === 'conexao' || card?.kind === 'armazem')) return undefined
  const all = pin.dir === 'in' ? calc.ins : calc.outs
  if (pin.itemId !== '*') return all[pin.itemId]
  const list = Object.values(all)
  if (!list.length) return undefined
  return list.reduce((s, p) => ({ ...s, amount: s.amount + p.amount, delivered: s.delivered + p.delivered, surplus: s.surplus + p.surplus, links: s.links + p.links }), { nominal: null, amount: 0, delivered: 0, short: 0, surplus: 0, links: 0 })
}

/**
 * Avisos do card: máquina abaixo de 100%, "Envia" recebendo menos do que o combinado, ou fios
 * fixados pedindo mais do que a saída produz.
 */
function alertsOf(card: Card, calc: CardCalc | undefined): { text: string; tip: string }[] {
  if (!calc) return []
  const out: { text: string; tip: string }[] = []
  const faltas = Object.entries(calc.ins).filter(([, p]) => p.short > EPS)
  if (faltas.length) {
    const tip = faltas.map(([it, p]) => t('{item}: chegam {a} de {b}/min (faltam {c})', { item: itemName(it), a: fmt(p.amount), b: fmt(p.nominal ?? 0), c: fmt(p.short) })).join('\n')
    // O detalhe de cada entrada fica na própria linha; aqui só a eficiência da máquina.
    if (calc.eff !== null) out.push({ text: card.kind === 'gerador' ? t('Gerando a {n}%', { n: fmt(calc.eff * 100) }) : t('Produzindo a {n}%', { n: fmt(calc.eff * 100) }), tip })
  }
  // A falta numa saída (fios fixados acima do que produz) aparece na própria linha da saída.
  return out
}

function PinRow({ card, pin, connRate, calc, hasProducts = false, hint = null }: { card: Card; pin: Pin; connRate?: number | null; calc?: PinCalc; hasProducts?: boolean; hint?: LinkHint }) {
  const nominal = card.kind === 'conexao' ? (connRate ?? null) : nominalRate(card, pin)
  const icon = pin.itemId === '*' ? null : iconOf(pin.itemId)
  // Pino vazio do "envia": ligar um produto nele acrescenta o produto.
  const addSlot = pin.itemId === '*' && (card.kind === 'conexao' || card.kind === 'armazem')
  const label = addSlot ? (hasProducts ? t('outro produto') : t('ligar um produto')) : pin.itemId === '*' ? t('qualquer item') : itemName(pin.itemId)
  const short = !!calc && calc.short > EPS
  const surplus = !!calc && pin.dir === 'out' && calc.surplus > EPS
  // Entrada recebendo mais do que consome (fio fixado acima da necessidade).
  const excess = !!calc && pin.dir === 'in' && !short && calc.surplus > EPS
  // Entrada: o que chega (e de quanto precisa, se falta). Saída: o que produz de fato.
  let value: string | null = nominal !== null ? fmt(nominal) : null
  let tip = label
  if (calc && pin.dir === 'in') {
    if (calc.nominal !== null) {
      const partial = calc.amount < calc.nominal - EPS
      value = partial || excess ? `${fmt(calc.amount)}/${fmt(excess ? calc.amount - calc.surplus : calc.nominal)}` : fmt(calc.nominal)
      tip = !calc.links
        ? t('{item}: precisa de {n}/min e não tem fio ligado', { item: label, n: fmt(calc.nominal) })
        : `${t('{item}: chegam {a} de {b}/min', { item: label, a: fmt(calc.amount), b: fmt(calc.nominal) })}${short ? ` · ${t('faltam {n}', { n: fmt(calc.short) })}` : excess ? ` · ${t('excesso de {n}', { n: fmt(calc.surplus) })}` : partial ? ` · ${t('consome menos porque outro insumo está limitando')}` : ''}`
    } else if (calc.links) {
      value = fmt(calc.amount)
      tip = t('{item}: chegam {n}/min', { item: label, n: fmt(calc.amount) })
    }
  }
  if (calc && pin.dir === 'out') {
    value = calc.nominal !== null && calc.amount < calc.nominal - EPS ? `${fmt(calc.amount)}/${fmt(calc.nominal)}` : fmt(calc.amount)
    const lower = calc.nominal !== null && calc.amount < calc.nominal - EPS
    tip = `${t('{item}: produz {n}/min', { item: label, n: fmt(calc.amount) })}${lower ? ` ${t('(capacidade {n})', { n: fmt(calc.nominal!) })}` : ''} · ${t('fios levam {n}', { n: fmt(calc.delivered) })}${surplus ? ` · ${t('sobram {n}', { n: fmt(calc.surplus) })}` : ''}${short ? ` · ${t('faltam {n} para os fios fixados', { n: fmt(calc.short) })}` : ''}`
  }
  const reduced = !!calc && !short && !excess && calc.nominal !== null && calc.amount < calc.nominal - EPS
  const handle = (
    <Handle
      type={pin.dir === 'in' ? 'target' : 'source'}
      position={pin.dir === 'in' ? Position.Left : Position.Right}
      id={`${pin.dir}:${pin.itemId}`}
      className={`pin-handle${hint ? ` link-${hint}` : ''}${surplus || excess ? ' surplus' : ''}${short ? ' short' : ''}`}
      style={{ background: itemColor(pin.itemId) }}
    />
  )
  const num = value !== null && <span className={`mono${short ? ' pin-short' : ''}${excess ? ' pin-excess' : ''}${reduced ? ' pin-reduced' : ''}`}>{value}</span>
  return (
    <div className={`pin ${pin.dir === 'in' ? 'in' : 'out'}${short ? ' over' : ''}${excess ? ' excess' : ''}${addSlot ? ' add-slot' : ''}${hint === 'ok' ? ' link-ok' : hint === 'no' ? ' link-no' : ''}`} title={addSlot ? t('Ligue aqui um produto para enviar também') : tip}>
      {pin.dir === 'in' && handle}
      {pin.dir === 'out' && <span className="pin-item">{label}</span>}
      {surplus && <span className="pin-surplus mono">+{fmt(calc!.surplus)}</span>}
      {pin.dir === 'out' && num}
      {icon && <img src={icon} alt="" />}
      {pin.dir === 'in' && num}
      {pin.dir === 'in' && <span className="pin-item">{label}</span>}
      {pin.dir === 'out' && handle}
    </div>
  )
}

// ---------- Fundo de um grupo (Ctrl+G) ----------
export type GroupNodeT = Node<{ count: number; selected: boolean; name: string; color: string; lockCards: boolean; lockGroup: boolean; onRename: (name: string) => void }, 'group'>

// Duplo clique no título renomeia o grupo. Sem nome, aparece "Grupo".
export const GroupBox = memo(function GroupBox({ data }: NodeProps<GroupNodeT>) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(data.name)
  const done = (save: boolean) => {
    if (save && v.trim() !== data.name) data.onRename(v.trim())
    setEditing(false)
  }
  return (
    <div className={`fgroup${data.selected ? ' selected' : ''}${data.lockGroup ? ' locked nopan' : ''}`} style={data.color ? ({ '--gc': data.color } as CSSProperties) : undefined} title={t('Grupo · arraste para mover todos · Ctrl+G desagrupa · duplo clique no título renomeia')}>
      {editing ? (
        <input
          className="fgroup-name nodrag"
          autoFocus
          value={v}
          placeholder={t('Nome do grupo')}
          onChange={(e) => setV(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') done(true)
            if (e.key === 'Escape') done(false)
          }}
          onBlur={() => done(true)}
        />
      ) : (
        <span
          className="fgroup-tag"
          onDoubleClick={(e) => {
            e.stopPropagation()
            setV(data.name)
            setEditing(true)
          }}
        >
          {data.name || t('Grupo')}
          {(data.lockCards || data.lockGroup) && (
            <span className="fgroup-lock" title={[data.lockGroup && t('grupo travado'), data.lockCards && t('cards travados')].filter(Boolean).join(' · ')}>
              <Icon name="lock" size={11} stroke={2.2} />
            </span>
          )}
        </span>
      )}
    </div>
  )
})
