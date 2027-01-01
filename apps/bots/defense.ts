import { building, CELL, nearest, ring } from '@ra2remake/engine/modules/tactics/api.js'
import {
  airReach,
  bunkerTank,
  distance,
  overWater,
  validMatchup,
  type Front,
  type TryEntry,
} from './front.js'
import { groundFire } from './geography.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'

// Neutral area guards can camp the barracks door. They are not a rival
// base or a reason to mobilise the entire army. Use one local weapon.
export function guardBarracks(f: Front) {
  if (!f.has('barracks')) return
  const hazard = f.rows.find(
    (e) =>
      !e.owner &&
      f.tag(e.type, 'default-area-guard') &&
      f.armed(e) &&
      f.units[e.type]!.movement === 'foot' &&
      f.my.some((r) => f.provides(r.type, 'barracks') && distance(f.center(r), e) <= 5 ** 2),
  )
  if (!hazard) return
  const crew = f.queue.get('infantry')
  if (crew && f.tag(crew, 'engineer') && (f.factories || f.h.fundsPerPeriod)) f.queue.delete('infantry')
  if (f.my.some((r) => r.own!.order.kind === 'attack' && r.own!.order.target === hazard.id)) return
  const responder = f.my.find((r) => {
    if (!f.ready(r) || f.assigned.has(r.id) || !f.idle(r) || !f.armed(r)) return false
    const gap = distance(f.center(r), hazard)
    const range = f.profile[r.type]!.range
    return (
      range >= 3 &&
      (gap <= range ** 2 ||
        (f.products[r.type]!.group === 'vehicle' &&
          gap <= 11 ** 2 &&
          !f.profile[r.type]!.miner &&
          f.connected(f.units[r.type]!.movement, r, hazard))) &&
      canFire(f, r, hazard)
    )
  })
  if (responder) f.issue(responder, 'order:attack', { target: hazard.id })
}

// Give a forward bunker its first two rifles before filling spare power
// slots. A blackout still takes precedence, and troops en route count.
export function staffBunker(f: Front) {
  if (!f.contested || f.h.low || !f.has('barracks')) return false
  for (const host of f.my) {
    if (host.type !== 'nabnkr' || !f.ready(host) || distance(host, f.home) > 15 ** 2) continue
    let needed = 2 - (host.combat?.passengers ?? 0)
    if (needed <= 0) continue
    let available = 0
    for (const r of f.force) {
      if (!f.tag(r.type, 'occupy')) continue
      const m = r.own!.status?.mission
      if (m?.kind === 'enter') {
        if (m.target === host.id) needed--
      } else if (
        !f.assigned.has(r.id) &&
        !r.own!.controllers &&
        distance(r, host) <= 17 ** 2 &&
        f.connected('foot', r, host)
      )
        available++
    }
    if (needed <= 0) continue
    if (available >= needed) return true
    const basic = f.find('infantry', 'basic')
    if (
      basic &&
      f.h.credits >= 600 &&
      f.tag(basic, 'occupy') &&
      f.count('occupy') < 5 &&
      f.my.some(
        (r) =>
          f.provides(r.type, 'barracks') && distance(r, host) <= 19 ** 2 && f.connected('foot', r, host),
      )
    ) {
      f.plan(basic)
      return true
    }
    if (available) return true
  }
  return false
}

