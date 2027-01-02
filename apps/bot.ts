import { Campaign } from './bots/campaign.js'
import { mapPlan } from './bots/map-plans/atlas.js'
import { firstYard } from './bots/map-plans/opening.js'
import { Roads } from './bots/roads.js'
import { claimable, front, forces, localReach, sightIndex } from './bots/front.js'
import type { Strategy } from './bots/roster.js'
import {
  partners,
  type regions,
  staticRegions,
  footprint,
  building,
  ring,
  siteClear,
} from '@ra2remake/engine/modules/tactics/api.js'
import type { BotSeat } from '@ra2remake/engine/apps/local-match.js'
import type { Seat } from '@ra2remake/engine/packages/session/index.js'
import { check, integer, record } from '@ra2remake/engine/packages/contracts/data.js'
import type { Json } from '@ra2remake/engine/packages/contracts/data.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import type { Info, Row, Signal, Point, Lane } from '@ra2remake/engine/modules/tactics/api.js'
import { makeRoom, site } from './bots/construction.js'
import { passage } from './bots/routes.js'
import { bridgeTask, canDispatch, repairBudget } from './bots/bridges.js'
import { emergencySale, oilRecovery } from './bots/economy.js'
import { essentialDock, slots } from './bots/mining.js'
import { occupied, placementMask } from '@ra2remake/engine/apps/briefing.js'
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
    entry = {
      zones: staticRegions(b.tiles, b.terrain, b.levels, b.diagonal, b.underDeck),
      bases: new Map(),
    }
    terrainByBriefing.set(b, entry)
  }
  return entry
}

