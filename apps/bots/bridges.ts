import { ring, type Point, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, outlet, type Front } from './front.js'
import type { passage } from './routes.js'

const localRepairSteps = 32

// Keep the path to a broken crossing available during both placement
// and traffic control. A new building can close it after the crew starts.
const routes = new WeakMap<Front, Set<number>>()
export function repairLane(f: Front) {
  const saved = routes.get(f)
  if (saved) return saved
  const clear = new Set<number>()
  routes.set(f, clear)
  const huts = f.damagedHuts
  for (const crew of [...f.my, ...f.teammates]) {
    if (!f.tag(crew.type, 'engineer') || !f.near(crew)) continue
    const hut = huts
      .filter((h) => distance(crew, h) <= 20 ** 2 && f.connected('foot', crew, h))
      .sort((a, b) => distance(a, crew) - distance(b, crew))[0]
    if (!hut) continue
    const walk = f.roads.path(crew, hut, 1.5, f.foundations())
    if (walk && walk.length <= localRepairSteps) for (const p of walk) clear.add(p.y * f.b.width + p.x)
  }
  return clear
}

// An old enclosure can leave a perfectly idle engineer in a pocket.
// Check the exact hole before opening a single friendly wall section.
function bridgeGate(f: Front, crew: Row, goal: Point) {
  if (f.tick % 90 || f.reserved.size || f.armor.length < 3 || distance(crew, goal) > 24 ** 2) return
  const area = f.roads.zones(f.units[crew.type]!.movement).at
  const start = area(crew),
    end = area(goal)
  if (!start || !end || start === end) return
  for (const wall of f.my) {
    if (
      !f.tag(wall.type, 'wall') ||
      !f.products[wall.type]!.sellable ||
      !f.ready(wall) ||
      f.assigned.has(wall.id)
    )
      continue
    const sides = [...ring(wall)].map((p) => area(p))
    if (!sides.includes(start) || !sides.includes(end)) continue
    const open = f.roads.vehicleObstacles().copy()
    open.delete(wall.y * f.b.width + wall.x)
    if (f.roads.path(crew, goal, 0, open)) return wall
  }
  return undefined
}

// On the way to a rival, the repair hut on our bank can be much
// farther away than a home bridge. Only send a crew if the other bank
// opens a new route towards a known target or an unexplored start.
function offensiveBridge(f: Front, group: number) {
  if (f.armor.length < 3) return false
  return f.b.repairHuts.some(
    (h) =>
      h.group === group &&
      !f.connected('foot', f.home, h) &&
      (f.enemies.some((r) => f.profile[r.type]!.asset && distance(h, r) <= 36 ** 2) ||
        f.starts.some((p) => !f.visible(p) && distance(h, p) <= 36 ** 2)),
  )
}

// After the last ore is gone a partially paid ship or tank may never
// finish. Release its deposit only to reopen a road for a stranded force,
// and only if it will pay for the whole crew without another delivery.
export function repairBudget(f: Front, crew: string) {
  const { h } = f
  if (
    f.land ||
    !h.harvested ||
    h.fields.length ||
    h.fundsPerPeriod ||
    f.armor.length < 3 ||
    f.miners.some((r) => r.own?.status?.cargo) ||
    f.count('engineer')
  )
    return
  const job = h.queues.infantry[0]
  if (job) return job.type === crew ? 'training' : undefined
  const cost = h.prices[crew] ?? f.units[crew]!.cost
  if (h.credits >= cost) return 'cash'
  for (const lane of ['naval', 'vehicle'] as const) {
    const order = h.queues[lane][0]
    if (
      !order?.stuck ||
      order.paused ||
      f.tag(order.type, 'miner') ||
      h.credits + order.paid >= order.cost
    )
      continue
    const gap = cost - h.credits - order.paid
    if (gap <= 0) return { lane }
    // In a depleted stalemate one duplicate turret can make up the
    // shortfall. Require a nearby replacement, no fighting at home and
    // no second queue that could swallow the crew's pay.
    if (f.tick < 27000 || f.threats.length || Object.values(h.queues).flat().length !== 1) continue
    const guards = f.my.filter(
      (r) =>
        f.products[r.type]!.group === 'defense' &&
        f.tag(r.type, 'guard') &&
        f.ready(r) &&
        f.near(r) &&
        !f.assigned.has(r.id),
    )
    const value = (r: Row) => r.own?.status?.saleValue ?? 0
    const sell = guards
      .filter(
        (r) =>
          f.products[r.type]!.sellable &&
          value(r) >= gap &&
          value(r) <= cost &&
          guards.some((other) => other !== r && other.type === r.type && distance(r, other) <= 6 ** 2),
      )
      .sort((a, b) => value(a) - value(b))[0]
    if (sell) return { lane, sell }
  }
  return undefined
}

