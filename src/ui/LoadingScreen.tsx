import { FADE_MS, useTravel } from '../game/travel'
import { LoadingCover } from './LoadingCover'

/** Full-screen cover during map travel (and the first arrival on the campus). */
export function LoadingScreen() {
  const phase = useTravel((s) => s.phase)
  const title = useTravel((s) => s.title)
  return <LoadingCover title={title} visible={phase === 'fadeOut' || phase === 'loading'} fadeMs={FADE_MS} />
}
