import { building, CELL, nearest, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, sectorCandidates, type Front } from './front.js'
import { canFire } from './defense.js'

const towers = new Set(['gtgcan', 'atesla', 'tesla', 'yapsyt', 'nabnkr'])
const advanced = new Set(['sref', 'tele', 'ttnk', 'mgtk', 'apoc', 'mind', 'bfrt'])
const heroes = new Set(['tany', 'boris', 'yuripr'])
const antiInfantry = new Set(['ytnk', 'htk', 'flakt', 'snipe', 'virus'])
const antiArmor = new Set(['shk', 'brute', 'tnkd'])

// A surviving production building can repair faster than one turret
// can damage it. Move a few spare guards into firing range, retaining
// a home guard. Do not turn this into a charge across a defended pass.
function reinforceGuards(f: Front, target: Row) {
  if (f.airPost || f.beyondLine(target)) return
  const box = f.products[target.type]!
  const gap = (p: Point) => distance(p, nearest(p, target, box))
  const contacts = f.threats.filter(
    (e) =>
      !f.products[e.type]!.marine &&
      f.units[e.type]!.movement !== 'air' &&
      (f.intruder(e) || f.profile[e.type]!.range || e.combat?.passengers) &&
      (gap(e) < 10 ** 2 || distance(e, f.home) <= 11 ** 2),
  )
  if (contacts.length > 1 || contacts.some((e) => !e.combat?.deployed || f.intruder(e))) return
  const guards = f.force.filter(
    (r) =>
      f.near(r) &&
      !r.own!.status?.mission &&
      (f.tag(r.type, 'basic') || f.tag(r.type, 'sentry')) &&
      f.products[r.type]!.alternate,
  )
  let room = Math.min(3, guards.length - 2)
  for (const r of guards.sort((a, b) => gap(a) - gap(b))) {
    if (room <= 0) break
    const order = r.own!.order
    const reach = f.profile[r.type]!.range
    if (gap(r) <= reach ** 2 && canFire(f, r, target)) {
      if (!r.combat?.deployed && !f.assigned.has(r.id) && f.idle(r))
        f.issue(r, 'order:deploy', { deployed: true })
      room--
      continue
    }
    if (f.assigned.has(r.id) || r.own!.status?.pathBlocked) continue
    if (order.kind === 'move' && gap(order.destination) <= reach ** 2) {
      f.assigned.add(r.id)
      f.blocked().add(order.destination.y * f.b.width + order.destination.x)
      room--
      continue
    }
    if (!f.idle(r) || gap(r) > (reach + 6) ** 2 || !canFire(f, r, target)) continue
    const reachable = f.shortRoute(r)
    const at = [...ring(target, box.width, box.height, Math.max(1, Math.floor(reach) - 1))]
      .filter((p) => {
        const k = p.y * f.b.width + p.x
        return (
          gap(p) <= reach ** 2 &&
          distance(p, r) <= 6 ** 2 &&
          reachable(p) &&
          !f.driveways().has(k) &&
          !f.roads.bridgeLanes.has(k) &&
          !f.blocked().has(k)
        )
      })
      .sort((a, b) => distance(a, r) - distance(b, r))[0]
    if (!at) continue
    f.blocked().add(at.y * f.b.width + at.x)
    f.move(r, at)
    room--
  }
}

