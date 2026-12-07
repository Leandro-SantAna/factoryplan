import { useEffect, useMemo, useState } from 'react'
import { useUi } from '../store'
import { Icon } from '../components/Icon'
import { NumberInput } from '../components/NumberInput'
import { avisar } from '../components/Toast'
import { perguntar } from '../components/ConfirmDialog'
import { buildingName, buildings, generators, iconOf, itemName, onGameDataChange, recipes, transferableItems } from '../game'
import { IconSelect } from './IconSelect'
import { AlternatesModal } from './AlternatesModal'
import { useWorkspace } from '../workspace'
import { solvePlan } from './plannerSolve'
import { buildPlan, planTitle } from './plannerBuild'
import { createHistory, MAX_UNDO_PREVIEW } from './history'
import { trackVersions, useDoc } from './model'
import * as Y from 'yjs'
import { compareText, N_, t, tn } from '../i18n'

/** Documento vazio só para o hook (o painel sempre tem um workspace aberto). */
const undefinedDoc = new Y.Doc()
import { fmt, powerOf } from './CardNode'
import { PanelBox } from './CardPanel'
import { emptyPlan, minedResources, PREVIEW_BP, rawResources, readSharedPlan, SHARED_KEYS, writeSharedPlan, type SharedPlan, nodeRate, nodesTotal, noNodes, previewNeeds, rateUnit, usableAlts, usePlanner, hasRequest, generatorCount, powerNeeds, usableFuels, type MinerLevel, type PlanRow, type PowerRow, type PlanState } from './planner'
import type { Purity } from './model'

// Planejador de produção (§2.10 do plano), em etapas:
// 1. o que produzir; 2. como montar a linha (alternativas, prioridade, conversões e recursos: mudam
// o cálculo); 3. o que a linha precisa (marcar o que vem de fora); 4. extração (nível da
// mineradora e pureza dos nós). Depois, "Gerar".
// O preenchimento fica guardado por blueprint enquanto o app está aberto. Por enquanto só a
// interface: a lista da etapa 2 é uma prévia pelas receitas normais e o "Gerar" ainda não calcula.

const productOptions: { id: string; label: string; icon: string | null }[] = []
/** Recursos brutos do jogo, em ordem alfabética (para escolher o que pode usar). */
const rawList: string[] = []
// Refeitas a cada troca da versão do jogo (depois do planner.ts, que refaz os recursos brutos).
onGameDataChange(() => {
  productOptions.splice(0, productOptions.length, ...transferableItems.map((it) => ({ id: it.id, label: it.name, icon: iconOf(it.id) })))
  rawList.splice(0, rawList.length, ...[...rawResources].sort((a, b) => compareText(itemName(a), itemName(b))))
})
const MINERS: [MinerLevel, string][] = [
  [1, 'v.1'],
  [2, 'v.2'],
  [3, 'v.3']
]
const PURITY: [Purity, string, string][] = [
  ['impuro', N_('Impuro'), N_('Nós impuros de {item}')],
  ['normal', N_('Normal'), N_('Nós normais de {item}')],
  ['puro', N_('Puro'), N_('Nós puros de {item}')]
]

function StepTitle({ n, text }: { n: number; text: string }) {
  return (
    <span className="planner-step">
      <span className="planner-step-n">{n}</span>
      {text}
    </span>
  )
}

