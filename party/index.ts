import { DurableObject } from 'cloudflare:workers'
import { routePartykitRequest, Server, type Connection, type ConnectionContext, type WSMessage } from 'partyserver'
import { DEFAULT_MODE, isModeId, MODES, type GameMode, type ModeId } from '../shared/modes'
import { admin } from './admin'
import { Stats } from './stats'
import { STATS_LIMITS, STATS_PATH } from '../shared/telemetry'
import { HIDE_SEEK, type HideSeekEnd, type HideSeekPhase } from '../shared/hideSeek'
import { CLOSE_CODES, LOOKS, MAP_ORDER, PROTOCOL, ROOM_CODE, ROOM_GRACE_MS, ROOM_NAME_MAX, type Refusal, type RoomCheck, type RoomInfo, type RoomState, type Visibility } from '../shared/protocol'

// The co-op relay, on Cloudflare (PartyServer: one Durable Object per room). It runs no game logic:
// it passes messages between the players of a room and keeps track of who is the host (the first
// player in; the next one takes over if they leave). The host's game runs the enemies and the waves.
//
// Messages are JSON objects with a type `t`. The server adds `from` (the sender's id). A message
// with `to` goes to that player only; any other message goes to everyone else in the room.
//
// Safety rules enforced here, so a modified client can't take over a room:
// - player ids are made by the server (never the one the client asks for), so nobody can pose as
//   someone else, and `from` is always overwritten;
// - only known message types pass, and only the host may send what the host decides (enemies,
//   damage to players, K.O. rewards, alerts); a hit can only go to the host;
// - names are cleaned (length, control characters), shirt colours checked;
// - each player is rate-limited and size-limited; a flooding connection is closed;
// - only 4-letter room codes, and only the game's own pages (and local testing) may connect.
//
// Creating and joining are different things (?intent=create|join on the socket URL):
// - create picks the mode (shared/modes.ts), public or private, and a name; a code already in use
//   answers 'taken' (the game picks another);
// - join never makes a room: a wrong code or an old link answers 'missing'. A full room answers
//   'full', and a room whose mode can't be joined once started (PvP) answers 'started', except for
//   a player who was already in it (their seat token);
// - a room outlives its last player by 60 s (ROOM_GRACE_MS), so a reload or a blip doesn't lose it.
// A socket without an intent is an older game: it keeps the old create-or-join for now.
//
// Each mode's rules come from shared/modes.ts: its player limit, whether players may hit each other.
// In PvP the attacker's game decides its own hits, so the server checks each one (pvpHitOk), and it
// alone decides who gets the credit for a K.O. (the last player who really hit the victim).
//
// The Lobby (one Durable Object named "main") lists the public rooms for the menu. Rooms tell it
// about themselves through the binding, never through the public URL; it forgets a room it hasn't
// heard from in 90 s. GET /lobby/rooms lists them, GET /lobby/rooms/<code> checks one room.
//
// Stats (party/stats.ts, one Durable Object named "main") takes the games' anonymous events at
// POST /stats/events, for the owner's dashboard at /admin (party/admin.ts, behind a password).

const MAX_BYTES = 8_000
const NAME_MAX = 16
/** Messages a second each player may send (a host sends ~30), and the burst allowed above it */
const RATE = 50
const BURST = 100
/** Close a connection that keeps flooding: this many messages dropped in a row */
const ABUSE_LIMIT = 300

/** Anyone may send these */
const PLAYER_TYPES = new Set(['hello', 's', 'hit', 'pvp', 'kill', 'team', 'catch', 'trap'])
/** Only the host may send these */
const HOST_TYPES = new Set(['e', 'hurt', 'ko', 'alert', 'pvp-score', 'shot', 'start', 'vis', 'shuffle', 'hs-again'])
/** Handled here, never relayed as sent */
const SERVER_TYPES = new Set(['start', 'vis', 'shuffle', 'hs-again'])

// PvP limits (the game's own PvP damage curve tops out well below the cap)
const PVP_MAX_DAMAGE = 60
/** Attacker and victim must be this close (m), going by their last sent positions */
const PVP_MAX_REACH = 6
/** At most this many PvP hits per attacker per second */
const PVP_MAX_RATE = 6
/** A K.O. counts for the last player who hit the victim within this many ms */
const PVP_CREDIT_MS = 8000
/** One K.O. per player per this many ms at most (they respawn protected for 2.5 s) */
const PVP_KILL_GAP_MS = 2000
const MAPS = new Set<string>(MAP_ORDER)

