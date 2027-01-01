import { nearest, partners, ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, groundReach, type Front } from './front.js'
import { repairLane } from './bridges.js'

export type Cover = { at: Point; range: number; weight: number }

// The advance order and the guards clearing its road must choose the
// same front when a bridge, cliff or foundation cuts the preferred route.
export function columnGoal(f: Front, r: Row, goal: Point, sites: Row[]) {
  const range = Math.max(1, groundReach(f, r))
  const direct = f.roads.approach(r, goal, range)
  if (direct) return direct
  for (const site of sites) {
    const at = f.roads.approach(r, nearest(r, site, f.products[site.type]!), range)
    if (at) return at
  }
  for (const p of f.starts) {
    if (f.visible(p)) continue
    const at = f.roads.approach(r, p, 3)
    if (at) return at
  }
  return undefined
}

// Do not replace a failed march with a point six cells closer in a
// straight line. The first leg out of a cul-de-sac can face away from
// the enemy. Use a real route, and try the next front if there is none.
export function columnAdvance(f: Front, r: Row, goal: Point, sites: Row[]) {
  const movement = f.units[r.type]!.movement
  if (
    f.products[r.type]!.group !== 'vehicle' ||
    movement === 'air' ||
    f.roads.vehicleObstacles().has(r.y * f.b.width + r.x)
  )
    return f.approach(r, goal, 6)
  const stuck = r.own!.status?.pathBlocked
  const at = columnGoal(f, r, goal, sites)
  // A building's centre identifies a shared attack order for the rest
  // of the column. Keep it only if the column can reach its perimeter.
  if (at && at !== goal && !stuck && f.connected(movement, r, goal)) {
    for (const site of sites) {
      const box = f.products[site.type]!
      if (!distance(goal, nearest(goal, site, box)) && distance(at, nearest(at, site, box)) <= 2)
        return goal
    }
  }
  if (!at || !stuck || distance(r, at) <= 8 ** 2) return at
  const path = f.roads.path(r, at)
  if (!path) return
  const busy = f.blocked()
  const repair = f.gaps.size && repairLane(f)
  for (let i = Math.min(6, path.length) - 1; i >= 1; i--) {
    const step = path[i]!
    const k = step.y * f.b.width + step.x
    if (busy.has(k) || step.under || (repair && repair.has(k))) continue
    busy.add(k)
    return step
  }
  return at
}

// A partner in a four-pair melee can help the attack, but a third
// party can still enter our base. Release the picket in the final duel.
export function multipleRivals({ b, h, info, starts }: Front) {
  if (starts.length < 2) return false
  let first = 0
  for (let player = 1; player <= b.starts.length; player++) {
    if (partners(b.teams, info.player, player) || h.eliminatedPlayers.includes(player)) continue
    if (first && !partners(b.teams, first, player)) return true
    first = player
  }
  return false
}

export function coverage(f: Front, e: Row): Cover | undefined {
  const d = f.profile[e.type]!
  if (d.worker || e.combat?.missile || (!d.range && !e.combat?.passengers)) return
  if (!e.combat?.passengers && !d.guns.some((id) => id && f.b.weapons[id]?.ground)) return
  return {
    at: f.center(e),
    range: Math.ceil(Math.max(e.combat?.passengers ? 7 : 0, d.range)) + 2,
    weight:
      f.products[e.type]!.group === 'defense'
        ? 36
        : e.type === 'sref'
          ? 23
          : e.combat?.deployed
            ? 18
            : f.products[e.type]!.group === 'vehicle'
              ? 10
              : 4,
  }
}

// Estimate exposure along a leg, not just at its destination. A gun can
// cover the road even when the refinery behind it looks undefended.
export function clearance(a: Point, b: Point, p: Point) {
  const x = b.x - a.x,
    y = b.y - a.y
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / Math.max(1, x * x + y * y)))
  return Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y)
}