// The seat can inspect its own passengers. Count each soldier only once,
// including those still walking to the vehicle after a save or a failed load.
export function fortresses(f: Front, tryEntry: TryEntry, rescue: boolean) {
  // The Legionnaire takes longer to train. Start him while the vehicle
  // is still being assembled, without reserving the infantry lane twice.
  if (
    !rescue &&
    f.h.queues.vehicle[0]?.type === 'bfrt' &&
    f.choices.includes('cleg') &&
    f.h.credits >= f.units.cleg!.cost + 450 &&
    !f.threats.some((r) => distance(r, f.home) <= 14 ** 2) &&
    !f.my.some((r) => r.type === 'cleg' && f.near(r))
  )
    f.plan('cleg')
  for (const host of f.armor) {
    if (host.type !== 'bfrt' || f.assigned.has(host.id)) continue
    const state = host.own!.status
    const aboard = state?.crew ?? []
    const order = host.own!.order
    if (order.kind === 'attack' && aboard.some((u) => u.type === 'e1')) {
      const target = f.enemies.find((r) => r.id === order.target)
      if (!target || !building(f.products[target.type]!) || host.combat?.moving) continue
      const box = f.products[target.type]!
      const edge = nearest(host, target, box)
      // Close the last few cells on a passive building. Keep shooting
      // instead if closing would enter a battery or a blocked approach.
      if (distance(host, edge) <= 5 ** 2 || distance(host, edge) > 9 ** 2 || f.armed(target)) continue
      const clear = f.shortRoute(host, 10),
        unsafe = groundFire(f)
      const at = [...ring(target, box.width, box.height, 4)]
        .filter(
          (p) =>
            distance(p, nearest(p, target, box)) <= 25 &&
            clear(p) &&
            !unsafe(p) &&
            !f.blocked().has(p.y * f.b.width + p.x),
        )
        .sort((a, b) => distance(a, host) - distance(b, host))[0]
      if (at) f.move(host, at)
      continue
    }
    let room = f.products[host.type]!.occupants - (state?.used ?? host.combat?.passengers ?? 0)
    if (room <= 0 || host.combat?.moving || host.hp * 3 <= host.maxHp) continue
    const missing = ['ggi', 'ggi', 'e1', 'e1', 'cleg']
    const count = (type: string) => {
      const i = missing.indexOf(type)
      if (i >= 0) missing.splice(i, 1)
    }
    for (const passenger of aboard) count(passenger.type)
    let boarding = false
    for (const r of f.force) {
      const mission = r.own!.status?.mission
      if (mission?.kind !== 'enter' || mission.target !== host.id) continue
      count(r.type)
      room -= f.products[r.type]!.size
      f.assigned.add(r.id)
      boarding = true
    }
    const local = f.near(host) && !rescue && !f.threats.some((r) => distance(r, host) <= 12 ** 2)
    const pool = f.force.filter(
      (r) =>
        missing.includes(r.type) &&
        !f.assigned.has(r.id) &&
        !r.own!.controllers &&
        !r.own!.status?.pathBlocked &&
        !r.own!.status?.mission &&
        distance(r, host) <= (local ? 18 : 10) ** 2 &&
        (r.type === 'cleg' || f.connected('foot', r, host)),
    )
    for (const type of missing) {
      if (room <= 0) break
      const r = pool
        .filter((u) => u.type === type && !f.assigned.has(u.id) && (!u.combat?.deployed || local))
        .sort((a, b) => distance(a, host) - distance(b, host))
        .find((u) => tryEntry(u))
      if (r) {
        // Apply the boarding retry limit before folding a sentry. If
        // another crew can reach the ramp, leave this guard in cover.
        if (r.combat?.deployed) f.issue(r, 'order:deploy', { deployed: false })
        else f.issue(r, 'order:enter', { target: host.id })
        room--
        boarding = true
      } else if (local) {
        const incoming = f.h.queues.infantry[0]
        if (incoming?.type === type && !incoming.paused && !incoming.stuck) boarding = true
        else if (f.choices.includes(type) && f.h.credits >= f.units[type]!.cost + 450) {
          f.plan(type)
          if (f.queue.get('infantry') === type) boarding = true
        }
      }
    }
    if (boarding && (local || !f.threats.length)) {
      f.assigned.add(host.id)
      if (order.kind === 'move') f.issue(host, 'order:stop')
    }
  }
}

// A passenger is absent from the unit list once aboard. Reserve the space
// for units still walking to the door, including orders from the last tick.
export function loadCrews(f: Front, tryEntry: TryEntry) {
  const { rows, products, tag, ready, force, assigned, issue, home, objective, threats } = f
  const sent = force.filter((r) => tag(r.type, 'occupy') && r.own?.status?.mission?.kind === 'enter')
  const sentTo = new Set(sent.map((r) => r.own!.status!.mission!.target))
  const posts = f.my.filter((r) => tag(r.type, 'garrison'))
  const keep = threats.length || f.h.credits < 1000 ? 3 : 1
  let recruits = Math.max(
    0,
    force.filter(
      (r) =>
        tag(r.type, 'occupy') && !assigned.has(r.id) && !r.own!.status?.mission && !r.combat?.deployed,
    ).length - keep,
  )
  let newPosts = Math.max(0, (f.tick < 9000 ? 1 : 3) - posts.length)
  const pick = (r: Row) => distance(r, home) + 0.25 * distance(r, objective)
  const hosts = rows
    .filter(
      (r) =>
        (r.own || (!r.owner && tag(r.type, 'garrison'))) &&
        r.type !== 'bfrt' &&
        products[r.type]!.occupants &&
        ready(r) &&
        r.hp * 3 > r.maxHp &&
        !assigned.has(r.id),
    )
    .sort(
      (a, b) =>
        Number(tag(a.type, 'garrison')) - Number(tag(b.type, 'garrison')) ||
        (tag(a.type, 'garrison')
          ? Number(sentTo.has(b.id)) - Number(sentTo.has(a.id)) || pick(a) - pick(b)
          : 0),
    )
  for (const host of hosts) {
    const d = products[host.type]!,
      vehicle = d.group === 'vehicle'
    const shelter = tag(host.type, 'garrison'),
      bunker = tag(host.type, 'tankbunker')
    const ifv = tag(host.type, 'ifv')
    if (!shelter && !tag(host.type, 'open') && !ifv) continue
    if (shelter && !sentTo.has(host.id)) {
      if (!recruits || (!host.owner && !newPosts) || groundFire(f)(host)) continue
      const forward =
        distance(home, host) <= 30 ** 2 && distance(host, objective) <= distance(home, objective)
      if (
        !forward &&
        !f.mines.some((r) => distance(r, host) <= 10 ** 2) &&
        !f.my.some((r) => tag(r.type, 'tech-site') && distance(r, host) < 8 ** 2)
      )
        continue
      if (
        !host.owner &&
        (posts.some((p) => distance(p, host) < 9 ** 2) ||
          f.teammates.some((u) => tag(u.type, 'occupy') && distance(u, host) < 6 ** 2))
      )
        continue
    }
    let room = d.occupants - (host.own?.status?.used ?? host.combat?.passengers ?? 0)
    if (shelter) room = Math.min(room, (threats.length ? 3 : 2) - (host.combat?.passengers ?? 0))
    if (room < 1) continue
    let boarding = false
    for (const r of force) {
      const mission = r.own!.status?.mission
      if (mission?.kind === 'enter' && mission.target === host.id) {
        room -= products[r.type]!.size
        assigned.add(r.id)
        boarding = true
      }
    }
    if (shelter && !host.owner && boarding) newPosts--
    if (nearbyCrew()) {
      if (shelter && !host.owner && !boarding) newPosts--
      boarding = true
    }
    if (vehicle && boarding && !threats.length) {
      assigned.add(host.id)
      if (host.own!.order.kind === 'move') issue(host, 'order:stop')
    }
    function rank(type: string) {
      if (host.type !== 'nabnkr') return 0
      return type === 'init' ? 0 : type === 'e1' ? 1 : 2
    }
    function nearbyCrew() {
      if (room <= 0 || (host.combat?.moving && vehicle)) return false
      const troops = force
        .filter((r) => {
          if (
            assigned.has(r.id) ||
            r.own!.controllers ||
            r.combat?.passengers ||
            r.own!.status?.mission?.kind === 'enter'
          )
            return false
          const reach = vehicle ? 10 : shelter ? 22 : f.contested && host.type === 'nabnkr' ? 17 : 12
          if (distance(r, host) > reach ** 2) return false
          if (shelter && (r.combat?.deployed || !f.idle(r) || groundFire(f)(host))) return false
          if (bunker) return bunkerTank(f, r, host.type)
          if (ifv) return r.type === 'snipe'
          if (shelter || !vehicle) return tag(r.type, 'occupy')
          return tag(r.type, 'sentry') || tag(r.type, 'basic')
        })
        .sort(
          (a, b) =>
            rank(a.type) - rank(b.type) ||
            Number(tag(b.type, 'sentry')) - Number(tag(a.type, 'sentry')) ||
            distance(a, host) - distance(b, host),
        )
      let sent = 0
      for (const r of troops) {
        const size = products[r.type]!.size
        if (size > d.loadLimit || (!bunker && size > room)) continue
        if (shelter && recruits <= 0) break
        if (shelter) {
          if (
            ![...ring(host, d.width, d.height)].some(
              (p) => f.connected('foot', r, p) && !f.foundations().has(p.y * f.b.width + p.x),
            ) ||
            !tryEntry(r, host.y * f.b.width + host.x)
          )
            continue
          recruits--
        } else if (vehicle ? !tryEntry(r) : !f.connected(f.units[r.type]!.movement, r, host)) continue
        issue(r, 'order:enter', { target: host.id })
        room -= size
        sent++
        if (room <= 0 || (shelter && sent >= 3)) break
      }
      return sent > 0
    }
  }
}

