import { Icon } from '../../components/Icon'
import type { Screen } from '../../store'
import { t } from '../../i18n'

// Estado de um workspace recém-criado. Criar blueprints, estações e trens é o próximo passo.
export function EmptyWorkspace({ screen }: { screen: Screen }) {
  const isBp = screen === 'blueprints'
  return (
    <div className="empty-ws">
      <div className="empty-card">
        <span className="empty-icon">{isBp ? <Icon name="grid" size={24} /> : <Icon name="train" size={24} />}</span>
        <b>{isBp ? t('Nenhum blueprint ainda') : t('Nenhuma estação ou trem ainda')}</b>
        <span className="muted">
          {isBp
            ? t('Este workspace já está salvo neste computador. Criar e editar blueprints chega no próximo passo do desenvolvimento.')
            : t('Cadastrar estações e trens chega no próximo passo do desenvolvimento.')}
        </span>
        <button type="button" className="btn-primary" disabled title={t('Disponível no próximo passo')}>
          <Icon name="plus" size={14} stroke={2.4} /> {isBp ? t('Novo blueprint') : t('Nova estação')}
        </button>
      </div>
    </div>
  )
}
