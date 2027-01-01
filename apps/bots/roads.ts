import {
  CELL,
  building,
  findPath,
  lineOfFire,
  localRegions,
  nearest,
  ring,
  type staticRegions,
  type regions,
  type Point,
  type Row,
} from '@ra2remake/engine/modules/tactics/api.js'
import { placementMask, type Briefing, type PlacementMask } from '@ra2remake/engine/apps/briefing.js'
import { elevation } from './front.js'

function publicMap({ width, tiles, diagonal, levels, underDeck }: Briefing) {
  return Object.freeze({
    width,
    height: tiles.length,
    tiles,
    diagonal,
    ...(levels && { levels }),
    ...(underDeck && { match: { underDeck } }),
  })
}
// Share only the fixed briefing. Each private terrain wrapper still
// owns its plans, discovered spans and the engine's enclosure proofs.
const maps = new WeakMap<Briefing, ReturnType<typeof publicMap>>()

// The formation planner has a single, exact obstacle mask. Only materialize
// its padded index for longer searches. Both directions can then check it
// without converting every neighbour back to map coordinates.
function survey(mask: PlacementMask, b: Briefing) {
  let bits: Uint32Array | undefined
  const padded = () => (bits ??= mask.padded(b.width, b.tiles.length))
  return {
    group: {},
    preferLookup: true,
    candidates: padded,
    barriers: padded,
    has: (k: number) => mask.has(k),
    [Symbol.iterator]: () => mask[Symbol.iterator](),
  }
}

// Use the engine's ramp, corner and bridge rules with this seat's known
// obstacles. Do not treat a queue of mobile tanks as a permanent road cut.
export class Roads {
  readonly bridgeLanes = new Set<number>()
  private readonly decks: Point[] = []
  private readonly routes = new Map<number, number[]>()
  private readonly terrain
  private solid: PlacementMask | undefined
  private lanes: PlacementMask | undefined
  private rows: readonly Row[] = []
  private changed: ReadonlySet<number> = new Set()
  private readonly probes = new WeakMap<PlacementMask, ReturnType<typeof survey>>()
  private readonly shots = new Map<string, boolean>()
  private previous: PlacementMask | undefined
  private readonly paths = new Map<string, Point[] | null>()
  private checked = false
  private readonly areas = new Map<string, ReturnType<typeof regions>>()
  private readonly goals = new Map<string, Point | null>()
  private readonly walks = new Map<string, Point[] | null>()
  private footMask: PlacementMask | undefined

  constructor(
    private readonly b: Briefing,
    private readonly terrainZones: ReturnType<typeof staticRegions>,
  ) {
    const { width, tiles, levels, terrain } = b
    // Mark the carriageway and the first few cells of each approach.
    // A deck consists of several damage groups, not necessarily stored
    // in the direction of travel. Measure its contiguous footprint.
    const remaining = new Set(Object.keys(b.bridges).map(Number))
    for (const start of remaining) {
      const deck = [start]
      remaining.delete(start)
      let left = width,
        right = 0,
        top = tiles.length,
        bottom = 0
      for (const k of deck) {
        const x = k % width,
          y = Math.floor(k / width)
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
        for (const next of [k - width, k + width, k - 1, k + 1])
          if (Math.abs((next % width) - x) <= 1 && remaining.delete(next)) deck.push(next)
      }
      for (const k of deck) {
        this.bridgeLanes.add(k)
        this.decks.push({ x: k % width, y: Math.floor(k / width) })
        for (const step of [-1, 1, -width, width]) {
          const across = Math.abs(step) === 1
          if (across ? bottom - top > 2 : right - left > 2) continue
          for (let i = 1; i <= 4; i++) {
            const cell = k + step * i,
              x = cell % width,
              y = Math.floor(cell / width)
            const tile = tiles[y]?.[x]
            if (!tile || !terrain[tile]?.track || Math.abs(x - (k % width)) > i) break
            // Stop at the first wide plaza. Past the narrow ramp this
            // can be the only flat site large enough for a war factory.
            if (
              i > 2 &&
              !b.bridges[cell] &&
              [-3, 3].every((n) => {
                const cx = across ? x : x + n,
                  cy = across ? y + n : y
                const side = tiles[cy]?.[cx]
                return side && terrain[side]?.track && levels?.[cy]?.[cx] === levels?.[y]?.[x]
              })
            )
              break
            this.bridgeLanes.add(cell)
          }
        }
      }
    }
    let map = maps.get(b)
    if (!map) {
      map = publicMap(b)
      if (Object.isFrozen(b)) maps.set(b, map)
    }
    this.terrain = Object.freeze({ terrain, map })
  }

