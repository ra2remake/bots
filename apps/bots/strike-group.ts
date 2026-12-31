import { placementMask } from '@ra2remake/engine/apps/briefing.js'
import {
  building,
  chronoTransferTicks,
  nearest,
  ring,
  type Point,
  type Row,
} from '@ra2remake/engine/modules/tactics/api.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { canFire } from './defense.js'
import { distance, elevation, groundReach, localAreas, type Front } from './front.js'
import type { Briefing } from '../bot.js'

type Muster = Point & { readyAt: number }
type Assault = Point & { target: number; until: number; ids: number[]; shielded: boolean }
const inside = (p: Point, q: Point, r = 1) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) <= r

// Cache only public terrain. At cast time check the actual locomotors,
// offsets, obstructions and friendly traffic again for this observer.
const dropCells = new WeakMap<Briefing, { sea: number[]; land: number[] }>()
function dropTerrain(b: Briefing) {
  const saved = dropCells.get(b)
  if (saved) return saved
  const result = { sea: [] as number[], land: [] as number[] }
  for (let y = 0; y < b.tiles.length; y++)
    for (let x = 0; x < b.width; x++) {
      const key = y * b.width + x
      if (b.bridges[key]) continue
      const tile = b.terrain[b.tiles[y]![x]!]
      if (tile?.float && !tile.track) result.sea.push(key)
      else if (tile?.track && !tile.float) result.land.push(key)
    }
  dropCells.set(b, result)
  return result
}

type Victims = { at: Point; squad: Row[]; sea: boolean }
function enemyFormations(f: Front, radius: number) {
  const { b, products, units, tag } = f
  const groups = new Map<number, Victims>()
  for (const r of f.enemies) {
    const d = products[r.type]!,
      move = units[r.type]!.movement
    if (
      building(d) ||
      move === 'air' ||
      r.combat?.missile ||
      r.combat?.shield ||
      r.combat?.erasing ||
      r.combat?.phasing ||
      r.combat?.lifted ||
      r.combat?.leaping ||
      r.combat?.controlled ||
      tag(r.type, 'chronojump') ||
      !f.armed(r) ||
      (d.group !== 'infantry' && (move === 'hover' || move === 'amphibious'))
    )
      continue
    // A square on the coast can contain both fleets and ground units.
    // Score each destination separately. Only one side would be stranded.
    const sea = d.group !== 'naval'
    for (let y = Math.max(0, r.y - radius); y <= Math.min(b.tiles.length - 1, r.y + radius); y++)
      for (let x = Math.max(0, r.x - radius); x <= Math.min(b.width - 1, r.x + radius); x++) {
        const key = 2 * (y * b.width + x) + Number(sea)
        let group = groups.get(key)
        if (!group) groups.set(key, (group = { at: { x, y }, squad: [], sea }))
        group.squad.push(r)
      }
  }
  return groups.values()
}

