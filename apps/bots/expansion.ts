import { footprint, ring, siteClear } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { clearance } from './column.js'
import { distance, type Front } from './front.js'
import { deposits, groundFire, isolated, miningPosts, retreatMiner } from './geography.js'
import { site } from './construction.js'
import { mayHire } from './mining.js'
import { ramp, roadFrom } from './ore.js'

// No hidden enemy positions or routes. Require a connected region, and
// recheck the corridor as scouts and the convoy uncover new contacts.
function corridor(from: Point, to: Point, unsafe: ReturnType<typeof groundFire>) {
  const n = Math.ceil(Math.sqrt(distance(from, to)) / 3)
  for (let i = 1; i <= n; i++)
    if (unsafe({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }, 3))
      return false
  return true
}

function frontier(f: Front, from: Point, movement: string, unsafe: ReturnType<typeof groundFire>) {
  const cost = (p: ReturnType<typeof deposits>[number]) =>
    distance(from, p.at) -
    Math.min(250, p.value) +
    (p.known ? 0 : 120) -
    (f.ore?.dock && f.ore.target && distance(f.ore.target, p.at) < 9 ** 2 ? 1400 : 0)
  return deposits(f)
    .filter(
      ({ at, covered }) =>
        !covered &&
        distance(f.home, at) >= 17 ** 2 &&
        distance(from, at) <= 54 ** 2 &&
        isolated(f, at) &&
        f.connected(movement, from, at) &&
        corridor(from, at, unsafe),
    )
    .sort((a, b) => cost(a) - cost(b))
}

function yardSite(f: Front, mcv: string, unit?: Row) {
  const { b, products, units, home, connected } = f
  const yard = products[mcv]!.deploy
  const d = products[yard]
  if (!d) return
  const movement = units[mcv]!.movement
  const from = unit ?? home
  const unsafe = groundFire(f)
  const busy = f.blocked().copy()
  if (unit && !f.h.fields.some((p) => distance(p, unit) === 0)) busy.delete(unit.y * b.width + unit.x)
  const anchors = f.my.filter((r) => products[r.type]!.anchor)
  for (const { at } of frontier(f, from, movement, unsafe)) {
    // A captured outpost can host the refinery directly. Do not buy a
    // second construction yard just to serve the same deposit.
    if (anchors.some((r) => distance(at, f.center(r)) <= 13 ** 2)) continue
    // The richest cell of a seam moves while the convoy is on the road.
    // A clear, nearby foundation still serves it. Do not circle the field
    // trying to land on a particular six-cell ring.
    if (
      f.ore &&
      unit &&
      distance(at, unit) <= 10 ** 2 &&
      distance(at, unit) >= 4 ** 2 &&
      distance(home, unit) >= 15 ** 2 &&
      !unsafe(unit, 4) &&
      siteClear(
        b,
        d,
        units[yard]!.movement,
        { x: unit.x - Math.floor(d.width / 2), y: unit.y - Math.floor(d.height / 2) },
        busy,
      )
    )
      return { x: unit.x, y: unit.y }
    let best: Point | undefined,
      score = Infinity
    for (const radius of [6, 8, 10]) {
      for (const p of ring(at, 1, 1, radius)) {
        const cost = distance(p, from)
        if (cost >= score || distance(home, p) < 15 ** 2 || unsafe(p, 4) || !connected(movement, from, p))
          continue
        const origin = { x: p.x - Math.floor(d.width / 2), y: p.y - Math.floor(d.height / 2) }
        if (!siteClear(b, d, units[yard]!.movement, origin, busy)) continue
        if (!corridor(from, p, unsafe)) continue
        best = p
        score = cost
      }
      if (best) {
        if (unit && f.ore) {
          const trip = roadFrom(f, unit, best, unit.type)
          if (!trip || trip.some((p) => unsafe(p, 1))) {
            best = undefined
            score = Infinity
            continue
          }
        }
        return best
      }
    }
  }
  return undefined
}

