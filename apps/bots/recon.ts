import { footprint, neighbors, partners, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { claimable, distance, validMatchup, type Front, type TryEntry } from './front.js'
import { passage } from './routes.js'
import { coverage, type Cover } from './column.js'

type Site = Point & { type: string; key: number; score: number; approach: Point }
type Assignment = { site: number; until: number }

// Keep the last few destinations even if the dog never gets close enough
// to reveal them. A casualty must not send its replacement down the same
// road. Remember charted sectors separately from current line of sight.
function scoutGoal(f: Front, scout: Row, recent: Point[], chart: ReadonlySet<number>, sites: Site[]) {
  const { b, starts, visible } = f
  const movement = f.units[scout.type]!.movement
  const friends = f.teammates.filter((r) => f.tag(r.type, 'scout'))
  let best: Point | undefined,
    score = -Infinity
  const consider = (p: Point, value: number) => {
    if (
      p.x < 0 ||
      p.y < 0 ||
      p.x >= b.width ||
      p.y >= b.tiles.length ||
      visible(p) ||
      !f.connected(movement, scout, p) ||
      distance(p, scout) < 6 ** 2 ||
      f.foundations().has(p.y * b.width + p.x)
    )
      return
    let merit = value - Math.sqrt(distance(scout, p)) * 0.36
    if (chart.has(sector(b.width, p))) merit -= 50
    for (const q of recent) {
      merit -= Math.max(0, 18 - Math.sqrt(distance(p, q))) * 3
      // Two different goals may still lie on the same exposed road.
      if (f.near(scout) && distance(q, f.home) > 16 ** 2) {
        const dot = (p.x - f.home.x) * (q.x - f.home.x) + (p.y - f.home.y) * (q.y - f.home.y)
        if (dot > 0 && dot * dot > 0.94 * distance(q, f.home) * distance(p, f.home)) merit -= 30
      }
    }
    if (friends.some((r) => distance(p, r) < 12 ** 2)) merit -= 40
    if (merit <= score) return
    if (f.armedEnemies.some((r) => distance(p, r) < (f.profile[r.type]!.range + 3) ** 2)) merit -= 45
    if (merit > score) {
      best = p
      score = merit
    }
  }
  for (const p of starts) {
    consider(p, 80)
    for (const n of [10, 18])
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1])
          if (dx || dy) consider({ x: p.x + dx * n, y: p.y + dy * n }, n === 10 ? 65 : 51)
  }
  for (const site of sites) consider(site.approach, 45)
  // Sample deposits rather than iterating every cell of a large ore field.
  for (let i = 0; i < b.minerals.length; i += Math.max(1, Math.ceil(b.minerals.length / 40)))
    consider(b.minerals[i]!, 36)
  if (score < 20)
    for (let y = 4; y < b.tiles.length; y += 12)
      for (let x = 4; x < b.width; x += 12) consider({ x, y }, 20)
  return best
}

const sector = (width: number, p: Point) => Math.floor(p.y / 8) * width + Math.floor(p.x / 8)

function survey(f: Front) {
  const { b, home, starts, products, tag, connected } = f
  const sites: Site[] = []
  for (const p of b.sites) {
    const d = products[p.type]!
    if (!claimable(d)) continue
    // Aim at a reachable edge, even for a foundation on impassable terrain.
    const edge = [...ring(p, d.width, d.height)].filter((q) => connected('foot', home, q))
    const approach = edge.sort((a, c) => distance(a, home) - distance(c, home))[0]
    if (!approach) continue
    const ours = Math.sqrt(distance(home, approach))
    let theirs = Infinity
    for (const start of starts)
      if (connected('foot', start, approach))
        theirs = Math.min(theirs, Math.sqrt(distance(start, approach)))
    const value =
      d.income || f.profile[p.type]!.factory
        ? 32
        : d.special === 'airdrop'
          ? 25
          : d.power > 0
            ? 20
            : d.provides.includes('workshop') || tag(p.type, 'depot')
              ? 18
              : tag(p.type, 'tech-site')
                ? 14
                : 0
    const risk = Math.max(0, ours - theirs) * 1.6 + (theirs < 16 ? 25 : 0)
    sites.push({ ...p, key: p.y * b.width + p.x, score: ours + risk - value, approach })
  }
  return sites.sort((a, b) => a.score - b.score)
}

