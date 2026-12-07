import { useEffect, useMemo, useRef, useState } from 'react'
import { buildings, iconOf, items } from '../game'
import { compareText, t } from '../i18n'

type Entry = { id: string; name: string; src: string }

// Tudo que tem ícone: itens/recursos e máquinas, com o nome do jogo no idioma escolhido.
const buildSections = (): { label: string; entries: Entry[] }[] => [
  {
    label: t('Itens e recursos'),
    entries: Object.values(items)
      .map((i) => ({ id: i.id, name: i.name, src: iconOf(i.id) }))
      .filter((e): e is Entry => !!e.src)
      .sort((a, b) => compareText(a.name, b.name))
  },
  {
    label: t('Máquinas'),
    entries: Object.values(buildings)
      .map((b) => ({ id: b.id, name: b.name, src: iconOf(b.id) }))
      .filter((e): e is Entry => !!e.src)
      .sort((a, b) => compareText(a.name, b.name))
  }
]

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

type Props = { value: string | null; onPick: (id: string | null) => void; onClose: () => void }

// Escolha do ícone do blueprint: busca por nome, clique escolhe e fecha. Esc ou clique fora fecha.
export function IconPicker({ value, onPick, onClose }: Props) {
  const [q, setQ] = useState('')
  const sections = useMemo(buildSections, [])
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [onClose])

  const shown = useMemo(() => {
    const n = norm(q.trim())
    return sections.map((s) => ({ ...s, entries: n ? s.entries.filter((e) => norm(e.name).includes(n)) : s.entries })).filter((s) => s.entries.length)
  }, [q, sections])

  return (
    <div className="icon-picker" ref={ref} role="dialog" aria-label={t('Escolher ícone do blueprint')}>
      <div className="icon-picker-top">
        <input className="field" autoFocus placeholder={t('Buscar ícone (ex.: placa, fundição)')} value={q} onChange={(e) => setQ(e.target.value)} />
        {value && (
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => {
              onPick(null)
              onClose()
            }}
          >
            {t('Sem ícone')}
          </button>
        )}
      </div>
      <div className="icon-picker-body">
        {shown.map((s) => (
          <section key={s.label}>
            <span className="eyebrow">{s.label}</span>
            <div className="icon-grid">
              {s.entries.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className="icon-cell"
                  title={e.name}
                  aria-label={e.name}
                  aria-pressed={e.id === value}
                  onClick={() => {
                    onPick(e.id)
                    onClose()
                  }}
                >
                  <img src={e.src} alt="" />
                </button>
              ))}
            </div>
          </section>
        ))}
        {shown.length === 0 && <span className="muted small">{t('Nenhum ícone encontrado.')}</span>}
      </div>
    </div>
  )
}
