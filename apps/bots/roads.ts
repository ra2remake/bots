import {
  CELL,
  building,
  findPath,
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

  constructor(
    private readonly b: Briefing,
    private readonly terrainZones: ReturnType<typeof staticRegions>,
  ) {
    const { width, tiles, diagonal, levels, underDeck, terrain } = b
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
    if (this.checked) {
      this.checked = false
      this.goals.clear()
    }
    this.shots.clear()
  }

  path(r: Row, to: Point, range = 0, blocked = this.vehicleObstacles()) {
    return findPath(this.terrain, r, to, this.b.units[r.type]!.movement, blocked, range * CELL)
  }

  // Only relabel the map when the set of known foundations or missing
  // bridge cells changes. Unit positions, ore and fog are not obstacles.
  zones(movement: string) {
    if (!this.checked) {
      const fixed = this.vehicleObstacles()
      if (fixed.size !== this.previous.size || !this.same(fixed)) {
        this.previous = new Set(fixed)
        this.areas.clear()
      }
      this.checked = true
    }
    let zones = this.areas.get(movement)
    if (!zones) {
      zones = this.terrainZones(movement, this.previous)
      this.areas.set(movement, zones)
    }
    return zones
  }

  private same(fixed: PlacementMask) {
    for (const k of this.previous) if (!fixed.has(k)) return false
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
    if (products[r.type]!.group !== 'vehicle' || units[r.type]!.movement === 'air') return true
    const range = this.b.guns[weapon]!.range / CELL
    const at = nearest(r, target, products[target.type]!)
    const gap = (at.x - r.x) ** 2 + (at.y - r.y) ** 2
    if (gap <= range ** 2 || gap > 14 ** 2) return true
    if (
      this.b.weapons[weapon]?.subjectToElevation &&
      gap <= (range + 2) ** 2 &&
      elevation(this.b, r) - elevation(this.b, at) >= 4
    )
      return true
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