// Lobby reports: at most one every 2 s, a heartbeat every 30 s; the lobby forgets a room after 90 s
const REPORT_GAP_MS = 2000
const HEARTBEAT_MS = 30_000
const LOBBY_FORGET_MS = 90_000
const LOBBY_LIST_MAX = 50
/** Seat tokens kept per room (players who were in it may come back into a started game) */
const SEATS_MAX = 16

const ALLOWED_ORIGINS = [/^https:\/\/nassimouali\.github\.io$/, /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/]

/** Cache-cache, kept by seat (a reload gets a new player id but keeps its seat) */
type HideSeek = {
  phase: HideSeekPhase
  round: number
  /** The seats in the order they take the teacher's turn (one round each) */
  order: string[]
  seeker: string | null
  /** When the phase ends (Date.now() ms) */
  endsAt: number
  caught: Set<string>
  traps: Map<string, number>
  scores: Record<string, number>
  reason: HideSeekEnd | null
}

type Env = { CoopRoom: DurableObjectNamespace<CoopRoom>; Lobby: DurableObjectNamespace<Lobby>; Stats: DurableObjectNamespace<Stats>; ADMIN_TOKEN?: string }
export { Stats }
type Player = {
  conn: Connection
  /** Their seat token (keeps their team across a reload) */
  seat: string
  profile: { name: string; look: number } | null
  tokens: number
  refilledAt: number
  dropped: number
  /** Last position they sent (PvP reach check) */
  pose: { x: number; y: number; z: number; map: string } | null
  /** Times of their recent PvP hits (rate limit) */
  hitTimes: number[]
  /** Who hit them last in PvP, and when (K.O. credit) */
  lastHitBy: { id: string; at: number } | null
  lastKillAt: number
}
/** What a room remembers (kept in storage too, so it survives the 60 s after its last player) */
type Meta = { mode: ModeId; vis: Visibility; name: string; state: RoomState; createdAt: number; seats: string[]; teams?: Record<string, number> }

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g
function cleanText(raw: unknown, max: number) {
  return typeof raw === 'string' ? raw.replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, max) : ''
}
function cleanName(raw: unknown) {
  return cleanText(raw, NAME_MAX) || 'Étudiant'
}
const token = (raw: unknown) => (typeof raw === 'string' && /^[0-9a-f-]{36}$/.test(raw) ? raw : null)

export class CoopRoom extends Server<Env> {
  /** Stay awake while players are in: the room lives in memory */
  static options = { hibernate: false }

  /** Server-made player id -> player, in the order they joined: the first one is the host */
  players = new Map<string, Player>()
  /** Connection -> player id */
  ids = new WeakMap<Connection, string>()
  /** The room itself; null while no room exists at this code */
  meta: Meta | null = null
  loaded = false
  /** Read from the host's messages, for the lobby */
  wave = 0
  map: string = 'campus'
  heartbeat: ReturnType<typeof setInterval> | null = null
  reportTimer: ReturnType<typeof setTimeout> | null = null
  reportedAt = 0
  hs: HideSeek | null = null
  hsTimer: ReturnType<typeof setTimeout> | null = null

  get host() {
    return this.players.keys().next().value ?? null
  }
  get rules(): GameMode {
    return MODES[this.meta?.mode ?? DEFAULT_MODE]
  }

  async load() {
    if (this.loaded) return
    this.loaded = true
    this.meta = (await this.ctx.storage.get<Meta>('meta')) ?? null
  }
  async onStart() {
    await this.load()
  }
  save() {
    if (this.meta) void this.ctx.storage.put('meta', this.meta)
  }

  /** For the check before joining by code (called by the worker, through the binding) */
  async peek(): Promise<RoomCheck> {
    await this.load()
    if (!this.meta) return { exists: false }
    return { exists: true, mode: this.meta.mode, full: this.players.size >= this.rules.maxPlayers, started: this.started() }
  }