// One empty, armed ore truck can break a rush at its own refinery. Abort
// pursuit on damage, loading or retreat, so an escort never idles the economy.
export function protectRefinery(f: Front) {
  const { my, home, units, tag, products, threats, ready, issue } = f
  const infantry = threats.filter(
    (r) =>
      products[r.type]!.group === 'infantry' &&
      units[r.type]!.movement !== 'air' &&
      !r.combat?.shield &&
      !r.combat?.landing &&
      !tag(r.type, 'uncrushable'),
  )
  let deployed = false
  for (const r of my) {
    if (
      f.assigned.has(r.id) ||
      !tag(r.type, 'miner') ||
      !tag(r.type, 'crusher') ||
      !units[r.type]!.weapons.length ||
      tag(r.type, 'slave-mine') ||
      !ready(r)
    )
      continue
    const state = r.own!.status,
      mission = state?.mission
    const chasing = mission?.kind === 'escort'
    const target =
      !deployed &&
      (infantry.length >= 3 || chasing) &&
      !state?.cargo &&
      r.hp * 3 > r.maxHp &&
      distance(r, home) < 21 ** 2 &&
      infantry.filter((u) => distance(r, u) < 12 ** 2).sort((a, b) => distance(a, r) - distance(b, r))[0]
    if (target) {
      deployed = true
      f.assigned.add(r.id)
      if (!chasing || mission.target !== target.id) issue(r, 'order:follow', { target: target.id })
    } else if (chasing) issue(r, 'order:harvest')
  }
}

// Hold the approach inside supporting fire. Attack orders on a distant GI
// otherwise pull every conscript out of cover, often through a choke point.
export function defend(f: Front) {
  const { threats, force, home, assigned, near, products, tag, issue } = f
  if (!threats.length) return
  const first = threats[0]!
  const homeDistance = distance(first, home)
  // The same frontline applies to every defender this turn. Resolve the
  // nearest guard once, retaining the first building on equal distance.
  let guard: Row | null | undefined
  for (const r of force) {
    if (assigned.has(r.id) || !near(r) || products[r.type]!.group === 'naval') continue
    if (guard === null || homeDistance < 10 ** 2 || (!tag(r.type, 'basic') && !tag(r.type, 'sentry')))
      continue
    if (threats.some((e) => distance(e, r) <= 6 ** 2)) continue
    if (guard === undefined) {
      guard = null
      let best = homeDistance
      for (const u of f.my) {
        if (
          products[u.type]!.group !== 'defense' ||
          !(tag(u.type, 'guard') || tag(u.type, 'open')) ||
          distance(u, home) >= 15 ** 2
        )
          continue
        const score = distance(u, first)
        if (score < best || (!guard && score === best)) {
          best = score
          guard = u
        }
      }
    }
    if (!guard) continue
    assigned.add(r.id)
    if (r.combat?.deployed) continue
    if (distance(r, guard) > 4 ** 2) {
      const at = { x: guard.x + Math.sign(home.x - guard.x), y: guard.y + Math.sign(home.y - guard.y) }
      if (f.connected('foot', r, at) && distance(r, at) > 3 ** 2) f.move(r, at)
    } else if (products[r.type]!.alternate) issue(r, 'order:deploy', { deployed: true })
  }
}