  observe(rows: readonly Row[], changed: ReadonlySet<number>) {
    this.rows = rows
    this.changed = changed
    this.solid = undefined
    this.lanes = undefined
    this.checked = false
    this.shots.clear()
    this.goals.clear()
  }

  foundations() {
    return (this.solid ??= placementMask(
      this.b,
      this.rows.filter((r) => building(this.b.products[r.type]!)),
      [],
      this.changed,
    ))
  }

  // Construction needs the entire foundation. A vehicle can still cross
  // an open refinery or shipyard apron. War factory ramps and service
  // bays are private to the vehicles entering or leaving those buildings.
  vehicleObstacles() {
    if (this.lanes) return this.lanes
    const fixed = this.foundations()
    let lanes = fixed
    for (const r of this.rows) {
      const d = this.b.products[r.type]!
      if (d.solidRows >= d.width || (!d.unload && !d.producers.includes('naval'))) continue
      if (lanes === fixed) lanes = fixed.copy()
      for (let x = r.x + d.solidRows; x < r.x + d.width; x++)
        for (let y = r.y; y < r.y + d.height; y++) lanes.delete(y * this.b.width + x)
    }
    return (this.lanes = lanes)
  }

  reserve(key: number) {
    const fixed = this.foundations()
    fixed.add(key)
    this.probes.delete(fixed)
    this.lanes?.add(key)
    if (this.lanes) this.probes.delete(this.lanes)
    this.walks.clear()
    this.paths.clear()
    if (this.checked) {
      this.checked = false
      this.goals.clear()
    }
    this.shots.clear()
  }

  private traffic(mask: PlacementMask) {
    let entry = this.probes.get(mask)
    if (!entry) this.probes.set(mask, (entry = survey(mask, this.b)))
    return entry
  }

  private footPaths(blocked: PlacementMask) {
    if (blocked !== this.footMask) {
      if (this.footMask && !blocked.equals(this.footMask)) this.walks.clear()
      this.footMask = blocked
    }
    return this.walks
  }

  path(r: Point & { type: string }, to: Point, range = 0, blocked = this.vehicleObstacles()) {
    const movement = this.b.units[r.type]!.movement
    // Only the two surveyed masks have a known lifetime. A convoy or
    // placement probe can edit its own traffic mask between calls.
    let cache
    if (blocked === this.solid) cache = this.footPaths(blocked)
    else if (blocked === this.lanes) {
      this.refresh()
      cache = this.paths
    } else return findPath(this.terrain, r, to, movement, blocked, range * CELL)
    const key = [movement, range, r.x, r.y, +!!r.under, to.x, to.y, +!!to.under].join('/')
    const known = cache.get(key)
    if (known !== undefined) return known
    const path = findPath(this.terrain, r, to, movement, this.traffic(blocked), range * CELL)
    if (cache.size >= 96) cache.clear()
    cache.set(key, path)
    return path
  }

