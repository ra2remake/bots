import { footprint, neighbors, partners, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { distance, type Front, type TryEntry } from './front.js'
import { passage } from './routes.js'

type Site = Point & { type: string; key: number; score: number; approach: Point }
type Assignment = { site: number; until: number }

function survey(f: Front) {
  const { b, home, starts, products, tag, connected } = f
  const sites: Site[] = []
  for (const p of b.sites) {
    const d = products[p.type]!
    if (!d.capturable || d.group !== 'civilian') continue
    // Aim at a reachable edge, even for a foundation on impassable terrain.
    const edge = [...ring(p, d.width, d.height)].filter((q) => connected('foot', home, q))
    const approach = edge.sort((a, c) => distance(a, home) - distance(c, home))[0]
    if (!approach) continue
    const ours = Math.sqrt(distance(home, approach))
    let theirs = Infinity
    for (const start of starts)
      if (connected('foot', start, approach))
        theirs = Math.min(theirs, Math.sqrt(distance(start, approach)))
    const value = d.income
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
  private runner = 0
  private nextScout = 0
  private nextGuard = 0
  save(): Json {
    return {
      tasks: [...this.tasks].map(([id, a]) => [id, a.site, a.until]),
      avoid: [...this.avoid],
      surveyed: [...this.surveyed],
      runner: this.runner,
      nextScout: this.nextScout,
      nextGuard: this.nextGuard,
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
    if (origin !== this.origin) this.sites = undefined
    this.origin = origin
    const sites = (this.sites ??= survey(f))
    const route = passage(f, 'foot')
    const key = (p: Point) => p.y * b.width + p.x
    const contacts = new Map(rows.filter((r) => products[r.type]!.capturable).map((r) => [key(r), r]))
    const available: Site[] = []
    const used = new Set<number>()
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
      if (target?.owner && !oil && (h.credits < 3000 || distance(home, site) > 50 ** 2 || tick < 7500))
        continue
      if (this.surveyed.has(site.key) || (this.avoid.get(site.key) ?? 0) > tick) continue
      if (oil && !products[site.type]!.income && h.fundsPerPeriod === 0) continue
      if (site.score > (oil ? 85 : tick < 9000 ? 25 : 55)) continue
      const danger = enemies.some((r) => f.armed(r) && distance(site, r) < 11 ** 2 && r !== target)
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
        localOil ||
        tick > 7500 ||
        (!localCrew && this.nextScout === 0 && !!products[want.type]!.income) ||
        f.force.length >= screen) &&
      localCrew < (oil ? 3 : tick < 7800 && !localOil ? 1 : 2) &&
      (oil || (h.credits > 1700 && (!f.threats.length || !!products[want.type]!.income)))
    const scout = find('infantry', 'scout')
    const dogs = my.filter((r) => tag(r.type, 'scout'))
    const danger = enemies.find((r) => near(r) && (tag(r.type, 'engineer') || tag(r.type, 'spy')))
    const unknown = starts.filter((p) => !visible(p) && f.connected('foot', home, p))
    const priority =
      unknown[0] ??
      (!enemies.some((r) => f.provides(r.type, 'barracks'))
        ? available.find((p) => !visible(p))?.approach
        : undefined)
    if (!reserve) {
      if (repair || (needCrew && (oil || (this.nextScout === 0 && products[want!.type]!.income))))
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
        move(runner, priority)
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
      if (danger && near(dog)) {
        const order = dog.own!.order
        if (order.kind !== 'attack' || order.target !== danger.id)
          issue(dog, 'order:attack', { target: danger.id })
      } else if (!i && !h.satellite && priority) {
        move(dog, priority)
      } else if (!i && !near(dog) && !h.satellite && f.idle(dog)) {
        const at = starts[0]
        if (!at) continue
        // Uncover the rear and flanks instead of stopping on the yard.
        const point = [...ring(at, 1, 1, 11)].find((p) => !visible(p) && f.connected('foot', dog, p))
        if (point) move(dog, point)
      } else if (i && !near(dog)) move(dog, home)
    }
  }
}
