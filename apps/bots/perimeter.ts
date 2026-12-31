import { nearest, ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, localAreas, type Front } from './front.js'
import { canFire } from './defense.js'

export type AirPost = Point & { until: number }

// Intercept on the way in. A Hornet can release its bomb five cells
// short of the refinery, well before it crosses the construction yard.
// Remember the approach between sorties, never the unseen aircraft.
export function watchAir(f: Front, previous?: AirPost): AirPost | undefined {
  const last = previous && previous.until > f.tick ? previous : undefined
  // The same coastal screen can intercept cruise missiles. If the
  // launcher is in fog, only use a salvo actually seen on approach.
  // Do not pull deployed guards away from the yard for a passing
  // missile ship that cannot yet fire at any part of this base.
  const ships = f.siegeFleet.filter(
    (r) =>
      f.tag(r.type, 'carrier') ||
      (f.tag(r.type, 'manual-fire') &&
        f.my.some(
          (s) =>
            f.profile[s.type]!.asset &&
            distance(r, nearest(r, s, f.products[s.type]!)) <= f.profile[r.type]!.range ** 2,
        )),
  )
  const planes = f.enemies.filter(
    (r) =>
      f.units[r.type]!.movement === 'air' &&
      !r.combat?.parked &&
      !r.combat?.missile &&
      !r.combat?.deployed &&
      f.armed(r) &&
      !f.tag(r.type, 'recon-plane') &&
      distance(f.home, r) < 36 ** 2,
  )
  const hornet = planes.find((r) => f.tag(r.type, 'carrier-plane'))
  // A single heavy bomber can loiter over a power plant and strip the
  // whole base of static coverage. Track its approach before the third one.
  const raid = planes.length >= 3 || planes.some((r) => f.tag(r.type, 'bomber'))
  const salvo =
    !ships.length && !hornet && !raid
      ? f.enemies.filter(
          (r) => r.combat?.missile && r.combat.missile.progress > 0 && distance(r, f.home) < 30 ** 2,
        )
      : []
  if (!ships.length && !hornet && !raid && salvo.length < 2) return last
  const until = f.tick + 1200
  if (last && !ships.length && [...planes, ...salvo].some((r) => distance(r, last) < 18 ** 2))
    return { ...last, until }
  // A sortie over a captured oil field calls for interception too. Keep
  // the yard and ore economy ahead of outposts and ignore distant ships.
  const sites = f.my.filter(
    (r) =>
      (f.profile[r.type]!.asset || (!ships.length && f.tag(r.type, 'tech-site'))) &&
      !r.combat?.construction?.reverse,
  )
  const threats = ships.length ? ships : hornet ? [hornet] : salvo.length ? salvo : planes
  let best = Infinity,
    post: Point | undefined
  for (const source of threats)
    for (const site of sites) {
      const at = f.center(site)
      const gap = distance(at, source)
      if (gap > (ships.length ? 31 : hornet || salvo.length ? 20 : 14) ** 2) continue
      const outpost = !f.profile[site.type]!.asset
      if (outpost && gap > 10 ** 2) continue
      const score =
        Math.sqrt(gap) +
        (outpost ? 12 : 0) -
        (f.tag(site.type, 'refinery') ? 8 : 0) -
        (f.attackers.get(source.id) === site ? 12 : 0)
      if (score >= best) continue
      const k = Math.min(1, 6 / Math.max(1, Math.sqrt(gap)))
      post = { x: Math.round(at.x + (source.x - at.x) * k), y: Math.round(at.y + (source.y - at.y) * k) }
      best = score
    }
  if (!post) return last
  if (last && distance(last, post) <= 4 ** 2) return { ...last, until }
  return { ...post, until }
}

// Repair IFVs and loaded transports cannot count as mobile batteries.
export function mobileAA(f: Front, r: Row) {
  return (
    f.products[r.type]!.group === 'vehicle' &&
    f.units[r.type]!.movement !== 'air' &&
    f.tag(r.type, 'antiair') &&
    !r.combat?.passengers &&
    !r.own?.status?.firstPassenger
  )
}