  walk(from: Point, to: Point) {
    // A survey tests the same roads for many crews. Cache only geometry,
    // never the risk or the selected orders, across identical foundations.
    // Unlike vehicles, infantry cannot cross a refinery's unloading apron.
    let blocked = this.foundations()
    this.footPaths(blocked)
    let key = [from.x, from.y, +!!from.under, to.x, to.y, +!!to.under].join('/')
    // A planning origin can be inside our yard. Let the survey leave
    // that foundation without making the rest of the buildings passable.
    const { width, products } = this.b
    let origin: Row | undefined
    if (blocked.has(from.y * width + from.x)) {
      origin = this.rows.find((r) => {
        const d = products[r.type]!
        return (
          building(d) &&
          r.x <= from.x &&
          from.x < r.x + d.width &&
          r.y <= from.y &&
          from.y < r.y + d.height
        )
      })
      if (origin) {
        const d = products[origin.type]!
        // Two smaller buildings may occupy exactly the same set of
        // cells as one large site. Include just the footprint opened here.
        key += ':' + [origin.x, origin.y, d.width, d.height].join('/')
      }
    }
    const known = this.walks.get(key)
    if (known !== undefined) return known
    if (origin) {
      const d = products[origin.type]!
      blocked = blocked.copy()
      for (let y = origin.y; y < origin.y + d.height; y++)
        for (let x = origin.x; x < origin.x + d.width; x++) blocked.delete(y * width + x)
    }
    // An occupied endpoint is approached from a neighbouring cell.
    const range = blocked.has(to.y * width + to.x) ? CELL : 0
    const path = findPath(
      this.terrain,
      from,
      to,
      'foot',
      blocked === this.solid ? this.traffic(blocked) : blocked,
      range,
    )
    if (this.walks.size >= 96) this.walks.clear()
    this.walks.set(key, path)
    return path
  }

  // Keep a through lane from each factory ramp to a nearby crossing.
  // Cache only while the actual foundations and broken spans agree.
  driveway(from: Point) {
    // A large map can have bridges nowhere near this base.
    if (!this.decks.some((p) => (p.x - from.x) ** 2 + (p.y - from.y) ** 2 < 28 ** 2)) return []
    this.refresh()
    const key = from.y * this.b.width + from.x
    const known = this.routes.get(key)
    if (known) return known
    const lane: number[] = []
    this.routes.set(key, lane)
    const fixed = this.vehicleObstacles()
    const { tiles, terrain, levels, diagonal, width, underDeck } = this.b
    const closest = (accept: (p: Point) => boolean) => {
      let nearest: Point | undefined,
        best = 28 ** 2
      for (const p of this.decks) {
        const gap = (p.x - from.x) ** 2 + (p.y - from.y) ** 2
        if (gap < best && accept(p)) {
          best = gap
          nearest = p
        }
      }
      return nearest
    }
    // Reaching the nearest open deck on the surface proves that a
    // larger survey would choose it too. A local failure proves nothing:
    // the route may leave the square or use a road under another bridge.
    let nearest: Point | undefined
    if (!from.under && !this.areas.has('track')) {
      const blocked = (x: number, y: number) => fixed.has(y * width + x)
      const first = closest((p) => !blocked(p.x, p.y) && !!terrain[tiles[p.y]![p.x]!]!.track)
      if (!first || blocked(from.x, from.y)) return lane
      const radius = Math.max(Math.abs(first.x - from.x), Math.abs(first.y - from.y)) + 4
      // Near a cliff either side of a diagonal may be on a different
      // floor. Only axial steps prove a surface route without deck data.
      const at = localRegions(
        tiles,
        terrain,
        levels,
        'track',
        diagonal && !underDeck,
        from,
        radius,
        blocked,
      )
      const id = at(from)
      if (id && at(first) === id) nearest = first
    }
    if (!nearest) {
      const area = this.zones('track').at
      const id = area(from)
      if (!id) return lane
      nearest = closest((p) => area(p) === id)
    }
    if (!nearest) return lane
    const path = findPath(this.terrain, from, nearest, 'track', this.traffic(fixed))
    if (path && path.length <= 36) for (const p of path) lane.push(p.y * this.b.width + p.x)
    return lane
  }

