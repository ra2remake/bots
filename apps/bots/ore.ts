import { building, ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, localReach, type Front } from './front.js'
import { deposits, groundFire } from './geography.js'
import { reserves } from './map-plans/reserves.js'

export type OrePlan = {
  // No limit while a substantial, reachable field is still available.
  limit?: number
  target?: Point
  // Only revealed deposits may receive a harvest order or a new refinery.
  explore?: boolean
  dock?: boolean
}

const xy = ({ x, y }: Point) => ({ x, y })
const key = (f: Front, p: Point) => p.y * f.b.width + p.x
const range = (a: Point, b: Point) => Math.sqrt(distance(a, b))

export function ramp(f: Front, r: Row) {
  const u = f.products[r.type]!.unload
  return u ? { x: r.x + u.x, y: r.y + u.y } : f.center(r)
}

function preferred(f: Front) {
  const s = f.mapPlan
  const q = s && reserves.get(f.b.mapId)?.[s.slot - 1]
  return q ? { x: q[0], y: q[1] } : undefined
}

// A drill is impassable. Test entrances to its ore ring, not the drill cell.
// A column behind an enemy gun or across a broken bridge is not our income.
function columns(f: Front, hubs: Point[], unsafe: ReturnType<typeof groundFire>) {
  let held = 0
  const free: Point[] = []
  if (!f.b.oreVents?.length) return { held, free }
  const walls = f.roads.vehicleObstacles()
  const sentries = f.my.filter(
    (r) =>
      (f.tag(r.type, 'tank') ||
        f.tag(r.type, 'guard') ||
        f.tag(r.type, 'basic') ||
        f.tag(r.type, 'scout') ||
        f.products[r.type]!.anchor) &&
      f.ready(r) &&
      !r.combat?.moving,
  )
  // Community scenario data can repeat a vent coordinate. It is
  // still only one physical income source.
  const seen = new Set<number>()
  for (const vent of f.b.oreVents) {
    const cell = key(f, vent)
    if (seen.has(cell)) continue
    seen.add(cell)
    // A distant, unguarded column cannot contribute to this base or
    // a short scouting trip. Skip the eight entry probes entirely.
    if (
      (f.h.credits >= 1600 || distance(vent, f.home) > 62 ** 2) &&
      !hubs.some((q) => distance(q, vent) <= 19 ** 2) &&
      !sentries.some((q) => distance(q, vent) <= 8 ** 2)
    )
      continue
    if (unsafe(vent, 1)) continue
    const entry = [...ring(vent)].filter((p) => {
      const tile = f.b.terrain[f.b.tiles[p.y]?.[p.x] ?? '']
      return tile?.track && tile.fertile && !walls.has(key(f, p)) && !unsafe(p)
    })
    if (!entry.length) continue
    const controls = (p: Point, radius: number) => {
      if (distance(p, vent) > (radius + 1) ** 2) return false
      return entry.some((q) => {
        if (!f.connected('track', p, q)) return false
        const road = roadFrom(f, p, q)
        return road && road.length <= radius + 2 && !road.some((q) => unsafe(q))
      })
    }
    if (hubs.some((p) => controls(p, 18)) || sentries.some((p) => controls(p, 7))) held++
    else free.push(entry.sort((a, b) => distance(a, f.home) - distance(b, f.home))[0]!)
  }
  return { held, free }
}

type Patch = ReturnType<typeof deposits>[number]
type Zone = {
  at: Point
  live: number
  estimate: number
  cells: number
  vents: number
  priority: number
  known: boolean
}

// Only the adjacent seven-cell bins can contribute to a nine-cell
// radius. The outer ring covers patches that straddle two boundaries.
function neighbours(f: Front, patches: Patch[]) {
  if (patches.length < 40) return () => patches
  const byCell = new Map(patches.map((p) => [p.bin, p]))
  return (p: Patch) => {
    const found: Patch[] = []
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) {
        const q = byCell.get(p.bin + y * f.b.width + x)
        if (q) found.push(q)
      }
    return found
  }
}