// Flood outwards from the engineer's entry cells. A single open gate
// is enough. Only shoot an observed obstruction on a sealed perimeter.
function breach(f: Front, site: Site, reserve: boolean) {
  const { b, products, tag } = f
  const d = products[site.type]!
  const solid = f.foundations()
  const cells = [...ring(site, d.width, d.height)]
  const seen = new Set<number>()
  const edge = new Map<number, Point>()
  for (const at of cells) {
    const k = at.y * b.width + at.x
    if (seen.has(k) || !b.tiles[at.y]?.[at.x]) continue
    seen.add(k)
    if (!f.connected('foot', f.home, at)) continue
    if (solid.has(k)) {
      edge.set(k, at)
      continue
    }
    if (
      at.x <= site.x - 6 ||
      at.y <= site.y - 6 ||
      at.x >= site.x + d.width + 5 ||
      at.y >= site.y + d.height + 5
    )
      return false
    for (const [dx, dy] of neighbors) cells.push({ x: at.x + dx, y: at.y + dy })
  }
  const obstacles: { point: Point; unit?: Row }[] = []
  for (const r of f.rows) {
    if (r.owner || r.combat?.shield || tag(r.type, 'invulnerable')) continue
    const box = products[r.type]!
    if (
      !tag(r.type, 'wall') &&
      (box.group !== 'civilian' || box.capturable || tag(r.type, 'tech-site') || tag(r.type, 'repairhut'))
    )
      continue
    for (const p of footprint(r, box))
      if (edge.has(p.y * b.width + p.x)) {
        obstacles.push({ point: p, unit: r })
        break
      }
  }
  for (const [k, p] of edge) if (f.visible(p) && b.obstacles.includes(k)) obstacles.push({ point: p })
  if (!obstacles.length) return false
  if (f.threats.length) return true
  const target = obstacles.sort((a, b) => distance(a.point, f.home) - distance(b.point, f.home))[0]!
  const pierces = (type: string) =>
    tag(type, 'tank') && f.units[type]!.weapons.some((id) => b.weapons[id]?.breach)
  const tanks = f.armor
    .filter(
      (r) =>
        pierces(r.type) &&
        !f.assigned.has(r.id) &&
        r.hp * 2 >= r.maxHp &&
        f.connected(f.units[r.type]!.movement, r, target.point),
    )
    .sort((a, b) => distance(a, target.point) - distance(b, target.point))
  if (!reserve && !tanks.length && !f.my.some((r) => pierces(r.type)) && f.h.credits >= 1200)
    f.plan(f.choices.find(pierces))
  for (const tank of tanks.slice(0, 2)) {
    const o = tank.own!.order
    f.assigned.add(tank.id)
    if (target.unit) {
      if (o.kind !== 'attack' || o.target !== target.unit.id)
        f.issue(tank, 'order:attack', { target: target.unit.id })
    } else if (o.kind !== 'bombard' || distance(o.destination, target.point) > 0)
      f.issue(tank, 'order:bombard', { ...target.point, obstacle: true })
  }
  return true
}

