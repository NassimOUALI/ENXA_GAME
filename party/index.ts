import { routePartykitRequest, Server, type Connection, type ConnectionContext, type WSMessage } from 'partyserver'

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
// Rooms are 'coop' (players against the waves) or 'pvp' (players against each other). The first
// player in picks the mode (?mode=pvp on the socket URL); everyone who joins later gets it.
// In PvP the attacker's game decides its own hits, so the server checks each one (pvpHitOk), and it
// alone decides who gets the credit for a K.O. (the last player who really hit the victim).

const MAX_PLAYERS = 4
const MAX_BYTES = 8_000
const NAME_MAX = 16
const LOOKS = 3
/** Messages a second each player may send (a host sends ~30), and the burst allowed above it */
const RATE = 50
const BURST = 100
/** Close a connection that keeps flooding: this many messages dropped in a row */
const ABUSE_LIMIT = 300

/** Anyone may send these */
const PLAYER_TYPES = new Set(['hello', 's', 'hit', 'pvp', 'kill', 'park'])
/** Only the host may send these */
const HOST_TYPES = new Set(['e', 'hurt', 'ko', 'alert', 'pvp-score', 'shot'])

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
const MAPS = new Set(['campus', 'library', 'buildings', 'amphi'])

const ALLOWED_ORIGINS = [/^https:\/\/nassimouali\.github\.io$/, /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/]

type Env = { CoopRoom: DurableObjectNamespace<CoopRoom> }
type Mode = 'coop' | 'pvp'
type Player = {
  conn: Connection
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

function cleanName(raw: unknown) {
  const name = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : ''
  return name || 'Étudiant'
}

export class CoopRoom extends Server<Env> {
  /** Stay awake while players are in: the room lives in memory */
  static options = { hibernate: false }

  /** Server-made player id -> player, in the order they joined: the first one is the host */
  players = new Map<string, Player>()
  /** Connection -> player id */
  ids = new WeakMap<Connection, string>()
  mode: Mode = 'coop'

  get host() {
    return this.players.keys().next().value ?? null
  }

  onConnect(conn: Connection, ctx: ConnectionContext) {
    if (this.players.size >= MAX_PLAYERS) {
      conn.send(JSON.stringify({ t: 'full' }))
      conn.close(4000, 'room full')
      return
    }
    // The first one in decides what kind of room this is
    if (this.players.size === 0) this.mode = new URL(ctx.request.url).searchParams.get('mode') === 'pvp' ? 'pvp' : 'coop'
    const id = crypto.randomUUID()
    this.ids.set(conn, id)
    this.players.set(id, { conn, profile: null, tokens: BURST, refilledAt: Date.now(), dropped: 0, pose: null, hitTimes: [], lastHitBy: null, lastKillAt: 0 })
    const profiles: Record<string, unknown> = {}
    for (const [pid, p] of this.players) if (pid !== id && p.profile) profiles[pid] = p.profile
    conn.send(JSON.stringify({ t: 'welcome', id, host: this.host, mode: this.mode, profiles }))
  }

  onMessage(conn: Connection, raw: WSMessage) {
    const id = this.ids.get(conn)
    const me = id ? this.players.get(id) : undefined
    if (!id || !me) return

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
    msg.from = id

    if (msg.t === 'hello') {
      const look = Number((msg.profile as { look?: unknown } | undefined)?.look)
      me.profile = { name: cleanName((msg.profile as { name?: unknown } | undefined)?.name), look: Number.isInteger(look) && look >= 0 && look < LOOKS ? look : 0 }
      msg = { t: 'hello', from: id, profile: me.profile }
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
    }
    if (msg.t === 'pvp' && !this.pvpHitOk(id, me, msg)) return
    if (msg.t === 'kill') {
      // Only in PvP, not too often, and the credit is ours to give: whoever really hit them last
      if (this.mode !== 'pvp' || now - me.lastKillAt < PVP_KILL_GAP_MS) return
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

  /** A PvP hit goes through only in a PvP room, at a believable damage, rate and distance */
  pvpHitOk(from: string, attacker: Player, msg: Record<string, unknown>) {
    if (this.mode !== 'pvp' || typeof msg.to !== 'string' || msg.to === from) return false
    const victim = this.players.get(msg.to)
    const d = msg.d
    if (!victim || typeof d !== 'number' || !Number.isFinite(d) || d <= 0) return false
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
  }
}

// Rooms live at /parties/coop-room/<code>; the game is served by GitHub Pages
export default {
  async fetch(request: Request, env: Env) {
    const response = await routePartykitRequest(request, env, {
      cors: true,
      onBeforeConnect: (req, lobby) => {
        if (!/^[a-z]{4}$/.test(lobby.name)) return new Response('Bad room code', { status: 400 })
        // Browsers always say which page opens the socket: only the game's own pages may
        const origin = req.headers.get('Origin')
        if (origin && !ALLOWED_ORIGINS.some((re) => re.test(origin))) return new Response('Origin not allowed', { status: 403 })
      },
    })
    return response ?? new Response('ENSA co-op server', { status: 404 })
  },
}
