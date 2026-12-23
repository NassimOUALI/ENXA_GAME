import { useEffect, useState } from 'react'
import { canFullscreen, fullscreenByHomeScreen, toggleFullscreen } from '../game/share'

/** Whether the game has the whole screen right now (it changes on Échap or the phone's back button too) */
export function useFullscreen() {
  const [on, setOn] = useState(() => !!document.fullscreenElement)
  useEffect(() => {
    const update = () => setOn(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  return on
}

/** The pause menu's "Plein écran" (Android), or on iPhone Safari where to find it instead */
export function FullscreenChoice() {
  const on = useFullscreen()
  if (canFullscreen())
    return (
      <button className="menu-btn wide" onClick={toggleFullscreen}>
        {on ? 'Quitter le plein écran' : 'Plein écran'}
      </button>
    )
  if (fullscreenByHomeScreen())
    return (
      <div className="menu-sub run-fullscreen-tip">
        Plein écran : touche <b>Partager</b> → <b>Sur l’écran d’accueil</b>, puis ouvre le jeu depuis l’écran d’accueil.
      </div>
    )
  return null
}
