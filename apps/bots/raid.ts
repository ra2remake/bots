import { building, partners, ring, type Row, type Point } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { distance, type Front } from './front.js'
import type { Requests } from './production.js'
import { passage } from './routes.js'
import { canFire } from './defense.js'
import { exitOpen, regroup } from './islands.js'

type Role = 'spy' | 'engineer' | 'tany' | 'terror'
type Raid = Point & {
  target: number
  until: number
  role: Role
  vehicle: string
  agent: number
  carrier: number
  loaded: boolean
  dropped: boolean
  regroupUntil?: number
}

function value(f: Front, r: Row, role: Role) {
  const d = f.products[r.type]!
  if (
    !building(d) ||
    r.combat?.construction?.reverse ||
    r.combat?.controlled ||
    r.combat?.shield ||
    r.combat?.c4 ||
    f.tag(r.type, 'invulnerable')
  )
    return 0
  if (role === 'spy') {
    if (!f.tag(r.type, 'spyable')) return 0
    const tech = f.h.spyTech
    if (d.producers.includes('vehicle') && !tech.includes('veteran-vehicle')) return 100
    if (d.producers.includes('infantry') && !tech.includes('veteran-infantry')) return 95
    return d.provides.includes('tech') && !tech.includes('stolen-' + d.faction) ? 60 : 0
  }
  if (role === 'engineer' && !d.capturable) return 0
  if (role === 'tany' && f.tag(r.type, 'c4-proof')) return 0
  if (f.tag(r.type, 'superweapon') || f.tag(r.type, 'yard')) return 115
  if (d.power >= 1000) return 110
  if (d.provides.includes('factory') || d.provides.includes('tech')) return 90
  if (d.provides.includes('proc') || d.income) return 75
  return d.group === 'structure' ? 45 : 0
}

// Approach an open edge, never the centre of a building or a sealed wall.
// Engineer drops require a safe landing as well as a safe flight.
function approach(f: Front, from: Point, target: Row, movement: string, role: Role, unit?: Row) {
  const d = f.products[target.type]!
  const mission = role === 'engineer' ? 'engineer' : 'assault'
  const walk = role !== 'terror' ? passage(f, 'foot', mission) : undefined
  const route = passage(f, movement, mission)
  const edges = [...ring(target, d.width, d.height)]
    .filter(
      (p) =>
        f.connected(movement, from, p) &&
        f.connected('foot', p, p) &&
        !f.foundations().has(p.y * f.b.width + p.x) &&
        (!walk || walk(p, p)) &&
        (!unit ||
          ((movement !== 'air' || f.connected('track', p, p)) &&
            exitOpen(f, p, target, d, role === 'tany' ? 'amphibious' : 'foot'))),
    )
    .sort((a, b) => distance(a, from) - distance(b, from))
  for (const edge of edges) {
    const via = route(from, edge, unit)
    if (via) return { edge, via }
  }
  // Touch down just outside AA range and cover the last few cells on
  // foot. Do not use this to bypass a wall or a defended entry tile.
  if (movement === 'air' && walk && edges.length) {
    for (const radius of [4, 6, 8])
      for (const edge of ring(target, d.width, d.height, radius)) {
        if (
          f.foundations().has(edge.y * f.b.width + edge.x) ||
          !edges.some((p) => distance(p, edge) <= radius ** 2 && walk(edge, p) === p)
        )
          continue
        const via = route(from, edge, unit)
        if (via) return { edge, via }
      }
  }
  // The suicide squad may commit against a defended perimeter.
  if (edges[0] && !walk) return { edge: edges[0], via: edges[0] }
  return undefined
}