export class Recon {
  // Only the fixed geography is cached. Ownership, failed approaches,
  // sight and escort risks belong to this particular observer.
  private sites: Site[] | undefined
  private origin = ''
  private readonly tasks = new Map<number, Assignment>()
  private readonly avoid = new Map<number, number>()
  private readonly surveyed = new Set<number>()
  private readonly chart = new Set<number>()
  private readonly recent: Point[] = []
  readonly cover = new Map<number, Cover & { until: number }>()
  private runner = 0
  private nextScout = 0
  private nextGuard = 0
  private raidAfter = 0
  save(): Json {
    return {
      tasks: [...this.tasks].map(([id, a]) => [id, a.site, a.until]),
      avoid: [...this.avoid],
      surveyed: [...this.surveyed],
      chart: [...this.chart],
      recent: this.recent.map((p) => [p.x, p.y]),
      cover: [...this.cover].map(([id, d]) => [id, d.at.x, d.at.y, d.range, d.weight, d.until]),
      runner: this.runner,
      nextScout: this.nextScout,
      nextGuard: this.nextGuard,
      raidAfter: this.raidAfter,
    }
  }
  restore(data: Json) {
    check(
      record(data) &&
        Array.isArray(data.tasks) &&
        Array.isArray(data.avoid) &&
        Array.isArray(data.surveyed),
      'INVALID_RECON',
    )
    this.sites = undefined
    this.tasks.clear()
    this.avoid.clear()
    this.surveyed.clear()
    this.chart.clear()
    this.recent.length = 0
    this.cover.clear()
    const cover = data.cover ?? []
    check(Array.isArray(cover) && cover.length <= 128, 'INVALID_COVER')
    for (const entry of cover) {
      check(Array.isArray(entry), 'INVALID_COVER')
      this.cover.set(integer(entry[0], 'id', 1), {
        at: { x: integer(entry[1], 'x'), y: integer(entry[2], 'y') },
        range: integer(entry[3], 'range', 1),
        weight: integer(entry[4], 'weight'),
        until: integer(entry[5], 'until'),
      })
    }
    const chart = data.chart ?? [],
      recent = data.recent ?? []
    check(Array.isArray(chart) && Array.isArray(recent) && recent.length <= 6, 'INVALID_SCOUT_MAP')
    for (const cell of chart) this.chart.add(integer(cell, 'sector'))
    for (const point of recent) {
      check(Array.isArray(point), 'INVALID_SCOUT_POINT')
      this.recent.push({ x: integer(point[0], 'x'), y: integer(point[1], 'y') })
    }
    for (const a of data.tasks) {
      check(Array.isArray(a), 'INVALID_RECON_TASK')
      this.tasks.set(integer(a[0], 'crew', 1), {
        site: integer(a[1], 'site'),
        until: integer(a[2], 'until'),
      })
    }
    for (const a of data.avoid) {
      check(Array.isArray(a), 'INVALID_RECON_RETRY')
      this.avoid.set(integer(a[0], 'site'), integer(a[1], 'until'))
    }
    for (const k of data.surveyed) this.surveyed.add(integer(k, 'surveyed'))
    this.runner = integer(data.runner ?? 0, 'runner')
    this.nextScout = integer(data.nextScout, 'nextScout')
    this.nextGuard = integer(data.nextGuard, 'nextGuard')
    this.raidAfter = integer(data.raidAfter ?? 0, 'raidAfter')
  }

