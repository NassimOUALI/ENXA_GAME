import { KeyboardControls, Sky, Stats } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { lazy, Suspense } from 'react'
import { Campus } from './game/Campus'
import { TOP_VIEW } from './game/constants'
import { keyMap } from './game/controls'
import { Player } from './game/Player'
import { Sun } from './game/Sun'
import { IS_TOUCH } from './game/touch'
import { useTravel } from './game/travel'
import { ComputerScreen } from './ui/ComputerScreen'
import { Hud } from './ui/Hud'
import { LoadingScreen } from './ui/LoadingScreen'
import { TouchControls } from './ui/TouchControls'

// Interior maps load only when the player first goes in
const Library = lazy(() => import('./game/Library').then((m) => ({ default: m.Library })))
const Buildings = lazy(() => import('./game/Buildings').then((m) => ({ default: m.Buildings })))
const Amphi = lazy(() => import('./game/Amphi').then((m) => ({ default: m.Amphi })))

// Add ?debug to the URL to see physics colliders and the FPS counter.
const debug = new URLSearchParams(location.search).has('debug')

export default function App() {
  const map = useTravel((s) => s.map)
  return (
    <KeyboardControls map={keyMap}>
      <Canvas shadows dpr={IS_TOUCH ? [1, 1.5] : [1, 2]} camera={{ fov: 60, near: 0.1, far: 1000 }}>
        {map === 'campus' && (
          <>
            <Sky sunPosition={[40, 100, 60]} />
            {!TOP_VIEW && <fog attach="fog" args={['#cfe6f5', 80, 300]} />}
            <Sun />
          </>
        )}
        <Suspense fallback={null}>
          <Physics debug={debug}>
            <Suspense fallback={null}>{map === 'campus' ? <Campus /> : map === 'library' ? <Library /> : map === 'amphi' ? <Amphi /> : <Buildings />}</Suspense>
            <Player />
          </Physics>
        </Suspense>
        {debug && <Stats />}
        {import.meta.env.DEV && <DevRenderer />}
      </Canvas>
      <Hud />
      <ComputerScreen />
      <TouchControls />
      <LoadingScreen />
    </KeyboardControls>
  )
}

/** Dev only: window.__gl is the renderer (gl.info has draw calls and triangles per frame) */
function DevRenderer() {
  const { gl, scene } = useThree()
  Object.assign(window, { __gl: gl, __scene: scene })
  return null
}
