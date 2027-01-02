import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { building } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'
import type { Briefing } from '../bot.js'
import { distance, type Front, type TryEntry } from './front.js'
import { remainingBudget } from './economy.js'
import {
  crush,
  loadCrews,
  fortresses,
  defend,
  canFire,
  guardBarracks,
  protectRefinery,
  holdLine,
  INTERCEPT_RADIUS,
  staffBunker,
  garrison,
  intercept,
  coverAir,
  respond,
  rocketeers,
} from './defense.js'
import { rallyInfantry, heroes, navalCommando, reactors } from './missions.js'
import { expedition, recallTransports } from './islands.js'
import { fleet, scoutShore } from './fleet.js'
import { watchAir, coverApproach, seekAirCover, type AirPost } from './perimeter.js'
import { clearBuildings, focusFire } from './focus.js'
import { airPressure, radiation } from './siege.js'
import { approachLane, columnAdvance, columnSize, multipleRivals, regroupAtTurn } from './column.js'
import { clearLane, reopenRoad } from './traffic.js'
import {
  columnTarget,
  objectives,
  search,
  harass,
  type MineRaid,
  protectMines,
  sweepBase,
  reinforce,
  supportingAttack,
  waitForPartner,
} from './objectives.js'
import { RaidPlanner } from './raid.js'
import { abilities } from './abilities.js'
import { StrikeGroup } from './strike-group.js'
import { Robots } from './robots.js'
import { Recon, collectCrate, shelterEngineers } from './recon.js'
import { diversify, homeFactory } from './technology.js'
import { industry, openingRhinos, produce, research } from './production.js'
import { securePosts, site, hasPlot } from './construction.js'
import { aidAllies, service } from './service.js'
import { Expansion, divertMiners } from './expansion.js'
import { Mining, addsMiner, essentialDock, slots } from './mining.js'
import { guardConvoy, guardPlot, openHarbor, relocate, workGems } from './map-plans/opening.js'