  /** Started and closed to newcomers (a mode that can't be joined mid-game) */
  started() {
    return !!this.meta && this.meta.state === 'playing' && !this.rules.joinMidGame
  }

  refuse(conn: Connection, why: Refusal) {
    conn.send(JSON.stringify({ t: why }))
    conn.close(CLOSE_CODES[why], why)
  }

  async onConnect(conn: Connection, ctx: ConnectionContext) {
    // Loaded in onStart already; only wait if not (no gap for messages to slip through)
    if (!this.loaded) await this.load()
    const q = new URL(ctx.request.url).searchParams
    const intent = q.get('intent')
    const seat = token(q.get('seat'))
    if (intent !== null && q.get('v') !== String(PROTOCOL)) return this.refuse(conn, 'outdated')

    if (intent === 'create') {
      if (this.meta) return this.refuse(conn, 'taken')
      const mode = q.get('mode') ?? DEFAULT_MODE
      if (!isModeId(mode)) return this.refuse(conn, 'badmode')
      this.open(mode, q.get('vis') === 'private' ? 'private' : 'public', cleanText(q.get('name'), ROOM_NAME_MAX))
    } else if (intent === 'join') {
      if (!this.meta) return this.refuse(conn, 'missing')
      if (this.started() && !(seat && this.meta.seats.includes(seat))) return this.refuse(conn, 'started')
    } else if (intent === null) {
      // An older game: create-or-join, the first one in picks the mode
      // (no waiting room: it doesn't know about one)
      if (!this.meta) this.open(q.get('mode') === 'pvp' ? 'pvp' : 'coop', 'private', '', true)
    } else return this.refuse(conn, 'missing')

    const meta = this.meta!
    if (this.players.size >= this.rules.maxPlayers) return this.refuse(conn, 'full')
    // Someone is in: the room no longer closes on its own
    void this.ctx.storage.deleteAlarm()
    if (!this.heartbeat) this.heartbeat = setInterval(() => this.report(true), HEARTBEAT_MS)

    const id = crypto.randomUUID()
    // Their seat: lets them back into a started game after a reload
    const mySeat = seat && meta.seats.includes(seat) ? seat : crypto.randomUUID()
    if (!meta.seats.includes(mySeat)) {
      meta.seats = [...meta.seats, mySeat].slice(-SEATS_MAX)
      this.save()
    }
    this.ids.set(conn, id)
    this.players.set(id, { conn, seat: mySeat, profile: null, tokens: BURST, refilledAt: Date.now(), dropped: 0, pose: null, hitTimes: [], lastHitBy: null, lastKillAt: 0 })
    const profiles: Record<string, unknown> = {}
    for (const [pid, p] of this.players) if (pid !== id && p.profile) profiles[pid] = p.profile
    conn.send(JSON.stringify({ t: 'welcome', id, host: this.host, mode: meta.mode, profiles, room: this.roomView(), seat: mySeat }))
    if (this.rules.teams) this.placeInTeam(mySeat)
    // Back in after a reload: where the round is
    if (this.hs) conn.send(JSON.stringify(this.hsView()))
    this.report()
  }

  open(mode: ModeId, vis: Visibility, name: string, legacy = false) {
    this.meta = { mode, vis, name, state: MODES[mode].joinMidGame || legacy ? 'playing' : 'waiting', createdAt: Date.now(), seats: [] }
    this.wave = 0
    this.map = 'campus'
    this.save()
  }

  /** What the players see of the room (badge, waiting room) */
  roomView() {
    const m = this.meta!
    return { name: m.name, vis: m.vis, state: m.state }
  }
  /** Tell everyone in the room (and the lobby) that the room changed */
  roomChanged() {
    this.save()
    const out = JSON.stringify({ t: 'room', ...this.roomView() })
    for (const p of this.players.values()) p.conn.send(out)
    this.report()
  }

