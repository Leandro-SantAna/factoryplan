import { useMemo, useState, type CSSProperties } from 'react'
import { Icon } from '../../components/Icon'
import { iconOf, itemName } from '../../game'
import { useUi } from '../../store'
import { useWorkspace } from '../../workspace'
import { useDoc } from '../../editor/model'
import { rateUnit } from '../../editor/planner'
import { buildOverview, FORA, type OvRow } from './overviewData'
import { fmtNumber, t, tn } from '../../i18n'

// Visão geral do workspace: tudo o que é produzido, transportado e consumido, somando os blueprints.
// Calculada a partir dos cards "Envia"/"Recebe" e da cascata de cada blueprint (overviewData.ts).

type Filtro = 'todos' | 'sobra' | 'falta' | 'trem'

const fmt = (n: number) => fmtNumber(Math.round(n * 100) / 100, { maximumFractionDigits: 2 })
const pct = (v: number, t: number) => (t > 0 ? Math.max(0, Math.min(100, (v / t) * 100)) : 0)
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const destSurplusOf = (r: OvRow) => r.surplus - r.origin
// Coluna Sobra: só o que fica parado na origem (disponível para uso). A sobra que chega a um
// destino e ninguém usa aparece na célula daquele destino.
const sinal = (r: OvRow) => (r.status === 'falta' ? `−${fmt(r.short)}` : r.origin > 0.01 ? `+${fmt(r.origin)}` : '0')
const corSobra = (r: OvRow) => (r.status === 'falta' ? '#F08A8A' : r.origin > 0.01 ? '#F5A524' : '#7D848F')

function ProdIcon({ itemId, size }: { itemId: string; size: number }) {
  const src = iconOf(itemId)
  return (
    <span className="ov-prod-icon" style={{ width: size, height: size }}>
      {src ? <img src={src} alt="" width={size - 6} height={size - 6} /> : <b>{itemName(itemId).slice(0, 2).toUpperCase()}</b>}
    </span>
  )
}

/** Barra: consumido (azul) | sobra no destino (laranja) | parado na origem (cinza). */
function Fluxo({ r, alto }: { r: OvRow; alto?: boolean }) {
  const total = Math.max(r.prod, r.consumed + r.surplus)
  return (
    <span className={`ov-bar${alto ? ' tall' : ''}`}>
      <span style={{ width: `${pct(r.consumed, total)}%`, background: '#6FB7E8' }} />
      <span style={{ width: `${pct(destSurplusOf(r), total)}%`, background: '#F5A524' }} />
      <span style={{ width: `${pct(r.origin, total)}%`, background: '#6B717B' }} />
    </span>
  )
}

