import { placementMask } from '@ra2remake/engine/apps/briefing.js'
import { CELL, building, nearest, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'

const inside = (at: Point, r: Point, range: number) =>
  Math.max(Math.abs(at.x - r.x), Math.abs(at.y - r.y)) <= range

function priority(f: Front, r: Row) {
  const d = f.products[r.type]!
  if (f.tag(r.type, 'superweapon')) return 160
  if (d.power >= 1000) return 150
  if (f.tag(r.type, 'yard') || f.tag(r.type, 'mcv')) return 120
  if (d.provides.includes('factory')) return 90
  if (d.provides.includes('tech')) return 70
  if (d.provides.includes('proc')) return 60
  if (d.power > 0) return 50
  return 0
}

// Keep defensive shielding and tactical drops independent of strike doctrine.
function strikePriority(f: Front, r: Row) {
  const d = f.products[r.type]!
  if (d.provides.includes('factory') || d.provides.includes('tech')) return 3
  if (f.tag(r.type, 'yard') || d.power > 0) return 2
  return 1
}

// Iron Curtain and Chronosphere both hit a square, including allies.
// Never sacrifice friendly infantry, miners or an MCV for a cast.
function formation(f: Front, range: number, teleport: boolean) {
  const candidates = f.armor.filter(
    (r) =>
      !r.combat?.shield &&
      !r.combat?.phasing &&
      !r.own?.controllers &&
      (!teleport || (f.idle(r) && !r.combat?.moving && !f.assigned.has(r.id))) &&
      r.own?.status?.mission?.kind !== 'service' &&
      r.own?.status?.mission?.kind !== 'enter' &&
      !f.tag(r.type, 'suicide') &&
      (!f.tag(r.type, 'transport') || (f.tag(r.type, 'open') && !!r.combat?.passengers)),
  )
  const mobile = f.rows.filter(
    (p) =>
      !building(f.products[p.type]!) &&
      !p.combat?.missile &&
      (!teleport || (f.units[p.type]!.movement !== 'air' && !p.combat?.lifted)),
  )
  const eligible = new Set(candidates)
  const sites = teleport ? [] : f.enemies.filter((r) => building(f.products[r.type]!))
  let best: { origin: Point; group: Row[]; forward: boolean } | undefined,
    score = 0
  for (const r of candidates) {
    // A marching tank already belongs to the attack planner. Shield it
    // just before contact without cancelling or duplicating its orders.
    const forward =
      !teleport &&
      distance(f.home, r) >= 18 ** 2 &&
      (sites.some((e) => distance(e, r) <= 18 ** 2) ||
        f.armedEnemies.some((e) => distance(e, r) <= 12 ** 2))
    if (
      !teleport &&
      !forward &&
      (f.threats.length < 2 || !f.threats.some((e) => f.armed(e) && distance(e, r) <= 10 ** 2))
    )
      continue
    for (const origin of [{ x: r.x, y: r.y }, ...ring(r, 1, 1)]) {
      const tile = f.b.tiles[origin.y]?.[origin.x]
      if (!tile) continue
      const affected = mobile.filter((p) => inside(origin, p, range))
      if (!affected.length || affected.some((p) => !eligible.has(p))) continue
      if (!teleport) {
        if (sites.some((e) => inside(origin, nearest(origin, e, f.products[e.type]!), range))) continue
        if (affected.length < 2 && (!forward || !sites.some((e) => distance(r, e) <= 10 ** 2))) continue
      }
      const value = affected.reduce((sum, p) => sum + f.units[p.type]!.cost + 600, forward ? 12000 : 0)
      if (value > score) {
        score = value
        best = { origin, group: affected, forward }
      }
    }
  }
  return best
}

function landing(f: Front, target: Row, origin: Point, group: Row[]) {
  const d = f.products[target.type]!,
    busy = placementMask(f.b, f.rows, []),
    guards = f.armedEnemies
  let best: Point | undefined,
    risk = Infinity
  for (const p of ring(target, d.width, d.height, 4)) {
    if (distance(origin, p) < 8 ** 2 || !f.b.tiles[p.y]?.[p.x]) continue
    const cells = group.map((r) => ({ x: p.x + r.x - origin.x, y: p.y + r.y - origin.y }))
    if (
      !cells.every((q, i) => {
        const tile = f.b.tiles[q.y]?.[q.x],
          key = q.y * f.b.width + q.x
        return (
          tile &&
          f.b.terrain[tile]![f.units[group[i]!.type]!.movement] &&
          !busy.has(key) &&
          f.visible(q) &&
          (!f.b.bridgeStrength || (f.h.bridgeDamage[key] ?? 0) < f.b.bridgeStrength)
        )
      })
    )
      continue
    const score = guards.reduce((s, e) => s + 100 / (1 + distance(p, e)), 0)
    if (score < risk) {
      risk = score
      best = p
    }
  }
  return best
}

export function abilities(f: Front) {
  const { my, products, h, ready, issue, objective, enemies, center } = f
  const charged = my.filter((r) => {
    const d = products[r.type]!
    return (
      d.special &&
      !(d.special === 'storm' && h.storm) &&
      !(d.special === 'control' && h.dominatorUntil) &&
      !r.combat?.controlled &&
      !(r.own?.status?.abilityPaused ?? !ready(r)) &&
      (!h.low || !(d.abilityPowered ?? d.powered)) &&
      r.own!.status?.charge === d.charge
    )
  })
  if (!charged.length) return
  const deployed: number[] = []
  const used = new Set<string>()
  // Scans and shields are often ready for many consecutive decisions.
  // Only rank a target list or test friendly fire when the cast needs it.
  let friendly: Row[] | undefined, targets: Row[] | undefined, vulnerable: Row[] | undefined
  function allies() {
    if (friendly) return friendly
    const hostile = new Set(enemies)
    return (friendly = f.rows.filter((u) => u.owner && !hostile.has(u) && !f.tag(u.type, 'wall')))
  }
  const hostiles = () =>
    (vulnerable ??= enemies.filter((u) => !u.combat?.missile && !u.combat?.shield && !u.combat?.phasing))
  function assets() {
    if (targets) return targets
    const ranked = []
    for (const r of enemies) {
      if (r.combat?.shield) continue
      const score = priority(f, r)
      if (score) ranked.push({ r, score })
    }
    ranked.sort((a, b) => b.score - a.score || a.r.hp - b.r.hp)
    return (targets = ranked.map((item) => item.r))
  }
  const publicThreat = h.incoming?.find((s) => s.at >= f.tick && s.at - f.tick <= 60)
  for (const r of charged) {
    const { special, range } = products[r.type]!
    if (used.has(special)) continue
    const cast = (at: Point) => {
      issue(r, 'order:special', { x: at.x, y: at.y })
      used.add(special)
    }
    if (special === 'shield' || special === 'teleport') {
      const teleport = special === 'teleport'
      if (teleport && (f.threats.length || !assets().length)) continue
      const group = formation(f, range, teleport)
      if (!group) continue
      const { origin } = group
      if (!teleport) {
        cast(origin)
        if (group.forward) for (const u of group.group) deployed.push(u.id)
        continue
      }
      if (group.group.length < 2 && !group.group.some((unit) => unit.combat?.passengers)) {
        const lead = group.group[0]!
        const partner = f.armor
          .filter(
            (u) =>
              u !== lead &&
              !f.assigned.has(u.id) &&
              f.idle(u) &&
              !u.combat?.moving &&
              !f.tag(u.type, 'transport') &&
              f.connected(f.units[u.type]!.movement, u, lead) &&
              distance(u, lead) < 18 ** 2,
          )
          .sort((a, b) => distance(a, lead) - distance(b, lead))[0]
        if (partner) {
          const spot = [...ring(lead, 1, 1)].find(
            (p) =>
              f.connected(f.units[partner.type]!.movement, partner, p) &&
              !f.rows.some((u) => u.x === p.x && u.y === p.y),
          )
          if (spot) {
            f.assigned.add(lead.id)
            if (lead.own!.order.kind === 'move') f.issue(lead, 'order:stop')
            f.move(partner, spot)
          }
        }
        continue
      }
      for (const target of assets()) {
        const at = landing(f, target, origin, group.group)
        if (!at) continue
        issue(r, 'order:special', {
          fromX: origin.x,
          fromY: origin.y,
          x: at.x,
          y: at.y,
          anchor: group.group[0]!.id,
        })
        used.add(special)
        for (const u of group.group) {
          f.assigned.add(u.id)
          deployed.push(u.id)
        }
        break
      }
      continue
    }
    if (special === 'force') {
      if (!publicThreat) continue
      const threatened = my
        .filter(
          (u) =>
            building(products[u.type]!) &&
            !u.combat?.shield &&
            distance(center(u), publicThreat) <= publicThreat.range ** 2,
        )
        .sort((a, b) => priority(f, b) - priority(f, a))
      if (threatened[0]) cast(center(threatened[0]))
      continue
    }
    if (special === 'scan') {
      if (!h.satellite && !f.visible(objective)) cast(objective)
      continue
    }
    if (special === 'airdrop') {
      const target = assets()[0]
      const zone = target ? center(target) : objective
      const at = [...ring(zone, 1, 1, 3)].find((p) => {
        const tile = f.b.tiles[p.y]?.[p.x]
        return tile && f.b.terrain[tile]?.foot && !f.blocked().has(p.y * f.b.width + p.x)
      })
      if (at) cast(at)
      continue
    }
    if (special === 'mutate') {
      const infantry = hostiles().filter(
        (e) => products[e.type]!.group === 'infantry' && f.units[e.type]!.movement !== 'air',
      )
      const at = infantry.find(
        (e) =>
          infantry.some((p) => p !== e && distance(p, e) <= range ** 2) &&
          !allies().some((a) => products[a.type]!.group === 'infantry' && distance(a, e) <= range ** 2),
      )
      if (at) cast(at)
      continue
    }
    if (special !== 'strike' && special !== 'storm' && special !== 'control') continue
    const control = special === 'control'
    // The Dominator's conversion area is much smaller than the blast.
    const payload = products[r.type]!.payload
    const blast = payload ? (f.b.guns[payload]?.radius ?? 0) / CELL : 0
    const avoid = Math.max(range, blast)
    const safe = (p: Point) =>
      !allies().some((a) => {
        const d = products[a.type]!
        const x = Math.max(0, a.x - p.x, p.x - a.x - d.width + 1)
        const y = Math.max(0, a.y - p.y, p.y - a.y - d.height + 1)
        return x * x + y * y <= avoid ** 2
      })
    // Stable priority tiers preserve the previous tie order. Stop at the
    // first usable cluster and once its minimum victim count is reached.
    const tiers: Row[][] = [[], [], [], []]
    for (const site of assets()) tiers[strikePriority(f, site)]!.push(site)
    const site = (tier: number) => {
      for (const r of tiers[tier]!) {
        const aim = center(r)
        if (safe(aim)) return aim
      }
      return undefined
    }
    const cluster = () => {
      const victims = hostiles().filter(
        (e) => !building(products[e.type]!) && f.armed(e) && (!control || !f.units[e.type]!.immune),
      )
      const required = control ? 2 : 4
      for (const e of victims) {
        let hits = 0
        for (const p of victims) if (inside(e, p, range) && ++hits >= required) break
        if (hits >= required && safe(e)) return e
      }
      return undefined
    }
    const at = site(3) ?? site(2) ?? (control ? (cluster() ?? site(1)) : (site(1) ?? cluster()))
    if (at) cast(at)
  }
  return deployed
}
