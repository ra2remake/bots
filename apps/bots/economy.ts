import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'
import { mayHire, trucks } from './mining.js'
import { servesReserve } from './ore.js'

export function economy(f: Front) {
  const { h, home, miners, factories } = f
  // A sale runs construction in reverse. The released power is real
  // but there is no third truck about to spawn from the departing dock.
  const refineries = f.refineries.filter((r) => f.truckDepot(r.type) && !r.combat?.construction?.reverse)
  const workers = trucks(f)
  const stock = h.credits
  const spare = h.supply - h.demand
  const fields =
    mayHire(f) &&
    (h.fields.length > 0 || f.b.minerals.some((p) => distance(home, p) < 25 ** 2 && !f.visible(p)))
  return { refineries, miners, workers, factories, stock, spare, fields }
}

type Economy = ReturnType<typeof economy>

// A satellite can reveal an entire continent of ore. Only count resources
// that can actually feed a local drop-off, and stop at a modest threshold.
export function abundantOre(f: Front, depots: Row[], minimum = 80) {
  let amount = 0
  for (const p of f.h.fields) {
    if (!depots.some((r) => distance(r, p) <= 22 ** 2 && f.connected('track', r, p))) continue
    amount += p.amount * (p.kind === 'gem' ? 2 : 1)
    if (amount >= minimum) return true
  }
  return false
}

// Only the original, public ore coordinates are fixed. Do not retain
// visibility, depletion or a depot's assignment between decisions.
const nearby = new WeakMap<Front['b'], Map<number, Point[]>>()
function originalFields(b: Front['b'], at: Point) {
  if (b.minerals.length < 128) return b.minerals
  let index = nearby.get(b)
  if (!index) nearby.set(b, (index = new Map()))
  const key = at.y * b.width + at.x
  let fields = index.get(key)
  if (!fields) {
    fields = b.minerals.filter((p) => distance(at, p) <= 14 ** 2)
    if (index.size >= 256) index.clear()
    index.set(key, fields)
  }
  return fields
}

// A remote refinery is the sole unloading point for its own field.
// Unknown starting patches count until a scout verifies they are empty.
function separateField(f: Front, r: Row, depots: Row[]) {
  const at = f.center(r)
  const others = depots.filter((p) => p !== r).map(f.center)
  if (!others.length) return false
  if (servesReserve(f, r, depots)) return true
  if (others.some((p) => distance(p, at) < 10 ** 2)) return false
  const serves = (p: Point) => {
    const d = distance(at, p)
    if (d > 14 ** 2) return false
    const limit = Math.sqrt(d) + 4
    for (const q of others) if (Math.sqrt(distance(p, q)) <= limit) return false
    return true
  }
  // On satellite maps the authorized list can contain thousands of
  // deposits. Most lie entirely outside this refinery's service area.
  const fields = f.h.fields
  for (let i = 0; i < fields.length; i++) {
    const p = fields[i]!
    if (Math.abs(p.y - at.y) <= 14 && Math.abs(p.x - at.x) <= 14 && serves(p)) return true
  }
  return (
    (f.ore && f.b.oreVents?.some((p) => serves(p))) ||
    originalFields(f.b, at).some((p) => serves(p) && !f.visible(p)) ||
    f.my.some(
      (u) =>
        u.own?.status?.mission?.kind === 'gather' &&
        f.tag(u.type, 'miner') &&
        u.own.status.mission.target &&
        serves(u.own.status.mission.target),
    )
  )
}

