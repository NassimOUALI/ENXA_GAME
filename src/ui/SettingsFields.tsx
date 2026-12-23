import { SENSITIVITY, useSettings } from '../game/settings'
import { IS_TOUCH } from '../game/touch'

/** The player's settings (mouse sensitivity, volume, inverted camera): in the pause menu and the start menu's OPTIONS */
export function SettingsFields() {
  const { sensitivity, volume, invertY, telemetry } = useSettings()
  return (
    <>
      <label className="run-setting">
        {/* on a phone the finger turns the camera, not a mouse */}
        <span>{IS_TOUCH ? 'Sensibilité de la caméra' : 'Sensibilité de la souris'}</span>
        <b>{sensitivity.toFixed(1)}×</b>
        <input type="range" min={SENSITIVITY.min} max={SENSITIVITY.max} step={0.1} value={sensitivity} onChange={(e) => useSettings.setState({ sensitivity: Number(e.target.value) })} />
      </label>
      <label className="run-setting">
        <span>Volume</span>
        <b>{Math.round(volume * 100)} %</b>
        <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => useSettings.setState({ volume: Number(e.target.value) })} />
      </label>
      <label className="run-check">
        <input type="checkbox" checked={invertY} onChange={(e) => useSettings.setState({ invertY: e.target.checked })} />
        Inverser la caméra (haut / bas)
      </label>
      <label className="run-check">
        <input type="checkbox" checked={telemetry} onChange={(e) => useSettings.setState({ telemetry: e.target.checked })} />
        Envoyer des statistiques anonymes
      </label>
    </>
  )
}
