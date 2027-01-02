import {
  building,
  ring,
  CELL,
  partners,
  type regions,
  localRegions,
  rampTurns,
} from '@ra2remake/engine/modules/tactics/api.js'
import type { Info, Row, Point, Lane } from '@ra2remake/engine/modules/tactics/api.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import { placementMask, type PlacementMask } from '@ra2remake/engine/apps/briefing.js'
import type { Briefing } from '../bot.js'
import type { Strategy } from './roster.js'
import { mapPlan } from './map-plans/atlas.js'
import type { Roads } from './roads.js'
import type { OrePlan } from './ore.js'

export const distance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

// A column often sees whole bases on the other side of the map. Share
// a conservative shortlist between nearby shooters. Keep the original
// order, including tied targets and buildings straddling the boundary.
export function sectorCandidates<T>(
  products: Briefing['products'],
  targets: readonly T[],
  row: (t: T) => Row,
) {
  const sectors = new Map<string, T[]>()
  const side = 16,
    step = 8
  return (from: Point, reach: number) => {
    if (targets.length < 24) return targets
    const x = Math.floor(from.x / side) * side
    const y = Math.floor(from.y / side) * side
    const pad = Math.ceil(reach / step) * step
    const key = x + '/' + y + '/' + pad
    let local = sectors.get(key)
    if (!local) {
      local = targets.filter((t) => {
        const r = row(t)
        if (r.x >= x + side + pad || r.y >= y + side + pad) return false
        const d = products[r.type]!
        return r.x + d.width - 1 >= x - pad && r.y + d.height - 1 >= y - pad
      })
      sectors.set(key, local)
    }
    return local
  }
}

// Only use this for the briefing's original neutral sites. A map can
// give a regular faction war factory to the neutral house.
export function claimable(d: Briefing['products'][string]) {
  return d.capturable && (d.group === 'civilian' || d.provides.includes('factory'))
}

export function elevation(b: Briefing, r: Point) {
  return parseInt((r.under ? b.underDeck?.[r.y * b.width + r.x]?.[1] : b.levels?.[r.y]?.[r.x]) ?? '0', 32)
}

// A beached amphibious transport and a tank hovering over water do not
// have the same weapon domain as a ship. Use the actual terrain layer.
export function overWater(b: Briefing, r: Row, damage?: Readonly<Record<number, number>>) {
  const key = r.y * b.width + r.x
  const broken = b.bridgeStrength && (damage?.[key] ?? 0) >= b.bridgeStrength
  const tile = r.under || broken ? b.underDeck?.[key]?.[0] : b.tiles[r.y]?.[r.x]
  return (
    (b.products[r.type]!.marine && !b.units[r.type]!.tags.includes('amphibious')) ||
    (!!tile && b.terrain[tile]!.marine)
  )
}

// Classic Tanya's pistols barely overcome a Chrono Miner's regeneration.
// A focus order here can pull her back from a landing every few seconds.
// YR lets her use a charge on ground vehicles instead.
export function ineffectivePistols(b: Briefing, r: Row, target: Row) {
  if (r.type !== 'tany' || b.weapons[b.products[r.type]!.demolition]?.ground) return false
  const unit = b.units[target.type]!
  return (
    !unit.weapons.length &&
    unit.tags.includes('miner') &&
    unit.tags.includes('selfheal') &&
    (b.guns[b.units[r.type]!.weapons[0]!]?.verses[unit.armor] ?? 0) <= 1
  )
}

