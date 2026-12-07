// Tela Trens e estações com os dados do workspace.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Background, BackgroundVariant, MiniMap, Panel, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow } from '@xyflow/react'
import type * as Y from 'yjs'
import { Icon } from '../../components/Icon'
import { ZoomControls } from '../../components/ZoomControls'
import { useUi } from '../../store'
import { useWorkspace } from '../../workspace'
import { iconOf } from '../../game'
import { readBlueprints, useDoc } from '../../editor/model'
import { createStation, createTrain, MODE_STYLE, removePlatform, readStations, readTrains, updateStation, type Station, type Train } from '../../editor/rail'
import { placeStations } from './layout'
import { StationPill, TrainLine, type LineEdge, type StationNode } from './MapParts'
import { TrainDetail } from './RailDetails'
import { PlatformForm, StationForm, TrainForm } from './RailForms'
import { t } from '../../i18n'

/** O que está aberto no painel da direita: trem, estação ou uma plataforma (id da plataforma). */
export type RailSel = { kind: 'trem' | 'estacao'; id: string } | { kind: 'plataforma'; id: string; stationId: string } | null

// ---------- Divisão da tela (rede × tabela) ----------
type SplitMode = 'split' | 'map' | 'table'
const SPLIT_KEY = 'factoryplan.trens.divisao'
const readSplit = (): { split: number; mode: SplitMode } => {
  try {
    const v = JSON.parse(localStorage.getItem(SPLIT_KEY) ?? '{}')
    return { split: typeof v.split === 'number' ? Math.min(0.85, Math.max(0.15, v.split)) : 0.45, mode: v.mode === 'map' || v.mode === 'table' ? v.mode : 'split' }
  } catch {
    return { split: 0.45, mode: 'split' }
  }
}

/** Altura da rede (fração da área), modo (dividido, só rede, só tabela) e arraste da divisória; salvo neste computador. */
function useSplitLayout() {
  const [state, setState] = useState(readSplit)
  const ref = useRef<HTMLElement>(null)
  const save = (next: { split: number; mode: SplitMode }) => {
    setState(next)
    try {
      localStorage.setItem(SPLIT_KEY, JSON.stringify(next))
    } catch {
      // Sem armazenamento local: vale só até fechar o app.
    }
  }
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault()
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    let last = state.split
    const move = (ev: PointerEvent) => {
      last = Math.min(0.85, Math.max(0.15, (ev.clientY - box.top) / box.height))
      setState((s) => ({ ...s, split: last }))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing-rows')
      save({ split: last, mode: 'split' })
    }
    document.body.classList.add('resizing-rows')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return { ...state, ref, startDrag, setMode: (mode: SplitMode) => save({ ...state, mode }) }
}

/** Botão Ampliar/Recolher de cada parte da tela. */
function PaneToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" className="map-toggle" aria-pressed={open} title={open ? t('Recolher e voltar à tela dividida') : t('Ampliar esta parte')} onClick={onClick}>
      <Icon name={open ? 'collapse' : 'expand'} size={14} />
      {open ? t('Recolher') : t('Ampliar')}
    </button>
  )
}

/** Nome e ícone de um blueprint (para estações e plataformas). */
export function useBlueprintInfo(doc: Y.Doc) {
  const bps = readBlueprints(doc)
  const byId = Object.fromEntries(bps.map((b) => [b.id, b]))
  return {
    list: bps,
    name: (id: string | null) => (id ? (byId[id]?.name ?? t('Blueprint removido')) : null),
    icon: (id: string | null) => (id ? iconOf(byId[id]?.icon) : null)
  }
}

