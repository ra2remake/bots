import { building, partners, ring, CELL } from '@ra2remake/engine/modules/tactics/api.js'
import type { Info, Lane, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import { Maneuvers } from './maneuvers.js'
import { sightIndex } from './front.js'
import { Vanguard } from './vanguard.js'

// Same seat, cadence and tactical controller as Vanguard. Reallocate its
// budget when routes are cut, income dries up or the opponent changes arms.
const distance = (a: Row, b: Row) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
const sectors = [1, 2, 3, 4, 5, 6].flatMap((n) => [...ring({ x: 0, y: 0 }, 1, 1, n)])
export class Adaptive extends Vanguard {
  protected override get style(): 'adaptive' {
    return 'adaptive'
  }
  private readonly tactics = new Maneuvers(this.b, this.routes)
  private readonly oilEconomy =
    !this.b.minerals.length && this.b.sites.some((s) => this.b.products[s.type]!.income)
  private reserveForCapture = this.oilEconomy
  private contact = 0
  private nextSweep = 0
  private sector = 0
  private income = 0
  private lastIncome = 0
  private lastSale = 0
  private flakUntil = 0
  override save(): Json {
    return {
      base: super.save(),
      ...(this.reserveForCapture ? { reserveForCapture: true } : {}),
      attempts: this.tactics.save(),
      contact: this.contact,
      nextSweep: this.nextSweep,
      sector: this.sector,
      income: this.income,
      lastIncome: this.lastIncome,
      lastSale: this.lastSale,
      flakUntil: this.flakUntil,
    }
  }
  override restore(data: Json) {
    check(record(data) && data.base !== undefined, 'INVALID_ADAPTIVE_MEMORY')
    super.restore(data.base)
    // Early v1 oil saves have the original spending policy. Keep it on
    // continuation so recorded checkpoints still agree with their live game.
    check(
      data.reserveForCapture === undefined || data.reserveForCapture === true,
      'INVALID_CAPTURE_POLICY',
    )
    this.reserveForCapture = data.reserveForCapture === true && this.oilEconomy
    this.tactics.restore(data.attempts ?? [])
    this.contact = integer(data.contact, 'contact')
    this.nextSweep = integer(data.nextSweep, 'nextSweep')
    this.sector = integer(data.sector, 'sector')
    this.income = integer(data.income, 'income')
    this.lastIncome = integer(data.lastIncome, 'lastIncome')
    this.lastSale = integer(data.lastSale, 'lastSale')
    this.flakUntil = integer(data.flakUntil, 'flakUntil')
  }
  protected override submit(order: PlayerIntent) {
    const action = this.tactics.resolve(order, this.last)
    if (action) this.seat.input.submit(action)
  }
  protected override focus(my: Row[], enemies: Row[]) {
    this.tactics.observe(this.seat.output.query().rows, this.last)
    if (this.support.campaign) return super.focus(my, enemies)
    const assigned = this.garrison(my)
    const managed = super.focus(
      my.filter((r) => !assigned.has(r.id)),
      enemies,
    )
    for (const id of assigned) managed.add(id)
    // A surviving armed miner can break a deployed infantry rush. Stay
    // close to the base, avoid sacrificing a loaded or badly damaged truck,
    // and return to harvesting immediately when the threatened lane clears.
    const b = this.b,
      yard = my.find((r) => b.units[r.type]!.tags.includes('yard'))
    if (!yard) return managed
    const rush = enemies.filter(
      (r) =>
        distance(yard, r) < 18 * 18 &&
        b.products[r.type]!.group === 'infantry' &&
        !r.combat?.shield &&
        b.units[r.type]!.movement !== 'air' &&
        !b.units[r.type]!.tags.includes('uncrushable'),
    )
    for (const miner of my) {
      const u = b.units[miner.type]!,
        status = miner.own!.status,
        mission = status?.mission
      if (
        !u.tags.includes('miner') ||
        u.tags.includes('slave-mine') ||
        !u.tags.includes('crusher') ||
        !u.weapons.length ||
        miner.combat?.lifted ||
        mission?.kind === 'exit'
      )
        continue
      const chasing = mission?.kind === 'escort'
      const target =
        !status?.cargo &&
        miner.hp * 3 > miner.maxHp &&
        rush
          .filter((r) => distance(miner, r) < 7 * 7)
          .sort((a, c) => distance(a, miner) - distance(c, miner))[0]
      if (target && (rush.length >= 3 || chasing)) {
        managed.add(miner.id)
        if (!chasing || mission.target !== target.id)
          this.submit({ type: 'order:follow', payload: { entity: miner.id, target: target.id } })
      } else if (chasing) {
        managed.add(miner.id)
        this.submit({ type: 'order:harvest', payload: { entity: miner.id } })
      }
    }
    return managed
  }
  private garrison(my: Row[]) {
    const { units, products } = this.b
    const assigned = new Set<number>()
    for (const shelter of my) {
      const def = products[shelter.type]!
      if (
        def.group !== 'defense' ||
        !def.occupants ||
        !units[shelter.type]!.tags.includes('open') ||
        units[shelter.type]!.tags.includes('tankbunker') ||
        shelter.hp * 3 < shelter.maxHp * 2 ||
        shelter.combat?.construction
      )
        continue
      let room = def.occupants - (shelter.own?.status?.used ?? shelter.combat?.passengers ?? 0)
      for (const soldier of my) {
        const m = soldier.own!.status?.mission
        if (m?.kind === 'enter' && m.target === shelter.id) {
          room -= products[soldier.type]!.size
          assigned.add(soldier.id)
        }
      }
      if (room <= 0) continue
      const troops = my
        .filter(
          (r) =>
            !assigned.has(r.id) &&
            units[r.type]!.tags.includes('occupy') &&
            !r.combat?.deployed &&
            !r.combat?.lifted &&
            r.own?.status?.mission?.kind !== 'exit' &&
            distance(r, shelter) <= 100,
        )
        .sort((a, b) => distance(a, shelter) - distance(b, shelter))
      for (const r of troops) {
        const size = products[r.type]!.size
        if (room < size || size > def.loadLimit) continue
        assigned.add(r.id)
        this.submit({ type: 'order:enter', payload: { entity: r.id, target: shelter.id } })
        room -= size
      }
    }
    return assigned
  }
  // Once contact is lost near a base, fan the search out among survivors
  // instead of marching the entire group to the same empty starting cell.
  protected override sweep(tick: number, info: Info, my: Row[], enemies: Row[], managed: Set<number>) {
    if (enemies.length) {
      this.contact = tick
      return
    }
    if (!this.contact || tick - this.contact < 600 || tick < this.nextSweep) return
    const b = this.b
    const starts = b.starts.filter(
      (_, i) =>
        !partners(b.teams, info.player, i + 1) && !info.economy!.eliminatedPlayers.includes(i + 1),
    )
    if (!starts.length) return
    this.nextSweep = tick + 600
    const mask = sightIndex(info.visible, b.width * b.tiles.length)
    let sent = 0
    for (const r of my) {
      const unit = b.units[r.type]!,
        d = b.products[r.type]!
      if (
        managed.has(r.id) ||
        building(d) ||
        !unit.weapons.length ||
        unit.tags.includes('miner') ||
        r.combat?.lifted ||
        r.combat?.deployed ||
        d.group === 'aircraft' ||
        r.own?.status?.mission?.kind === 'exit'
      )
        continue
      for (let i = 0; i < 24; i++) {
        const n = this.sector++
        const cell = sectors[Math.floor(n / starts.length) % sectors.length]!,
          center = starts[n % starts.length]!
        const x = center.x + 6 * cell.x,
          y = center.y + 6 * cell.y,
          tile = b.tiles[y]?.[x]
        if (
          !tile ||
          !b.terrain[tile]![unit.movement] ||
          mask.has(y * b.width + x) ||
          !this.routes(unit.movement)(r, { x, y })
        )
          continue
        this.submit({ type: 'order:advance', payload: { entity: r.id, x, y } })
        managed.add(r.id)
        sent++
        break
      }
      if (sent >= 12) break
    }
  }
  protected override adjust(
    tick: number,
    queue: Map<string, string>,
    h: NonNullable<Info['economy']>,
    my: Row[],
    enemies: Row[],
    land: boolean,
  ) {
    const { units, products } = this.b
    const tag = (id: string, k: string) => units[id]!.tags.includes(k)
    const count = (k: string) => my.filter((r) => tag(r.type, k)).length
    const provides = (type: string, k: string) => products[type]!.provides.includes(k)
    const has = (k: string) => my.some((r) => provides(r.type, k))
    const choices = h.available.filter(
      (id) => !h.locked[id] && (!products[id]!.faction || products[id]!.faction === h.faction),
    )
    const find = (lane: Lane, k: string) =>
      choices.find((id) => products[id]!.group === lane && (tag(id, k) || provides(id, k)))
    const plan = (id: string | undefined) => {
      if (!id) return
      const lane = products[id]!.group
      if (lane !== 'civilian' && !h.queues[lane].length) queue.set(lane, id)
    }
    const income = h.harvested + h.passiveIncome
    if (income !== this.income) {
      this.lastIncome = tick
      this.income = income
    }
    const home = my.find((r) => tag(r.type, 'yard')) ?? my[0]
    if (!home) return
    const threatened = enemies.some(
      (r) => (r.x - home.x) ** 2 + (r.y - home.y) ** 2 < 225 && units[r.type]!.weapons.length,
    )
    // On maps without ore, concurrent production can keep cash below the
    // engineer recruitment threshold indefinitely. Let the existing capture
    // orders run and preserve power, barracks and a small defensive screen.
    if (this.reserveForCapture && land && !threatened) {
      const crew = find('infantry', 'engineer')
      const cost = crew ? (h.prices[crew] ?? units[crew]!.cost) : 0
      if (cost && h.credits < 2 * cost && my.filter((r) => products[r.type]!.income).length < 3) {
        const training = queue.get('infantry')
        if (training && !tag(training, 'engineer') && count('basic') >= 3) queue.delete('infantry')
        queue.delete('vehicle')
        queue.delete('defense')
        const works = queue.get('structure')
        if (works && !provides(works, 'barracks') && !provides(works, 'power')) queue.delete('structure')
        return
      }
    }
    const air = tick < this.airAlert
    const antiAir = count('antiair')
    if (enemies.some((r) => tag(r.type, 'antiair'))) this.flakUntil = tick + 3000
    const miners =
      count('miner') -
      count('worker') +
      my.filter((r) => tag(r.type, 'slave-mine') && building(products[r.type]!)).length
    // The initial infantry burst used to spend the refinery's budget before
    // its first load. The same reserve is needed when replacing a lost depot.
    const training = queue.get('infantry')
    if (training && tag(training, 'basic') && !h.fundsPerPeriod && !threatened) {
      const basic = count('basic')
      if (
        (!income && basic >= (units[training]!.cost <= 100 ? 12 : 10)) ||
        (income && h.credits < 450 && basic >= 5)
      )
        queue.delete('infantry')
    }
    if (
      land &&
      h.faction === 'soviet' &&
      has('barracks') &&
      count('basic') >= 3 &&
      h.credits > 3500 &&
      !count('open')
    ) {
      const shelter = choices.find(
        (id) =>
          products[id]!.group === 'defense' &&
          tag(id, 'open') &&
          !tag(id, 'tankbunker') &&
          products[id]!.occupants >= 4,
      )
      plan(shelter)
    }
    if (
      land &&
      h.faction === 'yuri' &&
      miners === 1 &&
      has('proc') &&
      !has('factory') &&
      !h.low &&
      h.fields.length &&
      h.credits > 4000
    )
      plan(find('structure', 'proc'))
    // Do not spend the last cash on combat when the economy needs a rescue.
    if (!h.fundsPerPeriod && (!miners || !has('proc'))) return
    const vehicle = queue.get('vehicle')
    const minerOrder = !!vehicle && tag(vehicle, 'miner')
    const tech = has('tech')
    const hq = has('factory')
    const spare = h.supply - h.demand
    const power = choices
      .filter((id) => provides(id, 'power') && products[id]!.group === 'structure')
      .sort((a, b) => products[b]!.power - products[a]!.power)[0]
    const defense = queue.get('defense')
    const siege = find('vehicle', 'artillery')
    const screen = find('vehicle', 'antiair')
    if (!land) {
      // An island base cannot export ground armies. Reserve enough for
      // radar, the air tech chain and the power required to launch.
      const landing = enemies.some(
        (r) => units[r.type]!.movement !== 'air' && (r.x - home.x) ** 2 + (r.y - home.y) ** 2 < 225,
      )
      if (!landing) {
        if (training && !tag(training, 'engineer')) queue.delete('infantry')
        if (!minerOrder) queue.delete('vehicle')
        if (defense && !tag(defense, 'antiair') && !tag(defense, 'superweapon')) queue.delete('defense')
        queue.delete('aircraft')
      }
      const bombers = count('bomber')
      const launcher = choices.find(
        (id) => tag(id, 'superweapon') && ['storm', 'strike'].includes(products[id]!.special),
      )
      const charging =
        my.some((r) => tag(r.type, 'superweapon')) ||
        !!h.queues.defense.some((j) => tag(j.type, 'superweapon'))
      if (h.low || (hq && spare < 100 && !tech)) plan(power)
      else if (hq && !has('radar')) plan(find('structure', 'radar'))
      else if (hq && has('radar') && !tech) plan(find('structure', 'tech'))
      else if (tech && launcher && spare < 200) plan(power)
      if (!h.low && hq) {
        const sentries = my.filter(
          (r) => products[r.type]!.group === 'defense' && tag(r.type, 'antiair'),
        ).length
        if (air && sentries < 4 && spare >= 50) plan(find('defense', 'antiair'))
        else if (launcher && spare >= 200 && h.credits >= 1000 && antiAir >= 2) plan(launcher)
        const reserves = charging || h.credits >= 3500 || !launcher
        if (!minerOrder && air && screen && antiAir < 7) plan(screen)
        else if (!minerOrder && bombers < 6 && (!charging || h.credits > 1600 || !bombers))
          plan(find('vehicle', 'bomber'))
        if (h.faction === 'allies') {
          if (!minerOrder && screen && antiAir < (air ? 10 : 5)) plan(screen)
          const guard = find('infantry', 'sentry')
          if (
            guard &&
            count('sentry') < (air ? 6 : 3) &&
            (!training || !tag(training, 'engineer')) &&
            h.credits > 250
          )
            plan(guard)
          else if (
            !threatened &&
            (!training || !tag(training, 'engineer')) &&
            reserves &&
            h.credits >= 700 &&
            (this.flakUntil < tick || (!launcher && !charging) || h.credits >= 2600)
          ) {
            const flyer = choices.find(
              (id) =>
                products[id]!.group === 'infantry' &&
                units[id]!.movement === 'air' &&
                units[id]!.weapons.length > 0,
            )
            if (flyer && my.filter((r) => r.type === flyer).length < 14) plan(flyer)
          }
        }
      }
      if (tech && h.credits > 2400) plan(find('naval', 'artillery'))
      if (
        tick - this.lastIncome > 1800 &&
        tick - this.lastSale > 300 &&
        h.credits < 100 &&
        !h.fundsPerPeriod
      ) {
        const job = h.queues.vehicle[0] ?? h.queues.defense[0]
        if (job && job.stuck) {
          const surplus = my.find(
            (r) =>
              products[r.type]!.sellable &&
              ((provides(r.type, 'proc') && count('refinery') > 1) ||
                (products[r.type]!.group === 'defense' &&
                  tag(r.type, 'guard') &&
                  !tag(r.type, 'antiair')) ||
                (provides(r.type, 'power') && spare >= products[r.type]!.power)),
          )
          if (surplus) {
            this.seat.input.submit({ type: 'order:sell', payload: { entity: surplus.id } })
            this.lastSale = tick
          }
        }
      }
      return
    }
    if (h.low) {
      plan(power)
      return
    }
    const groundInfantry = enemies.filter(
      (r) => products[r.type]!.group === 'infantry' && units[r.type]!.movement !== 'air',
    )
    const mass = groundInfantry.length
    const rushing = groundInfantry.some((r) => r.combat?.deployed || distance(r, home) < 24 ** 2)
    const armor = enemies.filter(
      (r) => products[r.type]!.group === 'vehicle' && !tag(r.type, 'miner'),
    ).length
    if (hq && miners && mass >= 3 && rushing && screen && h.faction === 'soviet' && antiAir < 2) {
      plan(screen)
      if (h.credits < 1600 && count('basic') > 5) queue.delete('infantry')
      return
    }
    if (
      hq &&
      !threatened &&
      miners < 2 &&
      !minerOrder &&
      h.fields.length &&
      h.credits >= 800 &&
      count('refinery')
    ) {
      const miner = find('vehicle', 'miner')
      if (miner) {
        plan(miner)
        return
      }
    }
    // The early assault needs a second income source behind it. Avoid
    // buying more harvesters on exhausted or oil-only maps.
    if (
      hq &&
      !threatened &&
      miners < 3 &&
      income &&
      h.fields.length &&
      h.credits >= 1200 &&
      !minerOrder
    ) {
      const miner = find('vehicle', 'miner')
      if (miner) {
        plan(miner)
        return
      }
    }
    if (h.faction === 'soviet') {
      if (
        training &&
        tag(training, 'basic') &&
        count('basic') >= (hq ? 12 : 17) &&
        (!threatened || mass >= 5)
      )
        queue.delete('infantry')
      if (hq && !minerOrder) {
        if (siege && count('artillery') < 2 && h.credits >= 350) plan(siege)
        else if (screen && (air || mass >= 3) && antiAir < 4) plan(screen)
      }
    } else if (h.faction === 'allies') {
      if (hq && !minerOrder && tech && count('artillery') < 4) plan(siege)
      if (mass >= 3 && (!training || !tag(training, 'engineer'))) {
        const sniper = choices.find(
          (id) =>
            products[id]!.group === 'infantry' &&
            units[id]!.weapons.some((w) => {
              const g = this.b.guns[w]!
              return g.range >= 10 * CELL && g.damage >= 100 && (g.verses.none ?? 0) >= 100
            }),
        )
        if (sniper && my.filter((r) => r.type === sniper).length < 3) {
          plan(sniper)
          return
        }
      }
      if (
        !air &&
        this.flakUntil < tick &&
        h.credits > 900 &&
        has('radar') &&
        count('basic') >= 5 &&
        (!training || !tag(training, 'engineer'))
      ) {
        const flyer = choices.find(
          (id) =>
            products[id]!.group === 'infantry' &&
            units[id]!.movement === 'air' &&
            units[id]!.weapons.length,
        )
        if (flyer && my.filter((r) => r.type === flyer).length < 6) plan(flyer)
      }
    } else if (h.faction === 'yuri' && hq) {
      if (
        miners < 3 &&
        income &&
        h.fields.length &&
        !h.fundsPerPeriod &&
        !threatened &&
        h.credits > 800 &&
        !h.queues.vehicle.length
      ) {
        plan(find('vehicle', 'miner'))
        if (h.credits < 1600 && training && tag(training, 'basic') && count('basic') >= 4)
          queue.delete('infantry')
        return
      }
      if ((!training || tag(training, 'basic')) && has('radar') && count('basic') >= 4) {
        const sharpshooter = choices.find(
          (id) =>
            products[id]!.group === 'infantry' &&
            units[id]!.weapons.some((w) => this.b.weapons[w]!.effect === 'virus'),
        )
        if (armor >= 2 && count('tether') < 2 && h.credits >= 650) plan(find('infantry', 'tether'))
        else if (sharpshooter && my.filter((r) => r.type === sharpshooter).length < 2) plan(sharpshooter)
        else if (count('tether') < 2 && h.credits >= 700) plan(find('infantry', 'tether'))
      }
      if (!minerOrder && screen && antiAir < (air || mass >= 4 ? 3 : 1)) plan(screen)
    }
  }
}