export function validMatchup(
  b: Briefing,
  r: Row,
  target: Row,
  damage?: Readonly<Record<number, number>>,
) {
  if (r.combat?.leaping || target.combat?.leaping || ineffectivePistols(b, r, target)) return false
  // Direct fire cannot pass through a raised deck. Ground vehicles
  // on its low approach can still shoot into the underpass.
  if (!!r.under !== !!target.under) {
    const low = r.under ? r : target
    const high = r.under ? target : r
    if (
      high.combat?.lifted ||
      high.combat?.landing ||
      (b.units[high.type]!.movement === 'air' && !high.combat?.parked) ||
      elevation(b, high) > elevation(b, low) + 1
    )
      return false
  }
  const type = r.type
  // A deployed Desolator can only sustain or fold its field. Leave it
  // available to the radiation planner even during a transport raid.
  if (r.combat?.deployed && b.units[type]!.tags.includes('desolator')) return false
  // The Drone has no fallback weapon when the host cannot be infested.
  if (
    type === 'dron' &&
    (target.combat?.attached || b.units[target.type]!.tags.includes('parasite-immune'))
  )
    return false
  const aboard = r.own?.status?.firstPassenger
  const vehicle = b.products[type]!
  // Fallback targeting also uses this check. Once a Legionnaire
  // starts erasing a victim, other weapons have no legal shot.
  if (target.combat?.erasing) {
    const mode = aboard ? b.products[aboard]!.passengerMode : undefined
    const passenger = mode !== undefined && vehicle.passengerWeapons[mode]
    const guns = passenger
      ? [passenger]
      : [...b.units[type]!.weapons, vehicle.secondary, vehicle.alternate]
    if (!guns.some((id) => b.weapons[id]?.effect === 'erase')) return false
  }
  const air =
    target.combat?.landing ||
    target.combat?.lifted ||
    (b.units[target.type]!.movement === 'air' && !target.combat?.parked)
  // A target on hover tracks can enter or leave water mid-pursuit.
  // Apply the terrain rule even in the strategy's final focus pass.
  if (
    !air &&
    (vehicle.waterTarget === 'never' || vehicle.landTarget === 'never') &&
    (overWater(b, target, damage) ? vehicle.waterTarget : vehicle.landTarget) === 'never'
  )
    return false
  if (aboard && vehicle.passengerWeapons.length) {
    const mode = b.products[aboard]!.passengerMode
    const id =
      (r.combat?.rank === 2 && vehicle.elitePassengerWeapons[mode]) || vehicle.passengerWeapons[mode]
    if (id) {
      const w = b.weapons[id]!
      if (
        w.effect === 'drone-repair' ||
        (air ? !w.air : !w.ground) ||
        !b.guns[id]?.verses[b.units[target.type]!.armor]
      )
        return false
    }
  }
  const d = b.products[target.type]!
  if (building(d)) return !(target.combat?.c4 && b.products[type]!.demolition)
  const u = b.units[target.type]!
  // At sea only ship hulls get the secondary. In particular Tanya
  // cannot plant a charge on a Robot Tank until it reaches land.
  if (vehicle.waterTarget === 'hull-secondary' && overWater(b, target, damage)) {
    const hull = d.marine && !u.tags.includes('organic') && !u.tags.includes('amphibious')
    const gun = hull ? vehicle.secondary : b.units[type]!.weapons[0]
    if (!gun || !b.guns[gun]?.verses[u.armor]) return false
  }
  if (!b.units[type]!.tags.includes('magnet')) return true
  return (
    u.movement !== 'air' && (d.group === 'vehicle' || d.group === 'naval') && !u.tags.includes('organic')
  )
}
// Aircraft can be vertically out of reach even at zero horizontal distance.
export function airReach(b: Briefing, r: Row, target: Row, range: number, stationary = false) {
  const missile = target.combat?.missile
  if (
    missile &&
    !missile.progress &&
    b.weapons[missile.weapon]?.flight?.course?.initialPitch !== undefined
  )
    return false
  const height = (u: Row) => (u.combat?.missile?.lift ?? u.combat?.altitude ?? 0) + 104 * elevation(b, u)
  const vertical = 100 * (height(target) - height(r))
  // A rocket will be gone before a ground unit can chase it. Include
  // its horizontal offset and altitude when checking the firing sphere.
  if (missile || stationary)
    return (
      ((target.x + (missile?.dx ?? 0) - r.x) * CELL) ** 2 +
        ((target.y + (missile?.dy ?? 0) - r.y) * CELL) ** 2 +
        vertical ** 2 <=
      range ** 2
    )
  return Math.abs(vertical) <= range
}
// The door can be several cells inside a ramp. Count through the
// foundation to reserve the first exterior tile, including modded exits.
export function outlet(p: Point, d: Briefing['products'][string]) {
  const door = d.exit
  if (!door || !(door.dx || door.dy)) return
  let { x, y } = door
  while (x >= 0 && x < d.width && y >= 0 && y < d.height) {
    x += door.dx
    y += door.dy
  }
  return { x: p.x + x, y: p.y + y }
}

// Use the same order as the factory, including the ground beside
// the ramp a vehicle can reach when the main door is occupied.
export function* vehicleExits(b: Briefing, r: Row, movement: string) {
  const d = b.products[r.type]!,
    gate = outlet(r, d)
  if (!gate) return
  const { tiles, terrain, levels } = b
  const level = (p: Point) => parseInt(levels?.[p.y]?.[p.x] ?? '0', 32)
  const ground = (p: Point) => {
    const tile = tiles[p.y]?.[p.x]
    return !!tile && !!terrain[tile]?.[movement] && Math.abs(level(p) - level(r)) <= 1
  }
  if (ground(gate)) yield gate
  for (const { target, corners } of rampTurns(r, d, gate))
    if (ground(target) && (!corners || corners.every(ground))) yield target
}

