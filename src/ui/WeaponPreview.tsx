import { Canvas, useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { weaponModel } from '../game/character/weapons'

/** The weapon swaying slowly side to side (never end-on, so long weapons show their length), centred and scaled to fit, for the shop and bag panels */
function Spinning({ id }: { id: string }) {
  const turn = useRef<THREE.Group>(null)
  const model = useMemo(() => {
    const m = weaponModel(id)
    m.rotation.set(0, 0, Math.PI / 2.6) // lying diagonally, like on a shop shelf
    // Centre it and make its longest side ~1.6 units
    const box = new THREE.Box3().setFromObject(m)
    const size = box.getSize(new THREE.Vector3())
    const s = 1.6 / Math.max(size.x, size.y, size.z, 0.01)
    const wrap = new THREE.Group()
    wrap.add(m)
    m.position.sub(box.getCenter(new THREE.Vector3()))
    wrap.scale.setScalar(s)
    return wrap
  }, [id])
  useFrame(({ clock }) => {
    if (turn.current) turn.current.rotation.y = Math.sin(clock.elapsedTime * 0.9) * 0.65
  })
  return (
    <group ref={turn}>
      <primitive object={model} />
    </group>
  )
}

export function WeaponPreview({ id }: { id: string }) {
  return (
    <div className="weapon-preview">
      <Canvas camera={{ position: [0, 0.3, 2.4], fov: 40 }} dpr={[1, 2]} gl={{ alpha: true }}>
        <ambientLight intensity={1.3} />
        <directionalLight position={[2, 3, 4]} intensity={2} />
        <directionalLight position={[-3, -1, -2]} intensity={0.6} color="#9fc3ff" />
        <Spinning id={id} />
      </Canvas>
    </div>
  )
}