// A repair IFV can follow a column but cannot cover it against air.
// Pull a damaged straggler back under a working battery before a crush
// or a ground focus order sends it farther into the open.
export function seekAirCover(f: Front) {
  if (f.h.low || !f.armor.length) return
  const aircraft = f.armedEnemies.filter(
    (e) =>
      f.units[e.type]!.movement === 'air' &&
      !e.combat?.parked &&
      !e.combat?.deployed &&
      !e.combat?.missile &&
      !f.tag(e.type, 'transport') &&
      f.profile[e.type]!.range,
  )
  if (!aircraft.length) return
  for (const r of f.armor) {
    const order = r.own!.order
    if (
      f.assigned.has(r.id) ||
      r.combat?.deployed ||
      r.combat?.shield ||
      (f.near(r) && order.kind !== 'move') ||
      r.hp * 10 > r.maxHp * 7 ||
      f.profile[r.type]!.airRange ||
      f.repairCar(r) ||
      !aircraft.some((e) => distance(r, e) <= (f.profile[e.type]!.range + 4) ** 2) ||
      f.armor.some((u) => u !== r && !f.repairCar(u) && distance(u, r) <= 10 ** 2)
    )
      continue
    const battery = f.my
      .filter(
        (s) =>
          f.products[s.type]!.group === 'defense' &&
          f.profile[s.type]!.airRange &&
          f.ready(s) &&
          distance(s, r) <= 36 ** 2 &&
          distance(s, f.home) < distance(r, f.home) &&
          f.connected(f.units[r.type]!.movement, r, s),
      )
      .sort((a, b) => distance(r, a) - distance(r, b))[0]
    if (!battery || distance(r, battery) <= (f.profile[battery.type]!.airRange - 2) ** 2) continue
    // Entering the base perimeter is not enough. Finish the retreat
    // before an enemy escort tempts the vehicle to turn back.
    if (
      order.kind === 'move' &&
      !r.own!.status?.pathBlocked &&
      distance(order.destination, battery) <= 6 ** 2
    ) {
      f.assigned.add(r.id)
      continue
    }
    if (f.near(r)) continue
    const d = f.products[battery.type]!
    const at = [...ring(battery, d.width, d.height, 2)]
      .filter((p) => {
        const key = p.y * f.b.width + p.x
        return (
          !f.driveways().has(key) &&
          !f.roads.bridgeLanes.has(key) &&
          !f.blocked().has(key) &&
          f.connected(f.units[r.type]!.movement, r, p)
        )
      })
      .sort((a, b) => distance(r, a) - distance(r, b))[0]
    if (at) f.move(r, at)
  }
}

// A packed infantry cell can strand an otherwise close guard behind
// the yard. Test each movement class once, sharing the local flood fill.
function approaches(f: Front, post: Point) {
  const cache = new Map<string, ReturnType<typeof localAreas>>()
  const soldiers = new Map<number, number>()
  const parked = new Set<number>()
  for (const r of f.rows) {
    if (r.combat?.moving) continue
    const key = r.y * f.b.width + r.x
    const mode = f.units[r.type]!.movement,
      group = f.products[r.type]!.group
    if (mode === 'foot' && group === 'infantry') soldiers.set(key, (soldiers.get(key) ?? 0) + 1)
    else if (group === 'vehicle' && mode !== 'air' && !(r.own && mobileAA(f, r))) parked.add(key)
  }
  return (r: Row) => {
    const mode = f.units[r.type]!.movement
    let area = cache.get(mode)
    if (!area) {
      const solid = f.roads.vehicleObstacles()
      area = localAreas(f.b, post, mode, 23, (x, y) => {
        const k = y * f.b.width + x
        return (
          solid.has(k) ||
          parked.has(k) ||
          (soldiers.get(k) ?? 0) >= (mode === 'foot' ? 3 : 1) ||
          (f.contested && f.beyondLine({ x, y }))
        )
      })
      cache.set(mode, area)
    }
    return area
  }
}

