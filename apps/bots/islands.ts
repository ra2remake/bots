import { partners, ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { claimable, distance, localReach, type Front } from './front.js'
import { passage } from './routes.js'

type Landing = { site: Point; shore: Point; target: Row | undefined }

// The first passenger must step through a real door, not through a
// blocked corner onto another tile in the same connected component.
export function exitOpen(
  f: Front,
  p: Point,
  site?: Point,
  box?: { width: number; height: number },
  movement = 'foot',
) {
  const height = (q: Point) => parseInt(f.b.levels?.[q.y]?.[q.x] ?? '0', 32)
  const free = (q: Point) =>
    f.connected(movement, p, q) &&
    Math.abs(height(p) - height(q)) <= 1 &&
    !f.blocked().has(q.y * f.b.width + q.x) &&
    (!site ||
      !box ||
      q.x < site.x ||
      q.x >= site.x + box.width ||
      q.y < site.y ||
      q.y >= site.y + box.height)
  for (const q of ring(p))
    if (free(q) && (q.x === p.x || q.y === p.y || free({ x: p.x, y: q.y }) || free({ x: q.x, y: p.y })))
      return true
  return false
}

// Allied orders and passenger identities are private. When carriers
// with one passenger converge, reserve one landing for the nearer one.
// A shared id tie-break keeps both from turning away.
function alliedLandings(f: Front, boat: Row) {
  const claimed = new Set<Point>()
  for (const ally of f.teammates) {
    if (
      ally.combat?.passengers !== 1 ||
      !(f.tag(ally.type, 'heavytransport') || f.tag(ally.type, 'airlift'))
    )
      continue
    let best: Point | undefined,
      gap = 24 ** 2
    for (const p of f.b.sites) {
      const d = f.products[p.type]!
      const dist = distance(p, ally)
      if (
        !claimable(d) ||
        claimed.has(p) ||
        dist >= gap ||
        (ally.combat.moving && distance(p, ally.combat.moving) > dist)
      )
        continue
      const target = f.rows.find((r) => r.type === p.type && r.x === p.x && r.y === p.y)
      if (target?.owner || (!target && f.visible(p))) continue
      gap = dist
      best = p
    }
    if (best && (gap < distance(boat, best) || (gap === distance(boat, best) && ally.id < boat.id)))
      claimed.add(best)
  }
  return claimed
}

// Only use published sites and the current observer's contacts. A bridge,
// even a distant one, can make a nominal island reachable on foot.
export function island(f: Front, boat?: Row, air = false, landed: Row[] = []): Landing | undefined {
  const { b, home, products, connected } = f
  const route = passage(f, air ? 'air' : 'hover')
  const order = boat?.own?.order
  const from = boat?.combat?.passengers ? boat : home
  const claimed = boat?.combat?.passengers && f.teammates.length ? alliedLandings(f, boat) : undefined
  // Rank cheap candidates first. A valid landing on a more attractive
  // island rules out every remaining detour and shoreline search. Stable
  // ties retain the map's site order.
  const candidates: {
    site: (typeof b.sites)[number]
    target: Row | undefined
    crew: Row | undefined
    score: number
  }[] = []
  for (const site of b.sites) {
    const d = products[site.type]!
    if (!claimable(d) || claimed?.has(site) || connected('foot', home, site)) continue
    // A busy landing cell or a newly revealed oil well must not send a
    // loaded carrier back and forth between two islands.
    const continuing =
      boat?.combat?.passengers && order?.kind === 'move' && distance(order.destination, site) < 6 ** 2
    const own = distance(home, site)
    if (own > 80 ** 2 && f.starts.some((p) => distance(p, site) < 42 ** 2)) continue
    // When an island changes hands mid-trip, prefer the next nearby
    // landing over a second trip across the whole map.
    // The original target may have fallen while unloading. Let a crew
    // already on this island finish a nearby claim before sailing again.
    const crew = landed.find((r) => distance(r, site) <= 16 ** 2 && connected('foot', r, site))
    const target = f.rows.find((r) => r.x === site.x && r.y === site.y && r.type === site.type)
    const score = crew
      ? distance(crew, site) - 300
      : continuing
        ? -1
        : (distance(from, site) + own * 0.25) /
          (d.income
            ? d.initial && !target?.owner
              ? 5
              : 3
            : d.special || f.profile[site.type]!.factory
              ? 2
              : 1)
    if (
      (target?.owner &&
        ((!f.tag(target.type, 'tech-site') && !f.profile[target.type]!.factory) ||
          partners(b.teams, f.info.player, target.owner))) ||
      (!target && f.visible(site))
    )
      continue
    // A surveyed first landing is only a tiebreak between plausible
    // neutral islands. Never divert a loaded transport or a landed crew.
    const landing = f.mapPlan?.landing
    const preferred = landing && !distance(landing, site) && !target?.owner && f.tick < 12000
    candidates.push({ site, target, crew, score: preferred && score > 0 && !crew ? score * 0.55 : score })
  }
  for (const { site, target, crew } of candidates.sort((a, b) => a.score - b.score)) {
    const d = products[site.type]!
    if (
      f.armedEnemies.some((e) => distance(site, e) < 10 ** 2) ||
      f.teammates.some((r) => f.tag(r.type, 'engineer') && distance(r, site) < 6 ** 2)
    )
      continue
    const coast = [...ring(site, d.width, d.height)]
    if (coast.some((p) => connected('foot', home, p))) continue
    // Leave a second dry cell for the passenger. A hovercraft can enter
    // the island, but a unit disembarking in open water would be stranded.
    const walk = crew && passage(f, 'foot')
    const byDistance = (a: Point, b: Point) => distance(crew ?? home, a) - distance(crew ?? home, b)
    const suitable = (p: Point) =>
      !f.foundations().has(p.y * b.width + p.x) &&
      (crew || air || connected('hover', home, p)) &&
      (crew || exitOpen(f, p, site, d)) &&
      (walk ? walk(crew, p, crew) : route(from, p, boat))
    const shore =
      coast.sort(byDistance).find(suitable) ??
      [...ring(site, d.width, d.height, 2)]
        .sort(byDistance)
        .find((p) => coast.some((q) => connected('foot', p, q)) && suitable(p))
    if (shore) return { site, shore, target }
  }
  return undefined
}

// On a narrow shore the tile used to disembark may be on the wrong
// side of the carrier. Recall it only if it seals every local entrance.
function clearLanding(f: Front, boat: Row, crew: Row, target: Row) {
  if (
    !crew.own?.status?.pathBlocked ||
    !f.idle(crew) ||
    distance(crew, boat) > 3 ** 2 ||
    distance(crew, target) > 7 ** 2 ||
    !f.ready(boat) ||
    !f.idle(boat) ||
    boat.combat?.passengers ||
    boat.combat?.moving ||
    (f.units[boat.type]!.movement === 'air' && !boat.combat?.parked)
  )
    return
  const { width, height } = f.products[target.type]!
  const entries = [...ring(target, width, height)]
  const traffic = f.parkedTraffic(crew)
  const key = boat.y * f.b.width + boat.x
  const open = () =>
    entries.some(localReach(f.b, crew, 'foot', 8, (x, y) => traffic.has(y * f.b.width + x)))
  // Foot traffic normally ignores aircraft. A landed helicopter occupies
  // the same ground cell as a parked hovercraft.
  traffic.add(key)
  if (open()) return
  traffic.delete(key)
  if (open()) returnHome(f, boat)
}

// The occupied transport and the engineer's entry mission are persistent
// game state. Unloading gives the engineer a new id, so find him on shore.
export function expedition(f: Front, reserved?: number): boolean {
  const { my, h, tag, assigned, ready, connected } = f
  if (!f.b.sites.length || !f.has('barracks') || !f.has('factory')) return false
  const helicopter = (id: string) =>
    tag(id, 'airlift') && tag(id, 'transport') && f.products[id]!.occupants > 0
  const aircraft = f.choices.find(helicopter)
  const air =
    !!aircraft ||
    my.some((r) => helicopter(r.type)) ||
    (h.faction === 'allies' && !my.some((r) => tag(r.type, 'heavytransport')))
  const role = air ? 'airlift' : 'heavytransport'
  const boat = my.find(
    (r) =>
      r.id !== reserved &&
      tag(r.type, role) &&
      tag(r.type, 'transport') &&
      !assigned.has(r.id) &&
      (!r.combat?.passengers ||
        (r.combat.passengers === 1 &&
          r.own?.status?.firstPassenger &&
          tag(r.own.status.firstPassenger, 'engineer'))),
  )
  const engineers = my.filter((r) => tag(r.type, 'engineer') && ready(r) && !assigned.has(r.id))
  const landed = engineers.filter((r) => !connected('foot', r, f.home))
  const defer = !boat && (f.threats.length || h.credits < (h.harvested >= 4000 ? 900 : 1800))
  if (defer && !landed.length) return false
  const task = island(f, boat, air, landed)
  if (!task) return false
  const { shore, target } = task
  const ashore = landed.find((r) => connected('foot', r, shore))
  if (ashore) {
    assigned.add(ashore.id)
    const m = ashore.own!.status?.mission
    const via = passage(f, 'foot')(ashore, shore, ashore)
    if (!via) {
      if (!f.idle(ashore)) f.issue(ashore, 'order:stop')
    } else if (via !== shore) f.move(ashore, via)
    else if (target) {
      if (boat) clearLanding(f, boat, ashore, target)
      if (m?.kind !== 'enter' || m.target !== target.id)
        f.issue(ashore, 'order:enter', { target: target.id })
    } else f.move(ashore, shore)
    return false
  }
  if (!boat) {
    if (defer) return false
    if (!air && !my.some((r) => f.products[r.type]!.producers.includes('naval'))) return true
    const type = air ? aircraft : f.find('naval', role)
    f.plan(type)
    if (type && h.credits >= 2400 && !my.some((r) => tag(r.type, 'engineer')))
      f.plan(f.find('infantry', 'engineer'))
    return false
  }
  assigned.add(boat.id)
  if (!ready(boat)) return false
  if (boat.combat?.passengers) {
    if (boat.own!.status?.mission?.kind === 'unload') return false
    if (distance(boat, shore) <= 2 && connected('foot', boat, shore) && exitOpen(f, boat))
      f.issue(boat, 'order:unload')
    else {
      const via = passage(f, f.units[boat.type]!.movement)(boat, shore, boat)
      if (via) f.move(boat, via)
    }
    return false
  }
  // A distant crew may be on our landmass but an entire front away.
  // Check the boarding walk too, before reserving the only local engineer.
  const docked = connected('foot', boat, f.home) && f.near(boat)
  const walk = passage(f, 'foot', 'engineer')
  const boarding = (r: Row) => {
    const mission = r.own!.status?.mission
    return mission?.kind === 'enter' && mission.target === boat.id
  }
  const candidates = engineers
    .filter((r) => boarding(r) || (f.near(r) && f.idle(r) && connected('foot', r, f.home)))
    .sort((a, b) => Number(boarding(b)) - Number(boarding(a)) || distance(a, boat) - distance(b, boat))
  const agent = candidates.find((r) => (docked ? walk(r, boat, r) === boat : !boarding(r)))
  for (const r of candidates) if (boarding(r) && r !== agent) f.issue(r, 'order:stop')
  if (agent) assigned.add(agent.id)
  else if (!candidates.length && !f.threats.length && h.credits > 500)
    f.plan(f.find('infantry', 'engineer'))
  if (!docked || (!agent && candidates.length)) returnHome(f, boat)
  else if (agent && f.idle(agent)) f.issue(agent, 'order:enter', { target: boat.id })
  return false
}

function returnHome(f: Front, boat: Row) {
  const route = passage(f, f.units[boat.type]!.movement)
  const landing = passage(f, 'foot')
  let cells = [...ring(f.home, 1, 1, 6)]
  // Land behind the base when a column is approaching from the front.
  if (f.threats.length) {
    const safe = cells.map((p) => ({ p, d: Math.min(...f.threats.map((r) => distance(r, p))) }))
    cells = safe.sort((a, b) => b.d - a.d).map((c) => c.p)
  }
  for (const p of cells) {
    if (!f.connected('foot', p, f.home) || f.blocked().has(p.y * f.b.width + p.x)) continue
    if (boat.combat?.passengers && (!landing(p, p) || !exitOpen(f, p))) continue
    const via = route(boat, p, boat)
    if (!via) continue
    if (!distance(boat, via) && !f.idle(boat)) f.issue(boat, 'order:stop')
    else f.move(boat, via)
    return
  }
  if (!f.idle(boat)) f.issue(boat, 'order:stop')
}

// Do not disembark in front of a pursuer. A returning helicopter must
// cancel an outbound move before the engine accepts a landing in place.
export function regroup(f: Front, r: Row) {
  if (
    distance(r, f.home) > 10 ** 2 ||
    !f.connected('foot', r, f.home) ||
    f.threats.some((e) => distance(r, e) < 13 ** 2) ||
    !passage(f, 'foot')(r, r) ||
    !exitOpen(f, r)
  ) {
    returnHome(f, r)
    return false
  }
  const order = r.own!.order
  if (order.kind !== 'idle') {
    // Above a roof or a parked unit the engine steers toward a nearby
    // landing pad. Stopping on every decision resets that approach.
    if (
      order.kind === 'move' &&
      f.units[r.type]!.movement === 'air' &&
      !r.combat?.parked &&
      Math.max(Math.abs(r.x - order.destination.x), Math.abs(r.y - order.destination.y)) <= 3 &&
      f.parkedTraffic(r).has(r.y * f.b.width + r.x) &&
      f.connected('foot', order.destination, f.home)
    )
      return false
    f.issue(r, 'order:stop')
    return false
  }
  return true
}

// A lost destination or late boarding must not leave a full transport
// following a stale order across enemy territory. Keep repair IFVs intact.
export function recallTransports(f: Front) {
  for (const r of f.my) {
    const passenger = r.own?.status?.firstPassenger
    if (
      !passenger ||
      !f.tag(r.type, 'transport') ||
      f.tag(r.type, 'open') ||
      f.assigned.has(r.id) ||
      !f.ready(r) ||
      !(
        passenger === 'tany' ||
        passenger === 'terror' ||
        (f.tag(passenger, 'engineer') && !f.tag(r.type, 'ifv'))
      )
    )
      continue
    f.assigned.add(r.id)
    if (r.own!.status?.mission?.kind === 'unload') continue
    if (regroup(f, r)) f.issue(r, 'order:unload')
  }
}
