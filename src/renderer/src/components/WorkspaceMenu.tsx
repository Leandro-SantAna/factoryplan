import { useState, type ReactNode } from 'react'
import type { WorkspaceSummary } from '@shared/types'
import { useWorkspace } from '../workspace'
import { useUi } from '../store'
import { WsBadge } from './WsBadge'
import { Icon } from './Icon'
import { perguntar } from './ConfirmDialog'
import { avisar } from './Toast'
import { t } from '../i18n'

// Menu do workspace (botão com o nome, no canto da barra), em dois grupos:
// - Workspace ativo: nome (lápis para renomear), backups e excluir deste computador;
// - Workspaces: os outros deste computador (trocar, renomear, excluir), criar um novo e
//   conectar com código de convite.
// Excluir é sempre só deste computador: a pasta vai para a Lixeira e nada muda para os outros.

type Props = {
  onClose: () => void
  onBackups: () => void
  onNew: () => void
  onConnect: () => void
}

/** Confirma e exclui o workspace deste computador. */
async function confirmDelete(w: WorkspaceSummary, remove: (id: string) => Promise<void>): Promise<void> {
  const ok = await perguntar({
    titulo: t('Excluir “{nome}” deste computador?', { nome: w.name }),
    mensagem:
      w.members.length > 1
        ? t('O workspace, com os backups, vai para a Lixeira (Configurações do app), de onde dá para restaurar. Os outros participantes continuam com o workspace deles: nada muda para eles.')
        : t('O workspace, com os backups, vai para a Lixeira (Configurações do app), de onde dá para restaurar.'),
    confirmar: t('Excluir deste computador'),
    perigo: true
  })
  if (!ok) return
  await remove(w.id)
  avisar(t('“{nome}” foi para a Lixeira', { nome: w.name }), 3000)
}

/** Nome editável: texto com o lápis no fim; clicar no lápis vira um campo (mesma altura). */
function EditableName({ w, big, after, readOnly }: { w: WorkspaceSummary; big?: boolean; after?: ReactNode; readOnly?: boolean }) {
  const rename = useWorkspace((s) => s.rename)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(w.name)
  const commit = () => {
    setEditing(false)
    if (name.trim() && name.trim() !== w.name) void rename(w.id, name)
  }
  if (editing)
    return (
      <input
        className={`field ws-menu-rename${big ? ' big' : ''}`}
        autoFocus
        value={name}
        aria-label={t('Nome do workspace')}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setEditing(false)
        }}
      />
    )
  return (
    <span className={`ws-menu-name-row${big ? ' big' : ''}`}>
      <span className="ws-menu-name-text">
        <b className="ws-menu-name">{w.name}</b>
        {after}
      </span>
      {!readOnly && <button
        type="button"
        className="btn-icon"
        title={t('Renomear')}
        aria-label={t('Renomear {nome}', { nome: w.name })}
        onClick={(e) => {
          e.stopPropagation()
          setName(w.name)
          setEditing(true)
        }}
      >
        <Icon name="pencil" size={16} />
      </button>}
    </span>
  )
}

/** Linhas dos workspaces deste computador: clicar abre; lápis renomeia; lixeira exclui deste computador. */
export function WorkspaceRows({ list, onOpen }: { list: WorkspaceSummary[]; onOpen: (id: string) => void }) {
  const remove = useWorkspace((s) => s.remove)
  return (
    <>
      {list.map((w) => (
        <div
          key={w.id}
          role="menuitem"
          tabIndex={0}
          className="menu-item ws-menu-row"
          onClick={() => onOpen(w.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(w.id)
          }}
        >
          <WsBadge ws={w} sm />
          <span className="grow">
            <EditableName
              key={w.id + w.name}
              w={w}
              // Só neste computador ou compartilhado, logo depois do nome.
              after={
                <span className="ws-menu-kind" title={w.members.length > 1 ? t('Compartilhado') : t('Só neste computador')}>
                  <Icon name={w.members.length > 1 ? 'users' : 'desktop'} size={13} />
                </span>
              }
            />
          </span>
          <button
            type="button"
            className="btn-icon ws-menu-del"
            title={t('Excluir deste computador')}
            aria-label={t('Excluir {nome} deste computador', { nome: w.name })}
            onClick={(e) => {
              e.stopPropagation()
              void confirmDelete(w, remove)
            }}
          >
            <Icon name="trash" size={16} />
          </button>
        </div>
      ))}
    </>
  )
}

export function WorkspaceMenu({ onClose, onBackups, onNew, onConnect }: Props) {
  const current = useWorkspace((s) => s.current)
  const list = useWorkspace((s) => s.list)
  const openWs = useWorkspace((s) => s.open)
  const remove = useWorkspace((s) => s.remove)
  const [more, setMore] = useState(false)
  if (!current) return null
  const ws = current.summary
  const others = list.filter((w) => w.id !== ws.id)

  return (
    <div className="popup ws-menu" role="menu" aria-label={t('Workspace')}>
      {/* Workspace ativo */}
      <section className="ws-menu-card">
        <span className="ws-menu-caption">{t('Workspace ativo')}</span>
        <div className="ws-menu-active">
          <WsBadge ws={ws} />
          {/* O aberto se renomeia em Configurações › Nome e aparência. */}
          <EditableName key={ws.id + ws.name} w={ws} big readOnly />
          {/* ⋯: opções do workspace aberto (backups e excluir). */}
          <span className="ws-more-wrap">
            <button type="button" className="ws-more" aria-label={t('Opções de {nome}', { nome: ws.name })} aria-haspopup="menu" aria-expanded={more} onClick={() => setMore(!more)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
            {more && (
              <div className="popup ws-row-menu" role="menu">
                <button
                  type="button"
                  className="menu-item"
                  role="menuitem"
                  onClick={() => {
                    onClose()
                    onBackups()
                  }}
                >
                  <Icon name="history" color="#9AA1AC" />
                  {t('Backups…')}
                </button>
                <span className="menu-sep" />
                <button
                  type="button"
                  className="menu-item danger"
                  role="menuitem"
                  onClick={() => {
                    onClose()
                    void confirmDelete(ws, remove)
                  }}
                >
                  <Icon name="trash" />
                  {t('Excluir deste computador…')}
                </button>
              </div>
            )}
          </span>
        </div>
      </section>

      {/* Geral: os outros workspaces, criar e conectar */}
      <section className="ws-menu-card">
        <span className="ws-menu-caption">{t('Workspaces')}</span>
        {others.length === 0 && <span className="ws-menu-empty">{t('Nenhum outro workspace por aqui.')}</span>}
        <WorkspaceRows
          list={others}
          onOpen={(id) => {
            onClose()
            openWs(id)
          }}
        />
        <span className="menu-sep" />
        <button
          type="button"
          className="menu-item"
          role="menuitem"
          onClick={() => {
            onClose()
            onNew()
          }}
        >
          <Icon name="plus" color="#9AA1AC" />
          {t('Novo workspace')}
        </button>
        <button
          type="button"
          className="menu-item"
          role="menuitem"
          onClick={() => {
            onClose()
            onConnect()
          }}
        >
          <Icon name="link" color="#9AA1AC" />
          {t('Conectar com código de convite')}
        </button>
      </section>

      {/* Solto, fora dos cards: as Configurações GERAIS do app (as do workspace ficam na aba). */}
      <button
        type="button"
        className="menu-item ws-menu-settings"
        role="menuitem"
        onClick={() => {
          onClose()
          useUi.getState().setScreen('app')
        }}
      >
        <Icon name="gear" color="#9AA1AC" />
        {t('Configurações')}
      </button>
    </div>
  )
}