  onMessage(conn: Connection, raw: WSMessage) {
    const id = this.ids.get(conn)
    const me = id ? this.players.get(id) : undefined
    if (!id || !me || !this.meta) return

    // Rate limit: a token bucket per player
    const now = Date.now()
    me.tokens = Math.min(BURST, me.tokens + ((now - me.refilledAt) / 1000) * RATE)
    me.refilledAt = now
    if (me.tokens < 1 || typeof raw !== 'string' || raw.length > MAX_BYTES) {
      if (++me.dropped > ABUSE_LIMIT) conn.close(4008, 'too many messages')
      return
    }
    me.tokens -= 1
    me.dropped = 0

    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.t !== 'string') return
    const isHost = id === this.host
    if (!PLAYER_TYPES.has(msg.t) && !(isHost && HOST_TYPES.has(msg.t))) return
    if (SERVER_TYPES.has(msg.t)) return this.hostCommand(msg)
    msg.from = id

    if (msg.t === 'hello') {
      const look = Number((msg.profile as { look?: unknown } | undefined)?.look)
      me.profile = { name: cleanName((msg.profile as { name?: unknown } | undefined)?.name), look: Number.isInteger(look) && look >= 0 && look < LOOKS ? look : 0 }
      msg = { t: 'hello', from: id, profile: me.profile }
      // A room made without a name is named after its host
      if (isHost && !this.meta.name) {
        this.meta.name = cleanText(`Partie de ${me.profile.name}`, ROOM_NAME_MAX)
        this.roomChanged()
      } else this.report()
    }
    // The host's enemy updates carry the wave and the map: the lobby shows them
    if (msg.t === 'e' && Array.isArray(msg.w)) {
      const wave = Number(msg.w[0])
      const map = MAP_ORDER[Number(msg.w[4])]
      if (Number.isInteger(wave) && wave >= 0 && wave < 10_000 && (wave !== this.wave || (map && map !== this.map))) {
        this.wave = wave
        if (map) this.map = map
        this.report()
      }
    }
    // A hit always goes to the host (and the host can't hit its own enemies through the server)
    if (msg.t === 'hit') {
      if (isHost) return
      msg.to = this.host
    }
    // Where each player is, for the PvP reach check (only real numbers and known maps)
    if (msg.t === 's' && Array.isArray(msg.p) && msg.p.length === 3 && msg.p.every((c) => typeof c === 'number' && Number.isFinite(c)) && typeof msg.m === 'string' && MAPS.has(msg.m)) {
      const [x, y, z] = msg.p as number[]
      me.pose = { x, y, z, map: msg.m }
      if (isHost && !this.rules.waves && msg.m !== this.map) {
        this.map = msg.m
        this.report()
      }
    }
    if (msg.t === 'team') return this.switchTeam(id, msg.team)
    if (msg.t === 'catch') return this.hsCatch(id, me, msg.to)
    if (msg.t === 'trap') {
      if (!this.hsTrapOk(me, msg)) return
      msg = { t: 'trap', from: id, p: msg.p, k: msg.k, m: msg.m }
    }
    if (msg.t === 'pvp' && !this.pvpHitOk(id, me, msg)) return
    if (msg.t === 'kill') {
      // Only where players may hit each other, not too often, and the credit is ours to give:
      // whoever really hit them last
      if (!this.rules.pvpHits || now - me.lastKillAt < PVP_KILL_GAP_MS) return
      me.lastKillAt = now
      const by = me.lastHitBy && now - me.lastHitBy.at < PVP_CREDIT_MS && this.players.has(me.lastHitBy.id) ? me.lastHitBy.id : null
      me.lastHitBy = null
      msg = { t: 'kill', from: id, killer: by }
      // The victim hears who got them too
      conn.send(JSON.stringify(msg))
    }

