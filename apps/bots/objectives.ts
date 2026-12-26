import { building, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { canFire } from './defense.js'
import { distance, type Front } from './front.js'

function alliedColumn(f: Front) {
  return f.teammates.filter(
    (r) =>
      f.products[r.type]!.group === 'vehicle' &&
      f.armed(r) &&
      f.units[r.type]!.movement !== 'air' &&
      !f.tag(r.type, 'miner'),
  )
}

export function supportingAttack(f: Front) {
  if (!f.teammates.length || distance(f.home, f.objective) < 32 ** 2) return false
  const near = alliedColumn(f).filter((r) => distance(r, f.objective) < 22 ** 2 && !f.near(r))
  // A nearby allied base should not be mistaken for an offensive column.
  return (
    near.length >= 3 &&
    !f.teammates.some((r) => f.profile[r.type]!.yard && distance(r, f.objective) < 24 ** 2)
  )
}

// Vehicles reach the same bend several decisions apart. A small change
// in the garrison at either base can otherwise send the tail of the
// column in the opposite direction. Read our own orders only.
export function columnTarget(
  f: Front,
  unit: Row,
  sites: Row[],
  turn: Point,
  wave: ReadonlySet<number>,
): Point | undefined {
  if (
    !f.teammates.length ||
    f.starts.length < 2 ||
    f.products[unit.type]!.group !== 'vehicle' ||
    distance(unit, turn) >= 8 ** 2 ||
    !wave.has(unit.id)
  )
    return
  const leads: Point[] = []
  for (const r of f.armor) {
    if (r === unit || !wave.has(r.id) || distance(unit, r) >= 23 ** 2) continue
    const mission = r.own!.status?.mission
    if (mission?.kind !== 'advance' || distance(unit, mission.target) <= 16 ** 2) continue
    const at = mission.target
    if (
      leads.some((p) => distance(p, at) < 4 ** 2) &&
      (sites.some((s) => distance(s, at) < 5 ** 2) ||
        f.starts.some((s) => distance(s, at) < 9 ** 2 && !f.visible(s)))
    )
      return at
    leads.push(at)
  }
  // The first arrivals can join a nearby allied column instead of
  // crossing the entire front to reach a marginally better target.
  if (
    distance(unit, f.objective) > 36 ** 2 &&
    !f.teammates.some((r) => f.profile[r.type]!.yard && distance(r, unit) < 22 ** 2) &&
    alliedColumn(f).filter((r) => distance(unit, r) < 18 ** 2).length >= 2
  )
    return sites.find((s) => distance(unit, s) < 32 ** 2)
  return undefined
}

// Two columns taking different roads can run into the same garrison
// several tanks apart. Let the lead vehicles wait outside contact for a
// partner moving towards the same objective. Never wait for a home guard.
export function waitForPartner(f: Front, column: Row[], waited: Map<number, number>) {
  if (!f.teammates.length || column.length < 3 || distance(f.home, f.objective) < 48 ** 2) return
  const gap = (r: Row) => distance(r, f.objective)
  if (gap(column[0]!) > 27 ** 2) return
  const front = column.filter((r) => gap(r) <= 27 ** 2 && !f.near(r) && !r.combat?.shield)
  if (!front.length || front.some((r) => f.armedEnemies.some((e) => distance(r, e) <= 12 ** 2))) return
  const since = Math.min(...front.map((r) => waited.get(r.id) ?? f.tick))
  if (f.tick - since >= 240) return
  const bases = f.teammates.filter((u) => f.profile[u.type]!.yard || f.profile[u.type]!.factory)
  const allies = alliedColumn(f).filter(
    (r) => gap(r) <= 43 ** 2 && !bases.some((p) => distance(p, r) < 19 ** 2),
  )
  if (allies.filter((r) => gap(r) <= 24 ** 2).length >= 2) return
  const following = allies.filter((r) => gap(r) > 27 ** 2)
  if (
    following.length < 2 ||
    (since === f.tick &&
      !following.some((r) => r.combat?.moving && distance(r.combat.moving, f.objective) < gap(r)))
  )
    return
  for (const r of front) {
    waited.set(r.id, since)
    if (!f.idle(r)) f.issue(r, 'order:stop')
    else f.assigned.add(r.id)
  }
}

// In a line of adjacent team starts, attacking the centre exposes both
// flanks. Compare the wings before committing to an unseen start, but
// leave a specific known target or a search after elimination alone.
function teamFront(f: Front) {
  const { starts, home, objective } = f
  if (
    !f.land ||
    !f.teammates.length ||
    starts.length < 2 ||
    f.visible(objective) ||
    !starts.some((p) => distance(p, objective) < 10 ** 2)
  )
    return
  const support = alliedColumn(f)
  function cost(p: Point) {
    const adjacent = starts.filter((q) => distance(p, q) > 10 ** 2 && distance(p, q) < 36 ** 2).length
    const covering = f.armedEnemies.filter(
      (r) => distance(p, r) < 18 ** 2 && !f.profile[r.type]!.worker,
    ).length
    const help = support.filter((r) => distance(p, r) < 22 ** 2 && !f.near(r)).length
    return (
      Math.sqrt(distance(home, p)) + 12 * adjacent + Math.min(30, covering * 4) - Math.min(24, help * 6)
    )
  }
  let score = cost(objective)
  for (const p of starts) {
    if (f.visible(p) || !f.connected('track', home, p)) continue
    const value = cost(p)
    if (value < score - 3) {
      f.objective = p
      score = value
    }
  }
}

// Do not steer the entire army at a remote captured derrick. Score a flank
// by its production value and local opposition, not the global enemy count.
export function objectives(f: Front) {
  const { enemies, home, units, profile, armedEnemies } = f
  const sites = enemies.filter((r) => profile[r.type]!.priority)
  if (!sites.length) {
    teamFront(f)
    return []
  }
  const support = alliedColumn(f)
  // Index defenders by the nine-row bands they can threaten. Preserve
  // observation order for identical floating-point sums and target ties.
  const bands: { x: number; y: number; weight: number }[][] = []
  for (const e of armedEnemies) {
    if (profile[e.type]!.worker) continue
    const defender = { x: e.x, y: e.y, weight: Math.min(9, units[e.type]!.cost / 100) }
    const band = Math.floor(e.y / 9)
    for (let i = Math.max(0, band - 1); i <= band + 1; i++) (bands[i] ??= []).push(defender)
  }
  function cost(r: Row) {
    const importance = profile[r.type]!.priority
    let guard = 0
    for (const defender of bands[Math.floor(r.y / 9)] ?? [])
      if (distance(r, defender) < 9 ** 2) guard += defender.weight
    // Prefer the front where a partner already has a column in contact.
    let help = 0
    for (const u of support) if (distance(u, r) < 18 ** 2) help++
    return (
      Math.sqrt(distance(r, home)) +
      guard -
      importance +
      (r.hp / r.maxHp) * 10 -
      (help >= 2 ? Math.min(24, help * 5) : 0)
    )
  }
  const targets = sites.map((r) => ({ r, cost: cost(r) })).sort((a, b) => a.cost - b.cost)
  const first = targets[0]?.r
  if (first) f.objective = f.center(first)
  return targets.map((t) => t.r)
}

// Use only visible contacts. Move a small reserve to the partner's line,
// leaving two vehicles at home. Never recall an offensive wave to do so.
export function reinforce(f: Front, wave: ReadonlySet<number>) {
  if (!f.teammates.length || f.threats.length || f.armor.length < 3) return
  const posts = f.teammates.filter(
    (r) => (f.profile[r.type]!.yard || f.profile[r.type]!.factory) && distance(r, f.home) <= 58 ** 2,
  )
  if (!posts.length) return
  const attackers = f.armedEnemies.filter(
    (e) =>
      f.units[e.type]!.movement !== 'air' &&
      f.profile[e.type]!.combatant &&
      !f.products[e.type]!.marine &&
      posts.some((p) => distance(e, p) <= 12 ** 2),
  )
  if (attackers.length < 2) return
  const reserve = f.armor.filter(
    (r) => !wave.has(r.id) && !r.combat?.deployed && r.hp * 2 >= r.maxHp && f.near(r),
  )
  const target = attackers.sort((a, b) => distance(a, f.home) - distance(b, f.home))[0]!
  const squad = reserve
    .filter(
      (r) =>
        !f.assigned.has(r.id) &&
        canFire(f, r, target) &&
        f.connected(f.units[r.type]!.movement, r, target),
    )
    .sort((a, b) => distance(a, target) - distance(b, target))
  for (const r of squad.slice(0, Math.max(0, Math.min(reserve.length - 2, 3)))) {
    const m = r.own!.status?.mission
    if (m?.kind === 'advance' && distance(m.target, target) <= 6 ** 2) f.assigned.add(r.id)
    else f.move(r, target, true)
  }
}

export function protectMines(f: Front) {
  const { mines, force, tag, home, armedEnemies, assigned } = f
  for (const mine of mines) {
    if (distance(mine, home) < 12 ** 2) continue
    const slave = f.profile[mine.type]!.slaveMine
    const attackers = armedEnemies.filter((e) => distance(mine, e) < 12 ** 2)
    if (!slave && !attackers.length) continue
    const escort = force
      .filter(
        (r) =>
          !assigned.has(r.id) &&
          (slave
            ? tag(r.type, 'basic') || tag(r.type, 'mutant')
            : tag(r.type, 'tank') && distance(r, mine) < 15 ** 2 && !f.threats.length) &&
          f.connected(f.units[r.type]!.movement, r, mine),
      )
      .sort((a, b) => distance(a, mine) - distance(b, mine))
    for (const r of escort.slice(0, slave && attackers.length ? 2 : 1)) {
      // An isolated defensive escort must not chase a miner into a turret.
      const victim = attackers.find(
        (e) =>
          (slave || (!building(f.products[e.type]!) && distance(r, e) < 10 ** 2)) && canFire(f, r, e),
      )
      const order = r.own!.order
      if (victim) {
        assigned.add(r.id)
        if (order.kind !== 'attack' || order.target !== victim.id)
          f.issue(r, 'order:attack', { target: victim.id })
      } else if (slave && distance(r, mine) > 6 ** 2) f.move(r, mine, true)
      else if (!attackers.length) assigned.add(r.id)
    }
  }
}

// Split a small force off to hit an uncovered mine or harvester. Do not
// raid through static defenses or pull units out of a current battle.
export function harass(f: Front, wave: Set<number>) {
  const { enemies, tag, armed, armor, force, threats, assigned, style } = f
  if (threats.length || armor.length < 3 || style === 'classic') return
  const prey = enemies.find(
    (r) =>
      (tag(r.type, 'miner') || tag(r.type, 'refinery')) &&
      !tag(r.type, 'worker') &&
      !enemies.some((e) => e !== r && armed(e) && !tag(e.type, 'worker') && distance(e, r) < 10 ** 2),
  )
  if (!prey) return
  const squad = force
    .filter(
      (r) =>
        !wave.has(r.id) &&
        !assigned.has(r.id) &&
        (tag(r.type, 'tank') || tag(r.type, 'magnet')) &&
        f.connected(f.units[r.type]!.movement, r, prey),
    )
    .sort((a, b) => distance(a, prey) - distance(b, prey))
  for (const r of squad.slice(0, 2)) {
    const order = r.own!.order
    if (order.kind === 'attack') {
      // The reserve must not recall this raider between two decisions.
      if (order.target === prey.id) assigned.add(r.id)
      continue
    }
    if (f.idle(r) && canFire(f, r, prey)) f.issue(r, 'order:attack', { target: prey.id })
  }
}

function unknown(f: Front, from: Row, at: Point) {
  const tile = f.b.tiles[at.y]?.[at.x]
  const move = f.units[from.type]!.movement
  return tile && f.b.terrain[tile]![move] && !f.visible(at) && f.connected(move, from, at)
}

// Once a known base is cleared, fan out towards undiscovered resources
// (especially mobile slave miners), then sweep the surrounding terrain.
export function search(f: Front, r: Row) {
  const { starts, b, tick } = f
  if (!starts.length || f.h.satellite) return
  const center = starts[r.id % starts.length]!
  if (!f.visible(center)) return
  const phase = Math.floor(tick / 900) + r.id
  const n = b.minerals.length
  for (let j = 0; j < 32 && n; j++) {
    const p = b.minerals[(phase * 37 + j * 19) % n]!
    if (unknown(f, r, p)) return p
  }
  for (let i = 0; i < 3; i++) {
    const radius = 10 * (((phase + i) % 3) + 1)
    const points = [...ring(center, 1, 1, radius)]
    for (let j = 0; j < points.length; j += 6) {
      const p = points[(phase * 17 + j) % points.length]!
      if (unknown(f, r, p)) return p
    }
  }
  return undefined
}
