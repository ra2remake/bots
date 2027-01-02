import { building, nearest } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'

// A public starting deposit is a lead, not a harvest order. Once a tile is
// visible only live ore is considered. Use one real tile per small patch so
// path and harvest orders never point at the empty centre of a ring of ore.
const patches = new WeakMap<Front, ReturnType<typeof groupDeposits>>()
export function deposits(f: Front) {
  let known = patches.get(f)
  if (!known) patches.set(f, (known = groupDeposits(f)))
  return known
}

function groupDeposits(f: Front) {
  const bins = new Map<
    number,
    { at: Point; known: boolean; value: number; amount: number; live: number; cells: number }
  >()
  // A single seven-cell square can straddle a narrow channel. Separate
  // the banks before selecting a representative cell or adding ore.
  const region = f.style === 'adaptive' && !f.b.front ? f.zones('track').at : undefined
  const add = (at: Point, amount: number, known: boolean) => {
    const bank = region ? region(at) * f.b.tiles.length : 0
    const key = (bank + Math.floor(at.y / 7)) * f.b.width + Math.floor(at.x / 7)
    const bin = bins.get(key)
    if (!bin)
      bins.set(key, { at, known, amount, value: amount, live: known ? amount : 0, cells: Number(known) })
    else {
      bin.value += amount
      if (known) {
        bin.live += amount
        bin.cells++
      }
      if ((known && !bin.known) || (known === bin.known && amount > bin.amount)) {
        bin.at = at
        bin.known = known
        bin.amount = amount
      }
    }
  }
  for (const p of f.h.fields) add(p, p.amount * (p.kind === 'gem' ? 2 : 1), true)
  for (const p of f.b.minerals) if (!f.visible(p)) add(p, 4, false)
  const depots = f.my
    .filter((r) => f.tag(r.type, 'refinery') || f.tag(r.type, 'slave-mine'))
    .map(f.center)
  return [...bins].map(([bin, { at, known, value, live, cells }]) => ({
    bin,
    at,
    known,
    value,
    live,
    cells,
    covered: depots.some((p) => distance(p, at) < 11 ** 2),
  }))
}

// Use the same anchor test for ordering and placing an extra refinery.
// A remote captured factory or power plant can also open a mining area.
export function miningPosts(f: Front, depots: Point[]) {
  const posts: Point[] = []
  for (const r of f.my) {
    if (!f.products[r.type]!.anchor || !f.ready(r)) continue
    const at = f.center(r)
    if (
      distance(at, f.home) < 15 ** 2 ||
      depots.some((p) => distance(at, p) < 12 ** 2) ||
      !isolated(f, at)
    )
      continue
    if (
      f.h.fields.some((p) => distance(at, p) < 14 ** 2 && !depots.some((q) => distance(p, q) < 11 ** 2))
    )
      posts.push(at)
  }
  return posts
}

// Repair crews, miners and construction all consult this seat's same
// observation. Each decision has a new Front, even after restoring a save.
const fireByFront = new WeakMap<Front, (at: Point, margin?: number) => boolean>()
// Include the deployed weapon and any occupants. Mobile enemies need
// room to close during construction and while the crew is on its way.
export function groundFire(f: Front, foundation?: { width: number; height: number }, clearing = false) {
  const saved = !foundation && !clearing && fireByFront.get(f)
  if (saved) return saved
  const zones: { at: Point; range: number }[] = []
  for (const r of f.enemies) {
    const profile = f.profile[r.type]!
    if (r.combat?.disabled || profile.worker) continue
    const d = f.products[r.type]!
    const range = r.combat?.passengers ? Math.max(6, profile.range) : profile.range
    // A slow ship missile cannot prevent a short sidestep at the bridge.
    // Keep the full envelope for construction, rallies and longer trips.
    if (clearing && d.marine && f.tag(r.type, 'artillery') && range >= 16)
      zones.push({ at: f.center(r), range: 9 })
    else if (range) zones.push({ at: f.center(r), range: range + (foundation ? 0 : building(d) ? 1 : 3) })
  }
  const unsafe = (at: Point, margin = 0) =>
    zones.some(
      (z) => distance(foundation ? nearest(z.at, at, foundation) : at, z.at) <= (z.range + margin) ** 2,
    )
  if (!foundation && !clearing) fireByFront.set(f, unsafe)
  return unsafe
}

// The yard centre is inside an occupied foundation. A retreat to that
// cell can leave a miner circling the walls across another truck's route.
export function retreatMiner(f: Front, r: Row, exposed: ReturnType<typeof groundFire>) {
  const key = (p: Point) => p.y * f.b.width + p.x
  const traffic = f.roads.vehicleObstacles().copy()
  for (const unit of f.rows) {
    if (unit === r || unit.combat?.moving || f.units[unit.type]!.movement === 'air') continue
    traffic.add(key(unit))
  }
  const path = f.roads.path(r, f.home, 5, traffic)
  if (!path) return false
  for (let i = path.length - 1; i >= 0; i--) {
    const p = path[i]!
    if (distance(r, p) < 4 || distance(p, f.home) > 8 ** 2 || f.blocked().has(key(p)) || exposed(p))
      continue
    f.blocked().add(key(p))
    f.move(r, p)
    return true
  }
  return false
}

export function isolated(f: Front, at: Point) {
  return (
    !f.starts.some((p) => distance(p, at) < 21 ** 2) &&
    !f.enemies.some((r) => (f.armed(r) || building(f.products[r.type]!)) && distance(at, r) < 14 ** 2)
  )
}

// Only currently visible contacts can justify diverting money or units.
// An allied yard can anchor a turret even if no land column can reach it.
export function alliedFront(f: Front, local = false) {
  if (
    !f.teammates.length ||
    f.threats.length ||
    f.h.low ||
    f.h.credits < (f.mines.length >= 3 || f.h.fundsPerPeriod > 0 ? 1100 : 1800)
  )
    return
  const posts = f.teammates.filter(
    (r) =>
      f.profile[r.type]!.yard &&
      f.ready(r) &&
      (!local || (distance(r, f.home) <= 58 ** 2 && f.connected('track', f.home, r))),
  )
  let best
  for (const yard of posts) {
    const nearby = f.teammates.filter(
      (r) => r.owner === yard.owner && f.profile[r.type]!.asset && distance(r, yard) <= 12 ** 2,
    )
    const attackers = f.armedEnemies
      .filter(
        (r) =>
          f.profile[r.type]!.combatant &&
          f.units[r.type]!.movement !== 'air' &&
          !f.products[r.type]!.marine &&
          (distance(yard, r) <= 17 ** 2 || nearby.some((asset) => distance(asset, r) <= 8 ** 2)),
      )
      .sort((a, b) => distance(a, yard) - distance(b, yard))
    const lead = attackers[0]
    if (
      !lead ||
      (attackers.length < 2 &&
        !f.tag(lead.type, 'artillery') &&
        !nearby.some((asset) => distance(asset, lead) <= (asset.hp < asset.maxHp ? 12 : 7) ** 2))
    )
      continue
    if (
      !best ||
      attackers.length > best.attackers.length ||
      (attackers.length === best.attackers.length && distance(yard, f.home) < distance(best.yard, f.home))
    )
      best = { yard, attackers }
  }
  return best
}
