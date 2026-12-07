import type * as Y from 'yjs'
import { Icon } from '../../components/Icon'
import { iconOf, itemName } from '../../game'
import { useEffect, useState, type ReactNode } from 'react'
import { addPlatform, cargoLabel, createStation, MODE_STYLE, movePlatform, platformItems, removePlatform, updatePlatform, updateTrain, type CargoType, type PlatMode, type Station, type Train } from '../../editor/rail'
import { IconSelect } from '../../editor/IconSelect'
import { useBlueprintInfo, type RailSel } from './RailScreen'
import { t } from '../../i18n'
// Ícones do próprio jogo (locomotiva e vagão de carga).
import locoIcon from '@icons/maquinas/electric-locomotive.png'
import wagonIcon from '@icons/maquinas/freight-car.png'

/**
 * Problemas de tipo de um trem: o vagão N para na plataforma N de cada parada, e o tipo (item ou
 * líquido) precisa ser o mesmo. Plataforma vazia não tem tipo (qualquer vagão passa). Estação sem a
 * plataforma N não é problema: o vagão N fica fora da plataforma e só passa.
 */
export function wagonIssues(train: Train, stations: Station[]): string[] {
  const byId = Object.fromEntries(stations.map((s) => [s.id, s]))
  const out: string[] = []
  for (const sid of train.route) {
    const st = byId[sid]
    if (!st) continue
    train.wagons.forEach((w, i) => {
      const p = st.platforms[i]
      // Estação sem a plataforma N: o vagão N fica fora da plataforma e só passa (não é erro).
      if (p && p.mode !== 'vazia' && p.type !== w) out.push(t('{estacao}: plataforma {n} é de {tipo} e o vagão {n} é de {tipoVagao}.', { estacao: st.name, n: i + 1, tipo: t(cargoLabel(p.type)).toLowerCase(), tipoVagao: t(cargoLabel(w)).toLowerCase() }))
    })
  }
  for (const i of unloadMissing(train, stations)) out.push(t('Vagão {n}: é carregado, mas nenhuma estação da linha tem a plataforma {n} de descarga.', { n: i + 1 }))
  return out
}

/** Vagões carregados em alguma parada que não têm onde descarregar (nenhuma plataforma N de descarga na linha). */
export function unloadMissing(train: Train, stations: Station[]): Set<number> {
  const stops = train.route.map((sid) => stations.find((s) => s.id === sid)).filter((s): s is Station => !!s)
  const out = new Set<number>()
  train.wagons.forEach((_, i) => {
    const loads = stops.some((st) => st.platforms[i]?.mode === 'carga')
    if (loads && !stops.some((st) => st.platforms[i]?.mode === 'descarga')) out.add(i)
  })
  return out
}

/**
 * Cria as plataformas que faltam na estação até a do vagão (as do meio ficam vazias). A nova
 * plataforma do vagão já nasce com o tipo dele.
 */
function ensurePlatform(doc: Y.Doc, st: Station, index: number, type: CargoType): void {
  doc.transact(() => {
    for (let i = st.platforms.length; i <= index; i++) addPlatform(doc, st.id)
    updatePlatform(doc, st.id, index, { type })
  })
}

/** Estação nova para o fim da rota do trem, com uma plataforma vazia. */
function createStopStation(doc: Y.Doc, train: Train, count: number): void {
  doc.transact(() => {
    const id = createStation(doc, t('Estação {n}', { n: count + 1 }))
    // Nasce com uma plataforma só, vazia (como em qualquer estação nova); com o tipo do vagão 1.
    if (train.wagons[0]) updatePlatform(doc, id, 0, { type: train.wagons[0] })
    updateTrain(doc, train.id, { route: [...train.route, id] })
  })
}

function AddPlatformBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="cell-add" title={label} aria-label={label} onClick={onClick}>
      <Icon name="plus" size={12} stroke={2.6} />
    </button>
  )
}

/** O que o vagão faz numa parada: depende da plataforma de mesmo número. */
function wagonAtStop(st: Station, wi: number) {
  const p = st.platforms[wi]
  const mode = p ? p.mode : 'vazia'
  return { ...MODE_STYLE[mode], missing: !p }
}