function selectTarget(f: Front, role: Role, truck: string, from: Point = f.home, uniform?: number) {
  const movement = truck ? f.units[truck]!.movement : 'foot'
  const ranked: { r: Row; score: number }[] = []
  const walk = role === 'spy' ? passage(f, 'foot', 'spy') : undefined
  for (const r of f.enemies) {
    if (uniform && !partners(f.b.teams, uniform, r.owner)) continue
    let score = value(f, r, role)
    if (!score || (role === 'spy' && !f.connected('foot', from, r))) continue
    if (role === 'engineer' || role === 'spy') {
      const d = f.products[r.type]!
      // Check actual entrances, not the mere presence of a wall at
      // the base. An unguarded plant can still be open next to a sealed yard.
      if (
        ![...ring(r, d.width, d.height)].some(
          (p) => f.connected('foot', p, p) && !f.foundations().has(p.y * f.b.width + p.x),
        )
      )
        continue
      if (f.teammates.some((u) => f.tag(u.type, role) && distance(u, r) < 7 ** 2)) continue
    }
    for (const e of f.enemies) {
      if (e === r || distance(r, e) > 10 ** 2) continue
      if (role === 'spy' && f.tag(e.type, 'detect-disguise')) score -= distance(e, r) < 5 ** 2 ? 90 : 26
      if (role === 'engineer' && f.products[e.type]!.capturable) score += 5
      if (f.armed(e)) score -= role === 'spy' ? 3 : f.products[e.type]!.group === 'defense' ? 22 : 6
    }
    score -= Math.sqrt(distance(from, r)) / 5
    if (score > 15) ranked.push({ r, score })
  }
  return ranked
    .sort((a, b) => b.score - a.score || a.r.id - b.r.id)
    .find(({ r }) => (walk ? walk(from, r) : approach(f, from, r, movement, role)))?.r
}

const crew = (f: Front, role: Role) =>
  role === 'engineer' || role === 'spy'
    ? f.find('infantry', role)
    : f.choices.includes(role)
      ? role
      : undefined
const matches = (f: Front, r: Row, role: Role) => r.type === role || f.tag(r.type, role)
const boarding = (r: Row, id: number) => {
  const m = r.own?.status?.mission
  return m?.kind === 'enter' && m.target === id
}

