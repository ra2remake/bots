import { island } from './islands.js'
import {
  CELL,
  footprint,
  regions,
  ring,
  siteClear,
  wallLine,
} from '@ra2remake/engine/modules/tactics/api.js'
import { canPlace, type PlacementMask } from '@ra2remake/engine/apps/briefing.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, outlet, type Front } from './front.js'
import { deposits, groundFire, miningPosts } from './geography.js'

function defenseAim(f: Front, type: string) {
  const { my, tag, enemies, products, units, home, objective, center } = f
  const incoming =
    enemies
      .filter(
        (r) => distance(r, home) < 34 ** 2 && units[r.type]!.weapons.length && !tag(r.type, 'scout'),
      )
      .sort((a, b) => distance(home, a) - distance(home, b))[0] ?? objective
  const guards = my.filter((a) => tag(a.type, 'guard') || tag(a.type, 'open'))
  if (tag(type, 'antiair')) {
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
    my.find(
      (a) =>
        tag(a.type, 'refinery') &&
        distance(incoming, a) < 15 ** 2 &&
        !guards.some((g) => distance(g, center(a)) < 5 ** 2),
    )
  const base = mine ? center(mine) : home
  const length = Math.max(1, Math.sqrt(distance(incoming, base)))
  const radius = type === 'gtgcan' ? 3 : mine ? 4 : Math.min(7, Math.max(3, length - 7))
  return {
    x: base.x + (radius * (incoming.x - base.x)) / length,
    y: base.y + (radius * (incoming.y - base.y)) / length,
  }
}

// A dock on a small inland pond is of no use to a bombardment fleet.
// Test each connected body of water just once per siting decision.
export function seaway(f: Front, allowTransport = false) {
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
  const waters = new Map<number, boolean>()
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
    const useful =
      !!(landing && f.connected('hover', at, landing.shore) && f.connected('hover', at, f.home)) ||
      (area > 0 && objectives.some((target) => inRange(area, target)))
    // Impassable cells have no shared component, even if hovercraft can land.
    if (area > 0) waters.set(area, useful)
    return useful
  }
}

// A clear door can still lead to a cul-de-sac between a cliff and the base.
// Test a bounded piece of terrain using the engine's elevation and corner rules.
// Other factories with an already blocked exit must not freeze construction.
function factoryAccess(f: Front, type: string) {
  const { b, products } = f
  const d = products[type]!
  const gates: Point[] = []
  for (const r of f.my) {
    const box = products[r.type]!
    const at =
      (box.producers.includes('vehicle') || (d.wallRange && box.producers.includes('infantry'))) &&
      outlet(r, box)
    if (at) gates.push(at)
    if (d.wallRange && box.unload) gates.push({ x: r.x + box.unload.x + 1, y: r.y + box.unload.y })
  }
  const factory = d.producers.includes('vehicle')
  if (!factory && !d.unload && !gates.length) return
  const fixed = f.foundations()
  const radius = 14
  const movement = b.units[f.find('vehicle', 'tank') ?? '']?.movement ?? 'track'
  function open(gate: Point, site?: Point, spans?: ReadonlySet<number>, field?: Point) {
    if (gate.x < 0 || gate.y < 0 || gate.x >= b.width || gate.y >= b.tiles.length) return false
    const left = Math.max(0, gate.x - radius),
      top = Math.max(0, gate.y - radius)
    const crop = (rows: readonly string[]) =>
      rows.slice(top, gate.y + radius + 1).map((row) => row.slice(left, gate.x + radius + 1))
    const tiles = crop(b.tiles)
    const width = tiles[0]!.length
    const blocked = new Set<number>()
    for (let y = 0; y < tiles.length; y++)
      for (let x = 0; x < width; x++) {
        const i = left + x,
          j = top + y
        if (
          fixed.has(j * b.width + i) ||
          spans?.has(j * b.width + i) ||
          (site && i >= site.x && i < site.x + d.width && j >= site.y && j < site.y + d.height)
        )
          blocked.add(y * width + x)
      }
    const from = { x: gate.x - left, y: gate.y - top }
    const connected = regions(tiles, b.terrain, b.levels && crop(b.levels), movement, b.diagonal, blocked)
    if (field) return connected(from, { x: field.x - left, y: field.y - top })
    for (const p of ring(from, 1, 1, radius)) if (connected(from, p)) return true
    return false
  }
  const active = gates.filter((at) => open(at))
  return (site: Point, spans?: ReadonlySet<number>, field?: Point) => {
    for (const gate of active) {
      if (
        site.x > gate.x + radius + d.wallRange ||
        site.y > gate.y + radius + d.wallRange ||
        site.x + d.width + d.wallRange <= gate.x - radius ||
        site.y + d.height + d.wallRange <= gate.y - radius
      )
        continue
      if (!open(gate, site, spans)) return Infinity
    }
    // A refinery placed across a choke can leave a full truck on the
    // wrong side. Check the ramp after placing its foundation. A long
    // route outside the local crop remains a valid fallback.
    if (d.unload && field) {
      const ramp = { x: site.x + d.unload.x + 1, y: site.y + d.unload.y }
      if (distance(ramp, field) <= radius ** 2 && !open(ramp, site, undefined, field)) return 600
    }
    const at = factory && outlet(site, d)
    // Small islands may not have a 14-tile route anywhere. A side exit
    // there is still preferable to cancelling every new factory.
    return at && !open(at, site) ? 600 : 0
  }
}

