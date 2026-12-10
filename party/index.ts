import { routePartykitRequest, Server, type Connection, type WSMessage } from 'partyserver'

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
const PLAYER_TYPES = new Set(['hello', 's', 'hit'])
/** Only the host may send these */
const HOST_TYPES = new Set(['e', 'hurt', 'ko', 'alert'])

const ALLOWED_ORIGINS = [/^https:\/\/nassimouali\.github\.io$/, /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/]

type Env = { CoopRoom: DurableObjectNamespace<CoopRoom> }
type Player = { conn: Connection; profile: { name: string; look: number } | null; tokens: number; refilledAt: number; dropped: number }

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

  get host() {
    return this.players.keys().next().value ?? null
  }

  onConnect(conn: Connection) {
    if (this.players.size >= MAX_PLAYERS) {
      conn.send(JSON.stringify({ t: 'full' }))
      conn.close(4000, 'room full')
      return
    }
    const id = crypto.randomUUID()
    this.ids.set(conn, id)
    this.players.set(id, { conn, profile: null, tokens: BURST, refilledAt: Date.now(), dropped: 0 })
    const profiles: Record<string, unknown> = {}
    for (const [pid, p] of this.players) if (pid !== id && p.profile) profiles[pid] = p.profile
    conn.send(JSON.stringify({ t: 'welcome', id, host: this.host, profiles }))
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

    const out = JSON.stringify(msg)
    if (msg.to !== undefined) {
      if (typeof msg.to !== 'string' || msg.to === id) return
      this.players.get(msg.to)?.conn.send(out)
    } else {
      for (const [pid, p] of this.players) if (pid !== id) p.conn.send(out)
    }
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
