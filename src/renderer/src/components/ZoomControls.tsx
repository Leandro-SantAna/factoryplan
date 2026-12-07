import { useReactFlow, useStore, useViewport } from '@xyflow/react'
import { NumberInput } from './NumberInput'
import { t } from '../i18n'

// Controles de zoom usados nos canvas (blueprints e rede ferroviária).
export function ZoomControls({ fitPadding = 0.15 }: { fitPadding?: number }) {
  const { zoomIn, zoomOut, fitView, zoomTo } = useReactFlow()
  const { zoom } = useViewport()
  // Limites do próprio canvas: o valor digitado fica dentro deles.
  const minZoom = useStore((s) => s.minZoom)
  const maxZoom = useStore((s) => s.maxZoom)
  return (
    <div className="zoom-panel">
      <button type="button" aria-label={t('Diminuir zoom')} onClick={() => zoomOut()}>
        −
      </button>
      <span className="zoom-value">
        <NumberInput value={Math.round(zoom * 100)} min={Math.round(minZoom * 100)} max={Math.round(maxZoom * 100)} ariaLabel={t('Zoom em porcentagem')} onCommit={(n) => zoomTo(n / 100, { duration: 200 })} />
        <span>%</span>
      </span>
      <button type="button" aria-label={t('Aumentar zoom')} onClick={() => zoomIn()}>
        +
      </button>
      <button type="button" className="fit" onClick={() => fitView({ padding: fitPadding, duration: 250 })}>
        {t('Ajustar')}
      </button>
    </div>
  )
}
