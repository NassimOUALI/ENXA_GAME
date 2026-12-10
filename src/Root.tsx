import { lazy, Suspense, useEffect, useState } from 'react'
import { useMenu } from './game/menu'
import { LoadingCover } from './ui/LoadingCover'
import { Menu } from './ui/Menu'

// The page opens on the start menu alone. The game (3D, physics, the campus) is only fetched and
// started once the player picks solo or joins a room; the loading cover shows meanwhile.
const Game = lazy(() => import('./App'))

export function Root() {
  const open = useMenu((s) => s.open)
  const [started, setStarted] = useState(!open)
  useEffect(() => {
    if (!open) setStarted(true)
  }, [open])
  return (
    <>
      {started && (
        <Suspense fallback={<LoadingCover title="Campus ENSA" />}>
          <Game />
        </Suspense>
      )}
      <Menu />
    </>
  )
}
