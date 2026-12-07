import { IconSelect, type IconOption } from './IconSelect'
import { RecipeSelect } from './RecipeSelect'
import { perguntar } from '../components/ConfirmDialog'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type * as Y from 'yjs'
import { Icon } from '../components/Icon'
import { NumberInput } from '../components/NumberInput'
import { useUi } from '../store'
import { cargoLabel, MODE_STYLE, readStations, readTrains, type PlatMode } from './rail'
import { buildingName, extractors, generators, iconOf, itemName, recipes, recipesByBuilding, transferableItems, buildings, somersloopBoost, powerShardsFor, onGameDataChange, recipeName } from '../game'
import { CATEGORY, categoryOf, fmt, powerOf } from './CardNode'
import { calcBlueprint } from './calc'
import { t, tn } from '../i18n'
import { connectionItem, connectionProducts, productsPatch, deleteCards, isOrphan, linksLostIf, pinsOf, pruneLinks, readBlueprints, readCard, readLinks, setLinkRate, cardNotes, syncConnectionPair, updateCard, useDoc, type Card, type Product, type Purity, type Transport } from './model'

type Props = { doc: Y.Doc; cardId: string; onClose: () => void }

// Painel direito: configuração do card selecionado. Tudo que muda aqui é salvo e sincroniza.
export function CardPanel({ doc, cardId, onClose }: Props) {
  useDoc(doc)
  const setRecipesOpen = useUi((s) => s.setRecipesOpen)
  const closed = useUi((s) => s.closedBoxes)
  const card = readCard(doc, cardId)
  if (!card) return null

  const cat = CATEGORY[categoryOf(card)]
  const set = async (patch: Record<string, unknown>, prune = false) => {
    if (prune) {
      const next = pinsOf(doc, { ...card, ...patch } as Card)
      const lost = linksLostIf(doc, card.id, next)
      if (
        lost &&
        !(await perguntar({
          titulo: t('Desfazer ligações'),
          mensagem: lost === 1 ? t('Essa mudança desfaz {n} ligação que não serve mais.', { n: lost }) : t('Essa mudança desfaz {n} ligações que não servem mais.', { n: lost }),
          confirmar: t('Continuar')
        }))
      )
        return
    }
    doc.transact(() => {
      updateCard(doc, card.id, patch)
      if (prune) pruneLinks(doc, card.id)
    })
  }
  const title = card.kind === 'conexao' ? (card.dir === 'envia' ? t('Envia') : t('Recebe')) : buildingName(card.buildingId)
  const icon = card.kind === 'conexao' ? iconOf(connectionItem(doc, card)) : iconOf(card.buildingId)
  const pins = pinsOf(doc, card)
  const links = readLinks(doc, card.blueprintId)

  return (
    <aside className="card-panel">
      <div className="card-panel-head">
        <h2>{card.kind === 'conexao' ? t('Conexão selecionada') : t('Card selecionado')}</h2>
        <button type="button" className="close-btn" title={t('Fechar o painel')} onClick={onClose}>
          {t('Fechar')}
          <Icon name="close" size={13} stroke={2.4} />
        </button>
      </div>

      <div className="card-panel-body">
        <section className="card-box">
          <div className="identity">
            <span className="thumb" style={{ width: 64, height: 64, borderRadius: 12, border: `1px solid ${cat.color}` }}>
              {icon ? <img src={icon} alt="" width={54} height={54} /> : <Icon name="link" size={26} color={cat.color} />}
            </span>
            <div className="grow" style={{ gap: 4 }}>
              <span style={{ fontSize: 16, fontWeight: 600 }}>{title}</span>
              <span className="kind-tag" style={{ color: cat.color }}>
                {t(cat.label)}
              </span>
            </div>
            <BoxToggle id="identidade" show={t('Mostrar apelido e anotação')} hide={t('Ocultar apelido e anotação')} />
          </div>
          {!closed.includes('identidade') && (
            <>
              <label className="label">
                <span className="muted small" style={{ fontWeight: 400 }}>
                  {t('Apelido do card')}
                </span>
                <TextField value={card.nick} placeholder={t('Ex.: Placas de ferro')} onCommit={(nick) => set({ nick })} />
              </label>
              <label className="label">
                <span className="muted small" style={{ fontWeight: 400 }}>
                  {t('Anotação')}
                </span>
                <NoteField key={card.id} text={cardNotes(doc, card.id)} />
              </label>
            </>
          )}
        </section>

        {card.kind === 'maquina' && card.buildingId && (
          <PanelBox id="config" title={t('Configuração')}>
            <div className="label">
              <span className="row-between">
                <span>{t('Receita')}</span>
                <button type="button" className="text-link" onClick={() => setRecipesOpen(true)}>
                  {t('Consultar receitas')}
                </button>
              </span>
              <RecipeSelect size="panel" buildingId={card.buildingId} value={card.recipeId} onChange={(id) => set({ recipeId: id }, true)} />
              {card.recipeId && recipes[card.recipeId]?.alternate && <span className="alt-tag" style={{ alignSelf: 'flex-start' }}>{t('RECEITA ALTERNATIVA')}</span>}
            </div>
            <CountAndClock card={card} set={set} />
          </PanelBox>
        )}

        {card.kind === 'mina' && card.buildingId && (
          <PanelBox id="recurso" title={t('Nó de recurso')}>
            <div className="label">
              <span>{t('Recurso')}</span>
              <IconSelect
                size="panel"
                ariaLabel={t('Recurso')}
                options={itemOptions(extractors[card.buildingId]?.resources ?? [])}
                value={card.resourceId}
                onChange={(id) => set({ resourceId: id }, true)}
                placeholder={t('Escolher recurso…')}
                searchPlaceholder={t('Buscar recurso')}
              />
            </div>
            {extractors[card.buildingId]?.usesPurity && (
              <Segmented label={t('Pureza do nó')} options={[['impuro', t('Impuro')], ['normal', t('Normal')], ['puro', t('Puro')]]} value={card.purity} onChange={(v) => set({ purity: v as Purity })} />
            )}
            {card.buildingId.startsWith('Desc_MinerMk') && (
              <Segmented
                label={t('Minerador')}
                options={[['Desc_MinerMk1_C', 'Mk.1'], ['Desc_MinerMk2_C', 'Mk.2'], ['Desc_MinerMk3_C', 'Mk.3']]}
                value={card.buildingId}
                onChange={(v) => set({ buildingId: v })}
              />
            )}
            <CountAndClock card={card} set={set} />
          </PanelBox>
        )}

        {card.kind === 'gerador' && card.buildingId && (
          <PanelBox id="energia" title={t('Geração de energia')}>
            <div className="label">
              <span>{t('Combustível')}</span>
              <IconSelect
                size="panel"
                ariaLabel={t('Combustível')}
                options={itemOptions(generators[card.buildingId]?.fuels ?? [])}
                value={card.fuelId}
                onChange={(id) => id && set({ fuelId: id }, true)}
                placeholder={t('Escolher combustível…')}
                searchPlaceholder={t('Buscar combustível')}
              />
            </div>
            <CountAndClock card={card} set={set} />
          </PanelBox>
        )}

        {card.kind === 'armazem' && (
          <PanelBox id="armazem" title={t('Armazém')}>
            <Segmented
              label={t('Uso')}
              options={[['estoque', t('Estoque final')], ['passagem', t('Passagem')]]}
              value={card.mode}
              onChange={(v) => set({ mode: v }, true)}
            />
            <span className="muted small" style={{ lineHeight: 1.5 }}>
              {card.mode === 'estoque' ? t('Recebe e acumula: o que chega aqui não conta como sobra.') : t('Recebe e repassa: aceita qualquer item e entrega adiante.')}
            </span>
          </PanelBox>
        )}

        {card.kind === 'conexao' && <ConnectionConfig doc={doc} card={card} set={set} />}
        {card.kind === 'conexao' && card.dir === 'envia' && <TransportBox doc={doc} envia={card} side="envia" />}
        {card.kind === 'conexao' && card.dir === 'recebe' && card.pairId && readCard(doc, card.pairId) && <TransportBox doc={doc} envia={readCard(doc, card.pairId)!} side="recebe" />}

        {pins.ins.some((p) => !((card.kind === 'conexao' || card.kind === 'armazem') && p.itemId === '*')) && <PinBox doc={doc} card={card} dir="in" pins={pins.ins.filter((p) => !((card.kind === 'conexao' || card.kind === 'armazem') && p.itemId === '*'))} />}
        {pins.outs.length > 0 && <PinBox doc={doc} card={card} dir="out" pins={pins.outs} />}

        {/* Excluir fica no fim do painel, com confirmação (no board, Delete continua excluindo direto). */}
        <button
          type="button"
          className="btn-ghost panel-delete"
          onClick={async () => {
            const ok = await perguntar({
              titulo: t('Excluir card'),
              mensagem: t('“{nome}” sai do blueprint junto com os fios ligados a ele. Dá para voltar com Ctrl+Z.', { nome: card.nick || title }),
              confirmar: t('Excluir'),
              perigo: true
            })
            if (!ok) return
            deleteCards(doc, [card.id])
            onClose()
          }}
        >
          <Icon name="trash" size={14} />
          {t('Excluir')}
        </button>
      </div>
    </aside>
  )
}