function reserveExits(f: Front) {
  const { b, my, products } = f
  const busy = f.blocked().copy()
  for (const r of my) {
    const box = products[r.type]!
    if (box.unload) {
      const x = r.x + box.unload.x + 1
      if (x < b.width) busy.add((r.y + box.unload.y) * b.width + x)
    }
    const door = box.exit
    const at = outlet(r, box)
    if (!door || !at) continue
    for (let i = 0; i < (box.producers.includes('vehicle') ? 2 : 3); i++) {
      const x = at.x + i * door.dx,
        y = at.y + i * door.dy
      if (x >= 0 && x < b.width) busy.add(y * b.width + x)
    }
  }
  return busy
}

function wallSite(f: Front, type: string, busy: PlacementMask, yardOnly = false) {
  const { b, products, my, tag, provides } = f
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
      if (!canPlace(b, my, f.info.player, type, p, busy)) continue
      const corner = (p.x < r.x || p.x >= r.x + box.width) && (p.y < r.y || p.y >= r.y + box.height)
      points.push({ at: p, priority: priority * 10 + (corner ? 5 : 0) })
    }
  }
  if (!points.length) return
  // Four corners can enclose an entire yard. Reject automatic links
  // across a driveway, including links to a neighbouring enclosure.
  const access = factoryAccess(f, type)
  for (const { at } of points.sort(
    (a, b) => b.priority - a.priority || distance(a.at, f.objective) - distance(b.at, f.objective),
  )) {
    const spans = wallLine(
      at,
      d.wallRange,
      (p) => p.x >= 0 && p.x < b.width && built.has(key(p)),
      (p) =>
        siteClear(b, d, b.units[type]!.movement, p, f.blocked()) &&
        b.levels?.[at.y]?.[at.x] === b.levels?.[p.y]?.[p.x],
    )
    if (spans.some((p) => busy.has(key(p)) || !perimeter.has(key(p)))) continue
    if (access?.(at, new Set(spans.map(key))) !== Infinity) return at
  }
  return undefined
}

const sentry = (id: string) => id === 'gapill' || id === 'nalasr' || id === 'yaggun'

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
    return distance(p, home) >= 15 ** 2 && !covered.some((q) => distance(q, p) <= 6 ** 2)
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
    const access = factoryAccess(f, type)
    const p = choices
      .sort((a, b) => distance(a, enemy) - distance(b, enemy))
      .find((at) => access?.(at) !== Infinity)
    if (p) return p
  }
  return undefined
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
  if (wall && h.credits >= f.units[wall]!.cost + reserve && wallSite(f, wall, reserveExits(f), yardOnly))
    f.plan(wall)
}

