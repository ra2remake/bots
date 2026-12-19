import { building, ring, partners } from '@ra2remake/engine/modules/tactics/api.js'
import type { Info, Row, Point, Lane } from '@ra2remake/engine/modules/tactics/api.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import type { Briefing } from '../bot.js'
import type { Strategy } from './roster.js'

export const distance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
export type Route = (movement: string, from: Point, to: Point) => boolean
export type Send = (type: string, data: PlayerIntent['payload']) => void

// All transient facts are computed from one seat query. A unit assigned to
// a mission is unavailable both to the strategic march and to local focus fire.
export function front(
  b: Briefing,
  style: Strategy,
  tick: number,
  info: Info,
  rows: readonly Row[],
  home: Point,
  starts: Point[],
  objective: Point,
  connected: Route,
  send: Send,
) {
  const { products, units } = b,
    h = info.economy!
  const tag = (id: string, key: string) => units[id]!.tags.includes(key)
  const provides = (id: string, key: string) => products[id]!.provides.includes(key)
  const my = rows.filter((r) => r.own)
  const enemies = rows.filter(
    (r) => r.owner && !partners(b.teams, info.player, r.owner) && !tag(r.type, 'wall'),
  )
  const count = (key: string) => my.filter((r) => tag(r.type, key)).length
  const has = (key: string) => my.some((r) => provides(r.type, key))
  const choices = h.available.filter(
    (id) => !h.locked[id] && (!products[id]!.faction || products[id]!.faction === h.faction),
  )
  const find = (lane: Lane, key: string) =>
    choices.find((id) => products[id]!.group === lane && (tag(id, key) || provides(id, key)))
  const queue = new Map<Lane, string>()
  const plan = (id: string | undefined) => {
    if (!id) return
    const lane = products[id]!.group
    if (lane !== 'civilian' && !h.queues[lane].length && !queue.has(lane)) queue.set(lane, id)
  }
  const assigned = new Set<number>()
  const idle = (r: Row) => r.own?.order.kind === 'idle' && !r.own.status?.mission
  const ready = (r: Row) =>
    !r.combat?.lifted &&
    !r.combat?.phasing &&
    !r.combat?.disabled &&
    !r.combat?.controlled &&
    !r.combat?.construction &&
    r.own?.status?.mission?.kind !== 'exit'
  const issue = (r: Row, type: string, payload: PlayerIntent['payload'] = {}) => {
    assigned.add(r.id)
    send(type, { entity: r.id, ...payload })
  }
  const move = (r: Row, at: Point, advance = false) => {
    const order = r.own!.order,
      mission = r.own!.status?.mission
    assigned.add(r.id)
    if (
      (advance && mission?.kind === 'advance' && distance(mission.target, at) <= 1) ||
      (!advance && order.kind === 'move' && !mission && distance(order.destination, at) <= 1) ||
      distance(r, at) === 0
    )
      return
    issue(r, advance ? 'order:advance' : 'order:move', { x: at.x, y: at.y })
  }
  const center = (r: Row) => ({
    x: r.x + Math.floor(products[r.type]!.width / 2),
    y: r.y + Math.floor(products[r.type]!.height / 2),
  })
  const approach = (r: Row, p: Point, radius = 8) => {
    const movement = units[r.type]!.movement
    if (connected(movement, r, p)) return p
    for (let n = 1; n <= radius; n++)
      for (const q of ring(p, 1, 1, n)) if (connected(movement, r, q)) return q
    return undefined
  }
  const near = (r: Row) => distance(r, home) <= 22 ** 2
  const intruder = (r: Row) =>
    tag(r.type, 'engineer') || tag(r.type, 'spy') || (tag(r.type, 'transport') && !!r.combat?.passengers)
  const armed = (r: Row) =>
    !r.combat?.disabled && (units[r.type]!.weapons.length > 0 || !!r.combat?.passengers)
  // A Chronosphere landing can bypass the perimeter and hit a remote reactor.
  const assets = my.filter(
    (r) =>
      tag(r.type, 'yard') ||
      tag(r.type, 'superweapon') ||
      provides(r.type, 'factory') ||
      tag(r.type, 'refinery') ||
      products[r.type]!.power >= 1000,
  )
  const atRisk = (r: Row) => assets.some((a) => distance(a, r) < 9 ** 2)
  const threats = enemies
    .filter(
      (r) =>
        (intruder(r) && (near(r) || atRisk(r))) ||
        (armed(r) &&
          (distance(r, home) < 17 ** 2 || atRisk(r)) &&
          !tag(r.type, 'scout') &&
          !tag(r.type, 'worker')),
    )
    .sort((x, y) => Number(intruder(y)) - Number(intruder(x)) || distance(home, x) - distance(home, y))
  const combatant = (r: Row) =>
    !building(products[r.type]!) &&
    armed(r) &&
    !tag(r.type, 'scout') &&
    !tag(r.type, 'miner') &&
    products[r.type]!.group !== 'aircraft'
  const force = my.filter((r) => combatant(r) && ready(r))
  const armor = force.filter(
    (r) => products[r.type]!.group === 'vehicle' && units[r.type]!.movement !== 'air',
  )
  const land = starts.some((at) => connected('foot', home, at))
  const close = land && !!starts[0] && distance(home, starts[0]) < 42 ** 2
  const states = new Set(info.visible)
  const visible = (at: Point) => {
    const k = at.y * b.width + at.x
    return states.has(k) || (h.satellite && !h.blind.includes(k))
  }
  return {
    b,
    style,
    tick,
    info,
    rows,
    h,
    home,
    starts,
    objective,
    connected,
    send,
    products,
    units,
    tag,
    provides,
    my,
    enemies,
    count,
    has,
    choices,
    find,
    queue,
    plan,
    assigned,
    idle,
    ready,
    issue,
    move,
    center,
    approach,
    near,
    intruder,
    armed,
    threats,
    force,
    armor,
    land,
    close,
    visible,
  }
}
export type Front = ReturnType<typeof front>