// The source square is frozen immediately, with no friendly anchor.
// Check every offset against the terrain used by that unit's locomotor.
function displaceEnemy(f: Front, caster: Row, assembling: boolean) {
  const { b, products, units } = f
  const radius = products[caster.type]!.range
  const friendly = [...f.my, ...f.teammates].filter(
    (r) => !building(products[r.type]!) && units[r.type]!.movement !== 'air',
  )
  const alliedTraffic = (at: Point, margin: number) =>
    friendly.some(
      (r) => inside(r, at, margin) || (r.combat?.moving && inside(r.combat.moving, at, margin)),
    )
  const choices: (Victims & { score: number })[] = []
  for (const group of enemyFormations(f, radius)) {
    const { at, squad, sea } = group
    const siege = !sea && squad.some((r) => f.siegeFleet.includes(r))
    if (!siege && squad.length < (sea ? 3 : 2)) continue
    const urgent = siege || squad.some((r) => f.attackers.has(r.id) || f.near(r))
    const value = squad.reduce((v, r) => v + units[r.type]!.cost, 0)
    const minimum = assembling && !urgent ? 4000 : sea ? 1800 : 1500
    if ((!siege && value < minimum) || alliedTraffic(at, radius)) continue
    const score =
      value +
      (siege ? 2400 : 0) +
      (urgent ? 1100 : 0) -
      squad.reduce((sum, r) => sum + distance(r, at), 0)
    choices.push({ ...group, score })
  }
  if (!choices.length) return false
  const cells = dropTerrain(b)
  const busy = f.blocked()
  // Test a bounded number of distinct formations per surface. A map
  // with tiny ponds may have room for a much smaller second formation.
  const examined = { sea: new Set<string>(), land: new Set<string>() }
  for (const { at, squad, sea } of choices.sort((a, b) => b.score - a.score)) {
    const surface = sea ? 'sea' : 'land'
    const tested = examined[surface]
    if (!cells[surface].length || tested.size >= 6) continue
    const ids = squad.map((r) => r.id).join(',')
    if (tested.has(ids)) continue
    tested.add(ids)
    for (const key of cells[surface]) {
      const x = key % b.width,
        y = Math.floor(key / b.width)
      if (busy.has(key) || inside({ x, y }, at, 2 * radius)) continue
      if (
        !squad.every((r) => {
          const tx = x + r.x - at.x,
            ty = y + r.y - at.y,
            k = ty * b.width + tx
          const kind = b.tiles[ty]?.[tx],
            tile = kind && b.terrain[kind]
          return (
            tile &&
            !b.bridges[k] &&
            !busy.has(k) &&
            (sea ? tile.float : tile.track) &&
            (products[r.type]!.group === 'infantry' || !tile[units[r.type]!.movement])
          )
        })
      )
        continue
      if (alliedTraffic({ x, y }, radius + 3)) continue
      f.issue(caster, 'order:special', { fromX: at.x, fromY: at.y, x, y })
      return true
    }
  }
  return false
}

function value(f: Front, r: Row) {
  if (r.combat?.shield || r.combat?.construction?.reverse || r.combat?.c4) return 0
  const d = f.products[r.type]!
  if (!building(d)) return 0
  if (f.tag(r.type, 'superweapon') || d.power >= 1000) return 145
  if (d.provides.includes('tech')) return 130
  if (d.power > 0) return 115
  if (d.provides.includes('factory') || f.tag(r.type, 'yard')) return 110
  if (d.producers.length || d.provides.includes('proc')) return 85
  return 0
}

