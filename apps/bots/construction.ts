import { island } from './islands.js'
import { CELL, regions, ring, siteClear } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point } from '@ra2remake/engine/modules/tactics/api.js'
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
    const at = box.producers.includes('vehicle') && outlet(r, box)
    if (at) gates.push(at)
  }
  const factory = d.producers.includes('vehicle')
  if (!factory && !gates.length) return
  const fixed = f.foundations()
  const radius = 14
  const movement = b.units[f.find('vehicle', 'tank') ?? '']?.movement ?? 'track'
  function open(gate: Point, site?: Point) {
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
          (site && i >= site.x && i < site.x + d.width && j >= site.y && j < site.y + d.height)
        )
          blocked.add(y * width + x)
      }
    const from = { x: gate.x - left, y: gate.y - top }
    const connected = regions(tiles, b.terrain, b.levels && crop(b.levels), movement, b.diagonal, blocked)
    for (const p of ring(from, 1, 1, radius)) if (connected(from, p)) return true
    return false
  }
  const active = gates.filter((at) => open(at))
  return (site: Point) => {
    for (const gate of active) {
      if (
        site.x > gate.x + radius ||
        site.y > gate.y + radius ||
        site.x + d.width <= gate.x - radius ||
        site.y + d.height <= gate.y - radius
      )
        continue
      if (!open(gate, site)) return Infinity
    }
    const at = factory && outlet(site, d)
    // Small islands may not have a 14-tile route anywhere. A side exit
    // there is still preferable to cancelling every new factory.
    return at && !open(at, site) ? 600 : 0
  }
}

export function site(f: Front, type: string, campaign: boolean, tried?: ReadonlySet<string>) {
  const { b, my, home, products, units, tag, center, connected, objective } = f
  const d = products[type]!,
    busy = f.blocked().copy()
  if (!campaign) for (const p of b.minerals) busy.add(p.y * b.width + p.x)
  if (campaign)
    for (const r of my) {
      const box = products[r.type]!
      const door = box.exit
      const at = outlet(r, box)
      if (!door || !at) continue
      for (let i = 0; i < (box.producers.includes('vehicle') ? 2 : 3); i++) {
        const x = at.x + i * door.dx,
          y = at.y + i * door.dy
        if (x >= 0 && x < b.width) busy.add(y * b.width + x)
      }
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
        if (patches.length) {
          value = Infinity
          for (const patch of patches) {
            const cost =
              distance(at, patch.at) +
              (patch.covered ? 170 : 0) -
              Math.min(50, patch.value / 3) +
              (patch.known ? 0 : 15)
            if (cost < value && connected(movement, at, patch.at)) value = cost
          }
          if (depots.some((q) => distance(q, at) < 8 ** 2)) value += 70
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
        if (access && value < score) value += access(p)
        if (value < score) {
          score = value
          winner = p
        }
      }
  }
  return winner
}