// An empty gather mission can outlive all ore in automatic scan range.
// Send one idle miner at a time, checking the actual road around cliffs.
function seekDistantOre(f: Front) {
  if (f.tick % 450 || !f.h.fields.length || (f.h.harvested && f.h.credits >= 1200)) return
  const depot = f.refineries.some((r) => f.truckDepot(r.type) && f.ready(r))
  const mine = f.mines.find((r) => {
    const m = r.own?.status?.mission
    return (
      (f.profile[r.type]!.slaveMine || depot) &&
      f.ready(r) &&
      !f.assigned.has(r.id) &&
      r.own?.order.kind === 'idle' &&
      !r.own.status?.cargo &&
      !r.combat?.working &&
      m?.kind === 'gather' &&
      !m.target &&
      !m.returning
    )
  })
  if (!mine) return
  if (f.ore && f.refineries.some((d) => f.truckDepot(d.type) && !distance(ramp(f, d), mine))) return
  const mode = f.units[mine.type]!.movement
  const truck = f.profile[mine.type]!.miner
  // Standard trucks search a 48-cell square radius. Let them choose
  // locally while any connected field remains inside that scan.
  if (
    truck &&
    f.h.fields.some(
      (p) => Math.max(Math.abs(p.x - mine.x), Math.abs(p.y - mine.y)) < 48 && f.connected(mode, mine, p),
    )
  )
    return
  const safe = groundFire(f)
  const patches = deposits(f).filter(
    ({ at, known, covered }) =>
      known && (truck || !covered) && f.connected(mode, mine, at) && !safe(at, 2),
  )
  const merit = (p: (typeof patches)[number]) => distance(mine, p.at) - Math.min(500, p.value * 5)
  for (const { at } of patches.sort((a, b) => merit(a) - merit(b)).slice(0, 4)) {
    if (distance(mine, at) <= 16 ** 2) return
    const path = f.roads.path(mine, at, truck ? 0 : 3)
    if (!path?.length || path.some((p) => safe(p))) continue
    f.issue(mine, 'order:harvest', { x: at.x, y: at.y })
    return
  }
}

// Automatic gathering reselects the closest ore even if an enemy column
// just reached it. Divert empty trucks to different, safe live deposits and
// bank partial loads before retreating (Chrono Miners return instantly).
export function divertMiners(f: Front) {
  seekDistantOre(f)
  if (!f.enemies.length) return
  const trucks = f.mines.filter((r) => f.profile[r.type]!.miner && f.ready(r) && !f.assigned.has(r.id))
  if (!trucks.length) return
  const exposed = groundFire(f)
  const depots = f.refineries.filter((r) => f.truckDepot(r.type) && f.ready(r)).map(f.center)
  const claimed = new Set<number>()
  for (const r of trucks) {
    const m = r.own!.status?.mission
    if (m?.kind === 'gather' && m.target) claimed.add(m.target.y * f.b.width + m.target.x)
  }
  for (const r of trucks) {
    const state = r.own!.status
    const m = state?.mission
    if (m?.kind !== 'gather' || m.returning || !m.target) continue
    // A healthy miner can still work a contested field when every safe
    // patch is exhausted. Repeated empty retreats lose the last income.
    const short = f.h.credits < 1600 && r.hp * 3 >= r.maxHp * 2
    const danger = exposed(r, short ? -2 : 0)
    if (
      state?.cargo &&
      depots.length &&
      (danger || exposed(m.target)) &&
      (!short || state.cargo * 2 >= f.products[r.type]!.storage)
    ) {
      f.issue(r, 'order:return')
      continue
    }
    // An empty Chrono Miner cannot teleport. Break contact under crossfire
    // before picking a distant safe patch on the far side of the tanks.
    if (
      danger &&
      !state?.cargo &&
      r.hp < r.maxHp &&
      f.tag(r.type, 'chrono') &&
      distance(r, f.home) > 7 ** 2 &&
      distance(r, f.home) < 24 ** 2 &&
      !exposed(f.home) &&
      exposed(m.target) &&
      f.connected(f.units[r.type]!.movement, r, f.home)
    ) {
      let tanks = 0
      for (const e of f.armedEnemies) {
        const range = f.profile[e.type]!.range
        if (!range) continue
        const gap = Math.sqrt(distance(r, e))
        // Keep a gap from any unit already firing and avoid crossing
        // another gun on the way back to the base.
        if (clearance(r, f.home, e) + 0.5 < Math.min(gap, range + 1)) {
          tanks = 0
          break
        }
        if (f.tag(e.type, 'tank') && gap <= range + 1) tanks++
      }
      if (tanks >= 2 && retreatMiner(f, r, exposed)) continue
    }
    // A safe destination is already an escape route. Redirecting again
    // because the truck is still under fire can alternate two nearby tiles.
    if (!exposed(m.target, short ? -2 : 1) || (short && state?.cargo)) continue
    // The last empty truck can follow a distant seam into a firefight
    // before it sees the guns. Preserve it if there is still ore at home.
    if (
      f.ore &&
      f.miners.length === 1 &&
      f.h.credits < 400 &&
      !state?.cargo &&
      danger &&
      distance(r, f.home) > 24 ** 2 &&
      !exposed(f.home) &&
      depots.some(
        (q) =>
          distance(q, f.home) < 16 ** 2 &&
          f.h.fields.some(
            (p) => distance(p, q) <= 16 ** 2 && f.connected('track', p, q) && !exposed(p, 1),
          ),
      ) &&
      retreatMiner(f, r, exposed)
    )
      continue
    const movement = f.units[r.type]!.movement
    let best: Point | undefined,
      cost = Infinity
    for (const p of f.h.fields) {
      const travel = distance(p, r)
      if (
        travel >= cost ||
        travel > (short ? 20 : 48) ** 2 ||
        claimed.has(p.y * f.b.width + p.x) ||
        !f.connected(movement, r, p) ||
        exposed(p, 3)
      )
        continue
      let base = distance(p, f.home)
      for (const d of depots) base = Math.min(base, distance(p, d))
      const value = travel + base
      if (value >= cost || (!danger && !corridor(r, p, exposed))) continue
      best = p
      cost = value
    }
    if (best) {
      claimed.add(best.y * f.b.width + best.x)
      f.issue(r, 'order:harvest', { x: best.x, y: best.y })
    } else if (!short && danger && !exposed(f.home) && distance(r, f.home) > 12 ** 2)
      retreatMiner(f, r, exposed)
  }
}

