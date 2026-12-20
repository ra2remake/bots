import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { building, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'
import type { Briefing } from '../bot.js'
import { distance, type Front, type TryEntry } from './front.js'
import {
  crush,
  loadCrews,
  defend,
  canFire,
  protectRefinery,
  holdLine,
  garrison,
  intercept,
  respond,
  rocketeers,
} from './defense.js'
import { rallyInfantry, heroes, reactors } from './missions.js'
import { expedition } from './islands.js'
import { fleet } from './fleet.js'
import { objectives, search, harass, protectMines } from './objectives.js'
import { RaidPlanner } from './raid.js'
import { abilities } from './abilities.js'
import { Recon } from './recon.js'
import { diversify } from './technology.js'
import { industry, produce } from './production.js'
import { site } from './construction.js'
import { aidAllies, service } from './service.js'
import { Expansion, divertMiners } from './expansion.js'

export class Campaign {
  private readonly raid = new RaidPlanner()
  private readonly expansion = new Expansion()
  private readonly recon = new Recon()
  private readonly yr: boolean
  private airUntil = 0
  private checkCoast = 0
  private nextWave = 0
  private readonly chasing = new Map<number, number>()
  private readonly wave = new Set<number>()
  private readonly waited = new Map<number, number>()
  private readonly attempts = new Map<
    number,
    { cell: number; goal: number; tick: number; tries: number }
  >()
  readonly assigned = new Set<number>()
  constructor(private readonly b: Briefing) {
    this.yr = Object.values(b.units).some((u) => u.tags.includes('tankbunker'))
  }
  save(): Json {
    return {
      raid: this.raid.save(),
      expansion: this.expansion.save(),
      recon: this.recon.save(),
      airUntil: this.airUntil,
      checkCoast: this.checkCoast,
      nextWave: this.nextWave,
      chasing: [...this.chasing],
      wave: [...this.wave],
      waited: [...this.waited],
      attempts: [...this.attempts].map(([id, a]) => [id, a.cell, a.goal, a.tick, a.tries]),
    }
  }
  restore(raw: Json) {
    check(record(raw) && Array.isArray(raw.wave) && raw.recon !== undefined, 'INVALID_CAMPAIGN')
    this.recon.restore(raw.recon)
    if (raw.expansion !== undefined) this.expansion.restore(raw.expansion)
    if (raw.raid !== undefined) this.raid.restore(raw.raid, this.b)
    this.airUntil = integer(raw.airUntil, 'airUntil')
    this.checkCoast = integer(raw.checkCoast ?? 0, 'checkCoast')
    this.nextWave = integer(raw.nextWave, 'nextWave')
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
  step(f: Front, oil: boolean, rescue: boolean, bridge: Row | undefined, repair: boolean) {
    const { h, tick, my, enemies, units, tag, products, send, queue } = f
    if (bridge) f.assigned.add(bridge.id)
    if (
      f.siegeFleet.length ||
      enemies.some(
        (r) =>
          r.combat?.missile ||
          (units[r.type]!.movement === 'air' && !tag(r.type, 'recon-plane') && f.armed(r)),
      )
    )
      this.airUntil = tick + 2400
    const targets = objectives(f)
    const holdVehicles =
      this.yr &&
      ((h.faction === 'allies' && tick < 12000 && f.count('tank') < 4) ||
        (h.faction === 'soviet' && f.land && f.count('tank') < 6))
    const ferry = !rescue && expedition(f)
    const request = rescue ? {} : this.raid.step(f, holdVehicles)
    service(f, rescue)
    if (!rescue) {
      industry(f)
      diversify(f)
    }
    if (tick >= 1800 || f.count('yard') || f.count('mcv') > 1) this.expansion.recover(f)
    if (!oil && !rescue && f.count('yard')) this.expansion.step(f)
    const tryEntry = this.entryLimiter(f)
    if (!rescue) reactors(f, tryEntry)
    this.recon.step(f, oil, repair, rescue, tryEntry)
    if (!rescue)
      produce(f, this.yr, oil, this.airUntil > tick, request, ferry, (type) => {
        if (tick < this.checkCoast) return false
        if (site(f, type, true)) return true
        this.checkCoast = tick + 600
        return false
      })
    for (const type of queue.values()) send('build:queue', { type })
    aidAllies(f)
    protectRefinery(f)
    divertMiners(f)
    for (const r of my) {
      const d = products[r.type]!,
        state = r.own!.status
      if (!rescue && d.repairable && !state?.repairing && r.hp * 4 < r.maxHp * 3 && h.credits > 300)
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
    crush(f)
    heroes(f, targets)
    intercept(f)
    respond(f, this.chasing)
    loadCrews(f, tryEntry)
    if (h.faction === 'allies') garrison(f)
    defend(f)
    const landing = abilities(f)
    fleet(f, targets)
    rocketeers(f)
    protectMines(f)
    if (
      !this.yr ||
      h.faction === 'yuri' ||
      (h.faction === 'soviet' && f.count('tank') >= (tick < 14000 ? 7 : 6))
    )
      harass(f, this.wave)
    this.march(f, targets)
    // Do not recall a Chronosphere party to muster at the home yard.
    if (landing) for (const id of landing) this.wave.add(id)
    this.assigned.clear()
    for (const id of f.assigned) this.assigned.add(id)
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
    const urgent =
      groundThreats.length >= 3 || groundThreats.some((r) => f.intruder(r) || distance(r, home) < 9 ** 2)
    const score = (r: Row) => (Math.max(100, units[r.type]!.cost) * r.hp) / r.maxHp
    const defense = enemies
      .filter((r) => f.armed(r) && distance(r, objective) < 18 ** 2)
      .reduce((sum, r) => sum + score(r), 0)
    const available = force.filter(
      (r) =>
        !assigned.has(r.id) &&
        (!land ? units[r.type]!.movement === 'air' || products[r.type]!.group === 'naval' : true),
    )
    const muster = this.yr && (allies || soviet) && land && !!f.count('yard')
    // Count a fresh, local fighting group. A scout car, an empty Fortress, and
    // survivors of a previous wave cannot launch the next pair of Grizzlies.
    if (muster) for (const r of armor) if (urgent && f.near(r)) this.wave.delete(r.id)
    const largeGroup =
      available.filter((r) => tag(r.type, 'tank') && !this.wave.has(r.id) && distance(r, home) <= 28 ** 2)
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
        (tag(r.type, 'tank') ||
          tag(r.type, 'artillery') ||
          (tag(r.type, 'open') && (r.combat?.passengers ?? 0) >= 2)),
    )
    const strength = reserve.reduce((sum, r) => sum + score(r), 0)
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
      !f.count('yard') ||
      (!!targets.length && !enemies.some((r) => f.armed(r) && !tag(r.type, 'worker')) && tick > 14000)
    const broke = tick > 16000 && !h.queues.vehicle.length && h.credits < 300
    const rhinos = line.filter((r) => tag(r.type, 'tank')).length
    const ready = allies
      ? line.length >= (line.some((r) => tag(r.type, 'open')) ? 4 : 5)
      : rhinos >= (style === 'vanguard' ? 4 : 5)
    const researching = h.queues.structure.some((job) => f.provides(job.type, 'tech'))
    const waitForTech =
      this.yr &&
      land &&
      tick < 20000 &&
      !f.has('tech') &&
      (h.faction === 'yuri' || (allies && researching))
    const attack = muster
      ? (!waitForTech &&
          ready &&
          ((soviet && rhinos >= 5) || strength > defense * Math.max(1.1, ratio) || line.length >= 10)) ||
        (tick > 24000 && (finish || broke) && (line.length >= 3 || !f.has('factory')))
      : (!waitForTech && advantage) || finish || broke || (tick > 24000 && strength > 2000)
    const alive = new Set(my.map((r) => r.id))
    for (const id of this.wave) if (!alive.has(id)) this.wave.delete(id)
    for (const [id, start] of this.waited)
      if (!alive.has(id) || tick - start >= 600) this.waited.delete(id)
    if (
      tick >= this.nextWave &&
      attack &&
      !urgent &&
      (!muster || !groundThreats.length || line.length >= 8)
    ) {
      this.nextWave = tick + 600
      let hold = allies && !finish && land ? 3 : 0
      for (const r of reserve) {
        if (muster && allies && (tag(r.type, 'basic') || tag(r.type, 'sentry'))) continue
        if (hold && tag(r.type, 'basic') && f.near(r)) {
          hold--
          continue
        }
        this.wave.add(r.id)
        if (muster && line.includes(r)) {
          const at = f.approach(r, objective, 6)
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
            distance(r, objective) > 14 ** 2,
        )
        .sort((a, b) => distance(a, objective) - distance(b, objective))
      if (column.length >= 4) {
        const middle = column[Math.floor(column.length / 2)]!
        for (const r of column) {
          if (
            distance(r, home) <= 28 ** 2 ||
            distance(r, middle) < 14 ** 2 ||
            distance(r, objective) >= distance(middle, objective) ||
            column.some((u) => u !== r && distance(u, r) <= 8 ** 2) ||
            enemies.some((e) => f.armed(e) && distance(e, r) < 14 ** 2)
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
        muster &&
        !this.wave.has(r.id) &&
        units[r.type]!.movement !== 'air' &&
        (allies || (tag(r.type, 'tank') && !threats.length))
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
      const target = defend ?? targets.find((p) => distance(p, r) <= 14 ** 2)
      if (target && distance(r, target) <= 14 ** 2 && canFire(f, r, target)) {
        f.issue(r, 'order:attack', { target: target.id })
        continue
      }
      const scout =
        !targets.length && !target && tick > 9000 && f.visible(objective) ? search(f, r) : undefined
      let at = f.approach(r, target ?? scout ?? objective, 6)
      // A crowded exit or a sealed objective can exhaust all route retries.
      // Move to open ground on the way instead of repeating the same long order.
      if (
        at &&
        r.own?.status?.pathBlocked &&
        products[r.type]!.group === 'vehicle' &&
        distance(r, at) > 8 ** 2
      ) {
        const goal = at
        const flank = [...ring(r, 1, 1, 6)]
          .filter(
            (p) =>
              distance(p, goal) < distance(r, goal) &&
              !f.blocked().has(p.y * f.b.width + p.x) &&
              f.connected(units[r.type]!.movement, r, p),
          )
          .sort((a, b) => distance(a, goal) - distance(b, goal))[0]
        if (flank) {
          f.blocked().add(flank.y * f.b.width + flank.x)
          at = flank
        }
      }
      if (at && distance(r, at) > 1) {
        const mission = r.own!.status?.mission
        if (mission?.kind === 'advance' && distance(mission.target, at) < 5 ** 2) continue
        f.move(r, at, true)
      }
    }
    for (const r of my) {
      if (products[r.type]!.group !== 'aircraft' || !f.ready(r) || !f.idle(r) || !r.own!.status?.ammo)
        continue
      const fleetTarget =
        f.siegeFleet.find((e) => canFire(f, r, e)) ??
        (!land &&
          (enemies.find((e) => tag(e.type, 'artillery') && products[e.type]!.marine) ??
            targets.find((e) => products[e.type]!.producers.includes('naval'))))
      const launcher = enemies.find(
        (e) =>
          tag(e.type, 'artillery') &&
          tag(e.type, 'manual-fire') &&
          distance(e, home) < 40 ** 2 &&
          canFire(f, r, e),
      )
      const sortie = land && allies
      const exposed =
        sortie &&
        h.aircraft >= 3 &&
        targets.find((p) => !enemies.some((e) => tag(e.type, 'antiair') && distance(e, p) < 15 ** 2))
      const target = launcher || fleetTarget || (sortie ? exposed : threats[0] || targets[0])
      if (sortie && !target) continue
      if (target && canFire(f, r, target)) f.issue(r, 'order:attack', { target: target.id })
      else if (tick % 300 === 0) f.move(r, objective, true)
    }
  }
}