function prepare(f: Front, hold: boolean): Raid | undefined {
  const { h, my, choices, tick } = f
  const available = (r: Row, id: string) =>
    r.type === id && f.near(r) && !f.assigned.has(r.id) && !r.combat?.passengers
  const have = (id: string) => my.some((r) => available(r, id))
  const usable = (id: string) => have(id) || choices.includes(id)
  const missions: [Role, string][] = []
  const trainedHero = have('tany') || h.queues.infantry.some((j) => j.type === 'tany')
  const ready =
    !hold ||
    (((h.credits >= 5000 && f.has('tech')) || (h.credits >= 12000 && f.has('radar'))) &&
      (!f.land || f.armor.length >= 1))
  if (ready) {
    if (usable('terror') && usable('htk') && (h.credits >= 3500 || f.armor.length >= 4))
      missions.push(['terror', 'htk'])
    const airlift = usable('shad') && (have('shad') || h.credits >= 4800) && crew(f, 'engineer')
    const commando =
      trainedHero || (choices.includes('tany') && h.credits >= 4200 && !f.types.has('tany'))
    if (commando) {
      // Take an available IFV or bypass known flak by land. selectTarget
      // still requires a connected route and a free demolition position.
      const drive =
        (!have('shad') && have('fv')) ||
        (f.land && f.enemies.some((e) => f.tag(e.type, 'antiair') && !e.combat?.disabled))
      const cars = drive ? ['fv', 'shad'] : ['shad', 'fv']
      for (const id of cars) if (usable(id)) missions.push(['tany', id])
    }
    if (airlift) missions.push(['engineer', 'shad'])
  }
  const exposed =
    f.armor.length >= 2 &&
    (f.miners.length >= 2 || h.credits >= 2000) &&
    (h.faction !== 'soviet' || f.tick >= 11000 || f.count('tank') >= 4)
  if (have('spy') || (crew(f, 'spy') && (ready || exposed || !usable('shad') || h.credits < 4800)))
    missions.push(['spy', ''])
  if ((!hold || exposed) && crew(f, 'engineer')) {
    const car = ['fv', 'htk'].find(usable)
    if (car) {
      const open = f.enemies.some(
        (r) =>
          f.tag(r.type, 'yard') &&
          !f.rows.some((w) => w.owner === r.owner && f.tag(w.type, 'wall') && distance(w, r) < 7 ** 2),
      )
      if (
        exposed &&
        !missions.some(([role]) => role === 'tany' || role === 'terror') &&
        !have('shad') &&
        !have('spy') &&
        h.credits < 4800 &&
        (open || (have(car) && h.spyTech.includes('veteran-vehicle')))
      )
        missions.unshift(['engineer', car])
      else missions.push(['engineer', car])
    }
  }
  const heroTransport = trainedHero && missions.some(([r]) => r === 'tany')
  for (const [role, vehicle] of missions) {
    // A full airlift can be recalled just before a new demolition target
    // opens. Recheck Tanya's route before training a whole replacement crew.
    // Don't send the last empty IFV on another raid just because the
    // first engineer has stepped out of the returning helicopter.
    if (heroTransport && (role === 'spy' || role === 'engineer')) {
      if (!have(role) || (vehicle === 'fv' && my.filter((u) => available(u, 'fv')).length <= 1)) continue
    }
    // A visible opportunity can justify training a spy. Leave the actual
    // target open until the agent has a usable enemy uniform.
    if (role === 'spy' && !f.enemies.some((r) => value(f, r, role) > 0 && f.connected('foot', f.home, r)))
      continue
    const r = role === 'spy' ? { ...f.home, id: 0 } : selectTarget(f, role, vehicle)
    if (!r) continue
    return {
      target: r.id,
      x: r.x,
      y: r.y,
      role,
      vehicle,
      agent: 0,
      carrier: 0,
      loaded: false,
      dropped: false,
      until: tick + 7200,
    }
  }
  return undefined
}

// Passengers receive fresh entity ids on disembarking. Find them at the
// drop zone, keep existing entry orders, and split the engineers by target.
function assault(f: Front, a: Raid, at: Point) {
  const group = f.my.filter(
    (r) => matches(f, r, a.role) && f.ready(r) && !f.assigned.has(r.id) && distance(r, at) <= 10 ** 2,
  )
  const targets = f.enemies.filter((r) => distance(r, at) <= 13 ** 2 && value(f, r, a.role) > 0)
  targets.sort(
    (u, v) =>
      Number(v.id === a.target) - Number(u.id === a.target) ||
      value(f, v, a.role) - value(f, u, a.role) ||
      distance(u, at) - distance(v, at),
  )
  const claimed = new Set<number>()
  let active = false
  for (const unit of group) {
    const state = unit.own!
    const m = state.status?.mission
    if (a.role === 'engineer') {
      const sorted =
        m?.kind === 'enter'
          ? [...targets].sort((u, v) => Number(v.id === m.target) - Number(u.id === m.target))
          : targets
      let ordered = false
      for (const r of sorted) {
        if (claimed.has(r.id)) continue
        const path = approach(f, unit, r, 'foot', 'engineer', unit)
        if (!path) continue
        claimed.add(r.id)
        f.assigned.add(unit.id)
        if (path.via !== path.edge) f.move(unit, path.via)
        else if (!boarding(unit, r.id)) f.issue(unit, 'order:enter', { target: r.id })
        active = ordered = true
        break
      }
      if (!ordered && m?.kind === 'enter' && f.enemies.some((r) => r.id === m.target))
        f.issue(unit, 'order:stop')
    } else {
      const target = targets.find((r) => canFire(f, unit, r))
      if (!target) continue
      active = true
      f.assigned.add(unit.id)
      if (state.order.kind !== 'attack' || state.order.target !== target.id)
        f.issue(unit, 'order:attack', { target: target.id })
    }
  }
  return active
}