// Recall only a local response group. An explicit attack follows its
// victim, so release it when the attacker retreats beyond the perimeter.
export function respond(f: Front, chasing: Map<number, number>) {
  const { threats, attackers, units, products, assigned, tag } = f
  const contacts = threats.filter((r) => {
    const site = attackers.get(r.id)
    // A departing helicopter firing on a picket must not lead the
    // ground reserve back through the pass. Protect production and
    // the yard even when the attacker has stand-off range.
    return (
      site &&
      !products[r.type]!.marine &&
      distance(r, site) <= 24 ** 2 &&
      (!f.beyondLine(r) || f.defendSite(site))
    )
  })
  for (const [id, target] of chasing) {
    const r = f.my.find((u) => u.id === id)
    if (r && assigned.has(id) && f.enemies.some((e) => e.id === target && e.type === 'sref')) continue
    const order = r?.own?.order
    if (r && f.ready(r) && !assigned.has(id) && order?.kind === 'attack' && order.target === target) {
      if (contacts.some((e) => e.id === target && canFire(f, r, e))) {
        assigned.add(id)
        continue
      }
      if (!f.near(r)) f.move(r, f.home, true)
      else f.issue(r, 'order:stop')
    }
    chasing.delete(id)
  }
  for (const victim of contacts) {
    const site = attackers.get(victim.id)!
    const squad = f.force
      .filter(
        (r) =>
          !assigned.has(r.id) &&
          products[r.type]!.group !== 'naval' &&
          !r.combat?.deployed &&
          !tag(r.type, 'sentry') &&
          !(tag(r.type, 'basic') && products[r.type]!.alternate) &&
          distance(r, site) <= 28 ** 2 &&
          canFire(f, r, victim) &&
          (units[r.type]!.movement === 'air' || f.connected(units[r.type]!.movement, r, victim)),
      )
      .sort((a, b) => distance(a, victim) - distance(b, victim))
    const committed = [...chasing.values()].filter((id) => id === victim.id).length
    // A shot at an isolated picket can otherwise lure the last tank
    // half a map away. A repair IFV cannot provide covering fire.
    const lone = squad.length === 1 && !committed && squad[0]
    if (
      lone &&
      !f.near(site) &&
      !f.near(victim) &&
      (products[site.type]!.group === 'defense' || tag(site.type, 'tech-site')) &&
      units[lone.type]!.movement !== 'air' &&
      f.armed(victim) &&
      !f.intruder(victim) &&
      distance(lone, victim) > 14 ** 2 &&
      !f.force.some((u) => u !== lone && distance(u, victim) <= 10 ** 2 && canFire(f, u, victim))
    )
      continue
    for (const r of squad.slice(0, Math.max(0, 4 - committed))) {
      chasing.set(r.id, victim.id)
      assigned.add(r.id)
      const order = r.own!.order
      if (order.kind !== 'attack' || order.target !== victim.id)
        f.issue(r, 'order:attack', { target: victim.id })
    }
  }
}

export function rocketeers(f: Front) {
  if (f.h.faction !== 'allies' || !f.land) return
  const squad = f.force.filter(
    (r) =>
      !f.assigned.has(r.id) &&
      f.products[r.type]!.group === 'infantry' &&
      f.units[r.type]!.movement === 'air',
  )
  if (!squad.length) return
  let prey: Row | undefined
  if (squad.length >= 2) {
    const aa = f.enemies.filter((r) => f.tag(r.type, 'antiair'))
    let best = Infinity
    // Preserve the first equally close target in observation order.
    for (const r of f.enemies) {
      const score = distance(r, squad[0]!)
      if (
        score >= best ||
        !(f.tag(r.type, 'miner') || f.tag(r.type, 'artillery') || f.tag(r.type, 'refinery'))
      )
        continue
      if (!canFire(f, squad[0]!, r) || aa.some((e) => distance(e, r) < 12 ** 2)) continue
      prey = r
      best = score
    }
  }
  const lead = f.armor.find((r) => !f.near(r) && f.tag(r.type, 'tank'))
  for (const r of squad) {
    const target = f.threats.find((e) => canFire(f, r, e)) ?? prey
    const order = r.own!.order
    if (target) {
      f.assigned.add(r.id)
      if (order.kind !== 'attack' || order.target !== target.id)
        f.issue(r, 'order:attack', { target: target.id })
    } else if (lead && f.idle(r) && distance(r, lead) > 6 ** 2) f.move(r, lead, true)
    // Unassigned Rocketeers accompany the next armoured wave.
  }
}

