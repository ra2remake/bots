import { occupied } from '@ra2remake/engine/apps/briefing.js'
import { building, ring } from '@ra2remake/engine/modules/tactics/api.js'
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

// Iron Curtain and Chronosphere both hit a square, including allies.
// Never sacrifice friendly infantry, miners or an MCV for a cast.
function formation(f: Front, range: number, teleport: boolean) {
  const candidates = f.armor.filter(
    (r) =>
      !r.combat?.shield &&
      !f.assigned.has(r.id) &&
      !f.tag(r.type, 'suicide') &&
      (!f.tag(r.type, 'transport') || (f.tag(r.type, 'open') && !!r.combat?.passengers)),
  )
  const mobile = f.rows.filter(
    (p) => !building(f.products[p.type]!) && f.units[p.type]!.movement !== 'air',
  )
  let best: { origin: Point; group: Row[] } | undefined,
    score = 0
  for (const r of candidates) {
    if (!teleport && !f.enemies.some((e) => distance(e, r) <= 16 ** 2 && f.armed(e))) continue
    for (const origin of [{ x: r.x, y: r.y }, ...ring(r, 1, 1)]) {
      const tile = f.b.tiles[origin.y]?.[origin.x]
      if (!tile) continue
      const affected = mobile.filter((p) => inside(origin, p, range))
      if (affected.some((p) => !candidates.includes(p))) continue
      const value = affected.reduce((sum, p) => sum + f.units[p.type]!.cost + 600, 0)
      if (value > score) {
        score = value
        best = { origin, group: affected }
      }
    }
  }
  return best
}

function landing(f: Front, target: Row, origin: Point, group: Row[]) {
  const d = f.products[target.type]!,
    busy = occupied(f.b, f.rows, [])
  let best: Point | undefined,
    risk = Infinity
  for (const p of ring(target, d.width, d.height, 4)) {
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
    const score = f.enemies.filter((e) => f.armed(e)).reduce((s, e) => s + 100 / (1 + distance(p, e)), 0)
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
    return d.special && ready(r) && (!h.low || !d.powered) && r.own!.status?.charge === d.charge
  })
  if (!charged.length) return
  const assets = enemies
    .filter((r) => priority(f, r) && !r.combat?.shield)
    .sort((a, b) => priority(f, b) - priority(f, a) || a.hp - b.hp)
  for (const r of charged) {
    const { special, range } = products[r.type]!
    if (special === 'shield' || special === 'teleport') {
      const teleport = special === 'teleport'
      if (teleport && (!assets.length || f.threats.length)) continue
      const group = formation(f, range, teleport)
      if (!group) continue
      const { origin } = group
      if (!teleport) {
        issue(r, 'order:special', { x: origin.x, y: origin.y })
        continue
      }
      if (group.group.length < 2 && !group.group.some((unit) => unit.combat?.passengers)) {
        const lead = group.group[0]!
        const partner = f.armor
          .filter(
            (u) =>
              u !== lead &&
              !f.assigned.has(u.id) &&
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
      for (const target of assets) {
        const at = landing(f, target, origin, group.group)
        if (!at) continue
        issue(r, 'order:special', { fromX: origin.x, fromY: origin.y, x: at.x, y: at.y })
        for (const u of group.group) f.assigned.add(u.id)
        break
      }
      continue
    }
    if (special === 'scan' && h.satellite) continue
    if (!['strike', 'storm', 'control', 'scan', 'airdrop'].includes(special)) continue
    const target = assets[0]
    const at = target ? center(target) : objective
    if (special === 'strike' || special === 'storm' || special === 'control') {
      if (
        f.rows.some(
          (u) =>
            u.owner &&
            !enemies.includes(u) &&
            building(products[u.type]!) &&
            distance(u, at) <= range ** 2,
        )
      )
        continue
    }
    issue(r, 'order:special', { x: at.x, y: at.y })
  }
}
