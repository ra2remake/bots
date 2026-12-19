import { CELL, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'
import { canFire } from './defense.js'
import { distance, type Front } from './front.js'

// Ships have different engagement rules. A submerged escort cannot
// bombard a shore, and a carrier should fire from stand-off distance.
export function fleet(f: Front, targets: Row[]) {
  const { force, products, units, assigned, enemies, tag, objective, issue, move } = f
  const ships = force.filter((r) => products[r.type]!.group === 'naval' && !assigned.has(r.id))
  const capital = ships.find((r) => tag(r.type, 'artillery'))
  const hostile = enemies.filter((r) => products[r.type]!.marine && !r.combat?.shield)
  const siege = hostile.find((r) => tag(r.type, 'artillery'))
  const enemyYard = targets.find((r) => products[r.type]!.producers.includes('naval'))
  // Use air power to suppress the enemy's bombardment fleet and the
  // production site that replaces it, without sending riflemen into water.
  if (!f.land) {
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
  const antiAir = enemies.find((r) => units[r.type]!.movement === 'air' && !r.combat?.parked)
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
    const target = (
      d.waterTarget === 'never'
        ? [antiAir]
        : artillery
          ? [siege, ...nearby, enemyYard, ...targets]
          : [...nearby, siege, ...hostile, enemyYard]
    ).find((p): p is Row => !!p && canFire(f, r, p))
    if (target) {
      const order = r.own!.order
      if (order.kind !== 'attack' || order.target !== target.id)
        issue(r, 'order:attack', { target: target.id })
      continue
    }
    if (!f.idle(r)) continue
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
      if (safe && distance(r, safe) > 2 ** 2) move(r, safe, true)
    } else if (distance(r, coast) > 4 ** 2) move(r, coast, true)
  }
}
