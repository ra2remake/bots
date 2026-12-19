import { check, integer, record } from '@ra2remake/engine/packages/contracts/data.js'
import type { Json } from '@ra2remake/engine/packages/contracts/data.js'
import type { BotSeat, Briefing } from '../bot.js'
import { occupied, canPlace } from '@ra2remake/engine/apps/briefing.js'
import { ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'

// A production target for sandbox games. Intentionally has no attack,
// scouting, guard, force-fire or superweapon command path.
export class Showcase {
  private last = -1
  private readonly tried = new Set<string>()
  private readonly wait = new Map<string, number>()
  constructor(
    private readonly seat: BotSeat,
    private readonly b: Briefing,
    readonly cadence = 15,
  ) {}
  save(): Json {
    return { last: this.last, tried: [...this.tried], wait: [...this.wait] }
  }
  restore(value: Json) {
    check(record(value) && Array.isArray(value.tried) && Array.isArray(value.wait), 'INVALID_BOT_MEMORY')
    this.last = integer(value.last, 'last', -1)
    this.tried.clear()
    this.wait.clear()
    for (const key of value.tried) {
      check(typeof key === 'string', 'INVALID_BOT_SITE')
      this.tried.add(key)
    }
    for (const row of value.wait) {
      check(
        Array.isArray(row) && typeof row[0] === 'string' && Object.hasOwn(this.b.products, row[0]),
        'INVALID_BOT_WAIT',
      )
      this.wait.set(row[0], integer(row[1], 'wait'))
    }
  }
  private site(type: string, player: number, rows: readonly Row[], blocked: Set<number>) {
    const b = this.b,
      d = b.products[type]!,
      home = b.starts[player - 1]!
    const deposits = d.provides.includes('proc') ? b.minerals : []
    const dist = (p: Point, q: Point) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2
    const aim = deposits.reduce((p, q) => (dist(q, home) < dist(p, home) ? q : p), deposits[0] ?? home)
    let best: Point | undefined,
      score = Infinity
    for (const r of rows) {
      const anchor = b.products[r.type]!
      if (!r.own || !anchor.anchor) continue
      for (let y = r.y - d.height - d.adjacent; y <= r.y + anchor.height + d.adjacent; y++)
        for (let x = r.x - d.width - d.adjacent; x <= r.x + anchor.width + d.adjacent; x++) {
          const p = { x, y }
          if (this.tried.has(type + ':' + x + ':' + y) || !canPlace(b, rows, player, type, p, blocked))
            continue
          let cost = dist(p, aim)
          for (const cell of ring(p, d.width, d.height))
            if (blocked.has(cell.y * b.width + cell.x)) cost += 32
          if (cost < score) {
            best = p
            score = cost
          }
        }
    }
    return best
  }
  step(tick: number) {
    if (tick % this.cadence || this.last === tick) return
    this.last = tick
    const { info, rows } = this.seat.output.query(),
      h = info.economy
    if (!h || h.eliminated || info.outcome) return
    const b = this.b,
      { products, units } = b,
      my = rows.filter((r) => r.own)
    const has = (id: string, tag: string) => units[id]!.tags.includes(tag)
    const count = (type: string) =>
      my.filter((r) => r.type === type || (has(type, 'slave-mine') && r.type === products[type]!.deploy))
        .length
    const send = (type: string, payload: Record<string, string | number>) =>
      this.seat.input.submit({ type, payload })
    for (const r of my)
      if (
        has(r.type, 'mcv') &&
        r.own!.order.kind === 'idle' &&
        !my.some((a) => a.type === products[r.type]!.deploy)
      )
        send('order:deploy', { entity: r.id })
    if (!my.some((r) => has(r.type, 'yard'))) return
    const available = h.available.filter((id) => !h.locked[id] && (this.wait.get(id) ?? 0) <= tick)
    const price = (id: string) => h.prices[id] ?? units[id]!.cost
    let blocked: Set<number> | undefined
    const site = (id: string) =>
      this.site(
        id,
        info.player,
        rows,
        (blocked ??= occupied(b, rows, [...h.fields, ...b.minerals], new Set(h.breached))),
      )
    for (const lane of ['structure', 'defense'] as const) {
      const job = h.queues[lane][0]
      if (!job || job.work < products[job.type]!.time * 1000) continue
      const p = site(job.type)
      if (p) {
        this.tried.add(job.type + ':' + p.x + ':' + p.y)
        send('build:place', { type: job.type, x: p.x, y: p.y })
      } else {
        send('build:cancel', { lane })
        this.wait.set(job.type, tick + 900)
        this.tried.clear()
      }
    }
    const structure = available.filter(
      (id) =>
        products[id]!.group === 'structure' &&
        (!units[id]!.weapons.length || has(id, 'refinery') || has(id, 'superweapon')),
    )
    const priority = ['proc', 'barracks', 'factory', 'radar', 'tech']
    const rank = (id: string) => {
      const d = products[id]!
      const key = priority.findIndex((p) => d.provides.includes(p))
      if (key >= 0) return key
      if (d.producers.length) return 5
      return d.power > 0 ? 6 : 7
    }
    const order = (x: string, y: string) => rank(x) - rank(y) || price(x) - price(y)
    const candidates = structure.filter((id) => !count(id)).sort(order)
    const superweapon = available.find(
      (id) => products[id]!.group === 'defense' && has(id, 'superweapon') && !count(id),
    )
    const power = structure
      .filter((id) => products[id]!.power > 0)
      .sort((a, b) => products[b]!.power - products[a]!.power)[0]
    const margin = h.supply - h.demand
    const nextDemand = Math.max(
      0,
      -(products[candidates[0] ?? '']?.power ?? 0),
      -(products[superweapon ?? '']?.power ?? 0),
    )
    if (!h.queues.structure.length) {
      if (power && (margin < nextDemand || h.supply === 0 || margin < 0)) candidates.unshift(power)
      for (const id of candidates) {
        if (!site(id)) {
          this.wait.set(id, tick + 900)
          continue
        }
        send('build:queue', { type: id })
        break
      }
    }
    const operational = my.some(
      (r) => products[r.type]!.provides.includes('proc') || products[r.type]!.income,
    )
    // Secure ore income before opening every queue. On oil maps send
    // engineers only to known, unowned income sites.
    const oilOnly = !Object.values(products).some(
      (p) => p.tech >= 0 && p.tech <= 10 && p.provides.includes('proc'),
    )
    if (oilOnly) {
      const rigs = rows.filter(
        (r) => !r.owner && products[r.type]!.income && products[r.type]!.capturable,
      )
      for (const r of my)
        if (has(r.type, 'engineer') && r.own!.order.kind === 'idle' && !r.own!.status?.mission) {
          const target = rigs.shift()
          if (target) send('order:enter', { entity: r.id, target: target.id })
        }
    }
    if (!operational && !oilOnly) return
    if (superweapon && !h.queues.defense.length && site(superweapon))
      send('build:queue', { type: superweapon })
    for (const lane of ['vehicle', 'infantry', 'aircraft', 'naval'] as const) {
      if (h.queues[lane].length) continue
      const choices = available.filter(
        (id) => products[id]!.group === lane && count(id) < (has(id, 'mcv') ? 1 : 2),
      )
      const weight = (id: string) => {
        if (oilOnly && !operational && has(id, 'engineer')) return -2
        if (has(id, 'miner')) return -1
        return count(id)
      }
      const type = choices.sort((a, b) => weight(a) - weight(b) || price(a) - price(b))[0]
      if (type && (operational || has(type, 'engineer') || h.credits > 3000))
        send('build:queue', { type })
    }
  }
}
