import { Icon } from '../../components/Icon'
import { useUi } from '../../store'
import { useWorkspace } from '../../workspace'
import { N_, t } from '../../i18n'
import { useIgnored } from './checksReal'
import type { Destino, EstadoParada, ModoPlat, Problema, Severidade } from './checksData'

// Detalhe de um alerta: explicação, onde está (links), caminho na rede, cards e como resolver.
// Usado na Verificação e no painel de problemas do blueprint (compacto, com o caminho na vertical).
// Os textos do alerta já vêm traduzidos (checksReal/checksData); `label` de SEV e os modos são
// marcados com N_ e traduzidos ao desenhar, com t().

export const SEV: Record<Severidade, { label: string; ico: string; bg: string; fg: string }> = {
  erro: { label: N_('Erro'), ico: '!', bg: '#3A1F22', fg: '#F08A8A' },
  aviso: { label: N_('Aviso'), ico: '?', bg: '#3A3020', fg: '#F5C66B' }
}
const MODO: Record<ModoPlat, [string, string, string]> = {
  carga: [N_('Carga'), '#1C2A38', '#6FB7E8'],
  descarga: [N_('Descarga'), '#272038', '#B79CF5'],
  vazia: [N_('Vazia'), '#24272C', '#9AA1AC']
}
const PARADA: Record<EstadoParada, { box: string; boxBg: string; num: string; numBg: string; numFg: string; nota: string; ico: string; opac: number }> = {
  ok: { box: '#2E333B', boxBg: '#1B1E23', num: '#6FD39A', numBg: '#1B2A22', numFg: '#6FD39A', nota: '#9AA1AC', ico: '✓', opac: 1 },
  erro: { box: '#F08A8A', boxBg: '#2A1A1C', num: '#F08A8A', numBg: '#3A1F22', numFg: '#F08A8A', nota: '#F08A8A', ico: '!', opac: 1 },
  aviso: { box: '#5A4A28', boxBg: '#221E16', num: '#F5C66B', numBg: '#3A3020', numFg: '#F5C66B', nota: '#F5C66B', ico: '?', opac: 1 },
  neutro: { box: '#2B3038', boxBg: '#181B20', num: '#4A505A', numBg: '#1B1E23', numFg: '#9AA1AC', nota: '#9AA1AC', ico: '', opac: 0.7 },
  fora: { box: '#4A505A', boxBg: '#16191D', num: '#4A505A', numBg: 'transparent', numFg: '#7D848F', nota: '#F08A8A', ico: '!', opac: 1 }
}
const TAG = { envia: ['#2A2216', '#F5A524'], recebe: ['#1C2A38', '#6FB7E8'], plat: ['#272038', '#B79CF5'], versao: ['#24282E', '#C9CED6'] } as const

/** Abre o lugar de um link do alerta: o blueprint (indo até o card) ou a ferrovia (trem/estação). */
export function useAbrirDestino() {
  const updateLocal = useWorkspace((s) => s.updateLocal)
  return (d: Destino | undefined, rotulo: string) => {
    const ui = useUi.getState()
    if (d && 'bp' in d) {
      updateLocal(() => ({ activeBlueprintId: d.bp }))
      if (d.card) ui.setCardFocus(d.card)
      ui.setScreen('blueprints')
    } else if (d && 'rail' in d) {
      ui.setRailFocus(d.rail)
      ui.setScreen('ferrovia')
    } else ui.setScreen(rotulo === t('Linha') || rotulo === t('Estação') || rotulo === t('Vagão') ? 'ferrovia' : 'blueprints')
  }
}

