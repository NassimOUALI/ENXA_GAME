import { useAnimations, useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import * as THREE from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { CHARACTERS, ONE_SHOT, type CharacterAction, type CharacterDef, type CharacterId } from './characters'

type Props = {
  id: CharacterId
  /** Current action, read every frame (a ref, so moving never re-renders React). */
  action: RefObject<CharacterAction>
  /** Shown while the model loads, or if its file is missing. */
  fallback?: ReactNode
  /** Per-material changes for this copy only, by material name (e.g. glowing eyes on enemies). */
  materials?: Record<string, { color?: string; emissive?: string; emissiveIntensity?: number }>
  /** Called every frame after the animation is applied: adjust bones here for gestures. */
  onFrame?: (model: THREE.Object3D, dt: number) => void
}

/**
 * A rigged, animated character from the CHARACTERS list. Feet at y = 0, facing +z.
 * Each instance gets its own copy of the skeleton, so the same model can appear many times.
 */
export function Character({ id, action, fallback = null, onFrame, materials }: Props) {
  return (
    <LoadBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <CharacterModel def={CHARACTERS[id]} action={action} onFrame={onFrame} materials={materials} />
      </Suspense>
    </LoadBoundary>
  )
}

function CharacterModel({ def, action, onFrame, materials }: { def: CharacterDef; action: RefObject<CharacterAction>; onFrame?: Props['onFrame']; materials?: Props['materials'] }) {
  const { scene, animations } = useGLTF(def.url)
  const root = useRef<THREE.Group>(null)

  // Own copy of the model, scaled to the wanted height with the feet on y = 0
  const model = useMemo(() => {
    const copy = clone(scene)
    copy.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true
        o.receiveShadow = true
        o.frustumCulled = false // skinned meshes move outside their bind-pose bounds
        if (materials) {
          const mesh = o as THREE.Mesh
          const change = (m: THREE.Material) => {
            const c = materials[m.name]
            if (!c) return m
            const copy = (m as THREE.MeshStandardMaterial).clone()
            if (c.color) copy.color.set(c.color)
            if (c.emissive) copy.emissive.set(c.emissive)
            if (c.emissiveIntensity !== undefined) copy.emissiveIntensity = c.emissiveIntensity
            return copy
          }
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map(change) : change(mesh.material)
        }
      }
    })
    // Measure the skinned vertices as drawn (the rig's own scales, e.g. centimetre FBX exports, are then accounted for)
    copy.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(copy, true)
    const scale = def.height / (box.max.y - box.min.y || 1)
    if (import.meta.env.DEV) console.info('[Character]', def.url, 'raw height', (box.max.y - box.min.y).toFixed(3), 'scale', scale.toFixed(5))
    copy.scale.setScalar(scale)
    copy.position.y = -box.min.y * scale
    return copy
    // eslint-disable-next-line react-hooks/exhaustive-deps -- materials are fixed per instance
  }, [scene, def.height])

  const { actions } = useAnimations(animations, root)

  // Action name -> clip name in this model
  const clipFor = useMemo(() => {
    const names = animations.map((a) => a.name)
    const short = (n: string) => n.split('|').pop()!.toLowerCase()
    const find = (wanted: string[]) => {
      for (const w of wanted) {
        const exact = names.find((n) => short(n) === w)
        if (exact) return exact
      }
      for (const w of wanted) {
        const partial = names.find((n) => short(n).includes(w))
        if (partial) return partial
      }
      return undefined
    }
    const map = {} as Record<CharacterAction, string | undefined>
    for (const a of Object.keys(def.clips) as CharacterAction[]) map[a] = find(def.clips[a])
    if (import.meta.env.DEV) console.info('[Character]', def.url, 'clips:', names, 'using:', map)
    return map
  }, [animations, def])

  const playing = useRef<THREE.AnimationAction | null>(null)
  useEffect(() => () => {
    playing.current?.stop()
  }, [])

  useFrame((_, dt) => {
    const wanted = action.current ?? 'idle'
    const name = clipFor[wanted] ?? clipFor.idle
    const next = name ? actions[name] : null
    onFrame?.(model, dt)
    if (!next || next === playing.current) return
    const once = ONE_SHOT.includes(wanted)
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity)
    next.clampWhenFinished = once
    next.reset().setEffectiveWeight(1).fadeIn(once ? 0.08 : 0.2).play()
    playing.current?.fadeOut(0.2)
    playing.current = next
  })

  return (
    <group ref={root}>
      <primitive object={model} />
    </group>
  )
}

/** Shows the fallback instead of crashing the scene when a model file is missing or broken. */
class LoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.warn('[Character] model failed to load, showing the placeholder:', error)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
