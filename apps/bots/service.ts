import { driveable, footprint, partners, repairBay, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, elevation, type Front } from './front.js'
import { groundFire } from './geography.js'
import { portUnderFire } from './fleet.js'

// Normal miners pick their own refinery. With no production left, direct
// each full load to a working ally, preserving the current gathering trip.
export function aidAllies(f: Front) {
  const { my, products, tag, h, rows, ready } = f
  if (my.some((r) => tag(r.type, 'mcv') || products[r.type]!.producers.length)) return
  const allies = rows.filter(
    (r) =>
      !r.own &&
      r.owner &&
      partners(f.b.teams, f.info.player, r.owner) &&
      !h.eliminatedPlayers.includes(r.owner) &&
      ready(r),
  )
  const depots = allies.filter(
    (d) =>
      tag(d.type, 'refinery') &&
      !products[d.type]!.worker &&
      allies.some((r) => r.owner === d.owner && products[r.type]!.producers.length),
  )
  if (!depots.length) return
  for (const r of my) {
    const s = r.own!.status
    if (
      !tag(r.type, 'miner') ||
      tag(r.type, 'worker') ||
      products[r.type]!.worker ||
      !s?.cargo ||
      !ready(r) ||
      f.assigned.has(r.id)
    )
      continue
    const m = s.mission
    if (m?.kind === 'gather' && !m.returning && s.cargo < products[r.type]!.storage) continue
    const dock = depots
      .sort((a, b) => distance(a, r) - distance(b, r))
      .find((d) => {
        const def = products[d.type]!
        return (
          tag(r.type, 'chrono') ||
          [...ring(d, def.width, def.height)].some((p) => f.connected(f.units[r.type]!.movement, r, p))
        )
      })
    if (!dock) continue
    f.assigned.add(r.id)
    if (m?.kind !== 'gather' || !m.returning || m.depot !== dock.id)
      f.issue(r, 'order:enter', { target: dock.id })
  }
}

// The private driveway opens only for a vehicle seeking service at this
// particular bay. A sealed depot must not keep pulling it out of a column.
function reachesBay(f: Front, r: Row, dock: Row) {
  const d = f.products[dock.type]!
  const bay = repairBay(dock, d)
  const blocked = f.roads.vehicleObstacles().copy()
  for (const p of footprint(dock, d)) if (driveable(dock, d, p)) blocked.delete(p.y * f.b.width + p.x)
  blocked.delete(bay.y * f.b.width + bay.x)
  if (!f.roads.path(r, bay, 0, blocked)) return false

  // leaveDepot sends the repaired vehicle out the front. It cannot
  // drive back through the bay once its service mission has ended.
  const area = f.roads.zones(f.units[r.type]!.movement).at
  const home = area(r)
  if (!home) return true
  for (const y of [bay.y, bay.y - 1, bay.y + 1]) {
    const at = { x: dock.x + d.width, y }
    if (Math.abs(elevation(f.b, at) - elevation(f.b, dock)) > 1) continue
    const exit = area(at)
    if (exit) return exit === home
  }
  return false
}

