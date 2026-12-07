import { perguntar } from '../components/ConfirmDialog'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import type * as Y from 'yjs'
import { Icon } from '../components/Icon'
import { iconOf } from '../game'
import { useWorkspace } from '../workspace'
import { usePresence } from '../presence'
import { t } from '../i18n'
import {
  createBlueprint,
  createFolder,
  duplicateBlueprint,
  moveBlueprint,
  readBlueprints,
  readCards,
  readFolders,
  renameFolder,
  trashBlueprint,
  trashFolder,
  updateBlueprint,
  useDoc,
  type Blueprint
} from './model'

type Props = { doc: Y.Doc; activeId: string | null; onPick: (id: string) => void; /** Blueprint criado pelo trilho: a tela abre a edição do nome no título. */ onCreated?: (id: string) => void }

// Lista de blueprints com pastas. Aberta = lista completa; fechada = trilho de ícones. Quem troca
// é só o botão de alternar (o mouse não abre a lista). Arrastar um blueprint: reordena, muda de
// pasta ou tira da pasta.
export function Sidebar(props: Props) {
  const pinned = useWorkspace((s) => s.current?.local.ui.listPinned ?? true)
  return (
    <div className={`bp-side ${pinned ? 'pinned' : 'loose'}`}>
      <Rail {...props} />
      <aside className="bp-list" aria-label={t('Lista de blueprints')}>
        <ListContent {...props} />
      </aside>
    </div>
  )
}

