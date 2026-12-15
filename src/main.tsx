import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Root } from './Root'
import { installTelemetry } from './game/telemetry'
import './index.css'

// before the game loads: players still on the start menu count too
installTelemetry()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
