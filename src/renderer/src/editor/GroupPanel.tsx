import type * as Y from 'yjs'
import { Icon } from '../components/Icon'
import { buildingName } from '../game'
import { TextField } from './CardPanel'
import { deleteGroup, readCard, readGroup, removeFromGroups, updateGroup, useDoc } from './model'
import { perguntar } from '../components/ConfirmDialog'
import { t } from '../i18n'

type Props = { doc: Y.Doc; groupId: string; onClose: () => void }

/** Cores de fundo do grupo. Vazio = padrão (cinza). */
export const GROUP_COLORS = ['', '#F5A524', '#E5534B', '#DB61A2', '#A371F7', '#4C9AFF', '#2BC4B6', '#3FB950', '#E5C15A']

// Painel direito do grupo selecionado: nome, cor de fundo e os cards que fazem parte dele.
export function GroupPanel({ doc, groupId, onClose }: Props) {
  useDoc(doc)
  const group = readGroup(doc, groupId)
  if (!group) return null

  return (
    <aside className="card-panel">
      <div className="card-panel-head">
        <h2>{t('Grupo selecionado')}</h2>
        <button type="button" className="close-btn" title={t('Fechar o painel')} onClick={onClose}>
          {t('Fechar')}
          <Icon name="close" size={13} stroke={2.4} />
        </button>
      </div>

      <div className="card-panel-body">
        <section className="card-box" style={{ gap: 14 }}>
          <label className="label">
            <span className="muted small" style={{ fontWeight: 400 }}>
              {t('Nome do grupo')}
            </span>
            <TextField value={group.name} placeholder={t('Ex.: Linha de placas')} onCommit={(name) => updateGroup(doc, group.id, { name: name.trim() })} />
          </label>
          <div className="label">
            <span className="muted small" style={{ fontWeight: 400 }}>
              {t('Cor de fundo')}
            </span>
            <div className="group-colors">
              {GROUP_COLORS.map((c) => (
                <button
                  key={c || 'padrao'}
                  type="button"
                  className={`swatch${c ? '' : ' default'}`}
                  aria-label={c ? t('Cor {cor}', { cor: c }) : t('Cor padrão')}
                  title={c ? undefined : t('Padrão')}
                  aria-pressed={c === group.color}
                  style={{ background: c || 'transparent', borderColor: c === group.color ? '#FFFFFF' : c ? 'transparent' : undefined }}
                  onClick={() => updateGroup(doc, group.id, { color: c })}
                />
              ))}
            </div>
          </div>
        </section>

        <section className="card-box" style={{ gap: 10 }}>
          <span className="eyebrow">{t('Movimento')}</span>
          <label className="lock-opt">
            <input type="checkbox" checked={group.lockCards} onChange={(e) => updateGroup(doc, group.id, { lockCards: e.target.checked })} />
            <span className="grow">
              <span>{t('Travar os cards')}</span>
              <span className="muted small">{t('Os cards não se movem sozinhos; só junto com o grupo.')}</span>
            </span>
          </label>
          <label className="lock-opt">
            <input type="checkbox" checked={group.lockGroup} onChange={(e) => updateGroup(doc, group.id, { lockGroup: e.target.checked })} />
            <span className="grow">
              <span>{t('Travar o grupo')}</span>
              <span className="muted small">{t('Arrastar o fundo do grupo não move nada.')}</span>
            </span>
          </label>
        </section>

        <section className="card-box" style={{ gap: 8 }}>
          <span className="eyebrow">{t('Cards no grupo · {n}', { n: group.cardIds.length })}</span>
          <ul className="group-cards">
            {group.cardIds.map((id) => {
              const c = readCard(doc, id)
              if (!c) return null
              const title = c.kind === 'conexao' ? (c.dir === 'envia' ? t('Envia') : t('Recebe')) : buildingName(c.buildingId)
              return (
                <li key={id}>
                  <span className="group-card-name">{c.nick || title}</span>
                  {c.nick && <span className="muted small">{title}</span>}
                  <button
                    type="button"
                    className="group-card-remove"
                    title={t('Tirar do grupo (o card continua no blueprint)')}
                    aria-label={t('Tirar {nome} do grupo', { nome: c.nick || title })}
                    onClick={async () => {
                      // Com 2 cards, tirar um desfaz o grupo: pergunta antes.
                      if (group.cardIds.length <= 2) {
                        const ok = await perguntar({
                          titulo: t('Desfazer o grupo'),
                          mensagem: t('Um grupo precisa de pelo menos 2 cards. Tirar este card desfaz o grupo; os cards continuam no blueprint.'),
                          confirmar: t('Desfazer grupo')
                        })
                        if (!ok) return
                      }
                      removeFromGroups(doc, [id])
                    }}
                  >
                    <Icon name="close" size={12} stroke={2.2} />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <button
          type="button"
          className="btn-ghost"
          title={t('Desfaz o grupo (Ctrl+G). Os cards continuam no blueprint.')}
          onClick={() => {
            deleteGroup(doc, group.id)
            onClose()
          }}
        >
          {t('Desagrupar')}
        </button>
      </div>
    </aside>
  )
}