  // Only relabel the map when the set of known foundations or missing
  // bridge cells changes. Unit positions, ore and fog are not obstacles.
  private refresh() {
    if (!this.checked) {
      const fixed = this.vehicleObstacles()
      if (!this.previous || !fixed.equals(this.previous)) {
        this.previous = fixed.copy()
        this.areas.clear()
        this.routes.clear()
        this.paths.clear()
      }
      this.checked = true
    }
  }

  zones(movement: string, preview?: PlacementMask) {
    // A proposed foundation must not replace the current navigation cache.
    if (preview) return this.terrainZones(movement, preview)
    this.refresh()
    let zones = this.areas.get(movement)
    if (!zones) {
      zones = this.terrainZones(movement, this.previous)
      this.areas.set(movement, zones)
    }
    return zones
  }

  // The destination may itself be a building. Look for a firing cell
  // on the column's side of the cut, not just any cell near the centre.
  approach(r: Row, goal: Point, range: number) {
    const movement = this.b.units[r.type]!.movement
    const area = this.zones(movement).at
    const origin = area(r)
    if (!origin) return
    if (area(goal) === origin) return goal
    const key = [movement, origin, goal.x, goal.y, !!goal.under, range].join(':')
    const saved = this.goals.get(key)
    if (saved !== undefined) return saved ?? undefined
    for (let n = 1; n <= range; n++)
      for (const p of ring(goal, 1, 1, n)) {
        if ((p.x - goal.x) ** 2 + (p.y - goal.y) ** 2 > range ** 2 || area(p) !== origin) continue
        this.goals.set(key, p)
        return p
      }
    this.goals.set(key, null)
    return undefined
  }

  // Tactical pursuit is a short move to firing range, not a strategic
  // detour around the lake. Test the near edge of a large target. Guns
  // already in range and airborne attackers do not need a ground route.
  pursue(r: Row, target: Row, weapon: string) {
    const { products, units } = this.b
    // Shore infantry can fire downhill, but cannot chase a warship
    // out to sea. Test for a firing position before peeling them off.
    const group = products[r.type]!.group
    const unit = units[r.type]!
    if (unit.movement === 'air' || (group !== 'vehicle' && group !== 'infantry')) return true
    const shore = group === 'infantry' && products[target.type]!.marine
    if (group === 'infantry' && !shore && !(unit.movement === 'foot' && unit.tags.includes('basic')))
      return true
    const range = this.b.guns[weapon]!.range / CELL
    const at = nearest(r, target, products[target.type]!)
    const gap = (at.x - r.x) ** 2 + (at.y - r.y) ** 2
    if (gap > 14 ** 2) return true
    // Don't peel off a passing column for a building screened by a
    // cliff. Attack orders try to go around the cliff and can be lost
    // below a bridge, sending the vehicle back to the same firing point.
    const mission = r.own?.status?.mission
    if (
      mission?.kind === 'advance' &&
      building(products[target.type]!) &&
      (mission.target.x - at.x) ** 2 + (mission.target.y - at.y) ** 2 > 14 ** 2 &&
      lineOfFire(this.terrain, r, at, this.b.weapons[weapon]!) === 'blocked'
    )
      return false
    if (gap <= range ** 2) return true
    if (
      this.b.weapons[weapon]?.subjectToElevation &&
      gap <= (range + 2) ** 2 &&
      elevation(this.b, r) - elevation(this.b, at) >= 4
    )
      return true
    // A survivor stranded by a wall can still shoot across it. Only
    // require an accessible firing cell when the target is out of range.
    if (group === 'infantry' && !shore) return !this.zones('foot').at(r) || !!this.approach(r, at, range)
    const key = r.id + ':' + target.id + ':' + range
    const saved = this.shots.get(key)
    if (saved !== undefined) return saved
    const path = this.path(r, at, range)
    const steps = Math.ceil(Math.sqrt(gap) - range)
    const ok = !!path && path.length <= 6 + 2 * steps
    this.shots.set(key, ok)
    return ok
  }
}