// A heavy bomber or a missile launcher can demolish several buildings
// before the main wave can turn around. Redirect only units that can hit it.
export function intercept(f: Front) {
  const { enemies, units, products, home, tag, assigned, issue } = f
  const contacts = enemies
    .filter((r) => (distance(home, r) < 36 ** 2 || f.attackers.has(r.id)) && !r.combat?.shield)
    .sort((a, b) => distance(home, a) - distance(home, b))
  if (f.types.has('dron')) {
    for (const r of f.force) {
      if (r.type !== 'dron' || assigned.has(r.id) || r.own!.status?.mission?.kind === 'enter') continue
      const controller = contacts.find(
        (e) =>
          (e.type === 'mind' || e.type === 'tele') &&
          distance(home, e) <= 26 ** 2 &&
          distance(r, e) <= 20 ** 2 &&
          canFire(f, r, e) &&
          f.connected(units.dron!.movement, r, e),
      )
      if (!controller) continue
      assigned.add(r.id)
      const order = r.own!.order
      if (order.kind !== 'attack' || order.target !== controller.id)
        issue(r, 'order:attack', { target: controller.id })
    }
  }
  const bomber = contacts.find((r) => tag(r.type, 'bomber') && units[r.type]!.movement === 'air')
  const artillery =
    f.siegeFleet[0] ?? contacts.find((r) => tag(r.type, 'artillery') && tag(r.type, 'manual-fire'))
  const salvo = contacts.find((r) => r.combat?.missile)
  // Catch the loaded carrier on approach. After unloading, engage its
  // crew before they can enter a building or detonate a charge.
  const agents = f.threats.filter((e) => f.intruder(e) || e.type === 'terror' || e.type === 'tany')
  if (!bomber && !artillery && !salvo && !agents.length) return
  const threatened = artillery && f.attackers.get(artillery.id)
  for (const r of f.force) {
    if (assigned.has(r.id) || products[r.type]!.group === 'naval' || tag(r.type, 'bomber') || !f.near(r))
      continue
    // A deployed guard cannot follow an engineer at the far side of
    // the base. A forced, out-of-range order silences it indefinitely.
    const reach = r.combat?.deployed ? f.profile[r.type]!.range : 13
    const intruder = agents.find((e) => distance(r, e) <= reach ** 2 && canFire(f, r, e))
    if (intruder) {
      assigned.add(r.id)
      const order = r.own!.order
      if (order.kind !== 'attack' || order.target !== intruder.id)
        issue(r, 'order:attack', { target: intruder.id })
      continue
    }
    const flying = units[r.type]!.movement === 'air'
    if (
      bomber &&
      tag(r.type, 'sentry') &&
      !r.combat?.deployed &&
      products[r.type]!.alternate &&
      distance(r, bomber) < 10 ** 2
    ) {
      issue(r, 'order:deploy', { deployed: true })
      continue
    }
    if (!flying && tag(r.type, 'antiair') && !r.combat?.deployed) {
      if (salvo && canFire(f, r, salvo) && distance(r, salvo) <= 8 ** 2) {
        assigned.add(r.id)
        const order = r.own!.order
        if (order.kind !== 'attack' || order.target !== salvo.id)
          issue(r, 'order:attack', { target: salvo.id })
        continue
      }
      if (threatened && distance(r, threatened) > 6 ** 2) {
        const d = products[threatened.type]!
        const at = [...ring(threatened, d.width, d.height, 2)].find(
          (p) => f.connected(units[r.type]!.movement, r, p) && !f.blocked().has(p.y * f.b.width + p.x),
        )
        if (at) {
          f.blocked().add(at.y * f.b.width + at.x)
          f.move(r, at, true)
          continue
        }
      }
    }
    const target =
      bomber &&
      (flying || (tag(r.type, 'antiair') && (!f.beyondLine(bomber) || distance(r, bomber) <= 8 ** 2))) &&
      canFire(f, r, bomber)
        ? bomber
        : artillery && flying && canFire(f, r, artillery)
          ? artillery
          : undefined
    if (!target || (r.combat?.deployed && distance(r, target) > 8 ** 2)) continue
    assigned.add(r.id)
    const order = r.own!.order
    if (order.kind !== 'attack' || order.target !== target.id)
      issue(r, 'order:attack', { target: target.id })
  }
}

