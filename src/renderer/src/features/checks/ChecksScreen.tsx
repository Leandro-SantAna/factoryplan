import { useMemo, useState } from 'react'
import { Icon } from '../../components/Icon'
import { useUi } from '../../store'
import { useWorkspace } from '../../workspace'
import { tipos, type Severidade } from './checksData'
import { AlertDetail, SEV } from './AlertDetail'
import { useChecks, useIgnored } from './checksReal'
import { N_, t } from '../../i18n'

// Verificação de consistências: cruza os envios e recebimentos dos blueprints com as rotas dos trens
// e as plataformas das estações.

const tipoLabel = Object.fromEntries(tipos)

export function ChecksScreen() {
  const { ign } = useIgnored()
  const sel = useUi((s) => s.checksSel)
  const setSel = useUi((s) => s.setChecksSel)
  const problemas = useChecks()
  const [cat, setCat] = useState('todos')
  const [sev, setSev] = useState<'todos' | Severidade>('todos')
  const [verIgn, setVerIgn] = useState(false)

  const ativos = problemas.filter((p) => !ign.includes(p.id))
  const base = verIgn ? problemas.filter((p) => ign.includes(p.id)) : ativos
  const porCat = base.filter((p) => verIgn || cat === 'todos' || p.tipo === cat)
  const vis = porCat.filter((p) => sev === 'todos' || p.sev === sev)
  // O alerta escolhido continua aberto enquanto existir e estiver na lista; senão, o primeiro da lista.
  const p = vis.find((x) => x.id === sel) ?? vis[0]
  /** Primeiro alerta da lista com outros filtros (ao trocar de categoria). */
  const primeiro = (c: string, ignorados: boolean) =>
    (ignorados ? problemas.filter((x) => ign.includes(x.id)) : ativos.filter((x) => c === 'todos' || x.tipo === c)).find((x) => ignorados || sev === 'todos' || x.sev === sev)

  return (
    <div className="ck-screen">
      <nav className="ck-types" aria-label={t('Tipos de problema')}>
        <span className="ck-caption">{t('Tipo')}</span>
        {[['todos', N_('Todos os problemas')] as [string, string], ...tipos].map(([id, label]) => {
          const n = id === 'todos' ? ativos.length : ativos.filter((x) => x.tipo === id).length
          const temErro = id !== 'todos' && ativos.some((x) => x.tipo === id && x.sev === 'erro')
          return (
            <button
              key={id}
              type="button"
              className={`ck-type${n ? '' : ' zero'}`}
              aria-pressed={!verIgn && cat === id}
              onClick={() => {
                setCat(id)
                setVerIgn(false)
                setSel(primeiro(id, false)?.id ?? null)
              }}
            >
              <span className="grow">{t(label)}</span>
              {temErro && <i className="ck-dot" />}
              <span className="mono">{n || ''}</span>
            </button>
          )
        })}
        <span className="ck-sep" />
        <button
          type="button"
          className="ck-type"
          aria-pressed={verIgn}
          onClick={() => {
            setSel(primeiro(cat, !verIgn)?.id ?? null)
            setVerIgn((v) => !v)
          }}
        >
          <Icon name="eyeOff" size={14} />
          <span className="grow">{t('Ignorados')}</span>
          <span className="mono">{problemas.length - ativos.length}</span>
        </button>
      </nav>

      <section className="ck-list" aria-label={t('Problemas encontrados')}>
        <div className="ck-list-head">
          <h1>
            {t('Verificação')}
          </h1>
          <span className="muted small">{t('Cruza os envios e recebimentos dos blueprints com as rotas dos trens e as plataformas de cada estação.')}</span>
          <div className="ck-sevs">
            {(
              [
                ['todos', t('Todos'), '#9AA1AC'],
                ['erro', t('Erros'), '#F08A8A'],
                ['aviso', t('Avisos'), '#F5C66B']
              ] as const
            ).map(([id, label, dot]) => (
              <button key={id} type="button" className="ck-sev" aria-pressed={sev === id} onClick={() => setSev(id)}>
                <i style={{ background: dot }} />
                {label}
                <span className="mono">{id === 'todos' ? porCat.length : porCat.filter((x) => x.sev === id).length}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="ck-items">
          {vis.map((x) => (
            <button key={x.id} type="button" className="ck-item" aria-pressed={x.id === p?.id} onClick={() => setSel(x.id)}>
              <span className="ck-sev-ico" style={{ background: SEV[x.sev].bg, color: SEV[x.sev].fg }}>
                {SEV[x.sev].ico}
              </span>
              <span className="grow" style={{ gap: 4, minWidth: 0 }}>
                <b>{x.titulo}</b>
                <span className="muted">{x.resumo}</span>
                <span className="ck-item-type">{tipoLabel[x.tipo] ? t(tipoLabel[x.tipo]) : undefined}</span>
              </span>
            </button>
          ))}
          {vis.length === 0 && <div className="ck-empty">{problemas.length === 0 ? t('Tudo certo: nenhum problema encontrado.') : t('Nada por aqui.')}</div>}
        </div>
      </section>

      <main className="ck-detail">
        {p && (
          <AlertDetail p={p} />
        )}
      </main>
    </div>
  )
}