    const out = JSON.stringify(msg)
    if (msg.to !== undefined) {
      if (typeof msg.to !== 'string' || msg.to === id) return
      this.players.get(msg.to)?.conn.send(out)
    } else {
      for (const [pid, p] of this.players) if (pid !== id) p.conn.send(out)
    }
  }

  // ---- Teams (modes with `teams`): kept by seat, so a reload keeps your team ----
  teamOf(id: string) {
    const p = this.players.get(id)
    return p ? (this.meta?.teams?.[p.seat] ?? 0) : 0
  }
  /** How many players are in each team right now */
  teamSizes(except?: string) {
    const sizes = Array.from({ length: this.rules.teams }, () => 0)
    for (const pid of this.players.keys()) if (pid !== except) sizes[this.teamOf(pid)]++
    return sizes
  }
  /** A newcomer goes to the smaller team (a returning seat keeps its own) */
  placeInTeam(seat: string) {
    const meta = this.meta!
    meta.teams ??= {}
    if (meta.teams[seat] === undefined) {
      const sizes = this.teamSizes([...this.players].find(([, p]) => p.seat === seat)?.[0])
      meta.teams[seat] = sizes.indexOf(Math.min(...sizes))
    }
    this.teamsChanged()
  }
  /** Everyone hears who is in which team (by player id) */
  teamsChanged() {
    this.save()
    const teams: Record<string, number> = {}
    for (const pid of this.players.keys()) teams[pid] = this.teamOf(pid)
    const out = JSON.stringify({ t: 'teams', teams })
    for (const p of this.players.values()) p.conn.send(out)
  }
  /** A player picks a team in the waiting room (if it has room: half the players at most) */
  switchTeam(id: string, team: unknown) {
    const meta = this.meta!
    const me = this.players.get(id)
    if (!me || !this.rules.teams || meta.state !== 'waiting' || typeof team !== 'number' || !Number.isInteger(team) || team < 0 || team >= this.rules.teams) return
    if (this.teamSizes(id)[team] >= Math.ceil(this.rules.maxPlayers / this.rules.teams)) return
    meta.teams = { ...meta.teams, [me.seat]: team }
    this.teamsChanged()
  }

  /** The host starts the game (waiting room), or makes the room public or private, or mixes the teams */
  hostCommand(msg: Record<string, unknown>) {
    const meta = this.meta!
    if (msg.t === 'start') {
      if (meta.state !== 'waiting' || this.players.size < this.rules.minPlayers) return
      // Options for future modes (rounds, time limit, teams): passed on as they are, size-limited above
      const opts = msg.opts && typeof msg.opts === 'object' && !Array.isArray(msg.opts) ? msg.opts : {}
      meta.state = 'playing'
      const out = JSON.stringify({ t: 'start', from: this.host, opts })
      for (const p of this.players.values()) p.conn.send(out)
      this.roomChanged()
      if (this.rules.hideSeek) this.hsBegin()
    } else if (msg.t === 'hs-again') {
      // The last round is over: the host starts a new set of rounds
      if (this.rules.hideSeek && this.hs?.phase === 'over' && this.players.size >= this.rules.minPlayers) this.hsBegin()
    } else if (msg.t === 'shuffle' && this.rules.teams && meta.state === 'waiting') {
      // everyone in a random order, dealt into the teams in turn
      const ids = [...this.players.keys()].sort(() => Math.random() - 0.5)
      const teams: Record<string, number> = {}
      ids.forEach((pid, i) => (teams[this.players.get(pid)!.seat] = i % this.rules.teams))
      meta.teams = teams
      this.teamsChanged()
    } else if (msg.t === 'vis' && (msg.vis === 'public' || msg.vis === 'private') && msg.vis !== meta.vis) {
      meta.vis = msg.vis
      this.roomChanged()
    }
  }

  /** A PvP hit goes through only where players may hit each other, at a believable damage, rate and distance */
  pvpHitOk(from: string, attacker: Player, msg: Record<string, unknown>) {
    if (!this.rules.pvpHits || this.meta?.state !== 'playing' || typeof msg.to !== 'string' || msg.to === from) return false
    const victim = this.players.get(msg.to)
    const d = msg.d
    if (!victim || typeof d !== 'number' || !Number.isFinite(d) || d <= 0) return false
    // no hits on your own team (unless the mode says so)
    if (this.rules.teams && !this.rules.friendlyFire && this.teamOf(from) === this.teamOf(msg.to)) return false
    msg.d = Math.min(d, PVP_MAX_DAMAGE)
    msg.kn = typeof msg.kn === 'number' && Number.isFinite(msg.kn) ? Math.max(0, Math.min(msg.kn, 14)) : 4
    const a = attacker.pose
    const b = victim.pose
    if (!a || !b || a.map !== b.map || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > PVP_MAX_REACH) return false
    const now = Date.now()
    attacker.hitTimes = attacker.hitTimes.filter((t) => now - t < 1000)
    if (attacker.hitTimes.length >= PVP_MAX_RATE) return false
    attacker.hitTimes.push(now)
    victim.lastHitBy = { id: from, at: now }
    return true
  }

  onClose(conn: Connection) {
    this.leave(conn)
  }

  onError(conn: Connection) {
    this.leave(conn)
  }

  leave(conn: Connection) {
    const id = this.ids.get(conn)
    if (!id || !this.players.has(id)) return
    const wasHost = id === this.host
    this.players.delete(id)
    this.ids.delete(conn)
    const out = JSON.stringify({ t: 'leave', id, host: this.host, hostChanged: wasHost })
    for (const p of this.players.values()) p.conn.send(out)
    this.hsLeft()
    // The last one out: the room waits a minute for someone to come back, then closes
    if (this.players.size === 0) void this.ctx.storage.setAlarm(Date.now() + ROOM_GRACE_MS)
    this.report()
  }

  // ---- Cache-cache: the server runs the rounds, so nobody's game can skip or stretch them ----
  seatOf(id: string) {
    return this.players.get(id)?.seat ?? null
  }
  idOf(seat: string | null) {
    if (!seat) return null
    for (const [pid, p] of this.players) if (p.seat === seat) return pid
    return null
  }
  /** Students still in the room and not caught yet */
  hsHiding() {
    const hs = this.hs!
    return [...this.players.values()].filter((p) => p.seat !== hs.seeker && !hs.caught.has(p.seat))
  }
  hsView() {
    const hs = this.hs!
    const scores: Record<string, number> = {}
    for (const [pid, p] of this.players) scores[pid] = hs.scores[p.seat] ?? 0
    return {
      t: 'hs',
      phase: hs.phase,
      round: hs.round,
      rounds: hs.order.length,
      seeker: this.idOf(hs.seeker),
      left: Math.max(0, hs.endsAt - Date.now()),
      caught: [...hs.caught].map((s) => this.idOf(s)).filter(Boolean),
      scores,
      reason: hs.reason,
    }
  }
  hsSend() {
    const out = JSON.stringify(this.hsView())
    for (const p of this.players.values()) p.conn.send(out)
  }
  hsAfter(ms: number, next: () => void) {
    if (this.hsTimer) clearTimeout(this.hsTimer)
    this.hsTimer = setTimeout(() => {
      this.hsTimer = null
      next()
    }, ms)
  }
  /** A new set of rounds: everyone is the teacher once, in a random order */
  hsBegin() {
    const order = [...this.players.values()].map((p) => p.seat).sort(() => Math.random() - 0.5)
    this.hs = { phase: 'hide', round: 0, order, seeker: null, endsAt: 0, caught: new Set(), traps: new Map(), scores: {}, reason: null }
    this.hsRound()
  }
  hsRound() {
    const hs = this.hs!
    // the next teacher still in the room (someone who left loses their turn)
    let seeker: string | null = null
    while (hs.round < hs.order.length && !seeker) {
      const seat = hs.order[hs.round++]
      if (this.idOf(seat)) seeker = seat
    }
    if (!seeker || this.players.size < this.rules.minPlayers) return this.hsOver()
    Object.assign(hs, { phase: 'hide', seeker, caught: new Set(), traps: new Map(), reason: null, endsAt: Date.now() + HIDE_SEEK.hideMs })
    this.hsSend()
    this.hsAfter(HIDE_SEEK.hideMs, () => {
      Object.assign(hs, { phase: 'seek', endsAt: Date.now() + HIDE_SEEK.seekMs })
      this.hsSend()
      this.hsAfter(HIDE_SEEK.seekMs, () => this.hsEnd('time'))
    })
  }
  hsEnd(reason: HideSeekEnd) {
    const hs = this.hs
    if (!hs || (hs.phase !== 'hide' && hs.phase !== 'seek')) return
    if (reason !== 'left') {
      for (const p of this.hsHiding()) hs.scores[p.seat] = (hs.scores[p.seat] ?? 0) + HIDE_SEEK.survivePoints
      if (reason === 'all' && hs.seeker) hs.scores[hs.seeker] = (hs.scores[hs.seeker] ?? 0) + HIDE_SEEK.allCaughtBonus
    }
    Object.assign(hs, { phase: 'end', reason, endsAt: Date.now() + HIDE_SEEK.resultMs })
    this.hsSend()
    this.hsAfter(HIDE_SEEK.resultMs, () => this.hsRound())
  }
  hsOver() {
    const hs = this.hs!
    if (this.hsTimer) clearTimeout(this.hsTimer)
    this.hsTimer = null
    Object.assign(hs, { phase: 'over', seeker: null, endsAt: Date.now() })
    this.hsSend()
  }
  /** The teacher says they caught someone: only in the hunt, close enough by both last positions */
  hsCatch(from: string, me: Player, to: unknown) {
    const hs = this.hs
    if (!hs || hs.phase !== 'seek' || me.seat !== hs.seeker || typeof to !== 'string' || to === from) return
    const victim = this.players.get(to)
    if (!victim || hs.caught.has(victim.seat)) return
    const a = me.pose
    const b = victim.pose
    if (!a || !b || a.map !== b.map || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > HIDE_SEEK.catchReach) return
    hs.caught.add(victim.seat)
    hs.scores[me.seat] = (hs.scores[me.seat] ?? 0) + HIDE_SEEK.catchPoints
    if (this.hsHiding().length === 0) this.hsEnd('all')
    else this.hsSend()
  }
  /** A student drops a pile of papers: a few per round, where they are */
  hsTrapOk(me: Player, msg: Record<string, unknown>) {
    const hs = this.hs
    if (!hs || (hs.phase !== 'hide' && hs.phase !== 'seek') || me.seat === hs.seeker || hs.caught.has(me.seat)) return false
    const p = msg.p
    if (!Array.isArray(p) || p.length !== 3 || !p.every((c) => typeof c === 'number' && Number.isFinite(c)) || !me.pose) return false
    if (Math.hypot(p[0] - me.pose.x, p[1] - me.pose.y, p[2] - me.pose.z) > HIDE_SEEK.trapReach) return false
    if (typeof msg.k !== 'number' || !Number.isInteger(msg.k) || msg.k < 0 || msg.k > 1e9) return false
    if (typeof msg.m !== 'number' || MAP_ORDER[msg.m] !== me.pose.map) return false
    const used = hs.traps.get(me.seat) ?? 0
    if (used >= HIDE_SEEK.trapsPerRound) return false
    hs.traps.set(me.seat, used + 1)
    return true
  }
  /** Someone left: a teacher gone ends the round; the last hider gone too; too few players ends the set */
  hsLeft() {
    const hs = this.hs
    if (!hs || hs.phase === 'over') return
    if (this.players.size < this.rules.minPlayers) return this.hsOver()
    if (hs.phase !== 'hide' && hs.phase !== 'seek') return
    if (!this.idOf(hs.seeker)) this.hsEnd('left')
    else if (this.hsHiding().length === 0) this.hsEnd('all')
    else this.hsSend()
  }

  async onAlarm() {
    await this.load()
    if (this.players.size > 0 || !this.meta) return
    this.meta = null
    this.hs = null
    if (this.hsTimer) clearTimeout(this.hsTimer)
    this.hsTimer = null
    await this.ctx.storage.deleteAll()
    if (this.heartbeat) clearInterval(this.heartbeat)
    this.heartbeat = null
    if (this.reportTimer) clearTimeout(this.reportTimer)
    this.reportTimer = null
    this.ctx.waitUntil(this.lobby().remove(this.name).catch(() => {}))
  }

  lobby() {
    return this.env.Lobby.get(this.env.Lobby.idFromName('main'))
  }

  /** Tell the lobby about this room: at most once every 2 s (now, if `now`) */
  report(now = false) {
    if (this.reportTimer) {
      if (!now) return
      clearTimeout(this.reportTimer)
      this.reportTimer = null
    }
    const wait = now ? 0 : Math.max(0, this.reportedAt + REPORT_GAP_MS - Date.now())
    const go = () => {
      this.reportTimer = null
      this.reportedAt = Date.now()
      const info = this.info()
      if (info) this.ctx.waitUntil(this.lobby().update(info, this.meta!.vis).catch(() => {}))
    }
    if (wait === 0) go()
    else this.reportTimer = setTimeout(go, wait)
  }

  info(): RoomInfo | null {
    const m = this.meta
    if (!m) return null
    const host = this.host ? this.players.get(this.host)?.profile?.name : undefined
    const full = this.players.size >= this.rules.maxPlayers
    const started = this.started()
    return {
      code: this.name,
      name: m.name || 'Partie',
      mode: m.mode,
      players: this.players.size,
      max: this.rules.maxPlayers,
      hostName: host ?? '',
      state: m.state,
      wave: this.wave,
      map: this.map,
      joinable: !full && !started,
      why: full ? 'full' : started ? 'started' : null,
      createdAt: m.createdAt,
    }
  }
}

