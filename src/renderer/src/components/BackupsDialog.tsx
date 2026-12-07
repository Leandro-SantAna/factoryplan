import { useEffect, useState } from 'react'
import type { BackupInfo } from '@shared/types'
import { useWorkspace } from '../workspace'
import { diffUnits, restoreUnits, type Change, type Unit, type UnitKind } from '../editor/restore'
import type * as Y from 'yjs'
import { perguntar } from './ConfirmDialog'
import { avisar } from './Toast'
import { Icon } from './Icon'
import { fmtDate, fmtNumber, fmtTime, N_, t, tn } from '../i18n'

// Backups locais do workspace aberto: lista (automáticos e feitos a pedido), backup agora,
// abrir como cópia separada e restaurar por item (o que for marcado volta ao estado do backup).

const REASONS: Record<string, string> = {
  restaurar: N_('Antes de restaurar um backup'),
  'dados-do-jogo': N_('Antes de trocar a versão do jogo'),
  mesclar: N_('Antes de mesclar com a cópia recebida'),
  sincronizar: N_('Antes de sincronizar com o grupo'),
  'exclusao-recebida': N_('Antes de uma exclusão grande feita por outra pessoa')
}

const KIND_ICON = { hora: 'history', dia: 'history', manual: 'save', antes: 'shield' } as const

/** Abas da lista: uma por tipo. */
const TABS = [
  { kind: 'hora', label: N_('De hora em hora') },
  { kind: 'dia', label: N_('Diário') },
  { kind: 'manual', label: N_('Manual') },
  { kind: 'antes', label: N_('Operação de risco') }
] as const

function kindLabel(b: BackupInfo): string {
  if (b.kind === 'hora') return t('De hora em hora')
  if (b.kind === 'dia') return t('Diário')
  if (b.kind === 'manual') return t('Feito por você')
  const r = REASONS[b.reason ?? '']
  return r ? t(r) : t('Antes de: {motivo}', { motivo: b.reason ?? t('operação') })
}

