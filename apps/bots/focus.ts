import { CELL, nearest } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'
import { canFire } from './defense.js'

const towers = new Set(['gtgcan', 'atesla', 'tesla', 'yapsyt', 'nabnkr'])
const advanced = new Set(['sref', 'tele', 'ttnk', 'mgtk', 'apoc', 'mind', 'bfrt'])
const heroes = new Set(['tany', 'boris', 'yuripr'])
const antiInfantry = new Set(['ytnk', 'htk', 'flakt', 'snipe', 'virus'])
const antiArmor = new Set(['shk', 'brute', 'tnkd'])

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
    for (const t of targets) {
      const counter = pursuit?.get(id) === t.r.id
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
    const best = options.sort(
      (a, b) => strength(b) - strength(a) || a.r.hp - b.r.hp || a.r.id - b.r.id,
    )[0]!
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
