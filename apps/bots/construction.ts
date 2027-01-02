import { island } from './islands.js'
import { repairLane } from './bridges.js'
import {
  building,
  CELL,
  footprint,
  nearest,
  neighbors,
  ring,
  siteClear,
  stageDelay,
  wallLine,
} from '@ra2remake/engine/modules/tactics/api.js'
import { canPlace, type PlacementMask } from '@ra2remake/engine/apps/briefing.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import {
  bunkerTank,
  distance,
  localAreas,
  localReach,
  outlet,
  vehicleExits,
  vehicleOutlet,
  type Front,
} from './front.js'
import { alliedFront, deposits, groundFire, miningPosts } from './geography.js'

// Measure the road across the direction of travel, including height
// differences at ramps. A pass may sit right on an unobstructed line.
function bottleneck(path: Point[], pass: (a: Point, b: Point) => boolean) {
  let narrowest = 5,
    gate: Point | undefined
  for (let i = 5; i < Math.min(18, path.length - 1); i++) {
    const p = path[i]!,
      a = path[i - 2]!,
      b = path[Math.min(path.length - 1, i + 2)]!
    const dx = Math.abs(b.y - a.y) > Math.abs(b.x - a.x) ? 1 : 0,
      dy = 1 - dx
    const edge = (side: number) => {
      let n = 0,
        last = p
      while (n < narrowest) {
        const q = { x: last.x + side * dx, y: last.y + side * dy }
        if (!pass(last, q)) break
        last = q
        n++
      }
      return n
    }
    const left = edge(-1),
      right = edge(1)
    if (1 + left + right >= narrowest) continue
    narrowest = 1 + left + right
    const offset = (right - left) / 2
    gate = { x: p.x + dx * offset, y: p.y + dy * offset }
  }
  return gate
}

type Approach = { entrance: Point; gate?: Point | undefined }

// Only trace a detour when the direct line crosses water or a cliff.
// A bridge can put the entrance on the opposite side of a base.
function approachFrom(f: Front, base: Point, enemy: Point): Approach {
  const { width, tiles, levels, diagonal } = f.b
  const move = f.connected('track', base, enemy) ? 'track' : 'foot'
  const zone = f.zones(move).at,
    area = zone(base)
  if (!area || zone(enemy) !== area) return { entrance: enemy }
  const level = (p: Point) => parseInt(levels?.[p.y]?.[p.x] ?? '0', 32)
  const pass = (a: Point, b: Point) => zone(b) === area && Math.abs(level(a) - level(b)) <= 1
  const n = Math.max(Math.abs(base.x - enemy.x), Math.abs(base.y - enemy.y))
  const step = (a: Point, b: Point, direct = false) => {
    if (!pass(a, b)) return false
    if (a.x === b.x || a.y === b.y) return true
    const x = { x: b.x, y: a.y },
      y = { x: a.x, y: b.y }
    // Approximate the bearing to distant bases as before. At a nearby
    // ramp we need the actual crossing, so both side cells must be open.
    if (!f.contested) return direct || pass(a, x) || pass(a, y)
    return !!zone(x) && !!zone(y)
  }
  // A distant spawn offers many routes. Do not commit both guns to
  // one narrow turn chosen by an arbitrary shortest path.
  const path = [base]
  const gate = () => (f.contested ? bottleneck(path, pass) : undefined)
  let last = base
  for (let i = 1; i <= n; i++) {
    const p = {
      x: Math.round(base.x + ((enemy.x - base.x) * i) / n),
      y: Math.round(base.y + ((enemy.y - base.y) * i) / n),
    }
    if (!step(last, p, true)) break
    if (i <= 19) path.push(p)
    last = p
  }
  if (last.x === enemy.x && last.y === enemy.y) return { entrance: enemy, gate: gate() }
  const key = (p: Point) => p.y * width + p.x
  const point = (k: number) => ({ x: k % width, y: Math.floor(k / width) })
  const steps = diagonal ? ([...neighbors, [1, 1], [-1, 1], [-1, -1], [1, -1]] as const) : neighbors
  const prev = new Int32Array(width * tiles.length).fill(-1)
  const start = key(base),
    goal = key(enemy)
  const queue = [start]
  prev[start] = start
  for (let i = 0; i < queue.length && prev[goal] === -1; i++) {
    const k = queue[i]!,
      p = point(k)
    for (const [dx, dy] of steps) {
      const next = { x: p.x + dx, y: p.y + dy },
        j = key(next)
      if (prev[j] !== -1 || !step(p, next)) continue
      prev[j] = k
      queue.push(j)
    }
  }
  if (prev[goal] === -1) return { entrance: enemy }
  path.length = 0
  for (let i = goal; i !== start; i = prev[i]!) path.push(point(i))
  path.push(base)
  path.reverse()
  return {
    entrance: path.find((p) => distance(p, base) >= 8 ** 2) ?? enemy,
    gate: gate(),
  }
}

type Aim = Point & { gate?: Point; range?: number }

