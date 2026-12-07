import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../components/Icon'
import { t } from '../i18n'

export type IconOption = {
  id: string
  label: string
  /** Imagem da opção. Sem imagem, aparece a letra (se houver) ou nada. */
  icon?: string | null
  /** Letra no lugar da imagem (ex.: blueprint sem ícone). */
  letter?: string
  /** Marca curta à direita (ex.: "ALT"). */
  badge?: string
}

type Props = {
  options: IconOption[]
  value: string | null
  onChange: (id: string | null) => void
  placeholder: string
  /**
   * Opção "vazia" (valor null) no topo da lista. `always`: aparece mesmo sem nada escolhido
   * (ex.: "Fora dos blueprints"); senão, só quando já há uma escolha (para poder limpar).
   */
  none?: { label: string; always?: boolean }
  /** "node": dentro do card no board; "panel": painel do card. */
  size: 'node' | 'panel'
  /** Texto da busca (aparece quando há mais de 8 opções). */
  searchPlaceholder?: string
  ariaLabel?: string
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

function OptionIcon({ o, size }: { o: IconOption | undefined; size: number }) {
  if (o?.icon) return <img src={o.icon} alt="" width={size} height={size} />
  if (o?.letter) return <span className="opt-letter" style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}>{o.letter}</span>
  return null
}

// Lista de escolha com ícones (o <select> nativo não mostra imagens). Abre por cima de tudo
// (portal), então não é cortada pelo card nem encolhe com o zoom do board.
export function IconSelect({ options, value, onChange, placeholder, none, size, searchPlaceholder, ariaLabel }: Props) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const current = value ? options.find((o) => o.id === value) : undefined
  const noneSelected = !value && none?.always

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`recipe-select ${size} nodrag${open ? ' open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
      >
        {current && <OptionIcon o={current} size={size === 'node' ? 16 : 24} />}
        <span className={`recipe-select-text${current || noneSelected ? '' : ' placeholder'}`}>{current ? current.label : noneSelected ? none!.label : placeholder}</span>
        {current?.badge && <span className="alt-mini">{current.badge}</span>}
        <Icon name="chevronDown" size={size === 'node' ? 12 : 14} stroke={2.2} />
      </button>
      {open && (
        <OptionList
          anchor={btnRef.current}
          options={options}
          value={value}
          none={none}
          searchPlaceholder={searchPlaceholder ?? t('Buscar')}
          onPick={(id) => {
            setOpen(false)
            if (id !== value) onChange(id)
            btnRef.current?.focus()
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

type ListProps = {
  anchor: HTMLElement | null
  options: IconOption[]
  value: string | null
  none?: Props['none']
  searchPlaceholder: string
  onPick: (id: string | null) => void
  onClose: () => void
}

function OptionList({ anchor, options, value, none, searchPlaceholder, onPick, onClose }: ListProps) {
  const [q, setQ] = useState('')
  // Nasce fora da tela (não invisível: um elemento invisível não recebe o foco da busca).
  const [pos, setPos] = useState<CSSProperties>({ top: -9999, left: -9999 })
  const boxRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const searchable = options.length > 8

  const items = useMemo(() => {
    const n = norm(q.trim())
    const list = n ? options.filter((o) => norm(o.label).includes(n)) : options
    const showNone = none && !n && (none.always || value)
    return [...(showNone ? [null] : []), ...list] as (IconOption | null)[]
  }, [options, q, value, none])
  const [active, setActive] = useState(() => Math.max(0, items.findIndex((o) => (o?.id ?? null) === value)))
  useEffect(() => setActive((a) => Math.min(a, Math.max(0, items.length - 1))), [items.length])

  // Posição: logo abaixo do botão (ou acima, se não couber), com a largura dele ou mais.
  useLayoutEffect(() => {
    if (!anchor || !boxRef.current) return
    const r = anchor.getBoundingClientRect()
    const width = Math.max(r.width, 280)
    const h = boxRef.current.offsetHeight
    const below = window.innerHeight - r.bottom - 8
    const top = below >= h || below >= r.top ? r.bottom + 4 : Math.max(8, r.top - 4 - h)
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    setPos({ top, left, width })
  }, [anchor, items.length])

  // Ao abrir, a opção atual fica visível; ao navegar pelo teclado, a ativa acompanha.
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' })
  }, [])
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  // Sem busca, o foco vai para a própria lista (para as setas funcionarem).
  useEffect(() => {
    if (!searchable) boxRef.current?.focus()
  }, [searchable])

  // Fecha ao clicar fora, ao girar a roda fora da lista (zoom do board) e ao redimensionar.
  useEffect(() => {
    const outside = (e: Event) => {
      const target = e.target as Node
      if (boxRef.current?.contains(target) || anchor?.contains(target)) return
      onClose()
    }
    document.addEventListener('mousedown', outside, true)
    document.addEventListener('wheel', outside, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', outside, true)
      document.removeEventListener('wheel', outside, true)
      window.removeEventListener('resize', onClose)
    }
  }, [anchor, onClose])

  const onKey = (e: KeyboardEvent) => {
    // Teclas ficam na lista (Delete na busca não apaga o card, Ctrl+C não copia…).
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      anchor?.focus()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(items.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const o = items[active]
      if (o !== undefined) onPick(o ? o.id : null)
    }
  }

  return createPortal(
    <div ref={boxRef} className="recipe-list" style={pos} onKeyDown={onKey} tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
      {searchable && (
        <div className="recipe-list-search">
          <Icon name="search" size={14} />
          <input
            autoFocus
            placeholder={searchPlaceholder}
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setActive(0)
            }}
          />
        </div>
      )}
      <div ref={listRef} className="recipe-list-body" role="listbox">
        {items.map((o, i) => (
          <button
            key={o?.id ?? '__none'}
            type="button"
            role="option"
            data-i={i}
            aria-selected={(o?.id ?? null) === value}
            className={`recipe-opt${i === active ? ' active' : ''}${o ? '' : ' none'}`}
            onMouseEnter={() => setActive(i)}
            onClick={() => onPick(o ? o.id : null)}
          >
            <span className="recipe-opt-icon">{o ? <OptionIcon o={o} size={26} /> : <Icon name="close" size={14} />}</span>
            <span className="recipe-opt-name">{o ? o.label : none!.label}</span>
            {o?.badge && <span className="alt-mini">{o.badge}</span>}
          </button>
        ))}
        {items.length === 0 && <span className="recipe-list-empty">{t('Nada encontrado com esse nome.')}</span>}
      </div>
    </div>,
    document.body
  )
}