export function OverviewScreen() {
  const current = useWorkspace((s) => s.current)!
  const updateLocal = useWorkspace((s) => s.updateLocal)
  const setScreen = useUi((s) => s.setScreen)
  const doc = current.doc
  const v = useDoc(doc)
  const [sel, setSel] = useState<string | null>(null)
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [busca, setBusca] = useState('')
  const [fechados, setFechados] = useState<Record<string, boolean>>({})

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ov = useMemo(() => buildOverview(doc), [doc, v])
  const bpById = useMemo(() => new Map(ov.blueprints.map((b) => [b.id, b])), [ov])
  const nome = (id: string) => (id === FORA ? t('Fora dos blueprints') : (bpById.get(id)?.name ?? t('Blueprint removido')))

  const vis = useMemo(() => {
    const q = norm(busca.trim())
    return ov.rows.filter((r) => {
      if (q && !norm(itemName(r.itemId)).includes(q) && !norm(nome(r.from)).includes(q)) return false
      if (filtro === 'sobra') return r.status === 'sobra'
      if (filtro === 'falta') return r.status === 'falta'
      if (filtro === 'trem') return r.train > 0.01
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ov, busca, filtro])

  const rows = ov.rows
  const nSobra = rows.filter((r) => r.status === 'sobra').length
  const nFalta = rows.filter((r) => r.status === 'falta').length
  const nTrem = rows.filter((r) => r.train > 0.01).length
  const nParado = rows.filter((r) => r.origin > 0.01).length
  const produtores = [...ov.blueprints.map((b) => b.id), FORA]
  const grupos = produtores.map((id) => ({ id, linhas: vis.filter((r) => r.from === id) })).filter((g) => g.linhas.length)
  const nProdutores = new Set(rows.filter((r) => r.from !== FORA).map((r) => r.from)).size
  const d = rows.find((r) => r.key === sel) ?? vis[0] ?? rows[0] ?? null

  const chips: [Filtro, string, number][] = [
    ['todos', t('Todos'), rows.length],
    ['sobra', t('Com sobra'), nSobra],
    ['falta', t('Em falta'), nFalta],
    ['trem', t('Vão de trem'), nTrem]
  ]

  const abrir = (bpId: string) => {
    if (bpId === FORA || !bpById.has(bpId)) return
    updateLocal(() => ({ activeBlueprintId: bpId }))
    setScreen('blueprints')
  }

  /** Selo do blueprint: o ícone dele, ou as iniciais. */
  const BpTag = ({ id }: { id: string }) => {
    const icon = id === FORA ? null : iconOf(bpById.get(id)?.icon ?? null)
    return (
      <span className="ov-bp-tag" style={{ background: icon ? 'transparent' : id === FORA ? '#3A3F47' : '#9AA1AC' }}>
        {icon ? <img src={icon} alt="" width={18} height={18} /> : id === FORA ? <Icon name="external" size={11} /> : nome(id).slice(0, 2).toUpperCase()}
      </span>
    )
  }

  /** Trens que levam os produtos de um grupo (resumo no cabeçalho). */
  const trensDo = (linhas: OvRow[]) => {
    const ids = [...new Set(linhas.flatMap((r) => Object.keys(r.trains)))]
    if (ids.length === 0) return linhas.some((r) => r.sent > 0.01 && r.from !== FORA) ? t('Sem trem') : ''
    return ids.map((id) => ov.trains[id]?.name ?? t('Trem removido')).join(' · ')
  }

  if (rows.length === 0)
    return (
      <div className="empty-ws">
        <div className="empty-card">
          <span className="empty-icon">
            <Icon name="chart" size={24} />
          </span>
          <b>{t('Nada para mostrar ainda')}</b>
          <span className="muted">
            {t('A Visão geral soma o que cada blueprint entrega. Adicione cards “Envia” nos blueprints (para outro blueprint ou para fora) e ela mostra o que é produzido, transportado, consumido e o que sobra.')}
          </span>
        </div>
      </div>
    )

  return (
    <div className="ov-screen">
      <div className="ov-head">
        <div className="ov-title">
          <h1>{t('Visão geral')}</h1>
          <span className="muted">{t('Tudo o que o workspace produz, transporta e consome, somando todos os blueprints. Valores por minuto.')}</span>
        </div>
      </div>

      <div className="ov-kpis">
        <div className="ov-kpi">
          <span className="ov-kpi-label">{t('Produtos acompanhados')}</span>
          <span className="ov-kpi-val mono">{rows.length}</span>
          <span className="ov-kpi-sub">
            {nProdutores === 1 ? t('em {n} blueprint produtor', { n: nProdutores }) : t('em {n} blueprints produtores', { n: nProdutores })}
          </span>
        </div>
        <div className="ov-kpi">
          <span className="ov-kpi-label">{t('Vão de trem')}</span>
          <span className="ov-kpi-val mono">{nTrem}</span>
          <span className="ov-kpi-sub">{t('produtos saem do blueprint de origem')}</span>
        </div>
        <div className="ov-kpi">
          <span className="ov-kpi-label">{t('Com sobra')}</span>
          <span className="ov-kpi-val mono" style={{ color: nSobra ? '#F5A524' : '#7D848F' }}>
            {nSobra}
          </span>
          <span className="ov-kpi-sub">{t('{n} parados na origem', { n: nParado })}</span>
        </div>
        <div className="ov-kpi" style={nFalta ? { borderColor: '#6B3434' } : undefined}>
          <span className="ov-kpi-label">{t('Em falta')}</span>
          <span className="ov-kpi-val mono" style={{ color: nFalta ? '#F08A8A' : '#7D848F' }}>
            {nFalta || t('Nenhum')}
          </span>
          <span className="ov-kpi-sub">{nFalta ? t('envios combinados que o blueprint não alcança') : t('todo envio combinado é atendido')}</span>
        </div>
      </div>

      <div className="ov-filters">
        <label className="ov-search">
          <Icon name="search" size={14} />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t('Filtrar produtos ou blueprints…')} aria-label={t('Filtrar produtos')} />
        </label>
        {chips.map(([id, label, n]) => (
          <button key={id} type="button" className="ov-chip" aria-pressed={filtro === id} onClick={() => setFiltro(id)}>
            {label}
            <span className="mono">{n}</span>
          </button>
        ))}
        <span className="spacer" />
        <span className="ov-legend">
          <span>
            <i style={{ background: '#6FB7E8' }} />
            {t('Usado no destino')}
          </span>
          <span>
            <i style={{ background: '#F5A524' }} />
            {t('Sobra no destino')}
          </span>
          <span>
            <i style={{ background: '#6B717B' }} />
            {t('Parado na origem')}
          </span>
        </span>
      </div>

      <div className="ov-body">
        <section className="ov-table-wrap" aria-label={t('Balanço por produto')}>
          <div className="ov-table" role="table" style={{ '--dest': Math.max(1, ov.consumers.length) } as CSSProperties}>
            <div className="ov-row ov-th" role="row">
              <span>
                {tn('Blueprint {sep} produtos entregues', { sep: <span className="ov-dim">›</span> })}
              </span>
              <span className="r">{t('Produzido')}</span>
              {/* Enviado em duas subcolunas: de trem e direto (o trem é só uma forma de enviar). */}
              <span className="ov-th-split sent">
                <span className="ov-th-group">{t('Enviado')}</span>
                <span className="r">{t('Trem')}</span>
                <span className="r">{t('Direto')}</span>
                <span className="r">{t('Total')}</span>
              </span>
              <span className="r">{t('Sobra')}</span>
              {/* Destino da produção: uma subcoluna por destino (blueprints e fora). */}
              <span className="ov-th-split dest">
                <span className="ov-th-group">{t('Destino da produção')}</span>
                {ov.consumers.length === 0 && <span className="ov-dim">—</span>}
                {ov.consumers.map((c) => (
                  <span key={c} className="ov-dest-col" title={nome(c)}>
                    {c === FORA ? t('Fora') : nome(c)}
                  </span>
                ))}
              </span>
            </div>
            {grupos.map(({ id, linhas }) => {
              const aberto = !fechados[id]
              const trens = trensDo(linhas)
              return (
                <div key={id} role="rowgroup">
                  <button type="button" className="ov-group" aria-expanded={aberto} onClick={() => setFechados((f) => ({ ...f, [id]: !f[id] }))}>
                    <Icon name="chevronRight" size={12} stroke={2.4} style={{ transform: aberto ? 'rotate(90deg)' : undefined, transition: 'transform .15s' }} />
                    <BpTag id={id} />
                    <b>{nome(id)}</b>
                    <span className="ov-dim">
                      {linhas.length === 1 ? t('{n} produto', { n: linhas.length }) : t('{n} produtos', { n: linhas.length })}
                    </span>
                    <span className="spacer" />
                    {trens && (
                      <span className="ov-trem">
                        <Icon name="train" size={14} />
                        {trens}
                      </span>
                    )}
                  </button>
                  {aberto &&
                    linhas.map((r) => (
                      <button key={r.key} type="button" role="row" className={`ov-row ov-item${r.key === d?.key ? ' sel' : ''}`} onClick={() => setSel(r.key)}>
                        <span className="ov-name">
                          <span className="ov-elbow" aria-hidden="true" />
                          <ProdIcon itemId={r.itemId} size={28} />
                          <span className="ellipsis">{itemName(r.itemId)}</span>
                        </span>
                        <span className="r mono">{fmt(r.prod)}</span>
                        <span className="r mono" style={{ color: r.train > 0.01 ? undefined : '#5F6670' }}>
                          {r.train > 0.01 ? fmt(r.train) : '—'}
                        </span>
                        <span className="r mono" style={{ color: r.sent - r.train > 0.01 ? undefined : '#5F6670' }}>
                          {r.sent - r.train > 0.01 ? fmt(r.sent - r.train) : '—'}
                        </span>
                        <span className="r mono b" style={{ color: r.sent > 0.01 ? undefined : '#5F6670' }}>
                          {r.sent > 0.01 ? fmt(r.sent) : '—'}
                        </span>
                        <span className="r mono b" style={{ color: corSobra(r) }}>
                          {sinal(r)}
                        </span>
                        {ov.consumers.length === 0 && <span className="ov-mx-cell empty">·</span>}
                        {ov.consumers.map((c) => {
                          const val = r.sentTo[c]
                          if (!val)
                            return (
                              <span key={c} className="ov-mx-cell empty">
                                ·
                              </span>
                            )
                          // Quanto mais forte a cor, maior a parte do produto que vai para lá.
                          const share = r.prod > 0 ? val / r.prod : 1
                          const waste = r.destSurplus[c] ?? 0
                          return (
                            <span
                              key={c}
                              className="ov-mx-cell mono ov-dest-cell"
                              title={waste > 0.01 ? t('{val} para {destino}, {sobra} sem uso lá', { val: fmt(val), destino: nome(c), sobra: fmt(waste) }) : t('{val} para {destino}', { val: fmt(val), destino: nome(c) })}
                              style={{ background: `rgba(111,183,232,${(0.14 + 0.6 * Math.min(1, share)).toFixed(2)})`, color: share > 0.5 ? '#0F1114' : undefined }}
                            >
                              {fmt(val)}
                              {/* Chega ao destino e ninguém usa lá. */}
                              {waste > 0.01 && <small className="ov-waste">{fmt(waste)}</small>}
                            </span>
                          )
                        })}
                      </button>
                    ))}
                </div>
              )
            })}
          </div>
          {vis.length === 0 && <div className="ov-empty">{t('Nenhum produto com esse filtro.')}</div>}
        </section>

        {d && <Detalhe r={d} nome={nome} trains={ov.trains} onOpen={abrir} />}
      </div>
    </div>
  )
}

function Detalhe({ r, nome, trains, onOpen }: { r: OvRow; nome: (id: string) => string; trains: Record<string, { name: string; color: string }>; onOpen: (bpId: string) => void }) {
  const un = rateUnit(r.itemId)
  const direto = r.sent - r.train
  const sobras = [
    ...(r.origin > 0.01 ? [{ cor: '#6B717B', txt: t('Fica em {bp}, não é enviado', { bp: nome(r.from) }), val: r.origin }] : []),
    ...Object.entries(r.destSurplus).map(([k, val]) => ({ cor: '#F5A524', txt: t('Chega em {bp} e ninguém usa', { bp: nome(k) }), val }))
  ]
  return (
    <aside className="ov-detail" aria-label={t('Detalhes do produto')}>
      <div className="ov-d-head">
        <ProdIcon itemId={r.itemId} size={42} />
        <span className="ov-d-title">
          <b>{itemName(r.itemId)}</b>
          <span className="muted small">
            {r.from === FORA ? t('Vem de fora dos blueprints') : tn('Produzido em {bp}', { bp: <span style={{ color: 'var(--text)' }}>{nome(r.from)}</span> })}
          </span>
        </span>
        {r.from !== FORA && (
          <button type="button" className="ov-open" onClick={() => onOpen(r.from)}>
            {t('Abrir')}
            <Icon name="external" size={12} stroke={2.2} />
          </button>
        )}
      </div>

      <div className="ov-d-sec">
        <Fluxo r={r} alto />
        <div className="ov-d-grid">
          {(r.from === FORA
            ? [
                [t('Entra'), fmt(r.prod), undefined],
                [t('Usado'), fmt(r.consumed), '#6FB7E8'],
                [t('Sem uso'), fmt(destSurplusOf(r)), destSurplusOf(r) > 0.01 ? '#F5A524' : undefined]
              ]
            : [
                [t('Produzido'), fmt(r.prod), undefined],
                [t('Enviado'), r.sent > 0.01 ? fmt(r.sent) : '—', undefined],
                [t('Usado no destino'), fmt(r.consumed), '#6FB7E8'],
                [r.status === 'falta' ? t('Falta') : t('Sobra na origem'), sinal(r), r.status === 'falta' || r.origin > 0.01 ? corSobra(r) : undefined]
              ]
          ).map(([label, val, color]) => (
            <div key={label}>
              <span>{label}</span>
              <b className="mono" style={{ color }}>
                {val} <i>{un}</i>
              </b>
            </div>
          ))}
        </div>
        {r.status === 'falta' && <span className="small" style={{ color: '#F08A8A' }}>{t('Os “Envia” combinam mais do que {bp} consegue mandar.', { bp: nome(r.from) })}</span>}
      </div>

      {r.from !== FORA && (
        <div className="ov-d-sec">
          <span className="eyebrow">{t('Transporte')}</span>
          {Object.entries(r.trains).map(([id, val]) => (
            <div key={id} className="ov-d-train">
              <span className="ov-d-line" style={{ background: trains[id]?.color ?? '#6B717B' }} />
              <span className="grow" style={{ gap: 2 }}>
                <b>{trains[id]?.name ?? t('Trem removido')}</b>
                <span className="muted small">{t('Sai de {bp} de trem', { bp: nome(r.from) })}</span>
              </span>
              <span className="mono" style={{ color: 'var(--text-2)' }}>
                {fmt(val)}
              </span>
            </div>
          ))}
          {direto > 0.01 && (
            <div className="ov-d-train">
              <span className="ov-d-line" style={{ background: '#3A3F47' }} />
              <span className="grow" style={{ gap: 2 }}>
                <b>{t('Direto, sem trem')}</b>
                <span className="muted small">{t('Esteira ou cano até o destino')}</span>
              </span>
              <span className="mono" style={{ color: 'var(--text-2)' }}>
                {fmt(direto)}
              </span>
            </div>
          )}
          {r.sent <= 0.01 && <span className="muted small">{t('Não sai do blueprint: nenhum “Envia” leva este produto.')}</span>}
        </div>
      )}

      <div className="ov-d-sec">
        <span className="eyebrow">{t('Para onde vai')}</span>
        {Object.keys(r.sentTo).length === 0 && <span className="muted small">{t('Não é enviado para nenhum lugar ainda.')}</span>}
        {Object.entries(r.sentTo).map(([k, val]) => (
          <div key={k} className="ov-d-cons">
            <span className="row-between small">
              <span>{k === FORA ? t('Fora dos blueprints') : nome(k)}</span>
              <span className="mono" style={{ color: 'var(--text-2)' }}>
                {fmt(val)}
                {k !== FORA && (r.destSurplus[k] ?? 0) > 0.01 && <span style={{ color: '#F5A524' }}> · {t('{n} sem uso', { n: fmt(r.destSurplus[k]) })}</span>}
              </span>
            </span>
            <span className="ov-d-consbar">
              <span style={{ width: `${pct(val, r.prod)}%` }} />
            </span>
          </div>
        ))}
      </div>

      {sobras.length > 0 && (
        <div className="ov-d-sec last">
          <span className="eyebrow">{t('Onde sobra')}</span>
          {sobras.map((s) => (
            <div key={s.txt} className="ov-d-sobra">
              <i style={{ background: s.cor }} />
              <span className="grow">{s.txt}</span>
              <b className="mono">{fmt(s.val)}</b>
            </div>
          ))}
        </div>
      )}
    </aside>
  )
}