// Automatic guard acquisition ignores passive buildings. Explicitly
// finish a foothold inside our guns after the mobile threats are gone.
export function clearBuildings(f: Front) {
  const targets = f.enemies.filter(
    (e) =>
      e.owner &&
      f.profile[e.type]!.priority &&
      !e.combat?.shield &&
      !e.combat?.c4 &&
      !e.combat?.construction?.reverse &&
      (!f.armed(e) || (!f.profile[e.type]!.range && !e.combat?.passengers)),
  )
  if (!targets.length) return
  const protectedSites = new Set<number>()
  for (const r of f.my) {
    const m = r.own!.status?.mission
    if (m?.kind === 'enter' && f.intruder(r)) protectedSites.add(m.target)
  }
  const priority = (r: Row) => f.profile[r.type]!.priority
  targets.sort((a, b) => priority(b) - priority(a) || a.hp - b.hp)
  const local = targets.filter((e) => !protectedSites.has(e.id) && distance(f.home, e) < 18 ** 2)
  if (local.length) {
    // Concentrate on the same building as our battery, including
    // while a second, slightly more valuable one is being repaired.
    const guns = f.my.filter(
      (r) => f.products[r.type]!.group === 'defense' && f.profile[r.type]!.range && f.ready(r),
    )
    const joint =
      local.find(
        (e) =>
          f.tag(e.type, 'yard') ||
          guns.some((r) => {
            const from = f.center(r)
            return (
              distance(from, nearest(from, e, f.products[e.type]!)) <= f.profile[r.type]!.range ** 2 &&
              canFire(f, r, e)
            )
          }),
      ) ?? local[0]!
    targets.splice(targets.indexOf(joint), 1)
    targets.unshift(joint)
    reinforceGuards(f, joint)
  }
  const candidates = sectorCandidates(f.products, targets, (r) => r)
  const ids = new Set(targets.map((e) => e.id))
  for (const r of f.my) {
    const d = f.products[r.type]!,
      state = r.own!
    const fixed = building(d)
    if (
      f.assigned.has(r.id) ||
      !f.ready(r) ||
      state.fireAt != null ||
      state.status?.mission ||
      r.combat?.moving ||
      !f.armed(r) ||
      (fixed
        ? d.group !== 'defense' || (d.power < 0 && f.h.low)
        : !f.near(r) ||
          (d.group !== 'infantry' && d.group !== 'vehicle') ||
          (!r.combat?.deployed && d.alternate && (f.tag(r.type, 'sentry') || f.tag(r.type, 'basic'))) ||
          f.units[r.type]!.movement === 'air' ||
          f.tag(r.type, 'miner') ||
          f.tag(r.type, 'suicide') ||
          f.tag(r.type, 'desolator') ||
          f.tag(r.type, 'tether'))
    )
      continue
    const order = state.order
    if (order.kind !== 'idle' && (order.kind !== 'attack' || !ids.has(order.target))) continue
    const range =
      r.combat?.deployed && d.alternate ? f.b.guns[d.alternate]!.range / CELL : f.profile[r.type]!.range
    if (!range) continue
    const from = fixed ? f.center(r) : r
    const reachable = (e: Row) =>
      distance(from, nearest(from, e, f.products[e.type]!)) <= range ** 2 && canFire(f, r, e)
    const best = candidates(from, range).find((e) => !protectedSites.has(e.id) && reachable(e))
    if (!best) continue
    // Keep guard acquisition active as troops are about to enter
    // range. An explicit order against a runner would follow it away.
    const danger = f.threats.some(
      (e) =>
        !ids.has(e.id) &&
        distance(from, nearest(from, e, f.products[e.type]!)) <=
          (range + (building(f.products[e.type]!) || e.combat?.deployed ? 0 : 1.5)) ** 2 &&
        canFire(f, r, e),
    )
    if (danger) {
      if (order.kind === 'attack') f.issue(r, 'order:stop')
      continue
    }
    if (order.kind !== 'attack' || order.target !== best.id)
      f.issue(r, 'order:attack', { target: best.id })
    else f.assigned.add(r.id)
  }
}

function priority(f: Front, r: Row) {
  const type = r.type
  const d = f.products[type]!
  if (
    r.combat?.shield ||
    r.combat?.phasing ||
    r.combat?.lifted ||
    r.combat?.landing ||
    f.units[type]!.movement === 'air' ||
    f.profile[type]!.worker
  )
    return 0
  if (towers.has(type) || (f.tag(type, 'tankbunker') && r.combat?.passengers)) return 6
  if (advanced.has(type)) return 5
  if (heroes.has(type)) return 4
  if (d.group === 'vehicle' && !f.tag(type, 'miner') && f.armed(r)) return 3
  if (d.group === 'defense' && f.profile[type]!.range) return 2
  return d.group === 'infantry' ? 1 : 0
}

// Extend pursuit only for a local group. Let ordinary focus fire pick
// among targets so a heavy tower in range still outranks a Prism Tank.
function interceptors(f: Front, prisms: Row[]) {
  const pursuit = new Map<number, number>()
  const group = f.armor.filter(
    (r) =>
      !f.assigned.has(r.id) &&
      !r.combat?.deployed &&
      (f.tag(r.type, 'tank') || ['mgtk', 'ttnk', 'apoc', 'tnkd', 'dron'].includes(r.type)),
  )
  const towers = f.armedEnemies.filter((r) => priority(f, r) === 6)
  const threats = prisms
    .map((e) => ({
      e,
      active: f.attackers.has(e.id),
      near: group.filter((r) => distance(r, e) <= 14 ** 2),
    }))
    .filter((t) => t.near.length || t.active)
    .sort(
      (a, b) => Number(b.active) - Number(a.active) || b.near.length - a.near.length || a.e.hp - b.e.hp,
    )
  for (const { e, near, active } of threats) {
    const support = active ? group.filter((r) => distance(r, e) <= 20 ** 2) : near
    const responders = support
      .filter(
        (r) => !pursuit.has(r.id) && canFire(f, r, e) && f.connected(f.units[r.type]!.movement, r, e),
      )
      .sort((a, b) => distance(a, e) - distance(b, e))
    // A passive Prism Tank across the pass is not a reason for the
    // first recruit to leave cover. Keep the full response to a siege.
    if (!active && f.beyondLine(e) && responders.length < 2) continue
    if (!active && responders.length < 3 && towers.some((t) => distance(t, e) < 9 ** 2)) continue
    for (const r of responders.slice(0, 4)) {
      if (!active && distance(r, e) > 11 ** 2 && responders.length < 2 && r.type !== 'dron') continue
      pursuit.set(r.id, e.id)
    }
  }
  return pursuit
}

