import { building, CELL } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'

type Hazard = { at: Point; radius: number; base?: boolean; mobile?: boolean }

function weaponReach(f: Front, r: Row, air: boolean, crew: boolean) {
  const d = f.products[r.type]!
  const profile = f.profile[r.type]!
  if (r.combat?.disabled || r.combat?.phasing || r.combat?.missile || (!crew && profile.worker)) return 0
  const weapons = r.combat?.deployed && d.alternate ? [d.alternate] : profile.guns
  let range = 0
  for (const gun of weapons) {
    const meta = gun && f.b.weapons[gun]
    if (!meta || meta.electricAssault) continue
    const weapon = f.b.guns[gun]!
    if (!(air ? meta.air : meta.ground && weapon.verses.none)) continue
    // Long, unguided salvos cannot police a footpath. An escort or a
    // second anti-personnel weapon on the same unit still counts.
    if (crew && meta.missile && !meta.homing && weapon.range >= 14 * CELL) continue
    range = Math.max(range, weapon.range / CELL)
  }
  if (
    (f.tag(r.type, 'open') || f.tag(r.type, 'garrison')) &&
    (r.combat?.passengers || r.type === 'nabnkr')
  )
    range = Math.max(range, air ? (r.type === 'bfrt' ? 8 : 0) : 7)
  return range
}

export const crewReach = (f: Front, r: Row) => weaponReach(f, r, false, true)

// Only public starts and this seat's own sightings. Air transports
// care about AA on the flight, but the landing must be safe on foot too.
function hazards(f: Front, air: boolean, walking: boolean) {
  const zones: Hazard[] = []
  for (const at of f.starts) {
    const radius = Math.min(16, Math.sqrt(distance(f.home, at)) * 0.45)
    if (radius > 3) zones.push({ at, radius, base: true })
  }
  for (const r of f.enemies) {
    const d = f.products[r.type]!
    const profile = f.profile[r.type]!
    if (
      d.group === 'structure' &&
      (profile.yard || profile.factory || profile.refinery || f.provides(r.type, 'barracks'))
    )
      zones.push({ at: f.center(r), radius: 10, base: true })
    const range = weaponReach(f, r, air, walking)
    if (!range) continue
    const waiting = walking && !r.combat?.moving && !r.combat?.warming && !f.attackers.has(r.id)
    zones.push({
      at: f.center(r),
      radius: range + (building(d) ? 2 : waiting ? 2.5 : 1.5),
      mobile: !building(d),
    })
  }
  return zones
}

const ground = new WeakMap<Front, Hazard[]>()
const sky = new WeakMap<Front, Hazard[]>()
const foot = new WeakMap<Front, Hazard[]>()

