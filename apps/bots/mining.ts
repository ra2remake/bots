import { building, ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { distance, type Front } from './front.js'
import { groundFire, retreatMiner } from './geography.js'
import { ports, ramp, roadFrom, surveyOre, type OrePlan } from './ore.js'

const xy = ({ x, y }: Point) => ({ x, y })
const key = (f: Front, p: Point) => p.y * f.b.width + p.x
const range = (a: Point, b: Point) => Math.sqrt(distance(a, b))

export function trucks(f: Front) {
  return (
    f.mines.length +
    f.refineries.filter(
      (r) =>
        f.products[r.type]!.bonus &&
        !r.combat?.construction?.reverse &&
        (r.combat?.construction || r.own?.status?.bonusPending),
    ).length
  )
}

export function addsMiner(f: Front, id: string) {
  const profile = f.profile[id]!
  const bonus = f.products[id]!.bonus
  return profile.miner || profile.slaveMine || !!(bonus && f.profile[bonus]?.miner)
}

// Every refinery providing a bonus vehicle reserves a place, including
// an unfinished foundation. Workers carried by a slave miner do not.
export function slots(f: Front, except?: string) {
  const cap = f.ore?.limit
  if (cap === undefined) return Infinity
  let n = cap - trucks(f)
  for (const lane of ['structure', 'vehicle'] as const) {
    const head = f.h.queues[lane][0]
    if (lane !== except && head && addsMiner(f, head.type)) n--
  }
  return n
}

export function mayHire(f: Front) {
  return slots(f) > 0
}

// Stop spending on surplus trucks in both lanes, including a refinery's
// bonus truck. A destroyed last unloading bay with loaded trucks still
// needs replacement. Preserve a first processor for the tech tree.
export function essentialDock(f: Front, id: string) {
  return (
    f.provides(id, 'proc') &&
    ((!f.has('proc') && !f.factories && !f.h.harvested) ||
      (f.truckDepot(id) &&
        !f.refineries.some((r) => f.truckDepot(r.type)) &&
        f.miners.some((r) => r.own?.status?.cargo)))
  )
}

function hold(f: Front, r: Row) {
  const s = r.own!.status,
    m = s?.mission
  if (f.assigned.has(r.id) || !f.ready(r)) return
  // A stranded truck can still deliver to a surviving ally.
  if (
    s?.cargo &&
    !f.yard &&
    !f.factories &&
    !f.refineries.some((d) => f.truckDepot(d.type) && f.ready(d))
  )
    return
  f.assigned.add(r.id)
  if (m?.kind === 'gather' && m.returning) return
  if (s?.cargo) {
    f.issue(r, 'order:return')
    return
  }
  const d = f.products[r.type]!
  if (d.sellable && !building(d)) {
    f.issue(r, 'order:sell')
    return
  }
  if (m?.kind === 'enter') return
  if (!m && r.own!.order.kind === 'move') return
  const unsafe = groundFire(f)
  if (!building(d) && unsafe(r) && !unsafe(f.home) && retreatMiner(f, r, unsafe)) return
  if (!building(d) && f.tick % 300 === 0) {
    const grinder = f.my.find(
      (q) =>
        f.tag(q.type, 'grinder') &&
        (!f.tag(q.type, 'bio') || f.tag(q.type, 'unit-absorb')) &&
        f.ready(q) &&
        distance(q, r) < 22 ** 2 &&
        f.connected(f.units[r.type]!.movement, r, q),
    )
    if (grinder) {
      const trip = f.roads.path(r, f.center(grinder), 3)
      if (trip && !unsafe(r) && !unsafe(grinder) && !trip.some((p) => unsafe(p))) {
        f.issue(r, 'order:enter', { target: grinder.id })
        return
      }
    }
  }
  // Empty vehicles may be neither sold nor recycled in the stock armies.
  // Clear the apron before standing down, and keep deployed mines packed.
  const atRamp = f.refineries.some((q) => f.truckDepot(q.type) && distance(ramp(f, q), r) <= 3 ** 2)
  if (atRamp || building(d) || f.roads.bridgeLanes.has(key(f, r))) {
    const move = f.units[d.deploy || r.type]!.movement
    for (const radius of [5, 7, 9])
      for (const at of ring(r, 1, 1, radius)) {
        if (
          f.blocked().has(key(f, at)) ||
          f.driveways().has(key(f, at)) ||
          f.roads.bridgeLanes.has(key(f, at)) ||
          unsafe(at, 1) ||
          !f.connected(move, r, at) ||
          f.refineries.some((q) => distance(ramp(f, q), at) < 4 ** 2)
        )
          continue
        const trip = building(d) ? roadFrom(f, r, at, d.deploy) : f.roads.path(r, at)
        if (!trip || trip.length > radius * 2 || trip.some((p) => unsafe(p))) continue
        f.blocked().add(key(f, at))
        f.move(r, at)
        return
      }
  }
  // A besieged base can have no safe parking cell. A slave miner
  // can still recall its workers without driving into the fire.
  if (building(d) && d.deploy && f.profile[r.type]!.slaveMine) {
    f.issue(r, 'order:deploy', { deployed: false })
    return
  }
  if (m?.kind === 'gather') f.issue(r, 'order:stop')
  else if (f.idle(r) && f.profile[r.type]!.miner) {
    // Held for the quota, with no move, sale or recycler order this step.
    // A full truck can still ask it to clear the road to the pad.
    f.standbyMiners ??= new Set()
    f.standbyMiners.add(r.id)
    return r.id
  }
  return undefined
}

export class Mining {
  private next = 0
  private lean = false
  private plan: OrePlan = {}
  private dispatch = 0
  private idleTruck = 0
  private patrol: { id: number; until: number; at: Point } | undefined
  get active() {
    return this.next > 0
  }
  save(): Json {
    const { target, ...rest } = this.plan
    return {
      next: this.next,
      dispatch: this.dispatch,
      ...(this.lean && { lean: true }),
      ...rest,
      ...(target && { target: xy(target) }),
      ...(this.patrol && { patrol: { ...this.patrol, at: xy(this.patrol.at) } }),
    }
  }
  restore(raw: Json | undefined, b: Front['b']) {
    if (raw === undefined) raw = { next: 0, dispatch: 0 }
    check(record(raw), 'INVALID_MINING')
    this.next = integer(raw.next, 'next')
    this.dispatch = integer(raw.dispatch, 'dispatch')
    this.lean = raw.lean === true
    this.plan = {}
    if (raw.limit !== undefined)
      this.plan.limit = integer(
        raw.limit,
        'limit',
        0,
        Math.max(1, Math.floor((b.oreVents ?? []).length / 2)),
      )
    const position = (at: Json | undefined) => {
      check(record(at), 'INVALID_ORE_TARGET')
      return { x: integer(at.x, 'x', 0, b.width - 1), y: integer(at.y, 'y', 0, b.tiles.length - 1) }
    }
    this.patrol = undefined
    if (raw.patrol !== undefined) {
      check(record(raw.patrol), 'INVALID_ORE_PATROL')
      this.patrol = {
        id: integer(raw.patrol.id, 'id', 1),
        until: integer(raw.patrol.until, 'until'),
        at: position(raw.patrol.at),
      }
    }
    if (raw.target !== undefined) {
      this.plan.target = position(raw.target)
      if (raw.explore === true) this.plan.explore = true
      if (raw.dock === true) this.plan.dock = true
    }
  }
  inspect(f: Front, oil: boolean) {
    if (f.style !== 'adaptive' || f.b.front || oil) return
    // Do not interrupt the opening load. A miner which cannot find a
    // first deposit can still prospect before this deadline.
    if (
      !f.h.harvested &&
      f.tick < 5400 &&
      (f.h.credits >= 1600 ||
        !f.mines.some((r) => {
          const s = r.own!.status,
            m = s?.mission
          return f.ready(r) && !s?.cargo && m?.kind === 'gather' && !m.returning && !m.target
        }))
    )
      return
    // Keep the assigned scout near the claim while its road is safe.
    // The army can call it back if the base comes under attack.
    if (this.patrol) {
      const { id, until, at } = this.patrol
      const r = f.my.find((u) => u.id === id)
      if (
        !r ||
        !f.ready(r) ||
        f.tick >= until ||
        f.threats.length ||
        groundFire(f)(at, 2) ||
        (r.own!.order.kind !== 'move' && distance(r, at) > 7 ** 2)
      )
        this.patrol = undefined
      else f.assigned.add(id)
    }
    if (f.tick >= this.next) {
      this.plan = surveyOre(f, this.lean)
      const lean = this.plan.limit !== undefined
      // Allow a full survey interval for a newly deployed bay or a
      // temporarily obscured field before cancelling jobs and packing.
      if (lean && !this.lean) this.plan = {}
      this.lean = lean
      this.next = f.tick + (this.plan.target || lean ? 225 : 300)
    }
    f.ore = this.plan
    this.idleTruck = 0
    if (this.plan.limit === undefined) return
    let quota = Math.max(0, this.plan.limit - trucks(f))
    for (const lane of ['structure', 'vehicle'] as const) {
      const job = f.h.queues[lane][0]
      if (!job || !addsMiner(f, job.type)) continue
      if (quota > 0 || essentialDock(f, job.type)) {
        quota--
        continue
      }
      f.send('build:cancel', { lane })
    }
    // Stay with a working mine instead of rotating the roster as
    // packed slave miners acquire new ids.
    if (f.mines.length <= this.plan.limit) return
    if (!this.plan.limit) {
      for (const r of f.mines) this.idleTruck = hold(f, r) ?? this.idleTruck
      return
    }
    const rank = (r: Row) => {
      if (building(f.products[r.type]!)) return 0
      const m = r.own?.status?.mission
      if (m?.kind !== 'gather') return 2
      // A severed bridge can strand the oldest loaded truck on the
      // opposite shore. Leave it returning, but let a local truck work.
      if (
        m.returning &&
        !m.target &&
        !r.combat?.moving &&
        r.own!.order.kind === 'idle' &&
        !f.tag(r.type, 'chrono') &&
        !f.refineries.some(
          (q) =>
            f.truckDepot(q.type) &&
            f.ready(q) &&
            f.connected('track', r, q) &&
            f.roads.path(r, ramp(f, q)),
        )
      )
        return 3
      return 1
    }
    const fleet = f.mines.map((r) => ({ r, rank: rank(r) }))
    fleet.sort((a, b) => a.rank - b.rank || a.r.id - b.r.id)
    for (const { r } of fleet.slice(this.plan.limit)) this.idleTruck = hold(f, r) ?? this.idleTruck
  }
  private explore(f: Front, target: Point) {
    if (this.patrol || f.threats.length || f.h.credits >= 1600) return
    const unsafe = groundFire(f)
    const candidates = f.my.filter(
      (r) =>
        f.ready(r) &&
        f.idle(r) &&
        (f.assigned.has(r.id)
          ? r.id === this.idleTruck && f.standbyMiners?.has(r.id)
          : f.tag(r.type, 'scout') ||
            f.tag(r.type, 'basic') ||
            (f.tag(r.type, 'tank') && f.armor.length >= 3)),
    )
    const priority = (r: Row) =>
      range(r, target) + (f.tag(r.type, 'scout') ? -15 : f.tag(r.type, 'miner') ? 25 : 0)
    for (const r of candidates.sort((a, b) => priority(a) - priority(b)).slice(0, 4)) {
      if (distance(r, target) < 5 ** 2) {
        if (!f.profile[r.type]!.miner) f.assigned.add(r.id)
        return
      }
      const trip = f.roads.path(r, target)
      if (!trip?.length || trip.some((q) => unsafe(q, 2))) continue
      f.move(r, target)
      if (!f.profile[r.type]!.miner) this.patrol = { id: r.id, until: f.tick + 1200, at: xy(target) }
      this.dispatch = f.tick + 225
      return
    }
  }
  direct(f: Front) {
    const target = f.ore?.target
    if (!target || f.tick < this.dispatch) return
    this.dispatch = f.tick + 75
    const unsafe = groundFire(f)
    if (unsafe(target, 1)) return
    if (f.ore?.explore) return this.explore(f, target)
    const depots = ports(f)
    const productive = (at: Point) => {
      let cells = 0,
        total = 0
      for (const p of f.h.fields) {
        if (distance(p, at) > 6 ** 2 || !f.connected('track', at, p)) continue
        total += p.amount * (p.kind === 'gem' ? 2 : 1)
        if (++cells >= 5 && total >= 48) return true
      }
      return false
    }
    const candidates = f.mines.filter((r) => {
      const s = r.own!.status,
        m = s?.mission
      if (f.assigned.has(r.id) || !f.ready(r) || s?.cargo || r.combat?.working) return false
      if (m?.kind === 'gather' && m.returning) return false
      // While the truck is still on the ramp it has not yet run its
      // automatic scan. In fog the only visible ore may belong to a
      // distant ally. Let the truck look around before a long detour.
      if (
        m?.kind === 'gather' &&
        !m.target &&
        distance(r, target) > 40 ** 2 &&
        depots.some((q) => !distance(q, r))
      )
        return false
      if (!f.profile[r.type]!.slaveMine && !f.refineries.some((q) => f.truckDepot(q.type) && f.ready(q)))
        return false
      if (
        f.profile[r.type]!.slaveMine &&
        (depots.some((q) => distance(q, target) < 10 ** 2) ||
          (building(f.products[r.type]!) && productive(f.center(r))))
      )
        return false
      // An ally may reveal a succession of distant patches while our
      // own destination slips into fog. Finish the safe approach until
      // we can actually see whether the old seam has been exhausted.
      // A turn between two cells may have a move order but no motion.
      if (
        m?.kind === 'gather' &&
        m.target &&
        !s?.pathBlocked &&
        (r.combat?.moving || r.own!.order.kind === 'move') &&
        !f.visible(m.target) &&
        !unsafe(m.target, 1)
      )
        return false
      // Empty does not mean idle. Keep a productive leg already in
      // progress, including a long return trip to a working second bay.
      if (
        m?.kind === 'gather' &&
        m.target &&
        (distance(r, m.target) <= distance(r, target) ||
          depots.some((q) => distance(q, m.target!) <= 18 ** 2)) &&
        productive(m.target)
      )
        return false
      return (
        f.idle(r) ||
        (m?.kind === 'gather' && !m.returning && (!m.target || distance(m.target, target) > 9 ** 2)) ||
        (f.profile[r.type]!.slaveMine && building(f.products[r.type]!))
      )
    })
    if (!candidates.length) return
    const reserved = new Set<number>()
    let nearby = 0
    for (const r of f.mines) {
      const m = r.own!.status?.mission
      if (m?.kind === 'gather' && m.target) reserved.add(key(f, m.target))
      if (
        distance(r, target) < 8 ** 2 ||
        (m?.kind === 'gather' && m.target && distance(m.target, target) < 8 ** 2)
      )
        nearby++
    }
    if (nearby >= Math.max(1, Math.ceil(f.mines.length / 2))) return
    const live = f.h.fields.filter(
      (p) =>
        distance(p, target) <= 8 ** 2 &&
        f.connected('track', target, p) &&
        !reserved.has(key(f, p)) &&
        !unsafe(p, 1),
    )
    for (const r of candidates) {
      const travel = (q: Point) => range(q, r) + range(q, target) * 0.6
      const spec = f.products[r.type]!
      const mobile = building(spec) ? spec.deploy : r.type
      if (!mobile) continue
      for (const to of live.sort((a, b) => travel(a) - travel(b)).slice(0, 3)) {
        if (!f.connected(f.units[mobile]!.movement, r, to)) continue
        const path = building(spec) ? roadFrom(f, r, to, mobile) : f.roads.path(r, to)
        if (!path?.length || path.some((p) => unsafe(p, 1))) continue
        if (path.length < 9) break
        f.issue(r, 'order:harvest', xy(to))
        this.dispatch = f.tick + 225
        return
      }
    }
  }
}