export function RailScreen() {
  const doc = useWorkspace((s) => s.current!.doc)
  useDoc(doc)
  const stations = readStations(doc)
  const layout = useSplitLayout()
  const trains = readTrains(doc)
  const [sel, setSel] = useState<RailSel>(null)
  const [tab, setTab] = useState<'trens' | 'estacoes'>(trains.length || !stations.length ? 'trens' : 'estacoes')

  // A seleção some se o item foi excluído (por você ou por outra pessoa).
  const train = sel?.kind === 'trem' ? (trains.find((tr) => tr.id === sel.id) ?? null) : null
  const station = sel?.kind === 'estacao' ? (stations.find((s) => s.id === sel.id) ?? null) : null
  const platSt = sel?.kind === 'plataforma' ? (stations.find((s) => s.id === sel.stationId) ?? null) : null
  const platIndex = sel?.kind === 'plataforma' && platSt ? platSt.platforms.findIndex((p) => p.id === sel.id) : -1
  // Delete com uma plataforma selecionada (fora de campos de texto) remove a plataforma.
  useEffect(() => {
    if (!platSt || platIndex < 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete') return
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      removePlatform(doc, platSt.id, platIndex)
      setSel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc, platSt, platIndex])
  // O centro mostra sempre a linha (trem) escolhida; clicar numa estação só abre o painel dela à
  // direita, sem trocar o que está no centro.
  const [viewId, setViewId] = useState<string | null>(null)
  const viewTrain = trains.find((tr) => tr.id === viewId) ?? trains[0] ?? null
  const select = (s: RailSel) => {
    setSel(s)
    if (s?.kind === 'trem') setViewId(s.id)
    if (s) setTab(s.kind === 'trem' ? 'trens' : 'estacoes')
  }

  // Veio de um link (ex.: um alerta da Verificação): abre já com o trem ou a estação selecionado.
  useEffect(() => {
    const f = useUi.getState().railFocus
    if (!f) return
    useUi.getState().setRailFocus(null)
    select(f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="screen">
      <RailList doc={doc} tab={tab} setTab={setTab} stations={stations} trains={trains} sel={sel} viewId={viewTrain?.id ?? null} select={select} />
      {/* Tela dividida: rede em cima, tabela da linha embaixo; a divisória arrasta e cada parte amplia. */}
      <main className={`rail-main rail-split mode-${layout.mode}`} ref={layout.ref}>
        {layout.mode !== 'table' && (
          <div className="rail-pane top" style={layout.mode === 'split' ? { height: `${layout.split * 100}%` } : undefined}>
            <RailMapCard doc={doc} stations={stations} trains={trains} sel={sel} viewTrain={viewTrain} select={select} mode={layout.mode} toggle={() => layout.setMode(layout.mode === 'map' ? 'split' : 'map')} />
          </div>
        )}
        {layout.mode === 'split' && <div className="rail-splitter" role="separator" aria-orientation="horizontal" title={t('Arraste para mudar o tamanho')} onPointerDown={layout.startDrag} />}
        {layout.mode !== 'map' && (
        <div className="rail-pane bottom">
          {viewTrain ? (
            <TrainDetail
              doc={doc}
              train={viewTrain}
              stations={stations}
              select={select}
              selectedPlatform={sel?.kind === 'plataforma' ? sel.id : null}
              actions={<PaneToggle open={layout.mode === 'table'} onClick={() => layout.setMode(layout.mode === 'table' ? 'split' : 'table')} />}
            />
          ) : (
            <section className="rail-card rail-empty">
              <Icon name="train" size={22} color="#9AA1AC" />
              <b>{stations.length ? t('Nenhum trem ainda') : t('Nenhuma estação ou trem ainda')}</b>
              <span className="muted">
                {stations.length
                  ? t('Crie um trem na aba Trens: aqui aparece a linha, com o que cada vagão faz em cada parada.')
                  : t('Crie um trem e vá montando a rota aqui; as estações podem ser criadas direto na linha.')}
              </span>
            </section>
          )}
        </div>
        )}
      </main>
      {(train || station || platIndex >= 0) && (
        <aside className="rail-form">
          <div className="card-panel-head">
            <h2>{train ? t('Editar trem') : station ? t('Editar estação') : t('Editar plataforma')}</h2>
            <button type="button" className="close-btn" title={t('Fechar o painel')} onClick={() => setSel(null)}>
              {t('Fechar')}
              <Icon name="close" size={13} stroke={2.4} />
            </button>
          </div>
          {train && <TrainForm key={train.id} doc={doc} train={train} stations={stations} onDeleted={() => setSel(null)} />}
          {station && <StationForm key={station.id} doc={doc} station={station} onDeleted={() => setSel(null)} />}
          {platSt && platIndex >= 0 && (
            <PlatformForm key={sel!.id} doc={doc} station={platSt} index={platIndex} onDeleted={() => setSel(null)} onOpenStation={() => select({ kind: 'estacao', id: platSt.id })} />
          )}
        </aside>
      )}
    </div>
  )
}

function RailList({ doc, tab, setTab, stations, trains, sel, viewId, select }: { doc: Y.Doc; tab: 'trens' | 'estacoes'; setTab: (tab: 'trens' | 'estacoes') => void; stations: Station[]; trains: Train[]; sel: RailSel; viewId: string | null; select: (s: RailSel) => void }) {
  const [q, setQ] = useState('')
  const bp = useBlueprintInfo(doc)
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const match = (s: string) => norm(s).includes(norm(q.trim()))
  const byId = Object.fromEntries(stations.map((s) => [s.id, s]))
  const shownTrains = trains.filter((tr) => match(tr.name) || tr.route.some((id) => match(byId[id]?.name ?? '')))
  const shownStations = stations.filter((s) => match(s.name) || match(bp.name(s.blueprintId) ?? ''))

  return (
    <aside className="rail-list">
      <div className="rail-list-top">
        <div role="tablist" aria-label={t('Cadastros')} className="segmented" style={{ gridTemplateColumns: '1fr 1fr', background: 'var(--field-2)' }}>
          <button type="button" role="tab" aria-selected={tab === 'trens'} aria-pressed={tab === 'trens'} onClick={() => setTab('trens')}>
            {t('Trens · {n}', { n: trains.length })}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'estacoes'} aria-pressed={tab === 'estacoes'} onClick={() => setTab('estacoes')}>
            {t('Estações · {n}', { n: stations.length })}
          </button>
        </div>
        <label className="search-sm">
          <Icon name="search" size={14} />
          <input type="search" placeholder={t('Buscar')} aria-label={t('Buscar trens ou estações')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      <div className="rail-list-body">
        {tab === 'trens' &&
          shownTrains.map((tr) => (
            <button key={tr.id} type="button" className="rail-row" aria-current={viewId === tr.id} onClick={() => select({ kind: 'trem', id: tr.id })}>
              <span className="line-bar" style={{ background: tr.color }} />
              <span className="grow" style={{ gap: 4 }}>
                <b>{tr.name || t('Sem nome')}</b>
                <span className="muted small">
                  {tr.locos === 1 ? t('{n} locomotiva', { n: tr.locos }) : t('{n} locomotivas', { n: tr.locos })} · {tr.wagons.length === 1 ? t('{n} vagão', { n: tr.wagons.length }) : t('{n} vagões', { n: tr.wagons.length })}
                </span>
                <span className="small" style={{ color: 'var(--text-2)' }}>
                  {tr.route.length ? (tr.routeMode === 'vaivem' ? `${tr.route.map((id) => byId[id]?.name ?? '?').join(' ⇄ ')}` : `${tr.route.map((id) => byId[id]?.name ?? '?').join(' → ')} ↺`) : t('Sem paradas')}
                </span>
              </span>
            </button>
          ))}
        {tab === 'estacoes' &&
          shownStations.map((s) => (
            <button key={s.id} type="button" className="rail-row center" aria-current={sel?.kind === 'estacao' && sel.id === s.id} onClick={() => select({ kind: 'estacao', id: s.id })}>
              <span className="thumb" style={{ width: 36, height: 36 }}>
                {bp.icon(s.blueprintId) ? <img src={bp.icon(s.blueprintId)!} alt="" width={28} height={28} /> : <Icon name="train" size={16} color="#9AA1AC" />}
              </span>
              <span className="grow" style={{ gap: 4 }}>
                <b>{s.name || t('Sem nome')}</b>
                <span className="muted small ellipsis">{bp.name(s.blueprintId) ?? t('Sem blueprint (ponto de coleta)')}</span>
                <span className="plat-strip" aria-label={s.platforms.map((p, i) => t('Plataforma {n}: {modo}', { n: i + 1, modo: t(MODE_STYLE[p.mode].label) })).join(', ')}>
                  {s.platforms.map((p) => (
                    <span key={p.id} style={{ background: MODE_STYLE[p.mode].fg }} />
                  ))}
                </span>
              </span>
            </button>
          ))}
        {q && (tab === 'trens' ? shownTrains : shownStations).length === 0 && <span className="muted small" style={{ padding: '4px 6px' }}>{t('Nada encontrado.')}</span>}
        <button
          type="button"
          className="btn-dashed rail-new"
          onClick={() => {
            if (tab === 'trens') select({ kind: 'trem', id: createTrain(doc, t('Linha {n}', { n: trains.length + 1 })) })
            else select({ kind: 'estacao', id: createStation(doc, t('Estação {n}', { n: stations.length + 1 })) })
          }}
        >
          {tab === 'trens' ? t('+ Novo trem') : t('+ Nova estação')}
        </button>
      </div>

      <div className="rail-legend">
        {(['carga', 'descarga', 'vazia'] as const).map((m) => (
          <span key={m}>
            <span style={{ background: MODE_STYLE[m].fg }} />
            {m === 'vazia' ? t('Vazia (passagem)') : t(MODE_STYLE[m].label)}
          </span>
        ))}
      </div>
    </aside>
  )
}

// ---------- Mapa da rede ----------
const nodeTypes = { station: StationPill }
const edgeTypes = { line: TrainLine }

// Cada trecho de cada linha vira uma ligação. No circular, a volta (última → primeira) é tracejada;
// no vai e volta, não há volta: cada trecho tem setas nos dois sentidos.
// Trechos repetidos entre linhas diferentes ganham faixas laterais.
function buildEdges(trains: Train[], selTrainId: string | null): LineEdge[] {
  const usage: Record<string, number> = {}
  const edges: LineEdge[] = []
  for (const t of trains) {
    const n = t.route.length
    const vaivem = t.routeMode === 'vaivem'
    for (let i = 0; i < (vaivem ? n - 1 : n); i++) {
      const from = t.route[i]
      const to = t.route[(i + 1) % n]
      if (n < 2 || from === to) continue
      const key = [from, to].sort().join('|')
      const lane = usage[key] ?? 0
      usage[key] = lane + 1
      edges.push({
        id: `${t.id}-${i}`,
        type: 'line',
        source: from,
        target: to,
        selectable: false,
        focusable: false,
        data: { color: t.color, returnLeg: !vaivem && i === n - 1, both: vaivem, lane, op: !selTrainId || selTrainId === t.id ? 1 : 0.25 }
      })
    }
  }
  return edges
}

function RailMapCard({ mode, toggle, ...props }: { doc: Y.Doc; stations: Station[]; trains: Train[]; sel: RailSel; viewTrain: Train | null; select: (s: RailSel) => void; mode: SplitMode; toggle: () => void }) {
  return (
    <section className="rail-card map-card">
      <div className="row-between">
        <h2 style={{ fontSize: 15 }}>{t('Rede ferroviária')}</h2>
        <span className="map-legend">
          <span className="muted">{props.stations.length ? t('Arraste as estações para montar o mapa') : t('As estações aparecem aqui')}</span>
          {props.trains.map((tr) => (
            <span key={tr.id}>
              <span style={{ background: tr.color }} />
              {tr.name}
            </span>
          ))}
          <PaneToggle open={mode === 'map'} onClick={toggle} />
        </span>
      </div>
      <div className="map">
        <ReactFlowProvider>
          <MapCanvas {...props} mode={mode} />
        </ReactFlowProvider>
      </div>
    </section>
  )
}

function MapCanvas({ doc, stations, trains, sel, viewTrain, select, mode }: { doc: Y.Doc; stations: Station[]; trains: Train[]; sel: RailSel; viewTrain: Train | null; select: (s: RailSel) => void; mode: SplitMode }) {
  const expanded = mode
  const { fitView } = useReactFlow()
  const bp = useBlueprintInfo(doc)
  const [nodes, setNodes, onNodesChange] = useNodesState<StationNode>([])

  // Estações do documento → nós. Posição salva, ou automática perto das vizinhas de rota; durante
  // o arraste vale a posição do próprio mapa.
  const key = JSON.stringify(stations.map((s) => [s.id, s.name, s.blueprintId, s.mapPos, s.platforms.map((p) => p.mode)])) + JSON.stringify(trains.map((t) => t.route))
  useEffect(() => {
    const pos = placeStations(
      stations.map((s) => ({ id: s.id, pos: s.mapPos })),
      trains
    )
    setNodes((prev) =>
      stations.map((s) => {
        const old = prev.find((n) => n.id === s.id)
        return {
          id: s.id,
          type: 'station',
          position: old?.dragging ? old.position : pos[s.id],
          measured: old?.measured,
          data: { name: s.name, icon: bp.icon(s.blueprintId), modes: s.platforms.map((p) => p.mode), routeNum: null, numColor: '#F5A524', dim: false, selected: false }
        }
      })
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setNodes])

  // Reenquadra quando o mapa cresce/encolhe e quando a primeira estação aparece.
  const lastExpanded = useRef(expanded)
  useEffect(() => {
    if (lastExpanded.current === expanded) return
    lastExpanded.current = expanded
    const t = setTimeout(() => fitView({ padding: 0.2, duration: 250, maxZoom: 1 }), 300)
    return () => clearTimeout(t)
  }, [expanded, fitView])
  const hadStations = useRef(stations.length > 0)
  useEffect(() => {
    if (!hadStations.current && stations.length) {
      hadStations.current = true
      setTimeout(() => fitView({ padding: 0.4, duration: 250, maxZoom: 1 }), 50)
    }
  }, [stations.length, fitView])

  const selTrain = viewTrain
  const edges = useMemo(() => buildEdges(trains, selTrain?.id ?? null), [trains, selTrain])
  const view = useMemo<StationNode[]>(
    () =>
      nodes.map((n) => {
        const idx = selTrain ? selTrain.route.indexOf(n.id) : -1
        return { ...n, data: { ...n.data, routeNum: idx >= 0 ? idx + 1 : null, numColor: selTrain?.color ?? '#F5A524', dim: !!selTrain && idx < 0, selected: sel?.kind === 'estacao' && sel.id === n.id } }
      }),
    [nodes, selTrain, sel]
  )

  return (
    <ReactFlow<StationNode, LineEdge>
      nodes={view}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onNodeClick={(_, node) => select({ kind: 'estacao', id: node.id })}
      // Arrastar uma estação salva a posição dela no workspace.
      // As estações ainda em posição automática também ficam onde estão (senão elas se
      // reorganizariam em volta da que foi movida).
      onNodeDragStop={(_, node, dragged) => {
        const moved = new Map((dragged.length ? dragged : [node]).map((n) => [n.id, n.position]))
        const saved = new Set(stations.filter((s) => s.mapPos).map((s) => s.id))
        doc.transact(() => {
          for (const n of nodes) {
            const p = moved.get(n.id) ?? (saved.has(n.id) ? null : n.position)
            if (p) updateStation(doc, n.id, { mapPos: { x: Math.round(p.x), y: Math.round(p.y) } })
          }
        })
      }}
      fitView
      fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
      minZoom={0.3}
      maxZoom={2}
      nodesConnectable={false}
      proOptions={{ hideAttribution: true }}
      colorMode="dark"
    >
      <Background variant={BackgroundVariant.Dots} gap={18} size={1.2} color="#23272E" bgColor="#121418" />
      {/* Minimapa e zoom iguais aos do board dos blueprints: canto inferior esquerdo, zoom em cima. */}
      <MiniMap
        position="bottom-left"
        style={{ width: 156, height: 92 }}
        offsetScale={0}
        pannable
        zoomable
        className="minimap padded"
        bgColor="#1B1E23"
        maskColor="rgba(10, 11, 14, 0.62)"
        maskStrokeWidth={0}
        nodeColor={(n) => (selTrain?.route.includes(n.id) ? selTrain.color : '#4A505A')}
        nodeBorderRadius={2}
      />
      <Panel position="bottom-left" className="zoom-panel-wrap above-minimap">
        <ZoomControls fitPadding={0.2} />
      </Panel>
    </ReactFlow>
  )
}
