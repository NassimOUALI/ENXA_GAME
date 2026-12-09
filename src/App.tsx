import { KeyboardControls, Sky, Stats } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { Suspense } from 'react'
import { Campus } from './game/Campus'
import { TOP_VIEW } from './game/constants'
import { keyMap } from './game/controls'
import { Player } from './game/Player'
import { Sun } from './game/Sun'
import { Hud } from './ui/Hud'

// Add ?debug to the URL to see physics colliders and the FPS counter.
const debug = new URLSearchParams(location.search).has('debug')

export default function App() {
  return (
    <KeyboardControls map={keyMap}>
      <Canvas shadows camera={{ fov: 60, near: 0.1, far: 1000 }}>
        <Sky sunPosition={[40, 100, 60]} />
        {!TOP_VIEW && <fog attach="fog" args={['#cfe6f5', 80, 300]} />}
        <Sun />
        <Suspense fallback={null}>
          <Physics debug={debug}>
            <Campus />
            <Player />
          </Physics>
        </Suspense>
        {debug && <Stats />}
      </Canvas>
      <Hud />
    </KeyboardControls>
  )
}