export function canDispatch(f: Front, available: boolean, funded: boolean) {
  const { products, home, h } = f
  const nearby = f.threats.filter(
    (r) => !r.combat?.missile && !products[r.type]!.marine && distance(home, r) < 14 ** 2,
  )
  if (nearby.length >= 2) return false
  if (available) return true
  // Funding a repair in instalments can free an entire stranded column.
  const affordable = h.credits >= 800 || (f.armor.length >= 3 && h.credits >= 150 && h.fundsPerPeriod > 0)
  return (
    (affordable || funded) &&
    f.count('yard') > 0 &&
    !f.my.some((r) => f.tag(r.type, 'engineer') && r.own!.status?.mission?.kind === 'exit')
  )
}

type Repair = {
  destination: Point
  contact: Row | undefined
  bridgeGroup: number
  engineer: Row | undefined
}

export function bridgeTask(
  f: Front,
  workers: Row[],
  foot: string,
  island: boolean,
  group: number | undefined,
  route: ReturnType<typeof passage> | undefined,
  offensiveOnly = false,
) {
  const search = (origin: Point) =>
    selectBridge(f, workers, foot, island, group, route, offensiveOnly, origin)
  const task = search(f.home)
  const primary = f.h.primary?.infantry
  if (
    task ||
    !route ||
    workers.length ||
    !island ||
    f.land ||
    f.h.queues.infantry.length ||
    !primary ||
    f.armor.filter((r) => f.near(r) && f.units[r.type]!.movement === 'track').length < 3
  )
    return task

  // A walled construction yard can be sealed off from its own barracks.
  // Before training a new crew for a stranded column, check the real
  // infantry exit. Keep the same threat and bridge eligibility checks.
  const barracks = f.my.find((r) => r.id === primary)
  if (!barracks || !f.ready(barracks)) return
  const door = outlet(barracks, f.products[barracks.type]!)
  if (
    !door ||
    !f.near(door) ||
    f.foundations().has(door.y * f.b.width + door.x) ||
    !f.connected(foot, f.home, door) ||
    f.roads.walk(f.home, door)
  )
    return
  const alternate = search(door)
  // Only pay for this extra crew on a local route. Distant crossings
  // often reopen before the new engineer can even reach the hut.
  const walk = alternate?.contact && f.roads.walk(door, alternate.destination)
  return walk && walk.length <= localRepairSteps ? alternate : undefined
}

