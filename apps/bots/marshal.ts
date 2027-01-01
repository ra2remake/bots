import { check, integer, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import { building, CELL, partners, staticRegions } from '@ra2remake/engine/modules/tactics/api.js'
import type { Lane, Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { Bot } from '../bot.js'
import { sectorCandidates, validMatchup } from './front.js'
import type { BotSeat, Briefing } from '../bot.js'

const distance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

// Use the same survey, placement, rescue, engineer and endgame routines as
// Bot. Review its proposals before submitting anything to the real seat.
export class Marshal {
  private readonly staff: Bot
  private readonly proposals: PlayerIntent[] = []
  private readonly regions
  private last = -1
  private airborneUntil = -1
  private marchUntil = -1
  private flakUntil = -1
  constructor(
    private readonly seat: BotSeat,
    private readonly b: Briefing,
    readonly cadence = 15,
  ) {
    this.staff = new Bot(
      { output: seat.output, input: { submit: (order) => this.proposals.push(order) } },
      b,
      cadence,
      'marshal',
    )
    this.regions = staticRegions(b.tiles, b.terrain, b.levels, b.diagonal, b.underDeck)
  }
  save(): Json {
    return [this.staff.save(), this.last, this.airborneUntil, this.marchUntil, this.flakUntil]
  }
  restore(data: Json) {
    check(Array.isArray(data) && data.length === 5, 'INVALID_MARSHAL_MEMORY')
    const [staff, last, air, march, flak] = data
    this.staff.restore(staff!)
    this.last = integer(last, 'last', -1)
    this.airborneUntil = integer(air, 'air', -1, this.last + 2400)
    this.flakUntil = integer(flak, 'flak', -1, this.last + 2400)
    this.marchUntil = integer(march, 'march', -1, this.last + 1500)
  }
  step(tick: number) {
    if (tick % this.cadence || tick === this.last) return
    this.last = tick
    const { rows, info } = this.seat.output.query(),
      h = info.economy
    if (!h || h.eliminated || info.outcome) return
    this.staff.step(tick)
    const proposed = this.proposals.splice(0)
    const { units, products, teams, starts } = this.b
    const my = rows.filter((r) => r.own)
    const tag = (id: string, k: string) => units[id]!.tags.includes(k)
    const count = (k: string) => my.filter((r) => tag(r.type, k)).length
    const has = (k: string) => my.some((r) => products[r.type]!.provides.includes(k))
    const home = my.find((r) => tag(r.type, 'yard')) ?? my[0]
    if (!home) return
    const enemy = rows.filter(
      (r) => r.owner && !partners(teams, info.player, r.owner) && !tag(r.type, 'wall'),
    )
    if (this.staff.campaign) {
      const handled = this.focus(
        my.filter(
          (r) =>
            units[r.type]!.weapons.length &&
            !building(products[r.type]!) &&
            !tag(r.type, 'miner') &&
            !this.staff.campaign!.assigned.has(r.id),
        ),
        enemy,
        h.bridgeDamage,
      )
      for (const order of proposed)
        if (!handled.has(Number(order.payload.entity))) this.seat.input.submit(order)
      return
    }
    const flying = (r: Row) => units[r.type]!.movement === 'air' && !r.combat?.parked
    if (enemy.some(flying)) this.airborneUntil = tick + 2400
    if (enemy.some((r) => tag(r.type, 'antiair'))) this.flakUntil = tick + 2400
    const threatened = enemy.some((r) => distance(r, home) < 400)
    const island = !starts.some(
      (p, i) =>
        !partners(teams, info.player, i + 1) &&
        !h.eliminatedPlayers.includes(i + 1) &&
        this.regions('foot')(home, p),
    )
    const queue = new Map<string, string>()
    const submit = (order: PlayerIntent) => this.seat.input.submit(order)
    const field = count('refinery')
    const workers =
      count('miner') -
      count('worker') +
      my.filter((r) => tag(r.type, 'slave-mine') && building(products[r.type]!)).length
    const available = h.available.filter(
      (id) => !products[id]!.faction || products[id]!.faction === h.faction,
    )
    const find = (lane: Lane, k: string) =>
      available.find(
        (id) => products[id]!.group === lane && (tag(id, k) || products[id]!.provides.includes(k)),
      )
    for (const p of proposed)
      if (p.type === 'build:queue') {
        const id = String(p.payload.type)
        queue.set(products[id]!.group, id)
      }
    const choose = (lane: Lane, id: string | undefined) => {
      if (id && !h.queues[lane].length && h.credits >= Math.min(200, h.prices[id] ?? units[id]!.cost))
        queue.set(lane, id)
    }
    const infantry = find('infantry', 'basic'),
      basic = count('basic')
    const barracks = find('structure', 'barracks')
    const refinery = find('structure', 'proc')
    // A newly completed refinery can still be waiting for its free harvester.
    // Put the first screen in training early and add capacity after first income.
    if (
      !field &&
      my.filter((r) => products[r.type]!.provides.includes('barracks')).length <
        (h.faction === 'allies' ? 1 : 2) &&
      !island &&
      h.credits >= 5500 &&
      refinery &&
      barracks &&
      !h.low
    )
      choose('structure', barracks)
    const opening = !field && !!refinery && h.credits > 3100
    if ((workers || opening || h.fundsPerPeriod) && !h.low) {
      const extra =
        field &&
        workers < 3 &&
        field < 3 &&
        (field === 1 || h.harvested > 0) &&
        !threatened &&
        h.credits > 2100
      if (extra && (!island || has('radar')) && h.supply - h.demand >= 50) choose('structure', refinery)
      if (
        (island || h.faction === 'soviet') &&
        has('factory') &&
        !has('radar') &&
        h.credits > 650 &&
        h.supply - h.demand >= 50
      )
        choose('structure', find('structure', 'radar'))
      // On islands preserve the budget for aircraft and ships. Keep the
      // engineer and both forms of miner available even before radar.
      if (island && !enemy.some((r) => !flying(r) && distance(r, home) < 400)) {
        for (const lane of ['vehicle', 'infantry', 'defense']) {
          const id = queue.get(lane)
          if (
            id &&
            (tag(id, 'basic') ||
              tag(id, 'tank') ||
              tag(id, 'artillery') ||
              (tag(id, 'guard') && !tag(id, 'antiair')))
          )
            queue.delete(lane)
        }
      }
      if (
        (island || (h.faction === 'allies' && this.flakUntil >= tick)) &&
        !threatened &&
        has('radar') &&
        !has('tech') &&
        h.credits > 850 &&
        h.supply - h.demand >= 100
      )
        choose('structure', find('structure', 'tech'))
      if (island && workers && h.faction === 'allies') {
        // Missile vehicles can follow airships past static air defenses.
        if (workers < 3 && field && h.fields.length && h.harvested && h.credits > 800)
          choose('vehicle', find('vehicle', 'miner'))
        else if (
          my.filter((r) => products[r.type]!.group === 'vehicle' && tag(r.type, 'antiair')).length < 5
        )
          choose('vehicle', find('vehicle', 'antiair'))
        if (has('tech')) {
          if (this.flakUntil >= tick) {
            queue.delete('aircraft')
            const id = queue.get('infantry')
            if (id && units[id]!.movement === 'air' && h.credits < 1000) queue.delete('infantry')
          }
          const storm = available.find(
            (id) => products[id]!.special === 'storm' && products[id]!.group === 'defense',
          )
          if (storm && h.supply >= h.demand + 100) choose('defense', storm)
          if (my.filter((r) => products[r.type]!.group === 'naval').length < 3)
            choose('naval', find('naval', 'artillery'))
        }
      }
      const recruit = queue.get('infantry')
      const aa = this.airborneUntil >= tick
      if ((!recruit || !tag(recruit, 'engineer')) && !island) {
        if (aa && count('antiair') < 3) choose('infantry', find('infantry', 'antiair'))
        else if (
          has('radar') &&
          h.faction === 'allies' &&
          this.flakUntil < tick &&
          h.credits > 450 &&
          my.filter(flying).length < 8
        )
          choose(
            'infantry',
            available.find(
              (id) =>
                products[id]!.group === 'infantry' &&
                units[id]!.movement === 'air' &&
                units[id]!.weapons.length,
            ),
          )
        else if (
          infantry &&
          basic < (units[infantry]!.cost <= 100 ? 28 : 19) &&
          (h.credits > (opening ? 2650 : 1300) || threatened)
        )
          choose('infantry', infantry)
      }
      if (!island && !aa && !threatened && h.credits < 3500) queue.delete('defense')
      if (has('factory') && !island && workers) {
        const miner = find('vehicle', 'miner')
        const grow =
          miner &&
          h.harvested > 0 &&
          !threatened &&
          field &&
          workers < 4 &&
          h.fields.length &&
          h.queues.structure[0]?.type !== refinery &&
          queue.get('structure') !== refinery
        if (grow && (workers < 3 || h.credits > 1200)) choose('vehicle', miner)
        else if (aa && count('antiair') < 3) choose('vehicle', find('vehicle', 'antiair'))
        else if (h.faction === 'allies' && has('tech') && count('artillery') < 4)
          choose('vehicle', find('vehicle', 'artillery'))
        else if (h.faction === 'yuri' && count('antiair') < 4)
          choose('vehicle', find('vehicle', 'antiair'))
        else if (h.faction === 'soviet' && has('radar') && count('artillery') < 2)
          choose('vehicle', find('vehicle', 'artillery'))
        else if (h.faction === 'soviet' && count('tank') < 8) choose('vehicle', find('vehicle', 'tank'))
      }
    }
    for (const type of queue.values()) submit({ type: 'build:queue', payload: { type } })
    const army = my.filter(
      (r) =>
        !building(products[r.type]!) &&
        units[r.type]!.weapons.length &&
        !tag(r.type, 'miner') &&
        !tag(r.type, 'engineer'),
    )
    if (
      army.length >= (h.faction === 'soviet' ? 19 : h.faction === 'yuri' ? 13 : 9) ||
      tick > 5200 ||
      island ||
      !count('yard')
    )
      this.marchUntil = tick + 1500
    const handled = this.focus(army, enemy)
    const sortie = army.filter(flying)
    const hold =
      island &&
      !threatened &&
      sortie.length < (h.faction === 'allies' ? 6 : 3) &&
      tick < 13000 &&
      workers &&
      has('factory')
    for (const p of proposed) {
      if (
        opening &&
        p.type === 'build:cancel' &&
        p.payload.lane === 'structure' &&
        h.queues.structure[0]?.type === barracks &&
        barracks &&
        h.queues.structure[0]!.work < products[barracks]!.time * 1000
      )
        continue
      if (p.type === 'build:queue' || handled.has(Number(p.payload.entity))) continue
      if (p.type === 'order:advance') {
        if (tick > this.marchUntil && !threatened) continue
        if (hold && sortie.some((r) => r.id === p.payload.entity)) continue
      }
      submit(p)
    }
  }
  // Prioritize targets already in range. Nearby units converge on exposed
  // defenses and wounded combatants without pursuing distant contacts.
  private focus(
    army: readonly Row[],
    enemy: readonly Row[],
    bridgeDamage?: Readonly<Record<number, number>>,
  ) {
    const { units, products, guns, weapons } = this.b
    const handled = new Set<number>()
    const candidates = sectorCandidates(products, enemy, (r) => r)
    for (const r of army) {
      const { order, status } = r.own!,
        d = products[r.type]!
      if (
        r.combat?.lifted ||
        r.combat?.phasing ||
        status?.mission?.kind === 'exit' ||
        d.group === 'aircraft' ||
        d.group === 'naval'
      )
        continue
      const primary = units[r.type]!.weapons[0]!
      const gun = guns[primary]
      if (!gun || gun.mode === 'control' || !weapons[primary]?.ground) continue
      const deploy =
        !r.combat?.controlled &&
        (units[r.type]!.tags.includes('basic') || units[r.type]!.tags.includes('sentry')) &&
        guns[d.alternate]
      const range = (deploy || gun).range / CELL
      let best: Row | undefined,
        score = Infinity,
        nearest = Infinity
      const reach = range + 3,
        minimum = weapons[primary]!.minimum / CELL
      for (const victim of candidates(r, reach)) {
        if (
          victim.combat?.shield ||
          victim.combat?.lifted ||
          victim.combat?.landing ||
          (units[victim.type]!.movement === 'air' && !victim.combat?.parked)
        )
          continue
        const box = products[victim.type]!
        const dx = Math.max(0, victim.x - r.x, r.x - victim.x - box.width + 1)
        const dy = Math.max(0, victim.y - r.y, r.y - victim.y - box.height + 1)
        const dist = dx * dx + dy * dy
        if (dist > reach ** 2 || dist < minimum ** 2) continue
        if (!validMatchup(this.b, r, victim, bridgeDamage)) continue
        if (this.staff.campaign && !this.staff.roads.pursue(r, victim, primary)) continue
        const target = units[victim.type]!
        if (d.waterTarget === 'surface' && target.tags.includes('submerged') && !victim.combat?.surfaced)
          continue
        if (!gun.verses[target.armor]) continue
        const value =
          (dist <= range ** 2 ? 0 : 80) +
          dist / 5 +
          (victim.hp * 10) / victim.maxHp +
          (target.tags.includes('artillery') && d.group === 'vehicle'
            ? -20
            : box.group === 'defense' && target.weapons.length
              ? -8
              : target.weapons.length
                ? 0
                : target.tags.includes('yard')
                  ? 12
                  : target.tags.includes('miner')
                    ? 14
                    : 35)
        if (value < score) {
          best = victim
          score = value
          nearest = dist
        }
      }
      const entity = r.id
      const inRange = nearest <= range ** 2
      if (deploy && r.combat?.deployed && !inRange) continue
      if (deploy && !r.combat?.deployed && inRange) {
        this.seat.input.submit({ type: 'order:deploy', payload: { entity, deployed: true } })
        handled.add(entity)
      } else if (best) {
        const tags = units[best.type]!.tags
        if (
          nearest <= 36 &&
          r.hp > 250 &&
          units[r.type]!.tags.includes('crusher') &&
          products[best.type]!.group === 'infantry' &&
          !tags.includes('uncrushable')
        ) {
          if (status?.mission?.kind !== 'escort' || status.mission.target !== best.id)
            this.seat.input.submit({ type: 'order:follow', payload: { entity, target: best.id } })
        } else if (order.kind !== 'attack' || order.target !== best.id)
          this.seat.input.submit({ type: 'order:attack', payload: { entity, target: best.id } })
        handled.add(entity)
      }
    }
    return handled
  }
}
