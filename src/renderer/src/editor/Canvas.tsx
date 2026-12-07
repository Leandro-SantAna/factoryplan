import { calcBlueprint } from './calc'
import { perguntar } from '../components/ConfirmDialog'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react'
import {
  Background,
  BackgroundVariant,
  MiniMap,
  Panel,
  ReactFlow,
  SelectionMode,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange
} from '@xyflow/react'
import type * as Y from 'yjs'
import { dockEntries, dockGroups, iconOf, itemName, recipes } from '../game'
import { useWorkspace } from '../workspace'
import { useUi } from '../store'
import { Icon } from '../components/Icon'
import { ZoomControls } from '../components/ZoomControls'
import { CATEGORY, CardNode, GroupBox, categoryOf, fmt, itemColor, type CardNodeT, type GroupNodeT } from './CardNode'
import {
  addCard,
  addLink,
  connectionItem,
  connectionRate,
  connectionProducts,
  copyCards,
  createGroup,
  addToGroup,
  removeFromGroups,
  deleteGroup,
  groupOf,
  readGroups,
  renameGroup,
  deleteCards,
  deleteLinks,
  isOrphan,
  linksLostIf,
  pasteCards,
  pinsOf,
  pruneLinks,
  readBlueprints,
  readCard,
  readCards,
  readLinks,
  updateCard,
  setLinkRate,
  updateLink,
  useDoc,
  type Card,
  type Clipboard,
  type Link
} from './model'
import { readStations, readTrains } from './rail'
import { RemoteCursors } from './RemoteCursors'
import { useChecks, useIgnored } from '../features/checks/checksReal'
import { updatePresence } from '../presence'
import { t, tn } from '../i18n'

const nodeTypes = { card: CardNode, group: GroupBox }
type AnyNode = CardNodeT | GroupNodeT
const GROUP = 'grp:'
/** Tipos de alerta da Verificação que dizem respeito ao transporte de um Envia. */
const TRANSPORT_TIPOS = new Set(['semtransp', 'vagao', 'sentido', 'tipo', 'rota', 'desvio', 'produto'])
const GROUP_PAD = 24
const DND = 'application/x-factoryplan'

// Área de transferência dos cards: fica na memória do app, então dá para copiar num blueprint e
// colar em outro.
let clipboard: Clipboard | null = null
let pasteCount = 0

type Props = {
  doc: Y.Doc
  bpId: string
  selected: string[]
  onSelect: Dispatch<SetStateAction<string[]>>
  /** Muda quando a tela pede para limpar a seleção (ex.: fechou o painel do card). */
  clearToken: number
  /** Grupos selecionados (pelo fundo), para a tela mostrar o painel do grupo. */
  onSelectGroups: (ids: string[]) => void
  /** Quantos erros e avisos o blueprint tem (botões no canto) e como abrir a lista de cada um. */
  problemCount: number
  warningCount: number
  onOpenProblems: (tab: 'erro' | 'aviso') => void
  /** Pedido da tela para levar o board até um card (muda o n a cada pedido). */
  focusRequest: { id: string; n: number } | null
  /** Canvas de um documento temporário (prévia do planejador): não guarda o enquadramento nem envia o ponteiro. */
  ephemeral?: boolean
}

const parseHandle = (h: string | null | undefined) => {
  const [dir, ...rest] = (h ?? '').split(':')
  return { dir, itemId: rest.join(':') }
}

// Atalhos não valem enquanto se digita num campo.
const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

const endpoints = (c: Connection) => {
  const s = parseHandle(c.sourceHandle)
  const t = parseHandle(c.targetHandle)
  const item = s.itemId === '*' ? t.itemId : s.itemId
  return { from: { cardId: c.source, itemId: item }, to: { cardId: c.target, itemId: item } }
}

