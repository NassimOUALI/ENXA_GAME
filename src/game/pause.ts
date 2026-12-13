import { useComputer } from './computer'
import { useMenu } from './menu'
import { useNet } from './net'
import { useUi } from './ui'

// When a menu is open (shop, bag, a computer, the start menu) the student can't move or fight.
// Solo: the world waits too (enemies and what they throw hold still). Co-op: the others keep
// playing, but nobody can hurt a student who is in a menu. PvP: no shelter in the bag.

export const inMenu = () => !!useUi.getState().panel || useComputer.getState().active || useMenu.getState().open

/** Solo with a menu open: enemies and projectiles hold still */
export const worldPaused = () => useNet.getState().status !== 'online' && inMenu()

/** A student in a menu can't be hurt, except in PvP */
export const sheltered = () => {
  const net = useNet.getState()
  return inMenu() && !(net.status === 'online' && net.mode === 'pvp')
}
