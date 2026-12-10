import { useTexture } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import mapUrl from '../../assets/ENSA_MAP.png'
import { Bikes } from './Bikes'
import { Cafeteria } from './Cafeteria'
import { Imprimerie } from './Imprimerie'
import { Lockers } from './Lockers'
import { CampusBuildings } from './CampusBuildings'
import { CURB_HEIGHT, MAP_SIZE, mapPixelToWorld } from './constants'
import { Entrance } from './Entrance'
import { FNorthEntrance } from './FNorthEntrance'
import { GenieMeca } from './GenieMeca'
import { Ground } from './Ground'
import { Lamps } from './Lamps'
import { MediathequeCorner, MediathequeEntrance } from './MediathequeEntrance'
import { Enemy } from './Enemy'
import { Parking } from './Parking'
import { Polo } from './Polo'
import { PrayerContainer } from './PrayerContainer'
import { Scooters } from './Scooter'
import { TravelZone } from './TravelZone'
import { BUILDING_DOORS, CAMPUS_AMPHI_MARKER, CAMPUS_LIBRARY_MARKER, TO_AMPHI, TO_LIBRARY } from './travel'
import { Vegetation } from './Vegetation'
import { Walls } from './Walls'

/** Satellite map at real scale as the base layer, with the modelled ground and parking on top. */
const GRADED_SPAWNS: [number, number][] = [
  [482, 760], // path between the two planters behind the gate
  [600, 780],
  [430, 702],
]

export function Campus() {
  const map = useTexture(mapUrl)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8

  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[MAP_SIZE.width / 2, 0.5, MAP_SIZE.depth / 2]} position={[0, -0.5, 0]} />
        <mesh rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[MAP_SIZE.width, MAP_SIZE.depth]} />
          <meshStandardMaterial map={map} roughness={1} />
        </mesh>
      </RigidBody>

      <Ground />
      <CampusBuildings />
      <MediathequeEntrance />
      <MediathequeCorner />
      <Cafeteria />
      <Lockers />
      <Imprimerie />
      <GenieMeca />
      <PrayerContainer />
      <FNorthEntrance />
      <Entrance />
      <Walls />
      <Parking />
      <Polo />
      <TravelZone position={CAMPUS_AMPHI_MARKER} to={TO_AMPHI} />
      {/* Tutorial fight: the first Graded students, just inside the gate */}
      {GRADED_SPAWNS.map((px, i) => {
        const [x, z] = mapPixelToWorld(...px)
        return <Enemy key={i} type="graded" spawn={[x, CURB_HEIGHT + 1.1, z]} />
      })}
      <Scooters />
      <Bikes />
      <Vegetation />
      <Lamps />

      <TravelZone position={CAMPUS_LIBRARY_MARKER} to={TO_LIBRARY} />
      {BUILDING_DOORS.map((d) => (
        <TravelZone key={d.id} position={d.outsideMarker} to={d.toBuilding} />
      ))}
    </>
  )
}