const when = (iso: string) => {
  const d = new Date(iso)
  const today = new Date()
  const yest = new Date(Date.now() - 86_400_000)
  const hm = fmtTime(d, { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === today.toDateString()) return t('Hoje, {hora}', { hora: hm })
  if (d.toDateString() === yest.toDateString()) return t('Ontem, {hora}', { hora: hm })
  return `${fmtDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${hm}`
}

const size = (b: number) =>
  b < 1024 * 1024
    ? `${Math.max(1, Math.round(b / 1024))} KB`
    : `${fmtNumber(b / 1024 / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })} MB`

export function BackupsDialog({ onClose }: { onClose: () => void }) {
  const current = useWorkspace((s) => s.current)
  const openWs = useWorkspace((s) => s.open)
  const [list, setList] = useState<BackupInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<BackupInfo['kind']>('hora')
  // Backup escolhido para restaurar por item.
  const [picking, setPicking] = useState<BackupInfo | null>(null)
  const id = current?.summary.id

  const load = async () => {
    // Fora do app (navegador), sem disco: lista vazia.
    if (id) setList(window.factoryplan ? await window.factoryplan.backups.list(id) : [])
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!current || !id) return null

  const backupNow = async () => {
    setBusy(true)
    await window.factoryplan.backups.create(id, 'manual')
    await load()
    setTab('manual')
    setBusy(false)
    avisar(t('Backup feito'))
  }

  const openCopy = async (b: BackupInfo) => {
    const ok = await perguntar({
      titulo: t('Abrir como cópia separada'),
      mensagem: (
        <>
          {tn('Cria um workspace novo, só neste computador, com o conteúdo do backup de {quando}. Serve para consultar ou copiar coisas: o workspace atual não muda.', { quando: <b>{when(b.createdAt)}</b> })}
        </>
      ),
      confirmar: t('Criar e abrir a cópia')
    })
    if (!ok) return
    setBusy(true)
    try {
      const copy = await window.factoryplan.backups.openCopy(id, b.file)
      onClose()
      await openWs(copy.id)
      avisar(t('Cópia aberta: {nome}', { nome: copy.name }), 3000)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div className="dialog backups-dialog" role="dialog" aria-labelledby="backups-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head bordered">
          <div className="row-between">
            <h2 id="backups-title">{t('Backups de {nome}', { nome: current.summary.name })}</h2>
            <button type="button" className="btn-icon" aria-label={t('Fechar')} onClick={onClose}>
              <Icon name="close" size={14} />
            </button>
          </div>
          <span className="muted">{t('Feitos neste computador: de hora em hora enquanto há alterações, um por dia (o estado de quando o workspace é aberto), os que você faz no botão abaixo e antes de operações de risco (restaurar um backup, atualizar os dados do jogo). De cada tipo, ficam os 5 mais recentes.')}</span>
        </div>
        {picking ? (
          <RestorePicker doc={current.doc} wsId={id} backup={picking} onBack={() => setPicking(null)} onDone={onClose} />
        ) : (
        <>
        <div className="backups-tabs" role="tablist">
          {TABS.map((tb) => (
            <button key={tb.kind} type="button" role="tab" aria-selected={tab === tb.kind} onClick={() => setTab(tb.kind)}>
              <span className={`backup-kind sm ${tb.kind}`}>
                <Icon name={KIND_ICON[tb.kind]} size={12} />
              </span>
              {t(tb.label)}
              <span className="tab-count">{list?.filter((b) => b.kind === tb.kind).length ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="backups-list">
          {list === null && <span className="muted small backups-empty">{t('Carregando…')}</span>}
          {list && !list.some((b) => b.kind === tab) && <span className="muted small backups-empty">{t('Nenhum backup deste tipo ainda.')}</span>}
          {list?.filter((b) => b.kind === tab).map((b) => (
            <div key={b.file} className="backup-row">
              <span className={`backup-kind ${b.kind}`}>
                <Icon name={KIND_ICON[b.kind]} size={14} />
              </span>
              <span className="grow">
                <b>{when(b.createdAt)}</b>
                <span className="muted small">
                  {kindLabel(b)} · {b.counts.blueprints === 1 ? t('{n} blueprint', { n: 1 }) : t('{n} blueprints', { n: b.counts.blueprints })} ·{' '}
                  {b.counts.stations === 1 ? t('{n} estação', { n: 1 }) : t('{n} estações', { n: b.counts.stations })} ·{' '}
                  {b.counts.trains === 1 ? t('{n} trem', { n: 1 }) : t('{n} trens', { n: b.counts.trains })} · {size(b.size)}
                </span>
              </span>
              <button type="button" className="btn-ghost sm" disabled={busy} onClick={() => openCopy(b)}>
                {t('Abrir como cópia')}
              </button>
              <button type="button" className="btn-ghost sm danger" disabled={busy} onClick={() => setPicking(b)}>
                {t('Restaurar')}
              </button>
            </div>
          ))}
        </div>
        <div className="dialog-foot between">
          <span className="muted small">{t('Os backups ficam na pasta do workspace, neste computador.')}</span>
          <button type="button" className="btn-primary" disabled={busy} onClick={backupNow}>
            {t('Fazer backup agora')}
          </button>
        </div>
        </>
        )}
      </div>
    </div>
  )
}

// ---------- Restaurar por item ----------
const CHANGE: Record<Change, { label: string; hint: string }> = {
  alterado: { label: N_('Alterado'), hint: N_('volta a ser como era no backup') },
  excluido: { label: N_('Excluído depois do backup'), hint: N_('volta para o workspace') },
  novo: { label: N_('Criado depois do backup'), hint: N_('vai para a lixeira') }
}
const GROUPS: { kind: UnitKind; label: string; icon: 'grid' | 'train' | 'folder' }[] = [
  { kind: 'blueprints', label: N_('Blueprints'), icon: 'grid' },
  { kind: 'stations', label: N_('Estações'), icon: 'train' },
  { kind: 'trains', label: N_('Trens'), icon: 'train' },
  { kind: 'folders', label: N_('Pastas'), icon: 'folder' }
]

function RestorePicker({ doc, wsId, backup, onBack, onDone }: { doc: Y.Doc; wsId: string; backup: BackupInfo; onBack: () => void; onDone: () => void }) {
  const [units, setUnits] = useState<Unit[] | null>(null)
  const [state, setState] = useState<Uint8Array | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    window.factoryplan.backups.state(wsId, backup.file).then((st) => {
      if (!alive) return
      setState(st)
      setUnits(diffUnits(doc, st))
    })
    return () => {
      alive = false
    }
  }, [doc, wsId, backup.file])

  const all = units?.map((u) => u.key) ?? []
  const toggle = (keys: string[], on: boolean) =>
    setSel((cur) => {
      const next = new Set(cur)
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)))
      return next
    })

  const apply = async () => {
    if (!state || !sel.size) return
    const ok = await perguntar({
      titulo: t('Restaurar os itens marcados'),
      mensagem: (
        <>
          {sel.size === 1
            ? tn('{n} item volta ao estado do backup de {quando}. O resto do workspace não muda. Quem participa do workspace recebe a mudança como uma edição normal. Antes, é feito um backup do estado atual, e dá para desfazer com Ctrl+Z.', { n: 1, quando: <b>{when(backup.createdAt)}</b> })
            : tn('{n} itens voltam ao estado do backup de {quando}. O resto do workspace não muda. Quem participa do workspace recebe a mudança como uma edição normal. Antes, é feito um backup do estado atual, e dá para desfazer com Ctrl+Z.', { n: sel.size, quando: <b>{when(backup.createdAt)}</b> })}
        </>
      ),
      confirmar: t('Restaurar'),
      perigo: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await window.factoryplan.backups.create(wsId, 'restaurar')
      restoreUnits(doc, state, [...sel])
      avisar(sel.size === 1 ? t('Item restaurado') : t('{n} itens restaurados', { n: sel.size }), 3000)
      onDone()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="restore-head">
        <button type="button" className="text-link" onClick={onBack}>
          {t('← Voltar')}
        </button>
        <span>{tn('Restaurar do backup de {quando}', { quando: <b>{when(backup.createdAt)}</b> })}</span>
        <span className="muted small">{t('Marque o que volta ao estado do backup. O resto do workspace fica como está.')}</span>
      </div>
      <div className="backups-list restore-list">
        {units === null && <span className="muted small backups-empty">{t('Comparando com o workspace atual…')}</span>}
        {units?.length === 0 && <span className="muted small backups-empty">{t('O workspace está igual a este backup: não há o que restaurar.')}</span>}
        {GROUPS.map((g) => {
          const items = units?.filter((u) => u.kind === g.kind) ?? []
          if (!items.length) return null
          const keys = items.map((u) => u.key)
          const allOn = keys.every((k) => sel.has(k))
          return (
            <div key={g.kind} className="restore-group">
              <label className="restore-group-head">
                <input type="checkbox" checked={allOn} onChange={(e) => toggle(keys, e.target.checked)} />
                <b>{t(g.label)}</b>
                <span className="muted small">{items.length === 1 ? t('{n} diferença', { n: 1 }) : t('{n} diferenças', { n: items.length })}</span>
              </label>
              {items.map((it) => (
                <label key={it.key} className="restore-item">
                  <input type="checkbox" checked={sel.has(it.key)} onChange={(e) => toggle([it.key], e.target.checked)} />
                  <span className="restore-item-icon">
                    <Icon name={g.icon} size={13} />
                  </span>
                  <span className="grow">
                    <span>{it.name}</span>
                    <span className="muted small">
                      {it.detail} · {t(CHANGE[it.change].hint)}
                    </span>
                  </span>
                  <span className={`restore-tag ${it.change}`}>{t(CHANGE[it.change].label)}</span>
                </label>
              ))}
            </div>
          )
        })}
      </div>
      <div className="dialog-foot between">
        <span className="restore-foot-left">
          <span className="muted small">{t('{n} de {total} selecionados', { n: sel.size, total: all.length })}</span>
          {all.length > 0 && (
            <button type="button" className="text-link small" onClick={() => toggle(all, sel.size !== all.length)}>
              {sel.size === all.length ? t('Desmarcar todos') : t('Marcar todos')}
            </button>
          )}
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn-ghost" onClick={onBack}>
            {t('Cancelar')}
          </button>
          <button type="button" className="btn-danger solid" disabled={!sel.size || busy} onClick={apply}>
            {t('Restaurar selecionados')}
          </button>
        </span>
      </div>
    </>
  )
}
