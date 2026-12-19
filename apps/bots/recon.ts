import { partners, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { distance, type Front } from './front.js'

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
          : d.provides.includes('workshop')
            ? 18
            : tag(p.type, 'tech-site')
              ? 14
              : 0
    const risk = Math.max(0, ours - theirs) * 1.6 + (theirs < 16 ? 25 : 0)
    sites.push({ ...p, key: p.y * b.width + p.x, score: ours + risk - value, approach })
  }
  return sites.sort((a, b) => a.score - b.score)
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

  step(f: Front, oil: boolean, repair: boolean, reserve: boolean) {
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
      available.push(site)
    }
    const engineers = my.filter((r) => tag(r.type, 'engineer'))
    for (const [id, a] of this.tasks) {
      const r = engineers.find((u) => u.id === id)
      if (!r || tick > a.until || !available.some((s) => s.key === a.site)) {
        if (!this.surveyed.has(a.site)) this.avoid.set(a.site, tick + 2400)
        this.tasks.delete(id)
      } else used.add(a.site)
    }
    const spare: Row[] = []
    for (const r of engineers) {
      if (!ready(r) || f.assigned.has(r.id)) continue
      const mission = r.own!.status?.mission
      if (mission?.kind === 'enter' && !this.tasks.has(r.id)) continue
      const prior = this.tasks.get(r.id)
      const site = prior
        ? available.find((p) => p.key === prior.site)
        : available.find((p) => !used.has(p.key) && f.connected('foot', r, p.approach))
      if (!site) {
        spare.push(r)
        continue
      }
      if (!prior)
        this.tasks.set(r.id, {
          site: site.key,
          until: tick + 1200 + Math.ceil(Math.sqrt(distance(r, site))) * 80,
        })
      used.add(site.key)
      f.assigned.add(r.id)
      const target = contacts.get(site.key)
      if (target) {
        if (mission?.kind !== 'enter' || mission.target !== target.id)
          issue(r, 'order:enter', { target: target.id })
      } else move(r, site.approach)
    }
    const want = available.find((s) => !used.has(s.key))
    // A second expedition can wait until the first defensive screen is up.
    const screen = h.faction === 'soviet' ? 10 : 4
    const reserveForMiner = !oil && !f.has('proc') && h.credits < 3500
    const needCrew =
      !!want &&
      !reserveForMiner &&
      (oil ||
        tick > 7500 ||
        (engineers.length === 0 && this.nextScout === 0 && !!products[want.type]!.income) ||
        f.force.length >= screen) &&
      !spare.length &&
      engineers.length < (oil ? 3 : tick < 7800 ? 1 : 2) &&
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
    // Keep a detector near production when a second dog is available.
    for (const [i, dog] of dogs.entries()) {
      if (!ready(dog)) continue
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
