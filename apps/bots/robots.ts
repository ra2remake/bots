import { nearest, ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import type { Briefing } from '../bot.js'
import { canFire } from './defense.js'
import { clearance, coverage, multipleRivals } from './column.js'
import { distance, type Front } from './front.js'

type Raid = {
  ids: number[]
  target: number
  goal: Point
  via: Point | undefined
  offshore: boolean
  until: number
}

function targetValue(f: Front, r: Row) {
  if (r.combat?.shield || r.combat?.controlled || r.combat?.construction?.reverse || r.combat?.c4)
    return 0
  const d = f.products[r.type]!,
    p = f.profile[r.type]!
  if (p.miner || p.slaveMine) return 112
  if (d.income) return 85
  if (p.refinery || d.power >= 1000) return 105
  if (d.provides.includes('tech') || p.factory || f.tag(r.type, 'superweapon')) return 95
  if (p.yard || d.power > 0) return 80
  return 0
}

// A bridge or a long causeway can connect two islands. Check how
// much of the direct approach is open water even on a connected map.
function acrossWater(f: Front, p: Point) {
  if (!f.connected('hover', f.home, p)) return false
  if (!f.connected('track', f.home, p)) return true
  const dx = p.x - f.home.x,
    dy = p.y - f.home.y
  const length = Math.max(Math.abs(dx), Math.abs(dy))
  const minimum = Math.max(9, Math.ceil(length / 5))
  let sea = 0
  for (let i = 1; i < length; i++) {
    const tile =
      f.b.tiles[f.home.y + Math.round((dy * i) / length)]?.[f.home.x + Math.round((dx * i) / length)]
    if (tile && f.b.terrain[tile]!.marine && ++sea >= minimum) return true
  }
  return false
}

// One common bend for the squad. Hover movement can turn the sea into a
// flank, and psychic towers need no detour for a mind-control immune unit.
function course(f: Front, lead: Row, attacks: Row[]) {
  const from = lead,
    move = f.units[lead.type]!.movement
  const armor = f.units[lead.type]!.armor
  const defenders = f.armedEnemies.flatMap((r) => {
    if (f.tag(r.type, 'tether') || f.profile[r.type]!.miner || f.tag(r.type, 'worker')) return []
    const zone = coverage(f, r)
    if (!zone) return []
    // A machine gun covering an isolated refinery is a very different
    // proposition from overlapping Prism towers at the main yard.
    const fire = Math.max(
      0,
      ...[...f.profile[r.type]!.guns, f.products[r.type]!.alternate].map((id) =>
        f.b.weapons[id]?.ground ? (f.b.guns[id]?.verses[armor] ?? 0) : 0,
      ),
    )
    if (!fire && !r.combat?.passengers) return []
    zone.weight *= Math.min(1.4, (fire || 100) / 100)
    return [zone]
  })
  const risk = (a: Point, b: Point) =>
    defenders.reduce((s, d) => s + (clearance(a, b, d.at) < d.range ? d.weight : 0), 0)
  const len = (a: Point, b: Point) => Math.sqrt(distance(a, b))
  const range = f.profile[lead.type]!.range
  const choices = attacks
    .flatMap((r) => {
      const at = f.center(r)
      if (!canFire(f, lead, r) || !f.connected(move, from, at)) return []
      // A hover unit ordered to attack across a cliff will path to the
      // nearest land ramp. Look for a firing position in the water first.
      const d = f.products[r.type]!
      let sea: Point | undefined,
        penalty = Infinity
      if (d.group === 'structure' || d.group === 'civilian') {
        for (const p of ring(r, d.width, d.height, Math.max(1, Math.floor(range) - 1))) {
          const tile = f.b.tiles[p.y]?.[p.x]
          if (
            !tile ||
            !f.b.terrain[tile]!.marine ||
            !f.connected(move, from, p) ||
            len(p, nearest(p, r, d)) > range ||
            f.foundations().has(p.y * f.b.width + p.x)
          )
            continue
          const cost = risk(p, p) + len(from, p) * 0.12
          if (cost < penalty) {
            sea = p
            penalty = cost
          }
        }
      }
      const value =
        targetValue(f, r) +
        (d.faction === 'yuri' ? 25 : 0) +
        (!f.connected('track', f.home, r) ? 20 : 0) -
        len(from, r) * 0.42 +
        (sea ? 52 - penalty * 1.6 : -risk(at, at) * 1.6)
      return [{ r, at, value, sea }]
    })
    .sort((a, b) => b.value - a.value)
  const victim = choices[0]
  const goal =
    victim?.at ?? [f.objective, ...f.starts].find((p) => !f.visible(p) && f.connected(move, from, p))
  if (!goal) return
  if (victim?.sea) return { goal, target: victim.r.id, via: victim.sea, offshore: true }
  // Turn near the far shore. A bend at mid-channel still funnels
  // every squad past the guns at the front of a small island.
  const direct = len(from, goal)
  let best = risk(from, goal),
    via: Point | undefined
  if (direct >= 20)
    for (const [i, p] of [...ring(goal, 1, 1, 15)].entries()) {
      if (i % 5 || !f.connected(move, from, p) || f.foundations().has(p.y * f.b.width + p.x)) continue
      const edge = victim ? nearest(p, victim.r, f.products[victim.r.type]!) : goal
      const sea = f.b.terrain[f.b.tiles[p.y]![p.x]!]!.marine
      const cost =
        risk(from, p) + risk(p, edge) + (len(from, p) + len(p, edge) - direct) * 0.55 - (sea ? 9 : 0)
      if (cost < best) {
        best = cost
        via = p
      }
    }
  return { goal: { x: goal.x, y: goal.y }, target: victim?.r.id ?? 0, via, offshore: false }
}

export class Robots {
  private raid: Raid | undefined
  private waiting = 0
  private next = 0
  save(): Json {
    const a = this.raid
    return {
      waiting: this.waiting,
      next: this.next,
      raid: a
        ? {
            ids: [...a.ids],
            target: a.target,
            until: a.until,
            offshore: a.offshore,
            goal: [a.goal.x, a.goal.y],
            via: a.via ? [a.via.x, a.via.y] : null,
          }
        : null,
    }
  }
  restore(raw: Json | undefined, b: Briefing) {
    this.raid = undefined
    this.waiting = this.next = 0
    if (raw == null) return
    check(record(raw), 'INVALID_ROBOTS')
    this.next = integer(raw.next, 'next')
    this.waiting = integer(raw.waiting, 'waiting')
    const point = (p: Json | undefined) => {
      check(Array.isArray(p), 'INVALID_ROBOT_GOAL')
      return { x: integer(p[0], 'x', 0, b.width - 1), y: integer(p[1], 'y', 0, b.tiles.length - 1) }
    }
    const a = raw.raid
    if (a == null) return
    check(record(a) && Array.isArray(a.ids) && a.ids.length <= 10, 'INVALID_ROBOT_RAID')
    this.raid = {
      ids: a.ids.map((id) => integer(id, 'robot', 1)),
      target: integer(a.target, 'target'),
      until: integer(a.until, 'until'),
      offshore: a.offshore === true,
      goal: point(a.goal),
      via: a.via == null ? undefined : point(a.via),
    }
  }
  step(f: Front, wave: Set<number>) {
    const { h, tick, home } = f
    const count = f.count('robot')
    if (!count && (h.faction !== 'allies' || !f.has('factory') || tick < this.next)) return
    const special = f.find('structure', 'robot-control')
    const robot = f.find('vehicle', 'robot')
    if (!count && !special && !robot) return
    const yuri = f.enemies.some((r) => f.products[r.type]!.faction === 'yuri')
    const coast = f.starts.find((p) => acrossWater(f, p))
    const sea = !!coast
    const priority = yuri || sea
    // Enemy air patrols circle small islands for most of the game.
    // Once AA is in place, keep the hover lane open under that screen.
    const screened =
      !f.land &&
      sea &&
      f.my.some((u) => f.products[u.type]!.group === 'defense' && f.tag(u.type, 'antiair') && f.ready(u))
    const threatened = f.threats.some(
      (r) => f.near(r) && (!screened || f.units[r.type]!.movement !== 'air' || f.attackers.has(r.id)),
    )
    const affordable =
      !threatened && !h.low && (f.miners.length >= 2 || h.fundsPerPeriod > 0 || h.credits >= 4500)
    const trained = f.armor.filter((u) => f.tag(u.type, 'robot') && !f.assigned.has(u.id))
    const control = f.has('robot-control')
    const escort = f.armor.filter((r) => !f.tag(r.type, 'robot') && !wave.has(r.id) && f.near(r)).length
    // Against several independent land opponents, build a core of
    // conventional tanks before committing the vehicle line to hover raids.
    const contested = f.land && multipleRivals(f)
    const minimum = count || (control && priority) ? 1 : priority ? 2 : 5
    const screen = contested ? Math.max(minimum, control ? 2 : 4) : minimum
    const safe =
      (!f.land || escort >= screen) && (f.has('tech') || (sea && f.has('radar') && h.credits >= 5500))
    // Setting up a powered control centre is a larger investment than
    // filling the last positions of a squad on an active mining income.
    const budget = h.credits >= (control ? (priority || count < 4 ? 350 : 650) : priority ? 1800 : 3300)
    const goal = priority ? (h.credits >= 5000 ? 8 : 6) : tick >= 27000 ? 6 : 4
    if (!control) {
      if (special && (count || (safe && affordable && budget && (priority || tick >= 15500)))) {
        const spare = h.supply - h.demand + f.products[special]!.power
        f.plan(spare < 50 ? f.power : special)
      }
      return
    }
    if (h.low) return
    const targets = f.enemies.filter((r) => targetValue(f, r) > 0)
    if (this.raid) {
      const a = this.raid
      const group = trained.filter((u) => a.ids.includes(u.id))
      if (group.length && tick < a.until) {
        this.attack(f, a, group, targets)
        return
      }
      if (tick < a.until && f.my.some((u) => a.ids.includes(u.id))) return
      this.raid = undefined
    }
    if (tick < this.next || threatened) return
    const fresh = trained
      .filter((r) => !wave.has(r.id) && distance(home, r) < 27 ** 2 && !r.own!.status?.pathBlocked)
      .slice(0, 10)
    if (safe && affordable && budget && fresh.length < goal && count < 12 && (priority || tick >= 15500))
      f.plan(robot)
    if (!fresh.length) {
      this.waiting = 0
      return
    }
    if (!this.waiting) this.waiting = tick
    // Stage at a free edge of the base, away from the vehicle exit.
    // Do not count an immobile unit behind a wall toward the launch.
    const move = f.units[fresh[0]!.type]!.movement
    // A passing scout must not flip the staging point from one edge
    // of the base to the other.
    const front = coast ?? f.starts[0] ?? f.objective
    // On a short front the usual edge can already be inside the
    // opposing base. Keep the waiting vehicles behind the picket.
    const local = f.contested ? f.shortRoute(fresh[0]!, 16) : undefined
    const rally = [...ring(home, 1, 1, f.contested ? 7 : 11)]
      .filter(
        (p) =>
          (!local || local(p)) &&
          f.connected(move, home, p) &&
          !f.foundations().has(p.y * f.b.width + p.x),
      )
      .sort((a, b) => distance(a, front) - distance(b, front))[0]
    const ready = rally ? fresh.filter((r) => distance(r, rally) < 8 ** 2) : fresh
    if (
      ready.length < 4 ||
      (ready.length < goal && tick - this.waiting < (priority ? 3900 : 2250) && safe)
    ) {
      if (tick - this.waiting > 5400 && (!robot || !f.has('factory'))) return
      for (const r of fresh) {
        f.assigned.add(r.id)
        // A failed trip to the rally point can leave a robot in a
        // factory exit. Let the short clearing move finish before
        // redirecting it across the base on the next decision.
        const walk = r.own!.order
        if (
          walk.kind === 'move' &&
          !r.own!.status?.mission &&
          (distance(r, walk.destination) <= 8 ** 2 || f.clearingExit(r, walk.destination))
        )
          continue
        if (rally && distance(r, rally) > 5 ** 2 && (!local || local(r))) f.move(r, rally)
        else if (f.idle(r)) f.stage(r)
      }
      return
    }
    const plan = course(f, ready[0]!, targets)
    if (!plan) return
    this.waiting = 0
    this.next = tick + (priority ? 3600 : 7200)
    this.raid = { ...plan, ids: ready.map((r) => r.id), until: tick + 4500 }
    for (const r of ready) wave.add(r.id)
    this.attack(f, this.raid, ready, targets)
  }
  private attack(f: Front, a: Raid, group: Row[], targets: Row[]) {
    // Chrono Miners can vanish straight back to a fortified depot.
    // Re-evaluate the flank instead of chasing their new coordinates.
    const old = targets.find((r) => r.id === a.target)
    if (
      a.until - f.tick >= 900 &&
      ((!old && f.visible(a.goal)) ||
        (old && f.profile[old.type]!.miner && distance(old, a.goal) > 7 ** 2))
    ) {
      const replacement = course(f, group[0]!, targets)
      if (replacement) Object.assign(a, replacement)
    }
    if (
      !a.offshore &&
      a.via &&
      (group.filter((r) => distance(r, a.via!) < 5 ** 2 || distance(r, a.goal) < 10 ** 2).length * 2 >=
        group.length ||
        a.until - f.tick < 1150)
    )
      a.via = undefined
    const victim =
      targets.find((r) => r.id === a.target && distance(r, a.goal) <= 15 ** 2) ??
      targets
        .filter((r) => distance(r, a.goal) < 18 ** 2)
        .sort(
          (u, v) => targetValue(f, v) - targetValue(f, u) || distance(u, a.goal) - distance(v, a.goal),
        )[0]
    if (!victim && f.visible(a.goal) && group.some((r) => distance(r, a.goal) < 12 ** 2)) {
      this.raid = undefined
      return
    }
    if (victim) a.target = victim.id
    for (const r of group) {
      if (r.own!.status?.pathBlocked && f.near(r) && a.until - f.tick < 3750) continue
      // Stay afloat until the weapon can reach the edge of the building.
      const inRange =
        a.offshore &&
        victim &&
        distance(r, nearest(r, victim, f.products[victim.type]!)) <= f.profile[r.type]!.range ** 2
      if (a.via && !inRange) f.move(r, a.via)
      else if (victim && canFire(f, r, victim) && f.connected(f.units[r.type]!.movement, r, victim)) {
        f.assigned.add(r.id)
        const order = r.own!.order
        if (order.kind !== 'attack' || order.target !== victim.id)
          f.issue(r, 'order:attack', { target: victim.id })
      } else f.move(r, a.goal, true)
    }
  }
}
