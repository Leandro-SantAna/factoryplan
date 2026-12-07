import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { TrashedWorkspace } from '@shared/types'
import { Icon } from '../../components/Icon'
import { perguntar } from '../../components/ConfirmDialog'
import { avisar } from '../../components/Toast'
import { api, useWorkspace } from '../../workspace'
import { iconOf } from '../../game'
import { useDoc } from '../../editor/model'
import { useUi } from '../../store'
import { AlternatesList } from '../../editor/AlternatesModal'
import { WsBadge } from '../../components/WsBadge'
import { IconPicker } from '../../editor/IconPicker'
import { createElement } from 'react'
import type * as Y from 'yjs'
import { catalogName, gameData, GAME_VERSIONS, isImportedVersion, LATEST_GAME_VERSION, recipeIn, recipeName, registerGameData, unregisterGameData, useGameData } from '../../game'
import type { GameDataFile } from '@shared/types'
import { readCards } from '../../editor/model'
import { fmtDate, fmtTime, GAME_NAMES, N_, t, tn } from '../../i18n'
import { LanguageSection } from './LanguageSection'
import { AppVersionSection } from './AppVersionSection'
import { setGameVersion, workspaceGameVersion } from '../../editor/gameVersion'
import { purgeWsItem, readWsTrash, restoreWsItem, TRASH_GROUPS, type WsTrashItem } from '../../editor/trash'

// Duas telas de configurações, com o mesmo formato (menu fixo à esquerda + conteúdo):
// - "workspace": a aba Configurações (ao lado de Verificação), do workspace aberto;
// - "app": configurações gerais do app (deste computador), pelo menu do workspace ou pela tela inicial.
export function SettingsScreen({ scope }: { scope: 'workspace' | 'app' }) {
  // A do workspace lembra a seção aberta (e outras telas podem pedir uma, como o planejador).
  const wsSection = useUi((s) => s.settingsSection)
  const setWsSection = useUi((s) => s.setSettingsSection)
  const sections = SECTIONS.filter((s) => s.scopes.includes(scope))
  // A do app abre no Idioma (não fica lembrada).
  const [appSection, setAppSection] = useState<Section>('idioma')
  const section: Section = scope === 'workspace' ? wsSection : appSection
  const setSection = (s: Section) => (scope === 'workspace' ? s !== 'idioma' && s !== 'app' && setWsSection(s) : setAppSection(s))
  return (
    <div className="set-screen">
      <nav className="set-nav">
        <div className="set-nav-title">{scope === 'app' ? t('Configurações do app') : t('Configurações do workspace')}</div>
        {GROUPS.map((g) => {
          const items = sections.filter((s) => s.group === g)
          if (!items.length) return null
          return (
            <div key={g} className="set-nav-group">
              <span className="set-nav-group-title">{t(g)}</span>
              {items.map((s) => (
                <button key={s.id} type="button" className={`set-nav-item${section === s.id ? ' active' : ''}`} onClick={() => setSection(s.id)}>
                  <Icon name={s.icon} size={16} />
                  {t(s.label)}
                </button>
              ))}
            </div>
          )
        })}
      </nav>
      <main className={`set-body${section === 'alternativas' ? ' wide' : ''}`}>
        {section === 'geral' && <Geral />}
        {section === 'versao' && <VersaoJogo />}
        {section === 'alternativas' && <Alternativas />}
        {section === 'idioma' && <LanguageSection />}
        {section === 'app' && <AppVersionSection />}
        {section === 'lixeira' && (scope === 'app' ? <AppTrash /> : <WorkspaceTrash />)}
      </main>
    </div>
  )
}