// Trucks normally choose the nearest ore. Seed an unserved remote depot
// with one truck, then let the engine manage harvesting and unloading.
function dispatch(f: Front, miners: Row[], depots: Row[]) {
  if (miners.length < 2 || depots.length < 2) return
  for (const depot of depots) {
    const at = f.center(depot)
    if (distance(f.home, at) < 16 ** 2 || !f.ready(depot) || !isolated(f, at)) continue
    if (
      miners.some((r) => {
        const m = r.own!.status?.mission
        return (
          distance(r, at) < 12 ** 2 ||
          (m?.kind === 'gather' && m.target && distance(m.target, at) < 12 ** 2)
        )
      })
    )
      continue
    const ore = f.h.fields
      .filter((p) => distance(p, at) < 10 ** 2)
      .sort((a, b) => distance(a, at) - distance(b, at))[0]
    if (!ore) continue
    const truck = miners
      .filter(
        (r) =>
          !r.own!.status?.cargo &&
          f.ready(r) &&
          f.near(r) &&
          !f.assigned.has(r.id) &&
          f.connected(f.units[r.type]!.movement, r, ore),
      )
      .sort((a, b) => distance(a, ore) - distance(b, ore))[0]
    if (truck && corridor(truck, ore, groundFire(f))) {
      f.issue(truck, 'order:harvest', { x: ore.x, y: ore.y })
      break
    }
  }
}

