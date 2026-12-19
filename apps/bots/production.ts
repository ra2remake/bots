import { building, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'

export function economy(f: Front) {
  const { h, my, products, tag, provides, home } = f
  const refineries = my.filter((r) => tag(r.type, 'refinery'))
  const mines = refineries.filter((r) => tag(r.type, 'slave-mine'))
  const miners = my.filter(
    (r) => tag(r.type, 'miner') && !tag(r.type, 'worker') && !building(products[r.type]!),
  )
  const pending = refineries.filter((r) => r.combat?.construction && products[r.type]!.bonus).length
  const workers = miners.length + mines.length + pending
  const factories = my.filter((r) => provides(r.type, 'factory')).length
  const stock = h.credits
  const spare = h.supply - h.demand
  const fields =
    h.fields.length > 0 || f.b.minerals.some((p) => distance(home, p) < 25 ** 2 && !f.visible(p))
  return { refineries, miners, workers, factories, stock, spare, fields }
}

type Economy = ReturnType<typeof economy>
export type Requests = { infantry?: string; vehicle?: string }
const incomeGoal = { classic: 3, vanguard: 3, marshal: 5, adaptive: 4 }

// Selling a bonus refinery before the rollout loses the miner. Only retire
// surplus capacity after observing the extra vehicle and keep the best depot.
function recycle(f: Front, e: Economy) {
  if (
    e.refineries.length < 2 ||
    e.miners.length < e.refineries.length ||
    e.refineries.some((r) => r.combat?.construction) ||
    f.threats.length ||
    e.stock > 4500
  )
    return
  const keep = e.miners.length >= 4 ? 2 : 1
  if (e.refineries.length <= keep) return
  const cost = (r: Row) => {
    const center = f.center(r)
    let best = Infinity
    for (const p of f.h.fields) best = Math.min(best, distance(center, p))
    // Do not close the sheltered depot and send every truck to a siege line.
    const threatened = f.enemies.some((t) => f.armed(t) && distance(center, t) < 20 ** 2)
    return best + (threatened ? 100 : 0)
  }
  const surplus = e.refineries
    .filter((r) => f.products[r.type]!.bonus && f.products[r.type]!.sellable)
    .sort((a, b) => cost(b) - cost(a) || b.id - a.id)[0]
  if (surplus) f.issue(surplus, 'order:sell')
}

function coastal(f: Front) {
  const { my, b, products } = f
  return my.some(
    (r) =>
      products[r.type]!.anchor &&
      [...ring(r, products[r.type]!.width, products[r.type]!.height, 5)].some((p) => {
        const tile = b.tiles[p.y]?.[p.x]
        return tile && b.terrain[tile]!.marine
      }),
  )
}

export function produce(f: Front, yr: boolean, oil: boolean, air: boolean, request: Requests) {
  const {
    tag,
    has,
    find,
    choices,
    plan,
    h,
    units,
    products,
    tick,
    my,
    count,
    threats,
    force,
    armor,
    land,
    close,
    style,
  } = f
  const e = economy(f)
  const { workers, factories, stock, spare, fields } = e
  const allies = h.faction === 'allies',
    soviet = h.faction === 'soviet',
    yuri = h.faction === 'yuri'
  const rich = stock >= 5500
  const danger = threats.length > 0
  const rush = threats.filter((r) => products[r.type]!.group === 'infantry').length
  const numbers = (id: string | undefined) => my.filter((r) => r.type === id).length
  const tech = has('tech'),
    radar = has('radar')
  const needPower = (id: string | undefined) => !!id && spare + products[id]!.power < 0
  const power = choices
    .filter((id) => products[id]!.group === 'structure' && products[id]!.power > 0)
    .sort((a, b) => products[b]!.power - products[a]!.power)[0]
  const refinery = find('structure', 'proc'),
    factory = find('structure', 'factory')
  const naval = choices.find((id) => products[id]!.producers.includes('naval'))
  const income = workers > 0 || h.fundsPerPeriod > 0
  const buildingIncome = !!h.queues.structure.some((j) => f.provides(j.type, 'proc'))
  const expand =
    fields &&
    !oil &&
    (!danger || (workers < 2 && (rush >= 3 || soviet))) &&
    workers < incomeGoal[style] &&
    stock >= (workers < 2 ? 1000 : workers < 3 ? 1350 : 2300)
  const superweapon = (kind: string) =>
    choices.find((id) => tag(id, 'superweapon') && products[id]!.special === kind)
  const support = superweapon(soviet ? 'shield' : 'teleport')
  const strike = superweapon(soviet ? 'strike' : allies ? 'storm' : 'control')
  const safe = !danger && !h.low && income && (force.length >= 5 || !land)
  const wantSupport = support && safe && stock >= 2700 && (soviet || armor.length >= 2)
  const wantStrike = strike && safe && stock >= 6500 && !wantSupport
  const satellite =
    allies && tech && safe && !h.satellite && !count('satellite') && stock > 4500
      ? find('defense', 'satellite')
      : undefined
  const navalBase = my.some((r) => products[r.type]!.producers.includes('naval'))
  const wantShips =
    naval &&
    !navalBase &&
    (!land || (tech && rich && f.enemies.some((r) => products[r.type]!.marine))) &&
    coastal(f)
  const fastTech = yr || !land || yuri || (allies && stock > 3600) || tick >= 22000
  const advanced = fastTech && (workers >= 2 || oil || rich || !land)
  const ready =
    stock > 1300 || (!land && stock > 600) || (soviet && rush >= 3 && workers >= 2 && stock > 800)
  const basic = find('infantry', 'basic'),
    barracks = find('structure', 'barracks')
  const screen = find('vehicle', 'antiair'),
    tank = find('vehicle', 'tank'),
    siege = find('vehicle', 'artillery')
  const bunker = choices.find((id) => products[id]!.group === 'defense' && tag(id, 'open'))
  const cheap = choices
    .filter((id) => products[id]!.group === 'defense' && tag(id, 'guard'))
    .sort((a, b) => units[a]!.cost - units[b]!.cost)[0]
  const aa = find('defense', 'antiair')
  const guards = my.filter(
    (r) =>
      products[r.type]!.group === 'defense' &&
      (tag(r.type, 'guard') || tag(r.type, 'open') || tag(r.type, 'tether') || r.type === 'gtgcan'),
  )
  // A deployed GI group out-ranges conscripts. Prepare a second line
  // while the approach is still visible to scouts, before the first losses.
  const mass =
    soviet &&
    f.enemies.filter(
      (r) => tag(r.type, 'basic') && products[r.type]!.alternate && distance(r, f.home) < 45 ** 2,
    ).length >= 4
  const shelter =
    bunker && numbers(bunker) < (mass ? 2 : 1) && (!yuri || !!armor.length) ? bunker : undefined
  const guard = shelter ?? cheap
  const airCover = my.filter(
    (r) => products[r.type]!.group === 'defense' && tag(r.type, 'antiair'),
  ).length
  if (!oil && !yuri) recycle(f, e)
  // Each lane gets at most one purchase. The economy must come online
  // before ancillary production can consume the last construction funds.
  if (!has('power') || (h.low && h.blackout <= tick)) plan(power)
  if (!has('barracks') && (oil || land) && stock >= 3200) plan(barracks)
  if (!oil && !has('proc')) plan(refinery)
  if (!has('barracks')) plan(barracks)
  if (!factories) plan(factory)
  if (factories && income) {
    let next: string | undefined
    if (expand && (workers < 2 || (land && workers < 3 && stock > 1350))) next = refinery
    else if (wantShips && !land && ready) next = naval
    else if ((advanced || (soviet && rush >= 3)) && ready && !radar) next = find('structure', 'radar')
    else if (advanced && ready && radar && !tech) next = find('structure', 'tech')
    else if (expand) next = refinery
    else if (
      land &&
      !danger &&
      stock >= (factories === 1 ? 4500 : 8000) &&
      factories < (style === 'marshal' ? 4 : 3)
    )
      next = factory
    else if (wantShips) next = naval
    else if (tech && rich && !danger && !has('purifier') && !has('discount'))
      next = find('structure', allies ? 'purifier' : 'discount')
    const demand = wantSupport ? support : wantStrike ? strike : air && airCover < 2 ? aa : satellite
    if (needPower(next) || needPower(demand)) plan(power)
    plan(next)
  }
  if (!income && !oil && stock < 3000 && !danger) return
  if (oil && !income && stock < 1200 && !danger) return
  if (air && airCover < 2 && stock >= 700 && !needPower(aa)) plan(aa)
  if (land && has('barracks') && guard && (danger || stock > 1500) && !needPower(guard)) {
    const goal = danger && stock < 1000 ? 2 : mass ? 4 : danger ? 3 : yr && style !== 'vanguard' ? 2 : 1
    if (guards.length < goal) plan(guard)
    else if (tech && safe && stock > 3000 && guards.length < 4) {
      const tower =
        choices.find((id) => id === 'gtgcan' && !numbers(id)) ??
        choices.find((id) => products[id]!.group === 'defense' && (tag(id, 'prism') || tag(id, 'tether')))
      if (!needPower(tower)) plan(tower)
    }
  }
  if (wantSupport && !needPower(support)) plan(support)
  if (wantStrike && !needPower(strike)) plan(strike)
  if (satellite && !needPower(satellite)) plan(satellite)
  if (stock < 150 && !danger) return
  const troops = count('basic')
  const push = soviet && !yr && close
  const goal = soviet ? (push ? 17 : yr ? 6 : 7) : allies ? (yr ? 5 : 7) : 6
  if (soviet && (rush >= 2 || mass) && numbers('flakt') < 4 && choices.includes('flakt')) plan('flakt')
  if (danger && troops < 3) plan(basic)
  if (air && count('antiair') < 3) plan(find('infantry', 'antiair'))
  if (
    land &&
    troops < (danger ? goal + 1 : goal) &&
    ((danger && troops < 4) || stock > (factories ? 1800 : 3700))
  )
    plan(basic)
  if (!danger && stock > 800) plan(request.infantry)
  if ((stock >= 1300 || danger) && land) {
    if (allies && yr && count('sentry') < 2 + 3 * count('open')) plan(find('infantry', 'sentry'))
    if (allies && rush >= 3 && numbers('snipe') < 2 && choices.includes('snipe')) plan('snipe')
    if (soviet && numbers('deso') < 1 && choices.includes('deso')) plan('deso')
    if (yuri) {
      if (count('tether') < 2) plan(find('infantry', 'tether'))
      if (count('mutant') < (tech ? 4 : 2)) plan(find('infantry', 'mutant'))
      if (radar && numbers('virus') < 1 && choices.includes('virus')) plan('virus')
    }
  }
  if (!factories || !income) return
  if (
    !oil &&
    fields &&
    workers < 2 &&
    !buildingIncome &&
    f.queue.get('structure') !== refinery &&
    (!danger || armor.length >= 2) &&
    (stock > 900 || (workers === 1 && armor.length >= 1 && h.harvested >= 1200))
  )
    plan(find('vehicle', 'miner'))
  // Get a screen against approaching infantry, but do not keep replacing
  // a lost flak track ahead of every Rhino.
  if (
    (air && count('antiair') < 4) ||
    (soviet && (rush >= 4 || mass) && !numbers(screen) && (tick < 10000 || numbers(tank) >= 2))
  )
    plan(screen)
  if (!danger && stock > 800) plan(request.vehicle)
  const bomber = find('vehicle', 'bomber')
  if (land && armor.length < 24) {
    if (yuri) {
      if (tech && count('bomber') < Math.max(3, 2 * count('magnet'))) plan(bomber)
      if (count('magnet') < Math.max(1, Math.floor(armor.length / 3))) plan(siege)
      if (numbers(screen) < 2) plan(screen)
      if (tech && count('magnet') < 6) plan(siege)
    }
    if (allies && tech) {
      const fortress = choices.find((id) => products[id]!.group === 'vehicle' && tag(id, 'open'))
      if (
        yr &&
        troops + count('sentry') >= 3 &&
        numbers(fortress) < Math.max(1, Math.floor(armor.length / 4))
      )
        plan(fortress)
      if (count('artillery') < Math.max(2, Math.ceil(armor.length / 3))) plan(siege)
    }
    if (soviet && tech && armor.length >= 3 && !danger && stock > 1500 && !count('bomber')) plan(bomber)
    const besieged = threats.some((r) => tag(r.type, 'artillery'))
    if (
      soviet &&
      radar &&
      (armor.length >= 3 || ((besieged || mass) && armor.length)) &&
      count('artillery') < 1 &&
      (tech || yr || rush >= 3 || besieged)
    )
      plan(siege)
    if (soviet && armor.length >= 5 && stock > 2500 && !count('suicide')) plan(find('vehicle', 'suicide'))
    plan(tank)
  } else if (!land && count('bomber') < 8) plan(bomber)
  if (
    allies &&
    radar &&
    (stock > 2200 || !land) &&
    f.force.filter((r) => units[r.type]!.movement === 'air').length < (land ? 2 : 8)
  )
    plan(
      choices.find(
        (id) =>
          products[id]!.group === 'infantry' &&
          units[id]!.movement === 'air' &&
          units[id]!.weapons.length > 0,
      ),
    )
  if (h.pads && h.aircraft < h.pads && (stock >= 3500 || (!land && stock > 1200)))
    plan(choices.find((id) => products[id]!.group === 'aircraft' && units[id]!.weapons.length > 0))
  if (navalBase && stock > (land ? 2500 : 650)) {
    const ships = my.filter((r) => products[r.type]!.group === 'naval')
    if (ships.length < 8) {
      const escort = allies ? 'dest' : 'sub'
      if (ships.length && !ships.some((r) => tag(r.type, 'artillery'))) plan(find('naval', 'artillery'))
      if (allies && ships.length >= 2 && !count('dolphin')) plan(find('naval', 'dolphin'))
      if (allies && !numbers('aegis') && ships.length >= 3 && choices.includes('aegis')) plan('aegis')
      if (choices.includes(escort) && numbers(escort) < 2) plan(escort)
      if (allies && !count('dolphin')) plan(find('naval', 'dolphin'))
      plan(find('naval', 'artillery'))
    }
  }
}