/** The list of public rooms, in memory. Only rooms call update/remove, through the binding. */
export class Lobby extends DurableObject<Env> {
  rooms = new Map<string, { info: RoomInfo; vis: Visibility; seen: number }>()

  update(info: RoomInfo, vis: Visibility) {
    if (!ROOM_CODE.test(info.code)) return
    this.rooms.set(info.code, { info, vis, seen: Date.now() })
  }
  remove(code: string) {
    this.rooms.delete(code)
  }
  list(): RoomInfo[] {
    const now = Date.now()
    for (const [code, r] of this.rooms) if (now - r.seen > LOBBY_FORGET_MS) this.rooms.delete(code)
    return [...this.rooms.values()]
      .filter((r) => r.vis === 'public' && r.info.players > 0)
      .map((r) => r.info)
      .sort((a, b) => Number(b.joinable) - Number(a.joinable) || b.players - a.players || b.createdAt - a.createdAt)
      .slice(0, LOBBY_LIST_MAX)
  }
  /** Every room it knows about, private ones too (the owner's dashboard only, never the public URL) */
  all(): (RoomInfo & { vis: Visibility })[] {
    this.list()
    return [...this.rooms.values()].map((r) => ({ ...r.info, vis: r.vis }))
  }
}

function originOk(req: Request) {
  // Browsers always say which page is asking: only the game's own pages may
  const origin = req.headers.get('Origin')
  return !origin || ALLOWED_ORIGINS.some((re) => re.test(origin))
}
function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': req.headers.get('Origin') ?? '*', Vary: 'Origin' },
  })
}

