import { useMemo, useState } from 'react'
import { useUi } from '../store'
import { buildingName, iconOf, itemName, onGameDataChange, productionBuildings, recipes, type Amount, type Recipe } from '../game'
import { fmt } from '../editor/CardNode'
import { Icon } from './Icon'
import { compareText, N_, t, tn } from '../i18n'

type Kind = 'todas' | 'padrao' | 'alt'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

type Scope = 'receita' | 'produz' | 'tudo'
const SCOPES: [Scope, string, string][] = [
  ['receita', N_('Receita'), N_('Procura só no nome da receita')],
  ['produz', N_('Produz'), N_('Receitas que produzem o item buscado (inclui alternativas com outro nome)')],
  ['tudo', N_('Tudo'), N_('Procura no nome, na máquina, nas entradas e nas saídas')]
]

// Todas as receitas de máquina, com o texto de busca já preparado para cada escopo.
// Refeita a cada troca da versão do jogo.
type Entry = { r: Recipe; text: { receita: string; produz: string; tudo: string } }
const ALL: Entry[] = []
onGameDataChange(() => ALL.splice(0, ALL.length, ...Object.values(recipes)
  .map((r) => ({
    r,
    text: {
      receita: norm(r.name),
      produz: norm(r.outs.map((a) => itemName(a.item)).join(' | ')),
      tudo: norm([r.name, buildingName(r.building), ...r.ins.map((a) => itemName(a.item)), ...r.outs.map((a) => itemName(a.item))].join(' '))
    }
  }))
  .sort((a, b) => compareText(a.r.name, b.r.name) || Number(a.r.alternate) - Number(b.r.alternate))))

export function Chip({ a, out }: { a: Amount; out?: boolean }) {
  const icon = iconOf(a.item)
  return (
    <span className={`rate-chip${out ? ' out' : ''}`} title={itemName(a.item)}>
      <span className="rate-chip-icon">{icon ? <img src={icon} alt="" /> : <Icon name="box" size={16} />}</span>
      <b className="mono">{fmt(a.perMin)}</b>
      <span className="rate-chip-name">{itemName(a.item)}</span>
    </span>
  )
}

// Janela de receitas (Ctrl K): consulta com busca e filtros, e "Adicionar" coloca no board o card da
// máquina já com a receita escolhida.
export function RecipeSearch() {
  const close = useUi((s) => s.setRecipesOpen)
  const boardReady = useUi((s) => s.boardReady)
  const requestAdd = useUi((s) => s.requestAdd)
  const scope = useUi((s) => s.recipeScope)
  const setScope = useUi((s) => s.setRecipeScope)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<Kind>('todas')
  const [machine, setMachine] = useState<string | null>(null)

  const list = useMemo(() => {
    // Cada palavra da busca precisa aparecer no texto do escopo escolhido. Em "Produz", as palavras
    // precisam estar no nome de um mesmo produto de saída.
    const words = norm(query).split(/\s+/).filter(Boolean)
    const match = (text: string) => (scope === 'produz' ? text.split(' | ').some((p) => words.every((w) => p.includes(w))) : words.every((w) => text.includes(w)))
    return ALL.filter(
      ({ r, text }) => (kind === 'todas' || (kind === 'alt' ? r.alternate : !r.alternate)) && (!machine || r.building === machine) && (!words.length || match(text[scope]))
    ).map((x) => x.r)
  }, [query, kind, machine, scope])

  const add = (r: Recipe) => {
    requestAdd(r.id)
    close(false)
  }

  return (
    <div className="modal-backdrop" onClick={() => close(false)}>
      <div className="recipes" role="dialog" aria-labelledby="rec-title" onClick={(e) => e.stopPropagation()}>
        <div className="recipes-head">
          <div className="row-between">
            <h2 id="rec-title">{t('Receitas do jogo')}</h2>
            <button type="button" className="btn-icon" aria-label={t('Fechar')} onClick={() => close(false)}>
              <Icon name="close" stroke={2.2} />
            </button>
          </div>
          <label className="recipes-search">
            <Icon name="search" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={scope === 'receita' ? t('Buscar pelo nome da receita') : scope === 'produz' ? t('Buscar pelo produto que a receita produz') : t('Buscar por receita, produto, ingrediente ou máquina')}
              aria-label={t('Buscar receitas')}
            />
            <span className="search-scope" role="radiogroup" aria-label={t('Onde buscar')}>
              {SCOPES.map(([id, label, tip]) => (
                <button key={id} type="button" role="radio" aria-checked={scope === id} title={t(tip)} onMouseDown={(e) => e.preventDefault()} onClick={() => setScope(id)}>
                  {t(label)}
                </button>
              ))}
            </span>
            <span className="muted small">{list.length === 1 ? t('{n} receita', { n: 1 }) : t('{n} receitas', { n: list.length })}</span>
          </label>
          {/* Filtros em dois blocos: tipo | máquinas (as máquinas quebram linha dentro do bloco delas). */}
          <div className="filters">
            <div className="filters-group" role="group" aria-label={t('Tipo de receita')}>
              {(
                [
                  ['todas', N_('Todas')],
                  ['padrao', N_('Padrão')],
                  ['alt', N_('Alternativas')]
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" className="filter-chip" aria-pressed={kind === id} onClick={() => setKind(id)}>
                  {t(label)}
                </button>
              ))}
            </div>
            <div className="filters-group machines" role="group" aria-label={t('Máquina')}>
              {productionBuildings.map((id) => (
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
          <span />
        </div>
        <div className="recipes-list">
          {list.map((r) => {
            const icon = iconOf(r.outs[0]?.item)
            const machineIcon = iconOf(r.building)
            return (
              <div key={r.id} className="recipe-row">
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
                      {r.alternate && <span className="alt-badge">{t('ALTERNATIVA')}</span>}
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
                <button
                  type="button"
                  className="btn-add-recipe"
                  disabled={!boardReady}
                  title={boardReady ? t('Adicionar {maquina} com esta receita ao blueprint aberto', { maquina: buildingName(r.building) }) : t('Abra um blueprint para adicionar')}
                  onClick={() => add(r)}
                >
                  <Icon name="plus" size={14} stroke={2.4} />
                  {t('Adicionar')}
                </button>
              </div>
            )
          })}
          {list.length === 0 && <div className="recipes-empty">{t('Nenhuma receita encontrada para “{busca}”.', { busca: query })}</div>}
        </div>

        <div className="recipes-foot">
          <span>
            {t('Valores por minuto, com a máquina em 100% de clock.')}
            {!boardReady && ` ${t('Para adicionar, abra um blueprint.')}`}
          </span>
          <span>{tn('{tecla} fecha', { tecla: <kbd>Esc</kbd> })}</span>
        </div>
      </div>
    </div>
  )
}