export function coverApproach(f: Front) {
  const post = f.airPost ?? f.bridgeHead
  if (!post) return
  const key = (p: Point) => p.y * f.b.width + p.x
  const lane = (p: Point) => f.roads.bridgeLanes.has(key(p)) || f.driveways().has(key(p))
  const guard = (r: Row) =>
    f.products[r.type]!.group === 'infantry' &&
    (f.tag(r.type, 'antiair') || (f.tag(r.type, 'basic') && !!f.products[r.type]!.alternate))
  const candidates = f.force.filter((r) => {
    const { order, status } = r.own!
    const mission = status?.mission
    if (
      f.assigned.has(r.id) ||
      r.combat?.landing ||
      (mission && mission.kind !== 'advance') ||
      distance(r, post) > 21 ** 2 ||
      !(mobileAA(f, r) || guard(r))
    )
      return false
    // Reclaim a local interceptor diverted to chase a returning
    // bomber, without breaking an expedition or a boarding order.
    if (
      mission &&
      !(f.airPost && mobileAA(f, r) && f.near(r) && distance(mission.target, f.home) <= 17 ** 2)
    )
      return false
    return (
      order.kind === 'idle' ||
      (order.kind === 'move' && (mission || distance(order.destination, post) <= 7 ** 2)) ||
      (order.kind === 'attack' && distance(r, post) <= 5 ** 2)
    )
  })
  const incoming = f.threats.filter(
    (e) => f.units[e.type]!.movement !== 'air' && !f.products[e.type]!.marine,
  )
  const airborne = f.threats.filter((e) => f.units[e.type]!.movement === 'air' && !e.combat?.parked)
  let positions: Point[] | undefined
  let paths: ReturnType<typeof approaches> | undefined
  const slots = f.airPost ? { rifle: 2, infantry: 4, vehicle: 3 } : { rifle: 1, infantry: 1, vehicle: 0 }
  const gap = (r: Row) => distance(r.own!.order.kind === 'move' ? r.own!.order.destination : r, post)
  // Keep units on station, then fill empty sectors with the closest
  // reserves. Never move a unit engaged in a ground fight.
  for (const r of candidates.sort((a, b) => gap(a) - gap(b) || a.id - b.id)) {
    const role = mobileAA(f, r) ? 'vehicle' : f.tag(r.type, 'antiair') ? 'infantry' : 'rifle'
    if (!slots[role] || incoming.some((e) => distance(e, r) <= 8 ** 2)) continue
    const order = r.own!.order
    if (order.kind === 'attack') {
      slots[role]--
      continue
    }
    // Do not divert an active interceptor from a target already in
    // range just to occupy a predicted post between sorties.
    if (
      order.kind === 'idle' &&
      !f.products[r.type]!.alternate &&
      airborne.some((e) => distance(r, e) <= f.profile[r.type]!.airRange ** 2 && canFire(f, r, e))
    )
      continue
    if (
      order.kind === 'move' &&
      !r.own!.status?.pathBlocked &&
      !lane(order.destination) &&
      distance(order.destination, post) <= 7 ** 2
    ) {
      f.assigned.add(r.id)
      f.blocked().add(key(order.destination))
      slots[role]--
      continue
    }
    const radius = role === 'vehicle' ? Math.max(4, f.profile[r.type]!.airRange - 3) : 5
    if (order.kind === 'idle' && !lane(r) && distance(r, post) <= radius ** 2) {
      if (!r.combat?.deployed && f.products[r.type]!.alternate && role !== 'vehicle')
        f.issue(r, 'order:deploy', { deployed: true })
      else f.assigned.add(r.id)
      slots[role]--
      continue
    }
    // Blocked is sticky after a failed mission. Retry staggered by
    // unit, once the local route to a different station is clear.
    if (r.own!.fireAt != null) continue
    if (r.own!.status?.pathBlocked) {
      if (role === 'vehicle') f.assigned.add(r.id)
      if (Math.floor(f.tick / 15) % 6 !== r.id % 6) continue
    }
    if (!positions) {
      positions = []
      for (let n = 0; n <= 7; n++)
        for (const p of n ? ring(post, 1, 1, n) : [post])
          if (!lane(p) && !f.blocked().has(key(p)) && !incoming.some((e) => distance(p, e) <= 7 ** 2))
            positions.push(p)
    }
    const area = (paths ??= approaches(f, post))(r)
    const start = area(r)
    if (!start) continue
    const at = positions.find(
      (p) => distance(p, post) <= radius ** 2 && !f.blocked().has(key(p)) && area(p) === start,
    )
    if (!at) continue
    f.blocked().add(key(at))
    f.move(r, at)
    slots[role]--
  }
}