// Rooms live at /parties/coop-room/<code>; the lobby at /lobby/rooms; the game is served by GitHub Pages
export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/lobby/')) {
      if (!originOk(request)) return new Response('Origin not allowed', { status: 403 })
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': request.headers.get('Origin') ?? '*', 'Access-Control-Allow-Methods': 'GET' } })
      if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 })
      if (url.pathname === '/lobby/rooms') return json(request, { rooms: await env.Lobby.get(env.Lobby.idFromName('main')).list() })
      const m = /^\/lobby\/rooms\/([a-zA-Z]{4})$/.exec(url.pathname)
      if (m) return json(request, await env.CoopRoom.get(env.CoopRoom.idFromName(m[1].toLowerCase())).peek())
      return new Response('Not found', { status: 404 })
    }
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return admin(request, env)
    if (url.pathname === STATS_PATH) {
      // Only the game's own pages (a browser always sends Origin with a beacon); a body of 16 KB at most
      const origin = request.headers.get('Origin')
      const cors = { 'Access-Control-Allow-Origin': origin ?? '*', Vary: 'Origin' }
      if (!origin || !originOk(request)) return new Response('Origin not allowed', { status: 403 })
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } })
      if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
      if (Number(request.headers.get('Content-Length') ?? 0) > STATS_LIMITS.bodyBytes) return new Response('Too large', { status: 413, headers: cors })
      const body = await request.text()
      const result = await env.Stats.get(env.Stats.idFromName('main')).ingest(body)
      return new Response(null, { status: result === 'ok' ? 204 : result === 'busy' ? 429 : 400, headers: cors })
    }
    const response = await routePartykitRequest(request, env, {
      cors: true,
      onBeforeConnect: (req, lobby) => {
        if (!ROOM_CODE.test(lobby.name)) return new Response('Bad room code', { status: 400 })
        if (!originOk(req)) return new Response('Origin not allowed', { status: 403 })
      },
    })
    return response ?? new Response('ENXA co-op server', { status: 404 })
  },
}
