import { building, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { canFire } from './defense.js'
import { distance, type Front } from './front.js'

// Do not steer the entire army at a remote captured derrick. Score a flank
// by its production value and local opposition, not the global enemy count.
export function objectives(f: Front) {
  const { enemies, home, units, profile, armedEnemies } = f
  const sites = enemies.filter((r) => profile[r.type]!.priority)
  if (!sites.length) return []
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
    return Math.sqrt(distance(r, home)) + guard - importance + (r.hp / r.maxHp) * 10
  }
  const targets = sites.map((r) => ({ r, cost: cost(r) })).sort((a, b) => a.cost - b.cost)
  const first = targets[0]?.r
  if (first) f.objective = f.center(first)
  return targets.map((t) => t.r)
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
