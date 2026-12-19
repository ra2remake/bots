import { Campaign } from './bots/campaign.js'
import { front } from './bots/front.js'
import type { Strategy } from './bots/roster.js'
import {
  partners,
  regions,
  staticRegions,
  footprint,
  building,
  ring,
} from '@ra2remake/engine/modules/tactics/api.js'
import type { BotSeat } from '@ra2remake/engine/apps/local-match.js'
import type { Seat } from '@ra2remake/engine/packages/session/index.js'
import { check, integer, record } from '@ra2remake/engine/packages/contracts/data.js'
import type { Json } from '@ra2remake/engine/packages/contracts/data.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import type { Info, Row, Signal, Point, Lane } from '@ra2remake/engine/modules/tactics/api.js'
import { canPlace, occupied } from '@ra2remake/engine/apps/briefing.js'
import type { Briefing } from '@ra2remake/engine/apps/briefing.js'
export { briefing } from '@ra2remake/engine/apps/briefing.js'
export type { Briefing } from '@ra2remake/engine/apps/briefing.js'

export type Commander = Seat<Row, Info, Signal>
export type { BotSeat } from '@ra2remake/engine/apps/local-match.js'
const dist = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
const middle = (r: Row, b: Briefing) => ({
  x: r.x + Math.floor(b.products[r.type]!.width / 2),
  y: r.y + Math.floor(b.products[r.type]!.height / 2),
})
// Only public, fixed map data may be shared. Each bot's broken bridges,
// visited sites, targets and other derived knowledge remain seat-local.
interface TerrainCache {
  zones: ReturnType<typeof staticRegions>
  bases: Map<string, readonly Point[]>
}
const terrainByBriefing = new WeakMap<Briefing, TerrainCache>()
function publicTerrain(b: Briefing) {
  let entry = terrainByBriefing.get(b)
  if (!entry) {
    entry = { zones: staticRegions(b.tiles, b.terrain, b.levels, b.diagonal), bases: new Map() }
    terrainByBriefing.set(b, entry)
  }
  return entry
}