export class Campaign {
  private readonly raid = new RaidPlanner()
  private readonly strike = new StrikeGroup()
  private readonly robots = new Robots()
  private readonly expansion = new Expansion()
  readonly mining = new Mining()
  private readonly recon = new Recon()
  private readonly yr: boolean
  private airUntil = 0
  private airStrength = 0
  private airPost: AirPost | undefined
  private checkCoast = 0
  private readonly retryPlots = new Map<string, number>()
  private nextWave = 0
  private nextHarass = 0
  // Undefined until the one permitted relocation. An empty convoy is
  // the refinery-first opening without an escort.
  private convoy: number[] | undefined
  private directedMiner: number | undefined
  private mineRaid: MineRaid | undefined
  private reservePeak = 0
  private lastGain = 0
  private harvested = 0
  private deliveryAt = 0
  private receipts: { at: number; total: number; sustained: boolean } | undefined
  private lastLane: { x: number; y: number } | undefined
  private readonly chasing = new Map<number, number>()
  private readonly controlAttempts = new Map<number, { tick: number; tries: number }>()
  private readonly wave = new Set<number>()
  private readonly waited = new Map<number, number>()
  private readonly attempts = new Map<
    number,
    { cell: number; goal: number; tick: number; tries: number }
  >()
  readonly assigned = new Set<number>()
  constructor(
    private readonly b: Briefing,
    private readonly cadence: number,
  ) {
    this.yr = Object.values(b.units).some((u) => u.tags.includes('tankbunker'))
  }
  save(): Json {
    return {
      raid: this.raid.save(),
      strike: this.strike.save(),
      robots: this.robots.save(),
      expansion: this.expansion.save(),
      ...(this.mining.active && { mining: this.mining.save() }),
      recon: this.recon.save(),
      airUntil: this.airUntil,
      airStrength: this.airStrength,
      ...(this.airPost && { airPost: { ...this.airPost } }),
      checkCoast: this.checkCoast,
      ...(this.retryPlots.size && { retryPlots: [...this.retryPlots] }),
      nextWave: this.nextWave,
      nextHarass: this.nextHarass,
      ...(this.convoy && { convoy: [...this.convoy] }),
      ...(this.directedMiner && { directedMiner: this.directedMiner }),
      ...(this.mineRaid && { mineRaid: { ...this.mineRaid, ids: [...this.mineRaid.ids] } }),
      reservePeak: this.reservePeak,
      lastGain: this.lastGain,
      harvested: this.harvested,
      deliveryAt: this.deliveryAt,
      ...(this.receipts && { receipts: { ...this.receipts } }),
      lastLane: this.lastLane ? [this.lastLane.x, this.lastLane.y] : null,
      chasing: [...this.chasing],
      ...(this.controlAttempts.size && {
        controlAttempts: [...this.controlAttempts].map(([id, a]) => [id, a.tick, a.tries]),
      }),
      wave: [...this.wave],
      waited: [...this.waited],
      attempts: [...this.attempts].map(([id, a]) => [id, a.cell, a.goal, a.tick, a.tries]),
    }
  }
  restore(raw: Json) {
    check(record(raw) && Array.isArray(raw.wave) && raw.recon !== undefined, 'INVALID_CAMPAIGN')
    this.recon.restore(raw.recon)
    this.strike.restore(raw.strike, this.b)
    this.robots.restore(raw.robots, this.b)
    if (raw.expansion !== undefined) this.expansion.restore(raw.expansion)
    this.mining.restore(raw.mining, this.b)
    if (raw.raid !== undefined) this.raid.restore(raw.raid, this.b)
    this.airUntil = integer(raw.airUntil, 'airUntil')
    this.airStrength = integer(raw.airStrength ?? (this.airUntil ? 1 : 0), 'airStrength', 0, 16)
    const post = raw.airPost
    this.airPost = undefined
    if (post !== undefined) {
      check(record(post), 'INVALID_AIR_POST')
      this.airPost = {
        x: integer(post.x, 'x', 0, this.b.width - 1),
        y: integer(post.y, 'y', 0, this.b.tiles.length - 1),
        until: integer(post.until, 'until'),
      }
    }
    this.checkCoast = integer(raw.checkCoast ?? 0, 'checkCoast')
    this.retryPlots.clear()
    const plots = raw.retryPlots ?? []
    check(Array.isArray(plots), 'INVALID_PLOTS')
    for (const pair of plots) {
      check(
        Array.isArray(pair) &&
          typeof pair[0] === 'string' &&
          this.b.products[pair[0]]?.group === 'structure',
        'INVALID_PLOT',
      )
      this.retryPlots.set(pair[0], integer(pair[1], 'retryPlot'))
    }
    this.nextWave = integer(raw.nextWave, 'nextWave')
    this.nextHarass = integer(raw.nextHarass ?? 0, 'nextHarass')
    const convoy = raw.convoy
    check(
      convoy === undefined || (Array.isArray(convoy) && (convoy.length === 0 || convoy.length === 2)),
      'INVALID_CONVOY',
    )
    this.convoy = convoy?.map((id) => integer(id, 'escort', 1))
    this.directedMiner =
      raw.directedMiner === undefined ? undefined : integer(raw.directedMiner, 'directedMiner', 1)
    this.mineRaid = undefined
    const ore = raw.mineRaid
    if (ore != null) {
      check(record(ore) && Array.isArray(ore.ids) && ore.ids.length === 2, 'INVALID_MINE_RAID')
      this.mineRaid = {
        x: integer(ore.x, 'x', 0, this.b.width - 1),
        y: integer(ore.y, 'y', 0, this.b.tiles.length - 1),
        until: integer(ore.until, 'until'),
        ids: ore.ids.map((id) => integer(id, 'raider', 1)),
      }
    }
    this.reservePeak = integer(raw.reservePeak ?? 0, 'reservePeak')
    this.lastGain = integer(raw.lastGain ?? 0, 'lastGain')
    this.harvested = integer(raw.harvested ?? 0, 'harvested')
    this.deliveryAt = integer(raw.deliveryAt ?? 0, 'deliveryAt')
    const receipts = raw.receipts
    this.receipts = undefined
    if (receipts != null) {
      check(record(receipts) && typeof receipts.sustained === 'boolean', 'INVALID_RECEIPTS')
      this.receipts = {
        at: integer(receipts.at, 'statement tick'),
        total: integer(receipts.total, 'income'),
        sustained: receipts.sustained,
      }
    }
    const lane = raw.lastLane
    check(lane == null || Array.isArray(lane), 'INVALID_LANE')
    this.lastLane =
      lane == null
        ? undefined
        : {
            x: integer(lane[0], 'x', 0, this.b.width - 1),
            y: integer(lane[1], 'y', 0, this.b.tiles.length - 1),
          }
    this.attempts.clear()
    const attempts = raw.attempts ?? []
    check(Array.isArray(attempts), 'INVALID_APPROACHES')
    for (const a of attempts) {
      check(Array.isArray(a), 'INVALID_APPROACH')
      this.attempts.set(integer(a[0], 'crew', 1), {
        cell: integer(a[1], 'cell'),
        goal: integer(a[2], 'goal', -1),
        tick: integer(a[3], 'tick'),
        tries: integer(a[4], 'tries', 1, 5),
      })
    }
    this.chasing.clear()
    const chasing = raw.chasing ?? []
    check(Array.isArray(chasing), 'INVALID_CHASES')
    for (const pair of chasing) {
      check(Array.isArray(pair), 'INVALID_CHASE')
      this.chasing.set(integer(pair[0], 'defender', 1), integer(pair[1], 'attacker', 1))
    }
    this.controlAttempts.clear()
    const controlAttempts = raw.controlAttempts ?? []
    check(Array.isArray(controlAttempts), 'INVALID_CONTROL_ATTEMPTS')
    for (const item of controlAttempts) {
      check(Array.isArray(item), 'INVALID_CONTROL_ATTEMPT')
      this.controlAttempts.set(integer(item[0], 'target', 1), {
        tick: integer(item[1], 'tick'),
        tries: integer(item[2], 'tries', 1, 3),
      })
    }
    this.waited.clear()
    const waited = raw.waited ?? []
    check(Array.isArray(waited), 'INVALID_MUSTER')
    for (const item of waited) {
      check(Array.isArray(item), 'INVALID_MUSTER')
      this.waited.set(integer(item[0], 'vehicle', 1), integer(item[1], 'tick'))
    }
    this.wave.clear()
    for (const id of raw.wave) this.wave.add(integer(id, 'wave', 1))
  }
  noPlot(type: string, tick: number) {
    this.retryPlots.set(type, tick + 450)
  }

