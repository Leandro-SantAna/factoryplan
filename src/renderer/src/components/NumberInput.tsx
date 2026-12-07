import { useEffect, useRef, useState } from 'react'
import { fmtNumber } from '../i18n'

type Props = {
  value: number
  onCommit: (v: number) => void
  min?: number
  max?: number
  /** Casas decimais aceitas (o valor é arredondado a elas). */
  decimals?: number
  ariaLabel: string
  className?: string
}

/**
 * Campo numérico para digitar: aceita vírgula ou ponto, salva ao apertar Enter ou sair do campo
 * (limitado entre min e max) e volta ao valor anterior com Esc ou se o texto não for um número.
 */
export function NumberInput({ value, onCommit, min = -Infinity, max = Infinity, decimals = 0, ariaLabel, className }: Props) {
  // Separador decimal do idioma escolhido (vírgula em pt-BR, ponto em inglês).
  const sep = fmtNumber(1.5).charAt(1)
  const show = (n: number) => String(Math.round(n * 10 ** decimals) / 10 ** decimals).replace('.', sep)
  const [text, setText] = useState(show(value))
  const focused = useRef(false)
  const cancel = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(show(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const commit = () => {
    const n = Number(text.trim().replace(',', '.'))
    if (text.trim() === '' || !Number.isFinite(n)) return setText(show(value))
    const v = Math.min(max, Math.max(min, Math.round(n * 10 ** decimals) / 10 ** decimals))
    setText(show(v))
    if (v !== value) onCommit(v)
  }

  return (
    <input
      className={`num-input mono${className ? ` ${className}` : ''}`}
      inputMode="decimal"
      aria-label={ariaLabel}
      value={text}
      onFocus={(e) => {
        focused.current = true
        e.target.select()
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        focused.current = false
        if (cancel.current) {
          cancel.current = false
          setText(show(value))
        } else commit()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          cancel.current = true
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}