// Count a seam straddling a bin boundary once, without turning isolated
// crumbs from opposite ends of the map into one viable field.
function district(f: Front, p: Patch, near: Patch[], hint: Point | undefined, hubs: Point[]): Zone {
  let live = 0,
    cells = 0,
    estimate = 0,
    vents = 0
  for (const q of near) {
    if (distance(p.at, q.at) > 9 ** 2 || !f.connected('track', p.at, q.at)) continue
    live += q.live
    cells += q.cells
    estimate += q.value
  }
  for (const v of f.b.oreVents ?? []) if (distance(p.at, v) < 9 ** 2) vents++
  const preferred = hint && distance(hint, p.at) <= 8 ** 2
  const spawn = f.b.starts[f.info.player - 1]
  const back = spawn && distance(f.home, spawn) > 12 ** 2 && distance(p.at, spawn) < 20 ** 2
  let haul = Infinity
  for (const q of hubs) haul = Math.min(haul, range(q, p.at))
  const priority =
    haul - Math.min(live / 20, 24) - Math.min(vents, 3) * 5 - (preferred ? 14 : 0) - (back ? 10 : 0)
  return { at: p.at, live, cells, estimate, vents, priority, known: p.known }
}

export function ports(f: Front) {
  return f.refineries.filter((r) => !r.combat?.construction?.reverse).map((r) => ramp(f, r))
}

// Conventional refineries have an open ramp. A deployed slave miner or
// yard must leave its own footprint, but no other walls, before driving.
export function roadFrom(f: Front, from: Point, to: Point, type?: string) {
  const vehicle =
    type ??
    f.miners[0]?.type ??
    f.refineries.map((r) => f.products[r.type]!.bonus || f.products[r.type]!.deploy).find(Boolean) ??
    f.mines.find((r) => !building(f.products[r.type]!))?.type
  if (!vehicle) return f.roads.walk(from, to)
  const fixed = f.roads.vehicleObstacles()
  if (!fixed.has(key(f, from))) return f.roads.path({ ...from, type: vehicle }, to)
  for (const r of f.my) {
    const d = f.products[r.type]!
    if (
      !building(d) ||
      from.x < r.x ||
      from.y < r.y ||
      from.x >= r.x + d.width ||
      from.y >= r.y + d.height
    )
      continue
    const mask = fixed.copy()
    for (let y = r.y; y < r.y + d.height; y++)
      for (let x = r.x; x < r.x + d.width; x++) mask.delete(y * f.b.width + x)
    return f.roads.path({ ...from, type: vehicle }, to, 0, mask)
  }
  return null
}

function route(f: Front, at: Point, starts: Point[], unsafe: ReturnType<typeof groundFire>) {
  let best = Infinity
  for (const p of starts) {
    if (distance(p, at) >= best ** 2 || !f.connected('track', p, at)) continue
    const path = roadFrom(f, p, at)
    if (path && path.length < best && !path.some((q) => unsafe(q))) best = path.length
  }
  return best
}

// Two close refineries may open onto different sides of a cliff. Keep
// the one that materially shortens the trip to a still-productive seam.
export function servesReserve(f: Front, r: Row, depots: Row[]) {
  if (!f.ore || depots.length < 2 || !f.truckDepot(r.type)) return false
  const target = f.ore.dock ? f.ore.target : preferred(f)
  if (!target || distance(r, target) > 22 ** 2) return false
  const from = ramp(f, r)
  const others = depots.filter((q) => q !== r && f.truckDepot(q.type)).map((q) => ramp(f, q))
  if (others.some((q) => distance(from, q) < 4 ** 2)) return false
  let total = 0,
    at: Point | undefined
  for (const p of f.h.fields) {
    if (distance(p, target) > 8 ** 2) continue
    total += p.amount * (p.kind === 'gem' ? 2 : 1)
    if (!at || distance(target, p) < distance(target, at)) at = p
  }
  if (!at || total < 96) return false
  const unsafe = groundFire(f)
  const trip = route(f, at, [from], unsafe)
  return trip <= 26 && trip + 4 <= route(f, at, others, unsafe)
}

// A district has to support more than a full conventional truckload,
// spread across several cells. Value gems at twice the same volume of ore.
const fullLoad = (z: Zone) => z.known && z.live >= 48 && z.cells >= 5

