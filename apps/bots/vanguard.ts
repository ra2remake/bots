import { building, CELL, partners, staticRegions } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row, Info } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record } from '@ra2remake/engine/packages/contracts/data.js'
import type { Json } from '@ra2remake/engine/packages/contracts/data.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import { Bot } from '../bot.js'
import { airReach, validMatchup } from './front.js'
import type { BotSeat, Briefing } from '../bot.js'

// Work exclusively from this seat's contacts. Expanded foundations are
// inserted in observation order so distant enemies can be culled without
// changing a tie or how reservations affect the next friendly attacker.
function nearbyTargets(b: Briefing, enemies: Row[], force: readonly Row[]) {
  const size = 8
  const targets = enemies
    .filter((r) => !r.combat?.shield && !r.combat?.phasing)
    .map((target) => {
      const t = b.products[target.type]!,
        v = b.units[target.type]!
      const air =
        !!target.combat?.landing ||
        target.combat?.lifted ||
        (v.movement === 'air' && !target.combat?.parked)
      const armed = v.weapons.length && !target.combat?.disabled && !v.tags.includes('miner')
      const priority = armed
        ? 100
        : t.provides.includes('barracks')
          ? 55
          : t.provides.includes('factory')
            ? 50
            : v.tags.includes('yard')
              ? 45
              : 25
      const raid = t.power > 0 ? 200 : v.tags.includes('antiair') ? 160 : priority
      return {
        target,
        t,
        v,
        air,
        priority,
        raid,
        injury: 35 * (1 - target.hp / target.maxHp),
        right: target.x + t.width - 1,
        bottom: target.y + t.height - 1,
      }
    })
  if (targets.length * force.length < 16384) return (_r: Row) => targets
  const columns = Math.ceil(b.width / size)
  // A portable rifle need not scan the extra ring used by long-range
  // artillery. Build each range only if the army actually uses it.
  function index(radius: number) {
    // Only sectors containing our units will be queried. Append to those
    // sectors in the original target order so ties still select the same row.
    const bins: (typeof targets | undefined)[] = Array(columns * Math.ceil(b.tiles.length / size))
    for (const r of force) bins[Math.floor(r.y / size) * columns + Math.floor(r.x / size)] ??= []
    for (const item of targets) {
      const left = Math.max(0, Math.floor((item.target.x - radius) / size))
      const right = Math.min(columns - 1, Math.floor((item.right + radius) / size))
      const top = Math.max(0, Math.floor((item.target.y - radius) / size))
      const bottom = Math.floor((item.bottom + radius) / size)
      for (let y = top; y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          const key = y * columns + x
          bins[key]?.push(item)
        }
    }
    return bins
  }
  let short: ReturnType<typeof index> | undefined, long: ReturnType<typeof index> | undefined
  return (r: Row, range: number) => {
    const bins = range <= 12 ? (short ??= index(12)) : (long ??= index(20))
    return bins[Math.floor(r.y / size) * columns + Math.floor(r.x / size)] ?? []
  }
}

