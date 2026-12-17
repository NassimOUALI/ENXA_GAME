// The game modes, shared by the game (src/) and the server (party/). Adding a mode means adding one
// entry here: the menu builds its cards and filters from this list, the server takes its checks from
// it, and the game reads only the rules below, never the mode's id.

export type ModeRules = {
  /** Enemies come in waves (the host's game runs them) */
  waves: boolean
  /** Players can hit each other (the server checks each hit) */
  pvpHits: boolean
  /** A downed player can be revived by a teammate */
  revive: boolean
  /** Pick a perk after each wave */
  perks: boolean
  /** A student with a menu open can't be hurt */
  menusShelter: boolean
  /** 'down': you stay down until revived or the run ends; 'instant': straight back up elsewhere */
  respawn: 'down' | 'instant'
  /** The Cafeteria and the Imprimerie can be used (their counters and markers show) */
  shops: boolean
  /** K.O.s before a student is out until the run ends (0 = no limit: a cleared wave gets them back up) */
  lives: number
  /** Who comes in the waves: the usual Graded crowd, or only the teachers (one per wave, a little stronger each time) */
  waveSet: 'normal' | 'bosses'
  /** From wave 6, about 1 regular enemy in 10 is an elite (a modifier, a glow, more health and DH); never the teachers */
  elites: boolean
  /** The run is won after this wave (0 = endless); the record is then the fastest time */
  lastWave: number
  /** 0: everyone for themselves; 2: two teams (picked in the waiting room, checked by the server) */
  teams: number
  /** Teammates can hurt each other (only with teams) */
  friendlyFire: boolean
  /** PvP: K.O.s that win the round (a team's K.O.s add up); 0 = no rounds */
  scoreToWin: number
  /** Cache-cache: one player is the teacher and hunts the others, at night, in rounds (shared/hideSeek.ts) */
  hideSeek: boolean
}

export type GameMode = ModeRules & {
  id: string
  /** Shown in the menu (French) */
  label: string
  blurb: string
  minPlayers: number
  maxPlayers: number
  /** May people join after the game has started? If not, the room has a waiting room and a Lancer button */
  joinMidGame: boolean
}

export const MODES = {
  coop: {
    id: 'coop',
    label: 'Coop',
    blurb: 'Ensemble contre les vagues de « Graded ». Relevez-vous les uns les autres.',
    minPlayers: 1,
    maxPlayers: 4,
    joinMidGame: true,
    waves: true,
    pvpHits: false,
    revive: true,
    perks: true,
    menusShelter: true,
    respawn: 'down',
    shops: true,
    lives: 0,
    waveSet: 'normal',
    elites: true,
    lastWave: 0,
    teams: 0,
    friendlyFire: false,
    scoreToWin: 0,
    hideSeek: false,
  },
  examen: {
    id: 'examen',
    label: 'Examen final',
    blurb: 'Que des profs, l’un après l’autre, de plus en plus forts. Bats les 6 le plus vite possible.',
    minPlayers: 1,
    maxPlayers: 4,
    joinMidGame: false,
    waves: true,
    pvpHits: false,
    revive: true,
    perks: true,
    menusShelter: true,
    respawn: 'down',
    shops: true,
    lives: 0,
    waveSet: 'bosses',
    elites: false,
    lastWave: 6,
    teams: 0,
    friendlyFire: false,
    scoreToWin: 0,
    hideSeek: false,
  },
  survie: {
    id: 'survie',
    label: 'Survie',
    blurb: 'Une seule vie : pas de boutiques, pas de bonus, personne pour te relever. Jusqu’où irez-vous ?',
    minPlayers: 1,
    maxPlayers: 4,
    joinMidGame: false,
    waves: true,
    pvpHits: false,
    revive: false,
    perks: false,
    menusShelter: true,
    respawn: 'down',
    shops: false,
    lives: 1,
    waveSet: 'normal',
    elites: true,
    lastWave: 0,
    teams: 0,
    friendlyFire: false,
    scoreToWin: 0,
    hideSeek: false,
  },
  pvp: {
    id: 'pvp',
    label: 'PvP',
    blurb: 'Chacun pour soi : le premier à 10 K.O. gagne. Pas de vagues.',
    minPlayers: 2,
    maxPlayers: 4,
    joinMidGame: false,
    waves: false,
    pvpHits: true,
    revive: false,
    perks: false,
    menusShelter: false,
    respawn: 'instant',
    shops: true,
    lives: 0,
    waveSet: 'normal',
    elites: false,
    lastWave: 0,
    teams: 0,
    friendlyFire: true,
    scoreToWin: 10,
    hideSeek: false,
  },
  equipes: {
    id: 'equipes',
    label: 'PvP en équipes',
    blurb: 'Bleus contre Rouges : pas de coups entre coéquipiers, la première équipe à 15 K.O. gagne.',
    minPlayers: 2,
    maxPlayers: 4,
    joinMidGame: false,
    waves: false,
    pvpHits: true,
    revive: false,
    perks: false,
    menusShelter: false,
    respawn: 'instant',
    shops: true,
    lives: 0,
    waveSet: 'normal',
    elites: false,
    lastWave: 0,
    teams: 2,
    friendlyFire: false,
    scoreToWin: 15,
    hideSeek: false,
  },
  cache: {
    id: 'cache',
    label: 'Cache-cache',
    blurb: 'La nuit tombe sur le campus. Un joueur est le prof : 2 min 30 pour attraper tous les autres. Chacun son tour.',
    minPlayers: 2,
    maxPlayers: 4,
    joinMidGame: false,
    waves: false,
    pvpHits: false,
    revive: false,
    perks: false,
    menusShelter: false,
    respawn: 'instant',
    shops: false,
    lives: 0,
    waveSet: 'normal',
    elites: false,
    lastWave: 0,
    teams: 0,
    friendlyFire: false,
    scoreToWin: 0,
    hideSeek: true,
  },
} satisfies Record<string, GameMode>

export type ModeId = keyof typeof MODES
export const MODE_LIST: GameMode[] = Object.values(MODES)
/** Solo is co-op with one player and no server */
export const DEFAULT_MODE: ModeId = 'coop'

export function isModeId(v: unknown): v is ModeId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(MODES, v)
}
export function modeOf(id: unknown): GameMode | null {
  return isModeId(id) ? MODES[id] : null
}
