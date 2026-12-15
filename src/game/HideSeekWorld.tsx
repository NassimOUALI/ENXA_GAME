import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { amSeeker, crossTraps, hsAbility, useHs } from './hideSeek'
import { inMenu } from './pause'
import { useRules } from './net'
import { useTravel } from './travel'

// Cache-cache in the 3D world: the teacher's torch, the piles of exam papers, and the F key.

const MAX_TRAPS = 40
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3(1, 1, 1)
const _ahead = new THREE.Vector3()

export function HideSeekWorld() {
  const on = useRules().hideSeek
  if (!on) return null
  return <HideSeekParts />
}

function HideSeekParts() {
  const { camera, scene } = useThree()
  const torch = useRef<THREE.SpotLight>(null)
  const papers = useRef<THREE.InstancedMesh>(null)
  const look = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f4f1e8', roughness: 0.95, emissive: '#2a2a22' }), [])

  // The torch's aim point lives in the scene, so it can follow where the camera looks
  useEffect(() => {
    const t = torch.current
    if (!t) return
    scene.add(t.target)
    return () => void scene.remove(t.target)
  }, [scene])

  // F: the Flair, or a pile of papers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyF' || e.repeat || inMenu()) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      hsAbility()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useFrame(() => {
    crossTraps()
    const s = useHs.getState()
    // The teacher's torch: from the camera, where it looks (only for the teacher, once the hunt is on)
    const t = torch.current
    if (t) {
      t.visible = amSeeker() && s.phase === 'seek'
      t.position.copy(camera.position)
      camera.getWorldDirection(_ahead)
      t.target.position.copy(camera.position).addScaledVector(_ahead, 20)
    }
    // The piles on this map
    const mesh = papers.current
    if (!mesh) return
    const map = useTravel.getState().map
    let n = 0
    for (const trap of s.traps) {
      if (trap.map !== map || n >= MAX_TRAPS) continue
      // a few sheets fanned out on the ground, under the student's feet
      for (let k = 0; k < 3 && n < MAX_TRAPS; k++) {
        const a = (trap.x * 13 + trap.z * 7 + k * 2.1) % (Math.PI * 2)
        _q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, a))
        _p.set(trap.x + Math.cos(a) * 0.35 * k, trap.y - 0.88 + k * 0.004, trap.z + Math.sin(a) * 0.35 * k)
        mesh.setMatrixAt(n++, _m.compose(_p, _q, _s))
      }
    }
    for (let i = n; i < mesh.count; i++) mesh.setMatrixAt(i, HIDDEN)
    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <>
      <spotLight ref={torch} color="#fff3d6" intensity={60} distance={40} angle={0.42} penumbra={0.5} decay={1.4} visible={false} />
      <instancedMesh ref={papers} args={[undefined, look, MAX_TRAPS]} frustumCulled={false}>
        <planeGeometry args={[0.42, 0.3]} />
      </instancedMesh>
    </>
  )
}