// Deploy the first guards before a transport can unload at the yard.
// Leave other recruits free to board a Fortress or reinforce an outpost.
export function garrison(f: Front) {
  const { home, tag, products, assigned } = f
  let gi = 3,
    sentry = 4
  const yard = f.yard
  if (!yard) {
    // A picket of ordinary infantry just outside firing range can pin
    // an entire garrison forever. Leave two men behind and send a squad
    // only with local superiority and a short approach, never under fire.
    const troops = f.count('basic')
    const reserve = f.land && f.has('barracks') && !f.factories && !f.mcvs.length && troops >= 7
    const target = reserve && f.threats[0]
    const sweep =
      target &&
      !f.attackers.size &&
      troops >= 2 + 2 * f.threats.length &&
      f.threats.every((e) => tag(e.type, 'basic') && !e.combat?.deployed && !e.combat?.moving)
    const squad = sweep
      ? f.force.filter((r) => tag(r.type, 'basic') && f.near(r) && !assigned.has(r.id) && f.idle(r))
      : []
    const close =
      squad.length >= 5 && target && (f.roads.path(squad[0]!, target, 3)?.length ?? Infinity) <= 15
    const sortie = reserve && (!f.threats.length || close)
    let rear = 0
    for (const r of f.force) {
      if (!r.combat?.deployed || (!tag(r.type, 'basic') && !tag(r.type, 'sentry'))) continue
      if (
        sortie &&
        tag(r.type, 'basic') &&
        f.near(r) &&
        !r.own!.status?.origin &&
        !assigned.has(r.id) &&
        f.idle(r)
      ) {
        if (rear >= 2) {
          f.issue(r, 'order:deploy', { deployed: false })
          continue
        }
        rear++
      }
      assigned.add(r.id)
    }
    if (close && target) {
      const mobile = squad.filter((r) => !r.combat?.deployed)
      if (mobile.length >= 5) for (const r of mobile) f.move(r, target, true)
    }
    return
  }
  const box = products[yard.type]!
  const approach = f.starts[0] ?? f.objective
  // An incursion can entrench the whole reserve. Release a group at once
  // and avoid toggling deployment when a scout briefly leaves our sight.
  const release =
    f.landSquad &&
    f.tick % 150 === 0 &&
    !f.threats.length &&
    !f.airPost &&
    f.count('basic') >= gi + f.landSquad &&
    !f.armedEnemies.some((r) => distance(r, home) < 21 ** 2)
  const intruders = f.threats.filter(
    (e) =>
      distance(home, e) <= 9 ** 2 &&
      products[e.type]!.group === 'infantry' &&
      f.units[e.type]!.movement !== 'air' &&
      !e.combat?.landing &&
      f.armed(e),
  )
  const stations = [...ring(yard, box.width, box.height, 4)]
    .filter(
      (p) =>
        !f.roads.bridgeLanes.has(p.y * f.b.width + p.x) &&
        !f.driveways().has(p.y * f.b.width + p.x) &&
        distance(p, approach) < distance(home, approach) &&
        f.connected('foot', home, p),
    )
    .sort((a, b) => distance(a, approach) - distance(b, approach))
  for (const r of f.force) {
    if (
      assigned.has(r.id) ||
      !products[r.type]!.alternate ||
      (!r.combat?.deployed && distance(home, r) > 10 ** 2)
    )
      continue
    if (tag(r.type, 'basic')) {
      if (gi) gi--
      else if (!r.combat?.deployed) continue
      else if (release && !r.own!.status?.origin && distance(home, r) < 16 ** 2 && f.idle(r)) {
        f.issue(r, 'order:deploy', { deployed: false })
        continue
      }
    } else if (tag(r.type, 'sentry')) {
      if (sentry) sentry--
      else if (!r.combat?.deployed) continue
    } else continue
    // Airdrops can land behind a deployed line. Shift riflemen around
    // the yard only when none of their current firing arcs reach the drop.
    if (tag(r.type, 'basic') && intruders.length >= 3 && distance(home, r) < 13 ** 2) {
      const reach = f.b.guns[products[r.type]!.alternate]!.range / CELL
      const victim = intruders.find((u) => canFire(f, r, u) && f.connected('foot', r, u))
      if (victim && !f.threats.some((e) => distance(e, r) <= reach ** 2 && canFire(f, r, e))) {
        const cell = [...ring(victim, 1, 1, Math.max(1, Math.floor(reach) - 1))]
          .filter(
            (p) =>
              distance(p, victim) <= reach ** 2 &&
              !f.blocked().has(p.y * f.b.width + p.x) &&
              f.connected('foot', r, p),
          )
          .sort((a, b) => distance(a, r) - distance(b, r))[0]
        if (cell) {
          f.blocked().add(cell.y * f.b.width + cell.x)
          if (r.combat?.deployed) f.issue(r, 'order:deploy', { deployed: false })
          else f.move(r, cell)
          continue
        }
      }
    }
    if (!r.combat?.deployed) {
      // Finish yielding before deploying again. A threat at a distant
      // outpost should not interrupt a short step off the mining lane.
      const walk = r.own!.order
      if (
        walk.kind === 'move' &&
        ((!f.threats.length &&
          f.armor.some((u) => u.own!.status?.pathBlocked && distance(u, r) <= 10 ** 2)) ||
          (f.h.credits < 1500 &&
            !r.own!.status?.mission &&
            distance(r, walk.destination) <= 8 ** 2 &&
            f.refineries.some((u) => distance(f.center(u), r) <= 8 ** 2) &&
            f.miners.some((u) => distance(u, r) <= 10 ** 2) &&
            !f.threats.some((u) => distance(u, r) < 10 ** 2)))
      ) {
        assigned.add(r.id)
        continue
      }
      // A guard already on the line owns its cell. Filtering occupied
      // stations before this test would send it to a new post every turn.
      const inLane =
        f.driveways().has(r.y * f.b.width + r.x) || f.roads.bridgeLanes.has(r.y * f.b.width + r.x)
      if (
        (!inLane && stations.some((p) => distance(p, r) <= 2)) ||
        (f.threats.length && !r.own!.status?.mission)
      ) {
        f.issue(r, 'order:deploy', { deployed: true })
        continue
      }
      if (!f.idle(r)) {
        if (r.own!.order.kind === 'move' && !f.threats.length) assigned.add(r.id)
        continue
      }
      const free = stations.filter((p) => !f.blocked().has(p.y * f.b.width + p.x))
      const at = free[(tag(r.type, 'sentry') ? sentry : 4 + gi) % free.length]
      if (
        at &&
        !f.threats.length &&
        distance(r, at) > 2 ** 2 &&
        !f.blocked().has(at.y * f.b.width + at.x)
      ) {
        f.blocked().add(at.y * f.b.width + at.x)
        f.move(r, at)
      } else if (!inLane) f.issue(r, 'order:deploy', { deployed: true })
      continue
    }
    assigned.add(r.id)
    const weapon = f.b.guns[products[r.type]!.alternate]!
    const targets = f.threats.filter(
      (e) => distance(e, r) <= (weapon.range / CELL) ** 2 && canFire(f, r, e),
    )
    const preferred = tag(r.type, 'sentry') ? 'vehicle' : 'infantry'
    const target =
      targets.filter((e) => products[e.type]!.group === preferred).sort((a, b) => a.hp - b.hp)[0] ??
      targets[0]
    const order = r.own!.order
    if (target && (order.kind !== 'attack' || order.target !== target.id))
      f.issue(r, 'order:attack', { target: target.id })
  }
}