  // One early foot raid against a visible, open neighbour. A failed
  // attempt is not a standing order to feed the same dog more engineers.
  private rush(f: Front) {
    const { h, tick, home, tag } = f
    if (
      tick < this.raidAfter ||
      tick > 6500 ||
      !f.has('barracks') ||
      f.threats.length >= 2 ||
      !f.starts.some((p) => distance(home, p) <= 34 ** 2 && f.connected('foot', home, p))
    )
      return
    const crew = f.my.filter((u) => tag(u.type, 'engineer') && !f.assigned.has(u.id))
    const engineer = crew.find((u) => f.ready(u) && f.idle(u) && f.near(u) && !this.tasks.has(u.id))
    if (!engineer && (crew.length || h.credits < 2200 || h.queues.infantry.length)) return
    const rank = (r: Row) =>
      tag(r.type, 'yard') ? 3 : f.products[r.type]!.power > 0 ? 2 : tag(r.type, 'refinery') ? 1 : 0
    const route = passage(f, 'foot', 'engineer')
    const from = engineer ?? home
    const targets = f.enemies
      .filter(
        (r) =>
          distance(home, r) <= 35 ** 2 &&
          rank(r) > 0 &&
          f.products[r.type]!.capturable &&
          !r.combat?.shield &&
          !r.combat?.construction?.reverse &&
          !r.combat?.controlled &&
          !r.combat?.c4 &&
          !f.teammates.some((u) => tag(u.type, 'engineer') && distance(u, r) < 9 ** 2),
      )
      .sort((a, b) => rank(b) - rank(a) || distance(from, a) - distance(from, b))
    for (const target of targets) {
      const d = f.products[target.type]!
      const edge = [...ring(target, d.width, d.height)]
        .sort((a, b) => distance(from, a) - distance(from, b))
        .find((p) => !f.foundations().has(p.y * f.b.width + p.x) && route(from, p) === p)
      if (!edge) continue
      if (engineer) {
        f.issue(engineer, 'order:enter', { target: target.id })
        this.raidAfter = tick + 4200
      } else f.plan(f.find('infantry', 'engineer'))
      return
    }
  }

