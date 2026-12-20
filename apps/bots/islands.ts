import { ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'

type Landing = { site: Point; shore: Point; target: Row | undefined }

// Only use published sites and the current observer's contacts. A bridge,
// even a distant one, can make a nominal island reachable on foot.
export function island(f: Front): Landing | undefined {
  const { b, home, products, connected } = f
  let best: Landing | undefined,
    cost = Infinity
  for (const site of b.sites) {
    const d = products[site.type]!
    if (!d.capturable || d.group !== 'civilian' || connected('foot', home, site)) continue
    const score = distance(home, site) / (d.income ? 3 : d.special ? 2 : 1)
    if (score >= cost) continue
    const target = f.rows.find((r) => r.x === site.x && r.y === site.y && r.type === site.type)
    if (
      target?.owner ||
      (!target && f.visible(site)) ||
      f.enemies.some((e) => f.armed(e) && distance(site, e) < 10 ** 2)
    )
      continue
    const coast = [...ring(site, d.width, d.height)]
    if (coast.some((p) => connected('foot', home, p))) continue
    // Leave a second dry cell for the passenger. A hovercraft can enter
    // the island, but a unit disembarking in open water would be stranded.
    const shore = coast
      .filter(
        (p) =>
          [...ring(p, 1, 1)].some(
            (q) =>
              (q.x < site.x || q.x >= site.x + d.width || q.y < site.y || q.y >= site.y + d.height) &&
              connected('foot', p, q),
          ) &&
          (f.h.faction === 'allies' || connected('hover', home, p)),
      )
      .sort((a, b) => distance(home, a) - distance(home, b))[0]
    if (shore) {
      cost = score
      best = { site, shore, target }
    }
  }
  return best
}

// The occupied transport and the engineer's entry mission are persistent
// game state. Unloading gives the engineer a new id, so find him on shore.
export function expedition(f: Front): boolean {
  const { my, h, tag, assigned, ready, connected } = f
  if (!f.has('barracks') || !f.has('factory')) return false
  const air =
    !!f.find('vehicle', 'airlift') ||
    my.some((r) => tag(r.type, 'airlift')) ||
    (h.faction === 'allies' && !my.some((r) => tag(r.type, 'heavytransport')))
  const role = air ? 'airlift' : 'heavytransport'
  const boat = my.find(
    (r) =>
      tag(r.type, role) &&
      !assigned.has(r.id) &&
      (!r.combat?.passengers ||
        (r.own?.status?.firstPassenger && tag(r.own.status.firstPassenger, 'engineer'))),
  )
  if (!boat && (f.threats.length || h.credits < 1800)) return false
  const task = island(f)
  if (!task) return false
  const { shore, target } = task
  const engineers = my.filter((r) => tag(r.type, 'engineer') && ready(r) && !assigned.has(r.id))
  const ashore = engineers.find((r) => connected('foot', r, shore))
  if (ashore) {
    assigned.add(ashore.id)
    const m = ashore.own!.status?.mission
    if (target) {
      if (m?.kind !== 'enter' || m.target !== target.id)
        f.issue(ashore, 'order:enter', { target: target.id })
    } else f.move(ashore, shore)
    return false
  }
  if (!boat) {
    if (!air && !my.some((r) => f.products[r.type]!.producers.includes('naval'))) return true
    f.plan(f.find(air ? 'vehicle' : 'naval', role))
    return false
  }
  assigned.add(boat.id)
  if (!ready(boat)) return false
  if (boat.combat?.passengers) {
    if (distance(boat, shore) <= 2 && connected('foot', boat, shore)) f.issue(boat, 'order:unload')
    else f.move(boat, shore)
    return false
  }
  const agent = engineers.find((r) => {
    const m = r.own!.status?.mission
    return connected('foot', r, f.home) && (f.idle(r) || (m?.kind === 'enter' && m.target === boat.id))
  })
  if (agent) assigned.add(agent.id)
  else if (!f.threats.length && h.credits > 500) f.plan(f.find('infantry', 'engineer'))
  if (!connected('foot', boat, f.home) || !f.near(boat)) {
    const at = [...ring(f.home, 1, 1, 6)].find(
      (p) =>
        connected('foot', p, f.home) &&
        connected(f.units[boat.type]!.movement, boat, p) &&
        !f.blocked().has(p.y * f.b.width + p.x),
    )
    if (at) f.move(boat, at)
  } else if (agent && f.idle(agent)) f.issue(agent, 'order:enter', { target: boat.id })
  return false
}
