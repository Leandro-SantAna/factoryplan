import { create } from 'zustand'
import { Icon } from './Icon'

// Aviso rápido no rodapé da tela, que some sozinho (ex.: "Desfeito").
// Uso: avisar('Desfeito')
type Aviso = { id: number; texto: string }
const useToast = create<{ atual: Aviso | null }>(() => ({ atual: null }))
let timer: ReturnType<typeof setTimeout> | null = null
let seq = 0

export function avisar(texto: string, ms = 1800): void {
  if (timer) clearTimeout(timer)
  useToast.setState({ atual: { id: ++seq, texto } })
  timer = setTimeout(() => useToast.setState({ atual: null }), ms)
}

/** Fica montado uma vez no App. */
export function ToastHost() {
  const atual = useToast((s) => s.atual)
  if (!atual) return null
  return (
    <div key={atual.id} className="toast" role="status">
      <Icon name="check" size={14} stroke={2.4} />
      {atual.texto}
    </div>
  )
}
