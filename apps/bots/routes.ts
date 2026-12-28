import { building, CELL } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'

type Hazard = { at: Point; radius: number; base?: boolean; mobile?: boolean; bombardment?: boolean }

// Only public starts and this seat's own sightings. Air transports
// care about AA on the flight, but the landing must be safe on foot too.
function hazards(f: Front, air: boolean) {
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
    if (r.combat?.disabled || r.combat?.phasing || profile.worker || r.combat?.missile) continue
    let range = 0
    const weapons = r.combat?.deployed && d.alternate ? [d.alternate] : profile.guns
    for (const gun of weapons) {
      const meta = gun && f.b.weapons[gun]
      if (!meta || meta.electricAssault) continue
      const weapon = f.b.guns[gun]!
      if (air ? meta.air : meta.ground && weapon.verses.none) range = Math.max(range, weapon.range / CELL)
    }
    if (f.tag(r.type, 'open') && (r.combat?.passengers || r.type === 'nabnkr'))
      range = Math.max(range, air ? (r.type === 'bfrt' ? 8 : 0) : 7)
    if (!range) continue
    zones.push({
      at: f.center(r),
      radius: range + (building(d) ? 2 : 1.5),
      mobile: !building(d),
      bombardment: d.marine && range >= 16,
    })
  }
  return zones
}

const ground = new WeakMap<Front, Hazard[]>()
const sky = new WeakMap<Front, Hazard[]>()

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
  const cache = air ? sky : ground
  let zones =
    mission === 'spy'
      ? f.enemies
          .filter((r) => f.tag(r.type, 'detect-disguise') && !r.combat?.disabled)
          .map((r): Hazard => ({ at: r, radius: Math.max(4, f.products[r.type]!.sensors) }))
      : cache.get(f)
  // A crew's last sightings must not change another mission's cached hazards.
  if (avoid.length) {
    if (!zones) cache.set(f, (zones = hazards(f, air)))
    zones = zones.concat(avoid)
  }
  function obstruction(a: Point, b: Point, goal: Point) {
    const dx = b.x - a.x,
      dy = b.y - a.y
    const length = dx * dx + dy * dy
    let first: Hazard | undefined,
      best = Infinity
    if (!zones) cache.set(f, (zones = hazards(f, air)))
    for (const zone of zones) {
      const { at } = zone
      // Hovercraft often have to skirt terrain on the way to a landing.
      // Leave room for that deviation near an enemy starting position.
      const buffer = movement === 'hover' && zone.radius >= 16 ? 10 : 4
      const transit =
        mission === 'neutral' &&
        (movement === 'hover' || air) &&
        zone.base &&
        zone.radius >= 12 &&
        distance(goal, at) > (zone.radius + buffer) ** 2
      // A slow anti-structure salvo cannot police every footpath within
      // a ship's strategic reach. Keep a buffer at the actual shore.
      const radius = mission === 'bridge' && zone.bombardment ? 9 : zone.radius + (transit ? buffer : 0)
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
  return (from: Point, goal: Point, unit?: Row): Point | undefined => {
    if (!f.connected(movement, from, goal)) return
    const hit = obstruction(from, goal, goal)
    const order = unit?.own?.order
    // Complete a short course correction before turning back towards
    // shore. Otherwise terrain can push a hovercraft into the same base
    // every time the straight segment briefly clears the perimeter.
    const turning =
      mission === 'neutral' &&
      movement === 'hover' &&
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
      !obstruction(p, goal, goal)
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
}