export class Expansion {
  private survey = 0
  private convoy = 0
  private moveMine = 0
  private retry = 0
  private siteAt = 0
  save(): Json {
    return {
      survey: this.survey,
      convoy: this.convoy,
      moveMine: this.moveMine,
      retry: this.retry,
      ...(this.siteAt && { siteAt: this.siteAt }),
    }
  }
  restore(raw: Json) {
    check(record(raw), 'INVALID_EXPANSION')
    this.survey = integer(raw.survey, 'survey')
    this.convoy = integer(raw.convoy, 'convoy')
    this.moveMine = integer(raw.moveMine, 'moveMine')
    this.retry = integer(raw.retry ?? 0, 'retry')
    this.siteAt = integer(raw.siteAt ?? 0, 'siteAt')
  }
  // Losing the original yard while a convoy is travelling changes its
  // mission. Restore construction on the nearest clear, sheltered plot.
  recover(f: Front) {
    const cars = f.mcvs.filter((r) => !f.types.has(f.products[r.type]!.deploy))
    if (!cars.length) return
    const busy = f.blocked().copy()
    const unsafe = groundFire(f)
    // Crowded starts and large ore fields can leave no nearby footprint.
    // Scan beyond the usual radius periodically, not on every decision.
    const limit = f.tick % 600 === 0 ? Math.max(f.b.width, f.b.tiles.length) : 26
    for (const r of cars) {
      f.assigned.add(r.id)
      const yard = f.products[r.type]!.deploy,
        d = f.products[yard]
      if (!d || !f.ready(r)) continue
      const origin = (at: Point) => ({
        x: at.x - Math.floor(d.width / 2),
        y: at.y - Math.floor(d.height / 2),
      })
      const reserve = (at: Point) => {
        for (const p of footprint(origin(at), d)) busy.add(p.y * f.b.width + p.x)
      }
      const order = r.own!.order
      if (order.kind === 'move') {
        reserve(order.destination)
        continue
      }
      if (!f.idle(r)) continue
      const key = r.y * f.b.width + r.x
      if (!f.h.fields.some((p) => distance(p, r) === 0)) busy.delete(key)
      search: for (let radius = 0; radius <= limit; radius++) {
        for (const at of ring(r, 1, 1, radius)) {
          if (
            unsafe(at, 2) ||
            !f.connected(f.units[r.type]!.movement, r, at) ||
            !siteClear(f.b, d, f.units[yard]!.movement, origin(at), busy) ||
            (radius > 26 && !corridor(r, at, unsafe))
          )
            continue
          reserve(at)
          if (radius === 0) f.issue(r, 'order:deploy')
          else f.move(r, at)
          break search
        }
      }
      busy.add(key)
    }
  }
  step(f: Front) {
    const { miners, refineries: depots, tag, h, tick, units, products, ready, plan, find } = f
    if (!f.count('yard')) return
    const mcv = f.mcvs.find((r) => !f.assigned.has(r.id))
    if (mcv && ready(mcv)) this.drive(f, mcv)
    if (!f.has('factory') || f.threats.length) return
    const survey = tick >= this.survey
    if (!survey && h.queues.structure.length && h.queues.vehicle.length) return
    const yuri = !miners.length && (h.faction === 'yuri' || f.count('slave-mine') > 0)
    if (yuri) {
      if (!survey || f.ore?.target || f.ore?.limit !== undefined) return
      if (
        tick >= this.moveMine &&
        depots.length >= 2 &&
        !miners.length &&
        depots.filter((r) => f.near(r) && ready(r)).length >= 2
      ) {
        const mine = depots
          .filter((r) => ready(r) && tag(r.type, 'slave-mine') && f.near(r))
          .sort((a, b) => b.id - a.id)[0]
        const movement = mine && units[products[mine.type]!.deploy]?.movement
        if (mine && movement) {
          const patch = frontier(f, mine, movement, groundFire(f))[0]
          if (patch && distance(mine, patch.at) > 12 ** 2) {
            const { x, y } = patch.at
            if (patch.known) f.issue(mine, 'order:harvest', { x, y })
            else f.move(mine, patch.at)
            this.moveMine = tick + 3000
          }
        }
      }
      this.survey = tick + 450
      return
    }
    if (survey) {
      if (!f.ore?.target && f.ore?.limit === undefined)
        dispatch(
          f,
          miners,
          depots.filter((r) => f.truckDepot(r.type)),
        )
      this.survey = tick + 300
    }
    // A lane can be empty for just one decision. Check it even between
    // periodic surveys, before the main base spends the opportunity.
    const proc = find('structure', 'proc')
    if (!mayHire(f)) return
    const target = f.ore?.dock && f.ore.target
    if (
      target &&
      proc &&
      tick >= this.siteAt &&
      products[proc]!.unload &&
      miners.length &&
      !h.queues.structure.length &&
      !f.queue.has('structure') &&
      (h.credits >= (h.prices[proc] ?? units[proc]!.cost) ||
        (h.credits >= 900 && miners.some((r) => r.own?.status?.cargo))) &&
      miners.length < 7 &&
      !depots.some((r) => r.combat?.construction || r.own?.status?.bonusPending) &&
      f.my.some((r) => products[r.type]!.anchor && distance(f.center(r), target) < 23 ** 2)
    ) {
      this.siteAt = tick + 180
      const at = site(f, proc, true)
      const u = products[proc]!.unload!
      if (at && !groundFire(f)(at, 2)) {
        const exit = { type: miners[0]!.type, x: at.x + u.x + 1, y: at.y + u.y }
        const trip = f.roads.path(exit, target)
        if (trip && trip.length <= 16 && !trip.some((p) => groundFire(f)(p))) {
          plan(h.supply - h.demand + products[proc]!.power >= 0 ? proc : find('structure', 'power'))
          return
        }
      }
    }
    if (proc && !h.queues.structure.length && h.credits >= 2200 && miners.length >= 2) {
      const posts = miningPosts(f, depots.map(f.center))
      // A cliff, water or occupied plots may leave no room at the post.
      // Do not queue repeated home refineries for that inaccessible field.
      const at = posts.length && site(f, proc, true)
      if (at && posts.some((p) => distance(p, at) < 12 ** 2) && !groundFire(f)(at, 2)) {
        if (h.supply - h.demand + products[proc]!.power >= 0) plan(proc)
        else plan(find('structure', 'power'))
        return
      }
    }
    if (
      mcv ||
      tick < this.convoy ||
      !f.has('tech') ||
      h.low ||
      h.credits < (target ? 4400 : 6000) ||
      (!target && f.factories < 2 && f.find('structure', 'factory')) ||
      miners.length < 2 ||
      f.armor.length < 3 ||
      f.count('yard') >= 2
    )
      return
    const type = find('vehicle', 'mcv')
    if (!type) {
      const depot = find('structure', 'depot')
      if (depot && !f.types.has(depot)) plan(depot)
    } else if (!h.queues.vehicle.length && !f.queue.has('vehicle')) {
      if (yardSite(f, type)) plan(type)
      this.convoy = tick + 3600
    }
  }