function defenseAim(f: Front, type: string): Aim {
  const { my, tag, enemies, products, units, home, objective, center } = f
  const incoming =
    enemies
      .filter(
        (r) => distance(r, home) < 34 ** 2 && units[r.type]!.weapons.length && !tag(r.type, 'scout'),
      )
      .sort((a, b) => distance(home, a) - distance(home, b))[0] ?? objective
  const guards = my.filter((a) => tag(a.type, 'guard') || tag(a.type, 'open'))
  if (tag(type, 'antiair') && f.airPost) return f.airPost
  if (f.portGun && (tag(type, 'prism') || tag(type, 'tesla'))) {
    const gate = center(f.portGun)
    return { ...gate, gate, range: f.profile[type]!.range }
  }
  if (f.bridgeHead && (tag(type, 'guard') || tag(type, 'open')) && type !== 'gtgcan') {
    const gate = f.bridgeHead
    return { ...gate, gate, range: tag(type, 'open') ? 6 : f.profile[type]!.range }
  }
  if (
    tag(type, 'antiair') &&
    (type !== 'yaggun' || enemies.some((r) => units[r.type]!.movement === 'air' && f.armed(r)))
  ) {
    const n = my.filter((r) => tag(r.type, 'antiair') && products[r.type]!.group === 'defense').length
    const dx = incoming.x - home.x,
      dy = incoming.y - home.y
    const norm = Math.max(1, Math.hypot(dx, dy))
    const forward = [6, 4, 4, -2][n % 4]!,
      side = [0, 4, -4, 0][n % 4]!
    return {
      x: home.x + (dx * forward - dy * side) / norm,
      y: home.y + (dy * forward + dx * side) / norm,
    }
  }
  const mine =
    incoming !== objective &&
    !f.beyondLine(incoming) &&
    my.find(
      (a) =>
        tag(a.type, 'refinery') &&
        distance(incoming, a) < 15 ** 2 &&
        !guards.some((g) => distance(g, center(a)) < 5 ** 2),
    )
  const base = mine ? center(mine) : home
  // The scouting objective rotates between opponents. Keep watching a
  // nearby neighbour unless a real attack has reached another perimeter.
  const rival = f.starts.find((p) => f.connected('foot', base, p))
  const goal =
    !mine &&
    f.contested &&
    rival &&
    (incoming === objective ||
      f.beyondLine(incoming) ||
      distance(rival, incoming) < distance(rival, base))
      ? rival
      : incoming
  const route = f.connected('foot', base, goal) ? goal : (rival ?? goal)
  const { entrance, gate } = approachFrom(f, base, route)
  if (gate && !mine && type !== 'gtgcan') {
    const range = tag(type, 'open') ? 6 : f.profile[type]!.range
    // The first two guns can cross fire on the road. Let later guns
    // cover the rest of the base and any exposed mining posts.
    const covered = guards.filter(
      (r) =>
        products[r.type]!.group === 'defense' &&
        distance(center(r), gate) <= (tag(r.type, 'open') ? 6 : f.profile[r.type]!.range) ** 2,
    )
    if (range && covered.length < 2) {
      const scale = Math.min(0.65, (range - 1) / Math.max(1, Math.sqrt(distance(base, gate))))
      return { x: gate.x + (base.x - gate.x) * scale, y: gate.y + (base.y - gate.y) * scale, gate, range }
    }
  }
  const length = Math.max(1, Math.sqrt(distance(entrance, base)))
  const radius =
    type === 'gtgcan' ? 3 : mine ? 4 : entrance !== route ? 6 : Math.min(7, Math.max(3, length - 7))
  return {
    x: base.x + (radius * (entrance.x - base.x)) / length,
    y: base.y + (radius * (entrance.y - base.y)) / length,
  }
}

// A dock on a small inland pond is of no use to a bombardment fleet.
// Test each connected body of water just once per siting decision.
export function seaway(f: Front, allowTransport = false) {
  const rank = coastPriority(f, allowTransport)
  return (at: Point) => rank(at) > 0
}

export function coastPriority(f: Front, allowTransport = false) {
  const ship = Object.keys(f.products).find(
    (id) =>
      f.products[id]!.group === 'naval' &&
      f.products[id]!.faction === f.h.faction &&
      f.tag(id, 'artillery'),
  )
  const movement = ship ? f.units[ship]!.movement : 'float'
  const range = ship
    ? Math.max(
        ...[...f.units[ship]!.weapons, f.products[ship]!.secondary].map(
          (id) => (f.b.guns[id]?.range ?? 0) / CELL,
        ),
      )
    : 20
  const landing = allowTransport && f.h.faction !== 'allies' ? island(f) : undefined
  const assets = f.enemies.filter(
    (r) =>
      f.products[r.type]!.marine ||
      f.tag(r.type, 'yard') ||
      f.provides(r.type, 'factory') ||
      f.provides(r.type, 'proc') ||
      f.armed(r),
  )
  const objectives = assets.length ? assets.map(f.center) : f.starts
  const region = f.zones(movement).at
  const waters = new Map<number, number>()
  const inRange = (area: number, target: Point) => {
    if (region(target) === area) return true
    // Only existence matters. Scan the disk without allocating ring points.
    const radius = Math.floor(range)
    const p = { x: 0, y: 0 }
    for (let dy = -radius; dy <= radius; dy++) {
      p.y = target.y + dy
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > range ** 2) continue
        p.x = target.x + dx
        if (region(p) === area) return true
      }
    }
    return false
  }
  return (at: Point) => {
    const area = region(at)
    const found = waters.get(area)
    if (found !== undefined) return found
    const ferry = landing && f.connected('hover', at, landing.shore) && f.connected('hover', at, f.home)
    if (!area) return ferry ? 1 : 0
    // A carrier on the far side of an island cannot be intercepted from
    // the nearest beach. Rank each navigable body of water just once.
    let score = ferry ? 1 : 0
    for (const r of assets) {
      if (!f.products[r.type]!.marine || region(f.center(r)) !== area) continue
      score = Math.max(
        score,
        f.tag(r.type, 'artillery') ? 12 : f.products[r.type]!.producers.includes('naval') ? 7 : 5,
      )
    }
    if (!score && objectives.some((target) => inRange(area, target))) score = 1
    if (score && f.starts.some((target) => inRange(area, target))) score += 1
    waters.set(area, score)
    return score
  }
}

// A factory may still reach open space behind the base after the only
// road to the front is sealed. Compare the roads entering a small square
// before and after construction, including auto-linked sections of wall.
// An empty pocket enclosed by the new building need not carry traffic.
function splitsRoad(
  f: Front,
  type: string,
  site: Point,
  movement: string,
  ramps: Point[],
  spans?: ReadonlySet<number>,
) {
  const { b, products } = f
  const box = products[type]!
  const center = { x: site.x + Math.floor(box.width / 2), y: site.y + Math.floor(box.height / 2) }
  const radius = Math.max(8, box.wallRange + 2)
  const fixed = f.foundations()
  const solid = (x: number, y: number) => fixed.has(y * b.width + x)
  const after = localAreas(
    b,
    center,
    movement,
    radius,
    (x, y) =>
      solid(x, y) ||
      !!spans?.has(y * b.width + x) ||
      (x >= site.x && x < site.x + box.width && y >= site.y && y < site.y + box.height),
  )
  const exits = new Map<number, Point>()
  const mark = (p: Point) => {
    const id = after(p)
    if (id && !exits.has(id)) exits.set(id, p)
  }
  for (const p of ring(center, 1, 1, radius)) mark(p)
  // An empty pocket off the ramp can swallow a whole queue when
  // the main gate is busy. Require two distinct landing cells. One
  // occupied cell stops further deliveries there, and any actual
  // vehicle in danger of being trapped is protected below.
  const landing = new Map<number, Point>()
  for (const p of ramps) {
    const id = after(p)
    if (!id || exits.has(id)) continue
    const first = landing.get(id)
    if (!first) landing.set(id, p)
    else if (distance(first, p)) exits.set(id, p)
  }
  // An approach along the edge of a plateau may end inside this crop.
  // Don't trap a friendly vehicle or mobile infantry in a dead end.
  for (const group of [f.my, f.teammates])
    for (const r of group) {
      // The truck may be out collecting ore. Its only way back to
      // the bay matters even when the entire apron is empty.
      const unload = f.ore && f.products[r.type]!.unload
      if (unload) {
        mark({ x: r.x + unload.x + 1, y: r.y + unload.y })
        continue
      }
      if (
        Math.abs(r.x - center.x) >= radius ||
        Math.abs(r.y - center.y) >= radius ||
        !(
          (f.products[r.type]!.group === 'infantry' &&
            f.units[r.type]!.movement === 'foot' &&
            !r.combat?.deployed &&
            !f.profile[r.type]!.worker) ||
          (f.products[r.type]!.group === 'vehicle' &&
            (f.units[r.type]!.movement === movement || f.units[r.type]!.movement === 'wheel'))
        )
      )
        continue
      mark(r)
    }
  if (exits.size < 2) return false
  const before = localAreas(b, center, movement, radius, solid)
  const roads = new Set<number>()
  for (const p of exits.values()) {
    const id = before(p)
    if (roads.has(id)) return true
    roads.add(id)
  }
  return false
}

