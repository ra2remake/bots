import {
  building,
  CELL,
  nearest,
  ring,
  type Row,
  type Point,
} from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'
import { clearance } from './column.js'
import { canFire } from './defense.js'
import { passage } from './routes.js'

function engage(f: Front, r: Row, target: Row) {
  f.assigned.add(r.id)
  const order = r.own!.order
  if (order.kind !== 'attack' || order.target !== target.id)
    f.issue(r, 'order:attack', { target: target.id })
}

type Field = { at: Point; range: number }
const inField = (fields: Field[], p: Point) =>
  fields.some((h) => distance(p, h.at) <= (h.range + 0.5) ** 2)

// A dismissed Desolator leaves a live field. Pull foot troops out at
// the near edge and let an existing outward move finish uninterrupted.
function withdrawFromRadiation(f: Front, fields: Field[]) {
  for (const r of f.force) {
    const movement = f.units[r.type]!.movement
    if (
      f.assigned.has(r.id) ||
      movement === 'air' ||
      f.tag(r.type, 'radproof') ||
      r.combat?.deployed ||
      r.own!.status?.mission?.kind === 'enter'
    )
      continue
    const step = r.combat?.moving
    const h = fields.find(
      ({ at, range }) =>
        distance(r, at) <= (range + 0.5) ** 2 || (step && distance(step, at) <= (range + 0.5) ** 2),
    )
    if (!h) {
      // Check the actual direction. Units along the rim are still free
      // to intercept an aircraft or advance along an uncontaminated road.
      if (f.idle(r) && fields.some(({ at, range }) => distance(r, at) <= (range + 2) ** 2))
        f.unsafeApproach.set(r.id, (goal) =>
          fields.some(({ at, range }) => clearance(r, goal, at) < range + 0.5),
        )
      continue
    }
    if (movement !== 'foot') continue
    const order = r.own!.order
    if (
      step &&
      order.kind === 'move' &&
      distance(step, h.at) > distance(r, h.at) &&
      !inField(fields, order.destination)
    ) {
      f.assigned.add(r.id)
      continue
    }
    const safe = [...ring(h.at, 1, 1, Math.ceil(h.range) + 2)]
      .filter(
        (p) =>
          !inField(fields, p) && !f.blocked().has(p.y * f.b.width + p.x) && f.connected('foot', r, p),
      )
      .sort((a, b) => distance(r, a) - distance(r, b))[0]
    if (safe) f.move(r, safe)
  }
}

