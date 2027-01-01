import { partners, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import type { Front } from '../front.js'

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// The two chains of four starts meet via the oil islands. A short land
// approach on our own bank is more urgent than a comparable cross-map
// distance. Never replace an observed objective or an empty-base sweep.
export function arcticFront(f: Front, support: readonly Row[]): Point | undefined {
  const { b, info, home, starts, objective, mapPlan: book } = f
  if (!book || !f.land || f.visible(objective) || !starts.includes(objective)) return
  const bank = (p: Point) => p.y > p.x
  const ally = b.starts
    .filter(
      (p, i) =>
        i + 1 !== info.player &&
        partners(b.teams, info.player, i + 1) &&
        !f.h.eliminatedPlayers.includes(i + 1) &&
        bank(p) === bank(book.spawn) &&
        f.connected('track', home, p),
    )
    .sort((a, b) => gap(home, a) - gap(home, b))[0]
  const candidates = starts.filter((p) => !f.visible(p) && f.connected('track', home, p))
  if (!candidates.length) return
  // Partners normally take the two outer crossings separately. Join a
  // threatened neighbour or a column already committed on the far side.
  const other =
    ally &&
    candidates.filter((p) => f.connected('track', ally, p)).sort((a, b) => gap(ally, a) - gap(ally, b))[0]
  let score = Infinity
  let best: Point | undefined
  for (const p of candidates) {
    // Opening plans are deserialized as new points on a saved game.
    const owner = b.starts.findIndex((q) => q.x === p.x && q.y === p.y) + 1
    const danger = f.armedEnemies.filter(
      (r) => r.owner === owner && (gap(r, home) < 34 || (ally && gap(ally, r) < 30)),
    ).length
    const help = support.filter((r) => gap(r, p) < 23 && !f.near(r)).length
    const separate = p === other && ally && gap(ally, p) < gap(home, p) && !danger && help < 2
    const cost =
      gap(home, p) +
      (bank(p) === bank(book.spawn) ? 0 : 34) +
      (separate ? 22 : 0) -
      Math.min(60, danger * 15) -
      Math.min(48, help * 12)
    if (cost < score) {
      score = cost
      best = p
    }
  }
  return best
}
