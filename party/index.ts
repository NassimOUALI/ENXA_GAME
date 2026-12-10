import { routePartykitRequest, Server, type Connection, type ConnectionContext, type WSMessage } from 'partyserver'

// The co-op relay, on Cloudflare (PartyServer: one Durable Object per room). It runs almost no game
// logic: it passes messages between the players of a room and keeps track of who is the host (the
// first player in; the next one takes over if they leave). The host's game runs the enemies and the
// waves and sends their state to the others.
//
// Messages are JSON objects with a type `t`. The server adds `from` (the sender's id). A message
// with `to` goes to that player only; any other message goes to everyone else in the room.
//
// Rooms are either 'coop' (players against the waves) or 'pvp' (players against each other). The
// first player in picks the mode (?mode=pvp on the socket URL); everyone who joins later gets it.
// In PvP the attacker's game decides its own hits, so the server sanity-checks them (see pvpHitOk).

const MAX_PLAYERS = 4

type Mode = 'coop' | 'pvp'
type Env = { CoopRoom: DurableObjectNamespace<CoopRoom> }

/** Highest damage one PvP hit may carry (the game's own PvP curve tops out well below this) */
const PVP_MAX_DAMAGE = 60
/** Attacker and victim must be this close (m), going by their last sent positions */
const PVP_MAX_REACH = 6
/** At most this many PvP hits per attacker per second */
const PVP_MAX_RATE = 6

type Pose = { x: number; y: number; z: number; map: string }

export class CoopRoom extends Server<Env> {
  /** Stay awake while players are in: the host order lives in memory */
  static options = { hibernate: false }

  /** Connection ids in the order they joined: the first one is the host */
  order: string[] = []
  /** What each player said about themselves (name, shirt colour) */
  profiles = new Map<string, unknown>()
  mode: Mode = 'coop'
  /** Last position each player sent (for the PvP reach check) */
  poses = new Map<string, Pose>()
  /** Times of each player's recent PvP hits (for the rate limit) */
  hitTimes = new Map<string, number[]>()

  onConnect(conn: Connection, ctx: ConnectionContext) {
    if (this.order.length >= MAX_PLAYERS) {
      conn.send(JSON.stringify({ t: 'full' }))
      conn.close()
      return
    }
    // The first one in decides what kind of room this is
    if (this.order.length === 0) this.mode = new URL(ctx.request.url).searchParams.get('mode') === 'pvp' ? 'pvp' : 'coop'
    this.order.push(conn.id)
    conn.send(JSON.stringify({ t: 'welcome', id: conn.id, host: this.order[0], mode: this.mode, profiles: Object.fromEntries(this.profiles) }))
  }

  onMessage(sender: Connection, raw: WSMessage) {
    if (typeof raw !== 'string' || raw.length > 64_000) return
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (!this.order.includes(sender.id)) return
    msg.from = sender.id
    if (msg.t === 'hello') this.profiles.set(sender.id, msg.profile)
    if (msg.t === 's' && Array.isArray(msg.p)) {
      const [x, y, z] = msg.p as number[]
      this.poses.set(sender.id, { x: +x, y: +y, z: +z, map: String(msg.m) })
    }
    if (msg.t === 'pvp' && !this.pvpHitOk(sender.id, msg)) return
    const out = JSON.stringify(msg)
    if (typeof msg.to === 'string') this.getConnection(msg.to)?.send(out)
    else this.broadcast(out, [sender.id])
  }

  /** A PvP hit goes through only in a PvP room, at a believable damage, rate and distance */
  pvpHitOk(from: string, msg: Record<string, unknown>) {
    if (this.mode !== 'pvp' || typeof msg.to !== 'string' || msg.to === from) return false
    const d = Number(msg.d)
    if (!Number.isFinite(d) || d <= 0) return false
    msg.d = Math.min(d, PVP_MAX_DAMAGE)
    const kn = Number(msg.kn)
    msg.kn = Number.isFinite(kn) ? Math.max(0, Math.min(kn, 14)) : 4
    const a = this.poses.get(from)
    const b = this.poses.get(msg.to)
    if (!a || !b || a.map !== b.map || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > PVP_MAX_REACH) return false
    const now = Date.now()
    const recent = (this.hitTimes.get(from) ?? []).filter((t) => now - t < 1000)
    if (recent.length >= PVP_MAX_RATE) return false
    recent.push(now)
    this.hitTimes.set(from, recent)
    return true
  }

  onClose(conn: Connection) {
    if (!this.order.includes(conn.id)) return
    const wasHost = this.order[0] === conn.id
    this.order = this.order.filter((id) => id !== conn.id)
    this.profiles.delete(conn.id)
    this.poses.delete(conn.id)
    this.hitTimes.delete(conn.id)
    this.broadcast(JSON.stringify({ t: 'leave', id: conn.id, host: this.order[0] ?? null, hostChanged: wasHost }))
  }
}

// Rooms live at /parties/coop-room/<code>; the game is served by GitHub Pages, so allow any origin
export default {
  async fetch(request: Request, env: Env) {
    return (await routePartykitRequest(request, env, { cors: true })) ?? new Response('ENSA co-op server', { status: 404 })
  },
}
