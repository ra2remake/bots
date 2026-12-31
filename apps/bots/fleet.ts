import { CELL, nearest, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { strategicValue } from './missions.js'
import { canFire } from './defense.js'
import { passage } from './routes.js'
import { distance, type Front } from './front.js'

// Inland sites often have no firing position at all. Cache the connected
// cells in original ring order, never the ship, enemy or chosen destination.
// A bridge change creates a new connectivity index for that seat.
type Zones = ReturnType<Front['zones']>
const coasts = new WeakMap<Zones, Map<string, Point[][]>>()
function firingCells(
  f: Front,
  zones: Zones,
  origin: number,
  target: Row,
  radius: number,
  minimum: number,
) {
  const d = f.products[target.type]!
  const key = [origin, target.x, target.y, d.width, d.height, radius, minimum].join(':')
  let cache = coasts.get(zones)
  if (!cache) coasts.set(zones, (cache = new Map()))
  const hit = cache.get(key)
  if (hit) return hit
  const at = f.center(target)
  const result: Point[][] = []
  for (let n = Math.floor(radius); n >= Math.max(1, Math.floor(minimum / Math.SQRT2)); n--) {
    const cells: Point[] = []
    for (const q of ring(at, 1, 1, n)) {
      if (zones.at(q) !== origin) continue
      const range = distance(q, nearest(q, target, d))
      if (range <= radius ** 2 && range >= minimum ** 2) cells.push(q)
    }
    if (cells.length) result.push(cells)
  }
  if (radius <= 32) {
    if (cache.size >= 256) cache.delete(cache.keys().next().value!)
    cache.set(key, result)
  }
  return result
}

// Short-circuit common in-range shots. For inland targets search the
// connected water inside the actual firing circle before committing a ship.
function bombard(f: Front, ship: Row, targets: Row[], hostile: Row[], radius: number) {
  const d = f.products[ship.type]!
  const torpedo = d.landTarget === 'secondary'
  const seaRange = torpedo ? f.b.guns[f.units[ship.type]!.weapons[0]!]!.range / CELL : radius
  const water = (r: Row) => f.products[r.type]!.marine
  const inRange = (r: Row) =>
    distance(ship, nearest(ship, r, f.products[r.type]!)) <= (water(r) ? seaRange : radius) ** 2
  const order = ship.own!.order
  const current = order.kind === 'attack' && f.enemies.find((r) => r.id === order.target)
  const advancing = f.threats.filter(
    (r) => !water(r) && !f.tag(r.type, 'guard') && canFire(f, ship, r, true),
  )
  const high = targets
    .filter((r) => !water(r) && canFire(f, ship, r, true))
    .sort((a, b) => strategicValue(f, b) - strategicValue(f, a))
  const priority = (r: Row) =>
    f.attackers.has(r.id)
      ? 10
      : advancing.includes(r)
        ? 9
        : water(r) && f.tag(r.type, 'artillery')
          ? 8
          : strategicValue(f, r)
  const nearby = [...advancing, ...high, ...hostile]
    .filter((r) => inRange(r) && canFire(f, ship, r))
    .sort((a, b) => priority(b) - priority(a))
  const direct = nearby[0]
  // Preserve the wind-up if the competing target is no more important.
  if (
    current &&
    inRange(current) &&
    canFire(f, ship, current) &&
    (!direct || priority(current) >= priority(direct))
  )
    return current
  if (direct) return direct
  const options = [
    ...advancing,
    ...high,
    ...hostile.filter(
      (r) => f.tag(r.type, 'artillery') || f.products[r.type]!.producers.includes('naval'),
    ),
  ]
  const zones = f.zones(f.units[ship.type]!.movement)
  const origin = zones.at(ship)
  if (!origin) return undefined
  const guards = hostile.filter((e) => f.armed(e))
  const minimum =
    (f.b.weapons[torpedo ? d.secondary : f.units[ship.type]!.weapons[0]!]!.minimum ?? 0) / CELL
  for (const r of options) {
    if (water(r)) {
      if (canFire(f, ship, r) && zones.at(r) === origin) return r
      continue
    }
    // A submarine can vanish or briefly lose its weapons while lifted.
    // Keep sailing to a safe firing cell even when its escort disappears.
    // Alternating attack and move cancels a slow ship's turn every scan.
    if (order.kind === 'move' && !ship.own!.status?.pathBlocked) {
      const at = order.destination
      const reach = distance(at, nearest(at, r, f.products[r.type]!))
      if (
        reach >= minimum ** 2 &&
        reach <= radius ** 2 &&
        zones.at(at) === origin &&
        !guards.some((e) => distance(at, e) < 9 ** 2)
      )
        return null
    }
    // Stay on the outer edge of the firing circle. An attack order by
    // itself might pick a much closer tile inside a hostile escort screen.
    for (const cells of firingCells(f, zones, origin, r, radius, minimum)) {
      let best,
        cost = Infinity
      for (const q of cells) {
        const travel = distance(q, ship)
        if (travel >= cost || guards.some((e) => distance(q, e) < 9 ** 2)) continue
        best = q
        cost = travel
      }
      if (best) {
        if (guards.length || distance(ship, nearest(ship, r, f.products[r.type]!)) < minimum ** 2) {
          f.move(ship, best)
          return null
        }
        return r
      }
    }
  }
  return undefined
}

// A ship in a one-cell channel must not repeatedly turn around to
// reacquire a different target. Check the exit, not just open water
// on the far side. Never use a yard's service apron as a rally point.
function openSea(f: Front, at: Point, basin: number) {
  const water = f.zones('float').at,
    fixed = f.foundations()
  let free = 0
  for (const p of ring(at)) if (water(p) === basin && !fixed.has(p.y * f.b.width + p.x)) free++
  return free >= 5
}

const inBlast = (p: Point, port?: Point) => !!port && distance(port, p) < 4 ** 2

// Even the wide mouth of a channel can be closed by two allied
// ships abreast. Use the same traffic for outbound and return routes.
function sailingSpace(f: Front, r: Row, occupied: Set<number>) {
  const space = f.roads.vehicleObstacles().copy()
  for (const cell of occupied) space.add(cell)
  space.delete(r.y * f.b.width + r.x)
  return space
}

// A repair berth and the shipyard share a blast radius. Use the
// same estimate when selecting a berth and when screening the yard.
export function portUnderFire(f: Front, port: Point) {
  const water = f.zones('float').at,
    basin = water(port)
  let siege = 0
  for (const e of f.enemies) {
    if (
      f.products[e.type]!.group !== 'naval' ||
      !f.tag(e.type, 'artillery') ||
      distance(port, e) >= 30 ** 2 ||
      water(e) !== basin
    )
      continue
    siege++
    if (f.tag(e.type, 'manual-fire') || siege >= 2) return true
  }
  return false
}

function muster(f: Front, r: Row, anchor: Point, occupied: Set<number>, barrage?: Point) {
  const water = f.zones('float').at,
    basin = water(r)
  if (!basin) return
  const key = (p: Point) => p.y * f.b.width + p.x
  const order = r.own!.order
  const cover =
    !f.profile[r.type]!.airRange &&
    f.force.find(
      (s) =>
        f.products[s.type]!.group === 'naval' &&
        f.profile[s.type]!.airRange >= 9 &&
        water(s) === basin &&
        distance(s, anchor) < 10 ** 2 &&
        !inBlast(s, barrage),
    )
  const guns = f.armedEnemies.filter(
    (e) =>
      f.profile[e.type]!.range > 0 &&
      !f.tag(e.type, 'artillery') &&
      f.units[e.type]!.movement !== 'air' &&
      distance(e, anchor) < 20 ** 2 &&
      canFire(f, e, r),
  )
  // The entire harbour may be exposed. Prefer one firing arc over
  // overlapping arcs, even if the latter is only one cell away.
  const exposure = (p: Point) => {
    let hits = 0
    for (const e of guns) if (distance(e, p) < (f.profile[e.type]!.range + 0.5) ** 2) hits++
    return hits
  }
  const here = exposure(r)
  if (
    order.kind === 'move' &&
    !r.own!.status?.pathBlocked &&
    distance(order.destination, anchor) <= 10 ** 2 &&
    !inBlast(order.destination, barrage) &&
    exposure(order.destination) <= here
  )
    return
  if (
    distance(r, anchor) <= 7 ** 2 &&
    !inBlast(r, barrage) &&
    !here &&
    openSea(f, r, basin) &&
    !f.foundations().has(key(r))
  ) {
    // A failed route leaves a sticky flag after the ship goes idle.
    // At a valid station reset it once so it can join the next sortie.
    if (order.kind !== 'idle' || r.own!.status?.pathBlocked || r.own!.status?.mission?.kind === 'advance')
      f.issue(r, 'order:stop')
    return
  }
  let best: Point | undefined,
    wide = false,
    cost = Infinity
  for (let n = 2; n <= 6; n++)
    for (const p of ring(anchor, 1, 1, n)) {
      if (inBlast(p, barrage) || water(p) !== basin || occupied.has(key(p)) || f.blocked().has(key(p)))
        continue
      // Keep single-file water open for ships in transit. Fall back
      // to it only at a port with no wider pocket to wait in.
      const room = openSea(f, p, basin)
      if (wide && !room) continue
      // Keep a couple of cells between hulls to avoid splash damage,
      // but give a nearby AA ship time to intercept an incoming salvo.
      const screen = cover ? Math.abs(distance(p, cover) - 5) * 2 : 0
      const score = distance(p, r) + distance(p, anchor) * 0.5 + exposure(p) * 200 + screen
      if (room !== wide || score < cost) {
        best = p
        wide = room
        cost = score
      }
    }
  if (
    best &&
    (!exposure(best) || exposure(best) < here || inBlast(r, barrage) || distance(r, anchor) > 7 ** 2) &&
    f.roads.path(r, best, 0, sailingSpace(f, r, occupied))
  ) {
    occupied.add(key(best))
    f.move(r, best)
  } else if (
    !inBlast(r, barrage) &&
    (order.kind === 'attack' || r.own!.status?.mission?.kind === 'advance')
  )
    f.issue(r, 'order:stop')
}

// Take a firing position instead of following a contact through a
// strait. A flash may disappear on the very next observation. Keep
// the approach in progress and give the second ship a separate tile.
function approachFleet(
  f: Front,
  r: Row,
  target: Row,
  radius: number,
  shore: Row[],
  occupied: Set<number>,
  barrage?: Point,
) {
  const order = r.own!.order
  if (order.kind === 'move' && !r.own!.status?.pathBlocked && !inBlast(order.destination, barrage)) return
  const range = Math.max(1, radius - 0.75)
  const traffic = sailingSpace(f, r, occupied)
  const path = f.roads.path(r, target, range, traffic)
  if (!path?.length) return
  const water = f.zones('float'),
    basin = water.at(r)
  const key = (p: Point) => p.y * f.b.width + p.x
  const end = path.at(-1)!
  const vacant = (p: Point) => !inBlast(p, barrage) && !occupied.has(key(p)) && !f.blocked().has(key(p))
  // The shortest firing solution can be directly below a line of
  // deployed GGIs. Check the other bank for a short, covered approach.
  const exposed = shore.some(
    (e) => distance(e, end) <= (f.profile[e.type]!.range + 1) ** 2 && canFire(f, e, r),
  )
  if (exposed) {
    const guns = shore.filter(
      (e) => distance(e, target) <= (f.profile[e.type]!.range + radius + 1) ** 2 && canFire(f, e, r),
    )
    const options = firingCells(f, water, basin, target, radius, 0)
      .flat()
      .filter(
        (p) => vacant(p) && !guns.some((e) => distance(e, p) <= (f.profile[e.type]!.range + 1) ** 2),
      )
      .sort((a, b) => distance(a, r) - distance(b, r))
    for (const p of options.slice(0, 3)) {
      const detour = f.roads.path(r, p, 0, traffic)
      if (!detour || detour.length > path.length + 8) continue
      occupied.add(key(p))
      f.move(r, p)
      return
    }
  }
  // A firing position inside the barrage would trigger a withdrawal
  // on the next decision. Find a safe position on the same approach.
  for (let n = 0; n <= (inBlast(end, barrage) ? 4 : 1); n++)
    for (const p of n ? ring(end, 1, 1, n) : [end]) {
      if (
        !vacant(p) ||
        water.at(p) !== basin ||
        distance(p, target) > radius ** 2 ||
        (n > 0 && !f.roads.path(r, p, 0, traffic))
      )
        continue
      occupied.add(key(p))
      f.move(r, p)
      return
    }
}

function unchartedShore(f: Front, start: Point) {
  if (!f.visible(start)) return start
  for (let radius = 1; radius <= 12; radius++)
    for (const p of ring(start, 1, 1, radius))
      if (
        !f.visible(p) &&
        f.connected('foot', start, p) &&
        !f.armedEnemies.some((e) => distance(p, e) <= (f.profile[e.type]!.range + 2) ** 2)
      )
        return p
  return undefined
}

// A battery in range of an enemy plateau can still see nothing over
// the cliff. Island crews and raids get their transports first.
export function scoutShore(f: Front) {
  if (
    f.tick % 450 ||
    f.land ||
    f.h.satellite ||
    !f.starts.length ||
    f.threats.length ||
    f.enemies.some((r) => f.products[r.type]!.marine)
  )
    return
  const batteries = f.force.filter(
    (s) =>
      f.products[s.type]!.group === 'naval' &&
      f.tag(s.type, 'artillery') &&
      !f.assigned.has(s.id) &&
      f.idle(s),
  )
  if (!batteries.length) return
  const transports = f.my.filter((r) => f.tag(r.type, 'heavytransport'))
  const free = transports.filter(
    (r) =>
      f.units[r.type]!.movement === 'hover' &&
      !r.combat?.passengers &&
      !f.assigned.has(r.id) &&
      f.ready(r) &&
      f.idle(r) &&
      r.hp * 2 >= r.maxHp &&
      !r.own!.status?.pathBlocked,
  )
  // Risk the last craft only with a substantial reserve. Do not
  // replace a busy transport or displace a warship in the naval queue.
  const reserve = free.length > 1 ? 3 : 10
  const replacement = !transports.length && f.tick % 2700 === 0 && f.find('naval', 'heavytransport')
  if (!free.length && !replacement) return
  for (const start of f.starts) {
    if (!batteries.some((s) => distance(s, start) <= (f.profile[s.type]!.range + 12) ** 2)) continue
    const goal = unchartedShore(f, start)
    if (!goal) continue
    if (
      replacement &&
      f.units[replacement]!.movement === 'hover' &&
      f.h.credits >= f.units[replacement]!.cost * reserve &&
      f.connected('hover', f.home, goal)
    ) {
      f.plan(replacement)
      return
    }
    for (const r of free.sort((a, b) => distance(a, start) - distance(b, start))) {
      if (f.h.credits < f.units[r.type]!.cost * reserve) continue
      // Take the same detour around visible defenders as a passenger
      // raid. A direct order to the far side can cross the entire base.
      const via = passage(f, 'hover', 'engineer')(r, goal, r)
      if (!via || !f.roads.path(r, via)?.length) continue
      f.move(r, via)
      return
    }
  }
}

// Ships have different engagement rules. A submerged escort cannot
// bombard a shore, and a carrier should fire from stand-off distance.
export function fleet(f: Front, targets: Row[]) {
  const { force, products, units, assigned, enemies, tag, objective, issue, move } = f
  const ships = force.filter((r) => products[r.type]!.group === 'naval' && !assigned.has(r.id))
  const hostile = enemies.filter((r) => products[r.type]!.marine && !r.combat?.shield)
  const siege =
    f.siegeFleet.find((r) => !r.combat?.shield) ?? hostile.find((r) => tag(r.type, 'artillery'))
  const enemyYard = targets.find((r) => products[r.type]!.producers.includes('naval'))
  // Use air power to suppress the enemy's bombardment fleet and the
  // production site that replaces it, without sending riflemen into water.
  if (!f.land || f.siegeFleet.length) {
    const priority = siege ?? enemyYard
    if (priority)
      for (const r of force) {
        if (units[r.type]!.movement !== 'air' || assigned.has(r.id) || !canFire(f, r, priority)) continue
        const order = r.own!.order
        assigned.add(r.id)
        if (order.kind !== 'attack' || order.target !== priority.id)
          issue(r, 'order:attack', { target: priority.id })
      }
  }
  if (!ships.length) return
  const airborne = enemies.filter(
    (r) => r.combat?.landing || (units[r.type]!.movement === 'air' && !r.combat?.parked),
  )
  const missiles = new Set<number>()
  const water = f.zones('float').at
  const docks = f.my
    .filter((d) => products[d.type]!.producers.includes('naval') && f.ready(d))
    .map(f.center)
  const escort = (r: Row) =>
    products[r.type]!.group === 'naval' &&
    f.armed(r) &&
    !tag(r.type, 'artillery') &&
    !f.profile[r.type]!.airRange
  const occupied = new Set<number>()
  for (const hull of f.rows)
    if (products[hull.type]!.group === 'naval') occupied.add(hull.y * f.b.width + hull.x)
  for (const ship of ships) {
    const order = ship.own!.order
    if (order.kind === 'move') occupied.add(order.destination.y * f.b.width + order.destination.x)
  }
  const shore = f.armedEnemies.filter(
    (e) => !products[e.type]!.marine && units[e.type]!.movement !== 'air' && f.profile[e.type]!.range > 0,
  )
  for (const r of ships) {
    assigned.add(r.id)
    const artillery = tag(r.type, 'artillery')
    const order = r.own!.order
    const shoot = (target: Row) => {
      if (order.kind !== 'attack' || order.target !== target.id)
        issue(r, 'order:attack', { target: target.id })
    }
    if (artillery) {
      const radius = f.profile[r.type]!.range
      const target = bombard(f, r, targets, hostile, radius)
      if (target) shoot(target)
      if (target !== undefined || !f.idle(r) || targets.length) continue
      const coast = f.approach(r, objective, 25)
      if (!coast) continue
      const safe = [...ring(objective, 1, 1, Math.floor(radius * 0.7))]
        .filter((p) => f.connected(units[r.type]!.movement, r, p))
        .sort((a, b) => distance(a, r) - distance(b, r))[0]
      const at = safe ?? coast
      if (distance(r, at) > 2 ** 2) move(r, at, !tag(r.type, 'manual-fire'))
      continue
    }
    const basin = water(r)
    const close = (a: Point, b: Point) => distance(r, a) - distance(r, b)
    const dock = docks.filter((p) => basin && water(p) === basin).sort(close)[0]
    const local = ships.filter((s) => water(s) === basin)
    const capital = local.filter((s) => tag(s.type, 'artillery')).sort(close)[0]
    const { range, airRange } = f.profile[r.type]!
    const threat = hostile.filter((e) => water(e) === basin)
    const current = (e: Row) => order.kind === 'attack' && order.target === e.id
    const nearestFirst = (a: Row, b: Row) => Number(current(b)) - Number(current(a)) || close(a, b)
    const inRange = (e: Row) =>
      distance(r, nearest(r, e, products[e.type]!)) <= range ** 2 && canFire(f, r, e)
    // A gun on the bank can cover the spawn tile itself. Return fire
    // immediately, even before the rest of the flotilla has arrived.
    const aircraft = airRange
      ? airborne
          .filter((p) => distance(r, p) <= airRange ** 2 && canFire(f, r, p))
          .sort(
            (a, b) =>
              Number(!!b.combat?.missile) - Number(!!a.combat?.missile) ||
              Number(missiles.has(a.id)) - Number(missiles.has(b.id)) ||
              nearestFirst(a, b),
          )[0]
      : undefined
    // A volley aimed at the port also hits every ship waiting by the
    // exit. Disperse before returning fire, including between salvos.
    const barrage = dock && portUnderFire(f, dock) ? dock : undefined
    if (barrage && inBlast(r, barrage)) {
      // Finish crossing even if a target comes into range mid-turn.
      if (order.kind !== 'move' || r.own!.status?.pathBlocked || inBlast(order.destination, barrage))
        muster(f, r, barrage, occupied, barrage)
      continue
    }
    // A passing destroyer can fire on the bank without stopping the
    // column for each rifleman that comes briefly into view.
    const passing = order.kind === 'move' && !r.own!.status?.pathBlocked && !openSea(f, r, basin)
    // An Aegis can intercept on the move. Giving it a fresh target
    // on every scan would pin it to the shipyard exit through a salvo.
    if (passing && airRange) continue
    if (aircraft?.combat?.missile) missiles.add(aircraft.id)
    const direct =
      aircraft ||
      hostile.filter((e) => f.armed(e) && inRange(e)).sort(nearestFirst)[0] ||
      (!passing && shore.filter((e) => inRange(e) && canFire(f, e, r)).sort(nearestFirst)[0])
    if (direct) {
      shoot(direct)
      continue
    }
    if (airRange) {
      // Flak ships provide cover from behind the line. Never trail a
      // returning plane or pursue carriers with a short surface gun.
      const anchor = (dock && f.airPost && distance(dock, f.airPost) < 26 ** 2 ? dock : capital) ?? dock
      if (anchor) muster(f, r, anchor, occupied, barrage)
      else if (order.kind === 'attack') issue(r, 'order:stop')
      continue
    }
    const targetsAtSea = threat
      .filter((e) => canFire(f, r, e))
      .sort((a, b) => Number(f.armed(b)) - Number(f.armed(a)) || close(a, b))
    const target = targetsAtSea[0]
    const opposition = threat.filter((e) => escort(e) && distance(e, target ?? r) <= 16 ** 2).length
    // An escort still clearing the shelled exit cannot move with the
    // group yet. Wait for it to reach the harbour before setting off.
    const support = local.filter(
      (s) =>
        escort(s) &&
        s.hp * 2 >= s.maxHp &&
        distance(r, s) <= 10 ** 2 &&
        !s.own!.status?.pathBlocked &&
        !inBlast(s, barrage),
    ).length
    const required = Math.min(4, Math.max(2, opposition + 1))
    // A vessel in another sea, a ship receiving repairs, or a distant
    // cruiser cannot support the first destroyer through a choke point.
    // Losing the yard between launches must not release a single
    // destroyer into the enemy fleet while its replacement is built.
    const regroup = dock ?? capital ?? (target && f.count('yard') && f.miners.length ? r : undefined)
    if (regroup && support < required && (!capital || target)) {
      // A nearly complete group already crossing the strait must
      // not turn back when one escort drops out for repairs.
      if (passing || (support >= 2 && order.kind === 'move' && !r.own!.status?.pathBlocked)) continue
      const nearby = threat.find(inRange)
      if (nearby) {
        shoot(nearby)
        continue
      }
      muster(f, r, barrage ?? capital ?? regroup, occupied, barrage)
      continue
    }
    if (target) {
      if (inRange(target)) {
        shoot(target)
        continue
      }
      approachFleet(f, r, target, range, shore, occupied, barrage)
      continue
    }
    if (!f.idle(r)) continue
    if (capital) {
      if (distance(capital, r) > 7 ** 2) move(r, capital, true)
      continue
    }
    const coast = f.approach(r, objective, 25)
    if (coast && distance(r, coast) > 4 ** 2) move(r, coast, true)
  }
}
