import type * as Party from 'partykit/server'

// The co-op relay. It runs no game logic: it passes messages between the 2-4 players of a room
// and keeps track of who is the host (the first player in; the next one takes over if they leave).
// The host's game runs the enemies and the waves and sends their state to the others.
//
// Messages are JSON objects with a type `t`. The server adds `from` (the sender's id). A message
// with `to` goes to that player only; any other message goes to everyone else in the room.

const MAX_PLAYERS = 4

export default class CoopRoom implements Party.Server {
  /** Connection ids in the order they joined: the first one is the host */
  order: string[] = []
  /** What each player said about themselves (name, colour) */
  profiles = new Map<string, unknown>()

  constructor(readonly room: Party.Room) {}

  onConnect(conn: Party.Connection) {
    if (this.order.length >= MAX_PLAYERS) {
      conn.send(JSON.stringify({ t: 'full' }))
      conn.close()
      return
    }
    this.order.push(conn.id)
    conn.send(JSON.stringify({ t: 'welcome', id: conn.id, host: this.order[0], profiles: Object.fromEntries(this.profiles) }))
  }

  onMessage(raw: string | ArrayBuffer | ArrayBufferView, sender: Party.Connection) {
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
    if (typeof msg.to === 'string') this.room.getConnection(msg.to)?.send(out)
    else this.room.broadcast(out, [sender.id])
  }

  onClose(conn: Party.Connection) {
    const wasHost = this.order[0] === conn.id
    this.order = this.order.filter((id) => id !== conn.id)
    this.profiles.delete(conn.id)
    this.room.broadcast(JSON.stringify({ t: 'leave', id: conn.id, host: this.order[0] ?? null, hostChanged: wasHost }))
  }
}