export function EditorCanvas({ doc, bpId, selected, onSelect, clearToken, onSelectGroups, problemCount, warningCount, onOpenProblems, focusRequest, ephemeral = false }: Props) {
  const version = useDoc(doc)
  const viewport = useWorkspace((s) => s.current?.local.ui.viewports[bpId])
  const updateLocal = useWorkspace((s) => s.updateLocal)
  const rfApi = useReactFlow()
  const { screenToFlowPosition } = rfApi
  const [nodes, setNodes, onNodesChange] = useNodesState<CardNodeT>([])
  // Alertas de transporte da Verificação, por card Envia (não ignorados): marcam a faixa do trem.
  const checks = useChecks()
  const { ign } = useIgnored()
  const transportIssues = useMemo(() => {
    const out: Record<string, { sev: 'erro' | 'aviso'; titulo: string }> = {}
    if (ephemeral) return out
    for (const p of checks) {
      if (!TRANSPORT_TIPOS.has(p.tipo) || ign.includes(p.id) || !p.alvos) continue
      const envia = Object.values(p.alvos)[0]
      if (!envia || out[envia]?.sev === 'erro') continue
      out[envia] = { sev: p.sev, titulo: p.titulo }
    }
    return out
  }, [checks, ign, ephemeral])
  const [selectedEdges, setSelectedEdges] = useState<string[]>([])
  const [selectedGroups, setSelectedGroups] = useState<string[]>([])
  const reconnected = useRef(true)

  // Ctrl/Shift lidos do próprio clique do mouse (mais confiável que acompanhar o teclado).
  // Durante a caixa de seleção (Shift + arrastar), a caixa manda sozinha: o que sai dela desmarca.
  const modifier = useRef(false)
  const boxing = useRef(false)
  // Card que já estava selecionado antes do clique (para o Ctrl/Shift+clique poder desmarcá-lo).
  const wasSelected = useRef<string | null>(null)
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      modifier.current = e.ctrlKey || e.metaKey || e.shiftKey
      const node = (e.target as HTMLElement | null)?.closest('.react-flow__node')
      wasSelected.current = node?.classList.contains('selected') ? node.getAttribute('data-id') : null
      // Shift + arrastar no vazio do canvas começa uma caixa de seleção.
      boxing.current = e.shiftKey && !!(e.target as HTMLElement | null)?.closest('.react-flow__pane')
    }
    // Solta depois que o React Flow terminar de processar a seleção final da caixa.
    const onUp = () => setTimeout(() => (boxing.current = false), 0)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('mouseup', onUp, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('mouseup', onUp, true)
    }
  }, [])

  // A seleção mora nos próprios nós do canvas (o React Flow cuida de clique, Ctrl/Shift+clique e
  // caixa de seleção). A tela só lê dela, pelo onSelectionChange, e nunca empurra de volta;
  // assim não há vai e volta. Com Ctrl/Shift num clique (fora da caixa), nada é desmarcado.
  const handleNodesChange = useCallback(
    (all: NodeChange<AnyNode>[]) => {
      // Mudanças do fundo dos grupos: só a seleção interessa (a posição vem dos cards).
      const isGroup = (c: NodeChange<AnyNode>) => 'id' in c && c.id.startsWith(GROUP)
      const groupSel = all.filter((c) => isGroup(c) && c.type === 'select')
      if (groupSel.length)
        setSelectedGroups((cur) => {
          let next = cur
          for (const c of groupSel) {
            if (c.type !== 'select') continue
            const id = c.id.slice(GROUP.length)
            next = c.selected ? (next.includes(id) ? next : [...next, id]) : next.filter((g) => g !== id)
          }
          return next
        })
      const changes = all.filter((c) => !isGroup(c)) as NodeChange<CardNodeT>[]
      const keep = modifier.current && !boxing.current
      onNodesChange(keep ? changes.filter((c) => !(c.type === 'select' && !c.selected)) : changes)
    },
    [onNodesChange]
  )

  // Seleção pedida pelo próprio app (card novo, colar, duplicar): aplicada quando os nós existirem.
  const forced = useRef<Set<string> | null>(null)
  const selectIds = useCallback(
    (ids: string[]) => {
      const want = new Set(ids)
      forced.current = want
      setNodes((ns) => ns.map((n) => ({ ...n, selected: want.has(n.id) })))
    },
    [setNodes]
  )

  // A tela pediu para ir até um card (lista de problemas): centraliza e seleciona.
  useEffect(() => {
    if (!focusRequest) return
    const node = rfApi.getNode(focusRequest.id)
    if (!node) return
    const w = node.measured?.width ?? 200
    const h = node.measured?.height ?? 150
    rfApi.setCenter(node.position.x + w / 2, node.position.y + h / 2, { zoom: Math.max(rfApi.getZoom(), 1), duration: 450 })
    selectIds([focusRequest.id])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest])

  // A tela pediu para limpar a seleção (fechou o painel do card): desmarca os nós.
  const lastReported = useRef<string[]>([])
  const firstClear = useRef(true)
  useEffect(() => {
    if (firstClear.current) {
      firstClear.current = false
      return
    }
    setNodes((ns) => (ns.some((n) => n.selected) ? ns.map((n) => (n.selected ? { ...n, selected: false } : n)) : ns))
    setSelectedGroups([])
  }, [clearToken, setNodes])
  useEffect(() => onSelectGroups(selectedGroups), [selectedGroups, onSelectGroups])

  const onRecipe = useCallback(
    async (cardId: string, recipeId: string | null) => {
      const card = readCard(doc, cardId)
      if (!card) return
      const r = recipeId ? recipes[recipeId] : null
      const next = { ins: r ? r.ins.map((a) => ({ itemId: a.item, dir: 'in' as const })) : [], outs: r ? r.outs.map((a) => ({ itemId: a.item, dir: 'out' as const })) : [] }
      const lost = linksLostIf(doc, cardId, next)
      if (
        lost &&
        !(await perguntar({
          titulo: t('Trocar receita'),
          mensagem: lost === 1 ? t('A nova receita não usa um dos produtos ligados: {n} ligação será desfeita.', { n: lost }) : t('A nova receita não usa alguns dos produtos ligados: {n} ligações serão desfeitas.', { n: lost }),
          confirmar: t('Trocar receita')
        }))
      )
        return
      doc.transact(() => {
        updateCard(doc, cardId, { recipeId })
        pruneLinks(doc, cardId)
      })
    },
    [doc]
  )

  // Cálculo em cascata: refeito a cada alteração do documento.
  const calc = useMemo(() => {
    void version
    return calcBlueprint(doc, bpId)
  }, [doc, bpId, version])

  const links = useMemo(() => {
    void version
    return readLinks(doc, bpId)
  }, [doc, bpId, version])

  // Cards do documento → nós do canvas. A posição vem do documento, exceto durante o arraste.
  useEffect(() => {
    const names = Object.fromEntries(readBlueprints(doc).map((b) => [b.id, b.name]))
    const bpIcons = Object.fromEntries(readBlueprints(doc).map((b) => [b.id, iconOf(b.icon)]))
    const cards = readCards(doc, bpId)
    // Linha de trem das conexões: o transporte fica no "Envia"; o "Recebe" usa o do par.
    const trains = Object.fromEntries(readTrains(doc).map((t) => [t.id, t]))
    // Número da plataforma (= vagão) de cada plataforma, e a estação dela.
    const platPos: Record<string, { n: number; station: string }> = {}
    for (const st of readStations(doc)) st.platforms.forEach((p, i) => (platPos[p.id] = { n: i + 1, station: st.name }))
    const trainOf = (c: (typeof cards)[number]) => {
      const envia = c.kind !== 'conexao' ? null : c.dir === 'envia' ? c : readCard(doc, c.pairId)
      const tp = envia?.transport
      if (!envia || tp?.mode !== 'trem') return null
      const tr = tp.trainId ? trains[tp.trainId] : undefined
      const issue = transportIssues[envia.id] ?? null
      // Marcado para ir de trem, mas sem trem (não escolhido ou excluído): a faixa aparece mesmo assim, como problema.
      if (!tr) return { name: tp.trainId ? t('Trem excluído') : t('Sem trem'), color: 'var(--text-3)', platform: null, station: null, issue }
      // No "Envia" vale a plataforma de carga; no "Recebe", a de descarga (mesmo número).
      const own = c.dir === 'envia' ? tp.fromPlatformId : tp.toPlatformId
      const pos = platPos[own ?? ''] ?? platPos[tp.fromPlatformId ?? '']
      return { name: tr.name || t('Sem nome'), color: tr.color, platform: pos?.n ?? null, station: own && platPos[own] ? platPos[own].station : null, issue }
    }
    // Captura a seleção pedida agora: o setNodes roda depois, quando ela já pode ter sido liberada.
    const want = forced.current
    setNodes((prev) =>
      cards.map((c) => {
        const old = prev.find((n) => n.id === c.id)
        const pins = pinsOf(doc, c)
        return {
          id: c.id,
          type: 'card',
          position: old?.dragging ? old.position : c.pos,
          measured: old?.measured,
          selected: want ? want.has(c.id) : (old?.selected ?? false),
          data: {
            card: c,
            ins: pins.ins,
            outs: pins.outs,
            connItem: connectionItem(doc, c),
            connRate: connectionRate(doc, c),
            connProducts: connectionProducts(doc, c),
            peerName: c.peerBlueprintId ? (names[c.peerBlueprintId] ?? null) : null,
            peerIcon: c.peerBlueprintId ? (bpIcons[c.peerBlueprintId] ?? null) : null,
            train: trainOf(c),
            orphan: isOrphan(doc, c),
            onRecipe,
            calc: calc.cards[c.id]
          }
        }
      })
    )
    // Depois que todos os cards pedidos existirem, a seleção volta a ser do usuário.
    if (want && [...want].every((id) => cards.some((c) => c.id === id))) forced.current = null
  }, [doc, bpId, version, setNodes, onRecipe, calc, transportIssues])

  // Fundo de cada grupo: contorno dos cards membros (acompanha o arraste em tempo real).
  const groups = useMemo(() => {
    void version
    return readGroups(doc, bpId)
  }, [doc, bpId, version])
  const rfNodes: AnyNode[] = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const boxes: GroupNodeT[] = []
    for (const g of groups) {
      const members = g.cardIds.map((id) => byId.get(id)).filter((n): n is CardNodeT => !!n)
      if (members.length < 2) continue
      const x1 = Math.min(...members.map((n) => n.position.x))
      const y1 = Math.min(...members.map((n) => n.position.y))
      const x2 = Math.max(...members.map((n) => n.position.x + (n.measured?.width ?? 200)))
      const y2 = Math.max(...members.map((n) => n.position.y + (n.measured?.height ?? 160)))
      const w = x2 - x1 + GROUP_PAD * 2
      const h = y2 - y1 + GROUP_PAD * 2
      boxes.push({
        id: GROUP + g.id,
        type: 'group',
        position: { x: x1 - GROUP_PAD, y: y1 - GROUP_PAD },
        width: w,
        height: h,
        // O tamanho vem do cálculo do contorno; sem "measured", o React Flow trataria o fundo como
        // não medido e o incluiria em qualquer caixa de seleção.
        measured: { width: w, height: h },
        style: { width: w, height: h },
        zIndex: -1,
        selected: selectedGroups.includes(g.id),
        // Grupo travado: o fundo não arrasta (continua selecionável).
        draggable: !g.lockGroup,
        data: {
          count: members.length,
          selected: selectedGroups.includes(g.id),
          name: g.name,
          color: g.color,
          lockCards: g.lockCards,
          lockGroup: g.lockGroup,
          onRename: (name: string) => renameGroup(doc, g.id, name)
        }
      })
    }
    // Cards travados no grupo não arrastam sozinhos; o fundo do grupo ainda os leva junto.
    const lockedCards = new Set(groups.filter((g) => g.lockCards).flatMap((g) => g.cardIds))
    // Travado: sem arraste. O "nopan" fica dentro do desenho do card/grupo (data.locked / lockGroup):
    // sem ele, arrastar um nó travado arrastaria o board inteiro. A classe no contorno externo do nó
    // não é atualizada pelo React Flow quando a trava muda com o board aberto, por isso não é usada.
    const cardNodes = lockedCards.size ? nodes.map((n) => (lockedCards.has(n.id) ? { ...n, draggable: false, data: { ...n.data, locked: true } } : n)) : nodes
    return [...boxes, ...cardNodes]
  }, [nodes, groups, selectedGroups, doc])

  // Arrastar o fundo do grupo leva todos os membros juntos. Arrastar um card do grupo move só
  // ele (o contorno do grupo se ajusta sozinho).
  const groupDrag = useRef<{ anchor: { x: number; y: number }; starts: Map<string, { x: number; y: number }> } | null>(null)
  const membersToMove = (dragged: AnyNode[]) => {
    const ids = new Set<string>()
    for (const d of dragged) {
      if (!d.id.startsWith(GROUP)) continue
      groups.find((x) => GROUP + x.id === d.id)?.cardIds.forEach((id) => ids.add(id))
    }
    dragged.forEach((d) => ids.delete(d.id))
    return ids
  }

  const edges: Edge[] = useMemo(() => {
    void version
    const byId = Object.fromEntries(readCards(doc, bpId).map((c) => [c.id, c]))
    const handleFor = (card: Card | undefined, dir: 'in' | 'out', item: string) => {
      if (!card) return `${dir}:${item}`
      const pins = pinsOf(doc, card)[dir === 'in' ? 'ins' : 'outs']
      return pins.some((p) => p.itemId === item) ? `${dir}:${item}` : `${dir}:*`
    }
    const selCards = new Set(selected)
    return readLinks(doc, bpId).map((l) => {
      const on = selectedEdges.includes(l.id)
      // Fio de um card selecionado (qualquer das pontas) sobe para cima dos outros cards.
      const linked = !on && (selCards.has(l.from.cardId) || selCards.has(l.to.cardId))
      return {
        id: l.id,
        source: l.from.cardId,
        sourceHandle: handleFor(byId[l.from.cardId], 'out', l.from.itemId),
        target: l.to.cardId,
        targetHandle: handleFor(byId[l.to.cardId], 'in', l.to.itemId),
        selected: on,
        // A ponta de chegada de qualquer fio pode ser puxada sem selecionar (solta no vazio =
        // desconecta). Com vários fios no mesmo pino, vale o de cima; selecionar um fio o traz para
        // cima e libera também a ponta de saída.
        reconnectable: on ? true : 'target',
        zIndex: on ? 11 : linked ? 10 : 0,
        className: on ? 'fp-edge selected-edge' : linked ? 'fp-edge linked-edge' : 'fp-edge',
        style: { stroke: on ? '#F5A524' : itemColor(l.from.itemId), strokeWidth: on ? 4 : linked ? 3.2 : 2.5 },
        // Quanto passa pelo fio (📌 = valor fixado à mão).
        label: `${l.manualRate !== null ? '📌 ' : ''}${fmt(calc.links[l.id] ?? 0)}`,
        labelShowBg: true,
        labelBgPadding: [5, 2] as [number, number],
        labelBgBorderRadius: 4,
        labelBgStyle: { fill: '#14161A', stroke: (calc.links[l.id] ?? 0) > 0.005 ? '#2C313A' : '#F48C8C', strokeWidth: 1 },
        labelStyle: { fill: (calc.links[l.id] ?? 0) > 0.005 ? '#C9CED6' : '#F48C8C', fontSize: 10, fontFamily: 'var(--font-mono, monospace)' }
      }
    })
  }, [doc, bpId, version, selectedEdges, selected, calc])

  // Fios clicáveis: a seleção dos fios fica aqui, porque eles são montados a partir do documento.
  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    setSelectedEdges((cur) => {
      let next = cur
      for (const c of changes) {
        if (c.type === 'select') next = c.selected ? (next.includes(c.id) ? next : [...next, c.id]) : next.filter((id) => id !== c.id)
        if (c.type === 'remove') next = next.filter((id) => id !== c.id)
      }
      return next
    })
  }, [])

  // Só liga saída → entrada do mesmo produto ("*" do armazém aceita qualquer um).
  const isValidConnection = useCallback((c: Connection | Edge) => {
    if (c.source === c.target) return false
    const s = parseHandle(c.sourceHandle)
    const t = parseHandle(c.targetHandle)
    if (s.dir !== 'out' || t.dir !== 'in') return false
    if (s.itemId === '*' && t.itemId === '*') return false
    return s.itemId === t.itemId || s.itemId === '*' || t.itemId === '*'
  }, [])

  const onConnect = useCallback(
    (c: Connection) => {
      const { from, to } = endpoints(c)
      addLink(doc, bpId, from, to)
    },
    [doc, bpId]
  )

  // ----- copiar, colar, duplicar -----
  const paste = useCallback(
    (clip: Clipboard) => {
      pasteCount++
      // Só a cópia fica selecionada: os cards novos e os grupos novos (a origem é desmarcada,
      // para o arraste mover só a cópia).
      const ids = pasteCards(doc, bpId, clip, { x: 40 * pasteCount, y: 40 * pasteCount })
      const fresh = new Set(ids)
      setSelectedGroups(readGroups(doc, bpId).filter((g) => g.cardIds.some((id) => fresh.has(id))).map((g) => g.id))
      selectIds(ids)
    },
    [doc, bpId, selectIds]
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || typing(e)) return
      const k = e.key.toLowerCase()
      if (k === 'c' && selected.length) {
        clipboard = copyCards(doc, selected)
        pasteCount = 0
      } else if (k === 'v' && clipboard) {
        e.preventDefault()
        paste(clipboard)
      } else if (k === 'g') {
        e.preventDefault()
        const cards = selected.filter((id) => !id.startsWith(GROUP))
        // Cards de um único grupo + cards soltos: os soltos entram nesse grupo (nome, cor e travas
        // continuam). Vale com o grupo selecionado pelo fundo (duplo clique) ou só pelos cards.
        const owners = new Set(cards.map((id) => groupOf(doc, bpId, id)?.id).filter((x): x is string => !!x))
        selectedGroups.forEach((g) => owners.add(g))
        const loose = cards.filter((id) => !groupOf(doc, bpId, id))
        if (owners.size === 1 && loose.length) {
          const gid = [...owners][0]
          addToGroup(doc, gid, loose)
          // Continua tudo marcado: o grupo e todos os cards dele, inclusive os que acabaram de entrar.
          const g = readGroups(doc, bpId).find((x) => x.id === gid)
          setSelectedGroups([gid])
          selectIds(g ? g.cardIds : [...cards])
          return
        }
        if (selectedGroups.length) {
          // Grupo selecionado (pelo fundo): desagrupa.
          doc.transact(() => selectedGroups.forEach((g) => deleteGroup(doc, g)))
          setSelectedGroups([])
          return
        }
        if (!cards.length) return
        // Selecionados todos do mesmo grupo: se são só parte dele, saem do grupo (o resto continua
        // agrupado); se são o grupo inteiro, desagrupa. Senão, agrupa.
        const g = groupOf(doc, bpId, cards[0])
        if (g && cards.every((id) => g.cardIds.includes(id))) {
          if (cards.length < g.cardIds.length) removeFromGroups(doc, cards)
          else deleteGroup(doc, g.id)
        } else if (cards.length >= 2) createGroup(doc, bpId, cards)
      } else if (k === 'd' && selected.length) {
        e.preventDefault()
        const clip = copyCards(doc, selected)
        if (clip) {
          pasteCount = 0
          paste(clip)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doc, bpId, selected, selectedGroups, paste])

  // "Adicionar" na janela de receitas: card da máquina já com a receita, no centro do que está à vista.
  const canvasRef = useRef<HTMLDivElement>(null)
  const addRequest = useUi((s) => s.addRequest)
  const setBoardReady = useUi((s) => s.setBoardReady)
  useEffect(() => {
    setBoardReady(true)
    return () => setBoardReady(false)
  }, [setBoardReady])
  useEffect(() => {
    if (!addRequest) return
    useUi.getState().clearAdd()
    const r = recipes[addRequest.recipeId]
    if (!r) return
    const box = canvasRef.current?.getBoundingClientRect()
    const pos = box ? screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 }) : { x: 0, y: 0 }
    let id = ''
    doc.transact(() => {
      id = addCard(doc, bpId, 'maquina', r.building, { x: pos.x - 100 + Math.random() * 40, y: pos.y - 70 + Math.random() * 40 })
      updateCard(doc, id, { recipeId: r.id })
    })
    selectIds([id])
  }, [addRequest, doc, bpId, screenToFlowPosition, selectIds])

  const onDrop = (e: DragEvent) => {
    const key = e.dataTransfer.getData(DND)
    const entry = dockEntries[key]
    if (!entry) return
    e.preventDefault()
    const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    selectIds([addCard(doc, bpId, entry.kind, entry.buildingId, { x: pos.x - 90, y: pos.y - 30 }, entry.dir)])
  }

  return (
    <div
      className="canvas"
      ref={canvasRef}
      onDragOver={(e) => e.dataTransfer.types.includes(DND) && e.preventDefault()}
      onDrop={onDrop}
      // Presença: meu ponteiro, em coordenadas do canvas (cada um pode estar com outro zoom).
      onPointerMove={(e) => !ephemeral && updatePresence({ cursor: screenToFlowPosition({ x: e.clientX, y: e.clientY }) })}
      onPointerLeave={() => !ephemeral && updatePresence({ cursor: null })}
    >
      <ReactFlow<AnyNode, Edge>
        nodes={rfNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        // Ctrl/Shift+clique num card já selecionado: tira ele da seleção.
        // Um clique no fundo do grupo: seleciona o grupo e todos os cards dele. Duplo clique: só a
        // área do grupo (abre o painel do grupo). Duplo clique no título renomeia.
        onNodeClick={(e, n) => {
          if (n.id.startsWith(GROUP)) {
            const gid = n.id.slice(GROUP.length)
            const g = groups.find((x) => x.id === gid)
            if (!g) return
            if (e.ctrlKey || e.metaKey || e.shiftKey) {
              // Ctrl/Shift+clique no grupo: soma o grupo e os cards dele à seleção (ou tira, se o
              // grupo já estava marcado antes do clique).
              const was = wasSelected.current === n.id
              const cardSet = new Set(g.cardIds)
              setSelectedGroups((cur) => (was ? cur.filter((x) => x !== gid) : cur.includes(gid) ? cur : [...cur, gid]))
              selectIds(was ? selected.filter((id) => !cardSet.has(id)) : [...new Set([...selected, ...g.cardIds])])
              return
            }
            setSelectedGroups([gid])
            selectIds(g.cardIds)
            return
          }
          if ((e.ctrlKey || e.metaKey || e.shiftKey) && wasSelected.current === n.id && selected.length > 1) setNodes((ns) => ns.map((x) => (x.id === n.id ? { ...x, selected: false } : x)))
        }}
        onNodeDoubleClick={(_, n) => {
          if (!n.id.startsWith(GROUP)) return
          setSelectedGroups([n.id.slice(GROUP.length)])
          selectIds([])
        }}
        onEdgesChange={onEdgesChange}
        onSelectionChange={({ nodes: ns }) => {
          const ids = ns.map((n) => n.id).filter((id) => !id.startsWith(GROUP))
          const prev = lastReported.current
          if (ids.length === prev.length && ids.every((id) => prev.includes(id))) return
          lastReported.current = ids
          onSelect(ids)
        }}
        // Caixa de seleção: seleciona qualquer card que ela toque, mesmo em parte.
        selectionMode={SelectionMode.Partial}
        onNodeDragStart={(_, node, dragged) => {
          const extra = membersToMove(dragged.length ? dragged : [node])
          const starts = new Map<string, { x: number; y: number }>()
          for (const n of nodes) if (extra.has(n.id)) starts.set(n.id, { ...n.position })
          groupDrag.current = starts.size ? { anchor: { ...node.position }, starts } : null
        }}
        onNodeDrag={(_, node) => {
          const gd = groupDrag.current
          if (!gd) return
          const dx = node.position.x - gd.anchor.x
          const dy = node.position.y - gd.anchor.y
          setNodes((ns) => ns.map((n) => (gd.starts.has(n.id) ? { ...n, position: { x: gd.starts.get(n.id)!.x + dx, y: gd.starts.get(n.id)!.y + dy } } : n)))
        }}
        onNodeDragStop={(_, node, dragged) => {
          const gd = groupDrag.current
          const dx = gd ? node.position.x - gd.anchor.x : 0
          const dy = gd ? node.position.y - gd.anchor.y : 0
          doc.transact(() => {
            for (const n of dragged.length ? dragged : [node]) {
              if (!n.id.startsWith(GROUP)) updateCard(doc, n.id, { pos: { x: Math.round(n.position.x), y: Math.round(n.position.y) } })
            }
            gd?.starts.forEach((p, id) => updateCard(doc, id, { pos: { x: Math.round(p.x + dx), y: Math.round(p.y + dy) } }))
          })
          groupDrag.current = null
        }}
        onConnect={onConnect}
        isValidConnection={isValidConnection}
        // Arrastar a ponta de um fio: solta num pino compatível para religar, ou no vazio para desligar.
        onReconnectStart={() => (reconnected.current = false)}
        onReconnect={(old, c) => {
          reconnected.current = true
          const { from, to } = endpoints(c)
          updateLink(doc, old.id, from, to)
        }}
        onReconnectEnd={(_, edge) => {
          if (!reconnected.current) deleteLinks(doc, [edge.id])
          reconnected.current = true
        }}
        onNodesDelete={(ns) => {
          // Delete no fundo de um grupo desagrupa (não apaga os cards).
          const grp = ns.filter((n) => n.id.startsWith(GROUP)).map((n) => n.id.slice(GROUP.length))
          const cards = ns.filter((n) => !n.id.startsWith(GROUP)).map((n) => n.id)
          doc.transact(() => {
            grp.forEach((g) => deleteGroup(doc, g))
            if (cards.length) deleteCards(doc, cards)
          })
          setSelectedGroups([])
          if (cards.length) onSelect([])
        }}
        onEdgesDelete={(es) => deleteLinks(doc, es.map((e) => e.id))}
        deleteKeyCode={['Delete', 'Backspace']}
        multiSelectionKeyCode={['Control', 'Meta']}
        selectionKeyCode="Shift"
        defaultEdgeOptions={{ interactionWidth: 24 }}
        reconnectRadius={18}
        defaultViewport={ephemeral ? undefined : (viewport ?? { x: 40, y: 40, zoom: 0.9 })}
        fitView={ephemeral}
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        onMoveEnd={(_, vp) => !ephemeral && updateLocal((ui) => ({ viewports: { ...ui.viewports, [bpId]: vp } }))}
        minZoom={0.2}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} color="#262B33" bgColor="#121418" />
        <RemoteCursors bpId={bpId} />
        {/* Minimapa no canto inferior esquerdo, com o zoom logo acima. */}
        <MiniMap
          position="bottom-left"
          // Desenho de 156×92 dentro do quadro de 168×104 (6px de folga, em editor.css). O React Flow lê o
          // tamanho do style; sem margem interna (offsetScale 0) a proporção bate e não sobram faixas.
          // Sem contorno na área visível: a parte fora da tela fica escurecida.
          style={{ width: 156, height: 92 }}
          offsetScale={0}
          pannable
          zoomable
          className="minimap padded"
          bgColor="#1B1E23"
          maskColor="rgba(10, 11, 14, 0.62)"
          maskStrokeWidth={0}
          nodeColor={(n) => (n.type === 'group' ? 'rgba(200, 206, 214, 0.12)' : CATEGORY[categoryOf((n as CardNodeT).data.card)].color)}
          nodeBorderRadius={2}
        />
        {problemCount === 0 && warningCount === 0 && nodes.length > 0 && (
          <Panel position="top-right" className="problems-badge-wrap">
            <button type="button" className="problems-badge ok" title={t('Nenhum problema: tudo recebendo e entregando o que precisa')} onClick={() => onOpenProblems('erro')}>
              <Icon name="check" size={18} stroke={2.6} />
            </button>
          </Panel>
        )}
        {(problemCount > 0 || warningCount > 0) && (
          <Panel position="top-right" className="problems-badge-wrap">
            {problemCount > 0 && (
              <button type="button" className="problems-badge" title={t('Ver os erros deste blueprint')} onClick={() => onOpenProblems('erro')}>
                <Icon name="alert" size={18} stroke={2.2} />
                <span className="mono">{problemCount}</span>
              </button>
            )}
            {warningCount > 0 && (
              <button type="button" className="problems-badge warn" title={t('Ver os avisos (produção em excesso)')} onClick={() => onOpenProblems('aviso')}>
                <Icon name="info" size={18} stroke={2.2} />
                <span className="mono">{warningCount}</span>
              </button>
            )}
          </Panel>
        )}
        <Panel position="bottom-left" className="zoom-panel-wrap above-minimap">
          <ZoomControls />
        </Panel>
        {(selected.length > 1 || selectedGroups.length > 0 || edges.some((e) => e.selected)) && (
          <Panel position="top-left" className="sel-hint">
            {selectedGroups.length > 0 && selected.length === 0 ? (
              <span>{t('Grupo selecionado · arraste o fundo para mover · Ctrl+G ou Delete desagrupa')}</span>
            ) : selectedGroups.length > 0 ? (
              <span>
                {selectedGroups.length === 1
                  ? selected.length === 1
                    ? t('{g} grupo + {c} card selecionados · arraste para mover tudo junto', { g: selectedGroups.length, c: selected.length })
                    : t('{g} grupo + {c} cards selecionados · arraste para mover tudo junto', { g: selectedGroups.length, c: selected.length })
                  : selected.length === 1
                    ? t('{g} grupos + {c} card selecionados · arraste para mover tudo junto', { g: selectedGroups.length, c: selected.length })
                    : t('{g} grupos + {c} cards selecionados · arraste para mover tudo junto', { g: selectedGroups.length, c: selected.length })}
              </span>
            ) : selected.length > 1 ? (
              <span>{t('{n} cards selecionados · Ctrl+G agrupa (ou acrescenta ao grupo) · Ctrl+C copia · Ctrl+D duplica · Delete exclui', { n: selected.length })}</span>
            ) : selectedEdges.length === 1 && links.find((l) => l.id === selectedEdges[0]) ? (
              <EdgeRate doc={doc} link={links.find((l) => l.id === selectedEdges[0])!} flow={calc.links[selectedEdges[0]] ?? 0} />
            ) : (
              <span>{t('Ligações selecionadas · Delete exclui')}</span>
            )}
          </Panel>
        )}
      </ReactFlow>
      {nodes.length === 0 && (
        <div className="canvas-hint">
          <Icon name="cursor" size={18} />
          {t('Arraste uma máquina do menu de baixo para o canvas, ou clique nela.')}
        </div>
      )}
      <Dock doc={doc} bpId={bpId} onAdded={(id) => selectIds([id])} />
    </div>
  )
}