function selectBridge(
  f: Front,
  workers: Row[],
  foot: string,
  island: boolean,
  group: number | undefined,
  route: ReturnType<typeof passage> | undefined,
  offensiveOnly: boolean,
  origin: Point,
) {
  const { b, rows, products } = f
  const key = (p: Point) => p.y * b.width + p.x
  let area: ((p: Point) => number) | undefined
  let traffic: ReturnType<Front['layout']> | undefined
  let gate: { wall: Row; worker: Row } | undefined
  let best = Infinity,
    task: Repair | undefined
  for (const hut of f.damagedHuts) {
    if (hut.group === undefined || (group !== undefined && group !== hut.group)) continue
    if (offensiveOnly && !offensiveBridge(f, hut.group)) continue
    const actual = rows.find((r) => r.x === hut.x && r.y === hut.y && r.type === hut.type)
    if (!actual && f.visible(hut)) continue
    const box = products[hut.type]!
    const reach = island ? Infinity : route && offensiveBridge(f, hut.group) ? 90 : 24
    // An empty team tests the anticipated route before reserving a crew.
    for (const worker of workers.length ? workers : [undefined]) {
      const from = worker ?? origin
      const gap = distance(from, hut)
      if (gap > (reach + Math.hypot(box.width, box.height)) ** 2) continue
      if (
        f.teammates.some(
          (r) =>
            f.tag(r.type, 'engineer') &&
            r.combat?.moving &&
            distance(r, hut) <= 7 ** 2 &&
            distance(r, hut) < gap &&
            distance(r.combat.moving, hut) < distance(r, hut),
        )
      )
        continue
      // Compare actual walks around buildings. A partly intact deck can
      // still be walkable in one file. Prefer repairing from this bank.
      const stalled = worker?.own?.status?.pathBlocked
      const order = worker?.own?.order
      let walk: Point[] | null | undefined,
        clear = 0,
        cost: number | undefined
      for (const at of ring(hut, box.width, box.height)) {
        const d = distance(at, from)
        if (d + (cost ?? 0) >= best || d > reach ** 2 || !f.connected(foot, from, at)) continue
        if (route && f.foundations().has(key(at))) continue
        const via = route ? route(from, at, worker) : at
        if (!via) continue
        if (worker && route) area ??= f.roads.zones(foot).at
        if (worker && area && (!area(at) || area(worker) !== area(at))) {
          if (!gate && !task) {
            const wall = bridgeGate(f, worker, at)
            if (wall) gate = { wall, worker }
          }
          continue
        }
        // Most distant huts have no safe entrance on this bank. Only
        // price the full walk once a candidate can actually use it.
        if (cost === undefined) {
          walk =
            worker &&
            route &&
            (stalled || workers.length > 1 || gap > 24 ** 2 || group !== undefined) &&
            f.connected(foot, worker, hut)
              ? f.roads.path(worker, hut, 1.5, f.foundations())
              : undefined
          const crossing = walk?.some((p) => b.bridges[key(p)]?.group === hut.group)
          // A crew behind a line of parked tanks can be closer on paper.
          // Prefer an engineer with room to start, including on a retry.
          if (walk && (workers.length > 1 || stalled)) {
            traffic ??= f.layout(f.rows, true)
            while (clear < 8 && clear < walk.length && !traffic.has(key(walk[clear]!))) clear++
          }
          const wait = walk && workers.length > 1 ? Math.max(0, Math.min(6, walk.length) - clear) : 0
          cost = walk ? (walk.length + (crossing ? 8 : 0) + wait * 2) ** 2 : 0
          if (d + cost >= best) continue
        }
        // A temporary obstruction near the far end can prevent any
        // progress out of the base. Finish one clear leg, then retry.
        let destination = via
        if (via === at && worker && route && walk && walk.length > 4) {
          const step =
            stalled && clear && clear < walk.length
              ? walk[clear - 1]
              : !stalled &&
                  group !== undefined &&
                  order?.kind === 'move' &&
                  walk.slice(0, 8).some((p) => !distance(p, order.destination))
                ? order.destination
                : undefined
          if (step && route(worker, step, worker) === step) destination = step
        }
        task = {
          destination,
          contact: destination === at ? actual : undefined,
          bridgeGroup: hut.group,
          engineer: worker,
        }
        best = d + cost
      }
    }
  }
  if (!task && gate) {
    f.issue(gate.wall, 'order:sell')
    f.assigned.add(gate.worker.id)
  }
  return task
}