// The shipyard itself can cut its launch cell off from an otherwise
// connected sea. Test the normal exit or the nearest water on the rim,
// leaving the repair apron passable, just as it is for sailing ships.
function openHarbour(f: Front, type: string, site: Point) {
  const d = f.products[type]!
  const out = outlet(site, d)
  if (!out) return true
  const fixed = f.roads.vehicleObstacles()
  const passable = (p: Point) => {
    const tile = f.b.tiles[p.y]?.[p.x]
    return tile && f.b.terrain[tile]!.float && !fixed.has(p.y * f.b.width + p.x)
  }
  const gap = (p: Point) => Math.abs(p.x - out.x) + Math.abs(p.y - out.y)
  const at = passable(out)
    ? out
    : [...ring(site, d.width, d.height)].filter(passable).sort((a, b) => gap(a) - gap(b))[0]
  if (!at) return false
  const reach = localReach(
    f.b,
    at,
    'float',
    8,
    (x, y) =>
      fixed.has(y * f.b.width + x) ||
      (x >= site.x && x < site.x + d.solidRows && y >= site.y && y < site.y + d.height),
  )
  // A ship can travel eight cells into a bay even after the last channel
  // to the sea has been cut. Only check the full basin if a previously
  // open local route disappears. A longer way around an island is fine.
  let open = false
  let before: typeof reach | undefined
  let basin: ReturnType<Front['zones']> | undefined
  for (const p of ring(at, 1, 1, 8)) {
    if (reach(p)) {
      open = true
      continue
    }
    if (!passable(p)) continue
    before ??= localReach(f.b, at, 'float', 8, (x, y) => fixed.has(y * f.b.width + x))
    if (!before(p)) continue
    if (!basin) {
      const proposed = fixed.copy()
      for (let x = site.x; x < site.x + d.solidRows; x++)
        for (let y = site.y; y < site.y + d.height; y++) proposed.add(y * f.b.width + x)
      basin = f.roads.zones('float', proposed)
    }
    if (!basin(at, p)) return false
  }
  return open
}

// A clear door can still lead to a cul-de-sac between a cliff and the base.
// Test a bounded piece of terrain using the engine's elevation and corner rules.
// Other factories with an already blocked exit must not freeze construction.
function factoryAccess(f: Front, type: string) {
  const { b, products } = f
  const d = products[type]!
  const movement = b.units[f.find('vehicle', 'tank') ?? '']?.movement ?? 'track'
  type Gate = Point & { foot?: boolean }
  const gates: Gate[] = []
  const ramps: Point[] = []
  for (const group of [f.my, f.teammates])
    for (const r of group)
      if (products[r.type]!.producers.includes('vehicle') && !f.tag(r.type, 'command-post'))
        ramps.push(...vehicleExits(b, r, movement))
  for (const r of f.my) {
    const box = products[r.type]!
    if (box.producers.includes('vehicle')) {
      const at = vehicleOutlet(f, r, movement)
      if (at) gates.push(at)
    } else if (box.producers.includes('infantry') || box.provides.includes('cloner')) {
      // The vats deliver a copy through a barracks door without owning
      // an infantry queue. Keep a way out even while the door is empty.
      const at = outlet(r, box)
      if (at) gates.push({ ...at, foot: true })
    }
    if (d.wallRange && box.unload) gates.push({ x: r.x + box.unload.x + 1, y: r.y + box.unload.y })
  }
  const factory = d.producers.includes('vehicle')
  const barracks = d.producers.includes('infantry') || d.provides.includes('cloner')
  if (d.producers.includes('naval') && !gates.length) return
  const fixed = f.foundations()
  const radius = 14
  function open(gate: Gate, site?: Point, spans?: ReadonlySet<number>, field?: Point) {
    if (gate.x < 0 || gate.y < 0 || gate.x >= b.width || gate.y >= b.tiles.length) return false
    const reachable = localReach(
      b,
      gate,
      gate.foot ? 'foot' : movement,
      radius,
      (x, y) =>
        fixed.has(y * b.width + x) ||
        !!spans?.has(y * b.width + x) ||
        !!(site && x >= site.x && x < site.x + d.width && y >= site.y && y < site.y + d.height),
    )
    if (field) return reachable(field)
    for (const p of ring(gate, 1, 1, radius)) if (reachable(p)) return true
    return false
  }
  const active = gates.filter((at) => open(at))
  return (site: Point, spans?: ReadonlySet<number>, field?: Point) => {
    if (splitsRoad(f, type, site, movement, ramps, spans)) return Infinity
    let penalty = 0
    for (const gate of active) {
      if (
        site.x > gate.x + radius + d.wallRange ||
        site.y > gate.y + radius + d.wallRange ||
        site.x + d.width + d.wallRange <= gate.x - radius ||
        site.y + d.height + d.wallRange <= gate.y - radius
      )
        continue
      if (!open(gate, site, spans)) {
        // A satellite or lab can close the pocket beyond the reserved
        // doorway just as a wall can. Infantry have alternate exits, so
        // retain a cramped non-wall plot when it is the only legal one.
        if (!gate.foot || d.wallRange) return Infinity
        penalty = 600
      }
    }
    // Even a Chrono Miner needs a way out after teleporting to unload.
    // For distant ore, at least require a way out of the local area.
    // Keep a trapped ramp as a fallback when no better site exists.
    if (d.unload && field) {
      const ramp = { x: site.x + d.unload.x + 1, y: site.y + d.unload.y }
      const close = distance(ramp, field) <= radius ** 2
      if (!open(ramp, site, undefined, close ? field : undefined)) return 600
    }
    const at = (factory || barracks) && outlet(site, d)
    // Small islands may not have a 14-tile route anywhere. A side exit
    // there is still preferable to cancelling every new factory.
    return at && !open({ ...at, foot: barracks }, site) ? 600 : penalty
  }
}