export function AlertDetail({ p, compact }: { p: Problema; compact?: boolean }) {
  const { ign, toggle: toggleIgn } = useIgnored()
  const abrir = useAbrirDestino()
  const si = SEV[p.sev]
  return (
    <div className={`ck-alert${compact ? ' ck-compact' : ''}`}>
      <div className="ck-d-head">
        <span className="ck-badge" style={{ background: si.bg, color: si.fg }}>
          {t(si.label)}
        </span>
        <div className="grow" style={{ gap: 6 }}>
          <h2>{p.titulo}</h2>
          <span className="ck-explic">{p.explic}</span>
        </div>
        <button type="button" className="ck-btn" onClick={() => toggleIgn(p.id)}>
          {ign.includes(p.id) ? t('Voltar a mostrar') : t('Ignorar')}
        </button>
      </div>

      <div className="ck-ondes">
        {p.ondes.map(([k, v, d]) => (
          <button key={k + v} type="button" className="ck-onde" onClick={() => abrir(d, k)}>
            <span className="ck-dim">{k}</span>
            <b>{v}</b>
            <Icon name="external" size={11} stroke={2.4} color="#7D848F" />
          </button>
        ))}
      </div>

      {p.rota && p.rota.length > 0 && (
        <section className="ck-route" aria-label={t('Caminho na rede')}>
          <div className="ck-route-head">
            <i className="ck-route-color" style={{ background: p.linhaCor }} />
            <b>{p.rotaTitulo}</b>
            <span className="muted small">{p.rotaSub}</span>
            <span className="spacer" />
            <span className="ck-legend">
              <span>
                <i style={{ background: '#6FB7E8' }} />
                {t('Carga')}
              </span>
              <span>
                <i style={{ background: '#B79CF5' }} />
                {t('Descarga')}
              </span>
              <span>
                <i style={{ background: '#4A505A' }} />
                {t('Vazia')}
              </span>
            </span>
          </div>
          <div className="ck-route-scroll">
            <div className="ck-route-body">
              {p.rota.map((st, i) => {
                const ss = PARADA[st.st]
                const m = MODO[st.modo]
                const fora = st.st === 'fora'
                return (
                  <div key={st.estacao + i} className="ck-stop-wrap">
                    {i > 0 && (
                      <div className="ck-arrow" aria-hidden="true" style={{ color: fora ? '#4A505A' : p.linhaCor }}>
                        <span />
                        <Icon name="chevronRight" size={12} stroke={2.4} />
                      </div>
                    )}
                    <div className="ck-stop" style={{ opacity: ss.opac }}>
                      <div className="ck-stop-head">
                        <span className="ck-stop-n mono" style={{ borderColor: ss.num, background: ss.numBg, color: ss.numFg }}>
                          {fora ? '–' : i + 1}
                        </span>
                        <span className="grow" style={{ gap: 1, minWidth: 0 }}>
                          <b>{st.estacao}</b>
                          <span className="muted small">{st.papel}</span>
                        </span>
                      </div>
                      <div className="ck-plat" style={{ borderColor: ss.box, background: ss.boxBg }}>
                        <span className="ck-plat-top">
                          <span>{t('Plataforma {n}', { n: st.plat })}</span>
                          <span className="spacer" />
                          <span className="ck-modo" style={{ background: m[1], color: m[2] }}>
                            {t(m[0])}
                          </span>
                        </span>
                        <b className="small">{st.produto}</b>
                        <span className="muted small">{st.bp}</span>
                      </div>
                      {st.nota && (
                        <span className="ck-nota" style={{ color: ss.nota }}>
                          <b>{ss.ico}</b>
                          <span>{st.nota}</span>
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
              {p.volta && (
                <div className="ck-back" aria-hidden="true">
                  <span />
                  {t('volta para a parada 1')}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <div className="ck-cards">
        {p.cards.map((c) => (
          <div key={c.tag + c.onde} className="ck-card" style={c.campos.some((f) => f[2]) ? { borderColor: si.fg + '55' } : undefined}>
            <span className="ck-card-head">
              <span className="ck-tag" style={{ background: TAG[c.tipo][0], color: TAG[c.tipo][1] }}>
                {c.tag}
              </span>
              <span className="muted small">{c.onde}</span>
            </span>
            {c.campos.map(([k, v, destaque]) => (
              <span key={k} className="ck-field">
                <span className="ck-dim">{k}</span>
                <span style={destaque ? { color: si.fg, fontWeight: 600 } : undefined}>{v}</span>
              </span>
            ))}
          </div>
        ))}
      </div>

      <section className="ck-actions" aria-label={t('Como resolver')}>
        <span className="eyebrow">{t('Como resolver')}</span>
        {p.acoes.map(([tit, s]) => (
          <div key={tit} className="ck-action">
            <span className="grow" style={{ gap: 2 }}>
              <b>{tit}</b>
              <span className="muted small">{s}</span>
            </span>
          </div>
        ))}
      </section>
    </div>
  )
}