// A repair IFV is both a transport and a weapons platform to the rest of
// the planner. Claim it, its engineer and the patient before combat orders.
export function service(f: Front, rescue: boolean) {
  const { my, tag, products, units, ready, assigned, issue, h, connected, near } = f
  const vehicle = (r: Row) => products[r.type]!.group === 'vehicle' && units[r.type]!.movement !== 'air'
  const ship = (r: Row) => products[r.type]!.group === 'naval'
  const { repairCar } = f
  const docks = my.filter(
    (r) => ready(r) && (tag(r.type, 'depot') || products[r.type]!.producers.includes('naval')),
  )
  const busy = new Set<number>()
  let boarding = false
  for (const r of my) {
    const m = r.own!.status?.mission
    if (m?.kind !== 'enter' && m?.kind !== 'service') continue
    if (docks.some((d) => d.id === m.target) && (ship(r) || vehicle(r))) {
      assigned.add(r.id)
      busy.add(m.target)
    } else if (
      tag(r.type, 'engineer') &&
      my.some((c) => c.id === m.target && tag(c.type, 'ifv')) &&
      !assigned.has(m.target)
    ) {
      assigned.add(r.id)
      assigned.add(m.target)
      boarding = true
    }
  }
  const patients = my
    .filter(
      (r) =>
        (ship(r) || vehicle(r)) &&
        ready(r) &&
        !assigned.has(r.id) &&
        !r.own!.controllers &&
        !tag(r.type, 'mcv') &&
        !tag(r.type, 'slave-mine') &&
        r.hp < r.maxHp,
    )
    .sort((a, b) => a.hp * b.maxHp - b.hp * a.maxHp)
  const cars = my.filter((r) => !assigned.has(r.id) && repairCar(r))
  const unsafe = groundFire(f)
  for (const car of cars) {
    // Mind control changes the owner, not the engineer's repair weapon.
    // Reserve the car even while it cannot accept a new service order.
    assigned.add(car.id)
    if (!ready(car)) continue
    const m = car.own!.status?.mission
    const patient = patients.find(
      (r) =>
        !assigned.has(r.id) &&
        !ship(r) &&
        !tag(r.type, 'submerged') &&
        distance(car, r) < 26 ** 2 &&
        connected(units[car.type]!.movement, car, r) &&
        (!unsafe(r) || distance(car, r) <= 4 ** 2),
    )
    if (!patient) {
      if (m?.kind === 'enter') issue(car, 'order:stop')
      else if (f.idle(car) && !near(car)) f.move(car, f.home)
      else f.stage(car)
      continue
    }
    if (m?.kind !== 'enter' || m.target !== patient.id) issue(car, 'order:enter', { target: patient.id })
    if (!tag(patient.type, 'miner') && !unsafe(patient)) {
      assigned.add(patient.id)
      if (patient.own!.status?.mission?.kind === 'advance') issue(patient, 'order:stop')
    }
  }
  // Service docks charge credits. Keep the last miner working, avoid
  // pulling a healthy front line out of combat, and reserve each bay once.
  if (h.credits >= 100)
    for (const dock of docks) {
      const def = products[dock.type]!
      const naval = def.producers.includes('naval')
      if (
        busy.has(dock.id) ||
        (naval ? portUnderFire(f, f.center(dock)) : rescue || unsafe(f.center(dock)))
      )
        continue
      const patient = patients.find((r) => {
        if (assigned.has(r.id) || ship(r) !== naval || tag(r.type, 'miner') || repairCar(r)) return false
        // Ships repair alongside the yard. Its centre is an occupied
        // foundation and can even be in a different movement region.
        if (naval) {
          if (r.hp * 10 > r.maxHp * 8 && (f.siegeFleet.length || f.airPost)) return false
          return [...ring(dock, def.width, def.height)].some(
            (at) => connected(units[r.type]!.movement, r, at) && (!unsafe(at) || r.hp * 2 <= r.maxHp),
          )
        }
        if (r.hp * 10 > r.maxHp * (f.threats.length ? 6 : 9)) return false
        if (distance(dock, r) > (r.hp * 2 <= r.maxHp ? 40 : 24) ** 2) return false
        return reachesBay(f, r, dock)
      })
      if (patient) issue(patient, 'order:enter', { target: dock.id })
    }
  if (rescue || h.faction !== 'allies' || cars.length || boarding || !f.has('factory')) return
  const combat = f.armor.filter((r) => !tag(r.type, 'ifv'))
  const needed = patients.some((r) => vehicle(r) && !assigned.has(r.id) && !tag(r.type, 'miner'))
  const sustained = f.has('tech') && f.miners.length >= 3 && combat.length >= 3 && !f.threats.length
  if (!needed && combat.length < 3) return
  if (f.threats.some(f.intruder)) return
  const car = my.find(
    (r) =>
      tag(r.type, 'ifv') &&
      ready(r) &&
      !assigned.has(r.id) &&
      !r.combat?.passengers &&
      !r.own!.status?.firstPassenger &&
      near(r),
  )
  if (!car) {
    if (combat.length >= 3 && h.credits >= (sustained ? 750 : needed ? 1500 : 2100))
      f.plan(f.find('vehicle', 'ifv'))
    return
  }
  const crew = my.find(
    (r) =>
      tag(r.type, 'engineer') &&
      ready(r) &&
      !assigned.has(r.id) &&
      f.idle(r) &&
      near(r) &&
      connected(units[r.type]!.movement, r, car),
  )
  // A fresh engineer still walking out of the barracks cannot receive
  // an entry order yet. Let it clear the door before buying another.
  const exiting =
    !crew &&
    my.some(
      (r) =>
        tag(r.type, 'engineer') &&
        !assigned.has(r.id) &&
        r.own?.status?.mission?.kind === 'exit' &&
        near(r) &&
        connected(units[r.type]!.movement, r, car),
    )
  if (
    !crew &&
    !exiting &&
    (!f.find('infantry', 'engineer') || h.credits < (sustained ? 250 : needed ? 600 : 2100))
  )
    return
  assigned.add(car.id)
  if (!f.idle(car)) issue(car, 'order:stop')
  if (crew) issue(crew, 'order:enter', { target: car.id })
  else if (!exiting) f.plan(f.find('infantry', 'engineer'))
}