export class Bot {
  private readonly tried = new Set<string>()
  private readonly objectives = new Map<number, Point>()
  private readonly expedition = new Set<number>()
  // In a land rush the advertised slots may all be on one ridge. Plan
  // distinct expansions using only the starting terrain and mineral fields.
  private bases: readonly Point[] | undefined
  private departure = 0
  private attempts = 0
  private plan(mcv: string) {
    const b = this.b,
      movement = b.units[mcv]!.movement,
      yard = b.products[mcv]!.deploy,
      d = b.products[yard]
    if (
      !d ||
      !b.minerals.length ||
      !b.starts.some((p) => b.starts.some((q) => p !== q && dist(p, q) < 196))
    )
      return b.starts
    const plans = !this.gaps.size ? publicTerrain(b).bases : undefined
    const key = JSON.stringify([movement, d.width, d.height, b.units[yard]!.movement])
    const saved = plans?.get(key)
    if (saved) return saved
    const sites: Point[] = []
    const blocked = occupied(b, [], b.minerals)
    for (const p of b.sites)
      for (const c of footprint(p, b.products[p.type]!)) blocked.add(c.y * b.width + c.x)
    for (const start of b.starts) {
      if (!b.starts.some((p) => p !== start && dist(start, p) < 196)) {
        sites.push(start)
        continue
      }
      let best: Point | undefined,
        bestScore = Infinity
      const groups: Point[] = []
      const candidates = b.minerals
        .filter((p) => dist(start, p) < 8100 && this.connected(movement, start, p))
        .sort((p, q) => dist(start, p) - dist(start, q))
      for (const mineral of candidates) {
        if (groups.some((p) => dist(p, mineral) < 36)) continue
        if (groups.length === 60) break
        groups.push(mineral)
        for (const p of ring(mineral, 1, 1, 6)) {
          const score = dist(p, start)
          if (
            score >= bestScore ||
            !this.connected(movement, start, p) ||
            b.starts.some((q) => dist(p, q) < 196) ||
            sites.some((q) => dist(p, q) < 784)
          )
            continue
          const origin = { x: p.x - Math.floor(d.width / 2), y: p.y - Math.floor(d.height / 2) }
          const valid = (q: Point) => {
            const tile = b.tiles[q.y]?.[q.x]
            return (
              tile &&
              b.terrain[tile]![b.units[yard]!.movement] &&
              !blocked.has(q.y * b.width + q.x) &&
              b.levels?.[q.y]?.[q.x] === b.levels?.[p.y]?.[p.x]
            )
          }
          if (![...footprint(origin, d)].every(valid)) continue
          let penalty = 0
          for (const q of ring(origin, d.width, d.height, 3)) if (!valid(q)) penalty += 45
          if (score + penalty < bestScore) {
            best = p
            bestScore = score + penalty
          }
        }
      }
      sites.push(best ?? start)
    }
    plans?.set(key, sites)
    return sites
  }
  private last = -1
  private strikeAt = 0
  private survey = 0
  private nextTarget = 0
  private lastContact = 0
  private scout = 0
  private reconnaissance: Point | undefined
  private nextSearch = 0
  private savings = 0
  private exhaustedSince: number | undefined
  private readonly zones = new Map<string, ReturnType<typeof regions>>()
  private readonly visited = new Set<number>()
  private readonly gaps = new Set<number>()
  private repair: { crew: number; group: number } | undefined
  // Derive lost routes solely from this seat's visible deck sections.
  // Finishing a repair can take the engineer out of sight of the break.
  // Try the route again until a visible gap contradicts that prediction.
  private observeBridges(
    h: NonNullable<Info['economy']>,
    mask: Set<number>,
    my: readonly Row[],
    previous: number,
  ) {
    const { bridges, bridgeStrength } = this.b
    if (!bridgeStrength) return
    let dirty = false
    if ((h.shroudedAt ?? -1) > previous) {
      dirty = this.gaps.size > 0
      this.gaps.clear()
      this.repair = undefined
    }
    if (
      this.repair &&
      !my.some((r) => r.id === this.repair!.crew && r.own?.status?.mission?.kind === 'enter')
    ) {
      for (const k of this.gaps)
        if (bridges[k]!.group === this.repair.group) {
          this.gaps.delete(k)
          dirty = true
        }
      this.repair = undefined
    }
    for (const k of this.gaps) {
      if (
        (mask.has(k) || (h.satellite && !h.blind.includes(k))) &&
        (h.bridgeDamage[k] ?? 0) < bridgeStrength
      ) {
        for (const cell of bridges[k]!.keys) this.gaps.delete(cell)
        dirty = true
      }
    }
    for (const [key, value] of Object.entries(h.bridgeDamage)) {
      const k = Number(key)
      if (value < bridgeStrength || this.gaps.has(k)) continue
      for (const cell of bridges[k]!.keys) this.gaps.add(cell)
      dirty = true
    }
    if (dirty) this.zones.clear()
  }
  private connected(movement: string, from: Point, to: Point) {
    let test = this.zones.get(movement)
    if (!test) {
      const blocked = movement !== 'air' && this.gaps.size ? this.gaps : undefined
      const { tiles, terrain, levels, diagonal } = this.b
      test = blocked
        ? regions(tiles, terrain, levels, movement, diagonal, blocked)
        : publicTerrain(this.b).zones(movement)
      this.zones.set(movement, test)
    }
    return test(from, to)
  }
  readonly campaign: Campaign | undefined
  constructor(
    private readonly seat: BotSeat,
    private readonly b: Briefing,
    readonly cadence = 15,
    private readonly style: Strategy = 'classic',
  ) {
    // Keep the generic controller for small scenarios without the skirmish roster.
    if (
      Object.entries(b.products).some(
        ([id, d]) =>
          ['allies', 'soviet', 'yuri'].includes(d.faction) && b.units[id]!.tags.includes('yard'),
      )
    )
      this.campaign = new Campaign(b)
  }
  // Only decisions and knowledge belonging to this seat survive a restore.
  // The public terrain cache and derived connectivity functions are rebuilt.
  save(): Json {
    const xy = (p: Point) => [p.x, p.y]
    return {
      ...(this.campaign ? { campaign: this.campaign.save() } : {}),
      tried: [...this.tried],
      objectives: [...this.objectives].map(([id, p]) => [id, ...xy(p)]),
      expedition: [...this.expedition],
      bases: this.bases?.map(xy) ?? null,
      departure: this.departure,
      attempts: this.attempts,
      last: this.last,
      strikeAt: this.strikeAt,
      survey: this.survey,
      nextTarget: this.nextTarget,
      lastContact: this.lastContact,
      scout: this.scout,
      reconnaissance: this.reconnaissance ? xy(this.reconnaissance) : null,
      nextSearch: this.nextSearch,
      savings: this.savings,
      exhaustedSince: this.exhaustedSince ?? null,
      visited: [...this.visited],
      gaps: [...this.gaps],
      repair: this.repair ? { ...this.repair } : null,
    }
  }
  restore(data: Json): void {
    check(record(data), 'INVALID_BOT_MEMORY')
    if (data.campaign !== undefined) this.campaign?.restore(data.campaign)
    const list = (value: unknown): unknown[] => {
      check(Array.isArray(value), 'INVALID_BOT_LIST')
      return value
    }
    const point = (raw: unknown) => {
      const [x, y] = list(raw)
      return { x: integer(x, 'x', 0, this.b.width - 1), y: integer(y, 'y', 0, this.b.tiles.length - 1) }
    }
    for (const key of [
      'departure',
      'attempts',
      'last',
      'strikeAt',
      'survey',
      'nextTarget',
      'lastContact',
      'scout',
      'nextSearch',
      'savings',
    ] as const)
      this[key] = integer(data[key], key, key === 'last' ? -1 : 0)
    this.exhaustedSince =
      data.exhaustedSince === null ? undefined : integer(data.exhaustedSince, 'exhausted')
    this.bases = data.bases === null ? undefined : list(data.bases).map(point)
    this.reconnaissance = data.reconnaissance === null ? undefined : point(data.reconnaissance)
    this.objectives.clear()
    for (const item of list(data.objectives)) {
      const [id, ...at] = list(item)
      this.objectives.set(integer(id, 'target', 1), point(at))
    }
    this.tried.clear()
    for (const item of list(data.tried)) {
      check(typeof item === 'string', 'INVALID_BOT_SITE')
      this.tried.add(item)
    }
    for (const key of ['expedition', 'visited', 'gaps'] as const) {
      this[key].clear()
      for (const item of list(data[key])) this[key].add(integer(item, key))
    }
    for (const k of this.gaps) check(this.b.bridges[k], 'INVALID_BOT_BRIDGE')
    const r = data.repair
    check(r === null || record(r), 'INVALID_BOT_REPAIR')
    this.repair =
      r === null ? undefined : { crew: integer(r.crew, 'crew', 1), group: integer(r.group, 'bridge') }
    this.zones.clear()
  }
  private site(
    rows: readonly Row[],
    player: number,
    type: string,
    home: Point,
    target: Point,
    fields: readonly Point[],
  ) {
    const b = this.b,
      d = b.products[type]!,
      anchors = rows.filter((row) => row.own && b.products[row.type]!.anchor)
    const busy = occupied(b, rows, [...b.minerals, ...fields], this.gaps)
    const deposits = d.provides.includes('proc')
      ? b.minerals.filter((p) =>
          this.connected(b.units[d.bonus]?.movement ?? b.units[d.deploy]?.movement ?? 'track', home, p),
        )
      : []
    let aim: Point = home
    if (deposits.length)
      aim = deposits.reduce((a, p) => (dist(p, home) < dist(a, home) ? p : a), deposits[0]!)
    else if (d.group === 'defense' && !this.campaign) aim = target
    else if (d.group === 'defense' && !b.units[type]!.tags.includes('superweapon')) {
      const incoming =
        rows
          .filter(
            (r) =>
              r.owner &&
              !partners(b.teams, r.owner, player) &&
              dist(r, home) < 34 ** 2 &&
              b.units[r.type]!.weapons.length &&
              !b.units[r.type]!.tags.includes('scout'),
          )
          .sort((a, c) => dist(home, a) - dist(home, c))[0] ?? target
      // Protect the exposed edge of the first mine before stacking more
      // turrets along the direct route to the enemy yard.
      const ground = !b.units[type]!.tags.includes('antiair')
      const guards = rows.filter(
        (a) => a.own && b.units[a.type]!.tags.some((tag) => tag === 'guard' || tag === 'open'),
      )
      const mine =
        ground &&
        incoming !== target &&
        anchors.find(
          (a) =>
            b.units[a.type]!.tags.includes('refinery') &&
            dist(incoming, a) < 15 ** 2 &&
            !guards.some((g) => dist(g, middle(a, b)) < 5 ** 2),
        )
      const base = mine ? middle(mine, b) : home
      const length = Math.max(1, Math.sqrt(dist(incoming, base)))
      const radius = mine ? 4 : Math.min(7, Math.max(3, length - 7))
      aim = {
        x: base.x + (radius * (incoming.x - base.x)) / length,
        y: base.y + (radius * (incoming.y - base.y)) / length,
      }
    }
    const spots = new Map<number, Point>()
    for (const r of anchors) {
      const box = b.products[r.type]!
      for (let y = r.y - d.height - d.adjacent; y <= r.y + box.height + d.adjacent; y++)
        for (let x = r.x - d.width - d.adjacent; x <= r.x + box.width + d.adjacent; x++) {
          const k = y * b.width + x
          if (spots.has(k) || this.tried.has(type + ':' + k)) continue
          const p = { x, y }
          if (canPlace(b, rows, player, type, p, busy)) spots.set(k, p)
        }
    }
    let score = Infinity,
      winner: Point | null = null
    for (const p of spots.values()) {
      let penalty = 0
      for (const q of ring(p, d.width, d.height)) if (busy.has(q.y * b.width + q.x)) penalty += 12
      const value =
        dist({ x: p.x + Math.floor(d.width / 2), y: p.y + Math.floor(d.height / 2) }, aim) + penalty
      if (value < score) {
        score = value
        winner = p
      }
    }
    if (winner) this.tried.add(type + ':' + (winner.y * b.width + winner.x))
    return winner
  }
  step(tick: number) {
    if (tick % this.cadence || this.last === tick) return
    const previous = this.last
    this.last = tick
    const v = this.seat.output.query(),
      { rows, info } = v,
      h = info.economy
    if (!h || h.eliminated || info.outcome) return
    const player = info.player,
      b = this.b,
      { products, units } = b
    const my = rows.filter((r) => r.own),
      enemy = rows.filter((r) => r.owner && !partners(b.teams, r.owner, player))
    const role = (id: string, k: string) => units[id]!.tags.includes(k)
    const has = (k: string) => my.some((r) => products[r.type]!.provides.includes(k))
    const count = (k: string) => my.filter((r) => role(r.type, k)).length
    const send = (type: string, payload: PlayerIntent['payload']) =>
      this.seat.input.submit({ type, payload })
    const mask = new Set(info.visible)
    this.observeBridges(h, mask, my, previous)
    const mobilized = my.find((u) => role(u.type, 'mcv'))
    if (tick === 0 && mobilized) this.bases = this.plan(mobilized.type)
    const bases = this.bases ?? b.starts
    const yard = my.find((u) => role(u.type, 'yard'))
    const home = yard ? middle(yard, b) : (bases[player - 1] ?? my[0])
    if (!home) return
    for (const unit of my)
      if (role(unit.type, 'mcv') && unit.own?.order.kind === 'idle') {
        if (!yard && this.bases && dist(home, unit) > 0 && this.departure < 3 && tick < 1800) {
          this.departure++
          send('order:move', { entity: unit.id, x: home.x, y: home.y })
        } else if (!yard && ++this.attempts > 2) {
          // The intended footprint may be occupied or new ore may have grown.
          const dest = [...ring(unit, 1, 1, 3)].find(
            (p) =>
              this.connected(units[unit.type]!.movement, unit, p) &&
              !rows.some((r) => r.x === p.x && r.y === p.y),
          )
          if (dest) send('order:move', { entity: unit.id, ...dest })
          this.attempts = 0
        } else send('order:deploy', { entity: unit.id })
      }
    const destinations = bases
      .filter((_, idx) => !partners(b.teams, idx + 1, player) && !h.eliminatedPlayers.includes(idx + 1))
      .sort((a, p) => dist(a, home) - dist(p, home))
    for (const r of enemy) if (building(products[r.type]!)) this.objectives.set(r.id, middle(r, b))
    for (const [key, p] of this.objectives)
      if (mask.has(p.x + p.y * b.width) && !enemy.some((r) => r.id === key)) this.objectives.delete(key)
    const inAir = (r: Row) => units[r.type]!.movement === 'air' && !r.combat?.parked
    const groundTargets = enemy.filter((r) => !inAir(r))
    if (groundTargets.length) {
      this.lastContact = tick
      this.reconnaissance = undefined
    }
    // Having reached an empty starting site does not imply elimination.
    // Sweep out from known locations and send an aircraft to scout if able.
    const start = destinations[this.nextTarget % destinations.length]
    if (
      start &&
      !this.objectives.size &&
      tick - this.lastContact > 700 &&
      tick >= this.nextSearch &&
      // The first sweep needs a sighting of the empty base. Later passes
      // may end outside its sight radius. Rotate an expired search instead
      // of repeatedly flying back to the same empty cell.
      (mask.has(start.x + start.y * b.width) || (this.reconnaissance && tick >= this.nextSearch + 600))
    ) {
      const directions = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ] as const
      for (let i = 0; i < 32; i++) {
        const n = this.scout++ % 32,
          [x, y] = directions[n % 8]!,
          radius = 8 * (1 + Math.floor(n / 8))
        const p = { x: start.x + x * radius, y: start.y + y * radius }
        const cell = b.tiles[p.y]?.[p.x]
        if (cell && b.terrain[cell]!.air && !mask.has(p.x + p.y * b.width)) {
          this.reconnaissance = p
          this.nextSearch = tick + 400
          break
        }
      }
    }
    const target =
      (this.campaign &&
        groundTargets
          .filter(
            (r) => building(products[r.type]!) && !role(r.type, 'insignificant') && !role(r.type, 'wall'),
          )
          .sort((x, y) => dist(home, x) - dist(home, y))[0]) ??
      [...this.objectives.values()].sort((a, p) => dist(home, a) - dist(home, p))[0] ??
      this.reconnaissance ??
      start ??
      home
    if (tick - this.survey > 1800) {
      this.survey = tick
      this.nextTarget++
    }
    const available = h.available.filter(
      (id) => !products[id]!.faction || products[id]!.faction === h.faction,
    )
    const select = (lane: Lane, fn: (id: string) => boolean) =>
      available
        .filter((id) => products[id]!.group === lane && fn(id))
        .sort((x, y) => units[x]!.cost - units[y]!.cost)[0]
    const job = (lane: Lane) => h.queues[lane][0]
    const queue = (lane: Lane, id: string | undefined) => {
      if (id && !job(lane) && h.credits >= Math.min(300, units[id]!.cost))
        send('build:queue', { type: id })
    }
    for (const lane of ['structure', 'defense'] as const) {
      const head = job(lane)
      if (!head || head.work < products[head.type]!.time * 1000) continue
      const at = this.site(rows, player, head.type, home, target, h.fields)
      if (at) send('build:place', { type: head.type, ...at })
      else {
        send('build:cancel', { lane })
        this.tried.clear()
      }
    }
    const provide = (name: string) => select('structure', (id) => products[id]!.provides.includes(name))
    const miners = my.filter((r) => role(r.type, 'miner') && !role(r.type, 'worker'))
    const extractor = provide('proc')
    const fieldBase = count('refinery') > 0 || miners.some((r) => role(r.type, 'slave-mine'))
    const rollout = !!this.campaign && my.some((r) => products[r.type]!.bonus && r.combat?.construction)
    const missingEconomy =
      !rollout &&
      (!fieldBase || (!miners.length && !has('factory') && !count('slave-mine'))) &&
      !!extractor
    const ground = Object.keys(products).find(
      (id) => role(id, 'tank') && products[id]!.faction === h.faction,
    )
    const island = !!ground && !this.connected(units[ground]!.movement, home, target)
    const oilMode = !Object.values(products).some(
      (p) => p.tech >= 0 && p.tech <= 10 && p.provides.includes('proc'),
    )
    const replacement = missingEconomy
      ? extractor
      : !rollout && !miners.length && !count('slave-mine')
        ? select('vehicle', (id) => role(id, 'miner'))
        : undefined
    // built also counts infantry. A finished dog does not turn a funded first
    // refinery into an emergency and must not freeze the infantry lane.
    const opening = this.campaign && !h.harvested && !has('factory') && h.credits >= 3000
    const rescue =
      !opening && !oilMode && !h.fundsPerPeriod && replacement && h.built >= 3 ? replacement : undefined
    this.savings = rescue ? this.savings + this.cadence : 0
    if (rescue) {
      const lane = products[rescue]!.group as Lane
      const remaining =
        (h.prices[rescue] ?? units[rescue]!.cost) - (job(lane)?.type === rescue ? job(lane)!.paid : 0)
      // A destroyed last miner can leave every lane partially paid. Recover
      // that investment before selling surplus assets to restore production.
      let refund = 0
      for (const [key, jobs] of Object.entries(h.queues)) {
        const current = jobs[0]
        if (!current || current.type === rescue || current.work >= products[current.type]!.time * 1000)
          continue
        if (key === lane || h.credits < remaining) {
          send('build:cancel', { lane: key })
          refund += current.paid
        }
      }
      if (h.credits + refund < remaining && this.savings >= 120) {
        const assets = my.filter((u) => {
          const d = products[u.type]!
          return (
            d.sellable &&
            !role(u.type, 'yard') &&
            !role(u.type, 'refinery') &&
            !d.income &&
            (!d.producers.includes('vehicle') ||
              my.filter((a) => products[a.type]!.producers.includes('vehicle')).length > 1) &&
            (!d.provides.includes('power') || h.supply - d.power > 0)
          )
        })
        const priority = (r: Row) =>
          products[r.type]!.group === 'defense' ? 0 : products[r.type]!.provides.includes('tech') ? 1 : 2
        assets.sort((a, c) => priority(a) - priority(c) || units[c.type]!.cost - units[a.type]!.cost)
        if (assets[0]) {
          send('order:sell', { entity: assets[0].id })
          this.savings = 0
        }
      }
      if (!job(lane)) send('build:queue', { type: rescue })
    }
    if (!this.campaign && !rescue) {
      let next: string | undefined
      if (!has('power') || h.low || (h.supply - h.demand < 45 && has('factory'))) next = provide('power')
      else if (missingEconomy) next = extractor
      else if (!has('barracks')) next = provide('barracks')
      else if (!has('factory')) next = provide('factory')
      else if (!has('radar') && h.credits > (island ? 800 : 1500)) next = provide('radar')
      else if (!has('tech') && has('radar') && h.credits > (island ? 1100 : 2200)) next = provide('tech')
      else if (
        h.credits > 6500 &&
        my.filter((r) => products[r.type]!.producers.includes('vehicle')).length < 2
      )
        next = provide('factory')
      else if (
        h.credits > 3500 &&
        !my.some((r) => products[r.type]!.producers.includes('naval')) &&
        b.tiles.some((t) => t.includes('w')) &&
        my.some(
          (r) =>
            products[r.type]!.anchor &&
            Array.from(ring(r, products[r.type]!.width, products[r.type]!.height, 4)).some(
              (p) => b.tiles[p.y]?.[p.x] === 'w',
            ),
        )
      )
        next = select('structure', (id) => products[id]!.producers.includes('naval'))
      queue('structure', next)
    }
    const threats = enemy.filter((t) => dist(t, home) < 225)
    const engineer = my.find((r) => role(r.type, 'engineer'))
    const crew = select('infantry', (id) => role(id, 'engineer'))
    const key = (p: Point) => p.x + p.y * b.width
    const sites = b.sites.filter(
      (p) => products[p.type]!.group === 'civilian' && (!oilMode || products[p.type]!.income),
    )
    const foot = engineer ? units[engineer.type]!.movement : crew ? units[crew]!.movement : 'foot'
    let destination: Point | undefined,
      bridgeGroup: number | undefined,
      contact: Row | undefined,
      best = Infinity
    if (!rescue && !this.repair && this.gaps.size && (engineer || crew)) {
      const groups = new Set([...this.gaps].map((k) => b.bridges[k]!.group))
      const from = engineer ?? home
      for (const hut of b.repairHuts) {
        if (hut.group === undefined || !groups.has(hut.group)) continue
        const actual = rows.find((r) => r.x === hut.x && r.y === hut.y && r.type === hut.type)
        if (!actual && (mask.has(key(hut)) || (h.satellite && !h.blind.includes(key(hut))))) continue
        const box = products[hut.type]!
        for (const at of ring(hut, box.width, box.height)) {
          const d = dist(at, from)
          if (d >= best || (!island && d > 24 ** 2) || !this.connected(foot, from, at)) continue
          destination = at
          contact = actual
          bridgeGroup = hut.group
          best = d
        }
      }
    }
    for (const site of !this.campaign && bridgeGroup === undefined ? sites : []) {
      const actual = rows.find((r) => r.x === site.x && r.y === site.y && r.type === site.type)
      if (actual?.owner === player || (!actual && mask.has(key(site)))) {
        this.visited.add(key(site))
        continue
      }
      if (actual && !actual.owner) this.visited.delete(key(site))
      if (this.visited.has(key(site)) || actual?.owner) continue
      if (!this.connected(foot, engineer ?? home, site)) continue
      const distance = dist(site, engineer ?? home)
      if (distance > (oilMode ? 100 : 24) ** 2) continue
      const value = distance + (products[site.type]!.income ? 0 : 144)
      if (value < best) {
        destination = site
        contact = actual
        best = value
      }
    }
    if (destination && engineer && !engineer.own?.status?.mission) {
      if (contact) {
        send('order:enter', { entity: engineer.id, target: contact.id })
        if (bridgeGroup !== undefined) this.repair = { crew: engineer.id, group: bridgeGroup }
      } else if (engineer.own?.order.kind === 'idle')
        send('order:move', { entity: engineer.id, x: destination.x, y: destination.y })
    }
    if (this.campaign) {
      const field = front(
        b,
        this.style,
        tick,
        info,
        rows,
        home,
        destinations,
        target,
        (mode, from, to) => this.connected(mode, from, to),
        send,
      )
      this.campaign.step(
        field,
        oilMode,
        !!rescue,
        bridgeGroup !== undefined ? engineer : undefined,
        bridgeGroup !== undefined && !engineer,
      )
      return
    }
    const military = my.filter(
      (r) =>
        !building(products[r.type]!) &&
        units[r.type]!.weapons.length &&
        (!role(r.type, 'miner') || role(r.type, 'worker')) &&
        !role(r.type, 'engineer'),
    )
    const income = h.harvested > 0 || h.fundsPerPeriod > 0
    const airborne = select(
      'infantry',
      (id) => units[id]!.movement === 'air' && !!units[id]!.weapons.length,
    )
    const capturing = destination && !engineer && crew
    if (
      !rescue &&
      capturing &&
      (bridgeGroup !== undefined || oilMode || h.credits > 1900) &&
      h.credits > 300
    )
      queue('infantry', crew)
    else if (
      !rescue &&
      island &&
      airborne &&
      h.credits > 650 &&
      military.filter((u) => u.type === airborne).length < 14
    )
      queue('infantry', airborne)
    else if (
      !rescue &&
      has('barracks') &&
      h.credits > (has('factory') ? (count('basic') >= 3 ? 1300 : 650) : 3200) &&
      count('basic') < (island ? 3 : 10)
    ) {
      const infantry =
        count('basic') < 3 || !has('radar')
          ? select('infantry', (id) => role(id, 'basic'))
          : (select('infantry', (id) => role(id, 'antiair') && count('antiair') < 2) ??
            select('infantry', (id) => role(id, 'basic')))
      queue('infantry', infantry)
    }
    if (!rescue && has('factory')) {
      const needMiner =
        !oilMode &&
        miners.length +
          my.filter((r) => role(r.type, 'slave-mine') && building(products[r.type]!)).length <
          (income && military.length >= 3 ? 2 : 1)
      const choice = needMiner
        ? select('vehicle', (id) => role(id, 'miner'))
        : military.length > 3 && count('artillery') < Math.floor(military.length / 4)
          ? select('vehicle', (id) => role(id, 'artillery'))
          : undefined
      const bomber = select(
        'vehicle',
        (id) => units[id]!.movement === 'air' && !!units[id]!.weapons.length && role(id, 'bomber'),
      )
      if (island && bomber && !needMiner && military.filter((r) => r.type === bomber).length < 7)
        queue('vehicle', bomber)
      else if (needMiner || military.length < (island ? 6 : 22))
        queue('vehicle', choice ?? select('vehicle', (id) => role(id, 'tank')))
      if (h.credits > 2500 && h.pads && h.aircraft < h.pads)
        queue(
          'aircraft',
          select('aircraft', (id) => !!units[id]!.weapons.length),
        )
      if (h.credits > 2500 && my.filter((r) => products[r.type]!.group === 'naval').length < 4)
        queue(
          'naval',
          select('naval', (id) => role(id, 'artillery')) ??
            select('naval', (id) => !!units[id]!.weapons.length),
        )
    }
    const incoming = enemy.some((e) => units[e.type]!.movement === 'air')
    const antiAir = select('defense', (id) => role(id, 'antiair'))
    const defenses = my.filter((r) => products[r.type]!.group === 'defense' && role(r.type, 'antiair'))
    if (
      !rescue &&
      antiAir &&
      has('factory') &&
      (incoming || island) &&
      defenses.length < (incoming ? 3 : 2) &&
      h.credits > 600
    )
      queue('defense', antiAir)
    else if (!rescue && has('factory') && count('guard') < 2 && h.credits > 1400)
      queue(
        'defense',
        select('defense', (id) => role(id, 'guard')),
      )
    else if (!rescue && has('tech') && h.credits > 4000)
      queue(
        'defense',
        select(
          'defense',
          (id) =>
            role(id, 'superweapon') && ['strike', 'storm', 'control'].includes(products[id]!.special),
        ),
      )
    // If gathering has genuinely stalled and no army remains, an armed
    // harvester may be the last unit able to finish a siege. Decide from
    // this seat's own income, contacts and orders, never the map's deposits.
    const exhausted =
      !military.length &&
      h.harvested > 0 &&
      h.credits < 100 &&
      !h.fundsPerPeriod &&
      !h.fields.length &&
      miners.length > 0 &&
      miners.every((r) => {
        const s = r.own!.status!,
          m = s.mission
        return (
          !s.cargo &&
          (this.expedition.has(r.id) || !m || (m.kind === 'gather' && !m.target && !m.returning))
        )
      })
    if (!exhausted) this.exhaustedSince = undefined
    else this.exhaustedSince ??= tick
    const lastStand = this.exhaustedSince !== undefined && tick - this.exhaustedSince >= 1800
    for (const r of my) {
      const spec = products[r.type]!,
        state = r.own?.status
      if (!rescue && spec.repairable && r.hp * 4 < r.maxHp * 3 && !state?.repairing && h.credits > 300)
        send('order:repair', { entity: r.id })
      if (
        spec.special &&
        state?.charge === spec.charge &&
        ['strike', 'storm', 'control', 'airdrop', 'scan'].includes(spec.special)
      )
        send('order:special', { entity: r.id, x: target.x, y: target.y })
      // Escaped workers retain their mining tag but can only fight.
      if (role(r.type, 'miner') && !role(r.type, 'worker') && !building(spec) && !r.combat?.lifted) {
        if (lastStand && units[r.type]!.weapons.some((id) => b.weapons[id]?.ground)) {
          this.expedition.add(r.id)
          military.push(r)
        } else if (this.expedition.delete(r.id) || (!state?.mission && r.own?.order.kind === 'idle'))
          send('order:harvest', { entity: r.id })
      }
    }
    const army = military.filter((r) => products[r.type]!.group !== 'aircraft')
    if (
      (army.length >= 5 || (tick > 5200 && army.length >= 2) || !count('yard')) &&
      tick >= this.strikeAt
    ) {
      for (const r of army) this.expedition.add(r.id)
      this.strikeAt = tick + 450
    }
    const objective =
      threats.find((r) => !inAir(r)) ??
      groundTargets.find((r) => building(products[r.type]!)) ??
      groundTargets[0]
    // Attack-move only acquires combatants. Besieging a base requires
    // the same explicit target order a human would give. Use this seat's
    // contacts, never a remembered location or an unseen entity id.
    const structures = groundTargets.filter((r) => building(products[r.type]!) && !role(r.type, 'wall'))
    const hostilePlane = enemy.find(inAir)
    for (const r of military) {
      const order = r.own!.order,
        d = products[r.type]!,
        status = r.own!.status!
      if (
        r.combat?.lifted ||
        r.combat?.phasing ||
        order.kind === 'attack' ||
        status.mission?.kind === 'rearm' ||
        status.mission?.kind === 'exit'
      )
        continue
      const plane = d.group === 'aircraft'
      const airDefense =
        hostilePlane &&
        [...units[r.type]!.weapons, d.secondary, ...d.antiAir].some((g) => b.weapons[g]?.air)
      if (airDefense && !plane && order.kind === 'idle' && dist(r, hostilePlane) < 18 ** 2) {
        send('order:attack', { entity: r.id, target: hostilePlane.id })
        continue
      }
      if (plane && objective && status.ammo > 0) {
        send('order:attack', { entity: r.id, target: objective.id })
        continue
      }
      if (
        plane &&
        !objective &&
        order.kind === 'idle' &&
        status.ammo > 0 &&
        tick - this.lastContact > 900 &&
        tick % 300 === 0
      ) {
        send('order:advance', { entity: r.id, x: target.x, y: target.y })
        continue
      }
      const flying = units[r.type]!.movement === 'air'
      if (!plane && structures.length && units[r.type]!.weapons.some((id) => b.weapons[id]?.ground)) {
        let nearest: Row | undefined,
          score = 15 ** 2
        for (const site of structures) {
          if (
            !units[r.type]!.weapons.some(
              (id) =>
                b.weapons[id]!.ground &&
                (b.guns[id]!.mode !== 'control' ||
                  (!r.combat?.controlled &&
                    !site.combat?.controlled &&
                    (!units[site.type]!.immune ||
                      (b.weapons[id]!.effect === 'psi-building' && !role(site.type, 'psi-immune'))))),
            )
          )
            continue
          const range = dist(r, middle(site, b))
          if (range >= score) continue
          nearest = site
          score = range
        }
        if (nearest) {
          send('order:attack', { entity: r.id, target: nearest.id })
          continue
        }
      }
      if (
        order.kind !== 'idle' ||
        !((objective && threats.length) || this.expedition.has(r.id) || (flying && island))
      )
        continue
      const goal = objective ? middle(objective, b) : target
      let dest: Point | undefined
      const movement = units[r.type]!.movement
      if (!flying && d.group !== 'naval' && island && !objective) continue
      for (let radius = 0; radius < 16 && !dest; radius++) {
        for (const at of radius ? ring(goal, 1, 1, radius) : [goal]) {
          const tile = b.tiles[at.y]?.[at.x]
          if (tile && b.terrain[tile]![movement] && this.connected(movement, r, at)) {
            dest = at
            break
          }
        }
      }
      if (dest) send('order:advance', { entity: r.id, x: dest.x, y: dest.y })
    }
  }
}
