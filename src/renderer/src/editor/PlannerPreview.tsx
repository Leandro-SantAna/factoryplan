import { useEffect, useState } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import { Icon } from '../components/Icon'
import { avisar } from '../components/Toast'
import { perguntar } from '../components/ConfirmDialog'
import { EditorCanvas } from './Canvas'
import { CardPanel } from './CardPanel'
import { GroupPanel } from './GroupPanel'
import { blueprintProblems } from './calc'
import { fmt, powerOf } from './CardNode'
import { stepHistory } from './history'
import { readCards, useDoc } from './model'
import { PREVIEW_BP, type PlanSession } from './planner'
import { t } from '../i18n'

// Visualizador da prévia do planejador: mostra SÓ o esquema gerado (num documento temporário,
// separado do blueprint). Dá para editar como um blueprint normal (mover, trocar receita, clock,
// apagar, ligar), com Ctrl+Z próprio. No rodapé: Recusar ou Inserir no blueprint.

export function PlannerPreview({ session, onRefuse, onInsert }: { session: PlanSession; onRefuse: () => void; onInsert: () => void }) {
  const { doc, history } = session
  useDoc(doc)
  const [selected, setSelected] = useState<string[]>([])
  const [groupSel, setGroupSel] = useState<string[]>([])
  const [clearToken, setClearToken] = useState(0)

  // Ctrl+Z / Ctrl+Y desfazem as edições DA PRÉVIA (não as do blueprint por trás).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      const redo = k === 'y' || (k === 'z' && e.shiftKey)
      if (k !== 'z' && k !== 'y') return
      // Sempre segura o atalho aqui: com a prévia aberta, ele nunca chega ao histórico do workspace.
      e.stopImmediatePropagation()
      const target = e.target
      if (target instanceof HTMLElement && target.closest('input, textarea')) return
      e.preventDefault()
      const r = stepHistory(history, doc, redo)
      if (r === 'vazio') avisar(redo ? t('Nada para refazer na prévia') : t('Nada para desfazer na prévia'))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [doc, history])

  const cards = readCards(doc, PREVIEW_BP)
  const problems = blueprintProblems(doc, PREVIEW_BP)
  const errors = problems.filter((p) => p.severity === 'erro').length
  const machines = cards.filter((c) => c.kind === 'maquina').reduce((t, c) => t + c.count, 0)
  const mines = cards.filter((c) => c.kind === 'mina').reduce((t, c) => t + c.count, 0)
  const power = cards.reduce((t, c) => t + Math.max(0, -powerOf(c)), 0)
  const generated = cards.reduce((t, c) => t + Math.max(0, powerOf(c)), 0)
  const gens = cards.filter((c) => c.kind === 'gerador').reduce((t, c) => t + c.count, 0)
  const toConfirm = cards.filter((c) => c.kind === 'mina' && c.nick).length

  const refuse = async () => {
    if (history.undoStack.length > 0) {
      const ok = await perguntar({ titulo: t('Recusar a prévia?'), mensagem: t('As edições que você fez na prévia se perdem. O blueprint não muda.'), confirmar: t('Recusar@@prévia'), perigo: true })
      if (!ok) return
    }
    onRefuse()
  }

  const closePanel = () => {
    setSelected([])
    setGroupSel([])
    setClearToken((n) => n + 1)
  }

  return (
    <div className="planner-preview">
      <div className="planner-preview-head">
        <span className="planner-preview-title">
          <b>{t('Prévia do planejador')}</b>
          <span className="muted small">{session.title}</span>
        </span>
        <span className="chip">
          <span className="muted">{t('Máquinas')}</span>
          <b className="mono">{fmt(machines)}</b>
        </span>
        <span className="chip">
          <span className="muted">{t('Extratores')}</span>
          <b className="mono">{fmt(mines)}</b>
        </span>
        {gens > 0 && (
          <span className="chip" title={t('Energia que os geradores da prévia produzem')}>
            <span className="muted">{t('Gera')}</span>
            <b className="mono">{fmt(generated)} MW</b>
          </span>
        )}
        <span className="chip">
          <span className="muted">{t('Consumo')}</span>
          <b className="mono">{fmt(power)} MW</b>
        </span>
        {toConfirm > 0 && (
          <span className="chip warn" title={t('Minas sem nós informados na etapa de Extração: confira no jogo')}>
            {toConfirm === 1 ? t('{n} mina a confirmar', { n: toConfirm }) : t('{n} minas a confirmar', { n: toConfirm })}
          </span>
        )}
        <span className="muted small planner-preview-hint">{t('Edite à vontade: nada vai para o blueprint até inserir.')}</span>
      </div>
      <div className="planner-preview-body">
        <div className="bp-canvas">
          <ReactFlowProvider>
            <EditorCanvas
              doc={doc}
              bpId={PREVIEW_BP}
              selected={selected}
              onSelect={setSelected}
              clearToken={clearToken}
              onSelectGroups={setGroupSel}
              problemCount={errors}
              warningCount={problems.length - errors}
              onOpenProblems={() => avisar(errors ? t('Há cards com falta de insumo: veja os avisos nos próprios cards') : t('Avisos de sobra nos cards'))}
              focusRequest={null}
              ephemeral
            />
          </ReactFlowProvider>
        </div>
        {selected.length === 1 && groupSel.length === 0 && <CardPanel doc={doc} cardId={selected[0]} onClose={closePanel} />}
        {selected.length === 0 && groupSel.length === 1 && <GroupPanel doc={doc} groupId={groupSel[0]} onClose={closePanel} />}
      </div>
      <div className="planner-preview-foot">
        <span className="muted small">{t('{n} cards · Ctrl+Z desfaz as edições da prévia', { n: cards.length })}</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn-ghost" onClick={() => void refuse()}>
            {t('Recusar@@prévia')}
          </button>
          <button type="button" className="btn-primary planner-insert" disabled={cards.length === 0} onClick={onInsert}>
            <Icon name="check" size={15} />
            {t('Inserir no blueprint')}
          </button>
        </span>
      </div>
    </div>
  )
}