// Keep a real exit available on preplaced factories facing a cliff.
// Parked units can move. Another foundation permanently seals the lane.
export function vehicleOutlet(
  f: Pick<Front, 'b' | 'foundations' | 'connected'>,
  r: Row,
  movement = 'track',
  home?: Point,
) {
  for (const p of vehicleExits(f.b, r, movement))
    if (!f.foundations().has(p.y * f.b.width + p.x) && (!home || f.connected(movement, home, p))) return p
  return undefined
}
export type Route = (movement: string, from: Point, to: Point) => boolean
export type Send = (type: string, data: PlayerIntent['payload']) => void
export type TryEntry = (unit: Row, site?: number) => boolean

// A dense bitset makes scouting tests independent of the number of explored
// cells. Only immutable, already authorized lists are safe to reuse.
type Mask = Pick<ReadonlySet<number>, 'has'>
const masks = new WeakMap<readonly number[], Mask>()
export function sightIndex(cells: readonly number[], size: number): Mask {
  const saved = masks.get(cells)
  if (saved) return saved
  if (cells.length < 64 || size > cells.length * 1024) return new Set(cells)
  const words = new Uint32Array(Math.ceil(size / 32))
  for (let i = 0; i < cells.length; i++) {
    const key = cells[i]!
    if (!Number.isInteger(key) || key < 0 || key >= size) return new Set(cells)
    words[key >>> 5] = words[key >>> 5]! | (1 << (key & 31))
  }
  const result = {
    has: (key: number) =>
      Number.isInteger(key) && key >= 0 && key < size && !!(words[key >>> 5]! & (1 << (key & 31))),
  }
  if (Object.isFrozen(cells)) masks.set(cells, result)
  return result
}

// Test a bounded walk with the engine's own elevation and corner rules.
// Cells outside the crop cannot supply a long detour through another base.
export function localAreas(
  b: Briefing,
  from: Point,
  movement: string,
  radius: number,
  blocked: (x: number, y: number) => boolean,
) {
  return localRegions(b.tiles, b.terrain, b.levels, movement, b.diagonal, from, radius, blocked)
}

export function localReach(...args: Parameters<typeof localAreas>) {
  const area = localAreas(...args)
  const start = area(args[1])
  return (p: Point) => start > 0 && area(p) === start
}

// Only immutable type data is common to different decisions and seats.
function profiles(b: Briefing) {
  // Repeated tag checks in a target scan use the same small number of
  // tags against many unit types. Index both directions once per briefing.
  const typesByTag: Record<string, Set<string>> = Object.create(null)
  const profile = Object.fromEntries(
    Object.entries(b.units).map(([id, unit]) => {
      const tags = new Set(unit.tags)
      for (const key of tags) (typesByTag[key] ??= new Set()).add(id)
      const d = b.products[id]
      let range = 0,
        airRange = 0
      if (d)
        for (const gun of [...unit.weapons, d.secondary, d.alternate])
          if (gun && b.weapons[gun]?.ground && b.guns[gun])
            range = Math.max(range, b.guns[gun]!.range / CELL)
      if (d)
        for (const gun of [...unit.weapons, ...d.antiAir, d.secondary, d.alternate])
          if (gun && b.weapons[gun]?.air && b.guns[gun])
            airRange = Math.max(airRange, b.guns[gun]!.range / CELL)
      const value =
        d && d.power >= 1000
          ? 6
          : tags.has('superweapon')
            ? 5
            : tags.has('yard')
              ? 4
              : d?.provides.includes('factory')
                ? 3
                : d?.provides.includes('tech') || tags.has('refinery')
                  ? 2
                  : 1
      return [
        id,
        {
          tags,
          range,
          airRange,
          guns: d ? [...unit.weapons, ...d.antiAir, d.secondary] : unit.weapons,
          value,
          // The economic priority of a building is fixed by its rules.
          // Its current health and local defence are scored each turn.
          priority:
            !d || !building(d) || tags.has('insignificant')
              ? 0
              : tags.has('superweapon')
                ? 50
                : tags.has('yard')
                  ? 40
                  : d.provides.includes('factory') || d.provides.includes('proc') || d.power >= 1000
                    ? 35
                    : d.provides.includes('barracks')
                      ? 25
                      : 12,
          yard: tags.has('yard'),
          mcv: tags.has('mcv'),
          refinery: tags.has('refinery'),
          slaveMine: tags.has('slave-mine'),
          miner: tags.has('miner') && !tags.has('worker') && !tags.has('slave-mine'),
          factory: !!d?.provides.includes('factory'),
          depot: tags.has('refinery') && !d?.worker,
          asset:
            tags.has('yard') ||
            tags.has('superweapon') ||
            tags.has('refinery') ||
            (!!d && (d.provides.includes('factory') || d.power >= 1000)),
          combatant:
            !!d && !building(d) && !tags.has('scout') && !tags.has('miner') && d.group !== 'aircraft',
          scout: tags.has('scout'),
          intruder: tags.has('engineer') || tags.has('spy'),
          carrier: tags.has('transport') && !tags.has('open'),
          worker: tags.has('worker'),
          armed: unit.weapons.length > 0,
          wall: tags.has('wall'),
        },
      ] as const
    }),
  )
  const tag = (id: string, key: string) => typesByTag[key]?.has(id) ?? false
  return { profile, tag }
}
const byBriefing = new WeakMap<Briefing, ReturnType<typeof profiles>>()
export function forces(b: Briefing, rows: readonly Row[]) {
  const { products } = b
  let index = byBriefing.get(b)
  if (!index) {
    index = profiles(b)
    if (Object.isFrozen(b.units) && Object.isFrozen(products)) byBriefing.set(b, index)
  }
  const { profile, tag } = index
  const my = rows.filter((r) => r.own)
  const counts = new Map<string, number>()
  const providers = new Set<string>()
  const types = new Map<string, number>()
  for (const r of my) types.set(r.type, (types.get(r.type) ?? 0) + 1)
  for (const [type, n] of types) {
    for (const key of profile[type]!.tags) counts.set(key, (counts.get(key) ?? 0) + n)
    for (const key of products[type]!.provides) providers.add(key)
  }
  const count = (key: string) => counts.get(key) ?? 0
  const has = (key: string) => providers.has(key)
  return { tag, my, types, count, has, profile }
}

