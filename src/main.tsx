import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Root } from './Root'
import { installTelemetry } from './game/telemetry'
import { registerServiceWorker } from './game/share'
import './index.css'

// before the game loads: players still on the start menu count too
installTelemetry()
// lets Chrome offer to install the game (public/sw.js)
registerServiceWorker()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
