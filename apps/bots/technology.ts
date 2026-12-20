import type { Front } from './front.js'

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