export function TrainDetail({ doc, train, stations, select, actions, selectedPlatform = null }: { doc: Y.Doc; train: Train; stations: Station[]; select: (s: RailSel) => void; actions?: ReactNode; selectedPlatform?: string | null }) {
  const bp = useBlueprintInfo(doc)
  const byId = Object.fromEntries(stations.map((s) => [s.id, s]))
  // Colunas: os vagões e, depois deles, as plataformas a mais de alguma parada (sem vagão para elas).
  const nCols = Math.max(1, train.wagons.length, ...train.route.map((id) => byId[id]?.platforms.length ?? 0))
  const cols: (CargoType | null)[] = Array.from({ length: nCols }, (_, i) => train.wagons[i] ?? null)
  // Última coluna estreita: o + da estação que já tem plataforma em todas as colunas.
  const gridCols = `180px repeat(${nCols}, minmax(210px, 1fr)) 30px`
  // Arraste de plataforma dentro da mesma estação (na linha da parada).
  const [drag, setDrag] = useState<{ st: string; i: number } | null>(null)
  const [over, setOver] = useState<number | null>(null)
  // Arraste das paradas (ordem da rota), com prévia: as linhas já aparecem na ordem de quando soltar.
  const [dragStop, setDragStop] = useState<number | null>(null)
  const [overStop, setOverStop] = useState<number | null>(null)
  const [dragH, setDragH] = useState<number | null>(null)
  const stopPreview = dragStop !== null && overStop !== null
  const routeView = [...train.route]
  if (stopPreview) routeView.splice(overStop!, 0, ...routeView.splice(dragStop!, 1))
  const dropStop = () => {
    if (stopPreview && overStop !== dragStop) updateTrain(doc, train.id, { route: routeView })
    setDragStop(null)
    setOverStop(null)
  }
  const dropAt = (stationId: string) => {
    if (drag?.st === stationId && over !== null && over !== drag.i) movePlatform(doc, stationId, drag.i, over)
    setDrag(null)
    setOver(null)
  }
  const issues = wagonIssues(train, stations)
  const noUnload = unloadMissing(train, stations)
  // Vagão selecionado no cabeçalho: Delete exclui (fora de campos de texto); clicar fora tira a seleção.
  const [pickedWagon, setPickedWagon] = useState<number | null>(null)
  useEffect(() => {
    if (pickedWagon === null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete') return
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      updateTrain(doc, train.id, { wagons: train.wagons.filter((_, j) => j !== pickedWagon) })
      setPickedWagon(null)
    }
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.consist-head .wagon')) setPickedWagon(null)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [doc, train, pickedWagon])

  return (
    <section className="rail-card train-detail" style={{ gap: 16, padding: 16 }}>
      <div className="detail-title">
        <span className="dot" style={{ width: 12, height: 12, borderRadius: 6, background: train.color }} />
        <h2>{train.name || t('Sem nome')}</h2>
        {/* Percurso da linha: circular ou vai e volta. */}
        <span className="route-mode" role="group" aria-label={t('Percurso')}>
          {(
            [
              ['circular', t('↺ Circular')],
              ['vaivem', t('⇄ Vai e volta')]
            ] as const
          ).map(([m, text]) => (
            <button key={m} type="button" aria-pressed={train.routeMode === m} onClick={() => updateTrain(doc, train.id, { routeMode: m })}>
              {text}
            </button>
          ))}
        </span>
        {actions && <span className="detail-actions">{actions}</span>}
      </div>

      <div className="detail-block route-block">
        {/* Só as paradas rolam: o cabeçalho (locomotiva e vagões) fica fixo no topo e a coluna das
            paradas fica fixa à esquerda. */}
        <div className="route-scroll">
            <div className="route-grid">
              {/* Cabeçalho: a locomotiva sobre a coluna das paradas e cada vagão sobre a sua coluna. */}
              <div className="route-row head consist-head" style={{ gridTemplateColumns: gridCols }}>
                {/* Locomotiva e vagões: clicar volta a mostrar o painel da linha à direita. */}
                <button type="button" className="loco game" style={{ background: train.color }} title={t('Editar a linha')} onClick={() => select({ kind: 'trem', id: train.id })}>
                  <img src={locoIcon} alt="" className="game-icon" />
                  <span>{t('Locomotiva ×{n}', { n: train.locos })}</span>
                </button>
                {cols.map((w, i) =>
                  w ? (
                    <div
                      key={i}
                      role="button"
                      tabIndex={0}
                      className={`wagon game${pickedWagon === i ? ' picked' : ''}`}
                      title={t('Clique para selecionar (Delete exclui o vagão)')}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('.wagon-toggle')) return
                        select({ kind: 'trem', id: train.id })
                        setPickedWagon(i)
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && select({ kind: 'trem', id: train.id })}
                    >
                      <span className="wagon-img">
                        <img src={wagonIcon} alt="" className="game-icon" />
                        {/* No jogo o vagão é o mesmo; o tipo vem da plataforma. Aqui, uma marca indica líquido. */}
                        {w === 'liquido' && <span className="wagon-fluid" title={t('Líquido')}>💧</span>}
                      </span>
                      <span className="wagon-text">
                        <b className="small">{t('Vagão {n}', { n: i + 1 })}</b>
                        <span className="muted" style={{ fontSize: 10 }}>
                          {t(cargoLabel(w))}
                        </span>
                      </span>
                      {/* Tipo do vagão: um botão que alterna item ↔ líquido a cada clique. */}
                      <TypeToggle type={w} onChange={(c) => updateTrain(doc, train.id, { wagons: train.wagons.map((x, j) => (j === i ? c : x)) })} />
                    </div>
                  ) : (
                    // Coluna sem vagão (plataformas a mais): vazia; a primeira tem um + pequeno que cria o vagão.
                    <span key={i} className="no-wagon-head">
                      {i === train.wagons.length && (
                        <button type="button" className="cell-add" title={t('Criar o vagão {n}', { n: i + 1 })} aria-label={t('Criar o vagão {n}', { n: i + 1 })} onClick={() => updateTrain(doc, train.id, { wagons: [...train.wagons, train.wagons[train.wagons.length - 1] ?? 'item'] })}>
                          <Icon name="plus" size={12} stroke={2.6} />
                        </button>
                      )}
                    </span>
                  )
                )}
                {/* Todas as colunas com vagão: o + fica depois do último, para criar mais um. */}
                <span className="no-wagon-head">
                  {train.wagons.length >= nCols && (
                    <button type="button" className="cell-add" title={t('Criar o vagão {n}', { n: train.wagons.length + 1 })} aria-label={t('Criar o vagão {n}', { n: train.wagons.length + 1 })} onClick={() => updateTrain(doc, train.id, { wagons: [...train.wagons, train.wagons[train.wagons.length - 1] ?? 'item'] })}>
                      <Icon name="plus" size={12} stroke={2.6} />
                    </button>
                  )}
                </span>
              </div>
              {train.route.length === 0 && <span className="muted small" style={{ padding: '6px 2px' }}>{t('Sem paradas ainda. Adicione as estações abaixo, na ordem da rota.')}</span>}
              {routeView.map((sid, i) => {
                const st = byId[sid]
                if (!st) return null
                // A parada arrastada vira uma faixa tracejada no lugar onde vai ficar.
                if (stopPreview && sid === train.route[dragStop!])
                  return (
                    <div
                      key={`${sid}-${i}`}
                      className="route-row stop-ghost"
                      style={{ gridTemplateColumns: gridCols }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        setOverStop(i)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        dropStop()
                      }}
                    >
                      <div className="stop-ghost-box" style={dragH ? { height: dragH } : undefined} />
                    </div>
                  )
                const n = st.platforms.length
                const previewing = drag?.st === st.id && over !== null && over < n
                const order = Array.from({ length: n }, (_, k) => k)
                if (previewing) order.splice(over!, 0, ...order.splice(drag!.i, 1))
                return (
                  <div
                    key={`${sid}-${i}`}
                    className="route-row"
                    style={{ gridTemplateColumns: gridCols }}
                    onDragOver={(e) => {
                      if (dragStop === null) return
                      e.preventDefault()
                      setOverStop(i)
                    }}
                    onDrop={(e) => {
                      if (dragStop === null) return
                      e.preventDefault()
                      dropStop()
                    }}
                  >
                    {/* A estação: clique abre o painel dela; arraste muda a ordem da rota. */}
                    <button
                      type="button"
                      className={`stop-btn${dragStop !== null && train.route[dragStop] === sid ? ' dragging' : ''}`}
                      draggable
                      title={t('Clique para editar a estação · arraste para mudar a ordem da rota')}
                      onClick={() => select({ kind: 'estacao', id: sid })}
                      onDragStart={(e) => {
                        e.stopPropagation()
                        setDragStop(train.route.indexOf(sid))
                        setDragH(((e.currentTarget as HTMLElement).closest('.route-row') as HTMLElement).getBoundingClientRect().height)
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragEnd={() => {
                        setDragStop(null)
                        setOverStop(null)
                      }}
                    >
                      <span className="stop-num static" style={{ background: train.color }}>
                        {i + 1}
                      </span>
                      <span className="grow">
                        <b className="ellipsis" style={{ fontSize: 12 }}>
                          {st.name}
                        </b>
                        <span className="stop-bp muted" style={{ fontSize: 10 }}>
                          {bp.icon(st.blueprintId) && <img src={bp.icon(st.blueprintId)!} alt="" />}
                          <span className="ellipsis">{bp.name(st.blueprintId) ?? t('Sem blueprint')}</span>
                        </span>
                      </span>
                    </button>
                    {cols.map((wagon, wi) => {
                      // Durante o arraste, as plataformas aparecem na ordem que ficaria ao soltar.
                      const pi = wi < st.platforms.length ? order[wi] : wi
                      const w: CargoType = wagon ?? st.platforms[pi]?.type ?? 'item'
                      const c = wagonAtStop(st, pi)
                      const wrong = !!wagon && !c.missing && st.platforms[pi].mode !== 'vazia' && (st.platforms[pi].type !== w || (st.platforms[pi].mode === 'carga' && noUnload.has(pi)))
                      // Sem a plataforma: erro só se o vagão é carregado em alguma parada; senão ele só passa.
                      // Sem a plataforma: célula vazia (o vagão só passa). Só a primeira que falta tem um +
                      // pequeno, que cria a próxima plataforma.
                      if (c.missing)
                        return (
                          <div key={wi} className="route-cell missing">
                            {wi === st.platforms.length && <AddPlatformBtn onClick={() => ensurePlatform(doc, st, wi, w)} label={t('Criar a plataforma {n} na {estacao}', { n: wi + 1, estacao: st.name })} />}
                          </div>
                        )
                      // A plataforma arrastada vira um quadro tracejado no lugar onde vai ficar.
                      if (previewing && drag!.i === pi)
                        return (
                          <div
                            key={wi}
                            className="route-cell plat-ghost"
                            style={dragH ? { height: dragH, minHeight: 0 } : undefined}
                            onDragOver={(e) => {
                              e.preventDefault()
                              setOver(wi)
                            }}
                            onDrop={(e) => {
                              e.preventDefault()
                              dropAt(st.id)
                            }}
                          />
                        )
                      return (
                        <div
                          key={wi}
                          className={`route-cell plat-cell${wrong ? ' bad' : ''}${selectedPlatform === st.platforms[pi].id ? ' picked' : ''}${wagon ? '' : ' no-wagon'}${drag?.st === st.id && drag.i === pi ? ' dragging' : ''}`}
                          style={{ borderColor: wrong ? '#7A3B3F' : c.bd, background: c.bg }}
                          draggable
                          title={t('Arraste para mudar a ordem das plataformas desta estação')}
                          onDragStart={(e) => {
                            setDrag({ st: st.id, i: pi })
                            // O quadro tracejado fica com a altura exata da célula (a linha não muda de tamanho).
                            setDragH((e.currentTarget as HTMLElement).getBoundingClientRect().height)
                            e.dataTransfer.effectAllowed = 'move'
                          }}
                          onDragOver={(e) => {
                            if (drag?.st !== st.id) return
                            e.preventDefault()
                            setOver(wi)
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            dropAt(st.id)
                          }}
                          onDragEnd={() => {
                            setDrag(null)
                            setOver(null)
                          }}
                          // Clicar na célula (fora dos botões) abre as opções só desta plataforma.
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('button, .plat-menu')) return
                            select({ kind: 'plataforma', id: st.platforms[pi].id, stationId: st.id })
                          }}
                        >
                          {/* Linha 1: o modo e os ajustes rápidos (modo e remover). */}
                          <div className="plat-cell-top">
                            {/* Título: abre um menu com o fluxo (carga, descarga, vazia). */}
                            <PlatTagMenu doc={doc} st={st} pi={pi} wagonType={w} />
                            {/* Tipo: o mesmo botão dos vagões, alterna item ↔ líquido. */}
                            {st.platforms[pi].mode !== 'vazia' && (
                              <TypeToggle type={st.platforms[pi].type} onChange={(c) => updatePlatform(doc, st.id, pi, { type: c })} />
                            )}
                          </div>
                          {/* Linha 2: só os ícones dos produtos (o nome aparece ao passar o mouse). Com "Todos",
                              os produtos de saída (ou de entrada) do blueprint da plataforma. */}
                          <div className="plat-cell-item">
                            {st.platforms[pi].mode === 'vazia' ? (
                              <span className="ellipsis muted">{t('passa direto')}</span>
                            ) : (
                              platformItems(doc, st.platforms[pi]).map((id) =>
                                iconOf(id) ? <img key={id} src={iconOf(id)!} alt={itemName(id)} title={itemName(id)} /> : <span key={id} className="ellipsis">{itemName(id)}</span>
                              )
                            )}
                          </div>
                        </div>
                      )
                    })}
                    {/* Estação com plataforma para todos os vagões: o + fica depois da última. */}
                    <div className="route-plus">
                      {st.platforms.length >= nCols && <AddPlatformBtn onClick={() => addPlatform(doc, st.id)} label={t('Criar mais uma plataforma na {estacao}', { estacao: st.name })} />}
                    </div>
                  </div>
                )
              })}
            </div>
        </div>
        {/* Acrescenta uma parada no fim da rota sem ir até o painel. */}
        <div className="route-add">
          {stations.some((s) => !train.route.includes(s.id)) ? (
            <IconSelect
              key={train.route.length}
              size="panel"
              ariaLabel={t('Adicionar parada')}
              options={stations.filter((s) => !train.route.includes(s.id)).map((s) => ({ id: s.id, label: s.name, icon: bp.icon(s.blueprintId), letter: s.name.trim().charAt(0).toUpperCase() || '?' }))}
              value={null}
              onChange={(id) => id && updateTrain(doc, train.id, { route: [...train.route, id] })}
              placeholder={t('+ Adicionar parada…')}
              searchPlaceholder={t('Buscar estação')}
            />
          ) : (
            stations.length > 0 && <span className="muted small">{t('Todas as estações já estão na rota.')}</span>
          )}
          {/* Cria uma estação nova (uma plataforma vazia) e já põe no fim da rota. */}
          <button type="button" className="btn-dashed route-new" onClick={() => createStopStation(doc, train, stations.length)}>
            {t('+ Nova estação')}
          </button>
        </div>
        {train.route.length > 0 &&
          (issues.length ? (
            <div className="rail-issues">
              {issues.map((msg) => (
                <span key={msg} className="bad-line">
                  <Icon name="alert" size={13} stroke={2.2} />
                  {msg}
                </span>
              ))}
            </div>
          ) : (
            <span className="ok-line">
              <Icon name="check" size={14} stroke={2.6} />
              {t('Os tipos dos vagões batem com as plataformas de todas as paradas.')}
            </span>
          ))}
      </div>
    </section>
  )
}

