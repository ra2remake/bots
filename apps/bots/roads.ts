import {
  CELL,
  building,
  findPath,
  lineOfFire,
  nearest,
  ring,
  type staticRegions,
  type regions,
  type Point,
  type Row,
} from '@ra2remake/engine/modules/tactics/api.js'
import { placementMask, type Briefing, type PlacementMask } from '@ra2remake/engine/apps/briefing.js'
import { elevation } from './front.js'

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
  private readonly shots = new Map<string, boolean>()
  private previous = new Set<number>()
  private checked = false
  private readonly areas = new Map<string, ReturnType<typeof regions>>()
  private readonly goals = new Map<string, Point | null>()
  private readonly walks = new Map<string, Point[] | null>()
  private footMask: PlacementMask | undefined

  constructor(
    private readonly b: Briefing,
    private readonly terrainZones: ReturnType<typeof staticRegions>,
  ) {
    const { width, tiles, diagonal, levels, underDeck, terrain } = b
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
    this.terrain = Object.freeze({
      terrain,
      map: {
        width,
        height: tiles.length,
        tiles,
        diagonal,
        ...(levels && { levels }),
        ...(underDeck && { match: { underDeck } }),
      },
    })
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
    this.foundations().add(key)
    this.lanes?.add(key)
    this.walks.clear()
    if (this.checked) {
      this.checked = false
      this.goals.clear()
    }
    this.shots.clear()
  }

  path(r: Point & { type: string }, to: Point, range = 0, blocked = this.vehicleObstacles()) {
    return findPath(this.terrain, r, to, this.b.units[r.type]!.movement, blocked, range * CELL)
  }

  walk(from: Point, to: Point) {
    // A survey tests the same roads for many crews. Cache only geometry,
    // never the risk or the selected orders, across identical foundations.
    // Unlike vehicles, infantry cannot cross a refinery's unloading apron.
    let blocked = this.foundations()
    if (blocked !== this.footMask) {
      if (this.footMask && !this.same(blocked, this.footMask)) this.walks.clear()
      this.footMask = blocked
    }
    const key = [from.x, from.y, +!!from.under, to.x, to.y, +!!to.under].join('/')
    const known = this.walks.get(key)
    if (known !== undefined) return known
    // A planning origin can be inside our yard. Let the survey leave
    // that foundation without making the rest of the buildings passable.
    const { width, products } = this.b
    if (blocked.has(from.y * width + from.x)) {
      const origin = this.rows.find((r) => {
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
        blocked = blocked.copy()
        for (let y = origin.y; y < origin.y + d.height; y++)
          for (let x = origin.x; x < origin.x + d.width; x++) blocked.delete(y * width + x)
      }
    }
    // An occupied endpoint is approached from a neighbouring cell.
    const range = blocked.has(to.y * width + to.x) ? CELL : 0
    const path = findPath(this.terrain, from, to, 'foot', blocked, range)
    if (this.walks.size >= 96) this.walks.clear()
    this.walks.set(key, path)
    return path
  }

  // Keep a through lane from each factory ramp to a nearby crossing.
  // Cache only while the actual foundations and broken spans agree.
  driveway(from: Point) {
    const area = this.zones('track').at
    const key = from.y * this.b.width + from.x
    const known = this.routes.get(key)
    if (known) return known
    const lane: number[] = []
    this.routes.set(key, lane)
    const id = area(from)
    if (!id) return lane
    let nearest: Point | undefined,
      best = 28 ** 2
    for (const p of this.decks) {
      const gap = (p.x - from.x) ** 2 + (p.y - from.y) ** 2
      if (gap < best && area(p) === id) {
        best = gap
        nearest = p
      }
    }
    if (!nearest) return lane
    const path = findPath(this.terrain, from, nearest, 'track', this.vehicleObstacles())
    if (path && path.length <= 36) for (const p of path) lane.push(p.y * this.b.width + p.x)
    return lane
  }

  // Only relabel the map when the set of known foundations or missing
  // bridge cells changes. Unit positions, ore and fog are not obstacles.
  private refresh() {
    if (!this.checked) {
      const fixed = this.vehicleObstacles()
      if (!this.same(fixed, this.previous)) {
        this.previous = new Set(fixed)
        this.areas.clear()
        this.routes.clear()
      }
      this.checked = true
    }
  }

  zones(movement: string, preview?: PlacementMask) {
    // A proposed foundation must not replace the current navigation cache.
    if (preview) return this.terrainZones(movement, new Set(preview))
    this.refresh()
    let zones = this.areas.get(movement)
    if (!zones) {
      zones = this.terrainZones(movement, this.previous)
      this.areas.set(movement, zones)
    }
    return zones
  }

  private same(fixed: PlacementMask, previous: PlacementMask | ReadonlySet<number>) {
    if (fixed.size !== previous.size) return false
    for (const k of previous) if (!fixed.has(k)) return false
    return true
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