// Run before placement and production. The common case stops after a few
// local loads, without grouping a satellite's whole resource survey.
export function surveyOre(f: Front, recovering: boolean): OrePlan {
  const { h, home } = f
  const depots = ports(f)
  const hubs = [...depots]
  // A packed slave miner carries its own processing equipment. If every
  // mine has packed up, check the road from the vehicles, not the yard
  // they may no longer be able to reach. They do not hold a vent en route.
  if (!hubs.length) {
    for (const r of f.mines)
      if (f.profile[r.type]!.slaveMine && !building(f.products[r.type]!) && f.ready(r)) hubs.push(r)
    if (!hubs.length) hubs.push(home)
  }
  // A siege can cut the road from the yard and destroy the last bay
  // while trucks on the other side are still filling up. Their current
  // field stays in the survey, without conferring control of a vent.
  if (f.miners.length && !f.refineries.some((r) => f.truckDepot(r.type) && f.ready(r))) {
    for (const r of f.miners) {
      const m = r.own?.status?.mission
      if (
        m?.kind === 'gather' &&
        !m.returning &&
        m.target &&
        distance(r, m.target) <= 8 ** 2 &&
        f.ready(r) &&
        !hubs.some((p) => distance(p, r) <= 5 ** 2 && f.connected('track', p, r))
      )
        hubs.push(xy(r))
    }
  }
  const workers = Math.max(1, f.mines.length)
  const low = h.credits < 1600
  const hint = preferred(f)
  // A relocated yard has to start the first cross-valley trip while
  // the current seam still pays for another building and its power.
  const spawn = f.b.starts[f.info.player - 1]
  const returnHome =
    spawn &&
    distance(spawn, home) > 12 ** 2 &&
    hint &&
    distance(hint, spawn) < 20 ** 2 &&
    !depots.some((p) => distance(hint, p) <= 14 ** 2 && route(f, hint, [p], () => false) <= 14)
  const threshold = Math.max(120, workers * (returnHome ? 205 : low ? 115 : 85))
  let local = 0,
    tiles = 0
  // Slave mines deploy their own workers. A productive slave mine
  // cannot take another miner's cargo or share its work site.
  const reserve =
    f.miners.length >= 2 &&
    depots.length >= 2 &&
    f.refineries.every((d) => f.truckDepot(d.type)) &&
    h.harvested >= 4000
  const stocks = hubs.map(() => 0)
  const walls = f.roads.vehicleObstacles()
  const reach = hubs.map((q) =>
    walls.has(key(f, q))
      ? undefined
      : localReach(f.b, q, 'track', 16, (x, y) => walls.has(y * f.b.width + x)),
  )
  const bright: (Point | undefined)[] = []
  for (const p of h.fields) {
    let winner = -1,
      best = 15 ** 2 + 1
    for (let i = 0; i < hubs.length; i++) {
      const q = hubs[i]!
      const gap = distance(q, p)
      if (gap < best && f.connected('track', q, p) && (!reach[i] || reach[i]!(p))) {
        winner = i
        best = gap
      }
    }
    if (winner < 0) continue
    const amount = p.amount * (p.kind === 'gem' ? 2 : 1)
    local += amount
    tiles++
    if (reserve) {
      stocks[winner]! += amount
      if (!bright[winner] || distance(hubs[winner]!, bright[winner]!) > best) bright[winner] = p
    } else if (tiles >= 6 && local >= threshold) return {}
  }
  const unsafe = groundFire(f)
  if (reserve && stocks.some((n) => n < 45) && (!returnHome || local >= threshold)) {
    // An exhausted bay can keep sending every empty truck to the next
    // valley. Seed the productive bay on our side before prospecting.
    const i = stocks.indexOf(Math.max(...stocks)),
      target = bright[i]
    if (target && stocks[i]! >= 120 && !unsafe(target, 2) && route(f, target, [hubs[i]!], unsafe) <= 16)
      return { target: xy(target) }
  }
  if (tiles >= 6 && local >= threshold) return {}
  const allies = f.teammates.filter((r) => f.profile[r.type]!.refinery).map(f.center)
  const patches = deposits(f).filter(
    (p) => !walls.has(key(f, p.at)) && hubs.some((q) => f.connected('track', q, p.at)),
  )
  const candidates: Zone[] = []
  const nearby = neighbours(f, patches)
  const control = () => columns(f, [...depots, ...(f.yard ? [home] : [])], unsafe)
  // Enough for one haul, but not enough to wake the entire idle fleet.
  const marginal = () => ({ limit: Math.max(1, Math.floor(control().held / 2)) })
  // Do not mistake a temporarily bombarded field or an enemy's vacated
  // Land Rush spawn for exhaustion. Keep an existing haul alive, but
  // test the route and current guns before committing another truck.
  // Delay expensive detour probes until no safe field has already
  // answered the same question. A working fleet only needs one load.
  const localLeads: Zone[] = []
  let fullest = 0
  const enough = (minimum: number) =>
    fullest >= minimum ||
    localLeads.some((z) => z.live >= minimum && route(f, z.at, hubs, () => false) <= 40)
  for (const p of patches) {
    if (!low && !hubs.some((q) => distance(p.at, q) <= 85 ** 2)) continue
    const z = district(f, p, nearby(p), hint, hubs)
    const near = hubs.some((q) => distance(q, p.at) <= 32 ** 2)
    if (near && fullLoad(z) && z.live > fullest) {
      if (hubs.some((q, i) => distance(q, p.at) <= 15 ** 2 && reach[i]?.(p.at))) fullest = z.live
      else localLeads.push(z)
    }
    if (unsafe(p.at, 2)) continue
    if (!near && f.starts.some((q) => distance(q, p.at) < 16 ** 2) && !f.visible(p.at)) continue
    if (allies.some((a) => distance(a, p.at) < 12 ** 2)) z.priority += 30
    candidates.push(z)
  }
  candidates.sort((a, b) => a.priority - b.priority)
  let safeLoad = false
  for (const z of candidates.filter(fullLoad).slice(0, 8)) {
    const haul = route(f, z.at, hubs, unsafe)
    if (!Number.isFinite(haul)) continue
    safeLoad = true
    fullest = Math.max(fullest, z.live)
    if (haul < 15) {
      if (z.live >= Math.max(96, workers * 70) && !returnHome) return {}
      continue
    }
    if (z.live < Math.min(150, local * 0.5)) continue
    if (local > workers * 80 && !(hint && distance(z.at, hint) < 9 ** 2) && z.live < local * 1.5) continue
    if (local >= workers * 80 && haul > 50) continue
    const dock =
      (h.harvested >= 3000 || local < 48) &&
      haul > 16 &&
      z.live >= 160 &&
      z.cells >= 10 &&
      z.live * (z.vents ? 2 : 1) >= local * 0.55
    return {
      target: xy(z.at),
      ...(dock && { dock: true }),
      ...(recovering && !enough(96) && marginal()),
    }
  }
  const prospect = (): OrePlan => {
    const leads = candidates.filter((z) => !z.known && z.estimate >= 40)
    for (const z of leads.slice(0, 4)) {
      if (Number.isFinite(route(f, z.at, hubs, unsafe))) return { target: xy(z.at), explore: true }
    }
    return {}
  }
  if (enough(recovering ? 96 : 48)) {
    // A nearby field under enemy guns still exists. Keep its fleet,
    // but scout an alternative before the last ore there disappears.
    if (!safeLoad && local < 48 && h.credits < 400 && !f.threats.length) return prospect()
    return {}
  }
  const { held, free } = control()
  const limit = Math.max(recovering && enough(48) ? 1 : 0, Math.floor(held / 2))
  if (!low) return { limit }
  const lead = prospect()
  if (lead.target) return { limit, ...lead }
  // When there is only regrowth, extend a patrol towards the nearest free
  // column. Do not order a truck to mine a cell that has not grown yet.
  for (const at of free.sort((a, b) => distance(a, home) - distance(b, home))) {
    if (
      distance(at, home) > 60 ** 2 ||
      f.starts.some((p) => distance(at, p) < 18 ** 2 && !f.visible(at)) ||
      unsafe(at, 3)
    )
      continue
    if (Number.isFinite(route(f, at, hubs, unsafe))) return { limit, target: xy(at), explore: true }
  }
  return { limit }
}