function CountAndClock({ card, set }: { card: Card; set: (p: Record<string, unknown>) => void }) {
  const power = powerOf(card)
  return (
    <>
      <div className="row-between">
        <span className="grow">
          <b style={{ fontSize: 12 }}>{t('Quantidade')}</b>
          <span className="muted small">{t('máquinas iguais neste card')}</span>
        </span>
        <div className="stepper">
          <button type="button" aria-label={t('Diminuir quantidade')} onClick={() => set({ count: Math.max(1, card.count - 1) })}>
            −
          </button>
          <span>{card.count}</span>
          <button type="button" aria-label={t('Aumentar quantidade')} onClick={() => set({ count: card.count + 1 })}>
            +
          </button>
        </div>
      </div>
      <ClockField value={card.clock} onCommit={(clock) => set({ clock })} />
      {card.kind === 'maquina' && <SomersloopField card={card} set={set} />}
      {card.clock > 100 && (
        <span className="shard-note">
          <Icon name="bolt" size={12} color="#E5C15A" />
          {powerShardsFor(card.clock) === 1 ? t('{n} fragmento de energia por máquina', { n: powerShardsFor(card.clock) }) : t('{n} fragmentos de energia por máquina', { n: powerShardsFor(card.clock) })}
          {card.count > 1 && ' · ' + t('{n} no total', { n: powerShardsFor(card.clock) * card.count })}
        </span>
      )}
      {power !== 0 && (
        <div className="power-row">
          <Icon name="bolt" size={14} color="#E5C15A" />
          <span style={{ flex: 1 }}>{power > 0 ? t('Gera') : t('Consome')}</span>
          <b className="mono">{fmt(Math.abs(power))} MW</b>
        </div>
      )}
    </>
  )
}

