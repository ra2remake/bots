import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { building } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'
import type { Briefing } from '../bot.js'
import { distance, type Front } from './front.js'
import { loadCrews, defend, canFire, protectRefinery } from './defense.js'
import { fleet } from './fleet.js'
import { objectives, search, harass, protectMines } from './objectives.js'
import { RaidPlanner } from './raid.js'
import { abilities } from './abilities.js'
import { Recon } from './recon.js'
import { produce } from './production.js'

export class Campaign {
  private readonly raid = new RaidPlanner()
  private readonly recon = new Recon()
  private readonly yr: boolean
  private airUntil = 0
  private nextWave = 0
  private readonly wave = new Set<number>()
  readonly assigned = new Set<number>()
  constructor(private readonly b: Briefing) {
    this.yr = Object.values(b.units).some((u) => u.tags.includes('tankbunker'))
  }
  save(): Json {
    return {
      raid: this.raid.save(),
      recon: this.recon.save(),
      airUntil: this.airUntil,
      nextWave: this.nextWave,
      wave: [...this.wave],
    }
  }
  restore(raw: Json) {
    check(record(raw) && Array.isArray(raw.wave) && raw.recon !== undefined, 'INVALID_CAMPAIGN')
    this.recon.restore(raw.recon)
    if (raw.raid !== undefined) this.raid.restore(raw.raid, this.b)
    this.airUntil = integer(raw.airUntil, 'airUntil')
    this.nextWave = integer(raw.nextWave, 'nextWave')
    this.wave.clear()
    for (const id of raw.wave) this.wave.add(integer(id, 'wave', 1))
  }
  step(f: Front, oil: boolean, rescue: boolean, bridge: Row | undefined, repair: boolean) {
    const { h, tick, my, enemies, units, tag, products, send, queue } = f
    if (bridge) f.assigned.add(bridge.id)
    if (
      enemies.some((r) => units[r.type]!.movement === 'air' && !tag(r.type, 'recon-plane') && f.armed(r))
    )
      this.airUntil = tick + 2400
    const targets = objectives(f)
    const request = rescue ? {} : this.raid.step(f)
    this.recon.step(f, oil, repair, rescue)
    if (!rescue) produce(f, this.yr, oil, this.airUntil > tick, request)
    for (const type of queue.values()) send('build:queue', { type })
    protectRefinery(f)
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
    loadCrews(f)
    defend(f)
    abilities(f)
    fleet(f, targets)
    protectMines(f)
    harass(f, this.wave)
    this.march(f, targets)
    this.assigned.clear()
    for (const id of f.assigned) this.assigned.add(id)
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
    const urgent = threats.length >= 3 || threats.some((r) => f.intruder(r) || distance(r, home) < 9 ** 2)
    const score = (r: Row) => (Math.max(100, units[r.type]!.cost) * r.hp) / r.maxHp
    const defense = enemies
      .filter((r) => f.armed(r) && distance(r, objective) < 18 ** 2)
      .reduce((sum, r) => sum + score(r), 0)
    const available = force.filter(
      (r) =>
        !assigned.has(r.id) &&
        (!land ? units[r.type]!.movement === 'air' || products[r.type]!.group === 'naval' : true),
    )
    const strength = available.reduce((sum, r) => sum + score(r), 0)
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
    const attack = advantage || finish || broke || (tick > 24000 && strength > 2000)
    const alive = new Set(my.map((r) => r.id))
    for (const id of this.wave) if (!alive.has(id)) this.wave.delete(id)
    if (tick >= this.nextWave && attack && !urgent) {
      this.nextWave = tick + 600
      let hold = allies && !finish && land ? 3 : 0
      for (const r of available) {
        if (hold && tag(r.type, 'basic') && f.near(r)) {
          hold--
          continue
        }
        this.wave.add(r.id)
      }
    }

    for (const r of force) {
      if (assigned.has(r.id) || r.combat?.deployed) continue
      const defend =
        threats.length > 0 && (!this.wave.has(r.id) || (urgent && distance(home, r) < 35 ** 2))
      if (!defend && !this.wave.has(r.id)) continue
      if (r.own!.order.kind === 'attack' || (!defend && !f.idle(r))) continue
      const target = defend ? threats[0] : targets.find((p) => distance(p, r) <= 14 ** 2)
      if (target && distance(r, target) <= 14 ** 2 && canFire(f, r, target)) {
        f.send('order:attack', { entity: r.id, target: target.id })
        continue
      }
      const scout =
        !targets.length && !target && tick > 9000 && f.visible(objective) ? search(f, r) : undefined
      const at = f.approach(r, target ?? scout ?? objective, 6)
      if (at && distance(r, at) > 1) {
        const mission = r.own!.status?.mission
        if (mission?.kind === 'advance' && distance(mission.target, at) < 5) continue
        f.send('order:advance', { entity: r.id, x: at.x, y: at.y })
      }
    }
    for (const r of my) {
      if (products[r.type]!.group !== 'aircraft' || !f.ready(r) || !f.idle(r) || !r.own!.status?.ammo)
        continue
      const fleetTarget =
        !land &&
        (enemies.find((e) => tag(e.type, 'artillery') && products[e.type]!.marine) ??
          targets.find((e) => products[e.type]!.producers.includes('naval')))
      const target = fleetTarget || threats[0] || targets[0]
      if (target && canFire(f, r, target)) f.issue(r, 'order:attack', { target: target.id })
      else if (tick % 300 === 0) f.move(r, objective, true)
    }
  }
}
