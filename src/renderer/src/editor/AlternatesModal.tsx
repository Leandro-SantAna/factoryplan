import { useEffect, useMemo, useState } from 'react'
import type * as Y from 'yjs'
import { Icon } from '../components/Icon'
import { Chip } from '../components/RecipeSearch'
import { buildingName, iconOf, itemName, onGameDataChange, recipes } from '../game'
import { useDoc } from './model'
import { useUi } from '../store'
import { readSharedPlan, writeSharedPlan } from './planner'
import { compareText, N_, t, tn } from '../i18n'

// Receitas alternativas, no mesmo formato da janela de receitas (Ctrl K). Dois lugares:
// - Configurações do workspace › Receitas alternativas: todas, com Liberada/Bloqueada (progresso no
//   jogo; vale para o workspace inteiro, e para o grupo se compartilhado).
// - Modal do planejador: só as já liberadas, com "Usar aqui" (se ESTE planejamento pode usá-la; por
//   padrão usa todas as liberadas; desmarcar aqui não mexe no progresso).

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

type Scope = 'produto' | 'ingrediente' | 'nome'
const SCOPES: [Scope, string, string][] = [
  ['produto', N_('Produto'), N_('Alternativas que produzem o item buscado')],
  ['ingrediente', N_('Ingrediente'), N_('Alternativas que usam o item buscado como entrada')],
  ['nome', N_('Nome'), N_('Procura no nome da receita')]
]
type Status = 'todas' | 'liberadas' | 'bloqueadas'

// Refeitas a cada troca da versão do jogo.
type Entry = { r: (typeof recipes)[string]; text: Record<Scope, string[]> }
const ALL: Entry[] = []
const MACHINES: string[] = []
onGameDataChange(() => {
  ALL.splice(0, ALL.length, ...Object.values(recipes)
  .filter((r) => r.alternate)
  .map((r) => ({
    r,
    text: {
      produto: r.outs.map((a) => norm(itemName(a.item))),
      ingrediente: r.ins.map((a) => norm(itemName(a.item))),
      nome: [norm(r.name)]
    }
  }))
  .sort((a, b) => compareText(itemName(a.r.outs[0]?.item ?? ''), itemName(b.r.outs[0]?.item ?? '')) || compareText(a.r.name, b.r.name)))
  MACHINES.splice(0, MACHINES.length, ...[...new Set(ALL.map((x) => x.r.building))].sort((a, b) => compareText(buildingName(a), buildingName(b))))
})

type Mode = { kind: 'liberar' } | { kind: 'usar'; skip: string[]; onSkip: (next: string[]) => void; onClose: () => void }