// One derrick pays eight credits per hundred ticks. If our ore is
// exhausted, reclaim stranded payments and fund a capture or a cheap army.
export function oilRecovery(f: Front) {
  const { h, my, products, tag, home } = f
  if (!h.fundsPerPeriod || h.credits >= 1500 || h.fundsPerPeriod > 12) return false
  if (f.ore?.target && !f.ore.explore && f.mines.length) return false
  const anchors = [home, ...my.filter((r) => products[r.type]!.anchor).map(f.center)]
  const useful = (p: { x: number; y: number }) =>
    anchors.some((a) => distance(a, p) <= 30 ** 2 && f.connected('track', a, p))
  if (h.fields.some(useful) || f.b.minerals.some((p) => !f.visible(p) && useful(p))) return false
  const oil = f.b.sites.some(
    (p) =>
      products[p.type]!.income &&
      f.connected('foot', home, p) &&
      (!f.visible(p) || f.rows.some((r) => !r.owner && r.x === p.x && r.y === p.y)),
  )
  const costOf = (id: string) => h.prices[id] ?? f.units[id]!.cost
  const cheapest = f.choices
    .filter((id) => products[id]!.group === 'infantry' && tag(id, 'basic'))
    .sort((a, b) => costOf(a) - costOf(b))[0]
  const buy =
    (oil && !f.count('engineer') ? f.find('infantry', 'engineer') : undefined) ??
    cheapest ??
    f.find('structure', 'barracks') ??
    f.find('vehicle', 'tank') ??
    (!f.has('power') ? f.find('structure', 'power') : undefined)
  let cash = h.credits
  for (const [lane, jobs] of Object.entries(h.queues)) {
    const job = jobs[0]
    if (!job || job.work >= products[job.type]!.time * 1000 || job.type === buy) continue
    if (
      tag(job.type, 'refinery') ||
      tag(job.type, 'miner') ||
      costOf(job.type) - job.paid > h.credits + 6 * h.fundsPerPeriod
    ) {
      f.send('build:cancel', { lane })
      cash += job.paid
    }
  }
  if (!buy) return true
  const lane = products[buy]!.group
  if (lane === 'civilian') return true
  const cost = costOf(buy)
  if (cash < cost && !h.queues[lane].length) {
    const idle = my.find(
      (r) =>
        f.truckDepot(r.type) &&
        products[r.type]!.sellable &&
        !r.combat?.construction &&
        !separateField(
          f,
          r,
          my.filter((u) => f.truckDepot(u.type)),
        ) &&
        !my.some((u) => tag(u.type, 'miner') && u.own?.status?.cargo),
    )
    if (idle) f.issue(idle, 'order:sell')
  }
  f.plan(buy)
  return true
}
// After the last derrick or a prolonged halt in deliveries, pool stranded
// payments. Keep the orders nearest completion and reserve their remaining
// costs before accepting plans from other lanes. A satellite may still
// reveal ore on the far side of the map, out of reach of every truck.
export function remainingBudget(f: Front, oil: boolean) {
  const { h, queue, products } = f
  if (h.fundsPerPeriod || (oil && !h.passiveIncome)) return
  if (!oil) {
    // A replacement already planned for a busy line has its own refund
    // (for example, a flak track under bomber attack).
    if (
      h.credits >= 1500 ||
      f.miners.some((r) => r.own?.status?.cargo || r.combat?.moving) ||
      [...queue.keys()].some((lane) => h.queues[lane].length)
    )
      return
    const sites = [f.home, ...f.refineries, ...f.miners]
    if (h.fields.some((p) => sites.some((r) => distance(p, r) <= 36 ** 2))) return
  }
  const jobs = Object.entries(h.queues).flatMap(([lane, items]) => {
    const job = items[0]
    if (!job || job.work >= products[job.type]!.time * 1000 || job.paused) return []
    return [{ lane, cost: job.cost, due: job.cost - job.paid, paid: job.paid }]
  })
  let cash = h.credits + jobs.reduce((sum, job) => sum + job.paid, 0)
  for (const job of jobs.sort((a, b) => a.due - b.due)) {
    if (job.cost <= cash) cash -= job.cost
    else f.send('build:cancel', { lane: job.lane })
  }
  for (const [lane, type] of queue) {
    const cost = h.prices[type] ?? f.units[type]!.cost
    if (cost <= cash) cash -= cost
    else queue.delete(lane)
  }
  const basic = f.find('infantry', 'basic')
  if (basic && (h.prices[basic] ?? f.units[basic]!.cost) <= cash) f.plan(basic)
}

// Selling a bonus refinery before the rollout loses the miner. Only retire
// surplus capacity after observing the extra vehicle and keep the best depot.
export function recycle(f: Front, e: Economy) {
  if (
    e.refineries.length < 2 ||
    e.refineries.some((r) => r.combat?.construction || r.own?.status?.bonusPending) ||
    (e.miners.length < 2 && e.refineries.some((r) => r.own?.status?.bonusPending === undefined)) ||
    f.threats.length
  )
    return
  // Conventional trucks drive onto the ramp and turn before unloading.
  // With five trucks a second bay pays for its lost sale proceeds if
  // there is still a load of ore per truck and power for both depots.
  const busy =
    e.miners.length === 5 &&
    !f.h.low &&
    e.miners.every((u) => !f.tag(u.type, 'chrono')) &&
    abundantOre(f, e.refineries, 200)
  const keep = busy || e.miners.length >= 6 ? 2 : 1
  if (e.refineries.length <= keep) return
  const cost = (r: Row) => {
    const center = f.center(r)
    let best = Infinity
    for (const p of f.h.fields) best = Math.min(best, distance(center, p))
    // Do not close the sheltered depot and send every truck to a siege line.
    const threatened = f.armedEnemies.some((t) => distance(center, t) < 20 ** 2)
    return best + (threatened ? 100 : 0)
  }
  const surplus = e.refineries
    .filter(
      (r) =>
        f.products[r.type]!.bonus &&
        f.products[r.type]!.sellable &&
        !separateField(f, r, e.refineries) &&
        !f.my.some((u) => {
          const m = u.own?.status?.mission
          return m?.kind === 'gather' && m.returning && m.depot === r.id
        }) &&
        !Object.values(f.h.queues).some((jobs) =>
          jobs.some((job) => f.products[job.type]!.requires.flat().includes(r.type)),
        ),
    )
    .sort((a, b) => cost(b) - cost(a) || b.id - a.id)[0]
  if (surplus) f.issue(surplus, 'order:sell')
  return surplus
}