// All transient facts are computed from one seat query. A unit assigned to
// a mission is unavailable both to the strategic march and to local focus fire.
export function front(
  b: Briefing,
  style: Strategy,
  tick: number,
  info: Info,
  rows: readonly Row[],
  home: Point,
  starts: Point[],
  objective: Point,
  zones: (movement: string) => ReturnType<typeof regions>,
  send: Send,
  gaps: ReadonlySet<number>,
  roads: Roads,
  states: Mask,
  { tag, my, types, count, has, profile }: ReturnType<typeof forces>,
  enemies: Row[],
) {
  const connected: Route = (movement, from, to) => zones(movement)(from, to)
  const { products, units } = b,
    house = info.economy!
  const provides = (id: string, key: string) => products[id]!.provides.includes(key)
  // Use the active production network for strategy. The original country
  // still governs national units and is never changed in the simulation.
  // Preserve roster order for escorts, expansion and factory selection.
  // Classify once per decision. Readiness and assignments still change
  // between planners, so those checks stay at the point of use.
  const yards: Row[] = [],
    producers: Row[] = [],
    mcvs: Row[] = []
  const mines: Row[] = [],
    miners: Row[] = [],
    refineries: Row[] = []
  const owned = new Set(types.keys())
  const assigned = new Set<number>()
  let factories = 0
  for (const r of my) {
    // A lifted vehicle normally drops out of ground targeting. Switching
    // its own Magnetron to another target would immediately drop the load.
    const beam = r.combat?.tractor
    if (
      beam &&
      r.own!.order.kind === 'attack' &&
      r.own!.order.target === beam.target &&
      enemies.some((e) => e.id === beam.target && e.combat?.lifted)
    )
      assigned.add(r.id)
    const kind = profile[r.type]!,
      d = products[r.type]!
    if (kind.yard) yards.push(r)
    if (kind.mcv) mcvs.push(r)
    if (kind.factory) factories++
    if (d.producers.length) producers.push(r)
    if (kind.refinery) refineries.push(r)
    if (kind.miner || kind.slaveMine) mines.push(r)
    if (kind.miner && !building(d)) miners.push(r)
    // A mobile slave mine still counts as its deployed structure.
    if (kind.slaveMine && d.deploy) owned.add(d.deploy)
  }
  const sides = new Set(producers.map((r) => products[r.type]!.faction).filter(Boolean))
  const lead = yards.length ? yards : producers
  const faction = lead.some((r) => products[r.type]!.faction === house.faction)
    ? house.faction
    : lead.map((r) => products[r.type]!.faction).find(Boolean) || house.faction
  const h = faction === house.faction ? house : { ...house, faction }
  const teammates = b.teams?.[info.player]
    ? rows.filter(
        (r) =>
          !r.own &&
          r.owner &&
          partners(b.teams, info.player, r.owner) &&
          !h.eliminatedPlayers.includes(r.owner),
      )
    : []
  // Passengers are absent from the map count. In particular an unload
  // can restore a unique hero before a queue order in the same batch.
  const choices = h.available.filter(
    (id) =>
      !h.locked[id] &&
      (products[id]!.limit !== 1 || !my.some((r) => r.own?.status?.firstPassenger === id)),
  )
  if (sides.size > 1)
    choices.sort(
      (a, b) => Number(products[b]!.faction === faction) - Number(products[a]!.faction === faction),
    )
  // A bio reactor can be staffed after placement. Its nominal supply
  // alone understates its value relative to a conventional generator.
  const generators = choices.filter(
    (id) => products[id]!.group === 'structure' && products[id]!.power > 0,
  )
  const power =
    ['nanrct', 'yapowr', 'napowr', 'gapowr'].find((id) => generators.includes(id)) ??
    generators.sort((a, b) => products[b]!.power - products[a]!.power)[0]
  // Only a conventional refinery accepts cargo from trucks.
  const repairCar = (r: Row) => {
    const passenger = r.own?.status?.firstPassenger
    return tag(r.type, 'ifv') && !!passenger && tag(passenger, 'engineer')
  }
  const truckDepot = (id: string) => profile[id]!.depot
  const preferred: Record<string, string> = {
    proc: 'yarefn',
    barracks: 'yabrck',
    factory: 'naweap',
    tank: 'htnk',
    artillery: 'tele',
  }
  const find = (lane: Lane, key: string) => {
    const matches = (id: string) => products[id]!.group === lane && (tag(id, key) || provides(id, key))
    if (lane === 'structure' && key === 'power' && power) return power
    const best = preferred[key]
    if (!best) return choices.find(matches)
    const options = choices.filter(matches)
    const candidates = lane === 'structure' ? options.filter((id) => !owned.has(id)) : options
    const pool = candidates.length ? candidates : options
    return pool.includes(best) ? best : pool[0]
  }
  const queue = new Map<Lane, string>()
  const plan = (id: string | undefined) => {
    if (!id) return
    const lane = products[id]!.group
    if (lane !== 'civilian' && !h.queues[lane].length && !queue.has(lane)) queue.set(lane, id)
  }
  const controlOrders = new Set<number>()
  const unsafeApproach = new Map<number, (point: Point) => boolean>()
  const idle = (r: Row) => r.own?.order.kind === 'idle' && !r.own.status?.mission
  const ready = (r: Row) =>
    !r.combat?.lifted &&
    !r.combat?.leaping &&
    !r.combat?.phasing &&
    !r.combat?.disabled &&
    !r.combat?.controlled &&
    !r.combat?.construction &&
    r.own?.status?.mission?.kind !== 'exit'
  const issue = (r: Row, type: string, payload: PlayerIntent['payload'] = {}) => {
    assigned.add(r.id)
    if (type === 'order:attack' && tag(r.type, 'tether') && typeof payload.target === 'number')
      controlOrders.add(payload.target)
    send(type, { entity: r.id, ...payload })
  }
  const move = (r: Row, at: Point, advance = false) => {
    const order = r.own!.order,
      mission = r.own!.status?.mission
    assigned.add(r.id)
    if (
      unsafeApproach.get(r.id)?.(at) ||
      (advance && mission?.kind === 'advance' && distance(mission.target, at) <= 1) ||
      (!advance && order.kind === 'move' && !mission && distance(order.destination, at) <= 1) ||
      distance(r, at) === 0
    )
      return
    issue(r, advance ? 'order:advance' : 'order:move', { x: at.x, y: at.y })
  }
  const center = (r: Row) => ({
    x: r.x + Math.floor(products[r.type]!.width / 2),
    y: r.y + Math.floor(products[r.type]!.height / 2),
  })
  const approach = (r: Row, p: Point, radius = 8) => {
    const region = zones(units[r.type]!.movement).at
    const origin = region(r)
    if (!origin) return undefined
    if (origin === region(p)) return p
    for (let n = 1; n <= radius; n++) for (const q of ring(p, 1, 1, n)) if (region(q) === origin) return q
    return undefined
  }
  const near = (r: Point) => distance(r, home) <= 22 ** 2
  const intruder = (r: Row) => {
    const d = profile[r.type]!
    return d.intruder || (d.carrier && !!r.combat?.passengers)
  }
  const armed = (r: Row) => !r.combat?.disabled && (profile[r.type]!.armed || !!r.combat?.passengers)
  const armedEnemies = enemies.filter(armed)
  // A refinery stolen inside a hostile base is a raid, not a new home
  // front. Local units can still fight there. Don't feed the enemy garrison
  // every fresh tank one at a time or interrupt production at home.
  const behindLines = (r: Row) =>
    yards.length > 0 &&
    !profile[r.type]!.yard &&
    distance(home, r) > 28 ** 2 &&
    starts.some((at) => distance(at, r) <= 22 ** 2) &&
    enemies.some(
      (e) =>
        distance(e, r) <= 18 ** 2 &&
        (profile[e.type]!.yard ||
          profile[e.type]!.factory ||
          (products[e.type]!.group === 'defense' && armed(e))),
    )
  // A Chronosphere landing can bypass the perimeter and hit a remote reactor.
  const assets = my.filter((r) => profile[r.type]!.asset && !behindLines(r))
  const attackers = new Map<number, Row>()
  for (const { source, site } of h.attacks ?? []) {
    const hit = my.find((r) => r.id === site)
    if (hit && !behindLines(hit)) attackers.set(source, hit)
  }
  const atRisk = (r: Row) => assets.some((a) => distance(a, r) < 9 ** 2)
  // A gun covering the exit can kill every new escort before it turns.
  // Counter only a known, fixed battery actually firing into the port.
  const portGun = attackers.size
    ? armedEnemies.find((e) => {
        const dock = attackers.get(e.id)
        return (
          dock &&
          products[dock.type]!.producers.includes('naval') &&
          products[e.type]!.group === 'defense' &&
          !my.some(
            (r) =>
              products[r.type]!.group === 'defense' &&
              !r.combat?.construction?.reverse &&
              distance(center(r), center(e)) <= profile[r.type]!.range ** 2,
          )
        )
      })
    : undefined
  // When two bases face each other across a short approach, both can be
  // inside the old alert radius. Leave the far half to an organised wave.
  // A point-blank start has no safe rear area, so fight there immediately.
  const neighbours = starts.flatMap((at) => {
    const d = distance(at, home)
    if (d < 17 ** 2 || d > 42 ** 2 || !connected('foot', home, at)) return []
    // Pull the perpendicular bisector back one cell for a staging buffer.
    return [{ at, margin: 2 * Math.sqrt(d) }]
  })
  const contested = neighbours.length > 0
  const beyondLine = (p: Point) => {
    if (!contested) return false
    const gap = distance(p, home)
    return gap >= 10 ** 2 && neighbours.some(({ at, margin }) => distance(at, p) <= gap + margin)
  }
  const defendSite = (r: Row) =>
    (profile[r.type]!.asset || products[r.type]!.group === 'structure') && !beyondLine(r)
  const incursion = (r: Row) => {
    if (!contested || units[r.type]!.movement === 'air' || !beyondLine(r)) return true
    const hit = attackers.get(r.id)
    // Intercept real attacks on the economy, even at a forward mine.
    // Trading fire with a sentry at the pass must not pull in each recruit.
    return !!(hit && defendSite(hit)) || (intruder(r) && assets.some((a) => distance(a, r) <= 6 ** 2))
  }
  const threats = enemies
    .filter(
      (r) =>
        attackers.has(r.id) ||
        (intruder(r) && (near(r) || atRisk(r))) ||
        (armed(r) &&
          (distance(r, home) < 17 ** 2 || atRisk(r)) &&
          !profile[r.type]!.scout &&
          !profile[r.type]!.worker),
    )
    .filter(incursion)
    .sort(
      (x, y) =>
        Number(attackers.has(y.id)) - Number(attackers.has(x.id)) ||
        Number(intruder(y)) - Number(intruder(x)) ||
        distance(home, x) - distance(home, y),
    )
  const siegeFleet = enemies.filter(
    (r) =>
      products[r.type]!.group === 'naval' &&
      tag(r.type, 'artillery') &&
      (attackers.has(r.id) || assets.some((a) => distance(a, r) <= 33 ** 2)),
  )
  // A second player can cross behind an engaged front line. Look
  // only at bridges with a visible incursion, and guard our own end.
  const crossing = roads.bridgeLanes.size
    ? threats.find(
        (r) =>
          !r.under &&
          units[r.type]!.movement !== 'air' &&
          !products[r.type]!.marine &&
          distance(r, home) <= 16 ** 2 &&
          roads.bridgeLanes.has(r.y * b.width + r.x) &&
          connected('foot', home, r),
      )
    : undefined
  let bridgeHead: Point | undefined
  if (crossing) {
    bridgeHead = { x: crossing.x, y: crossing.y }
    for (const k of roads.bridgeLanes) {
      const p = { x: k % b.width, y: Math.floor(k / b.width) }
      if (
        distance(p, crossing) <= 8 ** 2 &&
        distance(p, home) < distance(bridgeHead, home) &&
        connected('foot', p, crossing)
      )
        bridgeHead = p
    }
    const gate = bridgeHead
    if (
      my.some(
        (r) =>
          products[r.type]!.group === 'defense' &&
          ready(r) &&
          distance(center(r), gate) <= (tag(r.type, 'open') ? 6 : profile[r.type]!.range) ** 2,
      )
    )
      bridgeHead = undefined
  }
  const combatant = (r: Row) => profile[r.type]!.combatant && armed(r)
  const force = my.filter((r) => combatant(r) && ready(r))
  const armor = force.filter(
    (r) => products[r.type]!.group === 'vehicle' && units[r.type]!.movement !== 'air',
  )
  const land = starts.some((at) => connected('foot', home, at))
  const close = land && !!starts[0] && distance(home, starts[0]) < 42 ** 2
  const blind = h.satellite ? sightIndex(h.blind, b.width * b.tiles.length) : undefined
  const inSight = (k: number) => states.has(k) || (!!blind && !blind.has(k))
  const visible = (at: Point) => inSight(at.y * b.width + at.x)
  const changed = h.breached.length ? new Set([...gaps, ...h.breached]) : gaps
  const damaged = new Set<number>()
  for (const k of gaps) damaged.add(b.bridges[k]!.group)
  const damagedHuts = damaged.size
    ? b.repairHuts.filter((h) => h.group !== undefined && damaged.has(h.group))
    : []
  let busy: PlacementMask | undefined
  // The second construction lane must also honour a site reserved by
  // the first, even when testing a layout after moving friendly units.
  const reserved = new Set<number>()
  const layout = (occupants: readonly Row[], driving = false) => {
    const mask = placementMask(
      b,
      occupants,
      driving ? [] : h.fields,
      changed,
      driving ? undefined : h.rubble,
    )
    for (const k of reserved) mask.add(k)
    // Grounded transports and deployed gunships occupy a ground tile
    // even though their movement type is air.
    for (const r of occupants)
      if (
        r.combat?.parked &&
        units[r.type]!.movement === 'air' &&
        (tag(r.type, 'deploy-to-land') || tag(r.type, 'transport'))
      )
        mask.add(r.y * b.width + r.x)
    if (!driving && (!blind || h.blind.length))
      for (const p of b.minerals) {
        const k = p.y * b.width + p.x
        if (!inSight(k)) mask.add(k)
      }
    return mask
  }
  const blocked = () => (busy ??= layout(rows))
  const reserve = (k: number) => {
    reserved.add(k)
    blocked().add(k)
    roads.reserve(k)
  }
  roads.observe(rows, changed)
  const foundations = () => roads.foundations()
  let access: Set<number> | undefined
  const driveways = (): ReadonlySet<number> => {
    if (access) return access
    access = new Set<number>()
    if (roads.bridgeLanes.size)
      for (const r of [...producers, ...teammates]) {
        if (!profile[r.type]!.factory || distance(home, r) > 36 ** 2) continue
        const from = vehicleOutlet({ b, foundations, connected }, r)
        if (from) for (const k of roads.driveway(from)) access.add(k)
      }
    return access
  }
  const parkedTraffic = (from: Row) => {
    const traffic = roads.vehicleObstacles().copy()
    const seats = units[from.type]!.movement === 'foot' ? new Map<number, number>() : undefined
    for (const r of rows) {
      if (r === from || r.combat?.moving || units[r.type]!.movement === 'air') continue
      const group = products[r.type]!.group
      const k = r.y * b.width + r.x
      if (seats && r.own && group === 'infantry') {
        const count = (seats.get(k) ?? 0) + 1
        seats.set(k, count)
        if (count < 3) continue
      }
      if (group === 'infantry' || group === 'vehicle') traffic.add(k)
    }
    return traffic
  }
  // Every idle vehicle tests the same small set of doors.
  const exits = producers.flatMap((u) => {
    const d = products[u.type]!
    const at = d.producers.includes('vehicle') && outlet(u, d)
    return at ? [at] : []
  })
  const byExit = (r: Row) => exits.some((at) => distance(r, at) < 3 ** 2)
  const stagingRadius = 7
  const clearingExit = (r: Row, dest: Point) =>
    Math.max(Math.abs(dest.x - home.x), Math.abs(dest.y - home.y)) === stagingRadius && !!byExit(r)
  // Idle vehicles often stop on the factory's only path out of a
  // crowded base. Stage them on distinct tiles within supporting fire.
  const stage = (r: Row) => {
    if (
      !idle(r) ||
      threats.length ||
      products[r.type]!.group !== 'vehicle' ||
      tag(r.type, 'miner') ||
      tag(r.type, 'mcv') ||
      units[r.type]!.movement === 'air'
    )
      return
    if (byExit(r)) regroup(r, true)
  }
  const shortRoute = (r: Row, radius = 10, avoidTraffic = false) => {
    const fixed = avoidTraffic ? parkedTraffic(r) : foundations()
    return localReach(
      b,
      r,
      units[r.type]!.movement,
      radius,
      (x, y) =>
        (x !== r.x || y !== r.y) && (fixed.has(y * b.width + x) || (contested && beyondLine({ x, y }))),
    )
  }
  const regroup = (r: Row, leavingFactory = false) => {
    // Raiding parties returning from across the map may need a long walk.
    // A new recruit clearing a factory door must stay on the near side.
    // After an unsuccessful hover move, do not keep requesting a
    // second destination through the very same stationary vehicles.
    const blockedRobot = tag(r.type, 'robot') && !!r.own?.status?.pathBlocked
    const local = leavingFactory ? shortRoute(r, contested ? 10 : 14, blockedRobot) : undefined
    let dest = [...ring(home, 1, 1, stagingRadius)]
      .filter(
        (p) =>
          distance(p, r) > 4 ** 2 &&
          !roads.bridgeLanes.has(p.y * b.width + p.x) &&
          !driveways().has(p.y * b.width + p.x) &&
          !blocked().has(p.y * b.width + p.x) &&
          connected(units[r.type]!.movement, r, p) &&
          (!local || local(p)),
      )
      .sort((a, b) => distance(a, r) - distance(b, r))[0]
    if (!dest && local) {
      // A forward or captured factory may have no local route back to
      // the yard. Park beside it in open space, never on the only road.
      dest = [...ring(r, 1, 1, 5)].find(
        (p) =>
          local(p) &&
          !roads.bridgeLanes.has(p.y * b.width + p.x) &&
          !driveways().has(p.y * b.width + p.x) &&
          !blocked().has(p.y * b.width + p.x) &&
          [...ring(p)].filter((q) => local(q) && !blocked().has(q.y * b.width + q.x)).length >= 4,
      )
    }
    if (dest) {
      blocked().add(dest.y * b.width + dest.x)
      move(r, dest)
    }
  }
  const opening = mapPlan(b, style, info.player)
  // A pre-deployed yard, or an MCV forced to stop well short of its
  // destination, needs the local economy instead of the remote markers.
  const planForHome = opening?.settle && distance(home, opening.settle) > 8 ** 2 ? undefined : opening
  return {
    b,
    mapPlan: planForHome,
    ore: undefined as OrePlan | undefined,
    standbyMiners: undefined as Set<number> | undefined,
    // Cover the first refineries and opening shipyards before releasing
    // the infantry reserve. Recheck the land connection after bridge losses.
    landSquad: land && tick >= 6000 ? planForHome?.landSquad : undefined,
    sides,
    yard: yards.find((r) => distance(center(r), home) === 0) ?? yards[0],
    power,
    owned,
    types,
    mcvs,
    factories,
    refineries,
    mines,
    miners,
    truckDepot,
    repairCar,
    parkedTraffic,
    byExit,
    clearingExit,
    stage,
    regroup,
    shortRoute,
    blocked,
    layout,
    reserve,
    reserved,
    foundations,
    driveways,
    roads,
    gaps,
    damagedHuts,
    style,
    tick,
    info,
    rows,
    h,
    home,
    starts,
    objective,
    connected,
    zones,
    send,
    products,
    units,
    tag,
    profile,
    provides,
    my,
    enemies,
    teammates,
    count,
    has,
    choices,
    find,
    queue,
    plan,
    assigned,
    controlOrders,
    resisted: new Set<number>(),
    unsafeApproach,
    idle,
    ready,
    issue,
    move,
    center,
    approach,
    near,
    intruder,
    contested,
    beyondLine,
    defendSite,
    armed,
    armedEnemies,
    threats,
    attackers,
    siegeFleet,
    portGun,
    bridgeHead,
    airPost: undefined as Point | undefined,
    force,
    armor,
    land,
    close,
    visible,
  }
}
export type Front = ReturnType<typeof front>

// Keep the mobile strike force together. The home AA screen can man a
// tank bunker, but not every vehicle with an AA weapon can enter one.
export function bunkerTank(f: Front, r: Row, bunker: string) {
  const d = f.products[r.type]!
  return (
    d.group === 'vehicle' &&
    f.units[r.type]!.movement !== 'air' &&
    f.tag(r.type, 'antiair') &&
    d.bunkerable !== false &&
    d.size <= f.products[bunker]!.loadLimit &&
    !r.own!.controllers &&
    !r.combat?.passengers &&
    r.own!.status?.mission?.kind !== 'enter'
  )
}

// A bunker or urban garrison need not have a weapon of its own. The
// exact passenger weapons are not public. Allow for infantry firing out.
export function groundReach(f: Front, r: Row) {
  const crew = r.combat?.passengers && (f.tag(r.type, 'open') || f.tag(r.type, 'garrison'))
  return Math.max(f.profile[r.type]!.range, crew ? 7 : 0)
}