function reserveExits(f: Front) {
  const { b, my, products } = f
  const busy = f.blocked().copy()
  for (const k of f.roads.bridgeLanes) busy.add(k)
  if (f.gaps.size) for (const k of repairLane(f)) busy.add(k)
  for (const r of f.teammates.length ? [...my, ...f.teammates] : my) {
    const box = products[r.type]!
    if (box.unload) {
      const x = r.x + box.unload.x + 1
      if (x < b.width) busy.add((r.y + box.unload.y) * b.width + x)
    }
    const door = box.exit
    const at = outlet(r, box)
    if (!door || !at) continue
    if (box.producers.includes('vehicle')) {
      const lane = vehicleOutlet(f, r)
      if (lane && distance(at, lane)) busy.add(lane.y * b.width + lane.x)
    }
    for (let i = 0; i < (box.producers.includes('vehicle') ? 2 : 3); i++) {
      const x = at.x + i * door.dx,
        y = at.y + i * door.dy
      if (x >= 0 && x < b.width) busy.add(y * b.width + x)
    }
  }
  return busy
}

function wallSite(
  f: Front,
  type: string,
  busy: PlacementMask,
  yardOnly = false,
  tried?: ReadonlySet<string>,
) {
  const { b, products, my, tag, provides } = f
  for (const k of f.driveways()) busy.add(k)
  const d = products[type]!
  const key = (p: Point) => p.y * b.width + p.x
  const built = new Set(my.filter((r) => r.type === type).map(key))
  const perimeter = new Set<number>()
  const points: { at: Point; priority: number }[] = []
  for (const r of my) {
    const priority = tag(r.type, 'yard')
      ? 4
      : tag(r.type, 'superweapon')
        ? 3
        : provides(r.type, 'tech')
          ? 2
          : provides(r.type, 'discount') || provides(r.type, 'purifier')
            ? 1
            : 0
    if (!priority || (yardOnly && !tag(r.type, 'yard')) || !f.ready(r)) continue
    const box = products[r.type]!
    for (const p of ring(r, box.width, box.height)) {
      if (p.x < 0 || p.x >= b.width || p.y < 0 || p.y >= b.tiles.length) continue
      perimeter.add(key(p))
      if (tried?.has(type + ':' + key(p))) continue
      if (!canPlace(b, my, f.info.player, type, p, busy)) continue
      const corner = (p.x < r.x || p.x >= r.x + box.width) && (p.y < r.y || p.y >= r.y + box.height)
      points.push({ at: p, priority: priority * 10 + (corner ? 5 : 0) })
    }
  }
  if (!points.length) return
  // Four corners can enclose an entire yard. Reject automatic links
  // across a driveway, including links to a neighbouring enclosure.
  const access = factoryAccess(f, type)
  // observedTravel can display drive carry before the vehicle books
  // its next cell. Infantry steps already have real reservations.
  // Check the whole possible link as well, so the only road doesn't
  // depend on a passing tank preventing part of a wall from spawning.
  const blocked = f.blocked()
  const incoming = new Set<number>()
  for (const r of f.rows) {
    if (r.combat?.moving && products[r.type]!.driveSteps) incoming.add(key(r.combat.moving))
  }
  const withoutSteps = { has: (k: number) => !incoming.has(k) && blocked.has(k) }
  const links = (at: Point, mask: Pick<PlacementMask, 'has'>) =>
    wallLine(
      at,
      d.wallRange,
      (p) => p.x >= 0 && p.x < b.width && built.has(key(p)),
      (p) =>
        siteClear(b, d, b.units[type]!.movement, p, mask) &&
        b.levels?.[at.y]?.[at.x] === b.levels?.[p.y]?.[p.x],
    )
  for (const { at } of points.sort(
    (a, b) => b.priority - a.priority || distance(a.at, f.objective) - distance(b.at, f.objective),
  )) {
    const spans = links(at, blocked)
    if (spans.some((p) => busy.has(key(p)) || !perimeter.has(key(p)))) continue
    if (access?.(at, new Set(spans.map(key))) === Infinity) continue
    if (built.size && incoming.size) {
      const possible = links(at, withoutSteps)
      if (possible.length > spans.length && access?.(at, new Set(possible.map(key))) === Infinity)
        continue
    }
    return at
  }
  return undefined
}

const sentry = (id: string) => id === 'gapill' || id === 'nalasr' || id === 'yaggun'

// Test the same placement rules without our movable screen. Keep
// miners, factory ramps, allies, active missions and static obstacles.
function cleared(f: Front) {
  const movers = f.my.filter(
    (r) =>
      f.ready(r) &&
      !f.assigned.has(r.id) &&
      !building(f.products[r.type]!) &&
      (f.units[r.type]!.movement !== 'air' ||
        (r.combat?.parked && (f.tag(r.type, 'transport') || f.tag(r.type, 'deploy-to-land')))) &&
      !r.combat?.passengers &&
      !r.own?.controllers &&
      !f.tag(r.type, 'miner') &&
      !f.tag(r.type, 'mcv') &&
      !f.tag(r.type, 'spy') &&
      (!r.combat?.deployed ||
        f.tag(r.type, 'basic') ||
        f.tag(r.type, 'sentry') ||
        f.tag(r.type, 'deploy-to-land')) &&
      !r.own!.status?.mission &&
      (f.idle(r) || r.own!.order.kind === 'move'),
  )
  if (!movers.length) return
  const ids = new Set(movers.map((r) => r.id))
  const mask = f.layout(f.rows.filter((r) => !ids.has(r.id)))
  return { movers, vacant: { ...f, blocked: () => mask } }
}

export function hasPlot(f: Front, type: string) {
  if (site(f, type, true)) return true
  const clear = cleared(f)
  return !!clear && !!site(clear.vacant, type, true)
}