// Pick one sale at a time. The next decision sees the actual refund, the
// updated prerequisites and any costs returned by a cancelled production job.
export function emergencySale(f: Front, extractor: string | undefined, noTrucks: boolean, cash: number) {
  const { b, h, my, tag, products, units } = f
  const depots = my.filter((r) => f.truckDepot(r.type))
  const spare = noTrucks && depots.length > 1
  if (h.fundsPerPeriod > 12 && !spare) return
  const sale = (r: Row) =>
    r.own?.status?.saleValue ??
    Math.floor((units[r.type]!.cost * r.hp * (b.refund ?? 50)) / (r.maxHp * 100))
  const selling = (r: Row) => products[r.type]!.sellable && !r.combat?.construction && sale(r) > 0
  // The last refinery unlocks a cheaper truck. Only exchange it for a new
  // refinery if that includes a miner and the total proceeds cover it.
  const last =
    noTrucks &&
    depots.length === 1 &&
    extractor &&
    products[extractor]!.bonus &&
    selling(depots[0]!) &&
    products[depots[0]!.type]!.bonus
      ? depots[0]
      : undefined
  const rebuild = extractor ? (h.prices[extractor] ?? units[extractor]!.cost) : Infinity
  const factory = (r: Row) => products[r.type]!.producers.includes('vehicle')
  const factories = my.filter(factory)
  const candidates = my.filter((r) => {
    const d = products[r.type]!
    if (!selling(r) || tag(r.type, 'yard') || tag(r.type, 'slave-mine') || d.income) return false
    if (tag(r.type, 'refinery') && separateField(f, r, depots)) return false
    if (tag(r.type, 'refinery') && !(spare && d.bonus) && !(r === last && cash + sale(r) >= rebuild))
      return false
    if (factory(r) && factories.length === 1) return false
    return !d.provides.includes('power') || h.supply > d.power
  })
  const priority = (r: Row) => {
    if (tag(r.type, 'refinery')) return 0
    if (products[r.type]!.group === 'defense') return 1
    return f.provides(r.type, 'tech') ? 2 : 3
  }
  let asset = candidates.sort((a, b) => priority(a) - priority(b) || sale(b) - sale(a))[0]
  // The last depot is a prerequisite for the truck already on the line.
  // A cheaper guard can close a small shortfall without restarting the build.
  const truck = h.queues.vehicle[0]
  if (last && asset === last && truck?.paid && tag(truck.type, 'miner')) {
    const gap = (h.prices[truck.type] ?? units[truck.type]!.cost) - cash
    const guard = candidates
      .filter(
        (r) =>
          products[r.type]!.group === 'defense' &&
          (tag(r.type, 'guard') || tag(r.type, 'antiair')) &&
          sale(r) >= gap &&
          sale(r) < sale(last),
      )
      .sort((a, b) => sale(a) - sale(b))[0]
    if (guard) asset = guard
  }
  if (!asset && last && !h.fundsPerPeriod)
    asset = factories.find((r) => selling(r) && cash + sale(r) + sale(last) >= rebuild)
  // With no unloading dock even a full truck cannot finance the replacement.
  // Trade the last factory only if this one sale restores a working ore line.
  if (
    !asset &&
    !depots.length &&
    !h.fundsPerPeriod &&
    extractor &&
    f.truckDepot(extractor) &&
    (!noTrucks || products[extractor]!.bonus) &&
    (h.fields.length || my.some((r) => tag(r.type, 'miner') && r.own?.status?.cargo)) &&
    cash < rebuild
  )
    asset = factories.find((r) => selling(r) && cash + sale(r) >= rebuild)
  return asset ? { asset, replan: asset === last || factory(asset) } : undefined
}