// Keep the generalist's logistics, bridge repair, exploration and recovery.
// Its orders are proposals: only the final decision for each unit is sent.
export class Vanguard {
  private readonly proposals: PlayerIntent[] = []
  protected readonly support: Bot
  protected get style(): 'vanguard' | 'adaptive' | 'marshal' {
    return 'vanguard'
  }
  protected readonly routes
  protected last = -1
  protected airAlert = -1
  constructor(
    protected readonly seat: BotSeat,
    protected readonly b: Briefing,
    readonly cadence = 15,
  ) {
    this.routes = staticRegions(b.tiles, b.terrain, b.levels, b.diagonal, b.underDeck)
    this.support = new Bot(
      {
        output: seat.output,
        input: { submit: (order) => this.proposals.push(order) },
      },
      b,
      cadence,
      this.style,
    )
  }
  save(): Json {
    return { last: this.last, airAlert: this.airAlert, support: this.support.save() }
  }
  restore(data: Json) {
    check(record(data) && data.support !== undefined, 'INVALID_VANGUARD_MEMORY')
    this.support.restore(data.support)
    this.last = integer(data.last, 'last', -1)
    this.airAlert = integer(data.airAlert, 'airAlert', -1, this.last + 1500)
  }
  step(tick: number): void {
    if (tick % this.cadence || tick === this.last) return
    this.last = tick
    const { rows, info } = this.seat.output.query()
    const h = info.economy
    if (!h || info.outcome || h.eliminated) return
    this.support.step(tick)
    const { units, products, teams, starts } = this.b
    const my = rows.filter((r) => r.own)
    const enemies = rows.filter(
      (r) => r.owner && !partners(teams, info.player, r.owner) && !units[r.type]!.tags.includes('wall'),
    )
    if (this.support.campaign) {
      const assigned = this.support.campaign.assigned
      const managed = this.focus(
        my.filter((r) => !assigned.has(r.id)),
        enemies,
        h.bridgeDamage,
      )
      for (const order of this.proposals)
        if (!managed.has(Number(order.payload.entity))) this.submit(order)
      this.proposals.length = 0
      return
    }
    const has = (tag: string) => my.some((r) => products[r.type]!.provides.includes(tag))
    const tagged = (id: string, tag: string) => units[id]!.tags.includes(tag)
    const count = (tag: string) => my.filter((r) => tagged(r.type, tag)).length
    if (enemies.some((r) => units[r.type]!.movement === 'air')) this.airAlert = tick + 1500

    const queue = new Map<string, string>()
    // A concentrated first wave can overwhelm a sentry. Avoid feeding the
    // first few recruits into it individually. Break formation to defend.
    const rally =
      tick < 2200 &&
      !enemies.length &&
      count('basic') < (h.faction === 'soviet' ? 17 : 9) &&
      has('barracks') &&
      h.credits > 1000
    const bombers = my.filter((r) => tagged(r.type, 'bomber'))
    const stageBombers =
      bombers.length > 0 &&
      bombers.length < 4 &&
      has('factory') &&
      tick < 20000 &&
      (h.credits > 500 || h.queues.vehicle.length > 0)
    const managed = this.focus(my, enemies)
    this.sweep?.(tick, info, my, enemies, managed)
    // Fly together through overlapping anti-air batteries.
    if (stageBombers) for (const r of bombers) if (r.own!.order.kind === 'idle') managed.add(r.id)
    for (const order of this.proposals) {
      if (order.type === 'build:queue') {
        const id = String(order.payload.type)
        queue.set(products[id]!.group, id)
      } else if (
        rally &&
        order.type === 'order:advance' &&
        my.some((r) => r.id === order.payload.entity && tagged(r.type, 'basic'))
      )
        continue
      else if (!managed.has(Number(order.payload.entity))) this.submit(order)
    }
    this.proposals.length = 0
    const home = my.find((r) => tagged(r.type, 'yard')) ?? starts[info.player - 1]
    const reachable = this.routes('foot')
    const land =
      home &&
      starts.some(
        (p, i) =>
          !partners(teams, info.player, i + 1) &&
          !h.eliminatedPlayers.includes(i + 1) &&
          reachable(home, p),
      )
    const available = h.available.filter(
      (id) => !products[id]!.faction || products[id]!.faction === h.faction,
    )
    const barracks = available.find((id) => products[id]!.provides.includes('barracks'))
    // Start training while the refinery is under construction. Leave enough
    // cash to finish it even if the map has no immediately capturable oil.
    const structure = queue.get('structure')
    if (
      land &&
      barracks &&
      !has('barracks') &&
      structure &&
      products[structure]!.provides.includes('proc') &&
      h.credits >= 3500
    )
      queue.set('structure', barracks)
    // Commission the factory during the refinery's free miner rollout.
    // Once it leaves the ramp the normal miner replacement logic takes over.
    const factory = available.find((id) => products[id]!.provides.includes('factory'))
    if (
      land &&
      factory &&
      has('proc') &&
      !has('factory') &&
      structure &&
      products[structure]!.provides.includes('proc') &&
      !h.harvested &&
      h.credits >= 3000
    )
      queue.set('structure', factory)
    if (
      land &&
      !h.queues.defense.length &&
      enemies.some((r) => tagged(r.type, 'basic')) &&
      count('guard') < 2 &&
      h.credits > 1100
    ) {
      const guard = available.find((id) => tagged(id, 'guard') && units[id]!.cost <= 500)
      if (guard) queue.set('defense', guard)
    }
    const economy = h.fundsPerPeriod || (has('proc') && (count('miner') || count('slave-mine')))
    if (land && (economy || h.credits > 3000) && !h.queues.infantry.length) {
      const basic = available.find((id) => tagged(id, 'basic'))
      const proposed = queue.get('infantry')
      if (basic && !(proposed && tagged(proposed, 'engineer'))) {
        const troops = count('basic')
        const air = available.find((id) => products[id]!.group === 'infantry' && tagged(id, 'antiair'))
        const wantAA = this.airAlert > tick && count('antiair') < 4
        if (air && wantAA) queue.set('infantry', air)
        else if (troops < (units[basic]!.cost <= 100 ? 28 : 18) && h.credits >= (troops < 10 ? 100 : 350))
          queue.set('infantry', basic)
      }
    }
    // A large infantry screen must not consume the armour quota. Keep
    // producing independently of infantry while preserving miner recovery.
    const vehicle = queue.get('vehicle')
    if (
      land &&
      economy &&
      !h.queues.vehicle.length &&
      h.credits >= 300 &&
      (!vehicle || !tagged(vehicle, 'miner'))
    ) {
      const choices = available.filter((id) => products[id]!.group === 'vehicle')
      const pick = (tag: string) => choices.find((id) => tagged(id, tag))
      const armour = my.filter((r) => products[r.type]!.group === 'vehicle' && !tagged(r.type, 'miner'))
      const gunner = pick('antiair')
      const siege = pick('artillery')
      const screen =
        gunner && (this.airAlert > tick || tagged(gunner, 'crusher') || units[gunner]!.weapons.length > 1)
      const tank = pick('tank')
      if (screen && !armour.some((r) => r.type === gunner)) queue.set('vehicle', gunner)
      else if (siege && count('artillery') < Math.ceil(armour.length / 4)) queue.set('vehicle', siege)
      else if (tank && armour.length < 12) queue.set('vehicle', tank)
    }
    this.adjust?.(tick, queue, h, my, enemies, !!land)
    for (const type of queue.values())
      if (!h.locked[type]) this.submit({ type: 'build:queue', payload: { type } })
  }

