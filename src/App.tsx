import { Waves } from './game/Waves'
import { Deployables } from './game/Deployables'
import { CoinShots } from './game/CoinShots'
import { KeyboardControls, Sky, Stats } from '@react-three/drei'
import { Canvas, useThree } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { lazy, Suspense, useEffect } from 'react'
import { Campus } from './game/Campus'
import { TOP_VIEW } from './game/constants'
import { keyMap } from './game/controls'
import { CombatFx } from './game/CombatFx'
import { Player } from './game/Player'
import { RemotePlayers } from './game/RemotePlayers'
import { Sun } from './game/Sun'
import { loadItems } from './game/items'
import { IS_TOUCH } from './game/touch'
import { useUi } from './game/ui'
import { useComputer } from './game/computer'
import { useTravel } from './game/travel'
import { ComputerScreen } from './ui/ComputerScreen'
import { Hud } from './ui/Hud'
import { Inventory } from './ui/Inventory'
import { LoadingScreen } from './ui/LoadingScreen'
import { Shop } from './ui/Shop'
import { TouchControls } from './ui/TouchControls'
import { PauseMenu, RunResults } from './ui/RunMenus'
import { PerkPicker } from './ui/PerkPicker'
import { Revive } from './game/Revive'
import { EnemyArrows, EnemyTracker } from './game/EnemyArrows'
import { PlaceMarkers, PlaceTracker } from './game/PlaceMarkers'
import './game/xp'
import './game/achievementChecks'
import { closeWindow, installWindowKeys } from './game/windows'
import { ResumeHint } from './ui/ResumeHint'
import { useRules } from './game/net'
import { HideSeekWorld } from './game/HideSeekWorld'
import { HideSeekHud } from './ui/HideSeekHud'
import { BASE_FOV, fovFor, setAspect } from './game/view'
import * as THREE from 'three'

// Interior maps load only when the player first goes in
const Library = lazy(() => import('./game/Library').then((m) => ({ default: m.Library })))
const Buildings = lazy(() => import('./game/Buildings').then((m) => ({ default: m.Buildings })))
const Amphi = lazy(() => import('./game/Amphi').then((m) => ({ default: m.Amphi })))

// Add ?debug to the URL to see physics colliders and the FPS counter.
const debug = new URLSearchParams(location.search).has('debug')

export default function App() {
  const map = useTravel((s) => s.map)
  // Cache-cache is played at night
  const night = useRules().hideSeek
  useEffect(() => {
    loadItems()
    // Tab opens and closes the bag
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Tab') return
      e.preventDefault()
      const ui = useUi.getState()
      if (e.repeat || useComputer.getState().active || ui.panel?.kind === 'shop') return
      if (ui.panel?.kind === 'inventory') closeWindow()
      else ui.toggleInventory()
    }
    window.addEventListener('keydown', onKey)
    const uninstall = installWindowKeys()
    return () => {
      window.removeEventListener('keydown', onKey)
      uninstall()
    }
  }, [])
  return (
    <KeyboardControls map={keyMap}>
      <Canvas shadows dpr={IS_TOUCH ? [1, 1.5] : [1, 2]} camera={{ fov: BASE_FOV, near: 0.1, far: 1000 }}>
        <ScreenShape />
        {map === 'campus' && (
          <>
            {night ? <color attach="background" args={['#070b16']} /> : <Sky sunPosition={[40, 100, 60]} />}
            {!TOP_VIEW && (night ? <fog attach="fog" args={['#070b16', 12, 70]} /> : <fog attach="fog" args={['#cfe6f5', 80, 300]} />)}
            <Sun night={night} />
          </>
        )}
        <Suspense fallback={null}>
          <Physics debug={debug}>
            <Suspense fallback={null}>{map === 'campus' ? <Campus /> : map === 'library' ? <Library /> : map === 'amphi' ? <Amphi /> : <Buildings />}</Suspense>
            <Player />
            {/* the waves follow the student from map to map */}
            <Waves />
            <CoinShots />
            <Deployables />
            <HideSeekWorld />
            <CombatFx />
            <RemotePlayers />
            <Revive />
            <EnemyTracker />
            <PlaceTracker />
          </Physics>
        </Suspense>
        {debug && <Stats />}
        {import.meta.env.DEV && <DevRenderer />}
      </Canvas>
      <Hud />
      <ComputerScreen />
      <Shop />
      <Inventory />
      <TouchControls />
      <EnemyArrows />
      <PlaceMarkers />
      <PerkPicker />
      <PauseMenu />
      <ResumeHint />
      <RunResults />
      <LoadingScreen />
      <HideSeekHud />
    </KeyboardControls>
  )
}

/** Fits the camera to the screen's shape (view.ts), again on every resize and turn of the phone, mid-run too */
function ScreenShape() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  useEffect(() => {
    const aspect = width / Math.max(1, height)
    camera.fov = fovFor(aspect)
    camera.updateProjectionMatrix()
    setAspect(aspect)
  }, [camera, width, height])
  return null
}

/** Dev only: window.__gl is the renderer (gl.info has draw calls and triangles per frame) */
function DevRenderer() {
  const { gl, scene } = useThree()
  Object.assign(window, { __gl: gl, __scene: scene })
  return null
}