// A ground focus order can override automatic AA. Reserve the gun for
// aircraft already inside its firing sphere, never for a distant pursuit.
export function coverAir(f: Front) {
  const contacts = f.armedEnemies.filter(
    (r) =>
      f.units[r.type]!.movement === 'air' &&
      !r.combat?.parked &&
      !r.combat?.deployed &&
      !r.combat?.missile &&
      !f.tag(r.type, 'recon-plane') &&
      (!f.tag(r.type, 'transport') || !!r.combat?.passengers),
  )
  if (!contacts.length) return
  for (const r of f.force) {
    const { airRange } = f.profile[r.type]!
    const state = r.own!
    const order = state.order
    if (
      !airRange ||
      f.assigned.has(r.id) ||
      f.units[r.type]!.movement === 'air' ||
      f.products[r.type]!.group === 'naval' ||
      state.status?.mission ||
      (f.tag(r.type, 'ifv') && r.combat?.passengers) ||
      (order.kind !== 'attack' && order.kind !== 'idle')
    )
      continue
    const target = contacts.find((e) => airReach(f.b, r, e, airRange * CELL, true) && canFire(f, r, e))
    if (!target) continue
    f.assigned.add(r.id)
    if (order.kind !== 'attack' || order.target !== target.id)
      f.issue(r, 'order:attack', { target: target.id })
  }
}

export function crush(f: Front) {
  const { tag, units, products } = f
  for (const r of f.armor) {
    if (!tag(r.type, 'omnicrusher') || f.assigned.has(r.id)) continue
    const m = r.own!.status?.mission
    let tank: Row | undefined
    let best = Infinity
    if (r.hp * 3 > r.maxHp)
      for (const e of f.enemies) {
        const range = distance(r, e)
        if (range > 9 ** 2 || range >= best) continue
        if (
          !e.combat?.shield &&
          !e.combat?.phasing &&
          !e.combat?.lifted &&
          !e.combat?.leaping &&
          products[e.type]!.group === 'vehicle' &&
          units[e.type]!.movement !== 'air' &&
          !tag(e.type, 'omnicrusher') &&
          f.connected(units[r.type]!.movement, r, e)
        ) {
          tank = e
          best = range
        }
      }
    if (tank) {
      if (m?.kind !== 'escort' || m.target !== tank.id) f.issue(r, 'order:follow', { target: tank.id })
      f.assigned.add(r.id)
      continue
    }
    if (m?.kind === 'escort') {
      f.issue(r, 'order:stop')
    }
  }
}

export const INTERCEPT_RADIUS = 16

// Keep local focus fire from starting a pursuit while the next wave forms.
// Intercept at a fixed point inside the perimeter. Idle units still fire
// automatically in weapon range and can turn back when the attacker leaves.
export function holdLine(f: Front, r: Row) {
  const { assigned, threats, home, tag, units, products } = f
  assigned.add(r.id)
  const range = Math.max(1, ...units[r.type]!.weapons.map((id) => f.b.guns[id]!.range / CELL))
  const order = r.own!.order
  // Fire on the same damaged tank before shooting the accompanying riflemen.
  // Finish targets inside the line without chasing retreating armour.
  if (tag(r.type, 'tank')) {
    const tank = threats
      .filter(
        (e) =>
          products[e.type]!.group === 'vehicle' &&
          !tag(e.type, 'miner') &&
          distance(e, r) <= (range + 0.5) ** 2 &&
          canFire(f, r, e),
      )
      .sort((a, b) => a.hp - b.hp || a.id - b.id)[0]
    if (tank) {
      if (order.kind !== 'attack' || order.target !== tank.id)
        f.issue(r, 'order:attack', { target: tank.id })
      return
    }
  }
  const first = threats.find((e) => distance(e, home) < INTERCEPT_RADIUS ** 2 && canFire(f, r, e))
  if (order.kind === 'attack') {
    const target = f.enemies.find((e) => e.id === order.target)
    if (target) {
      const d = products[target.type]!
      const dx = Math.max(0, target.x - r.x, r.x - target.x - d.width + 1)
      const dy = Math.max(0, target.y - r.y, r.y - target.y - d.height + 1)
      const reach =
        r.own!.status?.mission?.kind === 'advance' && distance(target, home) <= INTERCEPT_RADIUS ** 2
          ? Math.max(range, units[r.type]!.sight)
          : range
      if (dx * dx + dy * dy <= (reach + 1) ** 2) return
    }
    f.issue(r, 'order:stop')
    return
  }
  const victim = threats.find((e) => distance(e, r) <= range ** 2 && canFire(f, r, e))
  if (victim) {
    f.issue(r, 'order:attack', { target: victim.id })
    return
  }
  const mission = r.own!.status?.mission
  if (f.contested && mission?.kind === 'advance' && f.beyondLine(mission.target)) {
    f.issue(r, 'order:stop')
    return
  }
  if (!f.idle(r)) return
  if (!first) {
    if (!f.near(r) || (f.contested && f.beyondLine(r))) {
      const at = f.approach(r, home)
      if (at) f.move(r, at)
    } else f.stage(r)
    return
  }
  const infantry = tag(r.type, 'basic') || tag(r.type, 'sentry')
  if (infantry && products[r.type]!.alternate && distance(r, first) < 8 ** 2) {
    f.issue(r, 'order:deploy', { deployed: true })
    return
  }
  // Hold long-range support behind the tanks. A shared move destination
  // can both block a bridge and prevent the trailing units firing en route.
  const length = Math.max(1, Math.sqrt(distance(first, home)))
  const depth = Math.max(0, Math.min(6, length - range + 0.5))
  const flank = (r.id % 5) - 2
  const dx = (first.x - home.x) / length,
    dy = (first.y - home.y) / length
  const aim = {
    x: Math.round(home.x + depth * dx - flank * dy),
    y: Math.round(home.y + depth * dy + flank * dx),
  }
  if (distance(r, aim) < 3 ** 2 || distance(r, first) < (range + 1) ** 2) return
  const local = f.contested && distance(home, r) <= 14 ** 2 ? f.shortRoute(r) : undefined
  for (let n = 0; n <= 3; n++)
    for (const at of ring(aim, 1, 1, n)) {
      const key = at.y * f.b.width + at.x
      if (
        !f.connected(units[r.type]!.movement, r, at) ||
        f.blocked().has(key) ||
        f.roads.bridgeLanes.has(key) ||
        (local && !local(at))
      )
        continue
      f.blocked().add(key)
      f.move(r, at, !f.contested)
      return
    }
}