export function makeRoom(f: Front, type: string, tried: ReadonlySet<string>) {
  const clear = cleared(f)
  if (!clear) return false
  const { movers, vacant } = clear
  const at = site(vacant, type, true, tried)
  if (!at) return false
  const d = f.products[type]!
  const wall = f.tag(type, 'wall')
  const cells = [...footprint(at, d)]
  if (wall) {
    // Clearing just a corner would still leave a hole in the free
    // segments generated between two paid posts.
    for (const u of f.my) {
      const box = f.products[u.type]!
      if (
        !building(box) ||
        !(
          f.tag(u.type, 'yard') ||
          f.tag(u.type, 'superweapon') ||
          box.provides.some((t) => ['tech', 'discount', 'purifier'].includes(t))
        )
      )
        continue
      const edge = [...ring(u, box.width, box.height)]
      if (edge.some((p) => !distance(p, at))) cells.push(...edge)
    }
  }
  const blocks = (q: Point) => cells.some((p) => !distance(p, q))
  const busy = reserveExits(f)
  const unsafe = groundFire(f)
  let waiting = false
  for (const r of movers) {
    if (!blocks(r) && !(r.combat?.moving && blocks(r.combat.moving))) continue
    const order = r.own!.order
    if (order.kind === 'move' && !blocks(order.destination) && !r.own!.status?.pathBlocked) {
      f.assigned.add(r.id)
      waiting = true
      continue
    }
    const movement = f.units[r.type]!.movement
    for (let n = 2; n <= 9; n++) {
      const spot = [...ring(r, 1, 1, n)]
        .filter(
          (p) =>
            f.connected(movement, r, p) &&
            (movement !== 'air' || f.connected('track', p, p)) &&
            !cells.some((q) => distance(p, q) <= 2) &&
            !busy.has(p.y * f.b.width + p.x) &&
            !unsafe(p),
        )
        .sort((a, b) => distance(a, r) - distance(b, r) || distance(a, f.home) - distance(b, f.home))[0]
      if (!spot) continue
      busy.add(spot.y * f.b.width + spot.x)
      if (r.combat?.deployed) f.issue(r, 'order:deploy', { deployed: false })
      else f.move(r, spot)
      waiting = true
      break
    }
  }
  return waiting
}

// Cover one isolated group of tech sites or mines with a cheap turret.
// A slave mine on its own is not a legal construction anchor.
function outpost(f: Front, type: string, busy: PlacementMask, tried?: ReadonlySet<string>) {
  const { b, my, products, tag, home, center } = f
  const covered = my
    .filter(
      (r) =>
        products[r.type]!.group === 'defense' &&
        (tag(r.type, 'guard') || tag(r.type, 'open') || tag(r.type, 'tether')),
    )
    .map(center)
  const posts = my.filter((r) => {
    const d = products[r.type]!
    if (
      !f.ready(r) ||
      !(tag(r.type, 'refinery') || tag(r.type, 'yard') || (d.group === 'civilian' && d.capturable))
    )
      return false
    const p = center(r)
    // Let the AA lane cover repeated sorties before replacing a sentry
    // that cannot shoot back. A visible landing still needs a ground gun.
    if (
      f.airPost &&
      distance(p, f.airPost) <= 12 ** 2 &&
      !tag(type, 'antiair') &&
      !f.enemies.some(
        (u) =>
          distance(u, p) <= 13 ** 2 &&
          (products[u.type]!.group === 'infantry' || tag(u.type, 'transport')) &&
          f.units[u.type]!.movement !== 'air',
      )
    )
      return false
    return (
      (tag(r.type, 'tech-site') || distance(p, home) >= 15 ** 2) &&
      !covered.some((q) => distance(q, p) <= 6 ** 2)
    )
  })
  if (!posts.length) return
  const priority = (r: Row) =>
    tag(r.type, 'refinery') || tag(r.type, 'yard') ? 2 : products[r.type]!.income ? 1 : 0
  const unsafe = groundFire(f)
  for (const r of posts.sort(
    (a, b) => priority(b) - priority(a) || distance(a, home) - distance(b, home),
  )) {
    const box = products[r.type]!,
      origin = center(r)
    const enemy = f.starts.reduce(
      (p, q) => (distance(p, origin) < distance(q, origin) ? p : q),
      f.objective,
    )
    const choices: Point[] = []
    for (const n of [1, 2, 3])
      for (const at of ring(r, box.width, box.height, n)) {
        if (
          distance(at, origin) > 5 ** 2 ||
          tried?.has(type + ':' + (at.y * b.width + at.x)) ||
          !canPlace(b, my, f.info.player, type, at, busy) ||
          unsafe(at)
        )
          continue
        choices.push(at)
      }
    if (!choices.length) continue
    // A single gun in the gap can cover both entrances of adjacent
    // derricks. Break ties in favour of the likely approach.
    const neighbours = posts
      .filter((u) => u !== r)
      .map(center)
      .filter((p) => distance(p, origin) <= 10 ** 2)
    const protects = (at: Point) => neighbours.filter((p) => distance(p, at) <= 5 ** 2).length
    const access = factoryAccess(f, type)
    const p = choices
      .sort((a, b) => protects(b) - protects(a) || distance(a, enemy) - distance(b, enemy))
      .find((at) => access?.(at) !== Infinity)
    if (p) return p
  }
  return undefined
}

function supportSite(f: Front, type: string, busy: PlacementMask, tried?: ReadonlySet<string>) {
  if (!f.b.allyBase) return
  const ally = alliedFront(f)
  if (!ally) return
  const { yard, attackers } = ally
  const rows = [...f.my, ...f.teammates]
  const screen = rows.filter(
    (r) =>
      f.products[r.type]!.group === 'defense' &&
      f.armed(r) &&
      f.profile[r.type]!.range > 0 &&
      distance(r, f.center(yard)) < 8 ** 2,
  )
  if (
    screen.some((r) => r.own) ||
    screen.filter((r) => attackers.some((e) => distance(e, r) <= (f.profile[r.type]!.range + 5) ** 2))
      .length >= (attackers.length >= 5 ? 3 : 2)
  )
    return
  const box = f.products[yard.type]!,
    enemy = attackers[0]!
  const access = factoryAccess(f, type)
  for (const n of [2, 3, 1]) {
    const at = [...ring(yard, box.width, box.height, n)]
      .filter(
        (p) =>
          !tried?.has(type + ':' + (p.y * f.b.width + p.x)) &&
          canPlace(f.b, rows, f.info.player, type, p, busy) &&
          access?.(p) !== Infinity,
      )
      .sort((a, b) => distance(a, enemy) - distance(b, enemy))[0]
    if (at) return at
  }
  return undefined
}

