import {
  building,
  CELL,
  nearest,
  ring,
  type Row,
  type Point,
} from '@ra2remake/engine/modules/tactics/api.js'
import { distance, groundReach, type Front } from './front.js'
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

// Use the actual AA gun, including mounted secondaries and deployed
// infantry. An unpowered battery or a ground-only deployed chopper is safe.
export function airDefenses(f: Front) {
  const batteries: { r: Row; at: Point; range: number }[] = []
  for (const r of f.armedEnemies) {
    if (r.combat?.phasing || r.combat?.lifted || r.combat?.missile) continue
    const d = f.products[r.type]!
    const guns = r.combat?.deployed && d.alternate ? [d.alternate] : f.profile[r.type]!.guns
    let range = r.type === 'bfrt' && r.combat?.passengers ? 8 : 0
    for (const id of guns)
      if (id && f.b.weapons[id]?.air && f.b.guns[id]?.damage)
        range = Math.max(range, f.b.guns[id]!.range / CELL)
    if (range) batteries.push({ r, at: f.center(r), range: range + (building(d) ? 0 : 1) })
  }
  const covers = (p: Point, gun: (typeof batteries)[number]) =>
    distance(p, gun.at) <= (gun.range + 1) ** 2
  // Estimate flight time under fire. Clip the chord of each gun's range
  // to this leg. Overlapping batteries each get their own firing time.
  const flightCost = (a: Point, b: Point) => {
    const length = Math.sqrt(distance(a, b))
    if (!length) return 0
    const dx = (b.x - a.x) / length,
      dy = (b.y - a.y) / length
    let cost = length
    for (const { at, range } of batteries) {
      const x = at.x - a.x,
        y = at.y - a.y
      const inside = (range + 1) ** 2 - (x * dy - y * dx) ** 2
      if (inside <= 0) continue
      const half = Math.sqrt(inside),
        middle = x * dx + y * dy
      cost += 2 * Math.max(0, Math.min(length, middle + half) - Math.max(0, middle - half))
    }
    return cost
  }
  return {
    flightCost,
    flak: batteries.map((g) => g.r),
    covered: (p: Point) => batteries.some((g) => covers(p, g)),
    exposure: (p: Point) => batteries.reduce((n, g) => n + Number(covers(p, g)), 0),
  }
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
  // A Mastermind can turn the first defending Rhinos against their
  // replacements. A single Terror Drone can reach it without being taken.
  if (
    h.faction === 'soviet' &&
    choices.includes('dron') &&
    !f.types.get('dron') &&
    f.armedEnemies.some(
      (p) =>
        (p.type === 'mind' || p.type === 'tele') &&
        !p.combat?.attached &&
        !p.combat?.shield &&
        !p.combat?.phasing &&
        !p.combat?.lifted &&
        distance(p, f.home) <= 26 ** 2 &&
        f.connected(units.dron!.movement, f.home, p),
    )
  ) {
    plan('dron')
  }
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

type Screen = ReturnType<typeof airDefenses>
type Course = ReturnType<typeof passage>

// A building behind the front can sit outside every firing arc even
// though the straight run to it would cross several batteries.
function bomberFlank(f: Front, r: Row, at: Point, screen: Screen) {
  const gap = Math.sqrt(distance(r, at))
  if (gap <= 9 || screen.flak.length < 2) return
  let best = screen.flightCost(r, at) - 8
  if (best <= gap) return
  let bend: Point | undefined
  const consider = (p: Point, bonus: number) => {
    if (distance(p, r) < 3 ** 2 || distance(p, at) >= (gap + 2) ** 2 || !f.connected('air', r, p)) return
    const cost = screen.flightCost(r, p) + screen.flightCost(p, at) - bonus
    if (cost >= best) return
    best = cost
    bend = p
  }
  const order = r.own!.order
  if (order.kind === 'move') consider(order.destination, 6)
  const dx = (at.x - r.x) / gap,
    dy = (at.y - r.y) / gap
  for (const step of [gap / 2, gap])
    for (const side of [-12, 12, -20, 20])
      consider(
        { x: Math.round(r.x + step * dx - side * dy), y: Math.round(r.y + step * dy + side * dx) },
        0,
      )
  return bend
}

// Slow, short-ranged bombers lose an entire bombing run if a mobile
// gun can turn them around every decision. Prefer a clear flank, keep
// the final approach and attack the rim if everything is screened.
function bomb(f: Front, r: Row, sites: Row[], screen: Screen, route: Course) {
  const order = r.own!.order
  const ranked = []
  for (const e of sites) {
    if (!canFire(f, r, e)) continue
    const at = nearest(r, e, f.products[e.type]!)
    const gap = Math.sqrt(distance(r, at))
    const locked = order.kind === 'attack' && order.target === e.id
    if (locked && gap <= 6) return engage(f, r, e)
    const aa = screen.exposure(at)
    const score = (gap <= 2 ? 500 : 0) + (locked ? 20 : 0) + f.profile[e.type]!.priority - gap - aa * 36
    ranked.push({ e, at, score, aa })
  }
  ranked.sort((a, b) => b.score - a.score)
  for (const { e, at, aa } of ranked) {
    if (distance(r, at) <= 3 ** 2) return engage(f, r, e)
    if (aa) continue
    const via = route(r, at, r)
    if (!via) continue
    if (via !== at) return f.move(r, via)
    return engage(f, r, e)
  }
  const edge = ranked[0]
  if (edge) {
    const flank = bomberFlank(f, r, edge.at, screen)
    if (flank) return f.move(r, flank)
    // A lone launcher can fire at us long before we can fire back.
    // Fly a safe leg to the edge of its arc, then commit to the run.
    const gap = Math.sqrt(distance(r, edge.at))
    if (gap > 19 && !screen.covered(r)) {
      const at = {
        x: Math.round(edge.at.x + (15 * (r.x - edge.at.x)) / gap),
        y: Math.round(edge.at.y + (15 * (r.y - edge.at.y)) / gap),
      }
      const via = route(r, at, r)
      if (via && via !== at) return f.move(r, via)
    }
    return engage(f, r, edge.e)
  }
  const close = f.enemies.find(
    (e) =>
      distance(r, e) <= 5 ** 2 &&
      canFire(f, r, e) &&
      !f.my.some((u) => u !== r && distance(u, e) <= 2 ** 2),
  )
  if (close) return engage(f, r, close)
  if (!f.visible(f.objective)) f.move(r, route(r, f.objective, r) ?? f.objective)
}

function helicopter(f: Front, r: Row, sites: Row[], fields: Field[], screen: Screen, route: Course) {
  if (r.combat?.deploymentFrame != null) return
  const { covered, flak } = screen
  const reach = f.b.guns[f.products[r.type]!.alternate!]!.range / CELL
  const close = (e: Row) => distance(r, nearest(r, e, f.products[e.type]!)) <= reach ** 2
  const threats = f.armedEnemies.flatMap((e) => {
    if (f.units[e.type]!.movement === 'air' && !e.combat?.deployed) return []
    const range = groundReach(f, e)
    return range ? [{ e, range: Math.max(4, range + 1) }] : []
  })
  const unsafe = (p: Point) =>
    inField(fields, p) ||
    threats.some(({ e, range }) => distance(p, nearest(p, e, f.products[e.type]!)) <= range ** 2)
  const batteries = flak.filter((e) => f.units[e.type]!.movement !== 'air' && canFire(f, r, e))
  const artillery = f.enemies.filter(
    (e) => (e.type === 'sref' || f.tag(e.type, 'artillery')) && canFire(f, r, e),
  )
  const siege = [...artillery, ...batteries, ...sites].find(
    (e) => close(e) && covered(e) && canFire(f, r, e),
  )
  if (r.combat?.deployed) {
    if (!siege || unsafe(r)) f.issue(r, 'order:deploy', { deployed: false })
    else engage(f, r, siege)
    return
  }
  if (
    siege &&
    !unsafe(r) &&
    landing(f, r, fields) &&
    (covered(r) ||
      (!artillery.some((e) => close(e) && !covered(e)) && !sites.some((e) => close(e) && !covered(e))))
  ) {
    f.issue(r, 'order:deploy', { deployed: true })
    return
  }
  // Hunt exposed artillery, workers and patrols without touching down.
  // A flight to an unguarded target must also miss AA on the way there.
  const prey = f.enemies
    .filter(
      (e) =>
        !building(f.products[e.type]!) &&
        distance(r, e) <= 17 ** 2 &&
        (f.profile[e.type]!.miner || f.armed(e)) &&
        canFire(f, r, e),
    )
    .sort(
      (a, b) =>
        Number(f.profile[b.type]!.miner) - Number(f.profile[a.type]!.miner) ||
        distance(r, a) - distance(r, b),
    )
  for (const e of [...artillery, ...prey, ...sites]) {
    if (covered(e) || !canFire(f, r, e)) continue
    const at = f.center(e)
    const via = route(r, at, r)
    if (!via) continue
    if (via !== at) return f.move(r, via)
    return engage(f, r, e)
  }
  // When the sky is closed, use the 160 mm gun beyond ground retaliation.
  const target =
    batteries
      .filter((e) => (!building(f.products[e.type]!) ? distance(e, r) < 26 ** 2 : true))
      .sort((a, b) => distance(a, r) - distance(b, r))[0] ?? sites[0]
  if (target) {
    const at = [...ring(f.center(target), 1, 1, Math.floor(reach) - 1)]
      .filter(
        (p) =>
          distance(p, nearest(p, target, f.products[target.type]!)) <= reach ** 2 &&
          landing(f, p, fields) &&
          !unsafe(p),
      )
      .sort((a, b) => screen.exposure(a) - screen.exposure(b) || distance(r, a) - distance(r, b))[0]
    if (at) return f.move(r, route(r, at, r) ?? at)
  }
  if (!sites.length && !f.visible(f.objective)) {
    const via = route(r, f.objective, r)
    if (via) return f.move(r, via)
  }
  if (covered(r) && !f.near(r)) f.move(r, f.home)
}

export function airPressure(f: Front, targets: Row[], fields: Field[]) {
  if (!f.count('bomber') && !f.count('deploy-to-land')) return
  const wing = f.force.filter(
    (r) => !f.assigned.has(r.id) && (r.type === 'zep' || f.tag(r.type, 'deploy-to-land')),
  )
  if (!wing.length) return
  const route = passage(f, 'air', 'assault')
  const screen = airDefenses(f)
  const sites = targets.filter((e) => !e.combat?.shield)
  for (const r of wing) {
    f.assigned.add(r.id)
    if (r.type === 'zep') bomb(f, r, sites, screen, route)
    else helicopter(f, r, sites, fields, screen, route)
  }
}
