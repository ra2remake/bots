import { building, CELL } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'

// A passenger is absent from the unit list once aboard. Reserve the space
// for units still walking to the door, including orders from the last tick.
export function loadCrews(f: Front) {
  const { rows, products, tag, ready, force, assigned, issue, home, objective, threats } = f
  const hosts = rows.filter(
    (r) =>
      (r.own || (!r.owner && tag(r.type, 'garrison'))) &&
      products[r.type]!.occupants &&
      ready(r) &&
      r.hp * 3 > r.maxHp &&
      !assigned.has(r.id),
  )
  for (const host of hosts) {
    const d = products[host.type]!,
      vehicle = d.group === 'vehicle'
    const shelter = tag(host.type, 'garrison'),
      bunker = tag(host.type, 'tankbunker')
    const ifv = tag(host.type, 'ifv')
    if (!shelter && !tag(host.type, 'open') && !ifv) continue
    if (
      shelter &&
      (distance(home, host) > 14 ** 2 || distance(host, objective) > distance(home, objective))
    )
      continue
    let room = d.occupants - (host.own?.status?.used ?? host.combat?.passengers ?? 0)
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
    if (nearbyCrew()) boarding = true
    if (vehicle && boarding && !threats.length) {
      assigned.add(host.id)
      if (host.own!.order.kind === 'move') issue(host, 'order:stop')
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
          if (distance(r, host) > (vehicle ? 10 : shelter ? 7 : 12) ** 2) return false
          if (bunker) return products[r.type]!.group === 'vehicle' && tag(r.type, 'antiair')
          if (ifv) return r.type === 'snipe'
          if (shelter || !vehicle) return tag(r.type, 'occupy')
          return tag(r.type, 'sentry') || tag(r.type, 'basic')
        })
        .sort(
          (a, b) =>
            Number(tag(b.type, 'sentry')) - Number(tag(a.type, 'sentry')) ||
            distance(a, host) - distance(b, host),
        )
      let sent = 0
      for (const r of troops) {
        const size = products[r.type]!.size
        if (size > d.loadLimit || (!bunker && size > room)) continue
        if (!vehicle && !f.connected(f.units[r.type]!.movement, r, host)) continue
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
      !tag(r.type, 'uncrushable'),
  )
  let deployed = false
  for (const r of my) {
    if (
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
  const { threats, force, home, assigned, near, units, products, tag, issue } = f
  if (!threats.length) return
  const first = threats[0]!
  for (const r of force) {
    if (assigned.has(r.id) || !near(r) || products[r.type]!.group === 'naval') continue
    const agent = threats.find(
      (e) => f.intruder(e) && distance(r, e) <= 13 ** 2 && units[e.type]!.movement !== 'air',
    )
    if (agent && canFire(f, r, agent)) {
      assigned.add(r.id)
      const order = r.own!.order
      if (order.kind !== 'attack' || order.target !== agent.id)
        issue(r, 'order:attack', { target: agent.id })
      continue
    }
    if (!tag(r.type, 'basic') && !tag(r.type, 'sentry')) continue
    const inRange = threats.some((e) => distance(e, r) <= 6 ** 2)
    if (inRange || distance(first, home) < 10 ** 2) continue
    const guard = f.my
      .filter(
        (u) =>
          products[u.type]!.group === 'defense' &&
          (tag(u.type, 'guard') || tag(u.type, 'open')) &&
          distance(u, home) < 15 ** 2,
      )
      .sort((a, b) => distance(a, first) - distance(b, first))[0]
    if (!guard || distance(first, guard) > distance(first, home)) continue
    assigned.add(r.id)
    if (r.combat?.deployed) continue
    if (distance(r, guard) > 4 ** 2) {
      const at = { x: guard.x + Math.sign(home.x - guard.x), y: guard.y + Math.sign(home.y - guard.y) }
      if (f.connected('foot', r, at) && distance(r, at) > 3 ** 2) f.move(r, at)
    } else if (products[r.type]!.alternate) issue(r, 'order:deploy', { deployed: true })
  }
}

export function canFire(f: Front, r: Row, victim: Row) {
  const { b, units, tag, products } = f
  const v = units[victim.type]!,
    d = products[r.type]!
  if (
    victim.combat?.shield ||
    victim.combat?.phasing ||
    victim.combat?.lifted ||
    tag(victim.type, 'invulnerable')
  )
    return false
  if (
    tag(r.type, 'magnet') &&
    !building(products[victim.type]!) &&
    (!['vehicle', 'naval'].includes(products[victim.type]!.group) || v.tags.includes('organic'))
  )
    return false
  if (d.waterTarget === 'surface' && v.tags.includes('submerged') && !victim.combat?.surfaced)
    return false
  if (d.landTarget === 'never' && v.movement !== 'air' && !products[victim.type]!.marine) return false
  if (tag(r.type, 'ifv') && r.own?.status?.firstPassenger && tag(r.own.status.firstPassenger, 'engineer'))
    return false
  const air = v.movement === 'air' && !victim.combat?.parked
  const guns =
    r.combat?.deployed && d.alternate
      ? [d.alternate]
      : [...units[r.type]!.weapons, ...d.antiAir, d.secondary]
  return guns.some((id) => {
    const gun = b.guns[id],
      meta = b.weapons[id]
    if (!gun || !meta || !(air ? meta.air : meta.ground) || !gun.verses[v.armor]) return false
    if (
      gun.mode === 'control' &&
      (victim.combat?.controlled ||
        r.combat?.controlled ||
        (v.immune &&
          !(
            meta.effect === 'psi-building' &&
            building(products[victim.type]!) &&
            !tag(victim.type, 'psi-immune')
          )))
    )
      return false
    if (meta.effect === 'tractor' && building(products[victim.type]!)) return false
    if (gun.mode !== 'control' && !gun.damage) return false
    if (tag(r.type, 'wave') && d.secondary === id) return false
    return !meta.minimum || distance(r, victim) >= (meta.minimum / CELL) ** 2
  })
}