// A recruit can copy an enemy scout while the barracks is still out of
// sight. The initial uniform belongs to our own house and offers no cover.
// A ready Snapshot resolves immediately, before any subsequent entry order.
function uniforms(f: Front, preferred?: number) {
  const result = new Map<number, number>()
  if (!f.count('spy')) return result
  const owners = preferred
    ? [preferred]
    : [
        ...new Set(
          f.enemies
            .filter((r) => value(f, r, 'spy') > 0 && f.connected('foot', f.home, r))
            .map((r) => r.owner),
        ),
      ]
  const sameSide = (owner: number) =>
    !owners.length || owners.some((id) => partners(f.b.teams, id, owner))
  const models = f.enemies
    .filter((r) => f.products[r.type]!.group === 'infantry' && !r.combat?.lifted)
    .sort(
      (a, b) =>
        Number(sameSide(b.owner)) - Number(sameSide(a.owner)) ||
        distance(a, f.objective) - distance(b, f.objective),
    )
  for (const r of f.my) {
    if (!f.tag(r.type, 'spy') || !f.ready(r) || f.assigned.has(r.id)) continue
    const owner = r.own!.status?.disguise?.owner
    const covered = owner && !partners(f.b.teams, owner, r.owner)
    const model = models[0]
    if (covered) result.set(r.id, owner)
    if (!model || r.own!.readyAt > f.tick || (covered && (sameSide(owner) || !sameSide(model.owner))))
      continue
    f.send('order:disguise', { entity: r.id, target: model.id })
    result.set(r.id, model.owner)
  }
  return result
}

// A missing result ends the mission. An empty request keeps the current
// orders running without reserving a production lane.
function infiltrate(
  f: Front,
  a: Raid,
  target: Row | undefined,
  cover: Map<number, number>,
): Requests | undefined {
  const { my, assigned, ready, issue, move } = f
  const infantry = crew(f, 'spy')
  const agent = a.agent
    ? my.find((r) => r.id === a.agent)
    : (my.find((r) => cover.has(r.id)) ?? my.find((r) => f.tag(r.type, 'spy') && !assigned.has(r.id)))
  if (!agent) return a.agent || !infantry ? undefined : { infantry }
  a.agent = agent.id
  assigned.add(agent.id)
  const uniform = cover.get(agent.id)
  if (!uniform || !ready(agent)) return {}
  const route = passage(f, 'foot', 'spy')
  // A dog can arrive after the spy has departed. Try another open
  // entrance in the same uniform before abandoning the mission.
  if (
    !a.target ||
    (target ? !value(f, target, 'spy') || !partners(f.b.teams, uniform, target.owner) : f.visible(a)) ||
    !route(agent, a, agent)
  ) {
    target = selectTarget(f, 'spy', '', agent, uniform)
    if (!target) return undefined
    a.target = target.id
    a.x = target.x
    a.y = target.y
  }
  const via = route(agent, a, agent)
  if (!via) return undefined
  if (!target || via !== a) move(agent, via)
  else if (!boarding(agent, target.id)) issue(agent, 'order:enter', { target: target.id })
  return {}
}

function board(
  f: Front,
  a: Raid,
  car: Row,
  waiting: Row[],
  capacity: number,
  infantry: string | undefined,
): Requests | undefined {
  const { h, ready, assigned, issue } = f
  const count = car.combat?.passengers ?? 0
  if (a.loaded) return undefined
  const order = car.own!.order
  if (order.kind !== 'idle' && (order.kind !== 'move' || distance(car, order.destination) > 3 ** 2))
    issue(car, 'order:stop')
  const id = car.id
  waiting.sort(
    (u, v) => Number(boarding(v, id)) - Number(boarding(u, id)) || distance(u, car) - distance(v, car),
  )
  if (a.role === 'engineer' && waiting.length) {
    const walk = passage(f, 'foot', 'engineer')
    waiting = waiting.filter((r) => {
      if (walk(r, car, r) === car) return true
      if (boarding(r, id)) issue(r, 'order:stop')
      return false
    })
    // Do not train replacements simply because the pickup is under fire.
    if (!waiting.length) return
  }
  for (const r of waiting.slice(0, capacity - count)) {
    assigned.add(r.id)
    if (ready(r) && !boarding(r, id)) issue(r, 'order:enter', { target: id })
  }
  if (count + waiting.length >= capacity || h.queues.infantry.some((j) => j.type === infantry)) return {}
  return infantry ? { infantry } : undefined
}