export function PlannerPanel({ bpId, onClose }: { bpId: string; onClose: () => void }) {
  const doc = useWorkspace((s) => s.current?.doc ?? null)
  useDoc(doc ?? undefinedDoc)
  const stored = usePlanner((s) => s.plans[bpId])
  const bpPlan = { ...emptyPlan(), ...stored }
  // Alternativas liberadas e Priorizar valem para o workspace inteiro (salvas no documento).
  const plan: PlanState = doc ? { ...bpPlan, ...readSharedPlan(doc) } : bpPlan
  const setPlan = usePlanner((s) => s.set)
  const resetPlan = usePlanner((s) => s.reset)
  const set = (patch: Partial<PlanState>) => {
    const shared: Partial<SharedPlan> = {}
    const own: Partial<PlanState> = {}
    for (const [k, v] of Object.entries(patch)) {
      if ((SHARED_KEYS as readonly string[]).includes(k)) (shared as Record<string, unknown>)[k] = v
      else (own as Record<string, unknown>)[k] = v
    }
    if (doc && Object.keys(shared).length) writeSharedPlan(doc, shared)
    if (Object.keys(own).length) setPlan(bpId, own)
  }
  const [altsOpen, setAltsOpen] = useState(false)
  const current = useWorkspace((s) => s.current)
  const session = usePlanner((s) => s.session)
  const setSession = usePlanner((s) => s.setSession)
  const [error, setError] = useState<string | null>(null)

  /** Gerar: resolve e abre a prévia (num documento temporário; o blueprint não muda). */
  const generate = async () => {
    // Já tem uma prévia com edições: confirmar antes de substituir.
    if (session && session.bpId === bpId && session.history.undoStack.length > 0) {
      const ok = await perguntar({ titulo: t('Gerar de novo?'), mensagem: t('A prévia atual é substituída, e as edições que você fez nela se perdem.'), confirmar: t('Gerar de novo') })
      if (!ok) return
    }
    const res = solvePlan(plan)
    if (!res.ok) return setError(res.reason)
    setError(null)
    const pdoc = new Y.Doc()
    // A tela redesenha a cada mudança do documento (inclusive o Ctrl+Z da prévia).
    trackVersions(pdoc)
    // Na prévia, sem grupo: o grupo com tudo é criado ao inserir no blueprint.
    buildPlan(pdoc, PREVIEW_BP, plan, res, false)
    // O histórico da prévia começa depois de montar: Ctrl+Z desfaz só as suas edições nela.
    setSession({ bpId, doc: pdoc, history: createHistory(pdoc, MAX_UNDO_PREVIEW), title: planTitle(plan) })
  }


  // Etapa 3 pelo MESMO solver do Gerar (alternativas, Conversor, recursos desligados e Priorizar):
  // o que a lista mostra é o que a linha vai usar. Roda em milissegundos a cada mudança.
  const solved = useMemo(() => (hasRequest(plan) ? solvePlan(plan) : null), [plan.goals, plan.power, plan.external, plan.alts, plan.skipAlts, plan.goal, plan.allowConverter, plan.blockedRaws])
  const { intermediates, raws } = useMemo(() => {
    if (!solved?.ok) return { intermediates: [] as { itemId: string; rate: number }[], raws: [] as { itemId: string; rate: number }[] }
    const goals = new Set(plan.goals.map((g) => g.itemId))
    const made = new Map<string, number>()
    const used = new Map<string, number>()
    for (const m of solved.machines) {
      const r = recipes[m.recipeId]
      if (!r) continue
      r.outs.forEach((o) => made.set(o.item, (made.get(o.item) ?? 0) + o.perMin * m.count))
      r.ins.forEach((i) => used.set(i.item, (used.get(i.item) ?? 0) + i.perMin * m.count))
    }
    // Combustível e água dos geradores (energia pedida).
    for (const n of powerNeeds(plan.power)) used.set(n.itemId, (used.get(n.itemId) ?? 0) + n.rate)
    // Intermediários: o que a linha consome e não é recurso bruto (produzido aqui ou vindo de fora).
    const inter = [...used]
      .filter(([id]) => !rawResources.has(id) && !goals.has(id))
      .map(([itemId, rate]) => ({ itemId, rate }))
      .sort((a, b) => b.rate - a.rate)
    // Recursos brutos: extraídos ou, se marcados "de fora", vindos de fora.
    const rawRates = new Map(solved.raws.map((r) => [r.itemId, r.rate]))
    for (const imp of solved.imports) if (rawResources.has(imp.itemId)) rawRates.set(imp.itemId, (rawRates.get(imp.itemId) ?? 0) + imp.rate)
    return { intermediates: inter, raws: [...rawRates].map(([itemId, rate]) => ({ itemId, rate })).sort((a, b) => b.rate - a.rate) }
  }, [solved, plan.goals, plan.power])
  const mined = raws.filter((n) => minedResources.has(n.itemId) && !plan.external.includes(n.itemId))

  const setGoals = (goals: PlanRow[]) => set({ goals })
  const setPower = (power: PowerRow[]) => set({ power })
  // Geradores que existem nesta versão e têm combustível que a linha consegue fazer.
  const genOptions = Object.keys(generators)
    .filter((id) => buildings[id] && usableFuels(id).length > 0)
    .map((id) => ({ id, label: buildingName(id), icon: iconOf(id) }))
  const toggleExternal = (id: string) => set({ external: plan.external.includes(id) ? plan.external.filter((x) => x !== id) : [...plan.external, id] })
  const usable = usableAlts(plan)

  const reset = async () => {
    const ok = await perguntar({ titulo: t('Reiniciar o planejador?'), mensagem: t('O pedido, o que vem de fora, a extração e o “Usar aqui” das alternativas deste blueprint são apagados. As alternativas liberadas no jogo e o resto de “Como montar a linha” continuam (valem para o workspace).'), confirmar: t('Reiniciar'), perigo: true })
    if (ok) resetPlan(bpId)
  }

  const needRow = (n: { itemId: string; rate: number }) => {
    const ext = plan.external.includes(n.itemId)
    return (
      <label key={n.itemId} className={`planner-need${ext ? ' ext' : ''}`}>
        <span className="planner-item">
          {iconOf(n.itemId) && <img src={iconOf(n.itemId)!} alt="" />}
          <span className="ellipsis">{itemName(n.itemId)}</span>
        </span>
        <span className="mono small planner-need-rate">
          {fmt(n.rate)} {rateUnit(n.itemId)}
        </span>
        <span className="planner-ext" title={t('Marque se este item já chega de outro blueprint ou de trem')}>
          <input type="checkbox" checked={ext} onChange={() => toggleExternal(n.itemId)} />
          {t('de fora')}
        </span>
      </label>
    )
  }

  return (
    <aside className="card-panel planner-panel">
      <div className="card-panel-head">
        <h2>{t('Planejador')}</h2>
        <button type="button" className="close-btn" title={t('Fechar o painel (o que foi preenchido continua guardado)')} onClick={onClose}>
          {t('Fechar')}
          <Icon name="close" size={13} stroke={2.4} />
        </button>
      </div>
      <div className="card-panel-body">
        {error && (
          <div className="planner-error">
            <Icon name="alert" size={14} />
            <span>{error}</span>
          </div>
        )}
        <span className="muted small planner-intro">{t('Monte por etapas: diga o que quer produzir, veja o que a linha precisa e ajuste ao seu nível do jogo. Você vê a sugestão antes de ela entrar no blueprint.')}</span>

        {/* 1. O que produzir */}
        <PanelBox id="planner-1" title={<StepTitle n={1} text={t('O que produzir')} />} gap={8}>
          <div className="planner-rows">
            {plan.goals.length === 0 && <span className="muted small">{t('Nenhum produto ainda.')}</span>}
            {plan.goals.map((r, i) => (
              <div key={r.itemId} className="planner-row">
                <span className="planner-item">
                  {iconOf(r.itemId) && <img src={iconOf(r.itemId)!} alt="" />}
                  <span className="ellipsis">{itemName(r.itemId)}</span>
                </span>
                <NumberInput
                  className="field mono planner-rate"
                  value={r.rate}
                  min={0}
                  decimals={2}
                  ariaLabel={t('Quantidade por minuto de {item}', { item: itemName(r.itemId) })}
                  onCommit={(rate) => setGoals(plan.goals.map((x, j) => (j === i ? { ...x, rate } : x)))}
                />
                <span className="muted small planner-unit">{rateUnit(r.itemId)}</span>
                <button type="button" className="pin-link-auto" title={t('Remover')} aria-label={t('Remover {item}', { item: itemName(r.itemId) })} onClick={() => setGoals(plan.goals.filter((_, j) => j !== i))}>
                  <Icon name="close" size={12} stroke={2.2} />
                </button>
              </div>
            ))}
            <IconSelect
              key={plan.goals.length}
              size="panel"
              ariaLabel={t('Adicionar produto')}
              options={productOptions.filter((o) => !plan.goals.some((r) => r.itemId === o.id))}
              value={null}
              onChange={(id) => id && setGoals([...plan.goals, { itemId: id, rate: 10 }])}
              placeholder={t('+ Adicionar produto…')}
              searchPlaceholder={t('Buscar item')}
            />
          </div>
          <span className="planner-sub">{t('Energia')}</span>
          <span className="muted small">{t('Quantos MW produzir e com qual gerador. O planejador monta os geradores e o que os alimenta (combustível e água).')}</span>
          <div className="planner-rows">
            {plan.power.map((p, i) => {
              const g = generators[p.generatorId]
              const fuels = usableFuels(p.generatorId)
              const n = generatorCount(p)
              const edit = (patch: Partial<PowerRow>) => setPower(plan.power.map((x, j) => (j === i ? { ...x, ...patch } : x)))
              return (
                <div key={`${p.generatorId}:${i}`} className="planner-power">
                  <div className="planner-row">
                    <span className="planner-item">
                      {iconOf(p.generatorId) && <img src={iconOf(p.generatorId)!} alt="" />}
                      <span className="ellipsis">{buildingName(p.generatorId)}</span>
                    </span>
                    <NumberInput className="field mono planner-rate" value={p.mw} min={0} decimals={1} ariaLabel={t('MW com {gerador}', { gerador: buildingName(p.generatorId) })} onCommit={(mw) => edit({ mw })} />
                    <span className="muted small planner-unit">MW</span>
                    <button type="button" className="pin-link-auto" title={t('Remover')} aria-label={t('Remover energia com {gerador}', { gerador: buildingName(p.generatorId) })} onClick={() => setPower(plan.power.filter((_, j) => j !== i))}>
                      <Icon name="close" size={12} stroke={2.2} />
                    </button>
                  </div>
                  <div className="planner-power-fuel">
                    <IconSelect
                      size="panel"
                      ariaLabel={t('Combustível')}
                      options={fuels.map((f) => ({ id: f, label: itemName(f), icon: iconOf(f) }))}
                      value={p.fuelId}
                      onChange={(fuelId) => fuelId && edit({ fuelId })}
                      placeholder={t('Combustível')}
                      searchPlaceholder={t('Buscar combustível')}
                    />
                    <span className="muted small mono" title={t('Cada {gerador} gera {mw} MW a 100%', { gerador: buildingName(p.generatorId), mw: fmt(g?.power ?? 0) })}>
                      {n === 1 ? t('{n} gerador', { n: fmt(n) }) : t('{n} geradores', { n: fmt(n) })}
                    </span>
                  </div>
                </div>
              )
            })}
            <IconSelect
              key={`power-${plan.power.length}`}
              size="panel"
              ariaLabel={t('Adicionar energia')}
              options={genOptions}
              value={null}
              onChange={(id) => id && setPower([...plan.power, { generatorId: id, fuelId: usableFuels(id)[0], mw: generators[id].power * 4 }])}
              placeholder={t('+ Adicionar energia…')}
              searchPlaceholder={t('Buscar gerador')}
            />
          </div>
        </PanelBox>

        {/* 2. Como montar a linha: o que pode usar e qual caminho preferir (muda o cálculo das etapas seguintes) */}
        <PanelBox id="planner-4" title={<StepTitle n={2} text={t('Como montar a linha')} />} gap={8}>
          <span className="muted small">{t('O que a linha pode usar e qual caminho preferir. Muda o cálculo das próximas etapas.')}</span>
          {/* Receitas alternativas: tela própria (progresso no jogo, vale para o workspace). */}
          <button type="button" className="planner-alts-link" onClick={() => setAltsOpen(true)}>
            <Icon name="book" size={15} />
            <span className="grow">
              <b>{t('Receitas alternativas')}</b>
              <span className="muted small">
                {plan.alts.length ? (
                  <>
                    {t('{n} liberadas no jogo', { n: plan.alts.length })} · <span className="planner-alts-use">{t('{n} usadas aqui', { n: usable.length })}</span>
                  </>
                ) : (
                  t('Nenhuma liberada no jogo')
                )}
              </span>
            </span>
            <span className="text-link small">{t('Editar')}</span>
          </button>
          <span className="planner-sub">{t('Priorizar')}</span>
          <span className="muted small">{t('Quando há mais de um caminho (principalmente com receitas alternativas), qual escolher.')}</span>
          <div className="segmented" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {(
              [
                ['recursos', t('Menos recursos'), t('Gasta menos recurso bruto, pesando pela raridade no mapa (evita gastar enxofre, MAE, urânio…)')],
                ['maquinas', t('Menos máquinas'), t('Monta a linha com menos construções')],
                ['energia', t('Menos energia'), t('Consome menos MW')]
              ] as const
            ).map(([id, text, tip]) => (
              <button key={id} type="button" title={tip} aria-pressed={plan.goal === id} onClick={() => set({ goal: id })}>
                {text}
              </button>
            ))}
          </div>
          <label className="lock-opt planner-opt">
            <input type="checkbox" checked={plan.allowConverter} onChange={(e) => set({ allowConverter: e.target.checked })} />
            <span className="grow">
              <span>{t('Permitir conversões de recurso')}</span>
              <span className="muted small">{t('Receitas do Conversor, que transformam um recurso em outro (ex.: enxofre + MAE → calcário).')}</span>
            </span>
          </label>
          <span className="planner-sub">{t('Recursos que pode usar · {n} de {total}', { n: rawList.length - plan.blockedRaws.length, total: rawList.length })}</span>
          <div className="planner-raw-chips">
            {rawList.map((id) => {
              const off = plan.blockedRaws.includes(id)
              return (
                <button
                  key={id}
                  type="button"
                  className={`planner-raw-chip${off ? ' off' : ''}`}
                  aria-pressed={!off}
                  title={off ? t('Não usar {item} (clique para liberar)', { item: itemName(id) }) : t('Usar {item} (clique para não usar)', { item: itemName(id) })}
                  onClick={() => set({ blockedRaws: off ? plan.blockedRaws.filter((x) => x !== id) : [...plan.blockedRaws, id] })}
                >
                  {iconOf(id) && <img src={iconOf(id)!} alt="" />}
                  {itemName(id)}
                </button>
              )
            })}
          </div>
        </PanelBox>

        {/* 3. O que a linha precisa */}
        <PanelBox id="planner-2" title={<StepTitle n={3} text={t('O que a linha precisa')} />} gap={8}>
          {!hasRequest(plan) ? (
            <span className="muted small">{t('Adicione um produto ou energia na etapa 1 para ver o que a linha precisa.')}</span>
          ) : (
            <>
              {solved && !solved.ok && <span className="planner-warn small">{solved.reason}</span>}
              <span className="muted small">{t('Calculado com o que está em “Como montar a linha”. Marque “de fora” o que já chega de outro blueprint ou de trem: a linha não produz esse item (nem o que ele usaria).')}</span>
              {intermediates.length > 0 && <span className="planner-sub">{t('Intermediários')}</span>}
              <div className="planner-needs">{intermediates.map(needRow)}</div>
              {raws.length > 0 && <span className="planner-sub">{t('Recursos brutos')}</span>}
              <div className="planner-needs">{raws.map(needRow)}</div>
            </>
          )}
        </PanelBox>

        {/* 4. Extração */}
        <PanelBox id="planner-3" title={<StepTitle n={4} text={t('Extração')} />} gap={8}>
          <span className="muted small">{t('Escolha a mineradora do seu nível e quantos nós de cada pureza você tem para cada minério. O total mostra se dá conta do que a linha precisa.')}</span>
          <div className="label">
            <span>{t('Mineradora disponível')}</span>
            <div className="segmented" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              {MINERS.map(([lv, text]) => (
                <button key={lv} type="button" aria-pressed={plan.miner === lv} onClick={() => set({ miner: lv })}>
                  {text}
                </button>
              ))}
            </div>
          </div>
          {mined.length === 0 ? (
            <span className="muted small">{hasRequest(plan) ? t('Nenhum minério para extrair (ou todos vêm de fora).') : t('Os minérios aparecem aqui depois da etapa 1.')}</span>
          ) : (
            <div className="planner-ores">
              {mined.map((n) => {
                const counts = plan.nodes[n.itemId] ?? noNodes()
                const total = nodesTotal(plan.miner, counts)
                const diff = total - n.rate
                const setCount = (p: Purity, v: number) => set({ nodes: { ...plan.nodes, [n.itemId]: { ...counts, [p]: Math.max(0, v) } } })
                return (
                  <div key={n.itemId} className="planner-ore">
                    <div className="planner-ore-head">
                      <span className="planner-item">
                        {iconOf(n.itemId) && <img src={iconOf(n.itemId)!} alt="" />}
                        <span className="ellipsis">{itemName(n.itemId)}</span>
                      </span>
                      <span className="muted small mono">{t('precisa {n}/min', { n: fmt(n.rate) })}</span>
                    </div>
                    <div className="planner-nodes">
                      {PURITY.map(([p, text, nodesLabel]) => (
                        <div key={p} className="planner-node">
                          <span className="planner-node-label">
                            {t(text)}
                            <span className="muted mono">{fmt(nodeRate(plan.miner, p))}/min</span>
                          </span>
                          <span className="stepper" role="group" aria-label={t(nodesLabel, { item: itemName(n.itemId) })}>
                            <button type="button" aria-label={t('Menos um nó')} disabled={counts[p] <= 0} onClick={() => setCount(p, counts[p] - 1)}>
                              −
                            </button>
                            <span className="mono">{counts[p]}</span>
                            <button type="button" aria-label={t('Mais um nó')} onClick={() => setCount(p, counts[p] + 1)}>
                              +
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className={`planner-ore-total ${total === 0 ? 'none' : diff < -0.001 ? 'short' : 'ok'}`}>
                      <span>
                        {tn('Total {valor}', { valor: <b className="mono">{fmt(total)}/min</b> })}
                      </span>
                      <span className="mono">{total === 0 ? t('nenhum nó ainda') : diff < -0.001 ? t('faltam {n}/min', { n: fmt(-diff) }) : diff > 0.001 ? t('sobram {n}/min', { n: fmt(diff) }) : t('exato')}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </PanelBox>
      </div>
      <div className="planner-foot">
        <button type="button" className="btn-ghost planner-reset" onClick={() => void reset()} title={t('Apagar o que foi preenchido para este blueprint')}>
          {t('Reiniciar')}
        </button>
        <button type="button" className="btn-primary planner-generate" disabled={!hasRequest(plan)} onClick={() => void generate()}>
          <Icon name="chart" size={15} />
          {session && session.bpId === bpId ? t('Gerar de novo') : t('Gerar')}
        </button>
      </div>
      {altsOpen && doc && <AlternatesModal doc={doc} skip={plan.skipAlts} onSkip={(skipAlts) => set({ skipAlts })} onClose={() => setAltsOpen(false)} />}
    </aside>
  )
}
