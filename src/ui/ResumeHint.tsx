import { useComputer } from '../game/computer'
import { useUi } from '../game/ui'
import { useResume } from '../game/windows'

/** The browser wouldn't give the mouse back after a window closed: one click on the game does */
export function ResumeHint() {
  const needClick = useResume((s) => s.needClick)
  const window = useUi((s) => !!s.panel)
  const computer = useComputer((s) => s.active)
  if (!needClick || window || computer) return null
  return <div className="glass resume-hint">Clique pour reprendre</div>
}