type Section = 'geral' | 'versao' | 'alternativas' | 'idioma' | 'lixeira' | 'app'
// O menu é separado em grupos, para identificar melhor do que trata cada item (rótulos traduzidos ao desenhar).
const GROUPS = [N_('Workspace'), N_('Preferências'), N_('Jogo'), N_('Dados'), N_('Sobre')] as const
const SECTIONS: { id: Section; label: string; icon: 'pencil' | 'book' | 'trash' | 'history' | 'globe' | 'info'; group: (typeof GROUPS)[number]; scopes: ('workspace' | 'app')[] }[] = [
  { id: 'geral', label: N_('Nome e aparência'), icon: 'pencil', group: 'Workspace', scopes: ['workspace'] },
  { id: 'idioma', label: N_('Idioma'), icon: 'globe', group: 'Preferências', scopes: ['app'] },
  { id: 'versao', label: N_('Versão do jogo'), icon: 'history', group: 'Jogo', scopes: ['workspace'] },
  { id: 'alternativas', label: N_('Receitas alternativas'), icon: 'book', group: 'Jogo', scopes: ['workspace'] },
  { id: 'lixeira', label: N_('Lixeira'), icon: 'trash', group: 'Dados', scopes: ['workspace', 'app'] },
  { id: 'app', label: N_('Versão'), icon: 'info', group: 'Sobre', scopes: ['app'] }
]

// ---------- Nome e aparência: nome, cor do quadrado e ícone (no documento: vale para o grupo) ----------
const WS_COLORS = ['#F5A524', '#E5534B', '#DB61A2', '#A371F7', '#4C9AFF', '#2BC4B6', '#3FB950', '#E5C15A', '#9AA1AC']

function Geral() {
  const cur = useWorkspace((s) => s.current)
  const [name, setName] = useState(cur?.summary.name ?? '')
  const [picking, setPicking] = useState(false)
  useEffect(() => setName(cur?.summary.name ?? ''), [cur?.summary.name])
  if (!cur) return null
  const ws = cur.summary
  const meta = cur.doc.getMap('meta')
  const saveName = () => {
    const n = name.trim()
    if (!n) return setName(ws.name)
    if (n !== ws.name) meta.set('name', n)
  }
  const shared = ws.members.length > 1
  return (
    <>
      <div className="set-head">
        <h2>{t('Nome e aparência')}</h2>
        <span className="muted">{t('Como o workspace aparece na barra, no menu e na tela inicial.')}{shared ? ` ${t('Vale para todos os participantes.')}` : ''}</span>
      </div>
      <div className="set-form">
        <div className="set-preview">
          <WsBadge ws={{ ...ws, name: name || ws.name }} lg />
          <b>{name || ws.name}</b>
        </div>

        <label className="set-field">
          <span className="set-label">{t('Nome')}</span>
          <input
            className="field lg"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setName(ws.name)
            }}
          />
        </label>

        <div className="set-field">
          <span className="set-label">{t('Cor do quadrado')}</span>
          <div className="set-colors" role="radiogroup" aria-label={t('Cor do quadrado')}>
            {/* A cor atual entra na lista se não for da paleta (ex.: veio da cor da pessoa que criou). */}
            {(WS_COLORS.some((c) => c.toLowerCase() === ws.color.toLowerCase()) ? WS_COLORS : [ws.color, ...WS_COLORS]).map((c) => (
              <button key={c} type="button" role="radio" aria-checked={ws.color.toLowerCase() === c.toLowerCase()} aria-label={c} className="set-color" style={{ background: c }} onClick={() => meta.set('color', c)}>
                {ws.color.toLowerCase() === c.toLowerCase() && <Icon name="check" size={14} stroke={3} />}
              </button>
            ))}
          </div>
        </div>

        <div className="set-field">
          <span className="set-label">{t('Ícone')}</span>
          <div className="set-icon-row">
            <span className="bp-icon-wrap">
              <button type="button" className="set-icon-btn" onClick={() => setPicking((p) => !p)}>
                {ws.icon && iconOf(ws.icon) ? <img src={iconOf(ws.icon)!} alt="" /> : <Icon name="pencil" size={14} />}
                {ws.icon ? t('Trocar ícone') : t('Escolher ícone')}
              </button>
              {picking && <IconPicker value={ws.icon} onPick={(icon) => (icon ? meta.set('icon', icon) : meta.delete('icon'))} onClose={() => setPicking(false)} />}
            </span>
            {ws.icon && (
              <button type="button" className="set-icon-clear" onClick={() => meta.delete('icon')}>
                {t('Usar a inicial do nome')}
              </button>
            )}
          </div>
          <span className="muted small">{t('Sem ícone, o quadrado mostra a inicial do nome.')}</span>
        </div>
      </div>
    </>
  )
}