// Dock flutuante com as categorias do jogo e os favoritos (salvos só neste computador).
function Dock({ doc, bpId, onAdded }: { doc: Y.Doc; bpId: string; onAdded: (id: string) => void }) {
  const favorites = useWorkspace((s) => s.current?.local.ui.favorites ?? [])
  const updateLocal = useWorkspace((s) => s.updateLocal)
  const category = useWorkspace((s) => s.current?.local.ui.dockCategory ?? null)
  const setCategory = (id: string | null) => updateLocal(() => ({ dockCategory: id }))
  const { screenToFlowPosition } = useReactFlow()

  const current =
    category === 'favoritos'
      ? { label: t('Favoritos'), entries: favorites.map((k) => dockEntries[k]).filter(Boolean) }
      : (dockGroups.find((g) => g.id === category) ?? null)

  const addAtCenter = (key: string) => {
    const e = dockEntries[key]
    const box = document.querySelector('.canvas')?.getBoundingClientRect()
    const pos = box ? screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 }) : { x: 0, y: 0 }
    onAdded(addCard(doc, bpId, e.kind, e.buildingId, { x: pos.x - 90 + Math.random() * 40, y: pos.y - 60 + Math.random() * 40 }, e.dir))
  }

  return (
    <div className="dock-wrap beside-minimap">
      <div className="dock">
        {!current ? (
          <>
            <button type="button" className="dock-item" onClick={() => setCategory('favoritos')}>
              <span className="dock-glyph">
                <Icon name="star" size={24} stroke={1.5} color="#F5A524" fill="#F5A524" />
              </span>
              <span className="dock-label strong">{t('Favoritos')}</span>
            </button>
            {dockGroups.map((g) => (
              <Fragment key={g.id}>
                <span className="dock-sep" aria-hidden="true" />
                <button type="button" className="dock-item" onClick={() => setCategory(g.id)}>
                  <img src={iconOf(g.icon) ?? ''} alt="" />
                  <span className="dock-label strong">{g.label}</span>
                </button>
              </Fragment>
            ))}
          </>
        ) : (
          <>
            <button type="button" className="dock-item back" aria-label={t('Voltar às categorias')} onClick={() => setCategory(null)}>
              <span className="dock-glyph back-title">
                <Icon name="chevronLeft" size={14} stroke={2.4} />
                {current.label}
              </span>
              <span className="dock-label">{t('Categorias')}</span>
            </button>
            {current.entries.length === 0 && (
              <>
                <span className="dock-sep" aria-hidden="true" />
                <span className="dock-empty">{t('Nenhum favorito ainda. Toque na ★ de um item para fixá-lo aqui.')}</span>
              </>
            )}
            {current.entries.map((it) => {
              const fav = favorites.includes(it.key)
              const icon = it.buildingId ? iconOf(it.buildingId) : null
              return (
                <Fragment key={it.key}>
                  <span className="dock-sep" aria-hidden="true" />
                  <div className="dock-item-wrap">
                    <button
                      type="button"
                      className="dock-item tool"
                      draggable
                      title={t('{nome} — arraste para o canvas ou clique para adicionar', { nome: it.name })}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DND, it.key)
                        e.dataTransfer.effectAllowed = 'copy'
                      }}
                      onClick={() => addAtCenter(it.key)}
                    >
                      {icon ? <img src={icon} alt="" /> : <ConnGlyph dir={it.dir} />}
                      <span className="dock-label">{it.name}</span>
                    </button>
                    <button
                      type="button"
                      className={`dock-star${fav ? ' on' : ''}`}
                      aria-pressed={fav}
                      aria-label={fav ? t('Remover dos favoritos: {nome}', { nome: it.name }) : t('Adicionar aos favoritos: {nome}', { nome: it.name })}
                      onClick={() => updateLocal((ui) => ({ favorites: fav ? ui.favorites.filter((f) => f !== it.key) : [...ui.favorites, it.key] }))}
                    >
                      <Icon name="star" size={12} color={fav ? '#F5A524' : '#9AA1AC'} fill={fav ? '#F5A524' : 'none'} />
                    </button>
                  </div>
                </Fragment>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}

// Ícone das conexões no dock: seta entrando (recebe) ou saindo (envia).
function ConnGlyph({ dir }: { dir?: 'envia' | 'recebe' }) {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x={dir === 'recebe' ? 12 : 3} y="6" width="13" height="16" rx="3" stroke={dir === 'recebe' ? '#7CC4F0' : '#4FD1C5'} strokeWidth="2" fill={dir === 'recebe' ? '#16283A' : '#173634'} />
      {dir === 'recebe' ? (
        <path d="M2 14h9M7 10l4 4-4 4" stroke="#A9D9F5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M17 14h9M22 10l4 4-4 4" stroke="#7FE3D9" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  )
}

// Fio selecionado: quanto passa e o valor fixado à mão (vazio = automático).
function EdgeRate({ doc, link, flow }: { doc: Y.Doc; link: Link; flow: number }) {
  const [v, setV] = useState(link.manualRate === null ? '' : String(link.manualRate))
  useEffect(() => setV(link.manualRate === null ? '' : String(link.manualRate)), [link.id, link.manualRate])
  const commit = () => {
    const s = v.trim().replace(',', '.')
    const n = s === '' ? null : Number(s)
    if (n !== null && (!Number.isFinite(n) || n < 0)) return setV(link.manualRate === null ? '' : String(link.manualRate))
    if (n !== link.manualRate) setLinkRate(doc, link.id, n)
  }
  return (
    <div className="edge-rate nodrag nopan" onKeyDown={(e) => e.stopPropagation()}>
      <span className="edge-rate-item">
        {iconOf(link.from.itemId) && <img src={iconOf(link.from.itemId)!} alt="" />}
        {itemName(link.from.itemId)}
      </span>
      <span className="muted">
        {tn('passa {n}/min', { n: <b className="mono">{fmt(flow)}</b> })}
      </span>
      <label className="edge-rate-field" title={t('Deixe vazio para o cálculo automático')}>
        <span>{t('Fixar em')}</span>
        <input className="field mono" inputMode="decimal" placeholder={t('auto')} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        <span className="muted">/min</span>
      </label>
      {link.manualRate !== null && (
        <button type="button" className="btn-ghost small" onClick={() => setLinkRate(doc, link.id, null)}>
          {t('Voltar ao automático')}
        </button>
      )}
      <span className="muted small">{t('Delete exclui · arraste uma ponta para religar')}</span>
    </div>
  )
}