export function securePosts(f: Front) {
  if (
    f.h.low ||
    f.threats.length ||
    f.h.queues.defense.length ||
    f.queue.has('defense') ||
    !f.has('factory') ||
    f.h.credits < 1400
  )
    return
  const relief =
    f.b.allyBase &&
    f.teammates.length &&
    (f.h.credits >= 2400 || (f.mines.length >= 3 && f.h.credits >= 1600))
  const guard =
    !(f.tick % 90) &&
    (!f.land || f.has('tech') || f.h.credits >= 5000 || f.miners.length >= 2 || f.tick >= 10500) &&
    f.my.some((r) => f.tag(r.type, 'tech-site'))
  if (!relief && !guard) return
  const type = f.choices.find(sentry)
  if (!type || f.h.supply - f.h.demand + f.products[type]!.power < 0) return
  const busy = reserveExits(f)
  if ((relief && supportSite(f, type, busy)) || (guard && outpost(f, type, busy))) f.plan(type)
}

export function fortify(f: Front, earlyYard: boolean) {
  const { h, queue, threats, tick } = f
  if (h.queues.defense.length || queue.has('defense') || threats.length || h.low || tick % 150 !== 0)
    return
  const basic = f.choices.find(sentry)
  if (
    basic &&
    h.credits >= f.units[basic]!.cost + 600 &&
    h.supply - h.demand + f.products[basic]!.power >= 0 &&
    outpost(f, basic, reserveExits(f))
  ) {
    f.plan(basic)
    return
  }
  if (!earlyYard && !f.has('tech') && (tick < 9000 || !f.has('factory'))) return
  const wall = f.find('defense', 'wall')
  // Fund the first armoured wave before spending scarce cash on a
  // second enclosure. Still connect the yard's corners as funds permit.
  const yardOnly = earlyYard || (h.credits < 1900 && (f.armor.length < 5 || tick < 15000))
  const reserve = earlyYard ? 500 : yardOnly ? 900 : 550
  if (wall && h.credits >= f.units[wall]!.cost + reserve) {
    if (wallSite(f, wall, reserveExits(f), yardOnly)) f.plan(wall)
    else {
      const clear = cleared(f)
      if (clear && wallSite(clear.vacant, wall, reserveExits(clear.vacant), yardOnly)) f.plan(wall)
    }
  }
}

// A barracks or a sentry can consume the last foundation large enough
// to start mining. Stop scanning as soon as another choice exists.
function lastRefineryPlot(f: Front, busy: PlacementMask) {
  if (!f.yard || f.h.harvested || f.mines.length || f.has('proc')) return
  const type = f.find('structure', 'proc')
  if (!type) return
  const yard = f.yard,
    box = f.products[yard.type]!,
    d = f.products[type]!
  let plot: Point | undefined
  for (let y = yard.y - d.height - d.adjacent; y <= yard.y + box.height + d.adjacent; y++)
    for (let x = yard.x - d.width - d.adjacent; x <= yard.x + box.width + d.adjacent; x++) {
      const at = { x, y }
      if (!siteClear(f.b, d, f.units[type]!.movement, at, busy)) continue
      if (plot) return
      plot = at
    }
  return plot && { plot, d }
}

// On cramped plateaus, leave a native factory plot even if a captured
// plant can already build tanks. Its tech tree may be different.
function openingPlot(f: Front, busy: PlacementMask) {
  if (
    f.tick > 9000 ||
    !f.close ||
    f.my.some((r) => f.profile[r.type]!.factory && f.products[r.type]!.faction === f.h.faction)
  )
    return
  const type = Object.keys(f.products).find(
    (id) => f.profile[id]?.factory && f.products[id]!.faction === f.h.faction,
  )
  const yard = f.yard
  if (!type || !yard) return
  const d = f.products[type]!,
    box = f.products[yard.type]!
  const candidates: Point[] = []
  for (let y = yard.y - d.height - d.adjacent; y <= yard.y + box.height + d.adjacent; y++)
    for (let x = yard.x - d.width - d.adjacent; x <= yard.x + box.width + d.adjacent; x++) {
      const at = { x, y }
      if (siteClear(f.b, d, f.units[type]!.movement, at, busy)) candidates.push(at)
      if (candidates.length > 45) return
    }
  const access = factoryAccess(f, type)
  const enemy = f.starts[0]!
  const plot = candidates
    .sort((a, b) => distance(b, enemy) - distance(a, enemy))
    .find((p) => access?.(p) === 0)
  return plot && { plot, d }
}

// A second port can speed a busy shared queue even on a single ocean.
// Do not reserve the money on a stalled queue or an ineffective discount.
function expandDock(f: Front, type: string) {
  const { h, b, products } = f
  if (b.multipleFactory >= 100 || h.low) return false
  if (h.queues.structure[0]?.type === type) return true
  const job = h.queues.naval[0]
  if (!job || job.paused || job.stuck || h.credits < 7000) return false
  const timing = products[job.type]!.factoryTiming
  return (
    !timing ||
    stageDelay(timing, 100, 2, b.multipleFactory) < stageDelay(timing, 100, 1, b.multipleFactory)
  )
}