// ---------- Versão do jogo do workspace (vale para o grupo) ----------
// Trocar não mexe nos blueprints: só recalcula com os números da versão escolhida e mostra os alertas
// na Verificação (o que não existe nela; receitas que mudaram de quantidade).
function impacto(doc: Y.Doc, de: string, para: string) {
  const d = gameData(para)!
  const usadas = new Set<string>()
  const fora = new Set<string>()
  for (const c of readCards(doc)) {
    const ids = [c.buildingId, c.resourceId, c.fuelId, c.itemId, ...c.products.map((p) => p.itemId)]
    for (const id of ids) if (id && id !== '*' && !d.itens[id] && !d.maquinas[id]) fora.add(id)
    if (c.kind === 'maquina' && c.recipeId) {
      if (!d.receitas[c.recipeId]) fora.add(c.recipeId)
      else usadas.add(c.recipeId)
    }
  }
  const sig = (r: ReturnType<typeof recipeIn>) => (r ? JSON.stringify([r.ins, r.outs]) : '')
  // Só as que existem nas duas versões (as que não existiam antes não "mudaram": voltaram).
  const mudaram = [...usadas].filter((id) => recipeIn(de, id) && sig(recipeIn(de, id)) !== sig(recipeIn(para, id)))
  // Item e receita com o mesmo nome (ex.: Oscilador de Cristal) contam uma vez só.
  return { fora: [...new Set([...fora].map(catalogName))], mudaram: mudaram.map(recipeName) }
}

/** O que muda numa versão adicionada em relação a outra (para o resumo antes de confirmar). */
function novidades(novo: GameDataFile, base: GameDataFile) {
  const sig = (r: GameDataFile['receitas'][string]) => JSON.stringify([r.maquina, r.tempo, r.entradas, r.saidas])
  const a = new Set(Object.keys(base.receitas))
  const b = new Set(Object.keys(novo.receitas))
  return {
    receitasNovas: [...b].filter((id) => !a.has(id)).length,
    receitasRemovidas: [...a].filter((id) => !b.has(id)).length,
    receitasMudaram: [...b].filter((id) => a.has(id) && sig(novo.receitas[id]) !== sig(base.receitas[id])).length,
    maquinasNovas: Object.keys(novo.maquinas).filter((id) => !base.maquinas[id]).map((id) => (GAME_NAMES === 'pt' ? novo.maquinas[id].pt : novo.maquinas[id].en)),
    itensNovos: Object.keys(novo.itens).filter((id) => !base.itens[id]).length
  }
}