export function canFire(f: Front, r: Row, victim: Row, allowReposition = false) {
  const { b, units, products } = f
  const v = units[victim.type]!,
    d = products[r.type]!,
    profile = f.profile[r.type]!,
    target = f.profile[victim.type]!
  if (
    victim.combat?.shield ||
    victim.combat?.phasing ||
    victim.combat?.lifted ||
    !validMatchup(b, r, victim, f.h.bridgeDamage) ||
    target.tags.has('invulnerable')
  )
    return false
  if (d.waterTarget === 'surface' && v.tags.includes('submerged') && !victim.combat?.surfaced)
    return false
  const air = !!victim.combat?.landing || (v.movement === 'air' && !victim.combat?.parked)
  const water = overWater(b, victim, f.h.bridgeDamage)
  if (f.repairCar(r)) return false
  const guns = r.combat?.deployed && d.alternate ? [d.alternate] : profile.guns
  const unsafe = f.unsafeApproach.get(r.id)
  return guns.some((id) => {
    const gun = b.guns[id],
      meta = b.weapons[id]
    if (!gun || !meta || meta.electricAssault || (victim.combat?.erasing && meta.effect !== 'erase'))
      return false
    if (id === d.demolition && building(products[victim.type]!))
      return !victim.combat?.c4 && !target.tags.has('c4-proof')
    // A charge can bring the span down under the commando. At the end
    // of a bridge the nearest planting cell can still be on the bank.
    if (
      id === d.demolition &&
      products[victim.type]!.group === 'vehicle' &&
      !victim.under &&
      b.bridges[victim.y * b.width + victim.x]
    ) {
      const x = victim.x + Math.sign(r.x - victim.x)
      const y = victim.y + Math.sign(r.y - victim.y)
      if (b.bridges[y * b.width + x]) return false
    }
    if (!(air ? meta.air : meta.ground) || !gun.verses[v.armor]) return false
    if (air && !airReach(b, r, victim, gun.range)) return false
    if (unsafe) {
      const at = nearest(r, victim, products[victim.type]!)
      if (distance(r, at) > (gun.range / CELL) ** 2 && unsafe(at)) return false
    }
    if (!air && d.landTarget === 'secondary' && !water && id !== d.secondary) return false
    if (
      !air &&
      water &&
      d.waterTarget === 'hull-secondary' &&
      (id === d.secondary) !==
        (products[victim.type]!.marine && !v.tags.includes('organic') && !v.tags.includes('amphibious'))
    )
      return false
    if (!air && water && d.waterTarget === 'primary' && id === d.secondary) return false
    if (
      gun.mode === 'control' &&
      (f.resisted.has(victim.id) ||
        victim.combat?.construction?.reverse ||
        victim.combat?.controlled ||
        r.combat?.controlled ||
        (v.immune &&
          !(
            meta.effect === 'psi-building' &&
            building(products[victim.type]!) &&
            !target.tags.has('psi-immune')
          )))
    )
      return false
    if (meta.effect === 'tractor' && building(products[victim.type]!)) return false
    if (gun.mode !== 'control' && !gun.damage) return false
    if (profile.tags.has('wave') && d.secondary === id) return false
    if (!air && !f.roads.pursue(r, victim, id)) return false
    return (
      allowReposition ||
      !meta.minimum ||
      distance(r, nearest(r, victim, products[victim.type]!)) >= (meta.minimum / CELL) ** 2
    )
  })
}
