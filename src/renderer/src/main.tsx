import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/600.css'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/600.css'
import '@fontsource/space-grotesk/700.css'
import '@xyflow/react/dist/style.css'
import './styles/base.css'
import './styles/topbar.css'
import './styles/blueprints.css'
import './styles/canvas.css'
import './styles/railway.css'
import './styles/recipes.css'
import './styles/home.css'
import './styles/editor.css'
import './styles/overview.css'
import './styles/settings.css'
import './styles/checks.css'
import { App } from './App'
import { startUpdates } from './features/settings/updates'

// Procura versão nova do app (só no app instalado) e pergunta antes de atualizar.
startUpdates()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
