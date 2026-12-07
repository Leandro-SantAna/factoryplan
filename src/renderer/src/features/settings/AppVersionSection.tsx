// Configurações do app › Versão: a versão instalada, a busca por atualização e os links para a página
// do app no itch.io e para o repositório no GitHub.
import { Icon } from '../../components/Icon'
import { api } from '../../workspace'
import { t } from '../../i18n'
import { useUpdate } from './updates'

/** Página do FactoryPlan no itch.io. */
export const ITCH_URL = 'https://legsa87br.itch.io/factoryplan'
/** Código e versões (Releases) no GitHub. */
export const GITHUB_URL = 'https://github.com/Leandro-SantAna/factoryplan'

export function AppVersionSection() {
  const st = useUpdate()
  const busy = st.status === 'checking' || st.status === 'downloading' || st.status === 'ready'
  const status =
    st.status === 'checking'
      ? t('Procurando versão nova…')
      : st.status === 'none' && st.manual
        ? t('Você está na versão mais nova.')
        : st.status === 'available'
          ? t('Versão {v} disponível.', { v: st.version ?? '' })
          : st.status === 'downloading'
            ? t('Baixando a versão {v}… {p}%', { v: st.version ?? '', p: st.percent ?? 0 })
            : st.status === 'ready'
              ? t('Instalando a versão {v}…', { v: st.version ?? '' })
              : st.status === 'error' && st.manual
                ? t('Não deu para procurar agora (sem internet?). Tente de novo mais tarde.')
                : st.status === 'dev' && st.manual
                  ? t('A atualização só funciona no app instalado.')
                  : null

  return (
    <>
      <div className="set-head">
        <h2>{t('Versão')}</h2>
        <span className="muted">{t('A versão do FactoryPlan instalada neste computador. Ao abrir, o app procura uma versão nova e pergunta antes de atualizar.')}</span>
      </div>
      <div className="set-versions">
        <div className="set-app-version">
          <span className="set-app-version-logo">
            <Icon name="logo" size={22} color="var(--accent-ink)" />
          </span>
          <span className="grow" style={{ gap: 2 }}>
            <b>FactoryPlan</b>
            <span className="muted small">{t('Versão {v}', { v: __APP_VERSION__ })}</span>
          </span>
          <button type="button" className="set-app-version-link" disabled={busy} onClick={() => void api.update.check(true)}>
            <Icon name={st.status === 'checking' ? 'spinner' : 'history'} size={14} stroke={2.2} />
            {t('Verificar atualizações')}
          </button>
        </div>
        {status && <span className="muted set-app-version-status">{status}</span>}
        {st.status === 'available' && (
          <button type="button" className="btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => void api.update.download()}>
            {t('Atualizar para a versão {v}', { v: st.version ?? '' })}
          </button>
        )}
        <div className="set-app-links">
          <button type="button" className="set-app-version-link" onClick={() => window.open(ITCH_URL, '_blank')} title={ITCH_URL}>
            {t('Abrir no itch.io')}
            <Icon name="external" size={14} stroke={2.2} />
          </button>
          <button type="button" className="set-app-version-link" onClick={() => window.open(GITHUB_URL, '_blank')} title={GITHUB_URL}>
            {t('Abrir no GitHub')}
            <Icon name="external" size={14} stroke={2.2} />
          </button>
        </div>
      </div>
    </>
  )
}
