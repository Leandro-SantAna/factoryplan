// Edição de estações e trens. Tudo é salvo na hora (como no resto do app); excluir pede confirmação.
import { useState } from 'react'
import type * as Y from 'yjs'
import { Icon } from '../../components/Icon'
import { perguntar } from '../../components/ConfirmDialog'
import { iconOf, isLiquid, itemName, transferableItems } from '../../game'
import { IconSelect, type IconOption } from '../../editor/IconSelect'
import { TextField } from '../../editor/CardPanel'
import {
  addPlatform,
  LINE_COLORS,
  cargoLabel,
  enviaGroupsFor,
  MODE_STYLE,
  platformItems,
  movePlatform,
  removePlatform,
  trashStation,
  trashTrain,
  updatePlatform,
  updateStation,
  updateTrain,
  type CargoType,
  type PlatMode,
  type RouteMode,
  type Station,
  type Train
} from '../../editor/rail'
import { useBlueprintInfo } from './RailScreen'
import { t, tn } from '../../i18n'

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  )
}

function useBlueprintOptions(doc: Y.Doc): IconOption[] {
  const bp = useBlueprintInfo(doc)
  return bp.list.map((b) => ({ id: b.id, label: b.name, icon: iconOf(b.icon), letter: b.name.trim().charAt(0).toUpperCase() || '?' }))
}