// A cancelled airlift can leave five engineers on the vehicle exit.
// Move only idle crew blocking a loaded vehicle, never an assigned
// repairman, an ally or a team already entering a target.
function clearExit(f: Front, car: Row) {
  if (!car.own?.status?.pathBlocked || !f.near(car)) return
  const exits = [...ring(car, 1, 1, 4)].filter(
    (p) => f.connected('foot', car, p) && !f.blocked().has(p.y * f.b.width + p.x),
  )
  for (const u of f.my) {
    if (
      !f.tag(u.type, 'engineer') ||
      f.assigned.has(u.id) ||
      !f.ready(u) ||
      !f.idle(u) ||
      distance(u, car) > 4
    )
      continue
    const p = exits.sort((a, b) => distance(u, a) - distance(u, b)).shift()
    if (p) f.move(u, p)
  }
}

function deliver(f: Front, a: Raid, car: Row, target: Row | undefined) {
  const { tick, move, issue } = f
  // A superweapon may have finished while Tanya was boarding.
  // Re-evaluate once on departure, keeping the same opponent.
  if (
    !a.loaded &&
    a.role === 'tany' &&
    target &&
    !f.tag(target.type, 'superweapon') &&
    f.enemies.some(
      (e) => e.owner === target!.owner && f.tag(e.type, 'superweapon') && value(f, e, a.role) > 0,
    )
  ) {
    const alt = selectTarget(f, a.role, car.type, car)
    if (alt && f.tag(alt.type, 'superweapon') && alt.owner === target.owner) {
      target = alt
      a.target = alt.id
      a.x = alt.x
      a.y = alt.y
    }
  }
  a.loaded = true
  const movement = f.units[car.type]!.movement
  if (movement !== 'air') clearExit(f, car)
  // An advancing flak track may block the flight for a few seconds.
  // Give a full airlift one chance to re-approach without retraining it.
  const withdraw = () => {
    if (a.regroupUntil || movement !== 'air' || car.hp * 2 < car.maxHp) return false
    a.regroupUntil = tick + 450
    regroup(f, car)
    return true
  }
  if (a.regroupUntil && tick < a.regroupUntil) {
    regroup(f, car)
    return true
  }
  if (!target && !f.visible(a)) {
    const via = passage(f, movement, a.role === 'engineer' ? 'engineer' : 'assault')(car, a, car)
    if (!via) return withdraw()
    move(car, via)
    return true
  }
  let path = target && value(f, target, a.role) > 0 && approach(f, car, target, movement, a.role, car)
  if (!path) {
    target = selectTarget(f, a.role, car.type, car)
    if (!target) return withdraw()
    a.target = target.id
    a.x = target.x
    a.y = target.y
    path = approach(f, car, target, movement, a.role, car)
  }
  if (!path) return false
  const radius = a.role === 'terror' ? 4 : 2
  if (
    path.edge === path.via &&
    f.connected('foot', car, path.edge) &&
    (movement !== 'air' || f.connected('track', car, car)) &&
    exitOpen(f, car, undefined, undefined, a.role === 'tany' ? 'amphibious' : 'foot') &&
    (distance(car, path.edge) <= radius ** 2 ||
      (car.hp * 3 < car.maxHp && distance(car, path.edge) <= 7 ** 2))
  ) {
    const order = car.own!.order
    if (
      movement === 'air' &&
      order.kind === 'move' &&
      distance(order.destination, path.edge) > radius ** 2
    ) {
      issue(car, 'order:stop')
      return true
    }
    issue(car, 'order:unload')
    a.dropped = true
    a.x = car.x
    a.y = car.y
    a.until = Math.min(a.until, tick + 1800)
  } else move(car, path.via)
  return true
}