// ---------- Ajustes rápidos na tabela ----------
type PlatQuick = { doc: Y.Doc; st: Station; pi: number; wagonType: CargoType }

/** Muda o fluxo; ao sair de "vazia", a plataforma pega o tipo do vagão. */
function setMode(doc: Y.Doc, st: Station, pi: number, wagonType: CargoType, m: PlatMode) {
  const p = st.platforms[pi]
  updatePlatform(doc, st.id, pi, m === 'vazia' ? { mode: m } : { mode: m, type: p.mode === 'vazia' ? wagonType : p.type })
}

/** Botão do tipo (vagões e plataformas): mostra o tipo atual e alterna item ↔ líquido a cada clique. */
function TypeToggle({ type, onChange }: { type: CargoType; onChange: (c: CargoType) => void }) {
  const next: CargoType = type === 'item' ? 'liquido' : 'item'
  return (
    <button type="button" className={`wagon-toggle ${type}`} title={t('{tipo} — clique para trocar para {outro}', { tipo: t(cargoLabel(type)), outro: t(cargoLabel(next)).toLowerCase() })} onClick={() => onChange(next)}>
      {type === 'item' ? <Icon name="box" size={12} stroke={2.2} /> : <span aria-hidden="true">💧</span>}
      {t(cargoLabel(type))}
    </button>
  )
}

