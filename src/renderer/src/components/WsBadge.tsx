import { iconOf } from '../game'

/** Quadrado do workspace: a cor dele com o ícone escolhido ou, sem ícone, a inicial do nome. */
export function WsBadge({ ws, sm, lg, className = '' }: { ws: { name: string; color: string; icon?: string | null }; sm?: boolean; lg?: boolean; className?: string }) {
  const src = ws.icon ? iconOf(ws.icon) : null
  return (
    <span className={`ws-badge${sm ? ' sm' : ''}${lg ? ' lg' : ''}${src ? ' has-icon' : ''} ${className}`.trim()} style={{ background: ws.color }}>
      {src ? <img src={src} alt="" /> : ws.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}
