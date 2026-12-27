import { building, CELL, nearest, ring, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { canFire } from './defense.js'
import { type Front, distance, type TryEntry } from './front.js'

export function strategicValue(f: Front, r: Row) {
  return f.profile[r.type]!.value
}

function engage(f: Front, r: Row, target: Row) {
  f.assigned.add(r.id)
  const order = r.own!.order
  if (order.kind !== 'attack' || order.target !== target.id)
    f.issue(r, 'order:attack', { target: target.id })
}

// Wrecks and drops create new actors. The origin travels with the new
// infantry through saves, so a late observation can still rally the squad.
export function rallyInfantry(f: Front, targets: Row[]) {
  const troops = f.force.filter(
    (r) => r.own!.status?.origin && !r.combat?.landing && !f.assigned.has(r.id),
  )
  if (!troops.length) return
  const priority = targets.slice().sort((a, b) => strategicValue(f, b) - strategicValue(f, a))
  for (const r of troops) {
    const drop = r.own!.status!.origin === 'airdrop'
    const d = f.products[r.type]!
    const deploy = d.alternate && (f.tag(r.type, 'basic') || f.tag(r.type, 'sentry'))
    if (!drop && !deploy) {
      const threat = f.enemies
        .filter((e) => distance(r, e) <= 10 ** 2 && canFire(f, r, e))
        .sort((a, b) => distance(a, r) - distance(b, r))[0]
      if (threat) engage(f, r, threat)
      else if (!f.near(r) && f.idle(r)) {
        const at = f.approach(r, f.home)
        if (at) f.move(r, at, true)
      }
      continue
    }
    const range = deploy ? f.b.guns[d.alternate]!.range / CELL : 0
    const victim = drop && priority.find((t) => distance(r, t) <= 24 ** 2 && canFire(f, r, t))
    if (victim && deploy && distance(r, nearest(r, victim, f.products[victim.type]!)) > range ** 2) {
      const at = f.approach(r, f.center(victim), Math.floor(range))
      if (at) {
        if (r.combat?.deployed) f.issue(r, 'order:deploy', { deployed: false })
        else f.move(r, at)
        continue
      }
    }
    if (deploy && !r.combat?.deployed) f.issue(r, 'order:deploy', { deployed: true })
    else if (
      victim &&
      (!deploy || distance(r, nearest(r, victim, f.products[victim.type]!)) <= range ** 2)
    )
      engage(f, r, victim)
    else if (deploy) f.assigned.add(r.id)
  }
}

export function reactors(f: Front, tryEntry: TryEntry) {
  const plants = f.my.filter((r) => f.tag(r.type, 'bio') && f.ready(r))
  if (!plants.length) return
  // In an unholy alliance the Yuri barracks usually finishes first.
  // Save the initiates for bunkers while the Soviet barracks is coming up.
  const expectingConscripts =
    f.owned.has('nacnst') &&
    !f.has('factory') &&
    (f.choices.includes('nahand') ||
      f.h.queues.structure.some((j) => j.type === 'nahand') ||
      f.owned.has('nahand'))
  const cheap = f.choices
    .filter(
      (id) =>
        f.products[id]!.group === 'infantry' &&
        f.units[id]!.movement === 'foot' &&
        !f.tag(id, 'engineer') &&
        !f.tag(id, 'spy') &&
        !f.products[id]!.limit,
    )
    .sort(
      (a, b) =>
        Number(b === 'e2') - Number(a === 'e2') ||
        f.units[a]!.cost - f.units[b]!.cost ||
        Number(f.tag(b, 'basic')) - Number(f.tag(a, 'basic')),
    )[0]
  for (const plant of plants) {
    let room =
      f.products[plant.type]!.occupants - (plant.own!.status?.used ?? plant.combat?.passengers ?? 0)
    for (const r of f.my) {
      const m = r.own!.status?.mission
      if (m?.kind === 'enter' && m.target === plant.id) {
        room -= f.products[r.type]!.size
        f.assigned.add(r.id)
      }
    }
    if (room <= 0 || (f.threats.length && !f.h.low)) continue
    const wait = expectingConscripts && cheap !== 'e2' && !f.h.low
    const crew = f.my
      .filter((r) => r.type === 'e2' || (!wait && r.type === cheap))
      .sort((a, b) => Number(b.type === 'e2') - Number(a.type === 'e2'))
    for (const r of crew) {
      const size = f.products[r.type]!.size
      if (room < size) continue
      if (
        !f.ready(r) ||
        !f.idle(r) ||
        f.assigned.has(r.id) ||
        !f.near(r) ||
        r.own?.status?.origin ||
        !f.connected('foot', r, plant) ||
        !tryEntry(r, plant.id)
      )
        continue
      f.issue(r, 'order:enter', { target: plant.id })
      room -= size
    }
    if (
      !wait &&
      cheap &&
      room >= f.products[cheap]!.size &&
      (f.h.low || ((f.has('factory') || f.has('proc')) && f.h.credits >= 800))
    )
      f.plan(cheap)
  }
}

export function heroes(f: Front, targets: Row[], wave: ReadonlySet<number>) {
  for (const r of f.force) {
    if (!['tany', 'boris', 'yuripr'].includes(r.type) || f.assigned.has(r.id)) continue
    const psy = r.type === 'yuripr'
    if (psy && r.own!.controllers) {
      f.assigned.add(r.id)
      continue
    }
    const route = f.units[r.type]!.movement
    const reachable = (p: Row) =>
      canFire(f, r, p) && (f.connected(route, r, p) || distance(r, p) < 6 ** 2)
    const nearby = f.enemies.find(
      (p) => !building(f.products[p.type]!) && distance(p, r) <= 7 ** 2 && reachable(p),
    )
    const ship =
      r.type === 'tany' &&
      f.enemies.find((p) => f.products[p.type]!.marine && distance(p, r) < 28 ** 2 && reachable(p))
    const target =
      ship ||
      (!psy && nearby) ||
      targets
        .filter(reachable)
        .sort(
          (a, b) => strategicValue(f, b) - strategicValue(f, a) || distance(a, r) - distance(b, r),
        )[0] ||
      nearby
    if (!target) continue
    // A short walk to a valuable building can still cross a defended
    // pass. Join the next wave there, without delaying a local shot,
    // a naval target or a commando already dropped behind the lines.
    if (
      f.contested &&
      f.land &&
      !ship &&
      !wave.has(r.id) &&
      !f.beyondLine(r) &&
      f.beyondLine(target) &&
      distance(r, nearest(r, target, f.products[target.type]!)) > f.profile[r.type]!.range ** 2 &&
      f.armedEnemies.some((p) => distance(p, target) <= 14 ** 2)
    )
      continue
    // Use an unguarded approach through water when the defended land route
    // is exposed. Within striking distance let the unit pick its proper weapon.
    if (
      route === 'amphibious' &&
      !ship &&
      distance(r, target) > 12 ** 2 &&
      f.enemies.some((p) => f.armed(p) && distance(p, target) < 14 ** 2)
    ) {
      const water = [...ring(target, 1, 1, 8)]
        .filter((q) => {
          const key = f.b.tiles[q.y]?.[q.x]
          return (
            key &&
            f.b.terrain[key]?.float &&
            f.connected(route, r, q) &&
            !f.enemies.some((p) => f.armed(p) && distance(p, q) < 7 ** 2)
          )
        })
        .sort((a, b) => distance(a, r) - distance(b, r))[0]
      if (water) {
        f.move(r, water)
        continue
      }
    }
    engage(f, r, target)
  }
}
