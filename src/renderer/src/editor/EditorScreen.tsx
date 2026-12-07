import { useEffect, useState } from 'react'
import { updatePresence } from '../presence'
import { ReactFlowProvider } from '@xyflow/react'
import { useWorkspace } from '../workspace'
import { useUi } from '../store'
import { Icon } from '../components/Icon'
import { InlineName, Sidebar } from './Sidebar'
import { Summary, SummaryToggle } from './Summary'
import { EditorCanvas } from './Canvas'
import { CardPanel } from './CardPanel'
import { IconPicker } from './IconPicker'
import { iconOf } from '../game'
import { GroupPanel } from './GroupPanel'
import { ProblemsPanel } from './ProblemsPanel'
import { PlannerPanel } from './PlannerPanel'
import { PlannerPreview } from './PlannerPreview'
import { PREVIEW_BP, usePlanner } from './planner'
import { avisar } from '../components/Toast'
import { calcBlueprint } from './calc'
import { useChecks, useIgnored } from '../features/checks/checksReal'
import { fmt, powerOf } from './CardNode'
import { t } from '../i18n'
import { copyCards, createBlueprint, createGroup, pasteCards, updateGroup, updateBlueprint, readBlueprints, readCard, readCards, readFolders, useDoc } from './model'

// Tela Blueprints com dados reais do workspace.
export function EditorScreen() {
  const current = useWorkspace((s) => s.current)!
  const updateLocal = useWorkspace((s) => s.updateLocal)
  const summaryHidden = useUi((s) => s.summaryHidden)
  const setRecipesOpen = useUi((s) => s.setRecipesOpen)
  const doc = current.doc
  useDoc(doc)
  const [selected, setSelected] = useState<string[]>([])
  const [clearToken, setClearToken] = useState(0)
  const [groupSel, setGroupSel] = useState<string[]>([])
  // Lista de problemas à direita (aberta pelo triângulo do board) e pedido de ir até um card.
  const [problemsOpen, setProblemsOpen] = useState<'erro' | 'aviso' | null>(null)
  // Prévia do planejador (documento temporário) aberta sobre o blueprint.
  const session = usePlanner((s) => s.session)
  const setSession = usePlanner((s) => s.setSession)
  // Painel do planejador de produção (fica aberto enquanto se preenche, mesmo clicando nos cards).
  const [plannerOpen, setPlannerOpen] = useState(false)
  const [focusReq, setFocusReq] = useState<{ id: string; n: number } | null>(null)
  // Alertas (os mesmos da Verificação); o painel mostra os que envolvem o blueprint aberto.
  const allChecks = useChecks()
  const { ign: ignored } = useIgnored()
  // Veio de um link (Verificação): vai até o card pedido depois que o board montar.
  const cardFocus = useUi((s) => s.cardFocus)
  useEffect(() => {
    if (!cardFocus) return
    useUi.getState().setCardFocus(null)
    // Sem limpar o timer: limpar o pedido no store re-roda o efeito antes de o board montar.
    setTimeout(() => setFocusReq((r) => ({ id: cardFocus, n: (r?.n ?? 0) + 1 })), 350)
  }, [cardFocus])
  const [picking, setPicking] = useState(false)
  // Edição do nome no título (duplo clique, ou logo depois de criar pelo trilho).
  const [editingTitle, setEditingTitle] = useState(false)
  const closePanel = () => {
    setSelected([])
    setClearToken((n) => n + 1)
  }

  const blueprints = readBlueprints(doc)
  const wanted = current.local.ui.activeBlueprintId
  const active = blueprints.find((b) => b.id === wanted) ?? blueprints[0] ?? null
  const pick = (id: string) => {
    setSelected([])
    setFocusReq(null)
    updateLocal(() => ({ activeBlueprintId: id }))
  }

  // Presença: qual blueprint estou vendo.
  const activeId = active?.id ?? null
  useEffect(() => updatePresence({ blueprintId: activeId, cursor: null }), [activeId])

  // Cards selecionados podem ter sido excluídos (por você ou por outra pessoa).
  useEffect(() => {
    if (selected.some((id) => !readCard(doc, id))) setSelected(selected.filter((id) => readCard(doc, id)))
  })

  if (!active) {
    return (
      <div className="screen">
        <Sidebar doc={doc} activeId={null} onPick={pick} onCreated={() => setEditingTitle(true)} />
        <div className="empty-ws">
          <div className="empty-card">
            <span className="empty-icon">
              <Icon name="grid" size={24} />
            </span>
            <b>{t('Nenhum blueprint ainda')}</b>
            <span className="muted">{t('Um blueprint é uma fábrica ou um trecho dela: as máquinas, as minas e o que entra e sai.')}</span>
            <button type="button" className="btn-primary" onClick={() => {
                pick(createBlueprint(doc, t('Novo blueprint')))
                setEditingTitle(true)
              }}>
              <Icon name="plus" size={14} stroke={2.4} /> {t('Novo blueprint')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  const cards = readCards(doc, active.id)
  // Selos calculados pela cascata: a máquina que trabalha a 50% (falta insumo) gasta, na média,
  // metade da energia; o gerador com metade do combustível (ou da água) gera metade.
  const calc = calcBlueprint(doc, active.id)
  const effOf = (id: string) => calc.cards[id]?.eff ?? 1
  const machines = cards.filter((c) => c.kind === 'maquina' || c.kind === 'mina').reduce((a, c) => a + c.count, 0)
  const slow = cards.filter((c) => c.kind === 'maquina' && c.recipeId && effOf(c.id) < 0.9999)
  const slowCount = slow.reduce((a, c) => a + c.count, 0)
  const idleCount = slow.filter((c) => effOf(c.id) < 0.0001).reduce((a, c) => a + c.count, 0)
  const consumoMax = cards.reduce((a, c) => a + Math.min(0, powerOf(c)), 0)
  const consumo = cards.reduce((a, c) => a + Math.min(0, powerOf(c)) * (c.kind === 'maquina' ? effOf(c.id) : 1), 0)
  const geracaoMax = cards.reduce((a, c) => a + Math.max(0, powerOf(c)), 0)
  const geracao = cards.reduce((a, c) => a + Math.max(0, powerOf(c)) * (c.kind === 'gerador' ? effOf(c.id) : 1), 0)
  const saldo = geracao + consumo
  const folder = readFolders(doc).find((f) => f.id === active.folderId)
  const problems = allChecks.filter((p) => p.alvos && active.id in p.alvos && !ignored.includes(p.id))
  const errorCount = problems.filter((p) => p.sev === 'erro').length
  const warningCount = problems.length - errorCount

  return (
    <div className="screen">
      <Sidebar doc={doc} activeId={active.id} onPick={pick} onCreated={() => setEditingTitle(true)} />
      {/* A barra do blueprint ocupa também a largura do resumo; o resumo fica abaixo dela. */}
      <main className="bp-main">
        <header className="bp-head">
          <SummaryToggle />
          <div className="bp-icon-wrap">
            <button type="button" className={`bp-icon-btn${active.icon ? '' : ' empty'}`} title={t('Escolher ícone do blueprint')} aria-label={t('Escolher ícone do blueprint')} onClick={() => setPicking((p) => !p)}>
              {active.icon && iconOf(active.icon) ? <img src={iconOf(active.icon)!} alt="" /> : <Icon name="pencil" size={16} />}
            </button>
            {picking && <IconPicker value={active.icon} onPick={(icon) => updateBlueprint(doc, active.id, { icon })} onClose={() => setPicking(false)} />}
          </div>
          <div className="bp-title">
            <span className="muted small">{t('Blueprints')}{folder ? ` / ${folder.name}` : active.pinned ? ` / ${t('Fixados')}` : ''}</span>
            {editingTitle ? (
              <span className="bp-title-edit">
                <InlineName
                  key={active.id}
                  value={active.name}
                  onDone={(name) => {
                    if (name !== null) updateBlueprint(doc, active.id, { name: name || t('Sem nome') })
                    setEditingTitle(false)
                  }}
                />
              </span>
            ) : (
              <h1 title={t('Duplo clique para renomear')} onDoubleClick={() => setEditingTitle(true)}>
                {active.name}
              </h1>
            )}
          </div>
          <div className="chips">
            <span
              className="chip"
              title={
                slowCount
                  ? `${t('{n} máquinas e mineradoras · {lentas} abaixo de 100% por falta de insumo', { n: machines, lentas: slowCount })}${idleCount ? ` ${t('({n} paradas)', { n: idleCount })}` : ''}`
                  : t('{n} máquinas e mineradoras, todas a 100%', { n: machines })
              }
            >
              <span className="muted">{t('Máquinas')}</span>
              <b className="mono">{machines}</b>
              {slowCount > 0 && <span className="chip-sub warn mono">{t('{n} abaixo de 100%', { n: slowCount })}</span>}
            </span>
            <span className="chip" title={t('Consumo real pela cascata: {a} MW · com tudo a 100%: {b} MW', { a: fmt(-consumo), b: fmt(-consumoMax) })}>
              <span className="muted">{t('Consumo')}</span>
              <b className="mono">{fmt(-consumo)} MW</b>
              {consumo > consumoMax + 0.01 && <span className="chip-sub mono">{t('de {n}', { n: fmt(-consumoMax) })}</span>}
            </span>
            {geracaoMax > 0 && (
              <span className="chip" title={t('Geração real pelo combustível e água que chegam: {a} MW · com tudo abastecido: {b} MW', { a: fmt(geracao), b: fmt(geracaoMax) })}>
                <span className="muted">{t('Geração')}</span>
                <b className="mono" style={{ color: '#E5C15A' }}>
                  {fmt(geracao)} MW
                </b>
                {geracao < geracaoMax - 0.01 && <span className="chip-sub mono">{t('de {n}', { n: fmt(geracaoMax) })}</span>}
              </span>
            )}
            {geracaoMax > 0 && (
              <span className="chip" title={saldo >= 0 ? t('Sobra energia: a geração cobre o consumo') : t('Falta energia: o consumo passa da geração')}>
                <span className="muted">{t('Saldo')}</span>
                <b className="mono" style={{ color: saldo >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                  {saldo >= 0 ? '+' : ''}
                  {fmt(saldo)} MW
                </b>
              </span>
            )}
          </div>
          {/* Pesquisa de receitas (Ctrl K): só faz sentido dentro do blueprint. */}
          <button type="button" className="recipe-trigger" title={t('Pesquisar receitas')} onClick={() => setRecipesOpen(true)}>
            <Icon name="search" size={15} />
            <span>{t('Receitas')}</span>
            <kbd>Ctrl K</kbd>
          </button>
          {/* Planejador: monta uma linha de produção a partir do que se quer produzir. */}
          <button type="button" className={`planner-btn${plannerOpen ? ' on' : ''}`} aria-pressed={plannerOpen} title={t('Montar uma linha de produção a partir do que você quer produzir')} onClick={() => {
            setProblemsOpen(null)
            setPlannerOpen(!plannerOpen)
          }}>
            <Icon name="chart" size={15} />
            {t('Planejador')}
          </button>
        </header>
        {/* Prévia do planejador aberta: ocupa a área do blueprint, só com o esquema gerado. */}
        {session && session.bpId === active.id ? (
          <div className="bp-body">
            <PlannerPreview
              session={session}
              onRefuse={() => setSession(null)}
              onInsert={() => {
                // Cola tudo no blueprint (cards, fios e o grupo), à direita do que já existe, como uma ação só.
                const ids = readCards(session.doc, PREVIEW_BP).map((c) => c.id)
                const clip = copyCards(session.doc, ids)
                if (!clip) return
                const others = readCards(doc, active.id)
                const xs = clip.cards.map((c) => (c.fields.pos as { x: number }).x)
                const ys = clip.cards.map((c) => (c.fields.pos as { y: number }).y)
                const startX = others.length ? Math.max(...others.map((c) => c.pos.x)) + 420 : 0
                const startY = others.length ? Math.min(...others.map((c) => c.pos.y)) : 0
                current.history.stopCapturing()
                let pasted: string[] = []
                // Colar e agrupar tudo numa transação só: um Ctrl+Z desfaz a inserção inteira.
                doc.transact(() => {
                  pasted = pasteCards(doc, active.id, { ...clip, groups: [] }, { x: startX - Math.min(...xs), y: startY - Math.min(...ys) })
                  const gid = createGroup(doc, active.id, pasted)
                  if (gid) updateGroup(doc, gid, { name: t('Planejador · {titulo}', { titulo: session.title }) })
                })
                current.history.stopCapturing()
                setSession(null)
                setPlannerOpen(false)
                if (pasted[0]) setFocusReq((r) => ({ id: pasted[pasted.length - 1], n: (r?.n ?? 0) + 1 }))
                avisar(t('Inserido no blueprint · Ctrl+Z desfaz'), 3000)
              }}
            />
            {/* O planejador continua aberto ao lado: muda um parâmetro e gera de novo. */}
            {plannerOpen && <PlannerPanel bpId={active.id} onClose={() => setPlannerOpen(false)} />}
          </div>
        ) : (
        <div className="bp-body">
          {!summaryHidden && <Summary doc={doc} bpId={active.id} />}
          <div className="bp-canvas">
            <ReactFlowProvider key={active.id}>
              <EditorCanvas doc={doc} bpId={active.id} selected={selected} onSelect={setSelected} clearToken={clearToken}
                onSelectGroups={setGroupSel}
                problemCount={errorCount}
                warningCount={warningCount}
                onOpenProblems={(tab) => {
                  setPlannerOpen(false)
                  setProblemsOpen(tab)
                }}
                focusRequest={focusReq}
              />
            </ReactFlowProvider>
          </div>
          {/* Painéis da direita (planejador, card, grupo, problemas): também abaixo da barra principal. */}
          {plannerOpen && <PlannerPanel bpId={active.id} onClose={() => setPlannerOpen(false)} />}
          {!plannerOpen && problemsOpen && (
            <ProblemsPanel
              bpId={active.id}
              problems={problems}
              tab={problemsOpen}
              onTab={setProblemsOpen}
              onFocus={(id) => setFocusReq((r) => ({ id, n: (r?.n ?? 0) + 1 }))}
              onClose={() => setProblemsOpen(null)}
            />
          )}
          {!plannerOpen && !problemsOpen && selected.length === 1 && groupSel.length === 0 && <CardPanel doc={doc} cardId={selected[0]} onClose={closePanel} />}
          {!plannerOpen && !problemsOpen && selected.length === 0 && groupSel.length === 1 && <GroupPanel doc={doc} groupId={groupSel[0]} onClose={closePanel} />}
        </div>
        )}
      </main>
    </div>
  )
}