  private drive(f: Front, r: Row) {
    const { home, tag, issue, move, assigned } = f
    assigned.add(r.id)
    const order = r.own!.order
    const unsafe = groundFire(f)
    const withdraw = () => {
      this.retry = f.tick + 600
      const safe = [...ring(home, 1, 1, 7)]
        .filter(
          (p) =>
            f.connected(f.units[r.type]!.movement, r, p) &&
            !f.blocked().has(p.y * f.b.width + p.x) &&
            !unsafe(p),
        )
        .sort((a, b) => distance(a, r) - distance(b, r))[0]
      if (safe) move(r, safe)
      else if (order.kind === 'move') issue(r, 'order:stop')
    }
    if (order.kind === 'move') {
      const at = order.destination
      if (distance(home, at) < 12 ** 2) return
      if (f.threats.length || !corridor(r, at, unsafe)) {
        withdraw()
        return
      }
      const escort = f.armor
        .filter(
          (u) =>
            !assigned.has(u.id) &&
            tag(u.type, 'tank') &&
            distance(r, u) < 15 ** 2 &&
            f.connected(f.units[u.type]!.movement, u, at),
        )
        .sort((a, b) => distance(r, a) - distance(r, b))[0]
      if (escort) {
        assigned.add(escort.id)
        if (distance(escort, r) > 5 ** 2) move(escort, r, true)
      }
      return
    }
    if (!f.idle(r) || f.tick < this.retry) return
    if (f.threats.length || unsafe(r, 2)) {
      if (!f.near(r) || unsafe(r)) withdraw()
      return
    }
    const at = yardSite(f, r.type, r)
    if (!at) {
      if (!f.near(r)) withdraw()
      else this.retry = f.tick + 450
    } else if (distance(r, at) > 0) {
      move(r, at)
      this.retry = f.tick + 180
    } else issue(r, 'order:deploy')
  }
}
