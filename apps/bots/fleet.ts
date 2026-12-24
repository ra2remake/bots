import { CELL, nearest, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { strategicValue } from './missions.js'
import { canFire } from './defense.js'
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

// Ships have different engagement rules. A submerged escort cannot
// bombard a shore, and a carrier should fire from stand-off distance.
export function fleet(f: Front, targets: Row[]) {
  const { force, products, units, assigned, enemies, tag, objective, issue, move } = f
  const ships = force.filter((r) => products[r.type]!.group === 'naval' && !assigned.has(r.id))
  const capital = ships.find((r) => tag(r.type, 'artillery'))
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
  for (const r of ships) {
    assigned.add(r.id)
    const d = products[r.type]!,
      artillery = tag(r.type, 'artillery')
    const radius = Math.max(
      ...[...units[r.type]!.weapons, d.secondary].map((id) => (f.b.guns[id]?.range ?? 0) / CELL),
    )
    const nearby = hostile
      .filter((p) => distance(p, r) <= (radius + 3) ** 2)
      .sort((a, b) => distance(r, a) - distance(r, b))
    const counter =
      !artillery &&
      siege &&
      f.siegeFleet.includes(siege) &&
      canFire(f, r, siege) &&
      (distance(r, siege) <= radius ** 2 ||
        (!artillery && f.connected(units[r.type]!.movement, r, siege)))
    const target = counter
      ? siege
      : artillery
        ? bombard(f, r, targets, hostile, radius)
        : (d.waterTarget === 'never'
            ? airborne
            : [
                ...nearby,
                siege,
                ...hostile.filter((p) => !capital || distance(capital, p) <= 20 ** 2),
                capital ? undefined : enemyYard,
              ]
          ).find(
            (p): p is Row =>
              !!p &&
              canFire(f, r, p) &&
              (distance(r, p) <= radius ** 2 ||
                (d.waterTarget !== 'never' && f.connected(units[r.type]!.movement, r, p))),
          )
    if (target === null) continue
    if (target) {
      // A firing flash gives a short-lived position. Sail to it first.
      if (
        !artillery &&
        distance(r, target) > (radius + 3) ** 2 &&
        f.h.temporary?.includes(target.y * f.b.width + target.x)
      ) {
        move(r, target, true)
        continue
      }
      const order = r.own!.order
      if (order.kind !== 'attack' || order.target !== target.id)
        issue(r, 'order:attack', { target: target.id })
      continue
    }
    if (!f.idle(r) || (artillery && targets.length)) continue
    // Keep the first escorts in mutual detection range until reinforced.
    if (
      f.tick < 24000 &&
      !capital &&
      ships.length < 4 &&
      f.my.some((p) => products[p.type]!.producers.includes('naval'))
    )
      continue
    if (!artillery && capital) {
      if (distance(capital, r) > 7 ** 2) move(r, capital, true)
      continue
    }
    const coast = f.approach(r, objective, 25)
    if (!coast) continue
    if (artillery) {
      // Keep the shore in range, choosing the closest safe firing tile.
      const safe = [...ring(objective, 1, 1, Math.floor(radius * 0.7))]
        .filter((p) => f.connected(units[r.type]!.movement, r, p))
        .sort((a, b) => distance(a, r) - distance(b, r))[0]
      const at = safe ?? coast
      if (distance(r, at) > 2 ** 2) move(r, at, !tag(r.type, 'manual-fire'))
    } else if (distance(r, coast) > 4 ** 2) move(r, coast, true)
  }
}
