import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as Y from 'yjs'
import { Icon, type IconName } from '../components/Icon'
import { buildings, iconOf, itemName, powerShardsFor } from '../game'
import { fmt } from './CardNode'
import { useUi } from '../store'
import { calcBlueprint } from './calc'
import { N_, t } from '../i18n'
import { blueprintChecklist, blueprintNotes, connectionProducts, isOrphan, readBlueprints, readCards, readChecklist, useDoc } from './model'

/**
 * Botão que oculta/mostra o resumo, no começo da barra do blueprint (que passa por cima do resumo),
 * sempre no mesmo ponto da tela.
 */
/** Pureza do nó (valor guardado) → texto na tela. */
const PURITY_LABEL: Record<string, string> = { impuro: N_('impuro'), normal: N_('normal'), puro: N_('puro') }

export function SummaryToggle() {
  const hidden = useUi((s) => s.summaryHidden)
  const toggle = useUi((s) => s.toggleSummary)
  const label = hidden ? t('Mostrar o resumo do blueprint') : t('Ocultar o resumo do blueprint')
  return (
    <button type="button" className={`btn-icon summary-toggle${hidden ? '' : ' on'}`} title={label} aria-label={label} aria-pressed={!hidden} onClick={toggle}>
      <Icon name="sidebar" size={18} />
    </button>
  )
}

// Resumo do blueprint: o que entra, o que sai, anotações e checklist (salvos e sincronizados).
export function Summary({ doc, bpId }: { doc: Y.Doc; bpId: string }) {
  useDoc(doc)
  const names = Object.fromEntries(readBlueprints(doc).map((b) => [b.id, b.name]))
  const cards = readCards(doc, bpId)
  const recebe = cards.filter((c) => c.kind === 'conexao' && c.dir === 'recebe')
  const minas = cards.filter((c) => c.kind === 'mina' && c.resourceId)
  const envia = cards.filter((c) => c.kind === 'conexao' && c.dir === 'envia' && c.products.length)
  const checklist = blueprintChecklist(doc, bpId)
  const items = checklist ? readChecklist(checklist) : []
  const calc = calcBlueprint(doc, bpId)
  // Coletáveis: fragmentos de energia (clock acima de 100%) e Somersloops, por máquina × quantidade.
  const shards = cards.filter((c) => c.kind !== 'conexao' && c.kind !== 'armazem').reduce((a, c) => a + powerShardsFor(c.clock) * c.count, 0)
  const sloops = cards.filter((c) => c.kind === 'maquina').reduce((a, c) => a + Math.min(c.somersloops, buildings[c.buildingId ?? '']?.somersloopSlots ?? 0) * c.count, 0)
  // Sobras: o que alguma saída produz e ninguém absorve, somado por produto.
  const sobras = new Map<string, number>()
  for (const c of calc.cards ? Object.values(calc.cards) : []) for (const [it, p] of Object.entries(c.outs)) if (p.surplus > 0.005) sobras.set(it, (sobras.get(it) ?? 0) + p.surplus)

  return (
    <aside className="summary">
      <div className="summary-body">
        <h2 className="summary-title">{t('Resumo do blueprint')}</h2>
        <Section icon="mountain" color="#3FA7D6" title={t('Entradas')} meta={recebe.length + minas.length === 1 ? t('{n} item', { n: recebe.length + minas.length }) : t('{n} itens', { n: recebe.length + minas.length })}>
          {recebe.length + minas.length === 0 && <span className="muted small">{t('Adicione minas ou conexões “Recebe” para ver o que entra.')}</span>}
          {recebe.length > 0 && (
            <span className="eyebrow" style={{ color: 'var(--teal)' }}>
              {t('Produtos recebidos')}
            </span>
          )}
          {recebe.flatMap((c) => {
            const orphan = isOrphan(doc, c)
            const from = c.peerBlueprintId ? (names[c.peerBlueprintId] ?? t('outro blueprint')) : c.originNote || t('origem externa')
            const products = connectionProducts(doc, c)
            return (products.length ? products : [{ itemId: null as unknown as string, rate: null }]).map((p) => (
              <FlowRow key={`${c.id}-${p.itemId}`} item={p.itemId} rate={calc.cards[c.id]?.outs[p.itemId]?.amount ?? p.rate}>
                <span className="flow-link" style={orphan ? { color: '#F48C8C' } : undefined}>
                  {orphan ? t('Origem removida') : t('← Recebido de {from}', { from })}
                </span>
              </FlowRow>
            ))
          })}
          {minas.length > 0 && (
            <span className="eyebrow" style={{ color: '#3FA7D6', paddingTop: 4 }}>
              {t('Recursos (minas)')}
            </span>
          )}
          {minas.map((c) => (
            <FlowRow key={c.id} item={c.resourceId} rate={calc.cards[c.id]?.outs[c.resourceId!]?.amount ?? null}>
              <span className="muted small">
                {c.count === 1 ? t('{n} nó {pureza}', { n: c.count, pureza: t(PURITY_LABEL[c.purity] ?? c.purity) }) : t('{n} nós {pureza}', { n: c.count, pureza: t(PURITY_LABEL[c.purity] ?? c.purity) })}
              </span>
            </FlowRow>
          ))}
        </Section>

        <Section icon="box" color="#B79CF5" title={t('Produtos de saída')} meta={envia.reduce((n, c) => n + c.products.length, 0) === 1 ? t('{n} envio', { n: 1 }) : t('{n} envios', { n: envia.reduce((n, c) => n + c.products.length, 0) })}>
          {envia.length === 0 && sobras.size === 0 && <span className="muted small">{t('Adicione conexões “Envia” para indicar o que este blueprint entrega. As sobras aparecem com o cálculo de produção.')}</span>}
          {envia.flatMap((c) =>
            c.products.map((prod) => {
              const p = calc.cards[c.id]?.ins[prod.itemId]
              return (
                <FlowRow key={`${c.id}-${prod.itemId}`} item={prod.itemId} rate={p ? p.amount : prod.rate}>
                  <span className="flow-link">{t('→ Enviado para {destino}', { destino: names[c.peerBlueprintId ?? ''] ?? t('escolha o destino') })}</span>
                  {p && p.short > 0.005 && <span className="small" style={{ color: 'var(--danger)' }}>{t('Faltam {falta}/min para os {total} combinados', { falta: fmt(p.short), total: fmt(p.nominal ?? 0) })}</span>}
                </FlowRow>
              )
            })
          )}
          {sobras.size > 0 && (
            <span className="eyebrow" style={{ color: 'var(--accent)', paddingTop: 4 }}>
              {t('Sobras (ninguém consome)')}
            </span>
          )}
          {[...sobras].map(([it, v]) => (
            <FlowRow key={it} item={it} rate={v}>
              <span className="muted small">{t('sai de um card sem destino')}</span>
            </FlowRow>
          ))}
        </Section>

        {(shards > 0 || sloops > 0) && (
          <Section icon="bolt" color="#E5C15A" title={t('Coletáveis usados')} meta="">
            {shards > 0 && (
              <div className="row-between small">
                <span>{t('Fragmentos de energia')}</span>
                <b className="mono">{shards}</b>
              </div>
            )}
            {sloops > 0 && (
              <div className="row-between small">
                <span>Somersloops</span>
                <b className="mono">{sloops}</b>
              </div>
            )}
            <span className="muted small">{t('Somados de todos os cards deste blueprint (por máquina × quantidade).')}</span>
          </Section>
        )}

        <Section icon="pencil" color="#E5C15A" title={t('Anotações')} meta="">
          <NotesField doc={doc} bpId={bpId} />
        </Section>

        <Section icon="checkSquare" color="#6FD39A" title={t('Checklist')} meta={t('{feitos} de {total}', { feitos: items.filter((i) => i.done).length, total: items.length })}>
          <Checklist doc={doc} list={checklist} items={items} />
        </Section>
      </div>
    </aside>
  )
}