export function site(f: Front, type: string, campaign: boolean, tried?: ReadonlySet<string>) {
  const { b, my, home, products, units, tag, center, connected, objective } = f
  const d = products[type]!,
    busy = campaign ? reserveExits(f) : f.blocked().copy()
  if (!campaign) for (const p of b.minerals) busy.add(p.y * b.width + p.x)
  if (campaign && tag(type, 'wall')) return wallSite(f, type, busy)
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
    const remote = outpost(f, type, busy, tried)
    if (remote) return remote
  }
  const anchors = my.filter((r) => products[r.type]!.anchor)
  const proc = d.provides.includes('proc')
  // Avoid losing adjacent power stations and the yard to the same bomb.
  const generators =
    campaign && d.power > 0
      ? my.filter((r) => products[r.type]!.power > 0 || tag(r.type, 'yard')).map(center)
      : []
  const bunker = campaign && d.group === 'defense' && tag(type, 'open')
  const crew = bunker ? my.filter((r) => tag(r.type, 'occupy')) : []
  const dock = d.producers.includes('naval') && campaign ? seaway(f, true) : undefined
  const unsafe = campaign && (bunker || dock || proc) ? groundFire(f) : undefined
  // Generic scenarios historically aim every defense-lane item at the
  // objective, including strategic weapons. Keep archived bot inputs stable.
  const defense =
    d.group === 'defense' &&
    (!campaign ||
      (!tag(type, 'superweapon') && !tag(type, 'cloner') && !tag(type, 'satellite') && !tag(type, 'gap')))
  let aim = defense ? (campaign ? defenseAim(f, type) : objective) : home
  const movement = units[d.bonus]?.movement ?? units[d.deploy]?.movement ?? 'track'
  const patches =
    proc && campaign
      ? deposits(f).filter(({ at }) => anchors.some((r) => distance(r, at) <= 28 ** 2))
      : []
  const depots = proc ? my.filter((r) => tag(r.type, 'refinery')).map(center) : []
  const posts = proc && campaign && depots.length ? miningPosts(f, depots) : []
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
  for (const r of anchors) {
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
        const exposed = unsafe?.(at, 1.5)
        if (
          bunker &&
          (exposed ||
            (crew.length && !crew.some((u) => distance(u, at) <= 11 ** 2 && connected('foot', u, at))))
        )
          continue
        if (dock && !dock(at)) continue
        let value = distance(at, aim)
        let field: Point | undefined
        if (patches.length) {
          value = Infinity
          for (const patch of patches) {
            const cost =
              distance(at, patch.at) +
              (patch.covered && !bonus ? 170 : 0) -
              Math.min(50, patch.value / 3) +
              (patch.known ? 0 : 15)
            if (cost < value && connected(movement, at, patch.at)) {
              value = cost
              field = patch.at
            }
          }
          if (bonus && distance(depots[0]!, at) < 10 ** 2) value -= 125
          else if (depots.some((q) => distance(q, at) < 8 ** 2)) value += 70
          // A wide refinery at the edge of sight may overlap unseen
          // buildings or fresh ore. Keep blind sites as a fallback.
          if (depots.length && !f.h.satellite)
            for (const cell of footprint(p, d)) if (!f.visible(cell)) value += 15
          value += distance(at, home) * 0.015
          if (posts.some((p) => distance(p, at) < 11 ** 2)) value -= 140
        }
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
        for (const q of generators) value += Math.max(0, 6 ** 2 - distance(q, at)) * 3
        if (value >= score) continue
        for (const q of ring(p, d.width, d.height))
          if (busy.has(q.y * b.width + q.x)) value += proc && campaign ? 3 : 12
        if (access && value < score) value += access(p, undefined, field)
        if (value < score) {
          score = value
          winner = p
        }
      }
  }
  return winner
}
