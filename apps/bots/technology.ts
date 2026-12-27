import { driveable, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { outlet, type Front } from './front.js'

// A preplaced factory may face a cliff. Check the exterior cell and the
// two side lanes of its ramp, ignoring short-lived traffic at the gate.
function openGate(f: Front, r: Row) {
  const d = f.products[r.type]!
  const gate = outlet(r, d)
  if (!gate || !d.exit) return true
  const { dx, dy } = d.exit
  const level = (x: number, y: number) => parseInt(f.b.levels?.[y]?.[x] ?? '0', 32)
  for (const side of [0, -1, 1]) {
    const x = gate.x + side * dy,
      y = gate.y + side * dx
    if (side && !driveable(r, d, { x: x - dx, y: y - dy })) continue
    if (Math.abs(level(x, y) - level(r.x, r.y)) <= 1 && f.connected('track', f.home, { x, y }))
      return true
  }
  return false
}

// A captured plant contributes production speed even with a sealed exit.
// Retain it, but secure a working door and the laboratory's own prerequisite.
export function homeFactory(f: Front) {
  if (!f.factories || !f.has('proc') || !f.count('yard') || f.h.low || f.h.queues.structure.length) return
  const factories = f.my.filter((r) => f.profile[r.type]!.factory)
  const native = (id: string) => f.products[id]!.faction === f.h.faction
  const missing = !f.has('tech') && !factories.some((r) => native(r.type))
  if (!missing && factories.some((r) => openGate(f, r))) return
  // At most one home replacement for blocked map sites. A cramped
  // island with no usable exit cannot be fixed by filling it with plants.
  if (
    !missing &&
    factories.length >= 2 &&
    factories.some((r) => !f.b.sites.some((p) => p.x === r.x && p.y === r.y && p.type === r.type))
  )
    return
  const plant =
    f.choices.find(
      (id) => f.products[id]!.group === 'structure' && f.profile[id]!.factory && native(id),
    ) ??
    (!missing && f.find('structure', 'factory'))
  if (!plant) return
  f.plan(f.h.supply - f.h.demand + f.products[plant]!.power < 0 ? f.power : plant)
}

// A factory requires its own barracks even when another side has already
// provided the shared "barracks" prerequisite. Only request unlocked items.
export function diversify(f: Front) {
  const { h, choices, products, owned, plan, has, tag } = f
  if (f.sides.size < 2 || !has('power') || h.low || !has('proc')) return
  const rich = h.credits >= 5000
  const missing = (id: string) => choices.includes(id) && !owned.has(id)
  const fresh = (role: string) =>
    choices.find((id) => products[id]!.group === 'structure' && f.provides(id, role) && !owned.has(id))
  const build = (id: string) => {
    if (h.supply - h.demand + products[id]!.power < 0) {
      plan(f.power)
    } else plan(id)
  }
  if (!has('barracks')) return
  // Secure a tank line first. Don't postpone the first factory to research
  // every tree. A mixed opener can use a slave mine and Yuri infantry.
  if (!has('factory')) {
    if (missing('nahand') && owned.has('nacnst') && h.credits >= 2500) build('nahand')
    else if (!f.find('structure', 'factory')) {
      const barracks = fresh('barracks')
      if (barracks) build(barracks)
    }
    return
  }
  if (!rich || f.threats.length) return
  if (!has('tech')) {
    const lab = fresh('tech')
    if (lab && has('radar')) build(lab)
    else if (!has('radar')) {
      const radar = fresh('radar') ?? fresh('proc')
      if (radar) build(radar)
    } else {
      // A captured plant can provide the factory role without unlocking
      // a laboratory belonging to any of the surviving yards.
      const line = fresh('factory') ?? fresh('barracks')
      if (line) build(line)
    }
    return
  }
  // Round out missing capabilities before duplicating any more plants.
  const next =
    ['yarefn', 'yabrck', 'nahand', 'naweap', 'yaweap'].find(missing) ??
    (owned.has('yacnst') && missing('napsis') ? 'napsis' : undefined) ??
    fresh('barracks') ??
    fresh('factory') ??
    // Avoid rebuilding the very same truck depot after a sale. When
    // more trucks are needed, normal expansion picks the missing type.
    (!f.my.some((r) => f.truckDepot(r.type)) ? fresh('proc') : undefined) ??
    fresh('tech')
  if (next) build(next)
  if (h.credits >= 7500 && f.force.length >= 5) {
    const special = choices.find((id) => tag(id, 'superweapon') && !owned.has(id))
    if (special) build(special)
  }
}