function ListContent({ doc, activeId, onPick }: Props) {
  useDoc(doc)
  const listPinned = useWorkspace((s) => s.current?.local.ui.listPinned ?? true)
  const openFolders = useWorkspace((s) => s.current?.local.ui.openFolders ?? [])
  const updateLocal = useWorkspace((s) => s.updateLocal)
  const [query, setQuery] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropKey, setDropKey] = useState<string | null>(null)

  const folders = readFolders(doc)
  const q = query.toLowerCase().trim()
  const all = readBlueprints(doc).filter((b) => !q || b.name.toLowerCase().includes(q))
  const pinnedList = all.filter((b) => b.pinned)
  const loose = all.filter((b) => !b.folderId || !folders.some((f) => f.id === b.folderId))
  const isOpen = (id: string) => !!q || openFolders.includes(id)
  const toggleFolder = (id: string) =>
    updateLocal((ui) => ({ openFolders: ui.openFolders.includes(id) ? ui.openFolders.filter((f) => f !== id) : [...ui.openFolders, id] }))

  const newBlueprint = () => {
    const id = createBlueprint(doc, t('Novo blueprint'))
    onPick(id)
    setRenaming(`loose-${id}`)
  }
  const newFolder = () => {
    const id = createFolder(doc, t('Nova pasta'))
    updateLocal((ui) => ({ openFolders: [...ui.openFolders, id] }))
    setRenaming(id)
  }

  // ----- arrastar e soltar -----
  const dragProps = (b: Blueprint, rowKey: string) => ({
    draggable: renaming !== rowKey,
    onDragStart: (e: DragEvent) => {
      setDragId(b.id)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', b.id)
    },
    onDragEnd: () => {
      setDragId(null)
      setDropKey(null)
    }
  })
  const dropProps = (key: string, folderId: string | null, beforeId: string | null) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragId) return
      e.preventDefault()
      setDropKey(key)
    },
    onDragLeave: () => setDropKey((k) => (k === key ? null : k)),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      if (dragId && dragId !== beforeId) {
        moveBlueprint(doc, dragId, folderId, beforeId)
        if (folderId) updateLocal((ui) => ({ openFolders: ui.openFolders.includes(folderId) ? ui.openFolders : [...ui.openFolders, folderId] }))
      }
      setDragId(null)
      setDropKey(null)
    }
  })

  const peers = usePresence((s) => s.peers)
  const row = (b: Blueprint, inFolder: string | null, section: string) => {
    const rowKey = `${section}-${b.id}`
    return (
    <div key={`${section}-${b.id}`} className={`bp-row-wrap${dropKey === `${section}-${b.id}` ? ' drop-before' : ''}${dragId === b.id ? ' dragging' : ''}`} {...(section !== 'pin' ? dropProps(`${section}-${b.id}`, inFolder, b.id) : {})}>
      {activeId === b.id && <span className="active-bar" aria-hidden="true" />}
      <div className="bp-row" role="button" tabIndex={0} aria-current={activeId === b.id} onClick={() => onPick(b.id)} onDoubleClick={() => setRenaming(rowKey)} {...dragProps(b, rowKey)}>
        <span className="slot">
          <BpIcon src={iconOf(b.icon)} name={b.name} />
        </span>
        {renaming === rowKey ? (
          <InlineName value={b.name} onDone={(name) => {
            if (name !== null) updateBlueprint(doc, b.id, { name: name || t('Sem nome') })
            setRenaming(null)
          }} />
        ) : (
          <span className="bp-row-text">
            <span className="bp-row-name">{b.name}</span>
            <span className="bp-row-meta">{metaOf(doc, b.id)}</span>
          </span>
        )}
        {/* Quem está neste blueprint agora (P2P). */}
        {renaming !== rowKey && peers.some((p) => p.screen === 'blueprints' && p.blueprintId === b.id) && (
          <span className="bp-row-people">
            {peers
              .filter((p) => p.screen === 'blueprints' && p.blueprintId === b.id)
              .map((p) => (
                <span key={p.peer} className="avatar xs" title={t('{nome} está aqui', { nome: p.name })} style={{ background: p.color }}>
                  {p.name.slice(0, 2).toUpperCase()}
                </span>
              ))}
          </span>
        )}
        {renaming !== rowKey && (
          <span className="row-actions">
            <button type="button" className={`row-act${b.pinned ? ' on' : ''}`} title={b.pinned ? t('Desafixar') : t('Fixar no topo')} onClick={(e) => { e.stopPropagation(); updateBlueprint(doc, b.id, { pinned: !b.pinned }) }}>
              <Icon name="pin" size={13} stroke={1.8} fill={b.pinned ? '#F5A524' : 'none'} />
            </button>
            <button type="button" className="row-act" title={t('Duplicar')} aria-label={t('Duplicar blueprint')} onClick={(e) => {
              e.stopPropagation()
              const id = duplicateBlueprint(doc, b.id)
              if (id) onPick(id)
            }}>
              <Icon name="duplicate" size={13} />
            </button>
            <button type="button" className="row-act danger" title={t('Excluir (vai para a lixeira)')} onClick={async (e) => {
              e.stopPropagation()
              const ok = await perguntar({
                titulo: t('Excluir blueprint'),
                mensagem: t('“{nome}” vai para a lixeira (em Configurações), de onde dá para restaurar.', { nome: b.name }),
                confirmar: t('Excluir'),
                perigo: true
              })
              if (ok) trashBlueprint(doc, b.id)
            }}>
              <Icon name="trash" size={13} />
            </button>
          </span>
        )}
      </div>
    </div>
    )
  }

  return (
    <>
      <div className="bp-list-body">
        <div className="bp-list-top">
          <button type="button" className="new-bp" onClick={newBlueprint}>
            <span className="slot">
              <Icon name="plus" size={18} stroke={2.4} />
            </span>
            {t('Novo blueprint')}
          </button>
          <button type="button" className="pin-btn" title={t('Nova pasta')} aria-label={t('Nova pasta')} onClick={newFolder}>
            <Icon name="folderPlus" size={18} />
          </button>
          <button
            type="button"
            className="pin-btn"
            aria-pressed={listPinned}
            aria-label={t('Recolher lista de blueprints')}
            title={t('Recolher lista (fica só o trilho de ícones)')}
            onClick={() => updateLocal(() => ({ listPinned: false }))}
          >
            <Icon name="sidebar" size={18} stroke={1.8} />
          </button>
        </div>
        <label className="bp-search">
          <span className="slot">
            <Icon name="search" size={18} />
          </span>
          <input type="search" placeholder={t('Buscar blueprint')} aria-label={t('Buscar blueprint')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>

        {pinnedList.length > 0 && (
          <>
            <span className="list-caption">{t('Fixados')}</span>
            {pinnedList.map((b) => row(b, b.folderId, 'pin'))}
            <span className="hsep" aria-hidden="true" />
          </>
        )}

        {folders.map((f) => {
          const inside = all.filter((b) => b.folderId === f.id)
          if (q && inside.length === 0) return null
          const open = isOpen(f.id)
          return (
            <div key={f.id} className="folder">
              <div className={`folder-head${dropKey === `f-${f.id}` ? ' drop-into' : ''}`} {...dropProps(`f-${f.id}`, f.id, null)} onClick={() => toggleFolder(f.id)} onDoubleClick={(e) => { e.stopPropagation(); setRenaming(f.id) }}>
                <span className="folder-chev">{open ? '▾' : '▸'}</span>
                <Icon name="folder" size={16} color="#9AA1AC" />
                {renaming === f.id ? (
                  <InlineName value={f.name} onDone={(name) => {
                    if (name !== null) renameFolder(doc, f.id, name || t('Sem nome'))
                    setRenaming(null)
                  }} />
                ) : (
                  <span className="folder-name">{f.name}</span>
                )}
                <span className="folder-count">{inside.length}</span>
                <button type="button" className="row-act danger" title={t('Excluir pasta (os blueprints ficam sem pasta)')} onClick={async (e) => {
                  e.stopPropagation()
                  const ok = await perguntar({
                    titulo: t('Excluir pasta'),
                    mensagem: t('A pasta “{nome}” vai para a lixeira (em Configurações). Os blueprints dela continuam na lista, só que sem pasta.', { nome: f.name }),
                    confirmar: t('Excluir pasta'),
                    perigo: true
                  })
                  if (ok) trashFolder(doc, f.id)
                }}>
                  <Icon name="trash" size={13} />
                </button>
              </div>
              {open && (
                <div className="folder-body">
                  {inside.map((b) => row(b, f.id, `f${f.id}`))}
                  {inside.length === 0 && <span className="folder-empty">{t('Arraste blueprints para cá')}</span>}
                </div>
              )}
            </div>
          )
        })}

        {loose.map((b) => row(b, null, 'loose'))}
        {dragId && (
          <div className={`drop-zone${dropKey === 'loose-end' ? ' over' : ''}`} {...dropProps('loose-end', null, null)}>
            {t('Soltar aqui para deixar sem pasta')}
          </div>
        )}
        {all.length === 0 && !q && <span className="folder-empty">{t('Nenhum blueprint ainda. Clique em “Novo blueprint”.')}</span>}
      </div>
    </>
  )
}

