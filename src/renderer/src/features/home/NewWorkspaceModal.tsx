import { useEffect, useState } from 'react'
import { useWorkspace } from '../../workspace'
import { N_, t, tn } from '../../i18n'

/** Cores que a pessoa escolhe para si no workspace. */
export const playerColors = [
  { id: 'laranja', label: N_('Laranja'), hex: '#F5A524' },
  { id: 'azul', label: N_('Azul'), hex: '#6FB7E8' },
  { id: 'lilas', label: N_('Lilás'), hex: '#B79CF5' },
  { id: 'verde', label: N_('Verde'), hex: '#6FD39A' },
  { id: 'amarelo', label: N_('Amarelo'), hex: '#E5C15A' }
]

type Props = { onClose: () => void }

export const colorIdOf = (hex: string | undefined) => playerColors.find((c) => c.hex.toLowerCase() === hex?.toLowerCase())?.id ?? playerColors[0].id
export const hexOf = (id: string) => playerColors.find((c) => c.id === id)?.hex ?? playerColors[0].hex

export function NewWorkspaceModal({ onClose }: Props) {
  const config = useWorkspace((s) => s.config)
  const create = useWorkspace((s) => s.create)
  const [name, setName] = useState('')
  const [me, setMe] = useState(config?.me.name ?? '')
  const [color, setColor] = useState(colorIdOf(config?.me.color))
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!name.trim() || busy) return
    setBusy(true)
    await create({ name: name.trim(), me: { name: me.trim() || t('Você'), color: hexOf(color) } })
  }

  useEscape(onClose)

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-labelledby="novo-title" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2 id="novo-title">{t('Novo workspace')}</h2>
          <span className="muted">
            {tn('Depois de criado, use {convidar} para chamar outras pessoas.', { convidar: <b style={{ color: 'var(--text)' }}>{t('Convidar')}</b> })}
          </span>
        </div>
        <div className="dialog-body">
          <label className="label">
            <span>{t('Nome da fábrica')}</span>
            <input
              className="field lg"
              autoFocus
              type="text"
              placeholder={t('Ex.: Mundo novo — Floresta')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
            />
          </label>
          <IdentityFields me={me} setMe={setMe} color={color} setColor={setColor} />
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('Cancelar')}
          </button>
          <button type="button" className="btn-primary" disabled={!name.trim() || busy} onClick={submit}>
            {busy ? t('Criando…') : t('Criar workspace')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function IdentityFields({ me, setMe, color, setColor }: { me: string; setMe: (v: string) => void; color: string; setColor: (v: string) => void }) {
  return (
    <div className="identity-fields">
      <label className="label" style={{ flex: 1 }}>
        <span>{t('Como você aparece')}</span>
        <input className="field lg" type="text" value={me} onChange={(e) => setMe(e.target.value)} />
      </label>
      <div className="color-pick" role="radiogroup" aria-label={t('Sua cor')}>
        {playerColors.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={color === c.id}
            aria-label={t(c.label)}
            onClick={() => setColor(c.id)}
            style={{ background: c.hex, borderColor: color === c.id ? '#FFFFFF' : 'transparent' }}
          />
        ))}
      </div>
    </div>
  )
}

export function useEscape(fn: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && fn()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fn])
}