export function site(f: Front, type: string, campaign: boolean, tried?: ReadonlySet<string>) {
  const { b, my, home, products, units, tag, center, connected, objective } = f
  const d = products[type]!,
    busy = campaign ? reserveExits(f) : f.blocked().copy()
  if (!campaign) for (const p of b.minerals) busy.add(p.y * b.width + p.x)
  if (campaign && tag(type, 'wall')) return wallSite(f, type, busy, false, tried)
  if (campaign && d.group === 'defense') for (const k of f.driveways()) busy.add(k)
  if (
    campaign &&
    sentry(type) &&
    !f.threats.length &&
    (!f.land ||
      my.some(
        (r) =>
          distance(r, home) < 14 ** 2 &&
          (tag(r.type, 'guard') || tag(r.type, 'open') || tag(r.type, 'tether')),
      ))
  ) {
    const remote = supportSite(f, type, busy, tried) ?? outpost(f, type, busy, tried)
    if (remote) return remote
  }
  const anchors = my.filter((r) => products[r.type]!.anchor)
  const factory = d.producers.includes('vehicle')
  const proc = d.provides.includes('proc')
  const saved =
    campaign && !factory && !d.producers.includes('naval')
      ? ((proc ? undefined : lastRefineryPlot(f, busy)) ?? openingPlot(f, busy))
      : undefined
  // A nearby ally may have occupied our last plot. Borrow their build
  // radius for the first refinery only if every home candidate fails.
  const localAnchors = anchors.length
  const firstMine = proc && !f.has('proc') && !f.mines.length && !f.h.harvested
  if (campaign && b.allyBase && (firstMine || factory || d.producers.includes('naval')))
    for (const ally of f.teammates)
      if (
        tag(ally.type, 'yard') &&
        products[ally.type]!.anchor &&
        f.ready(ally) &&
        ((!factory && !firstMine) || (distance(home, ally) <= 28 ** 2 && connected('track', home, ally)))
      )
        anchors.push(ally)
  // Avoid losing adjacent power stations and the yard to the same bomb.
  const generators =
    campaign && d.power > 0
      ? my.filter((r) => products[r.type]!.power > 0 || tag(r.type, 'yard')).map(center)
      : []
  const bunker = campaign && d.group === 'defense' && tag(type, 'open')
  const tankBunker = bunker && tag(type, 'tankbunker')
  const crew = tankBunker
    ? f.armor.filter((r) => bunkerTank(f, r, type))
    : bunker
      ? my.filter((r) => tag(r.type, 'occupy'))
      : []
  if (tankBunker && !crew.length) return
  const dock = d.producers.includes('naval') && campaign ? coastPriority(f, true) : undefined
  const water = dock && f.zones('float').at
  const ports = (rows: readonly Row[]) =>
    new Set(
      rows.filter((r) => products[r.type]!.producers.includes('naval')).map((r) => water!(center(r))),
    )
  const served = water && ports(my)
  const allied = water && ports(f.teammates)
  const expand =
    served?.size === 1 &&
    my.filter((r) => products[r.type]!.producers.includes('naval')).length === 1 &&
    expandDock(f, type)
  // Do not spend the first escort's budget opening an unrelated coast
  // while our existing port is under naval bombardment.
  const besieged =
    water && served?.size && f.siegeFleet.length ? new Set(f.siegeFleet.map((r) => water(r))) : undefined
  // Reserve building reach for a gun before the defence queue opens.
  // A rear power plant can otherwise put every site at the pass out of
  // bounds. Never take the bonus for an exposed first generator.
  const opening =
    campaign &&
    f.contested &&
    !f.has('proc') &&
    ((d.power > 0 && !f.has('power')) || (d.provides.includes('barracks') && !f.has('barracks')))
  const rival = opening && f.starts.find((p) => connected('foot', home, p))
  const gate = rival && approachFrom(f, home, rival).gate
  const extend =
    gate &&
    distance(gate, home) > 9 ** 2 &&
    !anchors.some((r) => distance(nearest(gate, r, products[r.type]!), gate) <= 9 ** 2)
      ? gate
      : undefined
  // Generic scenarios historically aim every defense-lane item at the
  // objective, including strategic weapons. Keep archived bot inputs stable.
  const defense =
    d.group === 'defense' &&
    (!campaign ||
      (!tag(type, 'superweapon') && !tag(type, 'cloner') && !tag(type, 'satellite') && !tag(type, 'gap')))
  let aim: Aim = defense ? (campaign ? defenseAim(f, type) : objective) : home
  const district = f.ore?.dock && f.ore.target
  // Extend ordinary power plants towards the next bay. Do not redirect
  // defences, strategic buildings or a first factory to a mining outpost.
  if (
    district &&
    d.power > 0 &&
    d.power <= 200 &&
    f.factories &&
    !f.threats.length &&
    distance(home, district) < 35 ** 2 &&
    anchors.every((r) => distance(center(r), district) > 10 ** 2)
  )
    aim = district
  const plan = f.mapPlan
  if (plan && !defense && !f.contested && f.tick < 5400) {
    if (plan.build && !f.has('proc') && (d.power > 0 || d.provides.includes('barracks'))) aim = plan.build
    if (plan.port && (dock || (factory && !f.factories && (!plan.secondaryCoast || !f.land))))
      aim = plan.port
  }
  // A barracks rebuilt under a gun can keep resetting the factory queue.
  // A power plant near a remote derrick can be in range of a carrier
  // even when its centre is out of range. Check the nearest edge.
  // Keep an exposed plot as a fallback if the entire base is under fire.
  const vulnerable = campaign && (factory || d.provides.includes('barracks') || d.power > 0)
  const directFire = (bunker && aim.gate) || extend || vulnerable ? groundFire(f, d) : undefined
  const unsafe = !directFire && campaign && (bunker || dock || proc) ? groundFire(f) : undefined
  // A cheap gun can contest one turret. Building it in overlapping
  // arcs over and over loses the gun before it can protect the pass.
  const batteries =
    campaign && sentry(type)
      ? f.enemies.flatMap((r) => {
          if (r.combat?.disabled || !building(products[r.type]!)) return []
          const range = r.combat?.passengers
            ? Math.max(6, f.profile[r.type]!.range)
            : f.profile[r.type]!.range
          return range ? [{ at: center(r), reach: range ** 2 }] : []
        })
      : []
  const movement = units[d.bonus]?.movement ?? units[d.deploy]?.movement ?? 'track'
  const patches =
    proc && campaign
      ? deposits(f).filter(({ at }) => anchors.some((r) => distance(r, at) <= 28 ** 2))
      : []
  const depots = proc ? my.filter((r) => tag(r.type, 'refinery')).map(center) : []
  const preferred = !depots.length && f.tick < 5400 && plan && (plan.gems ?? plan.mine)
  const posts = proc && campaign && depots.length ? miningPosts(f, depots) : []
  const haul =
    proc &&
    district &&
    d.unload &&
    localReach(b, district, movement, 16, (x, y) => f.roads.vehicleObstacles().has(y * b.width + x))
  // On a tight opening, keep the bonus truck on a productive home field.
  // A second district would tie up the power for the radar and lab. Let
  // a genuine expansion post or a depleted first patch claim its own dock.
  const bonus =
    d.bonus &&
    d.sellable &&
    depots.length === 1 &&
    !posts.length &&
    f.miners.length < 3 &&
    f.h.credits < 1500 &&
    patches.some((p) => p.covered && p.known && p.value >= 80)
  if (proc && !patches.length) {
    if (plan?.growth && !depots.length && !b.minerals.length) aim = plan.growth
    let nearest = Infinity
    for (const p of b.minerals) {
      const value = distance(p, home)
      if (value < nearest && connected(movement, home, p)) {
        nearest = value
        aim = p
      }
    }
  }
  // The bounds below are withinBase's inclusive rectangle. Avoid a second
  // scan of the unit list for every overlapping anchor and candidate tile.
  const visited = new Set<number>()
  const access = campaign ? factoryAccess(f, type) : undefined
  let score = Infinity,
    winner: Point | undefined
  for (const [index, r] of anchors.entries()) {
    if (firstMine && index === localAnchors && winner) break
    const box = products[r.type]!
    const xMax = Math.min(b.width - d.width, r.x + box.width + d.adjacent)
    const yMax = Math.min(b.tiles.length - d.height, r.y + box.height + d.adjacent)
    for (let y = Math.max(0, r.y - d.height - d.adjacent); y <= yMax; y++)
      for (let x = Math.max(0, r.x - d.width - d.adjacent); x <= xMax; x++) {
        const k = y * b.width + x
        if (visited.has(k) || tried?.has(type + ':' + k)) continue
        visited.add(k)
        const p = { x, y }
        if (!siteClear(b, d, units[type]!.movement, p, busy)) continue
        const at = { x: x + Math.floor(d.width / 2), y: y + Math.floor(d.height / 2) }
        const exposed = directFire ? directFire(p, 0.5) : unsafe?.(at, 1.5)
        if (
          bunker &&
          (exposed ||
            (crew.length &&
              !crew.some((u) =>
                tankBunker
                  ? distance(u, p) <= 12 ** 2 && connected(units[u.type]!.movement, u, p)
                  : distance(u, at) <= (aim.gate ? 15 : 11) ** 2 && connected('foot', u, at),
              )))
        )
          continue
        let value = distance(at, aim)
        if (dock && water) {
          const area = water(at),
            priority = dock(at)
          if (!priority || (served?.has(area) && !expand)) continue
          if (besieged && !besieged.has(area)) continue
          // Keep a new, useful coast ahead of a production bonus.
          value += served?.has(area) ? 900 : (allied?.has(area) ? 450 : 0) - (priority - 1) * 380
        }
        if (extend && distance(nearest(extend, p, d), extend) > 9 ** 2) value += 80
        if (aim.gate && aim.range) {
          const gap = distance(at, aim.gate)
          // During a rush an unmanned bunker behind the yard cannot
          // help. Buy a live gun if there is no safe site on the road.
          if (bunker && f.contested && !f.h.queues.defense.length && gap > (aim.range + 1) ** 2) continue
          // Pay for a slightly tighter layout to bring the actual pass
          // into range, but keep the choke itself open for our columns.
          if (gap > aim.range ** 2) value += 90 + gap - aim.range ** 2
          if (gap < (bunker ? 3 : 2) ** 2) value += 150
        }
        let field: Point | undefined
        if (patches.length) {
          value = Infinity
          for (const patch of patches) {
            const cost =
              distance(at, patch.at) +
              (patch.covered && !bonus ? 170 : 0) -
              Math.min(50, patch.value / 3) +
              (patch.known ? 0 : 15) -
              (preferred && distance(preferred, patch.at) <= 7 ** 2 ? (plan?.gems ? 220 : 90) : 0)
            if (cost < value && connected(movement, at, patch.at)) {
              value = cost
              field = patch.at
            }
          }
          if (haul && district && d.unload) {
            const exit = { x: x + d.unload.x + 1, y: y + d.unload.y }
            if (distance(exit, district) <= 16 ** 2 && haul(exit)) {
              value = distance(exit, district) - 420
              field = district
            }
          }
          if (bonus && distance(depots[0]!, at) < 10 ** 2) value -= 125
          else if (depots.some((q) => distance(q, at) < 8 ** 2)) value += 70
          // A wide refinery at the edge of sight may overlap unseen
          // buildings or fresh ore. Keep blind sites as a fallback.
          if ((depots.length || f.contested) && !f.h.satellite)
            for (const cell of footprint(p, d)) if (!f.visible(cell)) value += 15
          value += distance(at, home) * 0.015
          if (posts.some((p) => distance(p, at) < 11 ** 2)) value -= 140
        }
        // Capturing a forward factory extends the build radius before
        // the first refinery is ready. Prefer a safe home mine while
        // there is no income, even when the far patch has more ore.
        if (campaign && proc && !depots.length && f.beyondLine(at)) value += 350
        if (campaign && d.exit && d.producers.includes('vehicle')) {
          // A clear foundation can still open onto a cliff. Keep a fallback
          // for tight maps where the factory can use a side exit.
          const out = outlet(p, d)
          if (out) {
            const front = { x: out.x + d.exit.dx, y: out.y + d.exit.dy }
            if (busy.has(out.y * b.width + out.x) || !connected(movement, at, out)) value += 300
            if (busy.has(front.y * b.width + front.x) || !connected(movement, at, front)) value += 60
          }
        }
        if (exposed) value += 800
        let incoming = 0
        for (const gun of batteries) {
          if (distance(gun.at, at) > gun.reach) continue
          value += incoming ? 500 : 80
          incoming++
        }
        if (campaign && f.driveways().size)
          for (const cell of footprint(p, d))
            if (f.driveways().has(cell.y * b.width + cell.x)) value += 450
        if (
          saved &&
          x < saved.plot.x + saved.d.width &&
          y < saved.plot.y + saved.d.height &&
          x + d.width > saved.plot.x &&
          y + d.height > saved.plot.y
        )
          value += 1100
        for (const q of generators) value += Math.max(0, 6 ** 2 - distance(q, at)) * 3
        if (value >= score) continue
        for (const q of ring(p, d.width, d.height))
          if (busy.has(q.y * b.width + q.x)) value += proc && campaign ? 3 : 12
        if (dock && value < score && !openHarbour(f, type, p)) value += 600
        if (access && value < score) value += access(p, undefined, field)
        // Slave miners unload at the mine, but their crew still need a
        // short walk from the door. A cliff or a factory can leave all
        // five workers trapped against the near face of the foundation.
        if (f.ore && d.worker && field && value < score && distance(at, field) <= 12 ** 2) {
          const fixed = f.roads.vehicleObstacles()
          const reach = localReach(
            b,
            field,
            'foot',
            12,
            (u, v) =>
              fixed.has(v * b.width + u) || (u >= x && u < x + d.width && v >= y && v < y + d.height),
          )
          if (![...ring(p, d.width, d.height)].some((q) => distance(q, at) <= 2 && reach(q))) value += 450
        }
        // A U-shaped cliff can fit inside the local connectivity test.
        // Compare the road after adding this foundation, not a straight
        // line through it. Only promising outpost plots need a path.
        if (district && field === district && value < score && d.unload && d.bonus) {
          const exit = { x: x + d.unload.x + 1, y: y + d.unload.y, type: d.bonus }
          const blocked = f.roads.vehicleObstacles().copy()
          for (let dy = 0; dy < d.height; dy++)
            for (let dx = 0; dx < d.solidRows; dx++) blocked.add((y + dy) * b.width + x + dx)
          const trip = f.roads.path(exit, district, 0, blocked)
          if (!trip || trip.some((q) => groundFire(f)(q))) value += 650
          else value += Math.max(0, trip.length - 14) * 24
        }
        if (value < score) {
          score = value
          winner = p
        }
      }
  }
  return winner
}