function chooseLanding(f: Front, origin: Point, group: Row[], targets: Row[]) {
  const busy = placementMask(f.b, f.rows, [], undefined, f.h.rubble)
  const guards = f.armedEnemies.flatMap((r) => {
    if (r.combat?.missile || r.combat?.lifted || r.combat?.phasing) return []
    const range = groundReach(f, r)
    return range ? [{ r, range, d: f.products[r.type]! }] : []
  })
  let best: { at: Point; victim: Row; score: number } | undefined
  // Members keep their offsets, including a partial last rank. Compare
  // the actual landing squares across buildings before committing.
  for (const victim of targets) {
    const d = f.products[victim.type]!
    const nearby = guards.filter(({ r }) => distance(r, victim) < 32 ** 2)
    const importance = value(f, victim) + (1 - victim.hp / victim.maxHp) * 12
    if (best && best.score >= importance) continue
    // Two adjacent grass tiles may belong to different cliff levels.
    // Require one connected landing with a short way to the target's
    // perimeter. Allow one layer of protective walls around the building.
    let area: ReturnType<typeof localAreas> | undefined
    const fronts = new Set<number>()
    const level = elevation(f.b, victim)
    const fixed = f.roads.vehicleObstacles()
    search: for (const radius of [4, 3, 5, 6, 2, 7])
      for (const p of ring(victim, d.width, d.height, radius)) {
        if (distance(origin, p) < 8 ** 2) continue
        if (Math.abs(elevation(f.b, p) - level) > 1) continue
        // A distant landing loses the first volley and can leave the
        // formation exposed while it drives back into weapon range.
        let score = importance - Math.max(0, radius - 4) * 16
        if (best && score <= best.score) continue
        for (const { r, d: box, range } of nearby) {
          if (distance(p, nearest(p, r, box)) > (range + 4) ** 2) continue
          let exposed = 0
          for (const u of group) {
            const q = { x: p.x + u.x - origin.x, y: p.y + u.y - origin.y }
            if (distance(q, nearest(q, r, box)) <= range ** 2) exposed++
          }
          score -= (12 + (26 * exposed) / group.length) * (box.group === 'infantry' ? 0.45 : 1)
        }
        if (best && score <= best.score) continue
        if (!area) {
          area = localAreas(f.b, f.center(victim), 'track', 13, (x, y) => fixed.has(y * f.b.width + x))
          for (const n of [1, 2])
            for (const edge of ring(victim, d.width, d.height, n)) {
              const id = area(edge)
              if (id && Math.abs(elevation(f.b, edge) - level) <= 1) fronts.add(id)
            }
        }
        const landing = area(p)
        if (!fronts.has(landing)) continue
        if (
          !group.every((u) => {
            const q = { x: p.x + u.x - origin.x, y: p.y + u.y - origin.y }
            const key = q.y * f.b.width + q.x,
              tile = f.b.tiles[q.y]?.[q.x]
            return (
              tile &&
              !f.roads.bridgeLanes.has(key) &&
              area!(q) === landing &&
              Math.abs(elevation(f.b, q) - level) <= 1 &&
              f.b.terrain[tile]![f.units[u.type]!.movement] &&
              !busy.has(key) &&
              f.visible(q) &&
              !f.h.hazards?.some((h) => h.until > f.tick && distance(q, h.at) <= (h.range + 1) ** 2)
            )
          })
        )
          continue
        best = { at: p, victim, score }
        if (best.score === importance) break search
      }
  }
  return best
}

function assembleAt(f: Front, rows: Row[], range: number, existing?: Muster) {
  const lead = rows[0]!
  const blocked = placementMask(
    f.b,
    f.rows.filter((r) => !rows.includes(r)),
    f.h.fields,
    undefined,
    f.h.rubble,
  )
  const move = f.units[lead.type]!.movement
  const local = f.contested ? f.shortRoute(lead, 18) : undefined
  const free = (at: Point) => {
    for (let y = at.y - range; y <= at.y + range; y++)
      for (let x = at.x - range; x <= at.x + range; x++)
        if (
          (local && !local({ x, y })) ||
          !f.connected(move, lead, { x, y }) ||
          blocked.has(y * f.b.width + x)
        )
          return false
    return true
  }
  if (existing && free(existing)) {
    const packed = rows.find(
      (r) => rows.length >= 9 && rows.filter((u) => inside(r, u, range)).length === 9 && free(r),
    )
    return packed ? { x: packed.x, y: packed.y, readyAt: existing.readyAt } : existing
  }
  // Prefer a square already occupied by tanks. Do not use the refinery
  // lane or build a formation across a ramp.
  const pool = [
    ...rows.slice(0, 12).flatMap((r) => [{ x: r.x, y: r.y }, ...ring(r)]),
    ...ring(f.home, 1, 1, 8),
    ...ring(f.home, 1, 1, 12),
  ]
  let best: Point | undefined,
    score = -Infinity
  for (const at of pool) {
    if (
      !free(at) ||
      f.my.some(
        (u) =>
          (f.profile[u.type]!.refinery || f.profile[u.type]!.factory) &&
          distance(f.center(u), at) < 5 ** 2,
      )
    )
      continue
    const n = rows.reduce((n, r) => n + Number(inside(at, r, range)), 0)
    const s = 100 * n - distance(lead, at) * 0.1 - Math.abs(Math.sqrt(distance(f.home, at)) - 10)
    if (s > score) {
      score = s
      best = at
    }
  }
  return best && { x: best.x, y: best.y, readyAt: existing?.readyAt ?? f.tick }
}