export class RaidPlanner {
  private raid: Raid | undefined
  private retry = 0
  get carrier() {
    return this.raid?.carrier
  }
  save(): Json {
    return {
      retry: this.retry,
      raid: this.raid ? { ...this.raid, spy: this.raid.role === 'spy', flank: null } : null,
    }
  }
  restore(value: Json, bounds: { width: number; tiles: readonly string[] }) {
    check(record(value), 'INVALID_RAID')
    this.retry = integer(value.retry, 'retry')
    const r = value.raid
    if (r === null) {
      this.raid = undefined
      return
    }
    check(
      record(r) &&
        typeof r.spy === 'boolean' &&
        typeof r.loaded === 'boolean' &&
        typeof r.dropped === 'boolean' &&
        (r.flank === null || record(r.flank)),
      'INVALID_RAID',
    )
    // Original saves used spy plus a single engineer and no vehicle type.
    const role = r.role ?? (r.spy ? 'spy' : 'engineer')
    const vehicle = r.vehicle ?? ''
    check(
      (role === 'spy' || role === 'engineer' || role === 'tany' || role === 'terror') &&
        (vehicle === '' || vehicle === 'fv' || vehicle === 'shad' || vehicle === 'htk'),
      'INVALID_RAID',
    )
    if (r.flank) {
      integer(r.flank.x, 'x', 0, bounds.width - 1)
      integer(r.flank.y, 'y', 0, bounds.tiles.length - 1)
    }
    this.raid = {
      role,
      vehicle,
      agent: integer(r.agent, 'agent'),
      loaded: r.loaded,
      dropped: r.dropped,
      carrier: integer(r.carrier, 'carrier'),
      target: integer(r.target, 'target', role === 'spy' ? 0 : 1),
      until: integer(r.until, 'until'),
      ...(r.regroupUntil === undefined ? {} : { regroupUntil: integer(r.regroupUntil, 'regroupUntil') }),
      x: integer(r.x, 'x', 0, bounds.width - 1),
      y: integer(r.y, 'y', 0, bounds.tiles.length - 1),
    }
  }
  step(f: Front, holdVehicles: boolean, rescue = false): Requests {
    const { tick, h, my, threats, ready, enemies, issue, assigned } = f
    const cover = uniforms(
      f,
      this.raid?.role === 'spy' ? enemies.find((r) => r.id === this.raid!.target)?.owner : undefined,
    )
    if (rescue) return {}
    if (!this.raid) {
      if (
        tick < this.retry ||
        threats.length ||
        !f.has('factory') ||
        (!cover.size && h.credits < (f.miners.length >= 2 && f.armor.length >= 2 ? 500 : 1800)) ||
        (!f.armor.length && h.credits < 5000 && !f.count('spy')) ||
        f.style === 'classic'
      )
        return {}
      this.raid = prepare(f, holdVehicles)
      if (!this.raid) {
        this.retry = tick + 300
        return {}
      }
    }
    const a = this.raid
    let target = enemies.find((r) => r.id === a.target)
    let car = my.find((r) => r.id === a.carrier)
    const stop = () => {
      if (car && !a.dropped) {
        for (const r of my) if (ready(r) && boarding(r, car.id)) issue(r, 'order:stop')
        // A loaded repair IFV is exempt from the general recall. Cancel
        // its raid course before releasing it to the repair planner.
        if (car.combat?.passengers && a.role === 'engineer' && f.tag(car.type, 'ifv')) {
          assigned.add(car.id)
          if (ready(car)) regroup(f, car)
        } else if (car.combat?.passengers) assigned.delete(car.id)
      }
      this.raid = undefined
      const switchToGround =
        h.credits >= 5000 &&
        a.role === 'engineer' &&
        !a.dropped &&
        a.regroupUntil &&
        f.land &&
        (h.queues.infantry.some((j) => j.type === 'tany') ||
          my.some((r) => r.type === 'tany' && f.near(r)))
      this.retry = tick + (switchToGround ? 15 : 1800)
      return {}
    }
    if (tick > a.until) return stop()
    if (a.dropped) {
      if (car?.combat?.passengers) {
        assigned.add(car.id)
        // Claim each disembarking soldier immediately. Otherwise the
        // repair planner can send the first engineer back to a distant
        // IFV while the rest are still leaving the aircraft.
        assault(f, a, a)
        if (ready(car) && car.own!.status?.mission?.kind !== 'unload') {
          // Defenders can close the last door during descent. Move the
          // remaining crew to another edge instead of retrying in place.
          if (exitOpen(f, car, undefined, undefined, a.role === 'tany' ? 'amphibious' : 'foot'))
            issue(car, 'order:unload')
          else a.dropped = false
        }
        return {}
      }
      return assault(f, a, a) ? {} : stop()
    }
    const boardingHero =
      a.role === 'tany' && car && my.some((r) => r.type === 'tany' && boarding(r, a.carrier))
    if ((!a.loaded && threats.length >= 3 && !boardingHero) || (!car && a.carrier)) return stop()
    if (a.role === 'spy') return infiltrate(f, a, target, cover) ?? stop()
    if (!a.loaded && (target ? !value(f, target, a.role) : f.visible(a))) {
      target = selectTarget(f, a.role, a.vehicle, car)
      if (!target) return stop()
      a.target = target.id
      a.x = target.x
      a.y = target.y
    }
    // A queued unique hero is no longer in the available build list.
    const infantry =
      a.role === 'tany' && h.queues.infantry.some((j) => j.type === 'tany') ? 'tany' : crew(f, a.role)
    if (!a.vehicle) a.vehicle = car?.type ?? f.choices.find((id) => id === 'fv' || id === 'htk') ?? ''
    if (!a.vehicle) return stop()
    const capacity =
      a.role === 'terror' || (a.role === 'engineer' && a.vehicle === 'shad')
        ? f.products[a.vehicle]!.occupants
        : 1
    const waiting = my.filter(
      (r) =>
        matches(f, r, a.role) &&
        !assigned.has(r.id) &&
        (boarding(r, a.carrier) || (f.near(r) && r.own?.status?.mission?.kind !== 'enter')),
    )
    if (!car) {
      car = my.find(
        (r) =>
          r.type === a.vehicle &&
          !assigned.has(r.id) &&
          !r.combat?.passengers &&
          f.near(r) &&
          !my.some((u) => boarding(u, r.id)),
      )
      if (!car) {
        if (!f.choices.includes(a.vehicle)) return stop()
        // Train the squad while its transport rolls out. A late launch
        // loses the window before the next layer of defenses goes up.
        for (const unit of waiting.slice(0, capacity)) assigned.add(unit.id)
        return {
          vehicle: a.vehicle,
          ...(waiting.length < capacity &&
          infantry &&
          (h.credits >= 4800 || (capacity === 1 && h.credits >= 1100))
            ? { infantry }
            : {}),
        }
      }
      a.carrier = car.id
    }
    assigned.add(car.id)
    const count = car.combat?.passengers ?? 0
    const passenger = car.own!.status?.firstPassenger
    if (passenger && passenger !== a.role && !f.tag(passenger, a.role)) return stop()
    if (!ready(car)) {
      if (a.role === 'tany' && waiting[0]) assigned.add(waiting[0].id)
      return {}
    }
    if (count < capacity) return board(f, a, car, waiting, capacity, infantry) ?? stop()
    return deliver(f, a, car, target) ? {} : stop()
  }
}