// Centered radiation hits allies after the operator leaves. Check the
// whole field, including the outer ring and teammates stepping into it.
export function radiation(f: Front) {
  const fields: Field[] = (f.h.hazards ?? []).filter((h) => h.intensity && h.until > f.tick)
  if (!fields.length && !f.count('desolator')) return fields
  const exposed = (r: Row) =>
    !building(f.products[r.type]!) &&
    !f.tag(r.type, 'radproof') &&
    !r.combat?.lifted &&
    !r.combat?.phasing &&
    (f.units[r.type]!.movement !== 'air' || r.combat?.parked || r.combat?.deployed)
  // A field outlives its firer. Leave room for newly trained troops,
  // evacuated garrisons and crews from a refinery about to be sold.
  const recruit = f.h.queues.infantry[0]?.type ?? f.queue.get('infantry')
  const vulnerable = (u: Row) => {
    const d = f.products[u.type]!
    if (!building(d)) return exposed(u)
    if (u.combat?.passengers && u.hp < u.maxHp) return true
    if (u.combat?.construction?.reverse || (d.sellable && f.assigned.has(u.id))) return true
    if (u.own && f.truckDepot(u.type) && f.refineries.length > 1 && f.h.credits < 300) return true
    return (
      d.producers.includes('infantry') &&
      (!u.own || (!!recruit && !f.tag(recruit, 'radproof') && f.units[recruit]!.movement === 'foot'))
    )
  }
  for (const r of f.force) {
    if (!f.tag(r.type, 'desolator') || f.assigned.has(r.id)) continue
    const id = f.products[r.type]!.alternate
    if (!id || f.b.weapons[id]?.effect !== 'radiation') continue
    const reach = f.b.guns[id]!.radius / CELL
    const unsafe = (u: Row) => {
      const gap = distance(r, u)
      if (u === r || gap > (reach + 18) ** 2 || !vulnerable(u)) return false
      const d = f.products[u.type]!
      if (building(d)) return distance(r, nearest(r, u, d)) <= (reach + 1) ** 2
      if (gap <= (reach + 0.5) ** 2) return true
      const mission = u.own?.status?.mission
      // A tank's exit order ends just outside the factory. It may
      // immediately turn towards the same target on its next order.
      if (mission?.kind === 'exit' && gap <= (reach + 5) ** 2) return true
      const path =
        mission?.kind === 'advance'
          ? mission.target
          : u.own?.order.kind === 'move'
            ? u.own.order.destination
            : undefined
      if (path && clearance(u, path, r) < reach + 1) return true
      const step = u.combat?.moving
      return !!step && distance(r, step) < gap && gap <= (reach + 6) ** 2
    }
    const contacts = f.enemies.filter(
      (u) => exposed(u) && !u.combat?.shield && distance(r, u) <= (reach + 10) ** 2,
    )
    const deploy =
      contacts.some((u) => distance(r, u) <= reach ** 2) &&
      // A controlled tank may switch sides before the field expires.
      !contacts.some((u) => u.combat?.controlled && unsafe(u)) &&
      !f.my.some(unsafe) &&
      !f.teammates.some(unsafe)
    // Reserve the landing area in this decision too, before the engine
    // publishes the new field to the next observation.
    if (deploy) fields.push({ at: r, range: reach })
    if (!!r.combat?.deployed !== deploy) f.issue(r, 'order:deploy', { deployed: deploy })
    else if (deploy) f.assigned.add(r.id)
    else if (contacts.length && f.tick % 90 === 0 && f.idle(r)) {
      // A Desolator embedded in the column cannot irradiate its own
      // screen. Let it step to a clear side of an approaching group.
      const mass = contacts.find((e) => contacts.some((u) => u !== e && distance(u, e) <= 6 ** 2))
      if (!mass || distance(r, mass) <= 5 ** 2) continue
      const friends = [...f.my, ...f.teammates].filter(
        (u) => u !== r && vulnerable(u) && distance(u, mass) <= (2 * reach + 3) ** 2,
      )
      const at = [...ring(mass, 1, 1, Math.max(2, Math.floor(reach * 0.7)))]
        .filter(
          (p) =>
            distance(r, p) <= 12 ** 2 &&
            distance(p, mass) <= reach ** 2 &&
            f.connected('foot', r, p) &&
            !f.blocked().has(p.y * f.b.width + p.x) &&
            !friends.some((u) => distance(u, p) <= (reach + 1) ** 2) &&
            !f.armedEnemies.some((e) => distance(e, p) <= f.profile[e.type]!.range ** 2),
        )
        .sort((a, b) => distance(r, a) - distance(r, b))[0]
      if (at) f.move(r, at)
    }
  }
  if (fields.length) withdrawFromRadiation(f, fields)
  return fields
}

function landing(f: Front, p: Point, fields: Field[]) {
  return (
    !inField(fields, p) &&
    !!f.zones('track').at(p) &&
    !f.blocked().has(p.y * f.b.width + p.x) &&
    !f.rows.some((r) => r.x === p.x && r.y === p.y && r.combat?.parked)
  )
}

export function airDefenses(f: Front) {
  const flak = f.armedEnemies.filter(
    (e) => f.tag(e.type, 'antiair') || (e.type === 'bfrt' && e.combat?.passengers),
  )
  return { flak, covered: (at: Point) => flak.some((e) => distance(at, e) < 10 ** 2) }
}