  step(f: Front, oil: boolean, repair: boolean, reserve: boolean, tryEntry: TryEntry) {
    const {
      tick,
      b,
      h,
      visible,
      starts,
      home,
      my,
      enemies,
      rows,
      tag,
      products,
      find,
      plan,
      near,
      issue,
      move,
      ready,
    } = f
    const origin = JSON.stringify([home, ...starts])
    // A lost scout's last sighting can still inform a flank. Clear any
    // contact contradicted by fresh vision. Never issue orders by memory.
    for (const [id, d] of this.cover) if (tick >= d.until || visible(d.at)) this.cover.delete(id)
    if (!h.satellite)
      for (const e of f.armedEnemies) {
        const tower = products[e.type]!.group === 'defense'
        if (!tower && !e.combat?.deployed) continue
        const d = coverage(f, e)
        if (d && (this.cover.size < 128 || this.cover.has(e.id)))
          this.cover.set(e.id, { ...d, until: tick + (tower ? 12000 : 3000) })
      }
    if (origin !== this.origin) this.sites = undefined
    this.origin = origin
    const sites = (this.sites ??= survey(f))
    const route = passage(f, 'foot')
    const key = (p: Point) => p.y * b.width + p.x
    const contacts = new Map(rows.filter((r) => products[r.type]!.capturable).map((r) => [key(r), r]))
    const available: Site[] = []
    const used = new Set<number>()
    const strategic = (s: Site) => tag(s.type, 'tech-site') || f.profile[s.type]!.factory
    for (const site of sites) {
      const target = contacts.get(site.key)
      if (
        (!target && visible(site)) ||
        (target?.owner && partners(b.teams, target.owner, f.info.player))
      ) {
        this.surveyed.add(site.key)
        continue
      }
      if (target) this.surveyed.delete(site.key)
      // Do not spend an endless stream of engineers trading the same derrick.
      if (target?.owner && oil && h.fundsPerPeriod && (h.credits < 1600 || f.force.length < 3)) continue
      const reclaim = !!target?.owner && strategic(site)
      if (
        target?.owner &&
        !oil &&
        (h.credits < (reclaim ? 950 : 2000) ||
          distance(home, site) > (reclaim ? 85 : 50) ** 2 ||
          tick < (reclaim ? 1800 : 5500))
      )
        continue
      if (this.surveyed.has(site.key) || (this.avoid.get(site.key) ?? 0) > tick) continue
      if (oil && !products[site.type]!.income && h.fundsPerPeriod === 0) continue
      if (site.score > (oil ? 85 : reclaim ? 65 : tick < 9000 ? 25 : 55)) continue
      // A wide factory can open behind our lines even if its far corner
      // is close to a scout on the other side of the pass. Check the
      // entry side. The route check below still tests actual weapon ranges.
      const factory = f.profile[site.type]!.factory
      const entry = factory ? site.approach : site
      // A rear factory can share a small plateau with a rival. Use the
      // actual approach hazard test instead of vetoing it for a distant gun.
      const local = factory && !target?.owner && distance(home, entry) <= 12 ** 2
      const danger = enemies.some(
        (r) =>
          f.armed(r) &&
          distance(entry, r) < (local || (factory && tag(r.type, 'scout')) ? 6 : 11) ** 2 &&
          r !== target,
      )
      if (danger && !f.force.some((r) => distance(r, site) < 9 ** 2)) continue
      if (!route(home, site.approach)) continue
      if (target && !target.owner && breach(f, site, reserve)) {
        for (const [id, a] of this.tasks)
          if (a.site === site.key) {
            this.tasks.delete(id)
            const crew = my.find((r) => r.id === id)
            if (
              crew &&
              ready(crew) &&
              (crew.own?.order.kind === 'move' || crew.own?.status?.mission?.kind === 'enter')
            )
              issue(crew, 'order:stop')
          }
        continue
      }
      available.push(site)
    }
    const nearbyFactory = (s: Site) =>
      f.profile[s.type]!.factory && !contacts.get(s.key)?.owner && distance(home, s.approach) <= 25 ** 2
    const priorityOf = (s: Site) =>
      s.score -
      (contacts.get(s.key)?.owner && strategic(s) ? 18 : 0) -
      (!oil && !f.has('factory') && nearbyFactory(s) && distance(home, s.approach) <= 12 ** 2 ? 32 : 0)
    available.sort((a, b) => priorityOf(a) - priorityOf(b))
    if (!reserve && !oil && !repair && !available.some(nearbyFactory)) this.rush(f)
    const engineers = my.filter((r) => tag(r.type, 'engineer'))
    // Reserve one nearby site per allied engineer on approach. Allied
    // orders are private, so use only visible positions and motion.
    const partner = new Map<number, Row>()
    if (available.length)
      for (const ally of f.teammates) {
        if (!tag(ally.type, 'engineer')) continue
        const at = ally.combat?.moving ?? ally
        const closest = available
          .filter(
            (s) =>
              !used.has(s.key) &&
              distance(ally, s) < (at === ally ? 4 : 10) ** 2 &&
              distance(at, s) <= distance(ally, s),
          )
          .sort((a, b) => distance(at, a) - distance(at, b))[0]
        if (closest) {
          used.add(closest.key)
          partner.set(closest.key, ally)
        }
      }
    for (const [id, a] of this.tasks) {
      const r = engineers.find((u) => u.id === id)
      const site = available.find((s) => s.key === a.site)
      const ally = partner.get(a.site)
      // For simultaneous approaches use a stable tie break so that
      // both allies never yield the same site to one another.
      const yieldSite =
        site &&
        r &&
        ally &&
        (distance(ally, site) < distance(r, site) ||
          (distance(ally, site) === distance(r, site) && ally.id < r.id))
      const reassigned = f.assigned.has(id)
      if (!r || tick > a.until || !site || yieldSite || reassigned) {
        // Dropping the assignment alone leaves the engine walking into
        // the newly spotted defenders. Revoke only this mission.
        const mission = r?.own?.status?.mission
        if (
          r &&
          ready(r) &&
          !reassigned &&
          ((mission?.kind === 'enter' && mission.target === contacts.get(a.site)?.id) ||
            (!mission && r.own!.order.kind === 'move'))
        )
          issue(r, 'order:stop')
        if (!this.surveyed.has(a.site) && !yieldSite && !reassigned) this.avoid.set(a.site, tick + 2400)
        this.tasks.delete(id)
      } else used.add(a.site)
    }
    for (const r of engineers) {
      if (!ready(r) || f.assigned.has(r.id)) continue
      const mission = r.own!.status?.mission
      if (mission?.kind === 'enter' && !this.tasks.has(r.id)) continue
      const prior = this.tasks.get(r.id)
      const site = prior
        ? available.find((p) => p.key === prior.site)
        : available.find((p) => !used.has(p.key) && f.connected('foot', r, p.approach))
      if (!site) continue
      if (!prior)
        this.tasks.set(r.id, {
          site: site.key,
          until: tick + 1200 + Math.ceil(Math.sqrt(distance(r, site))) * 80,
        })
      used.add(site.key)
      f.assigned.add(r.id)
      const target = contacts.get(site.key)
      const via = route(r, site.approach, r)
      if (!via) {
        this.tasks.delete(r.id)
        this.avoid.set(site.key, tick + 1200)
        if (!f.idle(r)) issue(r, 'order:stop')
        continue
      }
      if (via !== site.approach) {
        move(r, via)
        continue
      }
      if (target && mission?.kind === 'enter' && mission.target === target.id) continue
      if (f.idle(r) && !tryEntry(r, site.key)) {
        this.tasks.delete(r.id)
        this.avoid.set(site.key, tick + 2400)
        continue
      }
      if (target) issue(r, 'order:enter', { target: target.id })
      else move(r, site.approach)
    }
    const want = available.find((s) => !used.has(s.key))
    const recapture = want && contacts.get(want.key)?.owner && strategic(want) && !f.threats.length
    const factory = want && nearbyFactory(want)
    const localOil =
      want && products[want.type]!.income && distance(want, home) < 33 ** 2 && h.credits > 3200
    // A stranded landing party cannot claim a mainland site. Only count
    // engineers with a land route when budgeting the next crew.
    const localCrew = engineers.filter((r) => f.connected('foot', r, home)).length
    // A second expedition can wait until the first defensive screen is up.
    const screen = h.faction === 'soviet' ? 10 : 4
    const reserveForMiner = !oil && !f.has('proc') && h.credits < 3500
    const needCrew =
      !!want &&
      !reserveForMiner &&
      (oil ||
        factory ||
        recapture ||
        localOil ||
        tick > 7500 ||
        (!localCrew && this.nextScout === 0 && !!products[want.type]!.income) ||
        f.force.length >= screen) &&
      localCrew < (oil ? 3 : tick < 7800 && !localOil ? 1 : 2) &&
      (oil ||
        (h.credits > (recapture ? 1100 : 1700) &&
          (!f.threats.length || factory || !!products[want.type]!.income)))
    const scout = find('infantry', 'scout')
    const dogs = my.filter((r) => tag(r.type, 'scout'))
    if (tick % 90 === 0 && !h.satellite) {
      for (let y = 4; y < b.tiles.length; y += 8)
        for (let x = 4; x < b.width; x += 8) {
          const key = sector(b.width, { x, y })
          if (!this.chart.has(key) && visible({ x, y })) this.chart.add(key)
        }
    }
    const explore = (r: Row) => {
      const order = r.own!.order
      if (
        order.kind === 'move' &&
        !r.own!.status?.pathBlocked &&
        distance(order.destination, r) > 5 ** 2 &&
        !visible(order.destination)
      ) {
        f.assigned.add(r.id)
        return
      }
      if (order.kind === 'attack' || (!f.idle(r) && order.kind !== 'move')) return
      const at = scoutGoal(f, r, this.recent, this.chart, available)
      if (!at) return
      this.recent.push(at)
      if (this.recent.length > 6) this.recent.shift()
      move(r, at)
    }
    // Keep the first visible infiltrator as the dogs' shared target.
    // The perimeter test only rules out bait across a nearby pass.
    const danger = enemies.find(
      (r) => near(r) && (tag(r.type, 'engineer') || tag(r.type, 'spy')) && f.threats.includes(r),
    )
    const unknown = starts.filter((p) => !visible(p) && f.connected('foot', home, p))
    const priority =
      unknown[0] ??
      (!enemies.some((r) => f.provides(r.type, 'barracks'))
        ? available.find((p) => !visible(p))?.approach
        : undefined)
    if (!reserve) {
      if (
        repair ||
        (needCrew && (oil || factory || (this.nextScout === 0 && products[want!.type]!.income)))
      )
        plan(find('infantry', 'engineer'))
      if (
        priority &&
        !dogs.length &&
        !reserveForMiner &&
        scout &&
        tick >= this.nextScout &&
        h.credits > 1800 &&
        !oil &&
        !h.satellite &&
        !f.threats.length
      ) {
        if (!f.queue.has('infantry') && !h.queues.infantry.length) this.nextScout = tick + 7200
        plan(scout)
      }
      if (needCrew) plan(find('infantry', 'engineer'))
      if (
        (danger || (f.has('factory') && h.credits > 2500 && f.style !== 'vanguard')) &&
        !dogs.some(near) &&
        tick >= this.nextGuard &&
        scout &&
        h.credits > 300 &&
        !h.queues.infantry.length &&
        !f.queue.has('infantry')
      ) {
        plan(scout)
        this.nextGuard = tick + 6000
      }
    }
    // Yuri lacks attack dogs. Detach a single fast ground fighter after
    // the first two defenders, and release it on contact or loss of sight.
    if (!scout && !dogs.length && priority && !h.satellite && !oil && !reserve && !f.threats.length) {
      const basic = find('infantry', 'basic')
      const fast = find('infantry', 'mutant')
      if (
        !this.nextScout &&
        basic &&
        fast &&
        f.units[fast]!.speed > f.units[basic]!.speed &&
        f.count('basic') >= 2 &&
        h.credits > 2400 &&
        !reserveForMiner
      ) {
        const unit = my.find((r) => r.type === fast && ready(r))
        if (unit) {
          this.runner = unit.id
          this.nextScout = tick + 7200
        } else if (!my.some((r) => r.type === fast)) plan(fast)
      }
      const runner = my.find((r) => r.id === this.runner)
      if (
        runner &&
        ready(runner) &&
        tick < this.nextScout &&
        !enemies.some((r) => f.armed(r) && distance(r, runner) < 8 ** 2)
      )
        explore(runner)
      else this.runner = 0
    } else this.runner = 0
    // A dog cannot bite the vehicle. Get to the exposed side of the yard
    // while the transport is approaching, before an engineer steps out.
    const incoming =
      !danger &&
      dogs.length &&
      f.threats.find(
        (r) => f.profile[r.type]!.carrier && r.combat?.passengers && distance(home, r) <= 15 ** 2,
      )
    if (incoming) {
      const yard = my.find((r) => f.profile[r.type]!.yard && distance(f.center(r), home) < 4)
      const dog = dogs
        .filter((r) => near(r) && ready(r) && r.own?.order.kind !== 'attack')
        .sort((a, b) => distance(a, incoming) - distance(b, incoming))[0]
      if (yard && dog) {
        const d = products[yard.type]!
        const at = [...ring(yard, d.width, d.height)]
          .sort((a, b) => distance(a, incoming) - distance(b, incoming))
          .find(
            (p) =>
              !distance(p, dog) || (!f.blocked().has(p.y * b.width + p.x) && f.connected('foot', dog, p)),
          )
        if (at) move(dog, at)
      }
    }
    // Keep a detector near production when a second dog is available.
    for (const [i, dog] of dogs.entries()) {
      if (!ready(dog) || f.assigned.has(dog.id)) continue
      f.assigned.add(dog.id)
      if (danger && near(dog) && validMatchup(b, dog, danger, h.bridgeDamage)) {
        const order = dog.own!.order
        if (order.kind !== 'attack' || order.target !== danger.id)
          issue(dog, 'order:attack', { target: danger.id })
      } else if (!i && !h.satellite && (priority || !near(dog) || dogs.length > 1)) {
        explore(dog)
      } else if (i && !near(dog)) move(dog, home)
    }
  }
}