function metaOf(doc: Y.Doc, bpId: string): string {
  const cards = readCards(doc, bpId).filter((c) => c.kind === 'maquina' || c.kind === 'mina' || c.kind === 'gerador')
  const machines = cards.reduce((a, c) => a + c.count, 0)
  return machines ? (machines === 1 ? t('{n} máquina', { n: machines }) : t('{n} máquinas', { n: machines })) : t('vazio')
}

function BpIcon({ src, name }: { src: string | null; name: string }) {
  if (src) return <img src={src} alt="" />
  return <span className="bp-letter">{name.trim().charAt(0).toUpperCase() || '?'}</span>
}

export function InlineName({ value, onDone }: { value: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [v, setV] = useState(value)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  return (
    <input
      ref={ref}
      className="inline-name"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onDone(v.trim())
        if (e.key === 'Escape') onDone(null)
      }}
      onBlur={() => onDone(v.trim())}
    />
  )
}

// Trilho (lista fechada): fixados com uma marca de alfinete, cada pasta numa caixa com o ícone dela
// e os seus blueprints (clique no ícone da pasta abre/fecha), depois os sem pasta.
function Rail({ doc, activeId, onPick, onCreated }: Props) {
  useDoc(doc)
  const openFolders = useWorkspace((s) => s.current?.local.ui.openFolders ?? [])
  const updateLocal = useWorkspace((s) => s.updateLocal)
  const navRef = useRef<HTMLElement>(null)
  // Dica flutuante: fica fora da área que rola, senão seria cortada.
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null)
  const tipProps = (text: string) => ({
    onMouseEnter: (e: { currentTarget: HTMLElement }) => {
      const r = e.currentTarget.getBoundingClientRect()
      const nav = navRef.current?.getBoundingClientRect()
      if (nav) setTip({ text, top: r.top - nav.top + r.height / 2 })
    },
    onMouseLeave: () => setTip(null)
  })
  const folders = readFolders(doc)
  const all = readBlueprints(doc)
  const pinnedList = all.filter((b) => b.pinned)
  const loose = all.filter((b) => !b.folderId || !folders.some((f) => f.id === b.folderId))
  const item = (b: Blueprint, section: string) => (
    <div key={`${section}-${b.id}`} className="rail-item" {...tipProps(b.name)}>
      {activeId === b.id && <span className="active-bar" aria-hidden="true" />}
      <button type="button" className="rail-btn" aria-current={activeId === b.id} aria-label={b.name} onClick={() => onPick(b.id)}>
        <BpIcon src={iconOf(b.icon)} name={b.name} />
      </button>
    </div>
  )
  return (
    <nav className="rail" aria-label={t('Blueprints')} ref={navRef}>
      <div className="rail-body" onScroll={() => setTip(null)}>
        <div className="rail-item" {...tipProps(t('Novo blueprint'))}>
          <button type="button" className="rail-btn new" aria-label={t('Novo blueprint')} onClick={() => {
              const id = createBlueprint(doc, t('Novo blueprint'))
              onPick(id)
              onCreated?.(id)
            }}>
            <Icon name="plus" size={18} stroke={2.4} />
          </button>
        </div>
        <div className="rail-item" {...tipProps(t('Abrir lista de blueprints'))}>
          <button type="button" className="rail-btn toggle" aria-label={t('Abrir lista de blueprints')} onClick={() => updateLocal(() => ({ listPinned: true }))}>
            <Icon name="sidebar" size={18} stroke={1.8} />
          </button>
        </div>
        {pinnedList.length > 0 && (
          <div className="rail-pinned">
            <span className="rail-mark" aria-label={t('Fixados')} {...tipProps(t('Fixados'))}>
              <Icon name="pin" size={12} stroke={1.8} fill="#F5A524" color="#F5A524" />
            </span>
            {pinnedList.map((b) => item(b, 'pin'))}
          </div>
        )}
        {(pinnedList.length > 0 || folders.length > 0) && <span className="rail-sep" aria-hidden="true" />}
        {folders.map((f) => {
          const inside = all.filter((b) => b.folderId === f.id)
          const open = openFolders.includes(f.id)
          return (
            <div key={f.id} className={`rail-folder${open ? ' open' : ''}`}>
              <button
                type="button"
                className="rail-folder-head"
                aria-expanded={open}
                aria-label={t('Pasta {nome}', { nome: f.name })}
                {...tipProps(inside.length === 1 ? t('{nome} · {n} blueprint', { nome: f.name, n: inside.length }) : t('{nome} · {n} blueprints', { nome: f.name, n: inside.length }))}
                onClick={() => updateLocal((ui) => ({ openFolders: ui.openFolders.includes(f.id) ? ui.openFolders.filter((x) => x !== f.id) : [...ui.openFolders, f.id] }))}
              >
                <Icon name="folder" size={16} />
                <span className="rail-count">{inside.length}</span>
              </button>
              {open && inside.map((b) => item(b, `f${f.id}`))}
            </div>
          )
        })}
        {folders.length > 0 && loose.length > 0 && <span className="rail-sep" aria-hidden="true" />}
        {loose.map((b) => item(b, 'loose'))}
      </div>
      {tip && (
        <span className="tip on" style={{ top: tip.top }}>
          {tip.text}
        </span>
      )}
    </nav>
  )
}