// The staging square and the post-transfer order survive pause/resume.
// Seat queries supply all membership, hazards and targeting information.
export class StrikeGroup {
  private muster: Muster | undefined
  private assault: Assault | undefined
  private retry = 0
  save(): Json {
    return {
      muster: this.muster ? { ...this.muster } : null,
      assault: this.assault ? { ...this.assault, ids: [...this.assault.ids] } : null,
      retry: this.retry,
    }
  }
  restore(raw: Json | undefined, b: Briefing) {
    this.muster = undefined
    this.assault = undefined
    this.retry = 0
    if (raw == null) return
    check(record(raw), 'INVALID_STRIKE_GROUP')
    const point = (o: Record<string, Json>) => ({
      x: integer(o.x, 'x', 0, b.width - 1),
      y: integer(o.y, 'y', 0, b.tiles.length - 1),
    })
    this.retry = integer(raw.retry ?? 0, 'retry')
    const { muster, assault } = raw
    if (muster != null) {
      check(record(muster), 'INVALID_ASSEMBLY')
      this.muster = { ...point(muster), readyAt: integer(muster.readyAt, 'readyAt') }
    }
    if (assault != null) {
      check(record(assault) && Array.isArray(assault.ids), 'INVALID_ASSAULT')
      check(assault.ids.length <= 9, 'INVALID_ASSAULT_SIZE')
      this.assault = {
        ...point(assault),
        shielded: assault.shielded === true,
        target: integer(assault.target, 'target', 1),
        until: integer(assault.until, 'until'),
        ids: assault.ids.map((id) => integer(id, 'tank', 1)),
      }
    }
  }
  direct(f: Front, group: Row[], at: Point, transfer = false, victim?: Row) {
    const target =
      victim ??
      f.enemies
        .filter((r) => value(f, r) && distance(at, r) <= 22 ** 2)
        .sort(
          (a, b) =>
            value(f, b) - value(f, a) + 3 * (Math.sqrt(distance(at, a)) - Math.sqrt(distance(at, b))),
        )[0]
    if (!target) return
    this.assault = {
      x: at.x,
      y: at.y,
      ids: group.map((u) => u.id),
      target: target.id,
      shielded: !transfer,
      until: f.tick + (transfer ? chronoTransferTicks + 450 : 750),
    }
  }
  private follow(f: Front) {
    const task = this.assault
    if (!task) return
    if (f.tick >= task.until) {
      this.assault = undefined
      return
    }
    const targets = f.enemies
      .filter((e) => distance(task, e) < 23 ** 2 && value(f, e))
      .sort(
        (a, b) =>
          Number(b.id === task.target) - Number(a.id === task.target) || value(f, b) - value(f, a),
      )
    for (const r of f.armor) {
      if (
        !task.ids.includes(r.id) ||
        f.assigned.has(r.id) ||
        distance(task, r) > 25 ** 2 ||
        (task.shielded && !r.combat?.shield)
      )
        continue
      const target = targets.find((e) => canFire(f, r, e))
      if (!target) continue
      const order = r.own!.order
      f.assigned.add(r.id)
      if (order.kind !== 'attack' || order.target !== target.id)
        f.issue(r, 'order:attack', { target: target.id })
    }
  }
  step(f: Front, wave: Set<number>, rescue: boolean) {
    this.follow(f)
    // A well-funded factory can fill a whole 3x3, but a fresh column
    // needs time to train and park before the charge is ready.
    const tank = f.find('vehicle', 'tank')
    // An affluent factory can start a replacement a production cycle
    // earlier. Otherwise a fresh ninth tank often rolls out just after
    // the eight waiting vehicles have left.
    const cycle = tank ? Math.min(900, f.products[tank]!.time) : 0
    const assemble = f.h.credits >= 10000 ? 3600 + cycle : 2400
    const casters = f.my.filter((r) => {
      const d = f.products[r.type]!
      return (
        d.special === 'teleport' &&
        f.ready(r) &&
        !r.own?.status?.abilityPaused &&
        (r.own?.status?.charge ?? 0) >= d.charge - assemble
      )
    })
    const charged = casters.find((r) => r.own?.status?.charge === f.products[r.type]!.charge)
    const caster = charged ?? casters[0]
    if (charged && !f.h.low && displaceEnemy(f, charged, !!this.muster)) {
      this.muster = undefined
      return
    }
    if (
      !caster ||
      rescue ||
      f.h.low ||
      f.tick < this.retry ||
      f.threats.some((r) => {
        if (!f.near(r)) return false
        if (f.intruder(r)) return true
        if (!f.armed(r)) return false
        // A flyover should not break up a ground assault every time
        // a fighter enters radar range. Keep a real screen on duty.
        return (
          f.units[r.type]!.movement !== 'air' ||
          r.combat?.deployed ||
          f.tag(r.type, 'bomber') ||
          !f.my.some(
            (u) =>
              f.products[u.type]!.group === 'defense' &&
              f.tag(u.type, 'antiair') &&
              f.ready(u) &&
              f.near(u),
          )
        )
      })
    ) {
      this.muster = undefined
      return
    }
    const { range, charge } = f.products[caster.type]!
    const cap = Math.min(9, (2 * range + 1) ** 2)
    const targets = f.enemies.filter((e) => value(f, e) > 0)
    if (!targets.length) {
      this.muster = undefined
      return
    }
    const rows = f.armor
      .filter(
        (r) =>
          !f.assigned.has(r.id) &&
          !r.combat?.shield &&
          !r.combat?.deployed &&
          !r.own?.controllers &&
          !r.own?.status?.mission &&
          !f.tag(r.type, 'suicide') &&
          !f.tag(r.type, 'organic') &&
          !f.tag(r.type, 'robot') &&
          (!f.tag(r.type, 'transport') || (f.tag(r.type, 'open') && r.combat?.passengers)) &&
          (f.idle(r) || r.own!.order.kind === 'move') &&
          distance(r, f.home) < 28 ** 2 &&
          !wave.has(r.id) &&
          r.hp * 2 >= r.maxHp,
      )
      .sort((a, b) => Number(f.tag(b.type, 'tank')) - Number(f.tag(a.type, 'tank')) || a.id - b.id)
    // Keep the last few vehicle slots for the drop even on an island.
    if (
      rows.length < cap &&
      f.h.credits >= (rows.length >= 4 ? 350 : 1100) &&
      (f.miners.length >= 2 || f.h.fundsPerPeriod > 0 || f.h.credits > 3500)
    )
      f.plan(tank)
    if (!rows.length) {
      this.muster = undefined
      return
    }
    const at = assembleAt(f, rows, range, this.muster)
    if (!at) return
    // A pre-charge muster should not spend the waiting budget for the
    // last two vehicles while the Chronosphere is still charging.
    const remaining = charge - caster.own!.status!.charge
    if (remaining > 0) at.readyAt = f.tick + remaining
    const waited = f.tick - at.readyAt
    if (waited > 3900) {
      this.muster = undefined
      this.retry = f.tick + 900
      return
    }
    this.muster = at
    const cells: Point[] = [{ x: at.x, y: at.y }]
    for (let n = 1; n <= range; n++) cells.push(...ring(at, 1, 1, n))
    const arrived = rows.filter((r) => inside(r, at, range))
    const places = cells.filter((p) => !arrived.some((r) => !distance(p, r)))
    for (const r of arrived) {
      f.assigned.add(r.id)
      const order = r.own!.order
      if (order.kind === 'move') {
        const i = places.findIndex((p) => !distance(p, order.destination))
        if (i >= 0) {
          places.splice(i, 1)
          continue
        }
      }
      if (!f.idle(r)) f.issue(r, 'order:stop')
    }
    const ready = arrived.every((r) => f.idle(r) && !r.combat?.moving)
    // Give the factory time for the last rank. Keep a charge in reserve
    // if the yard or a supply line is lost halfway through assembly.
    const job = f.h.queues.vehicle[0]
    const lastTank = job && f.tag(job.type, 'tank') && job.work >= f.products[job.type]!.time * 450
    const full = rows.length >= cap || (rows.length === cap - 1 && lastTank)
    // A reserve can join late after covering an air raid. Give the
    // last rank a short grace period only when it is already on its
    // way into the square, never for a blocked or distant column.
    const closing =
      waited < 2400 &&
      rows.length >= cap &&
      arrived.length >= cap - 2 &&
      rows.filter((r) => {
        if (arrived.includes(r)) return true
        const order = r.own!.order
        return (
          order.kind === 'move' &&
          !r.own!.status?.pathBlocked &&
          inside(order.destination, at, range) &&
          distance(r, at) <= 12 ** 2
        )
      }).length >= cap
    const goal = closing ? cap : Math.min(cap, waited >= 1950 ? 7 : waited >= (full ? 1350 : 750) ? 8 : 9)
    if (caster.own!.status?.charge === charge && ready && arrived.length >= goal) {
      const drop = chooseLanding(f, at, arrived, targets)
      if (drop) {
        f.issue(caster, 'order:special', {
          fromX: at.x,
          fromY: at.y,
          x: drop.at.x,
          y: drop.at.y,
          anchor: arrived[0]!.id,
        })
        for (const r of arrived) wave.add(r.id)
        this.direct(f, arrived, drop.at, true, drop.victim)
        this.muster = undefined
        return
      }
    }
    // Seed the centre first, then give every tank its own remaining cell.
    // Keep in-flight orders so the formation cannot oscillate as units pass.
    const incoming = rows
      .filter((r) => !inside(r, at, range))
      .sort((a, b) => Number(!!a.own!.status?.pathBlocked) - Number(!!b.own!.status?.pathBlocked))
    for (const r of incoming) {
      const order = r.own!.order
      if (order.kind !== 'move') continue
      const i = places.findIndex((p) => !distance(p, order.destination))
      if (i >= 0) {
        places.splice(i, 1)
        f.assigned.add(r.id)
      }
    }
    // If the ninth tank cannot get through the occupied edge, slide
    // a neighbour into the hole. The new opening faces the arriving
    // tank. Never restart the wait budget or move a tank under fire.
    const tail = incoming[0]
    if (ready && arrived.length === cap - 1 && places.length === 1 && tail?.own?.status?.pathBlocked) {
      const hole = places[0]!
      const neighbour = arrived
        .filter((u) => distance(u, hole) <= 2 && distance(u, tail) < distance(hole, tail))
        .sort((a, b) => distance(a, tail) - distance(b, tail))[0]
      if (neighbour) {
        f.issue(neighbour, 'order:move', { x: hole.x, y: hole.y })
        f.assigned.add(tail.id)
        return
      }
    }
    for (const r of incoming) {
      if (!places.length) break
      if (f.assigned.has(r.id)) continue
      const road = f.roads.zones(f.units[r.type]!.movement)
      const i = places.findIndex((p) => road(r, p))
      if (i < 0) continue
      if (f.contested && !f.shortRoute(r, 18)(at)) continue
      const p = places.splice(i, 1)[0]!
      f.issue(r, 'order:move', { x: p.x, y: p.y })
    }
  }
}