  // Defense placement runs before production and movement.
  watchAir(f: Front) {
    f.airPost = this.airPost = watchAir(f, this.airPost)
  }

  // Formation fire and individual fallback fire share a retry budget.
  // Count a target only once per decision, even with several controllers.
  recordControl(id: number, tick: number) {
    const last = this.controlAttempts.get(id)
    if (last?.tick !== tick && (!last || last.tries < 3))
      this.controlAttempts.set(id, { tick, tries: (last?.tries ?? 0) + 1 })
  }

  controlPaused(id: number, tick: number) {
    const last = this.controlAttempts.get(id)
    return !!last && last.tries >= 3 && last.tick < tick
  }

  step(f: Front, oil: boolean, rescue: boolean, bridge: Row | undefined, repair: boolean) {
    const { h, tick, my, enemies, units, tag, products, send, queue } = f
    // A disguise may conceal a unit already under someone else's control.
    // Count decisions, not shooters. A continuing attack is still in progress.
    for (const [id, last] of this.controlAttempts) {
      const pause = last.tries >= 3
      if (
        tick - last.tick > (pause ? 240 : this.cadence) ||
        !enemies.some((e) => e.id === id) ||
        my.some((r) => {
          const order = r.own!.order
          return order.kind === 'attack' && order.target === id && tag(r.type, 'tether')
        })
      )
        this.controlAttempts.delete(id)
      else if (pause) f.resisted.add(id)
    }
    if (bridge) f.assigned.add(bridge.id)
    if (f.mapPlan?.picket) guardPlot(f)
    // Count a local attack together. In a free-for-all the planes on
    // distant runways need not all be headed for this particular base.
    let incoming = 0,
      largest = 0
    const wings = new Map<number, number>()
    for (const r of enemies) {
      if (
        units[r.type]!.movement !== 'air' ||
        tag(r.type, 'recon-plane') ||
        r.combat?.missile ||
        r.combat?.deployed ||
        !f.armed(r)
      )
        continue
      const weight = tag(r.type, 'bomber') ? 5 : tag(r.type, 'transport') && r.combat?.passengers ? 2 : 1
      const size = (wings.get(r.owner) ?? 0) + weight
      wings.set(r.owner, size)
      largest = Math.max(largest, size)
      if (distance(f.home, r) < 40 ** 2 || f.attackers.has(r.id)) incoming += weight
    }
    const strength = Math.min(
      16,
      Math.max(
        incoming,
        largest,
        f.siegeFleet.length * 3,
        enemies.some((e) => e.combat?.missile) ? 2 : 0,
      ),
    )
    // Keep the peak across a sortie. Seeing one straggler must not
    // refresh the larger peak indefinitely after the rest are gone.
    if (strength >= this.airStrength || tick >= this.airUntil) {
      this.airStrength = strength
      this.airUntil = strength ? tick + 1800 : 0
    }
    const targets = objectives(f)
    if (!rescue) reopenRoad(f, this.wave, targets)
    clearLane(f, this.wave, targets)
    const holdVehicles =
      this.yr &&
      ((h.faction === 'allies' && tick < 12000 && f.count('tank') < 4) ||
        (h.faction === 'soviet' && f.land && f.count('tank') < 6))
    const request = this.raid.step(f, holdVehicles, rescue)
    navalCommando(f, rescue)
    if (!rescue && !h.queues.structure.length) {
      // Preflight the first native factory and recheck failed projects
      // before spending more time on them. Other production stays open.
      const native = (id: string) => f.profile[id]!.factory && products[id]!.faction === h.faction
      const missing = !my.some((r) => native(r.type))
      for (let i = f.choices.length - 1; i >= 0; i--) {
        const id = f.choices[i]!,
          retry = this.retryPlots.get(id)
        if (retry === undefined && !(missing && native(id))) continue
        if (retry === undefined || tick >= retry) {
          if (hasPlot(f, id)) {
            this.retryPlots.delete(id)
            continue
          }
          this.noPlot(id, tick)
        }
        f.choices.splice(i, 1)
        if (f.power === id)
          f.power = f.choices.find((t) => products[t]!.group === 'structure' && products[t]!.power > 0)
      }
    }
    const departing = !rescue && !this.convoy && f.mapPlan?.relocation && relocate(f)
    if (departing) this.convoy = departing
    else if (this.convoy?.length && f.mapPlan?.relocation) guardConvoy(f, this.convoy)
    if (!rescue) homeFactory(f)
    const dockReady = (type: string) => {
      if (tick < this.checkCoast) return false
      if (site(f, type, true)) return true
      this.checkCoast = tick + 600
      return false
    }
    if (!rescue && f.mapPlan?.portBeforeLab) openHarbor(f, dockReady)
    const researching = !rescue && this.yr && research(f, this.raid.carrier !== undefined)
    if (request.vehicle && !f.threats.length && h.credits >= 4800) f.plan(request.vehicle)
    service(f, rescue)
    const coastalTech =
      this.yr &&
      !f.land &&
      h.faction === 'allies' &&
      h.credits >= 6500 &&
      f.has('tech') &&
      !f.has('robot-control')
    if (!rescue) {
      // When there is no land front, open the naval lane after the
      // laboratory, before another economic upgrade or refinery.
      if (
        !f.land &&
        h.faction === 'allies' &&
        f.has('tech') &&
        f.has('factory') &&
        !h.low &&
        !h.queues.structure.length &&
        !my.some((r) => products[r.type]!.producers.includes('naval'))
      ) {
        const dock = f.choices.find((id) => products[id]!.producers.includes('naval'))
        // Once two miners can supply the base, a fully funded first
        // port need not wait for a surplus while other queues spend it.
        const budget =
          dock && f.miners.length >= 2 && f.has('proc') ? (h.prices[dock] ?? units[dock]!.cost) : 2500
        if (dock && h.credits >= budget && dockReady(dock))
          f.plan(h.supply - h.demand + products[dock]!.power < 0 ? f.power : dock)
      }
      // The shipyard still has first call on an island. Use the cash
      // remaining after it opens before naval and air queues absorb it.
      if (coastalTech) this.robots.step(f, this.wave)
      industry(f)
      diversify(f)
    }
    if (tick >= 1800 || f.count('yard') || f.count('mcv') > 1) this.expansion.recover(f)
    this.mining.direct(f)
    if (!oil && !rescue && f.count('yard')) this.expansion.step(f)
    const tryEntry = this.entryLimiter(f)
    coverApproach(f)
    fortresses(f, tryEntry, rescue)
    if (!rescue && !staffBunker(f)) reactors(f, tryEntry)
    collectCrate(f, this.wave)
    const safeExit = this.recon.step(f, oil, repair, rescue, tryEntry)
    // Reserve the local crew before filling a fresh island transport.
    const ferry = !rescue && expedition(f, this.raid.carrier)
    if (!rescue) recallTransports(f)
    shelterEngineers(f, safeExit)
    this.strike.step(f, this.wave, rescue)
    if (!rescue) {
      securePosts(f)
      reinforce(f, this.wave)
      if (this.yr && !coastalTech) this.robots.step(f, this.wave)
    }
    if (h.harvested !== this.harvested) {
      this.harvested = h.harvested
      this.deliveryAt = tick
    }
    // Count deposits, not credits from selling buildings or cancelling jobs.
    const prev = this.receipts
    if (!prev || tick - prev.at >= 3600) {
      const total = h.harvested + h.passiveIncome
      this.receipts = { at: tick, total, sustained: !!prev && total - prev.total >= tick - prev.at }
    }
    const sustained = !!this.receipts?.sustained && tick - this.deliveryAt <= 1350
    if (!rescue)
      produce(f, this.yr, researching, oil, this.airStrength, request, ferry, dockReady, sustained)
    if (!rescue && !targets.length) scoutShore(f)
    guardBarracks(f)
    if (oil || (!rescue && !repair && this.harvested && tick - this.deliveryAt >= 3600))
      remainingBudget(f, oil)
    // A packed yard can still leave vehicle and infantry queues running.
    if (departing) {
      queue.delete('structure')
      queue.delete('defense')
    }
    let room = slots(f)
    for (const type of queue.values()) {
      if (room !== Infinity && addsMiner(f, type)) {
        if (room <= 0 && !essentialDock(f, type)) continue
        room--
      }
      send('build:queue', { type })
    }
    aidAllies(f)
    protectRefinery(f)
    divertMiners(f)
    if (!rescue && f.mapPlan?.gems) this.directedMiner = workGems(f, this.directedMiner)
    for (const r of my) {
      const d = products[r.type]!,
        state = r.own!.status
      if (
        !rescue &&
        d.repairable &&
        !state?.repairing &&
        !r.combat?.construction &&
        !f.assigned.has(r.id) &&
        r.hp * 4 < r.maxHp * 3 &&
        h.credits > 300
      )
        send('order:repair', { entity: r.id })
      if (
        tag(r.type, 'miner') &&
        !tag(r.type, 'worker') &&
        !building(d) &&
        f.ready(r) &&
        f.idle(r) &&
        !f.assigned.has(r.id)
      )
        send('order:harvest', { entity: r.id })
    }
    rallyInfantry(f, targets)
    seekAirCover(f)
    crush(f)
    heroes(f, targets, this.wave)
    intercept(f)
    coverAir(f)
    loadCrews(f, tryEntry)
    const fallout = radiation(f)
    airPressure(f, targets, fallout)
    focusFire(f, this.chasing)
    respond(f, this.chasing)
    clearBuildings(f)
    if (h.faction === 'allies') garrison(f)
    defend(f)
    const landing = abilities(f, this.strike, this.wave, this.waited)
    fleet(f, targets)
    rocketeers(f)
    sweepBase(f, targets)
    protectMines(f, this.wave)
    const raid =
      tick >= this.nextHarass &&
      f.armor.length >= (multipleRivals(f) ? 7 : 4) &&
      (!this.yr ||
        h.faction !== 'soviet' ||
        (tick >= 14000 ? f.count('tank') >= 5 : f.count('tank') >= 7)) &&
      (tick < 18000 || f.armor.length >= columnSize(f) + 2 || !f.has('factory'))
    const probe =
      !this.nextHarass &&
      tick >= 3600 &&
      tick <= 9600 &&
      !rescue &&
      !this.convoy &&
      f.factories &&
      f.armor.length >= 3
        ? f.mapPlan?.contest
        : undefined
    const attack =
      tick >= this.nextHarass || this.mineRaid
        ? harass(f, this.wave, raid, this.mineRaid, probe)
        : undefined
    if (attack && !this.mineRaid) this.nextHarass = tick + 2400
    this.mineRaid = attack
    // Keep both a Chronosphere landing and a shielded attack on the front.
    if (landing) for (const id of landing) this.wave.add(id)
    this.march(f, targets)
    for (const id of f.controlOrders) this.recordControl(id, tick)
    this.assigned.clear()
    for (const id of f.assigned) this.assigned.add(id)
    // The strategy's fallback targeting has no field geometry. Do not
    // let it reinstate a pursuit that was just declined at the rim.
    for (const id of f.unsafeApproach.keys()) this.assigned.add(id)
  }