  protected sweep?(tick: number, info: Info, my: Row[], enemies: Row[], managed: Set<number>): void
  protected adjust?(
    tick: number,
    queue: Map<string, string>,
    h: NonNullable<Info['economy']>,
    my: Row[],
    enemies: Row[],
    land: boolean,
  ): void

  protected submit(order: PlayerIntent) {
    this.seat.input.submit(order)
  }
  protected focus(my: Row[], enemies: Row[], bridgeDamage?: Readonly<Record<number, number>>) {
    const { units, products, guns, weapons } = this.b
    const managed = new Set<number>()
    const reserved = new Map<number, number>()
    const near = nearbyTargets(this.b, enemies, my)
    for (const r of my) {
      const d = products[r.type]!,
        u = units[r.type]!,
        state = r.own!,
        mission = state.status?.mission
      if (
        building(d) ||
        !u.weapons.length ||
        u.tags.includes('miner') ||
        mission?.kind === 'exit' ||
        mission?.kind === 'rearm' ||
        r.combat?.lifted ||
        r.combat?.disabled ||
        d.group === 'naval' ||
        d.group === 'aircraft'
      )
        continue
      const gi =
        !r.combat?.controlled && !!d.alternate && (u.tags.includes('basic') || u.tags.includes('sentry'))
      const deployed = r.combat?.deployed
      const primary = gi ? d.alternate : (u.weapons[state.stage] ?? u.weapons[0]!)
      let best: Row | undefined,
        score = -Infinity,
        damage = 0,
        inRange = false
      const magnet = u.tags.includes('magnet')
      const anti = weapons[primary]?.air ? primary : (d.antiAir[0] ?? d.secondary)
      const rangeOf = (id: string | undefined) => (id ? (guns[id]?.range ?? 0) / CELL : 0)
      const reach = Math.min(
        20,
        Math.max(12, rangeOf(primary), rangeOf(anti), magnet ? rangeOf(d.secondary) : 0),
      )
      for (const item of near(r, reach)) {
        const { target, t, v, air } = item
        if (!validMatchup(this.b, r, target, bridgeDamage)) continue
        if (d.waterTarget === 'surface' && v.tags.includes('submerged') && !target.combat?.surfaced)
          continue
        const dx = Math.max(0, target.x - r.x, r.x - item.right)
        const dy = Math.max(0, target.y - r.y, r.y - item.bottom)
        const squared = dx * dx + dy * dy
        if (squared > reach * reach) continue
        const distance = Math.sqrt(squared)
        const id = air ? anti : magnet && building(t) ? d.secondary : primary
        if (!id || !(air ? weapons[id]?.air : weapons[id]?.ground)) continue
        const gun = guns[id]!,
          meta = weapons[id]!
        if (air && !airReach(this.b, r, target, gun.range)) continue
        if (
          gun.mode === 'control' &&
          (this.support.campaign?.controlPaused(target.id, this.last) ||
            r.combat?.controlled ||
            target.combat?.controlled ||
            (v.immune &&
              !(meta.effect === 'psi-building' && building(t) && !v.tags.includes('psi-immune'))))
        )
          continue
        const range = gun.range / CELL
        // A damaged Mastermind cannot afford to leave the column for a
        // stray rifleman outside its control radius.
        if (r.type === 'mind' && r.hp * 2 < r.maxHp && t.group === 'infantry' && distance > range)
          continue
        // A sentry can use its deployed launcher only after the aircraft
        // enters range. It cannot chase a plane with the portable rifle.
        if (gi && air && distance > range && !weapons[u.weapons[0]!]?.air) continue
        const hit = (gun.damage * (gun.verses[v.armor] ?? 0) * meta.burst) / 100
        if (!hit || distance * CELL < meta.minimum || distance > Math.max(12, range)) continue
        if (!air && this.support.campaign && !this.support.roads.pursue(r, target, id)) continue
        const priority =
          v.tags.includes('engineer') || v.tags.includes('spy')
            ? 190
            : v.tags.includes('artillery') && d.group === 'vehicle'
              ? 155
              : u.movement === 'air'
                ? item.raid
                : item.priority
        const value =
          priority +
          (distance <= range ? 75 : 0) -
          distance * 4 +
          item.injury +
          Math.min(40, hit * 2) -
          ((reserved.get(target.id) ?? 0) >= target.hp ? 80 : 0)
        if (value > score) {
          score = value
          best = target
          damage = hit
          inRange = distance <= range
        }
      }
      const send = (type: string, payload: PlayerIntent['payload']) =>
        this.submit({ type, payload: { entity: r.id, ...payload } })
      // Losing a target is not a move order. Hold until reassigned.
      if (gi && deployed && !inRange) continue
      if (gi && !deployed && inRange) {
        managed.add(r.id)
        send('order:deploy', { deployed: true })
      } else if (best) {
        managed.add(r.id)
        // An armoured vehicle can drive through exposed infantry.
        if (
          u.tags.includes('crusher') &&
          products[best.type]!.group === 'infantry' &&
          !units[best.type]!.tags.includes('uncrushable') &&
          units[best.type]!.movement !== 'air' &&
          !best.combat?.landing &&
          !best.combat?.shield &&
          (best.x - r.x) ** 2 + (best.y - r.y) ** 2 <=
            (r.hp > 250 ? 6 : best.combat?.deployed ? 2 : 3) ** 2
        ) {
          if (mission?.kind !== 'escort' || mission.target !== best.id)
            send('order:follow', { target: best.id })
          continue
        }
        if (inRange && state.readyAt <= this.last + this.cadence)
          reserved.set(best.id, (reserved.get(best.id) ?? 0) + damage)
        // Against buildings a drain beam disables instead of destroying.
        // Fire the primary laser at the visible foundation to finish it.
        if (building(products[best.type]!) && weapons[d.secondary]?.effect === 'drain') {
          const { x, y } = best
          if (
            state.order.kind !== 'bombard' ||
            state.order.destination.x !== x ||
            state.order.destination.y !== y
          )
            send('order:bombard', { x, y })
        } else if (state.order.kind !== 'attack' || state.order.target !== best.id) {
          if (u.tags.includes('tether')) this.support.campaign?.recordControl(best.id, this.last)
          send('order:attack', { target: best.id })
        }
      } else if (state.order.kind === 'bombard') {
        managed.add(r.id)
        send('order:stop', {})
      }
    }
    return managed
  }
}
