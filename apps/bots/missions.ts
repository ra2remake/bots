import {
  building,
  CELL,
  nearest,
  partners,
  ring,
  type Point,
  type Row,
} from '@ra2remake/engine/modules/tactics/api.js'
import { canFire } from './defense.js'
import { type Front, distance, groundReach, ineffectivePistols, type TryEntry } from './front.js'
import { exitOpen } from './islands.js'
import { passage } from './routes.js'

export function strategicValue(f: Front, r: Row) {
  return f.profile[r.type]!.value
}

function engage(f: Front, r: Row, target: Row) {
  f.assigned.add(r.id)
  const order = r.own!.order
  if (order.kind !== 'attack' || order.target !== target.id)
    f.issue(r, 'order:attack', { target: target.id })
}

// An intact drop can outlive the player it was sent to fight. Leave
// isolated sentries and guards at friendly sites in place. Once a squad
// starts its advance it can spread out beyond the old landing zone.
function resumeDrop(f: Front, r: Row, troops: Row[], targets: Row[]) {
  if (!f.h.eliminatedPlayers.length || f.near(r)) return false
  if (f.enemies.some((e) => distance(r, e) <= 12 ** 2 && (f.armed(e) || f.intruder(e)))) return false
  if (r.own!.status?.mission?.kind === 'advance') {
    f.assigned.add(r.id)
    return true
  }
  if (
    !targets.length ||
    !f.idle(r) ||
    !f.h.eliminatedPlayers.some(
      (p) =>
        !partners(f.b.teams, p, f.info.player) &&
        f.b.starts[p - 1] &&
        distance(r, f.b.starts[p - 1]!) <= 24 ** 2,
    ) ||
    troops.filter((u) => u.own!.status?.origin === 'airdrop' && distance(u, r) <= 10 ** 2).length < 4
  )
    return false
  for (const group of [f.my, f.teammates])
    if (group.some((b) => building(f.products[b.type]!) && distance(b, r) <= 12 ** 2)) return false
  for (const goal of targets) {
    const at = f.roads.approach(r, nearest(r, goal, f.products[goal.type]!), 4)
    if (!at || !f.roads.walk(r, at)?.length) continue
    if (r.combat?.deployed) f.issue(r, 'order:deploy', { deployed: false })
    else f.move(r, at, true)
    return true
  }
  return false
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
    if (drop && !victim && resumeDrop(f, r, troops, targets)) continue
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

// A cliff may have no beach at all. Rendezvous on the commando's side,
// then land on a bank in the ship's actual amphibious movement region.
// Orders and passenger identity survive a save and the new id on unload.
export function navalCommando(f: Front, rescue: boolean) {
  const { my, products, units, tag, ready, assigned } = f
  const airlift = (id: string) =>
    tag(id, 'airlift') && tag(id, 'transport') && products[id]!.occupants > 0
  const aboard = my.find(
    (r) => r.own?.status?.firstPassenger === 'tany' && airlift(r.type) && !assigned.has(r.id),
  )
  const hero = my.find((r) => r.type === 'tany' && ready(r) && !assigned.has(r.id))
  if (!hero && !aboard) return
  const mission = hero?.own?.status?.mission
  const boarding = mission?.kind === 'enter' ? mission.target : undefined
  // Leave a different boarding order (for instance an IFV raid) alone.
  if (!aboard && boarding !== undefined && !my.some((r) => r.id === boarding && airlift(r.type))) return
  const from = aboard ?? hero!
  const movement = units.tany!.movement
  if (movement !== 'amphibious') return
  const ships = f.enemies
    .filter(
      (r) =>
        products[r.type]!.group === 'naval' &&
        products[r.type]!.marine &&
        !tag(r.type, 'organic') &&
        !tag(r.type, 'amphibious') &&
        (!tag(r.type, 'submerged') || r.combat?.surfaced) &&
        !r.combat?.shield &&
        !r.combat?.phasing &&
        distance(r, from) <= 48 ** 2 &&
        (!hero || canFire(f, hero, r)),
    )
    .sort(
      (a, b) =>
        Number(tag(b.type, 'artillery')) - Number(tag(a.type, 'artillery')) ||
        distance(from, a) - distance(from, b),
    )
  if (!ships.length) return
  const area = f.roads.zones(movement).at
  if (hero && !aboard) {
    const ship = ships.find((r) => area(hero) && area(hero) === area(r))
    if (ship && boarding === undefined) {
      engage(f, hero, ship)
      return
    }
    if (!f.idle(hero) && hero.own?.status?.mission?.kind !== 'enter') return
    if (f.armedEnemies.some((r) => distance(hero, r) <= 6 ** 2 && canFire(f, hero, r))) return
  }
  const target = ships.find((r) => tag(r.type, 'artillery') && area(r))
  if (!target) return
  const transport =
    aboard ??
    my.find(
      (r) =>
        airlift(r.type) &&
        !assigned.has(r.id) &&
        !r.combat?.passengers &&
        (boarding === undefined || r.id === boarding) &&
        !my.some(
          (u) =>
            u !== hero &&
            u.own?.status?.mission?.kind === 'enter' &&
            u.own.status.mission.target === r.id,
        ),
    )
  const type = !transport && f.choices.find(airlift)
  if (
    !transport &&
    (boarding !== undefined ||
      rescue ||
      !type ||
      f.h.queues.vehicle.length ||
      !f.has('factory') ||
      !f.miners.length ||
      f.h.credits < Math.max(units[type]!.cost * 0.7, units[type]!.cost - 2 * f.h.fundsPerPeriod))
  )
    return
  const fly = passage(f, 'air', 'assault')
  const pad = (at: Point) =>
    f.connected('track', at, at) &&
    f.connected('air', at, at) &&
    (!f.blocked().has(at.y * f.b.width + at.x) || (transport && !distance(transport, at)))
  const landing = (p: Point) =>
    pad(p) &&
    area(p) === area(target) &&
    exitOpen(f, p, undefined, undefined, movement) &&
    !f.armedEnemies.some(
      (e) =>
        !tag(e.type, 'artillery') && groundReach(f, e) && distance(e, p) < (groundReach(f, e) + 1) ** 2,
    )
  const order = transport?.own?.order
  let beach =
    aboard &&
    order?.kind === 'move' &&
    distance(order.destination, target) < 20 ** 2 &&
    landing(order.destination)
      ? order.destination
      : undefined
  if (!beach) {
    for (let radius = 2; radius <= 14 && !beach; radius++)
      beach = [...ring(target, 1, 1, radius)]
        .filter(landing)
        .sort((a, b) => distance(from, a) - distance(from, b))
        .find((p) => fly(from, p, aboard))
  }
  if (!beach) return
  if (!transport) {
    if (type) f.plan(type)
    return
  }
  if (!ready(transport)) return
  if (aboard) {
    if (aboard.own?.status?.mission?.kind === 'unload') {
      assigned.add(aboard.id)
      return
    }
    if (
      distance(aboard, beach) <= 2 &&
      landing(aboard) &&
      (order?.kind !== 'move' || distance(order.destination, beach) <= 2)
    )
      f.issue(aboard, 'order:unload')
    else {
      const via = fly(aboard, beach, aboard)
      if (via) f.move(aboard, via)
    }
    return
  }
  const agent = hero!
  if (
    distance(transport, agent) <= 3 ** 2 &&
    area(transport) &&
    area(transport) === area(agent) &&
    pad(transport)
  ) {
    assigned.add(transport.id)
    assigned.add(agent.id)
    if (order?.kind === 'move') f.issue(transport, 'order:stop')
    else if (!mission) f.issue(agent, 'order:enter', { target: transport.id })
    return
  }
  for (const radius of [1, 2, 3])
    for (const p of ring(agent, 1, 1, radius)) {
      if (!pad(p) || !area(p) || area(p) !== area(agent)) continue
      const via = fly(transport, p, transport)
      if (!via) continue
      assigned.add(agent.id)
      f.move(transport, via)
      return
    }
}

// Direct fire paths end within weapon range of the nearest foundation
// cell. A wall or another building can close that corner while leaving
// another face open for a charge.
function plantingRoute(f: Front, r: Row, goal: Row): Point | false | undefined {
  const charge = f.products[r.type]!.demolition
  const d = f.products[goal.type]!
  if (!charge || !building(d) || f.tag(goal.type, 'c4-proof')) return
  const near = nearest(r, goal, d)
  const reach = f.b.guns[charge]!.range / CELL
  if (distance(r, near) <= reach ** 2) return
  // A permanent gap in the wall is not a usable C4 approach while
  // defenders occupy it or the narrow lane leading into it. Do not
  // reserve passing troops or change the shared vehicle route cache.
  const guards = f.enemies.filter(
    (v) =>
      !v.under &&
      !v.combat?.moving &&
      !v.combat?.lifted &&
      !v.combat?.leaping &&
      !building(f.products[v.type]!) &&
      f.units[v.type]!.movement !== 'air' &&
      distance(v, nearest(v, goal, d)) <= 6 ** 2,
  )
  if (!guards.length && f.roads.approach(r, near, reach)) return
  const blocked = guards.length ? f.foundations().copy() : undefined
  if (blocked) for (const v of guards) blocked.add(v.y * f.b.width + v.x)
  const area = f.roads.zones(f.units[r.type]!.movement, blocked).at
  const from = area(r)
  if (!from) return
  let entry: Point | false = false
  for (const p of ring(goal, d.width, d.height, 1)) {
    if (area(p) !== from || f.foundations().has(p.y * f.b.width + p.x)) continue
    if (distance(p, near) <= reach ** 2) return
    if (!entry || distance(r, p) < distance(r, entry)) entry = p
  }
  return entry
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
    // When the fleet has exhausted its known targets, keep scouting
    // inland. The last power plant can be outside every ship's sight.
    if (
      !nearby &&
      !targets.length &&
      r.type === 'tany' &&
      !f.land &&
      !f.near(r) &&
      f.enemies.some((p) => ineffectivePistols(f.b, r, p) && distance(p, r) <= 14 ** 2)
    ) {
      const start = f.starts.find((s) => distance(r, s) <= 26 ** 2)
      if (start) {
        const area = f.roads.zones(route).at,
          shore = area(r)
        const post =
          shore && [start, ...ring(start, 1, 1, 8)].find((p) => !f.visible(p) && area(p) === shore)
        if (post) {
          f.move(r, post)
          continue
        }
      }
    }
    const priority = (a: Row, b: Row) =>
      strategicValue(f, b) - strategicValue(f, a) || distance(a, r) - distance(b, r)
    // A high bank is out of the line of fire under a bridge. Rank it
    // against low targets before choosing an exit, or the commando
    // will turn back towards the low bank on every crossing.
    const crossing = r.under && r.type === 'tany'
    let entry: Point | false | undefined
    let exit: Point | undefined
    const target =
      (!psy && nearby) ||
      targets
        .filter((p) => crossing || reachable(p))
        .sort(priority)
        .find((goal) => {
          if (crossing && !reachable(goal)) {
            const d = f.products[goal.type]!
            const charge = f.b.guns[f.products[r.type]!.demolition]
            if (!charge || !building(d)) return false
            const path = f.roads.path(r, nearest(r, goal, d), charge.range / CELL, f.foundations())
            const bank = path?.find((p) => !p.under)
            const { under: _, ...outside } = r
            if (!bank || !canFire(f, { ...outside, ...bank }, goal)) return false
            exit = bank
            return true
          }
          entry = plantingRoute(f, r, goal)
          return entry !== false
        }) ||
      nearby
    if (!target) continue
    if (exit) {
      if (f.idle(r)) f.move(r, exit)
      else f.assigned.add(r.id)
      continue
    }
    // A short walk to a valuable building can still cross a defended
    // pass. Join the next wave there, without delaying a local shot,
    // a naval target or a commando already dropped behind the lines.
    if (
      f.contested &&
      f.land &&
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
    if (entry) f.move(r, entry)
    else engage(f, r, target)
  }
}
