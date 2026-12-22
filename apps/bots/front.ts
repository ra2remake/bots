import { building, ring, partners } from '@ra2remake/engine/modules/tactics/api.js'
import type { Info, Row, Point, Lane } from '@ra2remake/engine/modules/tactics/api.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import { occupied } from '@ra2remake/engine/apps/briefing.js'
import type { Briefing } from '../bot.js'
import type { Strategy } from './roster.js'

export const distance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
// The door can be several cells inside a ramp. Count through the
// foundation to reserve the first exterior tile, including modded exits.
export function outlet(p: Point, d: Briefing['products'][string]) {
  const door = d.exit
  if (!door || !(door.dx || door.dy)) return
  let { x, y } = door
  while (x >= 0 && x < d.width && y >= 0 && y < d.height) {
    x += door.dx
    y += door.dy
  }
  return { x: p.x + x, y: p.y + y }
}
export type Route = (movement: string, from: Point, to: Point) => boolean
export type Send = (type: string, data: PlayerIntent['payload']) => void
export type TryEntry = (unit: Row, site?: number) => boolean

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
  gaps: ReadonlySet<number>,
) {
  const { products, units } = b,
    house = info.economy!
  const tag = (id: string, key: string) => units[id]!.tags.includes(key)
  const provides = (id: string, key: string) => products[id]!.provides.includes(key)
  const my = rows.filter((r) => r.own)
  // Use the active production network for strategy. The original country
  // still governs national units and is never changed in the simulation.
  const yards = my.filter((r) => tag(r.type, 'yard'))
  const producers = my.filter((r) => products[r.type]!.producers.length)
  const sides = new Set(producers.map((r) => products[r.type]!.faction).filter(Boolean))
  const lead = yards.length ? yards : producers
  const faction = lead.some((r) => products[r.type]!.faction === house.faction)
    ? house.faction
    : lead.map((r) => products[r.type]!.faction).find(Boolean) || house.faction
  const h = faction === house.faction ? house : { ...house, faction }
  const enemies = rows.filter(
    (r) => r.owner && !partners(b.teams, info.player, r.owner) && !tag(r.type, 'wall'),
  )
  const count = (key: string) => my.filter((r) => tag(r.type, key)).length
  const has = (key: string) => my.some((r) => provides(r.type, key))
  const choices = h.available.filter((id) => !h.locked[id])
  if (sides.size > 1)
    choices.sort(
      (a, b) => Number(products[b]!.faction === faction) - Number(products[a]!.faction === faction),
    )
  // A bio reactor can be staffed after placement. Its nominal supply
  // alone understates its value relative to a conventional generator.
  const generators = choices.filter(
    (id) => products[id]!.group === 'structure' && products[id]!.power > 0,
  )
  const power =
    ['nanrct', 'yapowr', 'napowr', 'gapowr'].find((id) => generators.includes(id)) ??
    generators.sort((a, b) => products[b]!.power - products[a]!.power)[0]
  const owned = new Set(my.map((r) => r.type))
  // A moving slave mine is still owned, but only a conventional
  // refinery accepts cargo from trucks (see dock in harvest).
  for (const r of my)
    if (tag(r.type, 'slave-mine') && products[r.type]!.deploy) owned.add(products[r.type]!.deploy)
  const truckDepot = (id: string) => tag(id, 'refinery') && !products[id]!.worker
  const preferred: Record<string, string> = {
    proc: 'yarefn',
    barracks: 'yabrck',
    factory: 'naweap',
    tank: 'htnk',
    artillery: 'tele',
  }
  const find = (lane: Lane, key: string) => {
    const matches = (id: string) => products[id]!.group === lane && (tag(id, key) || provides(id, key))
    if (lane === 'structure' && key === 'power' && power) return power
    const best = preferred[key]
    if (!best) return choices.find(matches)
    const options = choices.filter(matches)
    const candidates = lane === 'structure' ? options.filter((id) => !owned.has(id)) : options
    const pool = candidates.length ? candidates : options
    return pool.includes(best) ? best : pool[0]
  }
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
    tag(r.type, 'engineer') ||
    tag(r.type, 'spy') ||
    (tag(r.type, 'transport') && !tag(r.type, 'open') && !!r.combat?.passengers)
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
  const attackers = new Map<number, Row>()
  for (const { source, site } of h.attacks ?? []) {
    const hit = my.find((r) => r.id === site)
    if (hit) attackers.set(source, hit)
  }
  const atRisk = (r: Row) => assets.some((a) => distance(a, r) < 9 ** 2)
  const threats = enemies
    .filter(
      (r) =>
        attackers.has(r.id) ||
        (intruder(r) && (near(r) || atRisk(r))) ||
        (armed(r) &&
          (distance(r, home) < 17 ** 2 || atRisk(r)) &&
          !tag(r.type, 'scout') &&
          !tag(r.type, 'worker')),
    )
    .sort(
      (x, y) =>
        Number(attackers.has(y.id)) - Number(attackers.has(x.id)) ||
        Number(intruder(y)) - Number(intruder(x)) ||
        distance(home, x) - distance(home, y),
    )
  const siegeFleet = enemies.filter(
    (r) =>
      products[r.type]!.group === 'naval' &&
      tag(r.type, 'artillery') &&
      (attackers.has(r.id) || assets.some((a) => distance(a, r) <= 33 ** 2)),
  )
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
  const changed = h.breached.length ? new Set([...gaps, ...h.breached]) : gaps
  let busy: Set<number> | undefined
  const blocked = () =>
    (busy ??= occupied(
      b,
      rows,
      [...b.minerals.filter((p) => !visible(p)), ...h.fields],
      changed,
      h.rubble,
    ))
  // Ore and moving units block construction, but do not seal a driveway.
  let solid: Set<number> | undefined
  const foundations = () =>
    (solid ??= occupied(
      b,
      rows.filter((r) => building(products[r.type]!)),
      [],
      changed,
    ))
  // Idle vehicles often stop on the factory's only path out of a
  // crowded base. Stage them on distinct tiles within supporting fire.
  const stage = (r: Row) => {
    if (
      !idle(r) ||
      threats.length ||
      products[r.type]!.group !== 'vehicle' ||
      tag(r.type, 'miner') ||
      tag(r.type, 'mcv') ||
      units[r.type]!.movement === 'air'
    )
      return
    const gate = my.find((u) => {
      const d = products[u.type]!
      const at = d.producers.includes('vehicle') && outlet(u, d)
      return at && distance(r, at) < 3 ** 2
    })
    if (gate) regroup(r)
  }
  const regroup = (r: Row) => {
    const dest = [...ring(home, 1, 1, 7)]
      .filter(
        (p) =>
          distance(p, r) > 4 ** 2 &&
          !blocked().has(p.y * b.width + p.x) &&
          connected(units[r.type]!.movement, r, p),
      )
      .sort((a, b) => distance(a, r) - distance(b, r))[0]
    if (dest) {
      blocked().add(dest.y * b.width + dest.x)
      move(r, dest)
    }
  }
  return {
    b,
    sides,
    power,
    owned,
    truckDepot,
    stage,
    regroup,
    blocked,
    foundations,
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
    attackers,
    siegeFleet,
    force,
    armor,
    land,
    close,
    visible,
  }
}
export type Front = ReturnType<typeof front>
