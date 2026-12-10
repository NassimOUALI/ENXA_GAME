import { routePartykitRequest, Server, type Connection, type WSMessage } from 'partyserver'

// The co-op relay, on Cloudflare (PartyServer: one Durable Object per room). It runs no game logic:
// it passes messages between the players of a room and keeps track of who is the host (the first
// player in; the next one takes over if they leave). The host's game runs the enemies and the waves
// and sends their state to the others.
//
// Messages are JSON objects with a type `t`. The server adds `from` (the sender's id). A message
// with `to` goes to that player only; any other message goes to everyone else in the room.

const MAX_PLAYERS = 4

type Env = { CoopRoom: DurableObjectNamespace<CoopRoom> }

export class CoopRoom extends Server<Env> {
  /** Stay awake while players are in: the host order lives in memory */
  static options = { hibernate: false }

  /** Connection ids in the order they joined: the first one is the host */
  order: string[] = []
  /** What each player said about themselves (name, shirt colour) */
  profiles = new Map<string, unknown>()

  onConnect(conn: Connection) {
    if (this.order.length >= MAX_PLAYERS) {
      conn.send(JSON.stringify({ t: 'full' }))
      conn.close()
      return
    }
    this.order.push(conn.id)
    conn.send(JSON.stringify({ t: 'welcome', id: conn.id, host: this.order[0], profiles: Object.fromEntries(this.profiles) }))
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
    const out = JSON.stringify(msg)
    if (typeof msg.to === 'string') this.getConnection(msg.to)?.send(out)
    else this.broadcast(out, [sender.id])
  }

  onClose(conn: Connection) {
    if (!this.order.includes(conn.id)) return
    const wasHost = this.order[0] === conn.id
    this.order = this.order.filter((id) => id !== conn.id)
    this.profiles.delete(conn.id)
    this.broadcast(JSON.stringify({ t: 'leave', id: conn.id, host: this.order[0] ?? null, hostChanged: wasHost }))
  }
}

// Rooms live at /parties/coop-room/<code>; the game is served by GitHub Pages, so allow any origin
export default {
  async fetch(request: Request, env: Env) {
    return (await routePartykitRequest(request, env, { cors: true })) ?? new Response('ENSA co-op server', { status: 404 })
  },
}