function Section({ icon, color, title, meta, children }: { icon: IconName; color: string; title: string; meta: string; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <section className="sum-section">
      <button type="button" className="sum-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={icon} color={color} />
        <span className="sum-title">{title}</span>
        <span className="muted small">{meta}</span>
        <span className="muted">{open ? '▾' : '▸'}</span>
      </button>
      {open && <div className="sum-content">{children}</div>}
    </section>
  )
}

function FlowRow({ item, rate = null, children }: { item: string | null; rate?: number | null; children: ReactNode }) {
  const icon = iconOf(item)
  return (
    <div className="flow-row">
      <span className="thumb" style={{ width: 40, height: 40 }}>
        {icon ? <img src={icon} alt="" width={34} height={34} /> : <Icon name="box" size={18} color="#9AA1AC" />}
      </span>
      <div className="grow" style={{ gap: 4 }}>
        <div className="flow-row-top">
          <span>{itemName(item)}</span>
          <b className={`mono${rate === null ? ' muted' : ''}`}>{rate === null ? '—' : fmt(rate)} /min</b>
        </div>
        {children}
      </div>
    </div>
  )
}

// Anotações: texto compartilhado (Y.Text). Enquanto você digita, as mudanças de outras pessoas
// esperam; ao sair do campo, o texto é salvo.
function NotesField({ doc, bpId }: { doc: Y.Doc; bpId: string }) {
  const text = blueprintNotes(doc, bpId)
  const remote = text?.toString() ?? ''
  const [v, setV] = useState(remote)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setV(remote)
  }, [remote])
  const save = () => {
    if (!text || v === text.toString()) return
    doc.transact(() => {
      text.delete(0, text.length)
      text.insert(0, v)
    })
  }
  return (
    <textarea
      className="field"
      rows={5}
      aria-label={t('Anotações do blueprint')}
      placeholder={t('Ex.: usar a receita alternativa; trocar mineradores por Mk.2 quando liberar')}
      value={v}
      onFocus={() => (focused.current = true)}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        focused.current = false
        save()
      }}
    />
  )
}

function Checklist({ doc, list, items }: { doc: Y.Doc; list: Y.Array<Y.Map<unknown>> | null; items: { id: string; label: string; done: boolean }[] }) {
  const [adding, setAdding] = useState('')
  if (!list) return null
  const add = () => {
    if (!adding.trim()) return
    list.push([new Y.Map<unknown>(Object.entries({ id: crypto.randomUUID().slice(0, 8), label: adding.trim(), done: false }))])
    setAdding('')
  }
  return (
    <div className="checklist">
      {items.map((it, i) => (
        <label key={it.id} className={it.done ? 'done' : ''}>
          <input type="checkbox" checked={it.done} onChange={() => list.get(i).set('done', !it.done)} />
          <span style={{ flex: 1 }}>{it.label}</span>
          <button type="button" className="row-act danger" title={t('Remover item')} onClick={(e) => { e.preventDefault(); doc.transact(() => list.delete(i, 1)) }}>
            <Icon name="close" size={12} />
          </button>
        </label>
      ))}
      <div className="check-add">
        <input className="field" placeholder={t('+ Adicionar item')} value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} onBlur={add} />
      </div>
    </div>
  )
}