// A base under artillery fire may already have lost its screen. Intercept
// the exposed launcher before replacing ordinary tanks or escorts.
export function counterBattery(f: Front) {
  const { h, choices, products, plan, units } = f
  const incoming = f.armedEnemies.filter(
    (r) =>
      r.type === 'sref' &&
      !r.combat?.shield &&
      !r.combat?.phasing &&
      !r.combat?.lifted &&
      (f.attackers.has(r.id) ||
        distance(r, f.home) < 24 ** 2 ||
        (r.combat?.moving &&
          distance(r, f.home) < 38 ** 2 &&
          distance(r.combat.moving, f.home) < distance(r, f.home))),
  )
  if (!incoming.length) return
  const { covered } = airDefenses(f)
  const open = incoming.some((p) => !covered(p))
  if (open && h.faction === 'allies' && h.pads > h.aircraft && h.aircraft < 2)
    plan(choices.find((id) => products[id]!.group === 'aircraft' && units[id]!.weapons.length > 0))
  if (h.faction !== 'soviet') return
  if (
    open &&
    choices.includes('schp') &&
    !f.types.get('schp') &&
    (f.miners.length >= 2 || h.credits >= 900)
  )
    plan('schp')
  if (
    choices.includes('dron') &&
    !f.types.get('dron') &&
    incoming.some((p) => f.connected(units.dron!.movement, f.home, p))
  )
    plan('dron')
}

// Kirovs need an approach without overlapping flak. Siege choppers can
// instead land outside a static defense and use their long-range gun.
export function airPressure(f: Front, targets: Row[], fields: Field[]) {
  if (!f.count('bomber') && !f.count('deploy-to-land')) return
  const wing = f.force.filter(
    (r) => !f.assigned.has(r.id) && (r.type === 'zep' || f.tag(r.type, 'deploy-to-land')),
  )
  if (!wing.length) return
  const route = passage(f, 'air', 'assault')
  const { flak, covered } = airDefenses(f)
  const sites = targets.filter((e) => !e.combat?.shield)
  for (const r of wing) {
    const chopper = f.tag(r.type, 'deploy-to-land')
    const d = f.products[r.type]!
    const reach = chopper && d.alternate ? f.b.guns[d.alternate]!.range / CELL : 0
    const inRange = (e: Row) => distance(r, nearest(r, e, f.products[e.type]!)) <= reach ** 2
    if (chopper) {
      if (r.combat?.deploymentFrame != null) {
        f.assigned.add(r.id)
        continue
      }
      const siege =
        f.enemies.find((e) => e.type === 'sref' && inRange(e) && canFire(f, r, e)) ??
        sites.find((e) => inRange(e) && canFire(f, r, e)) ??
        f.armedEnemies.find((e) => inRange(e) && canFire(f, r, e))
      const overrun = f.armedEnemies.some(
        (e) =>
          f.units[e.type]!.movement !== 'air' &&
          distance(r, e) <= Math.max(4, f.profile[e.type]!.range) ** 2,
      )
      if (r.combat?.deployed) {
        if (!siege || inField(fields, r) || (overrun && !covered(r)))
          f.issue(r, 'order:deploy', { deployed: false })
        else engage(f, r, siege)
        continue
      }
      if (siege && !overrun && landing(f, r, fields) && !covered(r)) {
        f.issue(r, 'order:deploy', { deployed: true })
        continue
      }
      const prey = f.enemies.find(
        (e) => e.type === 'sref' && !covered(e) && distance(r, e) < 30 ** 2 && canFire(f, r, e),
      )
      if (prey) {
        engage(f, r, prey)
        continue
      }
    }
    for (const victim of sites) {
      if (covered(victim) || !canFire(f, r, victim)) continue
      const at = f.center(victim)
      const via = route(r, at, r)
      if (!via) continue
      if (via !== at) f.move(r, via)
      else engage(f, r, victim)
      break
    }
    if (f.assigned.has(r.id)) continue
    if (chopper && sites[0] && f.idle(r)) {
      const site = sites[0]
      const at = [...ring(f.center(site), 1, 1, Math.max(1, Math.floor(reach) - 2))]
        .filter((p) => !covered(p) && landing(f, p, fields))
        .sort((a, b) => distance(r, a) - distance(r, b))[0]
      if (at) {
        f.move(r, at)
        continue
      }
    }
    if (!sites.length && !f.visible(f.objective)) {
      const via = route(r, f.objective, r)
      if (via) {
        f.move(r, via, true)
        continue
      }
    }
    // Keep the wing available if all approaches are covered. A generic
    // ground advance would otherwise take the aircraft straight over flak.
    if (flak.length) {
      f.assigned.add(r.id)
      if (covered(r) && !f.near(r)) f.move(r, f.home)
    }
  }
}