// ---------- Estação ----------
export function StationForm({ doc, station, onDeleted }: { doc: Y.Doc; station: Station; onDeleted: () => void }) {
  const bpOptions = useBlueprintOptions(doc)
  // Plataformas recolhidas (só nesta tela) e arraste para reordenar.
  const [closedPl, setClosedPl] = useState<Set<string>>(new Set())
  const allClosed = station.platforms.length > 0 && station.platforms.every((p) => closedPl.has(p.id))
  const toggleClosed = (id: string) =>
    setClosedPl((cur) => {
      const next = new Set(cur)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const [dragPl, setDragPl] = useState<number | null>(null)
  const [dropPl, setDropPl] = useState<number | null>(null)
  const dropPlatform = (from: number, before: number) => {
    const to = before > from ? before - 1 : before
    if (to !== from) movePlatform(doc, station.id, from, to)
    setDragPl(null)
    setDropPl(null)
  }
  return (
    <>
      <div className="form-body">
        <label className="label">
          <span>{t('Nome da estação')}</span>
          <TextField value={station.name} placeholder={t('Ex.: Norte — Placas')} onCommit={(name) => updateStation(doc, station.id, { name: name.trim() || t('Sem nome') })} />
        </label>
        <div className="label">
          <span>{t('Blueprint da estação')}</span>
          <IconSelect
            size="panel"
            ariaLabel={t('Blueprint da estação')}
            options={bpOptions}
            value={station.blueprintId}
            onChange={(id) => updateStation(doc, station.id, { blueprintId: id })}
            placeholder={t('Escolher blueprint…')}
            none={{ label: t('Nenhum (ponto de coleta)'), always: true }}
            searchPlaceholder={t('Buscar blueprint')}
          />
          <span className="muted small" style={{ fontWeight: 400 }}>
            {t('Só para identificar a estação; quem define o que entra e sai são as plataformas.')}
          </span>
        </div>

        <div className="form-group" style={{ gap: 10 }}>
          <span className="row-between">
            <b style={{ fontSize: 12 }}>{t('Plataformas')}</b>
            {station.platforms.length > 1 && (
              <button type="button" className="text-link" onClick={() => setClosedPl(allClosed ? new Set() : new Set(station.platforms.map((p) => p.id)))}>
                {allClosed ? t('Abrir todas') : t('Recolher todas')}
              </button>
            )}
          </span>
          <span className="muted small">{t('A plataforma N recebe o vagão N de cada trem que para aqui. Arraste pelo título para mudar a ordem.')}</span>
          {station.platforms.map((p, i) => (
            <div
              key={p.id}
              className={`plat-edit${dragPl === i ? ' dragging' : ''}${dropPl === i && dragPl !== null && dragPl !== i ? ' drop-before' : ''}${closedPl.has(p.id) ? ' closed' : ''}`}
              onDragOver={(e) => {
                if (dragPl === null) return
                e.preventDefault()
                setDropPl(i)
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragPl !== null) dropPlatform(dragPl, i)
              }}
            >
              {/* Cabeçalho: arraste para mudar a ordem (a ordem define qual vagão para aqui). */}
              <div
                className="plat-head"
                draggable
                title={t('Arraste para mudar a ordem')}
                onDragStart={(e) => {
                  setDragPl(i)
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => {
                  setDragPl(null)
                  setDropPl(null)
                }}
              >
                <svg width="10" height="14" viewBox="0 0 10 14" fill="#5D6470" aria-hidden="true">
                  <circle cx="3" cy="3" r="1.2" />
                  <circle cx="7" cy="3" r="1.2" />
                  <circle cx="3" cy="7" r="1.2" />
                  <circle cx="7" cy="7" r="1.2" />
                  <circle cx="3" cy="11" r="1.2" />
                  <circle cx="7" cy="11" r="1.2" />
                </svg>
                <b style={{ fontSize: 12 }}>
                  {t('Plataforma')}
                </b>
                <span className="plat-mode-tag" style={{ color: MODE_STYLE[p.mode].fg, background: MODE_STYLE[p.mode].bg, borderColor: MODE_STYLE[p.mode].bd }}>
                  {MODE_STYLE[p.mode].arrow} {t(MODE_STYLE[p.mode].label)}
                </span>
                <span className="plat-actions">
                  <button type="button" className="btn-icon" aria-expanded={!closedPl.has(p.id)} aria-label={closedPl.has(p.id) ? t('Abrir plataforma {n}', { n: i + 1 }) : t('Recolher plataforma {n}', { n: i + 1 })} title={closedPl.has(p.id) ? t('Abrir') : t('Recolher')} onClick={() => toggleClosed(p.id)}>
                    <Icon name={closedPl.has(p.id) ? 'chevronRight' : 'chevronDown'} size={13} stroke={2.4} />
                  </button>
                  <button type="button" className="btn-icon" aria-label={t('Remover plataforma {n}', { n: i + 1 })} title={t('Remover plataforma')} onClick={() => removePlatform(doc, station.id, i)}>
                    <Icon name="close" size={13} stroke={2.4} />
                  </button>
                </span>
              </div>
              {closedPl.has(p.id) ? (
                p.mode !== 'vazia' && (
                  <span className="plat-summary muted small">
                    {`${t(cargoLabel(p.type))} · ${platformItems(doc, p).map(itemName).join(', ') || t('sem produto')}`}
                  </span>
                )
              ) : (
                <>
              <PlatformFields doc={doc} station={station} index={i} bpOptions={bpOptions} />
                </>
              )}
            </div>
          ))}
          {dragPl !== null && (
            <div
              className={`stop-drop-end${dropPl === station.platforms.length ? ' on' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setDropPl(station.platforms.length)
              }}
              onDrop={(e) => {
                e.preventDefault()
                dropPlatform(dragPl, station.platforms.length)
              }}
            >
              {t('Soltar no fim')}
            </div>
          )}
          <button type="button" className="btn-dashed" onClick={() => addPlatform(doc, station.id)}>
            {t('+ Adicionar plataforma')}
          </button>
        </div>
      </div>
      <div className="form-foot">
        <button
          type="button"
          className="btn-danger"
          onClick={async () => {
            const ok = await perguntar({
              titulo: t('Excluir estação'),
              mensagem: tn('“{nome}” vai para a lixeira (em Configurações), de onde dá para restaurar, e sai das rotas dos trens.', { nome: station.name }),
              confirmar: t('Excluir'),
              perigo: true
            })
            if (!ok) return
            trashStation(doc, station.id)
            onDeleted()
          }}
        >
          {t('Excluir estação')}
        </button>
      </div>
    </>
  )
}

// ---------- Trem ----------
export function TrainForm({ doc, train, stations, onDeleted }: { doc: Y.Doc; train: Train; stations: Station[]; onDeleted: () => void }) {
  const byId = Object.fromEntries(stations.map((s) => [s.id, s]))
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const setRoute = (route: string[]) => updateTrain(doc, train.id, { route })
  const moveStop = (from: number, to: number) => {
    if (from === to) return
    const r = [...train.route]
    const [s] = r.splice(from, 1)
    r.splice(to > from ? to - 1 : to, 0, s)
    setRoute(r)
  }

  return (
    <>
      <div className="form-body">
        <label className="label">
          <span>{t('Nome da linha')}</span>
          <TextField value={train.name} placeholder={t('Ex.: Linha Laranja — Placas')} onCommit={(name) => updateTrain(doc, train.id, { name: name.trim() || t('Sem nome') })} />
        </label>
        <fieldset className="plain">
          <legend>{t('Cor da linha')}</legend>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {LINE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className="swatch"
                aria-label={t('Cor {cor}', { cor: c })}
                aria-pressed={c === train.color}
                style={{ background: c, borderColor: c === train.color ? '#FFFFFF' : 'transparent' }}
                onClick={() => updateTrain(doc, train.id, { color: c })}
              />
            ))}
          </div>
        </fieldset>
        <div className="row-between">
          <b style={{ fontSize: 12 }}>{t('Locomotivas')}</b>
          <div className="stepper">
            <button type="button" aria-label={t('Menos locomotivas')} disabled={train.locos <= 1} onClick={() => updateTrain(doc, train.id, { locos: Math.max(1, train.locos - 1) })}>
              −
            </button>
            <span>{train.locos}</span>
            <button type="button" aria-label={t('Mais locomotivas')} onClick={() => updateTrain(doc, train.id, { locos: train.locos + 1 })}>
              +
            </button>
          </div>
        </div>

        <div className="form-group">
          <b style={{ fontSize: 12 }}>{t('Vagões')}</b>
          <span className="muted small">{t('O vagão N para na plataforma N de cada estação.')}</span>
          {train.wagons.map((w, i) => (
            <div key={i} className="wagon-row">
              <span className="small" style={{ width: 64, color: 'var(--text-2)', fontSize: 12 }}>
                {t('Vagão {n}', { n: i + 1 })}
              </span>
              <div style={{ flex: 1 }}>
                <Segmented<CargoType>
                  label={t('Tipo do vagão {n}', { n: i + 1 })}
                  value={w}
                  options={[
                    ['item', t('Item')],
                    ['liquido', t('Líquido')]
                  ]}
                  onChange={(c) => updateTrain(doc, train.id, { wagons: train.wagons.map((x, j) => (j === i ? c : x)) })}
                />
              </div>
              <button type="button" className="btn-icon" aria-label={t('Remover vagão {n}', { n: i + 1 })} onClick={() => updateTrain(doc, train.id, { wagons: train.wagons.filter((_, j) => j !== i) })}>
                <Icon name="close" size={13} stroke={2.4} />
              </button>
            </div>
          ))}
          <button type="button" className="btn-dashed" onClick={() => updateTrain(doc, train.id, { wagons: [...train.wagons, train.wagons[train.wagons.length - 1] ?? 'item'] })}>
            {t('+ Adicionar vagão')}
          </button>
        </div>

        <div className="form-group">
          <b style={{ fontSize: 12 }}>{t('Percurso')}</b>
          <Segmented<RouteMode>
            label={t('Percurso')}
            value={train.routeMode}
            options={[
              ['circular', t('↺ Circular')],
              ['vaivem', t('⇄ Vai e volta')]
            ]}
            onChange={(routeMode) => updateTrain(doc, train.id, { routeMode })}
          />
        </div>

        <div className="form-group">
          <b style={{ fontSize: 12 }}>{t('Paradas (na ordem da rota)')}</b>
          <span className="muted small">
            {train.routeMode === 'vaivem' ? t('Arraste para mudar a ordem. Na última, o trem volta pelo mesmo caminho.') : t('Arraste para mudar a ordem. Depois da última, o trem volta para a primeira.')}
          </span>
          {train.route.map((sid, i) => (
            <div
              key={`${sid}-${i}`}
              className={`stop-row${dragFrom === i ? ' dragging' : ''}${dropAt === i && dragFrom !== null && dragFrom !== i ? ' drop-before' : ''}`}
              draggable
              onDragStart={(e) => {
                setDragFrom(i)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return
                e.preventDefault()
                setDropAt(i)
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragFrom !== null) moveStop(dragFrom, i)
                setDragFrom(null)
                setDropAt(null)
              }}
              onDragEnd={() => {
                setDragFrom(null)
                setDropAt(null)
              }}
            >
              <svg width="10" height="14" viewBox="0 0 10 14" fill="#5D6470" aria-hidden="true" style={{ cursor: 'grab' }}>
                <circle cx="3" cy="3" r="1.2" />
                <circle cx="7" cy="3" r="1.2" />
                <circle cx="3" cy="7" r="1.2" />
                <circle cx="7" cy="7" r="1.2" />
                <circle cx="3" cy="11" r="1.2" />
                <circle cx="7" cy="11" r="1.2" />
              </svg>
              <span className="stop-num static sm" style={{ background: train.color }}>
                {i + 1}
              </span>
              <span style={{ flex: 1, fontSize: 12 }}>{byId[sid]?.name ?? '?'}</span>
              <button type="button" className="btn-icon" aria-label={t('Remover parada {nome}', { nome: byId[sid]?.name ?? '' })} onClick={() => setRoute(train.route.filter((_, j) => j !== i))}>
                <Icon name="close" size={13} stroke={2.4} />
              </button>
            </div>
          ))}
          {/* Soltar no fim da lista leva a parada para o último lugar. */}
          {dragFrom !== null && (
            <div
              className={`stop-drop-end${dropAt === train.route.length ? ' on' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setDropAt(train.route.length)
              }}
              onDrop={(e) => {
                e.preventDefault()
                moveStop(dragFrom, train.route.length)
                setDragFrom(null)
                setDropAt(null)
              }}
            >
              {t('Soltar no fim')}
            </div>
          )}
          {stations.length === 0 ? (
            <span className="muted small">{t('Cadastre as estações primeiro (aba Estações).')}</span>
          ) : (
            <IconSelect
              key={train.route.length}
              size="panel"
              ariaLabel={t('Adicionar parada')}
              options={stations.filter((s) => !train.route.includes(s.id)).map((s) => ({ id: s.id, label: s.name, letter: s.name.trim().charAt(0).toUpperCase() || '?' }))}
              value={null}
              onChange={(id) => id && setRoute([...train.route, id])}
              placeholder={t('+ Adicionar parada…')}
              searchPlaceholder={t('Buscar estação')}
            />
          )}
        </div>
      </div>
      <div className="form-foot">
        <button
          type="button"
          className="btn-danger"
          onClick={async () => {
            const ok = await perguntar({
              titulo: t('Excluir trem'),
              mensagem: tn('“{nome}” vai para a lixeira (em Configurações), de onde dá para restaurar.', { nome: train.name }),
              confirmar: t('Excluir'),
              perigo: true
            })
            if (!ok) return
            trashTrain(doc, train.id)
            onDeleted()
          }}
        >
          {t('Excluir trem')}
        </button>
      </div>
    </>
  )
}

type PlatProps = { doc: Y.Doc; station: Station; index: number; bpOptions: IconOption[] }

/** Configuração da plataforma: modo e tipo de carga. */
function PlatformConfig({ doc, station, index }: PlatProps) {
  const p = station.platforms[index]
  if (!p) return null
  return (
    <>
              <Segmented<PlatMode>
                label={t('Modo')}
                value={p.mode}
                options={(['carga', 'descarga', 'vazia'] as const).map((m) => [m, t(MODE_STYLE[m].label)])}
                onChange={(mode) => updatePlatform(doc, station.id, index, { mode })}
              />
              {/* Plataforma vazia não tem tipo: qualquer vagão passa por ela. */}
              {p.mode !== 'vazia' && (
                <Segmented<CargoType>
                  label={t('Tipo de carga')}
                  value={p.type}
                  options={[
                    ['item', t('Item')],
                    ['liquido', t('Líquido')]
                  ]}
                  // Trocar o tipo tira os produtos do outro tipo.
                  onChange={(type) => updatePlatform(doc, station.id, index, { type, itemIds: p.itemIds.filter((id) => isLiquid(id) === (type === 'liquido')) })}
                />
              )}
    </>
  )
}

/** Produtos dos cards "Envia" que escolheram esta plataforma no transporte, por blueprint de origem (só leitura). */
function PlatformEnvia({ doc, station, index, bpOptions }: PlatProps) {
  const p = station.platforms[index]
  if (!p) return null
  const fromEnvia = enviaGroupsFor(doc, p)
  return (
    <>
                    {fromEnvia.length ? (
                      fromEnvia.map((g) => {
                        const bp = bpOptions.find((o) => o.id === g.blueprintId)
                        return (
                          <div key={g.blueprintId} className="envia-group">
                            <span className="envia-group-bp">
                              {bp?.icon ? <img src={bp.icon} alt="" /> : <span className="bp-letter">{bp?.letter ?? '?'}</span>}
                              {bp?.label ?? t('Blueprint removido')}
                            </span>
                            <div className="prod-chips">
                              {g.items.map((k) => (
                                <span key={k} className="prod-chip from-envia">
                                  {iconOf(k) && <img src={iconOf(k)!} alt="" />}
                                  {itemName(k)}
                                </span>
                              ))}
                            </div>
                          </div>
                        )
                      })
                    ) : (
                      <span className="muted small">
                        {p.mode === 'carga' ? t('Nenhum. Marque esta plataforma no card “Envia”.') : t('Nenhum. Marque esta estação no card “Recebe”.')}
                      </span>
                    )}
    </>
  )
}

/** Produtos escolhidos à mão na plataforma. */
function PlatformManual({ doc, station, index }: PlatProps) {
  const p = station.platforms[index]
  if (!p) return null
  return (
                    <div className="prod-chips">
                      {p.itemIds.map((k) => (
                        <span key={k} className="prod-chip">
                          {iconOf(k) && <img src={iconOf(k)!} alt="" />}
                          {itemName(k)}
                          <button type="button" aria-label={t('Remover {item}', { item: itemName(k) })} onClick={() => updatePlatform(doc, station.id, index, { itemIds: p.itemIds.filter((x) => x !== k) })}>
                            ✕
                          </button>
                        </span>
                      ))}
                      <div className="prod-add-select">
                        <IconSelect
                          key={p.itemIds.length}
                          size="node"
                          ariaLabel={t('Adicionar produto')}
                          options={transferableItems
                            .filter((it) => it.liquid === (p.type === 'liquido') && !p.itemIds.includes(it.id))
                            .map((it) => ({ id: it.id, label: it.name, icon: iconOf(it.id) }))}
                          value={null}
                          onChange={(id) => id && updatePlatform(doc, station.id, index, { itemIds: [...p.itemIds, id] })}
                          placeholder={t('+ Produto')}
                          searchPlaceholder={t('Buscar produto')}
                        />
                      </div>
                    </div>
  )
}

const enviaTitle = (mode: PlatMode) => (mode === 'carga' ? t('Embarcam aqui') : t('Desembarcam aqui'))

/**
 * Plataforma dentro do painel da estação: só o fluxo e o tipo, mais a lista (só leitura) dos
 * produtos. Os produtos são editados no painel da própria plataforma.
 */
export function PlatformFields(props: PlatProps) {
  const p = props.station.platforms[props.index]
  if (!p) return null
  const items = platformItems(props.doc, p)
  return (
    <>
      <PlatformConfig {...props} />
      {p.mode !== 'vazia' && items.length > 0 && (
        <ul className="plat-item-list">
          {items.map((k) => (
            <li key={k}>
              {iconOf(k) && <img src={iconOf(k)!} alt="" />}
              {itemName(k)}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Painel de uma plataforma só (aberto ao clicar nela na tabela da linha). */
export function PlatformForm({ doc, station, index, onDeleted, onOpenStation }: { doc: Y.Doc; station: Station; index: number; onDeleted: () => void; onOpenStation: () => void }) {
  const bpOptions = useBlueprintOptions(doc)
  const p = station.platforms[index]
  if (!p) return null
  return (
    <>
      <div className="form-body">
        <div className="plat-form-head">
          <span className="plat-mode-tag" style={{ color: MODE_STYLE[p.mode].fg, background: MODE_STYLE[p.mode].bg, borderColor: MODE_STYLE[p.mode].bd }}>
            {MODE_STYLE[p.mode].arrow} {t(MODE_STYLE[p.mode].label)}
          </span>
          <span className="grow">
            <b>{t('Plataforma {n}', { n: index + 1 })}</b>
            <button type="button" className="text-link" onClick={onOpenStation}>
              {station.name}
            </button>
          </span>
        </div>
        {/* Três quadros: a configuração e, nas plataformas com carga, o que vem dos "Envia" e o que foi escolhido à mão. */}
        <section className="plat-edit">
          <span className="eyebrow">{t('Configuração')}</span>
          <PlatformConfig doc={doc} station={station} index={index} bpOptions={bpOptions} />
        </section>
        {p.mode !== 'vazia' && (
          <>
            <section className="plat-edit">
              <span className="eyebrow">{enviaTitle(p.mode)}</span>
              <PlatformEnvia doc={doc} station={station} index={index} bpOptions={bpOptions} />
            </section>
            <section className="plat-edit">
              <span className="eyebrow">{t('Outros produtos')}</span>
              <PlatformManual doc={doc} station={station} index={index} bpOptions={bpOptions} />
            </section>
          </>
        )}
      </div>
      <div className="form-foot">
        <button
          type="button"
          className="btn-danger"
          onClick={() => {
            removePlatform(doc, station.id, index)
            onDeleted()
          }}
        >
          {t('Remover plataforma')}
        </button>
      </div>
    </>
  )
}