// O clock só é salvo ao soltar o controle, para não gerar uma alteração por pixel arrastado.
function ClockField({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <label className="label">
      <span className="row-between">
        <span>{t('Clock')}</span>
        <span className="clock-value">
          <NumberInput value={v} min={1} max={250} decimals={4} ariaLabel={t('Clock em porcentagem')} onCommit={(n) => {
            setV(n)
            onCommit(n)
          }} />
          <span className="muted">%</span>
        </span>
      </span>
      <input type="range" min={1} max={250} value={v} className="range" onChange={(e) => setV(Number(e.target.value))} onPointerUp={() => onCommit(v)} onKeyUp={() => onCommit(v)} />
    </label>
  )
}

export function TextField({ value, placeholder, onCommit }: { value: string; placeholder?: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return <input className="field" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
}

function Segmented({ label, options, value, onChange }: { label: string; options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="label">
      <span>{label}</span>
      <div className="segmented" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(([id, text]) => (
          <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

// Conexão entre blueprints, nos dois sentidos.
// - "Envia": produto, quantidade e blueprint de destino (lá é criado o "Recebe").
// - "Recebe" criado à mão: produto e quantidade; a origem pode ser um blueprint (lá é criado o
//   "Envia") ou algo fora dos blueprints, só com uma descrição.
function ConnectionConfig({ doc, card, set }: { doc: Y.Doc; card: Card; set: (p: Record<string, unknown>, prune?: boolean) => void }) {
  const bps = readBlueprints(doc)
  const others = bps.filter((b) => b.id !== card.blueprintId)
  const pair = card.pairId ? readCard(doc, card.pairId) : null
  const peerName = bps.find((b) => b.id === card.peerBlueprintId)?.name
  const products = connectionProducts(doc, card)
  const update = async (patch: Record<string, unknown>, prune = false) => {
    await set(patch, prune)
    syncConnectionPair(doc, card.id)
  }
  const setProducts = (list: Product[]) => update({ ...productsPatch(list), lostItemId: null }, true)

  // "Recebe" ligado a um "Envia": quem define produto e quantidade é o outro lado.
  if (card.dir === 'recebe' && pair) {
    return (
      <PanelBox id="conexao" className="link-box" color="#A9D9F5" title={t('Recebe de outro blueprint')}>
        <span style={{ lineHeight: 1.5 }}>
          {tn('Recebe de {origem}: {produtos}. Produtos e quantidades são definidos no card “Envia” de lá.', {
            origem: <b>{peerName ?? t('outro blueprint')}</b>,
            produtos: products.length ? products.map((p, i) => (
              <span key={p.itemId}>
                {i > 0 && ', '}
                <b>{itemName(p.itemId)}</b>
                {p.rate !== null && <> ({fmt(p.rate)} /min)</>}
              </span>
            )) : t('nenhum produto ainda')
          })}
        </span>
      </PanelBox>
    )
  }

  const isEnvia = card.dir === 'envia'
  const orphan = isOrphan(doc, card)
  return (
    <PanelBox id="conexao" className="link-box" color={isEnvia ? "var(--teal-2)" : "#A9D9F5"} title={isEnvia ? t('Envia para outro blueprint') : t('Recebe de fora deste blueprint')}>
      {orphan && <span style={{ color: '#F48C8C', lineHeight: 1.5 }}>{t('Origem removida: o “Envia” que alimentava esta conexão foi excluído ou mudou de destino. Escolha uma nova origem.')}</span>}
      <div className="label">
        <span>{isEnvia ? t('Produtos enviados') : t('Produtos recebidos')}</span>
        <span className="muted small" style={{ fontWeight: 400 }}>
          {t('Quantidade por minuto é opcional.')}{isEnvia && ' ' + t('Ligar um produto no pino vazio do card também acrescenta aqui.')}
        </span>
        {products.map((p, i) => (
          <div key={p.itemId} className="product-row">
            <IconSelect
              size="panel"
              ariaLabel={t('Produto {n}', { n: i + 1 })}
              options={transferOptions.filter((o) => o.id === p.itemId || !products.some((x) => x.itemId === o.id))}
              value={p.itemId}
              onChange={(id) => setProducts(id ? products.map((x, j) => (j === i ? { ...x, itemId: id } : x)) : products.filter((_, j) => j !== i))}
              placeholder={t('Escolher produto…')}
              searchPlaceholder={t('Buscar produto')}
            />
            <RateField value={p.rate} onCommit={(r) => setProducts(products.map((x, j) => (j === i ? { ...x, rate: r } : x)))} />
            <span className="muted small">/min</span>
            <button type="button" className="pin-link-auto" title={t('Remover produto')} aria-label={t('Remover produto')} onClick={() => setProducts(products.filter((_, j) => j !== i))}>
              <Icon name="close" size={12} stroke={2.2} />
            </button>
          </div>
        ))}
        <IconSelect
          key={products.length}
          size="panel"
          ariaLabel={t('Adicionar produto')}
          options={transferOptions.filter((o) => !products.some((x) => x.itemId === o.id))}
          value={null}
          onChange={(id) => id && setProducts([...products, { itemId: id, rate: null }])}
          placeholder={products.length ? t('+ Adicionar outro produto…') : t('Escolher produto…')}
          searchPlaceholder={t('Buscar produto')}
        />
      </div>
      <div className="label">
        <span>{isEnvia ? t('Envia para o blueprint') : t('Origem')}</span>
        <IconSelect
          size="panel"
          ariaLabel={isEnvia ? t('Envia para o blueprint') : t('Origem')}
          options={others.map((b) => ({ id: b.id, label: b.name, icon: iconOf(b.icon), letter: b.name.trim().charAt(0).toUpperCase() || '?' }))}
          // Órfão: nada marcado, para que escolher "Fora dos blueprints" também conte como escolha.
          value={orphan ? '__origem_removida__' : card.peerBlueprintId}
          // Escolher a origem resolve o aviso: os produtos que o card tinha passam a ser dele.
          onChange={(id) => update(orphan ? { peerBlueprintId: id, lostItemId: null, ...(card.products.length ? {} : productsPatch(products)) } : { peerBlueprintId: id })}
          placeholder={t('Escolher blueprint…')}
          none={isEnvia ? { label: t('Nenhum blueprint') } : { label: t('Fora dos blueprints'), always: true }}
          searchPlaceholder={t('Buscar blueprint')}
        />
        {isEnvia && pair && <span className="muted small">{t('Card “Recebe” criado automaticamente em {nome}.', { nome: peerName ?? '' })}</span>}
        {isEnvia && others.length === 0 && <span className="muted small">{t('Crie outro blueprint para poder ligar os dois.')}</span>}
        {!isEnvia && <span className="muted small">{t('Escolher um blueprint cria lá o card “Envia” correspondente.')}</span>}
      </div>
      {!isEnvia && !card.peerBlueprintId && (
        <label className="label">
          <span>{t('De onde vem')}</span>
          <TextField value={card.originNote} placeholder={t('Ex.: mina de calcário perto da base')} onCommit={(originNote) => set({ originNote })} />
        </label>
      )}
    </PanelBox>
  )
}

/**
 * Transporte por trem. Fica gravado no "Envia" (fonte única), mas cada lado edita a sua parte:
 * no "Envia", direto ou trem, a linha e a plataforma de carga; no "Recebe", a estação de descarga
 * (a plataforma de mesmo número da carga, já que a plataforma N sempre recebe o vagão N).
 */
function TransportBox({ doc, envia, side }: { doc: Y.Doc; envia: Card; side: 'envia' | 'recebe' }) {
  const tp = envia.transport
  const set = (patch: Record<string, unknown>) => updateCard(doc, envia.id, patch)
  const trains = readTrains(doc)
  const stations = readStations(doc)
  const train = tp.mode === 'trem' ? (trains.find((x) => x.id === tp.trainId) ?? null) : null
  // Estação e posição (vagão) de uma plataforma.
  const where = (id: string | null) => {
    for (const st of stations) {
      const i = st.platforms.findIndex((p) => p.id === id)
      if (i >= 0) return { st, i }
    }
    return null
  }
  const from = tp.mode === 'trem' ? where(tp.fromPlatformId) : null
  const fromIndex = from?.i ?? -1
  /** Plataformas do modo pedido nas estações da linha; na descarga, só as do mesmo vagão da carga. */
  const platOptions = (mode: PlatMode, onlyIndex = -1): IconOption[] => {
    if (!train) return []
    const out: IconOption[] = []
    for (const sid of train.route) {
      const st = stations.find((s) => s.id === sid)
      st?.platforms.forEach((p, i) => {
        if (p.mode !== mode || (onlyIndex >= 0 && i !== onlyIndex) || out.some((o) => o.id === p.id)) return
        out.push({ id: p.id, label: onlyIndex >= 0 ? st.name : t('{estacao} · Plataforma {n}', { estacao: st.name, n: i + 1 }), letter: MODE_STYLE[mode].arrow, badge: cargoLabel(p.type) })
      })
    }
    return out
  }
  const trem = (patch: Partial<Extract<Transport, { mode: 'trem' }>>) =>
    set({ transport: { mode: 'trem', trainId: null, fromPlatformId: null, toPlatformId: null, ...(tp.mode === 'trem' ? tp : {}), ...patch } })
  const platField = (mode: 'carga' | 'descarga', label: string) => {
    if (tp.mode !== 'trem') return null
    const key = mode === 'carga' ? 'fromPlatformId' : 'toPlatformId'
    const opts = platOptions(mode, mode === 'descarga' ? fromIndex : -1)
    const value = tp[key]
    const lost = value && !opts.some((o) => o.id === value)
    return (
      <div className="label">
        <span>{label}</span>
        <IconSelect
          size="panel"
          ariaLabel={label}
          options={opts}
          value={lost ? null : value}
          onChange={(id) => trem(mode === 'carga' && where(id)?.i !== fromIndex ? { fromPlatformId: id, toPlatformId: null } : { [key]: id })}
          placeholder={opts.length ? (mode === 'descarga' ? t('Escolher estação…') : t('Escolher plataforma…')) : mode === 'descarga' ? t('Nenhuma estação') : t('Nenhuma plataforma')}
          none={{ label: t('Nenhuma') }}
          searchPlaceholder={t('Buscar estação')}
        />
        {lost && <span className="small" style={{ color: '#F48C8C' }}>{t('Escolha outra: a anterior mudou.')}</span>}
      </div>
    )
  }
  const to = tp.mode === 'trem' ? where(tp.toPlatformId) : null
  const info = (label: string, text: string) => (
    <div className="label">
      <span>{label}</span>
      <span className="muted">{text}</span>
    </div>
  )

  if (side === 'recebe') {
    return (
      <PanelBox id="transporte" title={t('Transporte')}>
        {tp.mode !== 'trem' ? (
          <span className="muted small">{t('Chega direto (definido no “Envia”).')}</span>
        ) : (
          <>
            {info(t('Linha'), train?.name || t('Não escolhida no “Envia”'))}
            {info(t('Carga'), from ? t('{estacao} · Plataforma {n}', { estacao: from.st.name, n: from.i + 1 }) : t('Não escolhida no “Envia”'))}
            {train && fromIndex >= 0 && platField('descarga', t('Estação de descarga'))}
          </>
        )}
      </PanelBox>
    )
  }
  return (
    <PanelBox id="transporte" title={t('Transporte')}>
      <Segmented label={t('Como chega')} options={[['direto', t('Direto')], ['trem', t('Trem')]]} value={tp.mode} onChange={(v) => (v === 'direto' ? set({ transport: { mode: 'direto' } }) : trem({}))} />
      {tp.mode === 'trem' && (
        <>
          <div className="label">
            <span>{t('Linha')}</span>
            <IconSelect
              size="panel"
              ariaLabel={t('Linha de trem')}
              options={trains.map((x) => ({ id: x.id, label: x.name || t('Sem nome'), letter: (x.name.trim().charAt(0) || '?').toUpperCase() }))}
              value={tp.trainId}
              onChange={(id) => trem({ trainId: id, fromPlatformId: null, toPlatformId: null })}
              placeholder={trains.length ? t('Escolher linha…') : t('Nenhum trem cadastrado')}
              none={{ label: t('Nenhuma') }}
              searchPlaceholder={t('Buscar linha')}
            />
            {!trains.length && <span className="muted small">{t('Cadastre trens e estações na aba Trens e estações.')}</span>}
          </div>
          {train && platField('carga', t('Plataforma de carga'))}
          {train && fromIndex >= 0 && info(t('Descarga'), to ? t('{estacao} (escolhida no “Recebe”)', { estacao: to.st.name }) : t('Escolhida no card “Recebe”'))}
        </>
      )}
    </PanelBox>
  )
}

function RateField({ value, onCommit, placeholder = '—', label = t('Quantidade por minuto') }: { value: number | null; onCommit: (v: number | null) => void; placeholder?: string; label?: string }) {
  const [v, setV] = useState(value === null ? '' : String(value).replace('.', ','))
  useEffect(() => setV(value === null ? '' : String(value).replace('.', ',')), [value])
  const commit = () => {
    const n = v.trim() === '' ? null : Number(v.replace(',', '.'))
    if (n === null || Number.isFinite(n)) onCommit(n)
  }
  return (
    <input
      className="field mono"
      style={{ width: 80, textAlign: 'right' }}
      inputMode="decimal"
      placeholder={placeholder}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      aria-label={label}
    />
  )
}

/** Opções de item (recurso, combustível, produto) com o ícone e o nome em português. */
function itemOptions(ids: string[]): IconOption[] {
  return ids.map((id) => ({ id, label: itemName(id), icon: iconOf(id) }))
}
const transferOptions: IconOption[] = []
onGameDataChange(() => transferOptions.splice(0, transferOptions.length, ...transferableItems.map((i) => ({ id: i.id, label: i.name, icon: iconOf(i.id) }))))

/** Nome curto de um card para listas (apelido, ou o nome da máquina / da conexão). */
function cardLabel(c: Card | null): string {
  if (!c) return '—'
  if (c.nick) return c.nick
  if (c.kind === 'conexao') return c.dir === 'envia' ? t('Envia') : t('Recebe')
  // Sem apelido: a receita ajuda a diferenciar máquinas iguais.
  const r = c.kind === 'maquina' && c.recipeId ? recipes[c.recipeId] : null
  if (c.kind === 'maquina' && c.recipeId && !r) return `${buildingName(c.buildingId)} · ${recipeName(c.recipeId)}`
  return r ? `${buildingName(c.buildingId)} · ${r.name}` : buildingName(c.buildingId)
}

const EPS = 0.005

// Entradas ou saídas do card: o que chega ou sai pelo cálculo em cascata e cada fio ligado ao
// pino, com o campo para fixar quanto passa nele (vazio = automático).
function PinBox({ doc, card, dir, pins }: { doc: Y.Doc; card: Card; dir: 'in' | 'out'; pins: { itemId: string; dir: 'in' | 'out' }[] }) {
  const calc = calcBlueprint(doc, card.blueprintId)
  const cc = calc.cards[card.id]
  const links = readLinks(doc, card.blueprintId)
  return (
    <PanelBox id={dir === 'in' ? 'entradas' : 'saidas'} title={dir === 'in' ? t('Entradas') : t('Saídas')} gap={10}>
      {pins.map((p) => {
        const mine = links.filter((l) => (dir === 'in' ? l.to.cardId === card.id && (l.to.itemId === p.itemId || p.itemId === '*') : l.from.cardId === card.id && (l.from.itemId === p.itemId || p.itemId === '*')))
        const all = (dir === 'in' ? cc?.ins : cc?.outs) ?? {}
        const list = p.itemId === '*' ? Object.values(all) : all[p.itemId] ? [all[p.itemId]] : []
        const pc = list.length ? list.reduce((a, b) => ({ ...a, amount: a.amount + b.amount, surplus: a.surplus + b.surplus, short: a.short + b.short })) : undefined
        let status: { text: string; tone: 'bad' | 'warn' | 'ok' } | null = null
        if (pc && dir === 'in') {
          if (pc.short > EPS) status = { text: mine.length ? t('Faltam {n}/min', { n: fmt(pc.short) }) : t('Sem fio · faltam {n}/min', { n: fmt(pc.short) }), tone: 'bad' }
          else if (pc.surplus > EPS) status = { text: t('Excesso de {n}/min', { n: fmt(pc.surplus) }), tone: 'warn' }
          else if (pc.nominal !== null) status = { text: t('Completo'), tone: 'ok' }
        }
        if (pc && dir === 'out') {
          if (pc.short > EPS) status = { text: t('Fios fixados pedem {total} · faltam {n}', { total: fmt(pc.amount + pc.short), n: fmt(pc.short) }), tone: 'bad' }
          else if (pc.surplus > EPS) status = { text: t('Sobram {n}/min', { n: fmt(pc.surplus) }), tone: 'warn' }
          else if (mine.length) status = { text: t('Tudo entregue'), tone: 'ok' }
        }
        const partial = !!pc && pc.nominal !== null && Math.abs(pc.amount - pc.nominal) > EPS
        const main = !pc ? null : partial ? t('{n} de {total}', { n: fmt(pc.amount), total: fmt(pc.nominal!) }) : fmt(pc.amount)
        return (
          <div key={p.itemId} className="pin-detail-wrap">
            <div className="pin-detail">
              <span className="thumb" style={{ width: 36, height: 36 }}>
                {iconOf(p.itemId) ? <img src={iconOf(p.itemId)!} alt="" width={30} height={30} /> : <Icon name="box" size={18} color="#9AA1AC" />}
              </span>
              <div className="grow" style={{ gap: 3 }}>
                <div className="row-between" style={{ fontSize: 12 }}>
                  <span>{p.itemId === '*' ? t('Qualquer item') : itemName(p.itemId)}</span>
                  {main !== null && <b className="mono">{main} /min</b>}
                </div>
                {status && <span className={`pin-status ${status.tone}`}>{status.text}</span>}
              </div>
            </div>
            {mine.length > 0 ? (
              <div className="pin-links">
                {mine.map((l) => {
                  const other = readCard(doc, dir === 'in' ? l.from.cardId : l.to.cardId)
                  return (
                    <div key={l.id} className={`pin-link${l.manualRate !== null ? ' fixed' : ''}`}>
                      <span className="pin-link-name" title={cardLabel(other)}>
                        {dir === 'in' ? '← ' : '→ '}
                        {cardLabel(other)}
                      </span>
                      {l.manualRate !== null && (
                        <button type="button" className="pin-link-auto" title={t('Voltar ao automático')} onClick={() => setLinkRate(doc, l.id, null)}>
                          <Icon name="close" size={11} stroke={2.2} />
                        </button>
                      )}
                      <RateField value={l.manualRate} placeholder={fmt(calc.links[l.id] ?? 0)} label={t('Fixar quanto passa neste fio')} onCommit={(v) => setLinkRate(doc, l.id, v !== null && v < 0 ? null : v)} />
                      <span className="muted small">/min</span>
                    </div>
                  )
                })}
              </div>
            ) : (
              <span className="muted small pin-links">{t('Sem fio ligado.')}</span>
            )}
          </div>
        )
      })}
      <span className="muted small">{t('Cada fio mostra quanto passa nele. Digite um valor para fixar; apague para voltar ao automático.')}</span>
    </PanelBox>
  )
}

/** Botão de abrir/fechar um quadro do painel. A escolha vale para todos os cards. */
function BoxToggle({ id, show, hide }: { id: string; show: string; hide: string }) {
  const closed = useUi((s) => s.closedBoxes.includes(id))
  const toggle = useUi((s) => s.toggleBox)
  return (
    <button type="button" className="box-toggle" aria-expanded={!closed} title={closed ? show : hide} onClick={() => toggle(id)}>
      <Icon name={closed ? 'chevronRight' : 'chevronDown'} size={14} stroke={2.2} />
    </button>
  )
}

/** Quadro do painel com título que abre e fecha (fechado em um card, fica fechado em todos). */
export function PanelBox({ id, title, color, className, gap = 14, children }: { id: string; title: ReactNode; color?: string; className?: string; gap?: number; children: ReactNode }) {
  const closed = useUi((s) => s.closedBoxes.includes(id))
  const toggle = useUi((s) => s.toggleBox)
  return (
    <section className={`card-box${className ? ` ${className}` : ''}${closed ? ' closed' : ''}`} style={{ gap }}>
      <button type="button" className="box-head" aria-expanded={!closed} onClick={() => toggle(id)}>
        <span className="eyebrow" style={color ? { color } : undefined}>
          {title}
        </span>
        <Icon name={closed ? 'chevronRight' : 'chevronDown'} size={14} stroke={2.2} />
      </button>
      {!closed && children}
    </section>
  )
}

/** Anotação do card: salva ao sair do campo; enquanto se digita, não é sobrescrita por mudanças de fora. */
function NoteField({ text }: { text: Y.Text | null }) {
  const remote = text?.toString() ?? ''
  const [v, setV] = useState(remote)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setV(remote)
  }, [remote])
  const save = () => {
    if (!text || v === text.toString()) return
    text.doc?.transact(() => {
      text.delete(0, text.length)
      text.insert(0, v)
    })
  }
  return (
    <textarea
      className="field card-note"
      rows={3}
      placeholder={t('Ex.: ainda falta ligar a energia; trocar por Mk.2 quando liberar')}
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

/** Somersloops por máquina (0 até o número de vagas da máquina): dobram a produção com tudo ocupado. */
function SomersloopField({ card, set }: { card: Card; set: (p: Record<string, unknown>) => void }) {
  const slots = card.buildingId ? (buildings[card.buildingId]?.somersloopSlots ?? 0) : 0
  if (!slots) return null
  const used = Math.min(card.somersloops, slots)
  const boost = somersloopBoost(card.buildingId, used)
  const exp = card.buildingId ? (buildings[card.buildingId]?.somersloopExp ?? 2) : 2
  return (
    <div className="row-between">
      <span className="grow">
        <b style={{ fontSize: 12 }}>Somersloops</b>
        <span className="muted small">
          {used ? t('por máquina · produção ×{p} · energia ×{e}', { p: fmt(boost), e: fmt(Math.pow(boost, exp)) }) : slots === 1 ? t('por máquina · até {n} vaga', { n: slots }) : t('por máquina · até {n} vagas', { n: slots })}
        </span>
      </span>
      <div className="stepper">
        <button type="button" aria-label={t('Menos Somersloops')} disabled={used <= 0} onClick={() => set({ somersloops: used - 1 })}>
          −
        </button>
        <span>
          {used}/{slots}
        </span>
        <button type="button" aria-label={t('Mais Somersloops')} disabled={used >= slots} onClick={() => set({ somersloops: used + 1 })}>
          +
        </button>
      </div>
    </div>
  )
}