  // An accepted entry can still end without a route. Count reissues from
  // the same cell, never the time spent successfully walking to a target.
  // Transports share a retry budget so a traffic jam cannot bounce a crew
  // between several Fortresses. An engineer can try another site at once.
  private entryLimiter(f: Front): TryEntry {
    const { tick } = f
    for (const [id, a] of this.attempts) if (tick - a.tick >= 450) this.attempts.delete(id)
    return (r, goal = -1) => {
      const cell = r.y * f.b.width + r.x
      const a = this.attempts.get(r.id)
      if (a?.goal === goal && a.tries === 5) return false
      const tries = a?.goal === goal && a.cell === cell ? a.tries + 1 : 1
      this.attempts.set(r.id, { cell, goal, tick, tries })
      if (tries < 5) return true
      if (goal === -1 && f.near(r) && f.idle(r) && !r.combat?.deployed && !f.threats.length) f.regroup(r)
      return false
    }
  }

  private march(f: Front, targets: Row[]) {
    const {
      tick,
      my,
      h,
      style,
      home,
      force,
      products,
      units,
      tag,
      threats,
      enemies,
      armor,
      assigned,
      objective,
      land,
      close,
    } = f
    const allies = h.faction === 'allies',
      soviet = h.faction === 'soviet'
    const groundThreats = threats.filter(
      (r) => units[r.type]!.movement !== 'air' && !r.combat?.missile && !products[r.type]!.marine,
    )
    // Deployed riflemen can be visible at the edge of a factory's
    // perimeter but outside holdLine's intercept radius. Keep the normal
    // eight-vehicle minimum, without recalling every column indefinitely.
    const outpost =
      land &&
      (f.contested || allies) &&
      groundThreats.length >= 3 &&
      groundThreats.every(
        (r) =>
          r.combat?.deployed &&
          tag(r.type, 'basic') &&
          distance(r, home) >= INTERCEPT_RADIUS ** 2 &&
          !f.attackers.has(r.id),
      )
    const urgent =
      (groundThreats.length >= 3 && !outpost) ||
      groundThreats.some((r) => f.intruder(r) || distance(r, home) < 9 ** 2)
    const score = (r: Row) => (Math.max(100, units[r.type]!.cost) * r.hp) / r.maxHp
    let defense = 0
    for (const r of f.armedEnemies) if (distance(r, objective) < 18 ** 2) defense += score(r)
    const available = force.filter(
      (r) =>
        !assigned.has(r.id) &&
        (!land ? units[r.type]!.movement === 'air' || products[r.type]!.group === 'naval' : true),
    )
    const desired = columnSize(f)
    // Keep a reserve during initial deployment or when production
    // can replace losses after the construction yard is destroyed.
    const barracksOnly =
      land &&
      !f.count('yard') &&
      !f.mcvs.length &&
      !f.factories &&
      f.has('barracks') &&
      (h.fundsPerPeriod > 0 || h.credits >= 300 || h.queues.infantry.length > 0)
    const canReplace =
      barracksOnly ||
      (f.factories > 0 && (f.mines.length > 0 || h.fundsPerPeriod > 0)) ||
      (f.contested && tick < 1800 && f.mcvs.length > 0)
    const squad = f.landSquad
    const muster =
      (barracksOnly ||
        !!squad ||
        f.contested ||
        allies ||
        (this.yr && soviet) ||
        (desired > 0 && f.armor.length >= 3)) &&
      land &&
      (!!f.count('yard') || canReplace)
    // Count a fresh, local fighting group. A scout car, an empty Fortress, and
    // survivors of a previous wave cannot launch the next pair of Grizzlies.
    if (muster) for (const r of armor) if (urgent && f.near(r)) this.wave.delete(r.id)
    const lineTank = (r: Row) =>
      tag(r.type, 'tank') ||
      r.type === 'mgtk' ||
      r.type === 'apoc' ||
      r.type === 'ttnk' ||
      r.type === 'tnkd'
    const largeGroup =
      available.filter((r) => lineTank(r) && !this.wave.has(r.id) && distance(r, home) <= 28 ** 2)
        .length >= 8
    const reserve = muster
      ? available.filter(
          (r) =>
            !this.wave.has(r.id) &&
            distance(r, home) <= 28 ** 2 &&
            !r.combat?.deployed &&
            (f.idle(r) || (largeGroup && r.own?.order.kind === 'move' && !r.own.status?.mission)),
        )
      : available
    const line = reserve.filter(
      (r) =>
        products[r.type]!.group === 'vehicle' &&
        r.hp * 2 >= r.maxHp &&
        (lineTank(r) ||
          // Yuri can field a Mastermind and two Gatlings before a
          // single Light Tank. Neither gets the generic tank tag.
          r.type === 'mind' ||
          r.type === 'ytnk' ||
          tag(r.type, 'artillery') ||
          (tag(r.type, 'open') && (r.combat?.passengers ?? 0) >= 2)),
    )
    const strength = reserve.reduce((sum, r) => sum + score(r), 0)
    // Track the high-water mark. The same tanks shuttling between guard
    // duty and the rally point must not restart the wait for reinforcements.
    if (line.length > this.reservePeak) {
      this.reservePeak = line.length
      this.lastGain = tick
    }
    const stalled = desired > 0 && tick - this.lastGain >= 3600
    const ratio = style === 'vanguard' ? 0.85 : style === 'marshal' ? 1.4 : allies ? 1.2 : 1
    const tanks = armor.length
    const rush =
      soviet && !this.yr && (close || (style === 'vanguard' && tanks > 0)) && available.length >= 9
    const launchSize = style === 'vanguard' ? 2 : style === 'marshal' ? 5 : this.yr && soviet ? 5 : 3
    const advantage =
      strength > defense * ratio &&
      (tanks >= launchSize ||
        rush ||
        (!land && available.length >= 3) ||
        available.length >= 15 ||
        f.count('bomber') >= 2)
    const finish =
      (!f.count('yard') && !canReplace) ||
      (!!targets.length &&
        tick > 14000 &&
        !f.armedEnemies.some((r) => !f.profile[r.type]!.worker) &&
        f.starts.some((p) => f.visible(p) && distance(p, objective) < 22 ** 2))
    const broke = tick > 16000 && !h.queues.vehicle.length && h.credits < 300 && !canReplace
    const rhinos = line.filter(lineTank).length
    // An early high-tech group with two front-line tanks can exploit
    // its lead while the enemy is still assembling the first column.
    const spearhead =
      this.yr &&
      f.starts.length > 1 &&
      tick < 15000 &&
      line.length >= 4 &&
      rhinos >= 2 &&
      line.some((r) => ['mgtk', 'sref', 'apoc', 'ttnk'].includes(r.type))
    const multiFront = multipleRivals(f)
    const join = !groundThreats.length && line.length >= 4 && supportingAttack(f)
    const firstStrike =
      this.yr &&
      soviet &&
      land &&
      tick < 14000 &&
      !this.nextWave &&
      line.filter((r) => r.type === 'htnk').length >= (multiFront ? 5 : openingRhinos(f))
    // Four early Rhinos can win an isolated duel but rarely survive
    // two neighbours' fire. Join a partner already attacking immediately.
    const assemble =
      this.yr &&
      soviet &&
      !this.nextWave &&
      tick < 12000 &&
      ((close && multiFront) || (f.teammates.length > 0 && f.starts.length >= 3))
    const ready =
      (!assemble || join || rhinos >= 6) &&
      (firstStrike ||
        spearhead ||
        join ||
        (allies
          ? line.length >= (line.some((r) => tag(r.type, 'open')) ? 4 : 5)
          : soviet
            ? rhinos >= (style === 'vanguard' ? 4 : 5)
            : line.length >= 4))
    const researching = h.queues.structure.some((job) => f.provides(job.type, 'tech'))
    const waitForTech =
      this.yr &&
      land &&
      tick < 20000 &&
      !f.has('tech') &&
      (h.faction === 'yuri' || (allies && researching))
    const ironPush =
      land &&
      line.length >= (multiFront ? 6 : 4) &&
      !groundThreats.length &&
      !h.low &&
      my.some(
        (r) =>
          products[r.type]!.special === 'shield' &&
          f.ready(r) &&
          (r.own?.status?.charge ?? 0) >= products[r.type]!.charge - 450,
      )
    // Naval War disables the main tanks. Count only a fresh mobile group.
    // A fleet offshore and deployed home guards cannot cross the bridge.
    const inlandPush =
      squad &&
      muster &&
      !groundThreats.length &&
      reserve.filter((r) => tag(r.type, 'basic') || r.type === 'shk').length >= squad
    // Keep the original infantry rush and let surviving barracks
    // send a small squad even when no more armour can be built.
    const footPush =
      inlandPush ||
      ((barracksOnly || (f.contested && rush && strength > defense * ratio)) &&
        reserve.filter((r) => products[r.type]!.group === 'infantry' && units[r.type]!.movement !== 'air')
          .length >= (barracksOnly ? 5 : 9))
    const attack = muster
      ? footPush ||
        (!waitForTech &&
          ready &&
          (firstStrike ||
            (join && strength * 1.5 > defense) ||
            (soviet && rhinos >= 5) ||
            strength > defense * Math.max(1.1, ratio) ||
            line.length >= 10)) ||
        (!barracksOnly &&
          tick > 24000 &&
          (finish || broke || (stalled && strength > defense)) &&
          (line.length >= 3 || !f.has('factory')))
      : (!waitForTech && advantage) || finish || broke || (tick > 24000 && strength > 2000)
    const alive = new Set(my.map((r) => r.id))
    for (const id of this.wave) if (!alive.has(id)) this.wave.delete(id)
    for (const [id, start] of this.waited)
      if (!alive.has(id) || tick - start >= 600) this.waited.delete(id)
    if (
      tick >= this.nextWave &&
      reserve.length > 0 &&
      (attack || ironPush) &&
      (footPush ||
        ironPush ||
        !muster ||
        finish ||
        broke ||
        stalled ||
        line.length >= desired - (join ? 3 : 0)) &&
      !urgent &&
      (!muster || !groundThreats.length || line.length >= 8)
    ) {
      const lane =
        muster && line.length && !finish && !groundThreats.length
          ? approachLane(f, line[0]!, firstStrike, this.lastLane, this.recon.cover.values())
          : objective
      if (line.length) this.lastLane = lane
      this.nextWave = tick + 600
      this.reservePeak = 0
      this.lastGain = tick
      // Keep a small picket against a third party's engineers and infantry.
      let hold =
        !finish && land && !barracksOnly ? (allies || multiFront ? 3 : f.teammates.length ? 2 : 0) : 0
      if (inlandPush) hold = allies ? 0 : Math.min(1, hold)
      let vehicles =
        multiFront && !finish && line.length >= 5 ? Math.min(2, Math.floor(line.length / 5)) : 0
      for (const r of reserve) {
        if (
          muster &&
          allies &&
          !barracksOnly &&
          !inlandPush &&
          (tag(r.type, 'basic') || tag(r.type, 'sentry'))
        )
          continue
        if (hold && tag(r.type, 'basic') && f.near(r)) {
          hold--
          continue
        }
        if (vehicles && line.includes(r) && lineTank(r)) {
          vehicles--
          continue
        }
        this.wave.add(r.id)
        if (muster && line.includes(r)) {
          const at = columnAdvance(f, r, lane, targets)
          if (at) f.move(r, at, true)
        }
      }
    }

    // A later wave or a slow infantry escort must never turn the lead
    // tanks around. An isolated leader may wait briefly outside the base.
    if (land && !urgent) {
      const column = armor
        .filter(
          (r) =>
            this.wave.has(r.id) &&
            !assigned.has(r.id) &&
            !r.combat?.deployed &&
            r.own!.order.kind !== 'attack' &&
            distance(r, objective) > (f.contested ? 9 : 14) ** 2,
        )
        .sort((a, b) => distance(a, objective) - distance(b, objective))
      regroupAtTurn(f, column, this.lastLane, this.waited)
      waitForPartner(f, column, this.waited)
      if (column.length >= 4) {
        const middle = column[Math.floor(column.length / 2)]!
        for (const r of column) {
          // A fast lead vehicle can reach the other base before the
          // normal 28-cell regroup check. Wait once on our own side,
          // only while the rest of this column can still catch up.
          const local =
            f.contested &&
            distance(r, home) <= 28 ** 2 &&
            !f.beyondLine(r) &&
            distance(r, middle) <= 22 ** 2
          if (
            assigned.has(r.id) ||
            distance(r, home) <= (local ? 7 : 28) ** 2 ||
            distance(r, middle) < (local ? 9 : 14) ** 2 ||
            distance(r, objective) >= distance(middle, objective) ||
            column.some((u) => u !== r && distance(u, r) <= 8 ** 2) ||
            enemies.some((e) => f.armed(e) && distance(e, r) < (local ? 10 : 14) ** 2)
          )
            continue
          const waited = this.waited.get(r.id)
          if (waited === undefined) {
            this.waited.set(r.id, tick)
            if (!f.idle(r)) f.issue(r, 'order:stop')
            else assigned.add(r.id)
          } else if (tick - waited < 90) assigned.add(r.id)
        }
      }
    }
    for (const r of force) {
      if (assigned.has(r.id) || r.combat?.deployed) continue
      if (
        !this.wave.has(r.id) &&
        units[r.type]!.movement !== 'air' &&
        muster &&
        (f.contested || allies || (tag(r.type, 'tank') && !threats.length))
      ) {
        holdLine(f, r)
        continue
      }
      const defend =
        !this.wave.has(r.id) || (urgent && distance(home, r) < 35 ** 2)
          ? threats.find((enemy) => canFire(f, r, enemy, true))
          : undefined
      if (!defend && !this.wave.has(r.id)) {
        f.stage(r)
        continue
      }
      if (r.own!.order.kind === 'attack' || (!defend && !f.idle(r))) continue
      const target = defend ?? targets.find((p) => distance(p, r) <= 14 ** 2 && canFire(f, r, p))
      if (target && distance(r, target) <= 14 ** 2 && canFire(f, r, target)) {
        f.issue(r, 'order:attack', { target: target.id })
        continue
      }
      const scout =
        !targets.length && !target && tick > 9000 && f.visible(objective) ? search(f, r) : undefined
      const shared =
        !urgent && !target && !scout && this.lastLane
          ? columnTarget(f, r, targets, this.lastLane, this.wave)
          : undefined
      const at = columnAdvance(f, r, shared ?? target ?? scout ?? objective, targets)
      if (at && distance(r, at) > 1) {
        const mission = r.own!.status?.mission
        if (mission?.kind === 'advance' && distance(mission.target, at) < 5 ** 2) continue
        f.move(r, at, true)
      }
    }
    const flight = my.filter(
      (r) =>
        products[r.type]!.group === 'aircraft' &&
        f.ready(r) &&
        f.idle(r) &&
        r.own!.status?.ammo &&
        !assigned.has(r.id),
    )
    if (!flight.length) return
    // Count loaded, idle aircraft, not occupied pads. Intercept siege
    // weapons immediately, otherwise launch a full flight at one target.
    const cover = enemies.filter((e) => !e.combat?.disabled && tag(e.type, 'antiair'))
    const exposed = (p: Row) =>
      !p.combat?.shield && !p.combat?.c4 && !cover.some((e) => distance(e, p) < 12 ** 2)
    // Captured oil derricks are minor sites for the army but cost-effective air targets.
    const industry = enemies
      .filter(
        (p) =>
          (f.profile[p.type]!.refinery || f.profile[p.type]!.factory || products[p.type]!.income) &&
          exposed(p),
      )
      .sort((a, b) => a.hp - b.hp || distance(a, home) - distance(b, home))
    // With no ground approach a lone anti-air emplacement can otherwise
    // hold off a whole airfield. Clear it as a wing before raiding industry.
    const wing = flight.slice(0, 4)
    const aim = (p: Row) => wing.every((r) => canFire(f, r, p))
    const strike =
      wing.length === 4 &&
      ([...industry, ...targets.filter(exposed)].find(aim) ??
        (!land &&
          cover.find(
            (e) =>
              building(products[e.type]!) &&
              !e.combat?.shield &&
              aim(e) &&
              !cover.some((other) => other !== e && distance(other, e) < 12 ** 2),
          )))
    for (const [i, r] of flight.entries()) {
      const fleetTarget =
        f.siegeFleet.find((e) => canFire(f, r, e)) ??
        (!land &&
          (enemies.find((e) => tag(e.type, 'artillery') && products[e.type]!.marine) ??
            targets.find((e) => products[e.type]!.producers.includes('naval'))))
      const launcher = enemies.find(
        (e) =>
          tag(e.type, 'artillery') &&
          (tag(e.type, 'manual-fire') || (e.type === 'sref' && exposed(e))) &&
          distance(e, home) < 40 ** 2 &&
          canFire(f, r, e),
      )
      const sortie = allies && h.pads >= 4 && (land || industry.length > 0 || !!strike)
      const target = launcher || fleetTarget || (sortie ? i < 4 && strike : threats[0] || targets[0])
      if (sortie && !target) continue
      if (target && canFire(f, r, target)) f.issue(r, 'order:attack', { target: target.id })
      else if (tick % 300 === 0) f.move(r, objective, true)
    }
  }
}
