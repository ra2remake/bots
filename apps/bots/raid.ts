import { building, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { distance, type Front } from './front.js'
import type { Requests } from './production.js'

type Raid = {
  target: number
  x: number
  y: number
  until: number
  spy: boolean
  agent: number
  carrier: number
  loaded: boolean
  dropped: boolean
  flank: Point | null
}

function selectTarget(f: Front, spy: boolean) {
  const { enemies, products, tag, h, home, connected } = f
  let best: Row | undefined,
    score = -Infinity
  for (const r of enemies) {
    const d = products[r.type]!
    if (!building(d) || r.combat?.controlled || r.combat?.shield || !connected('foot', home, r)) continue
    let value = 0
    if (spy) {
      if (!tag(r.type, 'spyable')) continue
      if (d.producers.includes('vehicle') && !h.spyTech.includes('veteran-vehicle')) value = 100
      else if (d.producers.includes('infantry') && !h.spyTech.includes('veteran-infantry')) value = 95
      else if (d.provides.includes('tech') && !h.spyTech.includes('stolen-' + d.faction)) value = 60
    } else if (d.capturable) {
      value = tag(r.type, 'yard') ? 115 : d.power >= 1000 ? 110 : d.provides.includes('factory') ? 90 : 0
    }
    if (!value) continue
    const defenders = enemies.filter((e) => e !== r && distance(r, e) < 9 ** 2)
    for (const e of defenders) {
      if (spy && tag(e.type, 'detect-disguise')) value -= 85
      if (f.armed(e)) value -= spy ? 3 : products[e.type]!.group === 'defense' ? 22 : 6
    }
    value -= Math.sqrt(distance(home, r)) / 5
    if (value > score && value > 15) {
      best = r
      score = value
    }
  }
  return best
}

function detour(f: Front, r: Row, at: Point) {
  const length = Math.sqrt(distance(r, at))
  if (length < 25) return null
  let best: Point | null = null,
    score = Infinity
  for (const k of [0, 0.24, -0.24, 0.37, -0.37]) {
    const q = {
      x: Math.round(r.x + (at.x - r.x) * 0.7 + (at.y - r.y) * k),
      y: Math.round(r.y + (at.y - r.y) * 0.7 - (at.x - r.x) * k),
    }
    if (!f.connected(f.units[r.type]!.movement, r, q)) continue
    const risk =
      f.enemies.reduce((sum, e) => sum + (f.armed(e) ? 400 / (1 + distance(e, q)) : 0), 0) + Math.abs(k)
    if (risk < score) {
      score = risk
      best = k ? q : null
    }
  }
  return best
}

// A real passenger leaves the observation and receives a new entity id on
// disembarking. Reacquire it next to the vehicle, never by guessing an id.
export class RaidPlanner {
  private raid: Raid | undefined
  private retry = 0
  save(): Json {
    return {
      retry: this.retry,
      raid: this.raid ? { ...this.raid, flank: this.raid.flank ? { ...this.raid.flank } : null } : null,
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
    const x = (v: unknown) => integer(v, 'x', 0, bounds.width - 1)
    const y = (v: unknown) => integer(v, 'y', 0, bounds.tiles.length - 1)
    this.raid = {
      spy: r.spy,
      agent: integer(r.agent, 'agent'),
      loaded: r.loaded,
      dropped: r.dropped,
      carrier: integer(r.carrier, 'carrier'),
      target: integer(r.target, 'target', 1),
      until: integer(r.until, 'until'),
      x: x(r.x),
      y: y(r.y),
      flank: r.flank ? { x: x(r.flank.x), y: y(r.flank.y) } : null,
    }
  }
  step(f: Front, holdVehicles: boolean): Requests {
    const { tick, h, my, tag, find, threats, choices, ready, enemies, products, units, issue, move } = f
    // Boarding can finish after a retreat or a change of target. An IFV
    // carrying an engineer has a repair arm instead of its missile launcher.
    for (const r of my) {
      const passenger = r.own?.status?.firstPassenger
      if (
        f.assigned.has(r.id) ||
        !passenger ||
        !tag(passenger, 'engineer') ||
        tag(r.type, 'ifv') ||
        r.id === this.raid?.carrier ||
        !ready(r)
      )
        continue
      issue(r, 'order:unload')
    }
    const vehicle = choices.find(
      (id) =>
        products[id]!.group === 'vehicle' &&
        tag(id, 'transport') &&
        !tag(id, 'open') &&
        units[id]!.movement !== 'air',
    )
    const spy = find('infantry', 'spy'),
      engineer = find('infantry', 'engineer')
    const loaded = (r: Row) => r.own?.status?.firstPassenger
    const ownTruck = (r: Row) =>
      !f.assigned.has(r.id) &&
      tag(r.type, 'transport') &&
      !tag(r.type, 'open') &&
      products[r.type]!.group === 'vehicle' &&
      ready(r)
    if (!this.raid) {
      if (
        tick < this.retry ||
        threats.length ||
        !f.land ||
        !f.has('factory') ||
        h.credits < 1800 ||
        (!f.armor.length && h.credits < 5000) ||
        f.style === 'classic'
      )
        return {}
      const steal = spy && selectTarget(f, true)
      const target = steal || (!holdVehicles && engineer && vehicle && selectTarget(f, false))
      if (!target) return {}
      this.raid = {
        target: target.id,
        x: target.x,
        y: target.y,
        spy: !!steal,
        agent: 0,
        carrier: 0,
        loaded: false,
        dropped: false,
        flank: null,
        until: tick + 7200,
      }
    }
    const a = this.raid
    const target = enemies.find((r) => r.id === a.target)
    const role = a.spy ? 'spy' : 'engineer'
    let car = my.find((r) => r.id === a.carrier && ownTruck(r))
    const stop = () => {
      if (car && loaded(car)) issue(car, 'order:unload')
      this.raid = undefined
      this.retry = tick + 2700
      return {}
    }
    if (
      tick > a.until ||
      (!target && f.visible(a)) ||
      (!a.loaded && threats.length >= 3) ||
      (!car && a.carrier)
    )
      return stop()
    const agent = my.find(
      (r) =>
        tag(r.type, role) &&
        ready(r) &&
        !f.assigned.has(r.id) &&
        (a.dropped ? distance(r, car ?? a) < 6 ** 2 : f.near(r)) &&
        (r.own!.status?.mission?.kind !== 'enter' ||
          r.own!.status.mission.target === a.carrier ||
          r.own!.status.mission.target === a.target),
    )
    if (a.dropped && car && loaded(car)) {
      issue(car, 'order:unload')
      return {}
    }
    if (a.dropped || a.spy) {
      const spyOnFoot = a.spy && my.find((r) => tag(r.type, 'spy') && ready(r))
      const unit = a.agent ? my.find((r) => r.id === a.agent) : agent || spyOnFoot
      if (a.agent && !unit) return stop()
      if (!unit) return a.dropped ? stop() : spy ? { infantry: spy } : stop()
      a.agent = unit.id
      f.assigned.add(unit.id)
      if (a.spy && !unit.own!.status?.disguise) {
        const model = enemies.find(
          (r) => products[r.type]!.group === 'infantry' && r.owner === target?.owner,
        )
        if (model) issue(unit, 'order:disguise', { target: model.id })
      }
      if (!target) move(unit, a)
      else {
        const m = unit.own!.status?.mission
        if (m?.kind !== 'enter' || m.target !== target.id)
          issue(unit, 'order:enter', { target: target.id })
      }
      return {}
    }
    if (!car) {
      car = my.find(
        (r) =>
          ownTruck(r) &&
          !r.combat?.passengers &&
          !f.assigned.has(r.id) &&
          f.near(r) &&
          !my.some((u) => {
            const m = u.own!.status?.mission
            return m?.kind === 'enter' && m.target === r.id
          }),
      )
      if (!car) {
        if (my.some((r) => r.type === vehicle && r.own!.status?.mission?.kind === 'exit')) return {}
        return vehicle ? { vehicle } : stop()
      }
      a.carrier = car.id
    }
    f.assigned.add(car.id)
    const passenger = loaded(car)
    if (!passenger) {
      if (a.loaded || !engineer) return stop()
      const order = car.own!.order
      // Let the factory clear its exit while the engineer is on the way.
      if (order.kind !== 'idle' && (order.kind !== 'move' || distance(car, order.destination) > 3 ** 2))
        issue(car, 'order:stop')
      if (!agent)
        return my.some((r) => r.type === engineer && r.own!.status?.mission?.kind === 'exit')
          ? {}
          : { infantry: engineer }
      f.assigned.add(agent.id)
      const m = agent.own!.status?.mission
      if (m?.kind !== 'enter' || m.target !== car.id) issue(agent, 'order:enter', { target: car.id })
      return {}
    }
    if (!tag(passenger, 'engineer')) return stop()
    if (!a.loaded) {
      a.loaded = true
      a.flank = detour(f, car, a)
    }
    if (a.flank && distance(a.flank, car) > 4 ** 2 && distance(car, a) > distance(a.flank, a)) {
      move(car, a.flank)
      return {}
    }
    a.flank = null
    if (!target) {
      move(car, a)
      return {}
    }
    const d = products[target.type]!
    const edge = [...ring(target, d.width, d.height)]
      .filter((p) => f.connected(units[car!.type]!.movement, car!, p))
      .sort((p, q) => distance(p, car!) - distance(q, car!))[0]
    if (!edge) return stop()
    if (distance(car, edge) <= 2 ** 2 || (car.hp * 3 < car.maxHp && distance(car, edge) <= 7 ** 2)) {
      issue(car, 'order:unload')
      a.dropped = true
    } else move(car, edge)
    return {}
  }
}