export class Bot {
  private readonly tried = new Set<string>()
  private readonly clearing = new Map<Lane, number>()
  private readonly objectives = new Map<number, Point>()
  private readonly expedition = new Set<number>()
  // In a land rush the advertised slots may all be on one ridge. Plan
  // distinct expansions using only the starting terrain and mineral fields.
  private bases: readonly Point[] | undefined
  private departure = 0
  private attempts = 0
  private replacement(unit: Row, rows: readonly Row[], h: NonNullable<Info['economy']>) {
    const b = this.b
    const type = b.products[unit.type]!.deploy
    const box = b.products[type]
    if (!box) return
    const changed = new Set([...this.gaps, ...h.breached])
    const busy = occupied(
      b,
      rows.filter((r) => r !== unit),
      h.fields,
      changed,
      h.rubble,
    )
    const clear = (p: Point) => {
      const at = { x: p.x - Math.floor(box.width / 2), y: p.y - Math.floor(box.height / 2) }
      return siteClear(b, box, b.units[type]!.movement, at, busy)
    }
    // A distant plot can contain previously unseen civilian traffic.
    // Keep the planned spot if the footprint is still free on arrival.
    if (this.attempts <= 2 && clear(unit)) return
    const fixed = occupied(
      b,
      rows.filter((r) => building(b.products[r.type]!)),
      [],
      changed,
    )
    const reachable = localReach(b, unit, b.units[unit.type]!.movement, 10, (x, y) =>
      fixed.has(y * b.width + x),
    )
    for (let radius = 1; radius <= 8; radius++)
      for (const p of ring(unit, 1, 1, radius)) if (reachable(p) && clear(p)) return p
    return undefined
  }
  private plan(mcv: string) {
    const b = this.b,
      movement = b.units[mcv]!.movement,
      yard = b.products[mcv]!.deploy,
      d = b.products[yard]
    if (!d || !b.minerals.length) return b.starts
    // Paired starts often share a plateau but have room for both yards.
    // Only disperse a cluster or a pair too close to leave a building lane.
    const crowded = (start: Point) => {
      let nearby = 0
      for (const p of b.starts) {
        if (p === start || dist(p, start) >= 14 ** 2) continue
        if (
          (Math.abs(p.x - start.x) < d.width + 2 && Math.abs(p.y - start.y) < d.height + 2) ||
          ++nearby >= 2
        )
          return true
      }
      return false
    }
    if (!b.starts.some(crowded)) return b.starts
    const plans = !this.gaps.size ? publicTerrain(b).bases : undefined
    const key = JSON.stringify([movement, d.width, d.height, b.units[yard]!.movement])
    const saved = plans?.get(key)
    if (saved) return saved
    const sites: Point[] = []
    const blocked = occupied(b, [], b.minerals, this.gaps, b.sites)
    const roads = placementMask(b, [], [], this.gaps, b.sites)
    type Plot = { at: Point; score: number; penalty: number }
    const alternatives = new Map<Point, Plot[]>()
    for (const start of b.starts) {
      if (!crowded(start)) {
        sites.push(start)
        continue
      }
      const plots: Plot[] = []
      const groups: Point[] = []
      const candidates = b.minerals
        .filter((p) => dist(start, p) < 8100 && this.connected(movement, start, p))
        .sort((p, q) => dist(start, p) - dist(start, q))
      for (const mineral of candidates) {
        if (groups.some((p) => dist(p, mineral) < 36)) continue
        if (groups.length === 60) break
        groups.push(mineral)
        let best: Plot | undefined
        for (const p of ring(mineral, 1, 1, 6)) {
          const score = dist(p, start)
          if (
            (best && score >= best.score) ||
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
          if (!best || score + penalty < best.score) best = { at: p, score: score + penalty, penalty }
        }
        if (best) plots.push(best)
      }
      plots.sort((a, c) => a.score - c.score)
      sites.push(plots[0]?.at ?? start)
      if (plots.length > 1) alternatives.set(start, plots)
    }
    // A mineral patch just across a cliff can cost the whole opening.
    // Compare roads only for a substantial detour. Keep every other
    // player's reserved site and the space for follow-up construction.
    for (const [start, plots] of alternatives) {
      const car = { ...start, type: mcv }
      const first = plots[0]!
      const length = (p: Point) => this.roads.path(car, p, 0, roads)?.length ?? Infinity
      const drive = length(first.at)
      if (drive < Math.sqrt(dist(start, first.at)) + 10) continue
      const i = b.starts.indexOf(start)
      let limit = Math.min(drive - 10, drive * 0.8)
      for (const { at, penalty } of plots.slice(1, 13)) {
        if (penalty > first.penalty + 90 || sites.some((s, j) => i !== j && dist(s, at) < 28 ** 2))
          continue
        const travel = length(at)
        if (Number.isFinite(travel) && travel <= limit) {
          sites[i] = at
          limit = travel - 1
        }
      }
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
  private damage?: { report: NonNullable<Info['economy']>['bridgeDamage']; broken: number[] }
  private repair: { crew: number; group: number; approaching?: boolean } | undefined
  private repairAfter = 0
  // Derive lost routes solely from this seat's visible deck sections.
  // Finishing a repair can take the engineer out of sight of the break.
  // Try the route again until a visible gap contradicts that prediction.
  private observeBridges(
    h: NonNullable<Info['economy']>,
    mask: ReturnType<typeof sightIndex>,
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
    const crew = this.repair && my.find((r) => r.id === this.repair!.crew)
    const order = crew?.own?.order
    // The maneuver controller turns a repeated, blocked enter into a
    // move to the edge. The crew is still working on the same crossing.
    if (
      this.repair &&
      order?.kind === 'move' &&
      !crew?.own?.status?.mission &&
      this.b.repairHuts.some(
        (h) => h.group === this.repair!.group && dist(order.destination, h) <= 5 ** 2,
      )
    )
      this.repair.approaching = true
    if (this.repair?.approaching && !crew) {
      this.repairAfter = this.last + 1800
      this.repair = undefined
    }
    if (this.repair && !this.repair.approaching && crew?.own?.status?.mission?.kind !== 'enter') {
      for (const k of this.gaps)
        if (bridges[k]!.group === this.repair.group) {
          if (this.campaign && (h.bridgeDamage[k] ?? 0) >= bridgeStrength) {
            const blocked = crew?.own?.status?.pathBlocked
            this.repairAfter = this.last + (blocked ? 180 : 1800)
          }
          this.gaps.delete(k)
          dirty = true
        }
      this.repair = undefined
    }
    const blind =
      h.satellite && this.gaps.size ? sightIndex(h.blind, this.b.width * this.b.tiles.length) : undefined
    for (const k of this.gaps) {
      if ((mask.has(k) || (blind && !blind.has(k))) && (h.bridgeDamage[k] ?? 0) < bridgeStrength) {
        for (const cell of bridges[k]!.keys) this.gaps.delete(cell)
        dirty = true
      }
    }
    // The authorized bridge report is often identical across turns. Even
    // then, reapply it after a shroud reset or a predicted repair.
    const report = h.bridgeDamage
    if (this.damage?.report !== report || !Object.isFrozen(report)) {
      const broken = Object.keys(report)
        .map(Number)
        .filter((k) => report[k]! >= bridgeStrength)
      this.damage = { report, broken }
    }
    for (const k of this.damage.broken) {
      if (this.gaps.has(k)) continue
      for (const cell of bridges[k]!.keys) this.gaps.add(cell)
      dirty = true
    }
    if (dirty) this.zones.clear()
  }
  private regions(movement: string) {
    let test = this.zones.get(movement)
    if (!test) {
      const blocked = movement !== 'air' && this.gaps.size ? this.gaps : undefined
      test = publicTerrain(this.b).zones(movement, blocked)
      this.zones.set(movement, test)
    }
    return test
  }
  private connected(movement: string, from: Point, to: Point) {
    return this.regions(movement)(from, to)
  }
  readonly campaign: Campaign | undefined
  readonly roads: Roads
  private readonly tanks = new Map<string, string>()
  private readonly oilMode: boolean
  constructor(
    private readonly seat: BotSeat,
    private readonly b: Briefing,
    readonly cadence = 15,
    private readonly style: Strategy = 'classic',
  ) {
    this.roads = new Roads(b, publicTerrain(b).zones)
    // The briefing is fixed. Keep the first tank in catalogue order
    // per side, including sides acquired through a captured factory.
    let yard = false,
      processor = false
    for (const [id, d] of Object.entries(b.products)) {
      const tags = b.units[id]!.tags
      if (['allies', 'soviet', 'yuri'].includes(d.faction) && tags.includes('yard')) yard = true
      if (!this.tanks.has(d.faction) && tags.includes('tank')) this.tanks.set(d.faction, id)
      if (d.tech >= 0 && d.tech <= 10 && d.provides.includes('proc')) processor = true
    }
    this.oilMode = !processor
    // Keep the generic controller for small scenarios without the skirmish roster.
    if (yard) this.campaign = new Campaign(b, cadence)
  }
  // Only decisions and knowledge belonging to this seat survive a restore.
  // The public terrain cache and derived connectivity functions are rebuilt.
  save(): Json {
    const xy = (p: Point) => [p.x, p.y]
    return {
      ...(this.campaign ? { campaign: this.campaign.save() } : {}),
      tried: [...this.tried],
      ...(this.clearing.size && { clearing: [...this.clearing] }),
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
      repairAfter: this.repairAfter,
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
    this.clearing.clear()
    for (const item of list(data.clearing ?? [])) {
      const [lane, start] = list(item)
      check(lane === 'structure' || lane === 'defense', 'INVALID_CLEARING')
      this.clearing.set(lane, integer(start, 'start'))
    }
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
    this.repairAfter = integer(data.repairAfter ?? 0, 'repairAfter')
    check(
      r === null || (record(r) && (r.approaching === undefined || typeof r.approaching === 'boolean')),
      'INVALID_BOT_REPAIR',
    )
    this.repair =
      r === null
        ? undefined
        : {
            crew: integer(r.crew, 'crew', 1),
            group: integer(r.group, 'bridge'),
            ...(r.approaching ? { approaching: true } : {}),
          }
    this.zones.clear()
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
    const force = forces(b, rows)
    const { my, tag: role, has, count } = force
    // Walls survive elimination. They still occupy cells in rows, but must
    // neither pin the army's last known objective nor reset its search timer.
    const enemy = rows.filter(
      (r) => r.owner && !partners(b.teams, r.owner, player) && !force.profile[r.type]!.wall,
    )
    // Mining, recovery and emergency spending all see the same job head.
    // A second cancellation would refund the next job in that lane.
    let cancelled: Set<string> | undefined
    const send = (type: string, payload: PlayerIntent['payload']) => {
      if (type === 'build:cancel' && typeof payload.lane === 'string') {
        if (cancelled?.has(payload.lane)) return
        cancelled ??= new Set()
        cancelled.add(payload.lane)
      }
      this.seat.input.submit({ type, payload })
    }
    // Selling frees the controller immediately. Re-query prerequisites
    // next decision before spending the refund or using a captured factory.
    const captives = my.filter(
      (r) =>
        r.combat?.controlled &&
        building(products[r.type]!) &&
        products[r.type]!.sellable &&
        !role(r.type, 'yard') &&
        !(role(r.type, 'tankbunker') && r.combat.passengers) &&
        !r.combat.construction,
    )
    if (captives.length) {
      for (const r of captives) send('order:sell', { entity: r.id })
      return
    }
    const mask = sightIndex(info.visible, b.width * b.tiles.length)
    this.observeBridges(h, mask, my, previous)
    if (tick === 0 && count('mcv') === 1) {
      const car = my.find((u) => role(u.type, 'mcv'))!
      this.bases = this.plan(car.type)
      const plan = mapPlan(b, this.style, player)
      const at = firstYard(b, plan, car, rows, h.credits, (p) =>
        this.connected(units[car.type]!.movement, car, p),
      )
      if (at) {
        // Land Rush pads can shift in short-handed games. A point on
        // the same island can still require a trip around several cliffs.
        if (
          !plan?.settle ||
          !dist(car, at) ||
          (this.roads.path(car, at, 0, placementMask(b, [], [], this.gaps, b.sites))?.length ??
            Infinity) <= 85
        )
          this.bases = this.bases.map((p, i) => (i === player - 1 ? at : p))
      }
    }
    const bases = this.bases ?? b.starts
    const spawn = bases[player - 1]
    // Capturing an older yard must not move the home perimeter away
    // from the barracks, repair crews and vehicle staging area.
    const isYard = (r: Row) => force.profile[r.type]!.yard
    const yard =
      this.campaign && spawn && count('yard') > 1
        ? my.filter(isYard).sort((a, c) => dist(middle(a, b), spawn) - dist(middle(c, b), spawn))[0]
        : my.find(isYard)
    const home = yard ? middle(yard, b) : (spawn ?? my[0])
    if (!home) return
    for (const unit of my)
      if (
        (!this.campaign || (!yard && tick < 1800 && count('mcv') === 1)) &&
        role(unit.type, 'mcv') &&
        unit.own?.order.kind === 'idle'
      ) {
        if (!yard && this.bases && dist(home, unit) > 0 && this.departure < 3 && tick < 1800) {
          this.departure++
          send('order:move', { entity: unit.id, x: home.x, y: home.y })
        } else if (!yard && (++this.attempts > 2 || (this.departure > 0 && tick < 1800))) {
          // The intended footprint may be occupied or new ore may have grown.
          const dest = this.replacement(unit, rows, h)
          if (dest) {
            // Commit to the replacement. The cached opening plan is
            // shared by all seats, so only replace this player's entry.
            this.bases = bases.map((p, i) => (i === player - 1 ? dest : p))
            this.departure = 0
            send('order:move', { entity: unit.id, ...dest })
          } else send('order:deploy', { entity: unit.id })
          if (dest || this.attempts > 2) this.attempts = 0
        } else send('order:deploy', { entity: unit.id })
      }
    const destinations = bases
      .filter((_, idx) => !partners(b.teams, idx + 1, player) && !h.eliminatedPlayers.includes(idx + 1))
      .sort((a, p) => dist(a, home) - dist(p, home))
    const inAir = (r: Row) =>
      !!r.combat?.landing || (units[r.type]!.movement === 'air' && !r.combat?.parked)
    const contacts = new Set<number>(),
      groundTargets: Row[] = []
    let nearest: Point | undefined,
      bestRange = Infinity
    for (const r of enemy) {
      contacts.add(r.id)
      const site = building(products[r.type]!)
      if (site) this.objectives.set(r.id, middle(r, b))
      if (inAir(r)) continue
      groundTargets.push(r)
      if (this.campaign && site && !role(r.type, 'insignificant')) {
        const range = dist(home, r)
        if (range < bestRange) {
          nearest = r
          bestRange = range
        }
      }
    }
    for (const [key, p] of this.objectives)
      if (!contacts.has(key) && mask.has(p.x + p.y * b.width)) this.objectives.delete(key)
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
    if (!nearest)
      for (const p of this.objectives.values()) {
        const range = dist(home, p)
        if (range < bestRange) {
          nearest = p
          bestRange = range
        }
      }
    const target = nearest ?? this.reconnaissance ?? start ?? home
    if (tick - this.survey > 1800) {
      this.survey = tick
      this.nextTarget++
    }
    const available = h.available.filter((id) => !h.locked[id])
    const select = (lane: Lane, fn: (id: string) => boolean) => {
      let choice: string | undefined,
        cost = Infinity
      for (const id of available) {
        if (products[id]!.group !== lane || !fn(id)) continue
        if (units[id]!.cost < cost) {
          choice = id
          cost = units[id]!.cost
        }
      }
      return choice
    }
    const job = (lane: Lane) => h.queues[lane][0]
    const queue = (lane: Lane, id: string | undefined) => {
      if (id && !job(lane) && h.credits >= Math.min(300, units[id]!.cost))
        send('build:queue', { type: id })
    }
    const field = front(
      b,
      this.style,
      tick,
      info,
      rows,
      home,
      destinations,
      target,
      (mode) => this.regions(mode),
      send,
      this.gaps,
      this.roads,
      mask,
      force,
      enemy,
    )
    this.campaign?.mining.inspect(field, this.oilMode)
    this.campaign?.watchAir(field)
    if (this.tried.size && this.campaign)
      for (const r of my)
        if (building(products[r.type]!)) this.tried.delete(r.type + ':' + (r.y * b.width + r.x))
    for (const lane of ['structure', 'defense'] as const) {
      if (cancelled?.has(lane)) continue
      const head = job(lane)
      if (!head || head.work < products[head.type]!.time * 1000) {
        this.clearing.delete(lane)
        continue
      }
      let at = site(field, head.type, !!this.campaign, this.tried)
      const wall = role(head.type, 'wall')
      const start = this.clearing.get(lane) ?? tick
      if (
        this.campaign &&
        (!at || wall) &&
        tick - start < 450 &&
        makeRoom(field, head.type, this.tried)
      ) {
        this.clearing.set(lane, start)
        continue
      }
      // A paid corner can disappear between two decisions before we
      // observe its completion. Retry a lone legal breach once, only
      // after exhausting alternatives, never indefinitely on a bad cell.
      if (this.campaign && wall && !at && this.tried.size && !this.clearing.has(lane)) {
        at = site(field, head.type, true)
        if (at) this.clearing.set(lane, tick)
      } else this.clearing.delete(lane)
      if (at) {
        if (this.campaign || !wall) this.tried.add(head.type + ':' + (at.y * b.width + at.x))
        // A defense and a structure may finish in the same step.
        if (this.campaign)
          for (const p of footprint(at, products[head.type]!)) {
            const key = p.y * b.width + p.x
            field.reserve(key)
          }
        send('build:place', { type: head.type, ...at })
      } else {
        send('build:cancel', { lane })
        if (lane === 'structure') this.campaign?.noPlot(head.type, tick)
        this.tried.clear()
      }
    }
    const provide = (name: string) => select('structure', (id) => products[id]!.provides.includes(name))
    const miners = my.filter((r) => role(r.type, 'miner') && !role(r.type, 'worker'))
    const stranded =
      this.campaign &&
      miners.some((r) => !role(r.type, 'slave-mine')) &&
      !my.some((r) => field.truckDepot(r.type))
        ? select('structure', field.truckDepot)
        : undefined
    const extractor = stranded ?? (this.campaign ? field.find('structure', 'proc') : provide('proc'))
    const fieldBase = count('refinery') > 0 || miners.some((r) => role(r.type, 'slave-mine'))
    const rollout = !!this.campaign && my.some((r) => products[r.type]!.bonus && r.combat?.construction)
    const missingEconomy =
      !rollout &&
      (!!stranded || !fieldBase || (!miners.length && !has('factory') && !count('slave-mine'))) &&
      !!extractor
    const ground = this.tanks.get(h.faction)
    const island = !!ground && !this.connected(units[ground]!.movement, home, target)
    const oilMode = this.oilMode
    const pendingMine = job('structure')?.type
    const replacing = pendingMine && products[pendingMine]!.bonus && role(pendingMine, 'refinery')
    const replacement =
      replacing && !miners.length && !rollout
        ? pendingMine
        : missingEconomy
          ? extractor
          : !rollout && !miners.length && !count('slave-mine')
            ? select('vehicle', (id) => role(id, 'miner'))
            : undefined
    // built also counts infantry. A finished dog does not turn a funded first
    // refinery into an emergency and must not freeze the infantry lane.
    const opening = this.campaign && !h.harvested && !has('factory') && h.credits >= 3000
    const depleted = !!this.campaign && !oilMode && !rollout && oilRecovery(field)
    const rescue =
      !opening &&
      !depleted &&
      !oilMode &&
      (h.fundsPerPeriod <= 12 || (h.harvested && h.fields.length)) &&
      replacement &&
      (slots(field, products[replacement]!.group) > 0 || essentialDock(field, replacement)) &&
      (h.built >= 3 || fieldBase || stranded)
        ? replacement
        : undefined
    this.savings = rescue ? this.savings + this.cadence : 0
    let satelliteSale: number | undefined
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
      if (h.credits + refund + 6 * h.fundsPerPeriod < remaining && this.savings >= 120) {
        const cash = h.credits + refund + (job(lane)?.type === rescue ? job(lane)!.paid : 0)
        const sale = emergencySale(field, extractor, !miners.length, cash)
        if (sale) {
          // The refund comes later, but a satellite loses sight as soon
          // as the sale starts. Use the current contacts before selling it.
          if (this.campaign && !sale.replan && h.satellite && role(sale.asset.type, 'satellite')) {
            satelliteSale = sale.asset.id
            field.assigned.add(satelliteSale)
          } else field.issue(sale.asset, 'order:sell')
          this.savings = 0
          if (sale.replan) return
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
    const repairing = this.repair && my.find((r) => r.id === this.repair!.crew)
    const huts = field.damagedHuts
    const stuck = repairing && field.idle(repairing) && repairing.own?.status?.pathBlocked
    const idleCrew =
      repairing && !stuck
        ? [repairing]
        : this.campaign && !huts.length
          ? []
          : my.filter(
              (r) =>
                role(r.type, 'engineer') &&
                (!this.campaign ||
                  (field.idle(r) &&
                    field.ready(r) &&
                    !field.assigned.has(r.id) &&
                    (r === repairing || field.near(r) || huts.some((h) => dist(h, r) <= 16 ** 2)))),
            )
    let engineer = idleCrew[0]
    const crew = select('infantry', (id) => role(id, 'engineer'))
    const key = (p: Point) => p.x + p.y * b.width
    const sites = b.sites.filter(
      (p) => claimable(products[p.type]!) && (!oilMode || products[p.type]!.income),
    )
    const foot = engineer ? units[engineer.type]!.movement : crew ? units[crew]!.movement : 'foot'
    let destination: Point | undefined,
      bridgeGroup: number | undefined,
      contact: Row | undefined,
      best = Infinity
    const route = this.campaign && this.gaps.size ? passage(field, foot, 'bridge') : undefined
    // Bridge repairs are separate from neutral captures. Recheck a live
    // entry when an enemy column arrives along the previously clear road.
    const mission = repairing?.own?.status?.mission
    if (repairing && route && mission?.kind === 'enter') {
      field.assigned.add(repairing.id)
      const hut = rows.find((r) => r.id === mission.target)
      if (hut) {
        const box = products[hut.type]!
        const open = [...ring(hut, box.width, box.height)].some((p) => route(repairing, p) === p)
        if (!open) {
          field.issue(repairing, 'order:stop')
          this.repair = undefined
          this.repairAfter = tick + 1800
        }
      }
    }
    const budget =
      this.campaign && huts.length && crew && !engineer && !rescue && !oilMode
        ? repairBudget(field, crew)
        : undefined
    if (
      huts.length &&
      (!rescue || (this.campaign && engineer)) &&
      (!this.repair || this.repair.approaching) &&
      (engineer || crew) &&
      (!this.campaign || (tick >= this.repairAfter && canDispatch(field, !!engineer, !!budget)))
    ) {
      const task = bridgeTask(field, idleCrew, foot, island, this.repair?.group, route, !!budget)
      if (task) ({ destination, contact, bridgeGroup, engineer } = task)
    }
    if (this.repair?.approaching && !destination) {
      if (repairing && !field.idle(repairing)) field.issue(repairing, 'order:stop')
      this.repair = undefined
      this.repairAfter = tick + 1800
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
      // Keep ownership of a long approach until the engineer is close
      // enough to enter. This also survives a maneuver's final sidestep.
      const moving = engineer.own?.order.kind === 'move'
      const approach =
        this.campaign &&
        bridgeGroup !== undefined &&
        dist(engineer, destination) > (moving || this.repair?.approaching ? 3 : 24) ** 2
      if (contact && !approach) {
        send('order:enter', { entity: engineer.id, target: contact.id })
        if (bridgeGroup !== undefined) this.repair = { crew: engineer.id, group: bridgeGroup }
      } else if (bridgeGroup !== undefined && this.campaign) {
        this.repair = { crew: engineer.id, group: bridgeGroup, approaching: true }
        field.move(engineer, destination)
      } else if (engineer.own?.order.kind === 'idle')
        send('order:move', { entity: engineer.id, x: destination.x, y: destination.y })
    }
    if (this.campaign) {
      const emergency = budget && bridgeGroup !== undefined && !engineer
      if (emergency && budget !== 'training') {
        if (typeof budget === 'object') {
          send('build:cancel', { lane: budget.lane })
          if (budget.sell) field.issue(budget.sell, 'order:sell')
        }
        field.plan(crew)
      }
      this.campaign.step(
        field,
        oilMode,
        !!rescue || depleted || !!emergency,
        bridgeGroup !== undefined ? engineer : undefined,
        bridgeGroup !== undefined && !engineer,
      )
      if (satelliteSale !== undefined) send('order:sell', { entity: satelliteSale })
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
        !(spec.special === 'storm' && h.storm) &&
        !(spec.special === 'control' && h.dominatorUntil) &&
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
    const structures = groundTargets.filter((r) => building(products[r.type]!))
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