// Count the guns already in range. Prefer overlapping fire on one wounded
// target to chasing isolated stragglers of the same class.
export function focusFire(f: Front, chasing: Map<number, number>) {
  if (!f.enemies.length || !f.force.length) return
  const targets: {
    r: Row
    tier: number
    box: Front['products'][string]
    support: number
    committed: number
    approaching: number
  }[] = []
  for (const r of f.enemies) {
    const tier = priority(f, r)
    if (tier)
      targets.push({ r, tier, box: f.products[r.type]!, support: 0, committed: 0, approaching: 0 })
  }
  if (!targets.length) return
  const prisms = targets.filter((t) => t.r.type === 'sref' && f.armed(t.r))
  const pursuit = prisms.length
    ? interceptors(
        f,
        prisms.map((t) => t.r),
      )
    : undefined
  const candidates = sectorCandidates(f.products, targets, (t) => t.r)
  const line: { unit: Row; options: typeof targets }[] = []
  for (const unit of f.force) {
    const { type, id } = unit
    const d = f.products[type]!
    const state = unit.own!
    if (
      f.assigned.has(id) ||
      d.group === 'naval' ||
      f.units[type]!.movement === 'air' ||
      state.status?.mission?.kind === 'enter' ||
      state.fireAt != null ||
      (!unit.combat?.deployed && d.alternate && (f.tag(type, 'basic') || f.tag(type, 'sentry'))) ||
      (unit.combat?.deployed && f.tag(type, 'desolator'))
    )
      continue
    const deployed = unit.combat?.deployed && d.alternate
    const range = deployed ? f.b.guns[deployed]!.range / CELL : f.profile[type]!.range
    if (!range) continue
    // Stationary sentries and the home reserve may fire, but never chase.
    const home = f.near(unit) && !unit.combat?.shield
    const margin = deployed ? 0 : home ? 0.5 : d.group === 'vehicle' ? 3 : 2
    const order = state.order
    const preferred = antiInfantry.has(type)
      ? 'infantry'
      : antiArmor.has(type) || (deployed && f.tag(type, 'sentry'))
        ? 'vehicle'
        : undefined
    const options: typeof targets = []
    let top = 0
    const intercept = pursuit?.get(id)
    const limit = range + margin + (!home && !deployed ? 1.5 : 0)
    for (const t of candidates(unit, intercept === undefined ? limit : Math.max(limit, 20))) {
      const counter = intercept === t.r.id
      const tier = t.tier + (preferred === t.box.group ? 10 : counter ? 0.5 : 0)
      if (tier < top) continue
      // A moving target can cross the edge of the engagement radius
      // several times while the turret is turning. Finish that approach.
      const already = order.kind === 'attack' && order.target === t.r.id
      const pressing = t.tier >= 5 && d.group === 'vehicle' && f.armor.length >= 3
      const reach = counter
        ? 20
        : range + margin + ((already || pressing) && !home && !deployed ? 1.5 : 0)
      if (
        Math.abs(t.r.x - unit.x) > reach + t.box.width ||
        Math.abs(t.r.y - unit.y) > reach + t.box.height
      )
        continue
      const gap = distance(unit, nearest(unit, t.r, t.box))
      if (
        gap > reach ** 2 ||
        // Redirecting a launcher to pursue a distant rifleman can turn
        // it away from the siege on every approach to firing range.
        (t.tier === 1 && gap > range ** 2 && f.tag(type, 'artillery') && f.tag(type, 'manual-fire')) ||
        !canFire(f, unit, t.r) ||
        (gap > range ** 2 && !f.connected(f.units[type]!.movement, unit, t.r))
      )
        continue
      if (tier > top) {
        options.length = 0
        top = tier
      }
      options.push(t)
    }
    if (!options.length) continue
    for (const t of options) {
      if (distance(unit, nearest(unit, t.r, t.box)) <= range ** 2) t.support++
      else t.approaching++
      if (order.kind === 'attack' && order.target === t.r.id) t.committed++
    }
    line.push({ unit, options })
  }
  // Give a partial vote to the next row in a column. This keeps the
  // first tank from picking a flank target the rest cannot reach.
  const strength = (t: (typeof targets)[number]) =>
    3 * Math.min(4, t.support) + Math.min(3, t.committed) * 2 + Math.min(3, t.approaching)
  for (const { unit, options } of line) {
    let best = options[0]!
    for (let i = 1; i < options.length; i++) {
      const other = options[i]!
      if ((strength(other) - strength(best) || best.r.hp - other.r.hp || best.r.id - other.r.id) > 0)
        best = other
    }
    const aim = best.r
    if (pursuit?.get(unit.id) === aim.id && f.near(unit)) chasing.set(unit.id, aim.id)
    f.assigned.add(unit.id)
    // Let a marching Mastermind defend itself. Chasing riflemen can
    // overload it before it reaches the armoured column.
    if (unit.type === 'mind' && best.tier === 1 && unit.own!.status?.mission?.kind === 'advance') continue
    const order = unit.own!.order
    if (order.kind !== 'attack' || order.target !== aim.id)
      f.issue(unit, 'order:attack', { target: aim.id })
  }
}