/** Busca, filtros e lista de alternativas (o miolo das duas telas). */
export function AlternatesList({ doc, mode, autoFocus }: { doc: Y.Doc; mode: Mode; autoFocus?: boolean }) {
  useDoc(doc)
  const alts = readSharedPlan(doc).alts
  const on = new Set(alts)
  const skip = mode.kind === 'usar' ? mode.skip : []
  const off = new Set(skip)
  const liberar = mode.kind === 'liberar'
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>('produto')
  const [status, setStatus] = useState<Status>('todas')
  const [machine, setMachine] = useState<string | null>(null)

  const list = useMemo(() => {
    // Cada palavra precisa estar num MESMO item (produto ou ingrediente) ou no nome.
    const words = norm(query).split(/\s+/).filter(Boolean)
    return ALL.filter(
      ({ r, text }) =>
        // No planejador só aparecem as liberadas; nas configurações, conforme o filtro de situação.
        (liberar ? status === 'todas' || (status === 'liberadas' ? on.has(r.id) : !on.has(r.id)) : on.has(r.id)) &&
        (!machine || r.building === machine) &&
        (!words.length || text[scope].some((s) => words.every((w) => s.includes(w))))
    ).map((x) => x.r)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, scope, status, machine, liberar, alts.join('|')])
  // No planejador, só as máquinas que têm alguma alternativa liberada.
  const machines = liberar ? MACHINES : MACHINES.filter((m) => ALL.some((x) => x.r.building === m && on.has(x.r.id)))

  const toggleUnlocked = (id: string) => {
    // Lê do documento na hora (cliques seguidos não usam uma lista desatualizada).
    const n = new Set(readSharedPlan(doc).alts)
    if (n.has(id)) n.delete(id)
    else n.add(id)
    writeSharedPlan(doc, { alts: [...n] })
  }
  const toggleUse = (id: string) => {
    if (mode.kind === 'usar') mode.onSkip(off.has(id) ? skip.filter((x) => x !== id) : [...skip, id])
  }
  const used = alts.filter((id) => !off.has(id)).length
  const irParaConfig = () => {
    if (mode.kind === 'usar') mode.onClose()
    useUi.getState().setSettingsSection('alternativas')
    useUi.getState().setScreen('config')
  }

  return (
    <>
      <div className="recipes-head">
        <label className="recipes-search">
          <Icon name="search" />
          <input
            autoFocus={autoFocus}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={scope === 'produto' ? t('Buscar pelo produto que a receita faz') : scope === 'ingrediente' ? t('Buscar pelo item que a receita usa') : t('Buscar pelo nome da receita')}
            aria-label={t('Buscar receitas alternativas')}
          />
          <span className="search-scope" role="radiogroup" aria-label={t('Onde buscar')}>
            {SCOPES.map(([id, label, tip]) => (
              <button key={id} type="button" role="radio" aria-checked={scope === id} title={t(tip)} onMouseDown={(e) => e.preventDefault()} onClick={() => setScope(id)}>
                {t(label)}
              </button>
            ))}
          </span>
          <span className="muted small">
            {list.length === 1 ? t('{n} receita', { n: list.length }) : t('{n} receitas', { n: list.length })}
          </span>
        </label>
        <div className="filters">
          {liberar && (
            <div className="filters-group" role="group" aria-label={t('Situação')}>
              {(
                [
                  ['todas', t('Todas · {n}', { n: ALL.length })],
                  ['liberadas', t('Liberadas · {n}', { n: on.size })],
                  ['bloqueadas', t('Bloqueadas · {n}', { n: ALL.length - on.size })]
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" className="filter-chip" aria-pressed={status === id} onClick={() => setStatus(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="filters-group machines" role="group" aria-label={t('Máquina')}>
            {machines.map((id) => (
              <button key={id} type="button" className="filter-chip with-icon" aria-pressed={machine === id} onClick={() => setMachine(machine === id ? null : id)}>
                {iconOf(id) && <img src={iconOf(id)!} alt="" />}
                {buildingName(id)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="recipes-cols" aria-hidden="true">
        <span>{t('Receita')}</span>
        <span>{t('Entradas /min')}</span>
        <span />
        <span>{t('Saídas /min')}</span>
        {liberar ? <span title={t('Progresso no jogo: vale para todo o workspace')}>{t('No jogo')}</span> : <span title={t('Só para este planejamento')}>{t('Usar aqui')}</span>}
      </div>
      <div className="recipes-list">
        {list.map((r) => {
          const icon = iconOf(r.outs[0]?.item)
          const machineIcon = iconOf(r.building)
          const unlocked = on.has(r.id)
          const use = !off.has(r.id)
          return (
            <div key={r.id} className={`recipe-row${liberar && unlocked ? ' unlocked' : ''}`}>
              <div className="recipe-name">
                <span className="thumb" style={{ width: 44, height: 44 }}>
                  {icon ? <img src={icon} alt="" width={38} height={38} /> : <Icon name="box" size={20} />}
                </span>
                <span className="grow" style={{ gap: 3, minWidth: 0 }}>
                  <b className="ellipsis" title={r.name}>
                    {r.name}
                  </b>
                  <span className="recipe-machine">
                    {machineIcon && <img src={machineIcon} alt="" />}
                    {buildingName(r.building)}
                  </span>
                </span>
              </div>
              <div className="recipe-ins">
                {r.ins.map((a) => (
                  <Chip key={a.item} a={a} />
                ))}
              </div>
              <span className="recipe-arrow">
                <Icon name="arrowRight" size={18} stroke={2.2} color="#F5A524" />
              </span>
              <div className="recipe-outs">
                {r.outs.map((a) => (
                  <Chip key={a.item} a={a} out />
                ))}
              </div>
              {liberar ? (
                <button
                  type="button"
                  className="alt-toggle"
                  aria-pressed={unlocked}
                  title={unlocked ? t('Liberada no jogo (clique para bloquear)') : t('Marcar como liberada no jogo (vale para todo o workspace)')}
                  onClick={() => toggleUnlocked(r.id)}
                >
                  {unlocked ? <Icon name="check" size={14} stroke={2.4} /> : <Icon name="lock" size={13} />}
                  {unlocked ? t('Liberada') : t('Bloqueada')}
                </button>
              ) : (
                <button
                  type="button"
                  className="alt-toggle use"
                  aria-pressed={use}
                  title={use ? t('Este planejamento pode usar (clique para não usar aqui)') : t('Não usada neste planejamento (clique para usar)')}
                  onClick={() => toggleUse(r.id)}
                >
                  {use ? <Icon name="check" size={14} stroke={2.4} /> : null}
                  {use ? t('Usar') : t('Não usar')}
                </button>
              )}
            </div>
          )
        })}
        {list.length === 0 && (
          <div className="recipes-empty">
            {query ? t('Nenhuma alternativa encontrada para “{query}”.', { query }) : status === 'bloqueadas' && liberar ? t('Todas as alternativas estão liberadas.') : t('Nenhuma alternativa liberada ainda.')}
            {!liberar && !query && (
              <button type="button" className="alts-goto" onClick={irParaConfig}>
                {t('Liberar em Configurações')}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="recipes-foot">
        {liberar ? (
          <span>
            {t('Marque as receitas que você já liberou no jogo: vale para todo o workspace. O planejador mostra só as liberadas. Valores por minuto, a 100%.')}
          </span>
        ) : (
          <span>
            {tn('{usar} vale só para este planejamento ({used} de {total} liberadas em uso). Para liberar ou bloquear:', { usar: <b>{t('Usar aqui')}</b>, used, total: alts.length })}{' '}
            <button type="button" className="link-btn" onClick={irParaConfig}>
              {t('Configurações › Receitas alternativas')}
            </button>
          </span>
        )}
        {!liberar && (
          <span>
            {tn('{esc} fecha', { esc: <kbd>Esc</kbd> })}
          </span>
        )}
      </div>
    </>
  )
}

/** Modal do planejador: só as alternativas já liberadas, com "Usar aqui". */
export function AlternatesModal({ doc, skip, onSkip, onClose }: { doc: Y.Doc; skip: string[]; onSkip: (next: string[]) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="recipes alts-modal alts-use" role="dialog" aria-labelledby="alts-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="alts-title row-between">
          <h2 id="alts-title">{t('Receitas alternativas')}</h2>
          <button type="button" className="btn-icon" aria-label={t('Fechar')} onClick={onClose}>
            <Icon name="close" stroke={2.2} />
          </button>
        </div>
        <AlternatesList doc={doc} mode={{ kind: 'usar', skip, onSkip, onClose }} autoFocus />
      </div>
    </div>
  )
}