/** Título da plataforma ("↓ Carga ⌄"): abre um menu com o fluxo, no mesmo formato do painel. */
function PlatTagMenu({ doc, st, pi, wagonType }: PlatQuick) {
  const p = st.platforms[pi]
  const c = MODE_STYLE[p.mode]
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!pos) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return
      if (e instanceof PointerEvent && (e.target as HTMLElement).closest('.plat-menu, .plat-tag-btn')) return
      setPos(null)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [pos])
  return (
    <>
      <button
        type="button"
        className="plat-tag-btn"
        aria-haspopup="menu"
        aria-expanded={!!pos}
        title={t('Mudar o fluxo')}
        style={{ color: c.fg }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setPos(pos ? null : { x: r.left, y: r.bottom + 4 })
        }}
      >
        <b>{`${c.arrow} ${t(c.label)}`}</b>
        <Icon name="chevronDown" size={11} stroke={2.4} />
      </button>
      {pos && (
        <div className="plat-menu" role="menu" style={{ left: pos.x, top: pos.y }}>
          <div className="segmented" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {(['carga', 'descarga', 'vazia'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={p.mode === m}
                onClick={() => {
                  setMode(doc, st, pi, wagonType, m)
                  setPos(null)
                }}
              >
                {t(MODE_STYLE[m].label)}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