// Try the direct segment first, then a single bend on either side of
// the nearest obstacle. No secondary pathfinder. Terrain connectivity
// (including known broken bridges) is still checked by the seat.
export function passage(
  f: Front,
  movement: string,
  mission: 'neutral' | 'engineer' | 'assault' | 'spy' | 'bridge' = 'neutral',
  avoid: readonly Hazard[] = [],
) {
  const air = movement === 'air'
  const walking =
    movement === 'foot' && (mission === 'neutral' || mission === 'engineer' || mission === 'bridge')
  const cache = air ? sky : walking ? foot : ground
  let zones =
    mission === 'spy'
      ? f.enemies
          .filter((r) => f.tag(r.type, 'detect-disguise') && !r.combat?.disabled)
          .map((r): Hazard => ({ at: r, radius: Math.max(4, f.products[r.type]!.sensors) }))
      : cache.get(f)
  // A crew's last sightings must not change another mission's cached hazards.
  if (avoid.length) {
    if (!zones) cache.set(f, (zones = hazards(f, air, walking)))
    zones = zones.concat(avoid)
  }
  function obstruction(a: Point, b: Point, goal: Point) {
    const dx = b.x - a.x,
      dy = b.y - a.y
    const length = dx * dx + dy * dy
    const left = Math.min(a.x, b.x),
      top = Math.min(a.y, b.y),
      right = Math.max(a.x, b.x),
      bottom = Math.max(a.y, b.y)
    let first: Hazard | undefined,
      best = Infinity
    if (!zones) cache.set(f, (zones = hazards(f, air, walking)))
    for (const zone of zones) {
      const { at } = zone
      // Skip distant guns before computing segment projections. A base
      // can also have a transit margin of up to ten cells.
      const pad = zone.radius + (zone.base ? 10 : 0)
      if (at.x < left - pad || at.x > right + pad || at.y < top - pad || at.y > bottom + pad) continue
      // Hovercraft often have to skirt terrain on the way to a landing.
      // Leave room for that deviation near an enemy starting position.
      const buffer = movement === 'hover' && zone.radius >= 16 ? 10 : 4
      const transit =
        mission === 'neutral' &&
        (movement === 'hover' || air) &&
        zone.base &&
        zone.radius >= 12 &&
        distance(goal, at) > (zone.radius + buffer) ** 2
      const radius = zone.radius + (transit ? buffer : 0)
      // Only a raid can enter its destination base. A turret protecting
      // that same base still blocks the route.
      if (zone.base && mission !== 'neutral' && distance(goal, at) < 21 ** 2) continue
      // Commandos can fight a patrol. Engineers and helicopters cannot.
      if (mission === 'assault' && !air && zone.mobile) continue
      const x = at.x - a.x,
        y = at.y - a.y
      const dot = x * dx + y * dy
      if (dot <= 0 && length && x * x + y * y <= radius ** 2 && distance(b, at) > radius ** 2) continue
      const t = length ? Math.max(0, Math.min(1, dot / length)) : 0
      if (t >= best || (x - t * dx) ** 2 + (y - t * dy) ** 2 > radius ** 2) continue
      first = zone
      best = t
    }
    return first
  }
  // A safe bearing can lead to a very different walk around a cliff.
  // Check the actual path against visible guns and earlier sightings.
  // A crew already in range may move out, but must not walk closer.
  function exposed(a: Point, b: Point, committed = false) {
    if (!walking || !distance(a, b)) return
    if (!zones) cache.set(f, (zones = hazards(f, air, walking)))
    let path: Point[] | null | undefined
    for (const zone of zones) {
      if (zone.base) continue
      if (path === undefined) path = f.roads.walk(a, b)
      if (!path) return null
      if (!path.length) return
      // Leave a wide corridor when choosing a route. Once moving, a
      // newly built static gun clipping just the outermost step of that
      // margin needn't stop a runner in the open. Patrols can give chase.
      const radius = committed && zone.mobile === false ? zone.radius - Math.SQRT2 : zone.radius
      const start = distance(a, zone.at)
      if (start > (radius + Math.SQRT2 * path.length) ** 2) continue
      const limit = Math.min(radius ** 2, start)
      if (distance(b, zone.at) <= limit || path.some((p) => distance(p, zone.at) < limit)) return zone
    }
    return
  }
  function route(from: Point, goal: Point, unit?: Row): Point | undefined {
    if (!f.connected(movement, from, goal)) return
    const hit = obstruction(from, goal, goal) ?? exposed(from, goal)
    if (hit === null) return
    const order = unit?.own?.order
    // Complete a short course correction before turning back towards
    // shore. Otherwise terrain can push a hovercraft into the same base
    // every time the straight segment briefly clears the perimeter.
    const turning =
      (walking || (mission === 'neutral' && movement === 'hover')) &&
      order?.kind === 'move' &&
      distance(from, order.destination) < 24 ** 2 &&
      distance(order.destination, goal) > 5 ** 2 &&
      distance(order.destination, goal) < distance(from, goal)
    // A distant order can send a hovercraft the long way around a
    // coastline. If it is actually closing on a base despite a safe
    // bearing, give it a short leg along the intended course.
    const step = unit?.combat?.moving
    const drift =
      !hit &&
      !turning &&
      mission === 'neutral' &&
      movement === 'hover' &&
      step &&
      distance(from, goal) > 25 ** 2 &&
      f.starts.some((p) => {
        const gap = distance(p, from)
        return gap < 30 ** 2 && distance(p, step) < gap && distance(p, goal) > gap
      })
    if (!hit && !turning && !drift) return goal
    if (hit && obstruction(goal, goal, goal)) return
    const clear = (p: Point) =>
      f.connected(movement, from, p) &&
      (air || !f.foundations().has(p.y * f.b.width + p.x)) &&
      !obstruction(from, p, goal) &&
      !obstruction(p, goal, goal) &&
      exposed(from, p) === undefined &&
      exposed(p, goal) === undefined
    if (drift) {
      const t = 18 / Math.sqrt(distance(from, goal))
      const leg = {
        x: Math.round(from.x + (goal.x - from.x) * t),
        y: Math.round(from.y + (goal.y - from.y) * t),
      }
      if (clear(leg)) return leg
    }
    if (order?.kind === 'move' && distance(from, order.destination) > 2 && clear(order.destination))
      return order.destination
    if (!hit) return goal
    const length = Math.sqrt(distance(from, goal))
    if (!length) return
    const dx = (goal.x - from.x) / length,
      dy = (goal.y - from.y) / length
    let best: Point | undefined,
      cost = Infinity
    // A helicopter can take a wider arc around an incoming flak track.
    // Keep walking detours short enough to beat a moving patrol.
    for (const margin of air || movement === 'hover' ? [3, 8, 15, 22] : [3, 8, 15])
      for (const side of [-1, 1]) {
        const offset = side * (hit.radius + margin)
        const p = { x: Math.round(hit.at.x + dy * offset), y: Math.round(hit.at.y - dx * offset) }
        const total = Math.sqrt(distance(from, p)) + Math.sqrt(distance(p, goal))
        if (total < cost && total <= length + (air ? 60 : 38) && clear(p)) {
          cost = total
          best = p
        }
      }
    return best
  }
  // A local retreat can end inside the safety margin if it moves away
  // from the gun. Check each step, and never rely on a second waypoint.
  function safeExit(from: Point, to: Point, committed = false) {
    return walking && f.connected(movement, from, to) && exposed(from, to, committed) === undefined
  }
  return Object.assign(route, { safeExit })
}