const dataCurta = (iso?: string) => (iso ? fmtDate(new Date(iso), { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')

/**
 * Adicionar versão: escolhe a pasta onde o jogo está instalado; o app valida (é mesmo o Satisfactory?),
 * lê a versão e os dados oficiais e mostra o resumo antes de guardar. Não troca a versão de nenhum
 * workspace: ela só passa a aparecer na lista.
 */
async function adicionarVersao(setBusy: (b: boolean) => void): Promise<void> {
  const h = createElement
  const sugeridas = await api.gameData.detect().catch(() => [] as string[])
  const pasta = await api.gameData.pickFolder(sugeridas[0])
  if (!pasta) return
  setBusy(true)
  const res = await api.gameData.inspect(pasta).finally(() => setBusy(false))
  if (!res.ok) {
    await perguntar({ titulo: t('Não deu para adicionar'), mensagem: res.error, confirmar: t('Entendi'), cancelar: null, perigo: true })
    return
  }
  const data = res.data
  const existente = gameData(data.versao)
  if (existente && (existente.build ?? '') === (data.build ?? '')) {
    avisar(t('A versão {v} (build {b}) já está no app.', { v: data.versao, b: data.build ?? '' }))
    return
  }
  // Mesmo número de versão com outro build (hotfix): substitui a adicionada antes; se for a que vem
  // com o app, ela fica e a nova entra com o build no nome.
  let substitui = false
  if (existente) {
    if (isImportedVersion(data.versao)) substitui = true
    else data.versao = `${data.versao}.${data.build}`
  }
  const base = gameData(substitui ? data.versao : LATEST_GAME_VERSION)!
  const n = novidades(data, base)
  const partes = [
    n.receitasNovas && (n.receitasNovas === 1 ? t('{n} receita nova', { n: 1 }) : t('{n} receitas novas', { n: n.receitasNovas })),
    n.receitasMudaram && (n.receitasMudaram === 1 ? t('{n} receita mudou', { n: 1 }) : t('{n} receitas mudaram', { n: n.receitasMudaram })),
    n.receitasRemovidas && (n.receitasRemovidas === 1 ? t('{n} receita saiu', { n: 1 }) : t('{n} receitas saíram', { n: n.receitasRemovidas })),
    n.itensNovos && (n.itensNovos === 1 ? t('{n} item novo', { n: 1 }) : t('{n} itens novos', { n: n.itensNovos }))
  ].filter(Boolean)
  const alts = Object.values(data.receitas).filter((r) => r.alternativa).length
  const ok = await perguntar({
    titulo: substitui ? t('Atualizar a versão {v}?', { v: data.versao }) : t('Adicionar a versão {v} do jogo?', { v: data.versao }),
    mensagem: h(
      'div',
      { className: 'game-missing' },
      h('p', null, tn('Lida de {pasta} · build {b}', { pasta: h('b', null, res.root), b: data.build ?? '' })),
      h('p', null, t('{r} receitas ({a} alternativas) · {i} itens · {m} máquinas', { r: Object.keys(data.receitas).length, a: alts, i: Object.keys(data.itens).length, m: Object.keys(data.maquinas).length })),
      h('p', null, substitui ? t('Em relação à {v} (build {b}): {mudancas}.', { v: base.versao, b: base.build ?? '', mudancas: partes.length ? partes.join(', ') : t('nada mudou nas receitas') }) : t('Em relação à {v}: {mudancas}.', { v: base.versao, mudancas: partes.length ? partes.join(', ') : t('nada mudou nas receitas') })),
      n.maquinasNovas.length ? h('p', null, h('b', null, t('Máquinas novas:') + ' '), n.maquinasNovas.join(', '), '.') : null,
      h('p', null, substitui ? t('Os workspaces que usam esta versão passam a calcular com os dados novos.') : t('Nenhum workspace muda: para usar, escolha a versão na lista. Itens novos aparecem sem ícone até o app ser atualizado.'))
    ),
    confirmar: substitui ? t('Atualizar') : t('Adicionar')
  })
  if (!ok) return
  try {
    await api.gameData.save(data)
  } catch (e) {
    avisar(t('Não deu para guardar a versão: {erro}', { erro: (e as Error).message }))
    return
  }
  registerGameData(data)
  avisar(substitui ? t('Versão {v} atualizada (build {b}).', { v: data.versao, b: data.build ?? '' }) : t('Versão {v} adicionada. Para usar, escolha na lista.', { v: data.versao }))
}

function VersaoJogo() {
  const cur = useWorkspace((s) => s.current)
  const doc = cur?.doc ?? null
  const list = useWorkspace((s) => s.list)
  // Redesenha ao adicionar ou remover uma versão.
  useGameData((s) => s.versions)
  const [busy, setBusy] = useState(false)
  if (!cur || !doc) return null
  const atual = workspaceGameVersion(doc) ?? LATEST_GAME_VERSION
  const shared = cur.summary.members.length > 1
  const escolher = async (v: string) => {
    if (v === atual) return
    const { fora, mudaram } = impacto(doc, atual, v)
    const h = createElement
    const ok = await perguntar({
      titulo: t('Usar a versão {v} do jogo?', { v }),
      mensagem: h(
        'div',
        { className: 'game-missing' },
        h('p', null, shared ? t('Os blueprints não mudam: tudo é recalculado com os números da versão {v}, para todos os participantes. Um backup é feito antes.', { v }) : t('Os blueprints não mudam: tudo é recalculado com os números da versão {v}. Um backup é feito antes.', { v })),
        fora.length
          ? h('p', null, h('b', null, (fora.length === 1 ? t('{n} coisa usada no workspace não existe nela:', { n: 1 }) : t('{n} coisas usadas no workspace não existem nela:', { n: fora.length })) + ' '), fora.slice(0, 8).join(', '), fora.length > 8 ? '…' : '', '. ', t('Os cards ficam sem calcular até trocar.'))
          : null,
        mudaram.length
          ? h('p', null, h('b', null, (mudaram.length === 1 ? t('{n} receita usada mudou de quantidade:', { n: 1 }) : t('{n} receitas usadas mudaram de quantidade:', { n: mudaram.length })) + ' '), mudaram.slice(0, 8).join(', '), mudaram.length > 8 ? '…' : '', '.')
          : null,
        fora.length || mudaram.length ? h('p', null, t('Tudo isso aparece na Verificação.')) : h('p', null, t('Nada do que o workspace usa muda entre as duas versões.'))
      ),
      confirmar: t('Usar a {v}', { v })
    })
    if (!ok) return
    await api.backups.create(cur.summary.id, 'dados-do-jogo')
    setGameVersion(doc, v)
    avisar(t('O workspace passou a usar a versão {v} do jogo.', { v }))
  }
  /** Workspaces deste computador que usam a versão (não dá para remover enquanto algum usa). */
  const usandoVersao = (v: string) => list.filter((w) => (w.id === cur.summary.id ? atual : w.gameDataVersion) === v).map((w) => w.name)
  const remover = async (v: string) => {
    const usando = usandoVersao(v)
    if (usando.length) {
      await perguntar({ titulo: t('A versão {v} está em uso', { v }), mensagem: t('Usada por: {lista}. Troque a versão desses workspaces antes de remover.', { lista: usando.join(', ') }), confirmar: t('Entendi'), cancelar: null })
      return
    }
    const ok = await perguntar({ titulo: t('Remover a versão {v}?', { v }), mensagem: t('Ela sai da lista deste computador. Dá para adicionar de novo pela pasta do jogo, se ele ainda estiver nessa versão.'), confirmar: t('Remover'), perigo: true })
    if (!ok) return
    await api.gameData.remove(v)
    unregisterGameData(v)
    avisar(t('Versão {v} removida.', { v }))
  }
  return (
    <>
      <div className="set-head">
        <h2>{t('Versão do jogo')}</h2>
        <span className="muted">
          {t('Escolha a versão do Satisfactory que vocês jogam. Os blueprints não mudam: os cálculos passam a usar os números dela, e o que não existir ou tiver mudado aparece na Verificação.')}
          {shared ? ` ${t('Vale para todos os participantes.')}` : ''}
        </span>
      </div>
      <div className="set-versions" role="radiogroup" aria-label={t('Versão do jogo')}>
        {GAME_VERSIONS.map((v) => {
          const d = gameData(v)!
          const imported = isImportedVersion(v)
          return (
            <div key={v} className="set-version-row">
              <button type="button" role="radio" aria-checked={v === atual} className="set-version" onClick={() => void escolher(v)}>
                <span className="set-version-radio" />
                <span className="grow" style={{ gap: 2 }}>
                  <b>
                    {t('Versão {v}', { v })}
                    {v === LATEST_GAME_VERSION && <span className="set-version-tag">{t('mais nova')}</span>}
                    {v === atual && <span className="set-version-tag on">{t('em uso')}</span>}
                  </b>
                  <span className="muted small">
                    {t('{r} receitas · {i} itens · {m} máquinas', { r: Object.keys(d.receitas).length, i: Object.keys(d.itens).length, m: Object.keys(d.maquinas).length })}
                    {d.build ? ` · build ${d.build}` : ''}
                  </span>
                  <span className="muted small">{imported ? (d.importadoEm ? t('Adicionada da pasta do jogo em {data}', { data: dataCurta(d.importadoEm) }) : t('Adicionada da pasta do jogo')) : t('Vem com o app')}</span>
                </span>
              </button>
              {imported && (
                <button type="button" className="btn-icon set-version-remove" title={t('Remover a versão {v} deste computador', { v })} aria-label={t('Remover a versão {v}', { v })} onClick={() => void remover(v)}>
                  <Icon name="trash" size={15} />
                </button>
              )}
              {!imported && <span className="set-version-remove-gap" aria-hidden="true" />}
            </div>
          )
        })}
        <button type="button" className="set-version-add" disabled={busy} onClick={() => void adicionarVersao(setBusy)}>
          <Icon name={busy ? 'history' : 'plus'} size={15} stroke={2.2} />
          <span className="grow" style={{ gap: 2 }}>
            <b>{busy ? t('Lendo os dados do jogo…') : t('Adicionar versão do jogo')}</b>
            <span className="muted small">{t('Escolha a pasta onde o Satisfactory está instalado: o app confere se é mesmo o jogo e lê a versão e as receitas dele (sem internet).')}</span>
          </span>
        </button>
      </div>
      <p className="muted small set-note">
        {t('Workspaces novos começam na versão mais nova. Adicionar uma versão não muda nenhum workspace: escolha aqui para usar. Num workspace compartilhado, os dados de uma versão adicionada vão junto para os outros participantes.')}
      </p>
    </>
  )
}

// ---------- Receitas alternativas liberadas no jogo (valem para o workspace) ----------
function Alternativas() {
  const doc = useWorkspace((s) => s.current?.doc ?? null)
  if (!doc) return null
  return (
    <>
      <div className="set-head">
        <h2>{t('Receitas alternativas')}</h2>
        <span className="muted">{t('Libere as que você já tem no jogo. Valem para todo o workspace e para todos os planejamentos; o planejador só mostra as liberadas.')}</span>
      </div>
      <div className="alts-settings">
        <AlternatesList doc={doc} mode={{ kind: 'liberar' }} />
      </div>
    </>
  )
}

const DAY = 86400000
/** "excluído hoje às 14:30", "excluído ontem às …", "excluído 03/12/2026". */
function quando(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  const hora = fmtTime(d, { hour: '2-digit', minute: '2-digit' })
  const hoje = new Date()
  if (d.toDateString() === hoje.toDateString()) return t('excluído hoje às {hora}', { hora })
  if (d.toDateString() === new Date(hoje.getTime() - DAY).toDateString()) return t('excluído ontem às {hora}', { hora })
  return t('excluído {data}', { data: fmtDate(d, { day: '2-digit', month: '2-digit', year: 'numeric' }) })
}

// ---------- Lixeira genérica: título, grupos e itens ----------
type TrashRow = {
  key: string
  badge: ReactNode
  name: string
  extra?: ReactNode
  detail: string
  deletedAt: string
  onRestore: () => void | Promise<void>
  onPurge: () => void | Promise<void>
}
type TrashGroup = { title: string; rows: TrashRow[] }

function TrashView({ groups }: { groups: TrashGroup[] | null }) {
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, fn: () => void | Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } finally {
      setBusy(null)
    }
  }
  const filled = (groups ?? []).filter((g) => g.rows.length > 0)
  return (
    <>
      <div className="set-head">
        <h2>{t('Lixeira')}</h2>
        <span className="muted">{t('O que foi excluído fica aqui. Dá para restaurar como estava ou excluir permanentemente.')}</span>
      </div>
      {groups && filled.length === 0 && (
        <div className="set-empty">
          <Icon name="trash" size={20} />
          <span className="muted">{t('A lixeira está vazia.')}</span>
        </div>
      )}
      {filled.map((g) => (
        <section key={g.title} className="set-group">
          <div className="set-group-title">
            {g.title}
            <span className="set-group-count">{g.rows.length}</span>
          </div>
          <div className="set-list">
            {g.rows.map((r) => (
              <div key={r.key} className="set-trash-row">
                {r.badge}
                <span className="grow">
                  <span className="set-trash-name">
                    {r.name}
                    {r.extra}
                  </span>
                  <span className="muted small">{[r.detail, quando(r.deletedAt)].filter(Boolean).join(' · ')}</span>
                </span>
                <button type="button" className="btn-ghost sm set-restore" disabled={busy === r.key} onClick={() => void run(r.key, r.onRestore)}>
                  <Icon name="history" size={14} />
                  {t('Restaurar')}
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  title={t('Excluir permanentemente')}
                  aria-label={t('Excluir {nome} permanentemente', { nome: r.name })}
                  disabled={busy === r.key}
                  onClick={() => void run(r.key, r.onPurge)}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}

const letter = (name: string) => name.trim().charAt(0).toUpperCase() || '?'

// ---------- Lixeira do app (deste computador): o workspace inteiro é um item ----------
function AppTrash() {
  const [list, setList] = useState<TrashedWorkspace[] | null>(null)
  const load = () => void api.trash.list().then(setList)
  // A lista de workspaces muda (excluiu pelo menu, restaurou, etc.): relê a lixeira.
  const wsList = useWorkspace((s) => s.list)
  useEffect(load, [wsList])

  const restore = async (w: TrashedWorkspace) => {
    try {
      await api.trash.restore(w.id)
      await useWorkspace.getState().refresh()
      avisar(t('“{nome}” foi restaurado', { nome: w.name }), 3000)
    } catch (err) {
      avisar(err instanceof Error ? err.message : t('Não foi possível restaurar'), 4000)
    } finally {
      load()
    }
  }
  const purge = async (w: TrashedWorkspace) => {
    const ok = await perguntar({
      titulo: t('Excluir permanentemente'),
      mensagem: t('Deseja excluir permanentemente “{nome}”? Não é possível a recuperação.', { nome: w.name }),
      confirmar: t('Excluir permanentemente'),
      perigo: true
    })
    if (!ok) return
    await api.trash.purge(w.id)
    load()
  }

  const groups: TrashGroup[] | null = list && [
    {
      title: t('Workspaces'),
      rows: list.map((w) => ({
        key: w.id,
        badge: <WsBadge ws={w} sm />,
        name: w.name,
        extra: (
          <span className="ws-menu-kind" title={w.members.length > 1 ? t('Compartilhado') : t('Só neste computador')}>
            <Icon name={w.members.length > 1 ? 'users' : 'desktop'} size={13} />
          </span>
        ),
        detail: w.counts.blueprints === 1 ? t('{n} blueprint', { n: 1 }) : t('{n} blueprints', { n: w.counts.blueprints }),
        deletedAt: w.deletedAt,
        onRestore: () => restore(w),
        onPurge: () => purge(w)
      }))
    }
  ]
  return <TrashView groups={groups} />
}

// ---------- Lixeira do workspace (fica no documento: vale para o grupo) ----------
function WorkspaceTrash() {
  const current = useWorkspace((s) => s.current)!
  const doc = current.doc
  const v = useDoc(doc)
  const shared = current.summary.members.length > 1
  const items = useMemo(() => readWsTrash(doc), [doc, v])

  const badge = (it: WsTrashItem) => {
    const src = it.icon ? iconOf(it.icon) : null
    if (src) return <img className="set-trash-icon" src={src} alt="" width={22} height={22} />
    if (it.kind === 'trains') return <span className="set-trash-dot" style={{ background: it.color ?? '#9AA1AC' }} />
    return <span className="ws-badge sm set-trash-letter">{it.kind === 'folders' ? <Icon name="folder" size={13} /> : letter(it.name)}</span>
  }
  const purge = async (it: WsTrashItem) => {
    const ok = await perguntar({
      titulo: t('Excluir permanentemente'),
      mensagem: shared
        ? t('Deseja excluir permanentemente “{nome}”? Não é possível a recuperação. Vale para todos os participantes do workspace.', { nome: it.name })
        : t('Deseja excluir permanentemente “{nome}”? Não é possível a recuperação.', { nome: it.name }),
      confirmar: t('Excluir permanentemente'),
      perigo: true
    })
    if (ok) purgeWsItem(doc, it.kind, it.id)
  }

  const groups: TrashGroup[] = TRASH_GROUPS.map((g) => ({
    title: t(g.title),
    rows: items
      .filter((it) => it.kind === g.kind)
      .map((it) => ({
        key: `${it.kind}:${it.id}`,
        badge: badge(it),
        name: it.name,
        detail: it.detail,
        deletedAt: it.deletedAt,
        onRestore: () => {
          restoreWsItem(doc, it.kind, it.id)
          avisar(t('“{nome}” foi restaurado', { nome: it.name }), 3000)
        },
        onPurge: () => purge(it)
      }))
  }))
  return <TrashView groups={groups} />
}