// One common waypoint per column. Normal pathfinding still handles
// terrain and the advance mission persists until the bend is reached.
export function approachLane(
  f: Front,
  lead: Row,
  rush: boolean,
  last: Point | undefined,
  known: Iterable<Cover>,
) {
  const { home, objective, units, armedEnemies, starts } = f
  const length = Math.sqrt(distance(home, objective))
  if (length < 26 || !f.land) return objective
  const defenses = [...known].filter((d) => !f.visible(d.at))
  for (const e of armedEnemies) {
    const d = coverage(f, e)
    if (d && distance(home, e) < (length + 30) ** 2) defenses.push(d)
  }
  for (const h of f.h.hazards ?? [])
    if (h.intensity && h.until > f.tick + 90) defenses.push({ at: h.at, range: h.range + 1, weight: 24 })
  const target = starts
    .filter((p) => distance(p, objective) <= 22 ** 2)
    .sort((a, b) => distance(a, objective) - distance(b, objective))[0]
  const other = starts.filter((p) => p !== target)
  const probe = rush || (!!last && !f.visible(objective))
  function cost(via: Point) {
    let score = (Math.sqrt(distance(home, via)) + Math.sqrt(distance(via, objective)) - length) * 0.75
    // A tank opens fire before reaching the building. Truncate the last
    // leg so a tower on the far side does not penalise every lane equally.
    const origin = via === objective ? home : via
    const k = Math.min(1, 5 / Math.max(1, Math.sqrt(distance(origin, objective))))
    const end = {
      x: objective.x + (origin.x - objective.x) * k,
      y: objective.y + (origin.y - objective.y) * k,
    }
    for (const { at, range, weight } of defenses) {
      const gap =
        via === objective
          ? clearance(home, end, at)
          : Math.min(clearance(home, via, at), clearance(via, end, at))
      if (gap < range) score += weight * (1 - gap / range)
    }
    for (const p of other)
      if (Math.min(clearance(home, via, p), clearance(via, objective, p)) < 16) score += 65
    if (last && distance(last, via) < 16 ** 2) score += 10
    return score
  }
  let best = objective,
    score = cost(objective)
  const x = (objective.x - home.x) / length,
    y = (objective.y - home.y) / length
  const side = f.info.player % 2 ? 1 : -1
  // An attack-move aimed past the yard can meet the front garrison
  // before turning at all. Bend early enough to clear its sight radius.
  const width = rush ? Math.min(28, length * 0.43) : Math.min(23, length * 0.36)
  const movement = units[lead.type]!.movement
  if (probe) score += 28
  // Try the surveyed mining flank on the opening approach. Exposed or
  // excessively circuitous legs still lose to the normal lane search.
  const flank = f.mapPlan?.flank
  if (
    flank &&
    target &&
    !last &&
    f.tick < 15000 &&
    distance(objective, flank) < 33 ** 2 &&
    f.connected(movement, lead, flank) &&
    // Ore prevents construction but vehicles can drive over it.
    !f.roads.vehicleObstacles().has(flank.y * f.b.width + flank.x)
  ) {
    const value = cost(flank) - 18
    if (value < score) {
      const path = f.roads.path(lead, flank)
      if (path && path.length < length * 1.4) {
        best = flank
        score = value
      }
    }
  }
  if (score < 4) return best
  function checkLanes(offset: number) {
    let reachable = false
    for (const ahead of rush ? [0.48, 0.62] : [0.76, 0.55, 0.98, 1.12])
      for (const sign of [side, -side]) {
        const aim = {
          x: Math.round(home.x + length * x * ahead - offset * y * sign),
          y: Math.round(home.y + length * y * ahead + offset * x * sign),
        }
        let point: Point | undefined
        for (let n = 0; n <= 4 && !point; n++)
          for (const p of ring(aim, 1, 1, n)) {
            if (!f.connected(movement, lead, p) || f.blocked().has(p.y * f.b.width + p.x)) continue
            point = p
            break
          }
        if (!point) continue
        reachable = true
        const value = cost(point)
        if (value < score) {
          best = point
          score = value
        }
      }
    return reachable
  }
  // On a long, narrow battlefield both wide bends can be off the map.
  // Try a tighter approach only if neither side was passable. Keep the
  // normal exposure test and the wider clearance on multi-front maps.
  const reachable = checkLanes(width)
  if (!reachable && rush && f.b.starts.length === 2 && length > 70) checkLanes(width * 0.55)
  return best
}

// A column can stretch by several firing cycles on the first leg.
// Wait only for nearby vehicles still advancing to this same waypoint.
export function regroupAtTurn(
  f: Front,
  column: Row[],
  turn: Point | undefined,
  waited: Map<number, number>,
) {
  if (
    !turn ||
    f.tick < 14000 ||
    column.length < 4 ||
    distance(turn, f.home) <= 24 ** 2 ||
    distance(turn, f.objective) <= 17 ** 2
  )
    return
  const lead = column.filter((r) => distance(r, turn) < 6 ** 2 && f.idle(r) && !r.combat?.shield)
  if (!lead.length || f.armedEnemies.some((e) => distance(turn, e) < 16 ** 2)) return
  const following = column.filter((r) => {
    const m = r.own!.status?.mission
    return m?.kind === 'advance' && distance(m.target, turn) < 6 ** 2 && distance(r, turn) < 22 ** 2
  })
  if (
    lead.length + following.length < 4 ||
    following.filter((r) => distance(r, turn) > 7 ** 2).length < 2
  )
    return
  const since = Math.min(...lead.map((r) => waited.get(r.id) ?? f.tick))
  if (f.tick - since >= 120) return
  for (const r of lead) {
    waited.set(r.id, since)
    f.assigned.add(r.id)
  }
}

// Increase the fresh fighting group while replacement tanks are flowing.
// A stalled factory or a long wait must not leave the last army at home.
export function columnSize(f: Front) {
  if (f.tick < 18000 || !f.land || !f.has('factory')) return 0
  const growth = Math.min(7, 1 + Math.floor((f.tick - 18000) / 6000))
  return 5 + growth + (f.style === 'marshal' ? 1 : f.style === 'vanguard' ? -1 : 0)
}
