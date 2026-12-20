import { CELL, building } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'

// A public starting deposit is a lead, not a harvest order. Once a tile is
// visible only live ore is considered. Use one real tile per small patch so
// path and harvest orders never point at the empty centre of a ring of ore.
export function deposits(f: Front) {
  const bins = new Map<number, { at: Point; known: boolean; value: number; amount: number }>()
  const add = (at: Point, amount: number, known: boolean) => {
    const key = Math.floor(at.y / 7) * f.b.width + Math.floor(at.x / 7)
    const bin = bins.get(key)
    if (!bin) bins.set(key, { at, known, amount, value: amount })
    else {
      bin.value += amount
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
  return [...bins.values()].map(({ at, known, value }) => ({
    at,
    known,
    value,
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

// Include the deployed weapon and any occupants. Mobile enemies need
// room to close during construction and while the crew is on its way.
export function groundFire(f: Front) {
  const zones: { at: Point; range: number }[] = []
  for (const r of f.enemies) {
    if (r.combat?.disabled || f.tag(r.type, 'worker')) continue
    const d = f.products[r.type]!
    let range = r.combat?.passengers ? 6 : 0
    for (const id of [...f.units[r.type]!.weapons, d.secondary, d.alternate])
      if (id && f.b.weapons[id]?.ground && f.b.guns[id])
        range = Math.max(range, f.b.guns[id]!.range / CELL)
    if (range) zones.push({ at: f.center(r), range: range + (building(d) ? 1 : 3) })
  }
  return (at: Point, margin = 0) => zones.some((z) => distance(at, z.at) <= (z.range + margin) ** 2)
}

export function isolated(f: Front, at: Point) {
  return (
    !f.starts.some((p) => distance(p, at) < 21 ** 2) &&
    !f.enemies.some((r) => (f.armed(r) || building(f.products[r.type]!)) && distance(at, r) < 14 ** 2)
  )
}
