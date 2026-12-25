import { site, seaway, fortify } from './construction.js'
import { distance, type Front } from './front.js'
import { economy, recycle } from './economy.js'
export { economy } from './economy.js'

export type Requests = { infantry?: string; vehicle?: string }
const incomeGoal = { classic: 3, vanguard: 3, marshal: 5, adaptive: 4 }

// Count the original seats so the last two survivors of a melee do not
// switch to a slow economic opening after eliminating a neighbour.
function longApproach(f: Front) {
  return f.b.starts.length === 2 && f.starts.length === 1 && distance(f.starts[0]!, f.home) > 70 ** 2
}

// A YR base can hold its first line with a bunker or deployed infantry.
// Reserve the construction lane for the radar, its power and the lab. A
// stalled mine, a locked tech level or a real attack releases the reserve.
export function research(f: Front) {
  const { h, has, products } = f
  if (!has('factory') || !has('proc') || has('tech') || !f.count('yard') || f.threats.length >= 2)
    return false
  const radar = has('radar')
  const next = f.find('structure', radar ? 'tech' : 'radar')
  if (!next) return false
  const { workers, spare, stock, fields } = economy(f)
  if (!workers && !h.fundsPerPeriod) return false
  const pending = h.queues.structure[0]?.type
  // A bonus harvester can launch in parallel with the first Rhino.
  // With less than the radar, power and lab budget in hand, keep this
  // option before committing to the laboratory.
  if (
    !radar &&
    !pending &&
    fields &&
    h.faction === 'soviet' &&
    workers === 1 &&
    stock < 4200 &&
    f.find('structure', 'proc') &&
    stock >= 1200
  )
    return false
  const funded = stock >= (radar ? 500 : workers >= 2 ? 950 : 1500)
  if (
    !funded &&
    !(pending && (pending === next || pending === f.power)) &&
    !(radar && h.harvested && f.tick < 9000)
  )
    return false
  const type = spare + products[next]!.power < 0 ? f.power : next
  if (!type) return false
  f.plan(type)
  // Keep the structure lane on tech. Chrono miners carry a smaller load
  // and can start in parallel as soon as the airfield is underway.
  if (
    fields &&
    workers === 1 &&
    !f.threats.length &&
    pending === next &&
    (radar || h.faction === 'allies')
  )
    f.plan(f.find('vehicle', 'miner'))
  return true
}

export function industry(f: Front) {
  if (!f.has('tech') || f.h.credits < 900 || !f.has('power')) return
  const upgrade = f.choices.find((id) =>
    ['purifier', 'discount', 'cloner'].some((key) => f.provides(id, key) && !f.has(key)),
  )
  if (!upgrade) return
  const { workers, spare, fields } = economy(f)
  if (!workers && !f.h.fundsPerPeriod && f.h.credits < 3000) return
  if (
    fields &&
    f.find('vehicle', 'miner') &&
    f.h.credits < 6500 &&
    (workers < 3 || (f.armor.length < 4 && f.h.credits < 3000))
  )
    return
  if (spare + f.products[upgrade]!.power < 0) {
    f.plan(f.power)
  } else f.plan(upgrade)
}

export function produce(
  f: Front,
  yr: boolean,
  researching: boolean,
  oil: boolean,
  air: boolean,
  request: Requests,
  ferry: boolean,
  dockReady: (id: string) => boolean,
) {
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
  const bombardment = !!f.siegeFleet.length || f.enemies.some((r) => r.combat?.missile)
  const danger = threats.length > 0
  const rush = threats.filter((r) => products[r.type]!.group === 'infantry').length
  const numbers = (id: string | undefined) => (id === undefined ? 0 : (f.types.get(id) ?? 0))
  const tech = has('tech'),
    radar = has('radar')
  // A laboratory opens several expensive lanes at once. Bring the first
  // armoured group up to strength before buying a fleet and extra infantry.
  const mobilize = yr && tech && land && armor.length < 5 && tick < 15000 && stock < 5500
  const needPower = (id: string | undefined) => !!id && spare + products[id]!.power < 0
  const power = f.power
  const refinery = find('structure', 'proc'),
    factory = find('structure', 'factory')
  const naval = choices.find((id) => products[id]!.producers.includes('naval'))
  const orphaned = !f.count('yard')
  const income = workers > 0 || h.fundsPerPeriod > 0 || (stock >= 150 && orphaned)
  const buildingIncome = !!h.queues.structure.some((j) => f.provides(j.type, 'proc'))
  const growAllied = allies && yr && land
  const distantDuel = longApproach(f)
  const deferEmplacements = distantDuel && mobilize && !danger && !bombardment
  const miner = choices.find(
    (id) =>
      products[id]!.group === 'vehicle' &&
      tag(id, 'miner') &&
      (e.refineries.length || tag(id, 'slave-mine')),
  )
  const grow = yr && !oil && fields && factories && !danger && !bombardment && workers > 0 && workers < 3
  const catchUp = grow && tech && !buildingIncome && !h.low
  const expand =
    !researching &&
    fields &&
    !oil &&
    (!danger ||
      rich ||
      (workers < 2 && (rush >= 3 || soviet)) ||
      (growAllied && workers < 4 && threats.length <= 2)) &&
    workers < (growAllied ? 5 : rich ? Math.max(incomeGoal[style], 4) : incomeGoal[style]) &&
    stock >= (workers < 2 ? 1000 : growAllied && workers < 5 ? 1200 : workers < 3 ? 1350 : 2300)
  const cannon = choices.find((id) => id === 'gtgcan')
  const wantCannon =
    !deferEmplacements &&
    cannon &&
    stock >= (numbers(cannon) ? 3800 : danger ? 1800 : 2400) &&
    numbers(cannon) < (rich ? 3 : 2)
      ? cannon
      : undefined
  const superweapon = (kind: string) =>
    choices.find((id) => tag(id, 'superweapon') && products[id]!.special === kind)
  const support = superweapon(soviet ? 'shield' : yuri ? 'mutate' : 'teleport')
  const strike = superweapon(soviet ? 'strike' : allies ? 'storm' : 'control')
  const safe = !danger && !h.low && income && (force.length >= 5 || !land)
  const wantSupport = support && safe && stock >= 2700 && (soviet || (yuri ? rich : armor.length >= 2))
  const wantStrike = strike && safe && stock >= 6500 && !wantSupport
  const satellite =
    allies &&
    tech &&
    !h.satellite &&
    !count('satellite') &&
    stock >= 1800 &&
    !h.low &&
    f.info.visible.length < f.b.width * f.b.tiles.length * 0.7
      ? find('defense', 'satellite')
      : undefined
  const gap =
    allies && tech && rich && !danger && !h.low && !count('gap') ? find('defense', 'gap') : undefined
  const navalBase = my.some((r) => products[r.type]!.producers.includes('naval'))
  const wantShips =
    naval &&
    !navalBase &&
    !h.queues.structure.length &&
    (ferry ||
      !land ||
      (bombardment && stock >= 1000) ||
      (tech && !mobilize && stock >= (allies ? 1800 : 3200) && (rich || !danger))) &&
    dockReady(naval)
  const fastTech =
    yr || !land || yuri || (f.sides.size > 1 && rich) || (allies && stock > 3600) || tick >= 22000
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
      distance(r, f.home) < 15 ** 2 &&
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
    bunker &&
    !h.queues.defense.length &&
    numbers(bunker) < (mass ? 2 : 1) &&
    (!yuri || !!armor.length) &&
    (!soviet || !danger || site(f, bunker, true))
      ? bunker
      : undefined
  const guard = shelter ?? cheap
  const airCover = my.filter(
    (r) => products[r.type]!.group === 'defense' && tag(r.type, 'antiair'),
  ).length
  const heavy = f.enemies.some(
    (r) =>
      tag(r.type, 'bomber') ||
      (products[r.type]!.faction === 'soviet' && (f.provides(r.type, 'tech') || tag(r.type, 'yard'))),
  )
  const needAA =
    (air && airCover < (bombardment ? 4 : allies && heavy ? 5 : 2)) ||
    (allies && radar && stock >= 1200 && airCover < (tech && heavy ? 4 : 1))
  const prism = find('defense', 'prism')
  const wantPrism =
    !deferEmplacements && prism && !wantCannon && stock >= 1100 && numbers(prism) < (rich ? 3 : 2)
      ? prism
      : undefined
  if (!oil) recycle(f, e)
  // Each lane gets at most one purchase. The economy must come online
  // before ancillary production can consume the last construction funds.
  if (!has('power') || (h.low && h.blackout <= tick)) plan(power)
  if (!has('barracks') && (oil || land) && stock >= 3200) plan(barracks)
  if (!oil && !has('proc') && (fields || !h.fundsPerPeriod || stock >= 2000)) plan(refinery)
  if (!has('barracks')) plan(barracks)
  if (!factories) plan(factory)
  if (factories && income) {
    let next: string | undefined
    if (catchUp && (yuri || !miner) && workers < 2) next = refinery
    else if ((bombardment || ferry) && wantShips) next = naval
    else if (expand && (workers < 2 || (land && workers < 3 && stock > 1350 && !(growAllied && rich))))
      next = refinery
    else if (wantShips && !land && ready) next = naval
    else if ((advanced || (soviet && rush >= 3)) && ready && !radar) next = find('structure', 'radar')
    else if (advanced && ready && radar && !tech) next = find('structure', 'tech')
    else if (allies && wantShips) next = naval
    else if (stock >= 4200 && factories === 1 && land && workers >= 3) next = factory
    else if (wantShips && stock >= 2300) next = naval
    else if (
      soviet &&
      !deferEmplacements &&
      !count('depot') &&
      stock >= 1800 &&
      (armor.length >= 2 || rich)
    )
      next = find('structure', 'depot')
    else if (allies && tech && workers >= 3 && armor.length >= 4 && !count('depot') && stock >= 1800)
      next = find('structure', 'depot')
    if (!next && expand) next = refinery
    if (!next && (land || yuri) && stock >= 4100 && factories < 2) next = factory
    if (!next && rich) {
      // Scale production while there is cash to sustain it. Extra factories
      // accelerate one shared queue. Alternate them with sources of income.
      const barracksCount = my.filter((r) => f.provides(r.type, 'barracks')).length
      const goal = stock > 12000 ? 8 : 5
      if (fields && !oil && workers < Math.min(goal, factories + 3, 6)) next = refinery
      if (!next && factories < goal && (land || yuri || factories < 2)) next = factory
      if (!next && !count('depot') && allies) next = find('structure', 'depot')
      if (!next && barracksCount < (land ? 3 : 2)) next = barracks
      if (!next && allies && h.pads < 12) next = find('structure', 'radar')
      if (!next && spare < 250) next = power
      if (!next && land && factories < 15 && h.queues.vehicle.length) next = factory
      if (
        !next &&
        navalBase &&
        h.queues.naval.length &&
        my.filter((r) => products[r.type]!.producers.includes('naval')).length < 3 &&
        naval &&
        !h.queues.structure.length &&
        dockReady(naval)
      )
        next = naval
      if (!next && barracksCount < 5 && h.queues.infantry.length) next = barracks
    }
    const demand =
      (needAA ? aa : undefined) ??
      f.queue.get('defense') ??
      satellite ??
      gap ??
      wantCannon ??
      wantPrism ??
      (wantSupport ? support : wantStrike ? strike : undefined)
    const pending = h.queues.defense[0]?.type ?? demand
    const combined = (next ? products[next]!.power : 0) + (pending ? products[pending]!.power : 0)
    const reservePower =
      allies && tech && stock >= 1500 && (air || heavy || rich) ? (heavy ? 200 : 90) : 0
    if (
      needPower(next) ||
      needPower(pending) ||
      (spare + combined < reservePower && (rich || needAA || reservePower))
    )
      plan(power)
    plan(next)
  }
  if (!income && !oil && stock < 3000 && !danger) return
  if (oil && !income && stock < 1200 && !danger) return
  // Don't split the last instalment between rockets, a second turret and
  // the lab. Retain the first tank and emergency anti-air response.
  if (researching && !danger && !bombardment) {
    if (air && !airCover && stock >= 700 && !needPower(aa)) plan(aa)
    // Once the radar has a slot, a sole miner cannot reliably pay for a
    // lab, power plant and tank on a tight opening. In that case invest
    // the parallel vehicle lane in one truck, never a third before tech.
    if (grow && workers === 1 && stock < 5200 && !buildingIncome && (radar || stock < 3000)) plan(miner)
    if (stock < 8500) {
      const reserveMiner = distantDuel && allies && workers === 1 && !radar && miner
      if (land && !reserveMiner) {
        if (!armor.length && stock >= 700) plan(tank)
        else if (!distantDuel && stock >= 4000 && armor.length < 3) plan(tank)
      }
      return
    }
  }
  // An unavailable refinery and an idle structure lane are both undefined.
  // Only hold the vehicle lane for a real incoming refinery and its bonus.
  const structure = f.queue.get('structure')
  const addingRefinery = buildingIncome || (!!structure && f.provides(structure, 'proc'))
  if (catchUp && (!air || airCover) && miner) {
    if (
      !addingRefinery &&
      (distantDuel || workers === 1 || !armor.length || armor.length >= 2 || stock >= 1400)
    )
      plan(miner)
    if (
      !rich &&
      (workers === 1 ||
        (stock < 2400 &&
          (h.queues.vehicle.some((j) => j.type === miner) || f.queue.get('vehicle') === miner)))
    )
      return
  }
  if (wantCannon && !numbers(wantCannon) && !needPower(wantCannon) && !air) plan(wantCannon)
  if (needAA && stock >= 700 && !needPower(aa)) plan(aa)
  if (satellite && !needPower(satellite)) plan(satellite)
  if (gap && !needPower(gap)) plan(gap)
  if (wantCannon && !needPower(wantCannon)) plan(wantCannon)
  if (wantPrism && !needPower(wantPrism)) plan(wantPrism)
  const opening = yr && !tech && !danger && tick < 6000 && stock < 15000
  if (land && has('barracks') && guard && (danger || stock > 1500) && !needPower(guard)) {
    const goal = growAllied
      ? danger && !radar
        ? 2
        : 1
      : danger && stock < 1000
        ? 2
        : mass
          ? 4
          : danger
            ? 3
            : yr && style !== 'vanguard'
              ? 2
              : 1
    if (guards.length < (opening ? 1 : goal)) plan(guard)
    else if (tech && safe && stock > 3000 && guards.length < 4) {
      const tower = choices.find(
        (id) => products[id]!.group === 'defense' && (tag(id, 'prism') || tag(id, 'tether')),
      )
      if (!needPower(tower)) plan(tower)
    }
  }
  if (wantSupport && !needPower(support)) plan(support)
  if (wantStrike && !needPower(strike)) plan(strike)
  const earlyYard =
    !yr &&
    land &&
    tick < 9000 &&
    guards.length > 0 &&
    (f.starts.some((p) => distance(f.home, p) <= 70 ** 2) ||
      (distantDuel && (stock >= 3500 || count('wall') > 0)))
  if (factories && !researching && !opening && income && (workers >= 2 || rich || oil))
    fortify(f, earlyYard)
  if (stock < 150 && !danger) return
  const troops = count('basic')
  // A conscript rush can end a duel. In a multi-front opening it leaves
  // the mine undefended while the first wave is across the map.
  const push = soviet && !yr && close && f.starts.length === 1
  const goal = opening
    ? soviet
      ? 5
      : allies
        ? 2
        : 3
    : soviet
      ? push
        ? 17
        : yr
          ? 6
          : 7
      : allies
        ? yr || (armor.length < 4 && tick < 9000 && !danger && stock < 12000)
          ? 5
          : 7
        : 6
  if (
    allies &&
    land &&
    yr &&
    count('sentry') < (danger ? 4 : 3) &&
    ((opening && stock >= 2600) || danger || (tech && workers >= 2 && stock > (mobilize ? 1400 : 350)))
  )
    plan(find('infantry', 'sentry'))
  if (soviet && yr && danger && rush < threats.length && !numbers('shk') && choices.includes('shk'))
    plan('shk')
  if (soviet && (rush >= 2 || mass) && numbers('flakt') < 4 && choices.includes('flakt')) plan('flakt')
  if ((danger && troops < 3) || (orphaned && basic && stock >= units[basic]!.cost && troops < goal))
    plan(basic)
  if (!danger && stock > 800 && (!mobilize || stock >= 1800)) plan(request.infantry)
  const hero = choices.find((id) => ['tany', 'boris', 'yuripr'].includes(id) && !numbers(id))
  if (
    hero &&
    stock >= units[hero]!.cost &&
    (income || rich) &&
    (!yr || rich || !land || armor.length >= 3 || !tank) &&
    (!mobilize || stock >= 2500)
  )
    plan(hero)
  const desolator = find('infantry', 'desolator')
  if (desolator && stock >= 700 && numbers(desolator) < (rush >= 3 || rich ? 3 : stock >= 1800 ? 2 : 1))
    plan(desolator)
  if (air && count('antiair') < 3) plan(find('infantry', 'antiair'))
  const veteran = h.spyTech.includes('veteran-infantry')
  const rocket =
    allies &&
    radar &&
    choices.find(
      (id) =>
        products[id]!.group === 'infantry' &&
        units[id]!.movement === 'air' &&
        units[id]!.weapons.length > 0,
    )
  if (
    rocket &&
    income &&
    (factories || !land) &&
    (!mobilize || bombardment || air || veteran || stock >= 3200) &&
    stock >= (veteran || bombardment || !land ? 800 : 1700)
  ) {
    const target = veteran ? 10 : bombardment || !land ? 7 : tech ? 5 : 3
    if (
      numbers(rocket) < target &&
      (veteran || bombardment || !land || troops >= 3 || numbers(rocket) < 2)
    )
      plan(rocket)
  }
  if (
    land &&
    troops < (danger ? goal + 1 : goal) &&
    ((danger && troops < 4) || stock > (factories && !mobilize ? 1800 : 3700))
  )
    plan(basic)
  if ((stock >= (mobilize ? 2800 : 1300) || danger) && land) {
    if (allies && yr && count('sentry') < (opening ? 1 : factories ? 4 : 2) + 2 * count('open'))
      plan(find('infantry', 'sentry'))
    if (allies && rush >= 3 && numbers('snipe') < 2 && choices.includes('snipe')) plan('snipe')
    if (yuri) {
      if (count('tether') < 2) plan(find('infantry', 'tether'))
      if (count('mutant') < (opening ? 1 : tech ? 4 : 2)) plan(find('infantry', 'mutant'))
      if (radar && numbers('virus') < 1 && choices.includes('virus')) plan('virus')
    }
  }
  if (
    navalBase &&
    (!mobilize || bombardment) &&
    !h.queues.naval.length &&
    !f.queue.has('naval') &&
    stock >= (bombardment ? 550 : land ? 950 : 650) &&
    (bombardment ||
      my
        .filter((r) => products[r.type]!.producers.includes('naval'))
        .map(f.center)
        .some(seaway(f)))
  ) {
    const ships = my.filter((r) => products[r.type]!.group === 'naval')
    const capital = ships.filter((r) => tag(r.type, 'artillery')).length
    const escort = allies ? 'dest' : 'sub'
    const screenSize = Math.min(4, Math.max(2, capital + 1))
    if (bombardment || capital) {
      if (choices.includes(escort) && numbers(escort) < (bombardment ? screenSize : 1)) plan(escort)
      if (allies && count('dolphin') < (bombardment ? 2 : 1)) plan(find('naval', 'dolphin'))
      if (choices.includes(escort) && numbers(escort) < screenSize) plan(escort)
    }
    if (ships.length < 10) {
      if (allies && air && ships.length && !numbers('aegis') && choices.includes('aegis')) plan('aegis')
      if ((land || ships.length || tech) && !ships.some((r) => tag(r.type, 'artillery')))
        plan(find('naval', 'artillery'))
      if (allies && ships.length >= 2 && !count('dolphin')) plan(find('naval', 'dolphin'))
      if (allies && !numbers('aegis') && ships.length >= 3 && choices.includes('aegis')) plan('aegis')
      if (choices.includes(escort) && numbers(escort) < 2) plan(escort)
      if (allies && !count('dolphin')) plan(find('naval', 'dolphin'))
      plan(find('naval', 'artillery'))
    }
  }
  // A captured airfield or vehicle plant works without a home yard.
  if (h.pads > h.aircraft && (!factories || !allies) && stock >= 1200)
    plan(choices.find((id) => products[id]!.group === 'aircraft' && units[id]!.weapons.length > 0))
  if (!factories || !income) return
  // Keep an operating mine and factory productive after the yard falls.
  // Expansion.recover deploys the replacement on a safe local footprint.
  if (
    orphaned &&
    !count('mcv') &&
    !danger &&
    !bombardment &&
    (stock >= 3000 || (workers >= 2 && stock >= 1000 && armor.length >= 2))
  )
    plan(find('vehicle', 'mcv'))
  if (orphaned && !workers && !h.fundsPerPeriod && tank && stock < units[tank]!.cost) {
    const affordable = choices.find(
      (id) => products[id]!.group === 'vehicle' && units[id]!.cost <= stock && units[id]!.weapons.length,
    )
    if (affordable) plan(affordable)
    return
  }
  if (
    !oil &&
    !researching &&
    fields &&
    workers < 2 &&
    !addingRefinery &&
    (!danger || armor.length >= 2) &&
    (stock > 900 || (workers === 1 && (armor.length >= 1 || tech) && h.harvested >= 1200))
  )
    plan(miner)
  // Get a screen against approaching infantry, but do not keep replacing
  // a lost flak track ahead of every Rhino.
  if (
    (bombardment && numbers(screen) < 2) ||
    (air && (allies ? heavy && numbers(screen) < 2 && count('tank') >= 3 : count('antiair') < 4)) ||
    (soviet && (rush >= 4 || mass) && !numbers(screen) && (tick < 10000 || numbers(tank) >= 2))
  )
    plan(screen)
  // A distant Allied base can pay for a fourth miner behind a single
  // tank. Send extra Chrono Miners only when an escort can protect them.
  const remoteIncome = distantDuel && tech && armor.length >= 1
  const minerLimit = remoteIncome && armor.length >= 3 && stock >= 1000 ? 6 : 4
  const escort = count('tank') >= 2 || (tech && armor.length >= 2)
  const canInvest = stock > 800 || (tech && h.harvested >= 5000 && armor.length >= 3)
  // With no oil income, a distant RA2 base can get stuck buying a tank
  // on every ore delivery. Use the first pair of tanks to cover growth.
  const classicIncome =
    !yr &&
    allies &&
    land &&
    distantDuel &&
    !h.fundsPerPeriod &&
    workers < 4 &&
    armor.length >= 2 &&
    h.harvested >= 3000
  if (
    (classicIncome || (growAllied && workers < minerLimit && (remoteIncome || (canInvest && escort)))) &&
    !researching &&
    !oil &&
    fields &&
    !danger &&
    !addingRefinery
  )
    plan(miner)
  // Keep the first YR armoured group intact before diverting the factory
  // to raid transports, siege weapons or a blimp. Replace front-line losses.
  if (land && choices.includes('htnk') && choices.includes('tele') && armor.length < 24) {
    const heavy = numbers('htnk')
    plan(heavy >= 2 && numbers('tele') < Math.ceil(heavy / 3) ? 'tele' : 'htnk')
  }
  if (yr && land && soviet && tech && numbers(tank) >= 2 && !numbers('apoc') && choices.includes('apoc'))
    plan('apoc')
  if (yr && land && soviet && tank && numbers(tank) < 6) plan(tank)
  if (land && f.sides.size > 1 && tank === 'htnk' && numbers(tank) < 5) plan(tank)
  if (!danger && stock > 800) plan(request.vehicle)
  const bomber = find('vehicle', 'bomber')
  if (land && armor.length < 24) {
    if (yuri) {
      if (tech && !numbers('mind') && choices.includes('mind')) plan('mind')
      if (count('magnet') < Math.max(1, Math.floor(armor.length / 3))) plan(siege)
      if (numbers(screen) < 2) plan(screen)
      if (tech && count('bomber') < Math.max(3, 2 * count('magnet'))) plan(bomber)
      if (tech && count('magnet') < 6) plan(siege)
    }
    if (allies && tech) {
      if (yr && numbers('mgtk') < Math.max(1, Math.floor(armor.length / 3)) && choices.includes('mgtk'))
        plan('mgtk')
      const fortress = choices.find((id) => products[id]!.group === 'vehicle' && tag(id, 'open'))
      if (
        yr &&
        troops + count('sentry') >= 3 &&
        (count('tank') >= 2 || rich) &&
        numbers(fortress) < Math.max(1, Math.floor(armor.length / 4))
      )
        plan(fortress)
      if (numbers(siege) < Math.max(2, Math.ceil(armor.length / 3))) plan(siege)
    }
    if (soviet && tech && count('tank') >= 4 && !danger && stock > 1500 && !count('bomber')) plan(bomber)
    const besieged = threats.some((r) => tag(r.type, 'artillery'))
    if (
      soviet &&
      radar &&
      (count('tank') >= (yr ? 4 : 3) || ((besieged || mass) && armor.length)) &&
      count('artillery') < 1 &&
      (tech || yr || rush >= 3 || besieged)
    )
      plan(siege)
    if (soviet && armor.length >= 5 && stock > 2500 && !count('suicide')) plan(find('vehicle', 'suicide'))
    plan(tank)
  } else if (!land && count('bomber') < 8) plan(bomber)
  // A single Harrier can remove a V3 before its next salvo. Keep one
  // available even when ground queues are consuming most of the income.
  const enemySiege = f.enemies.some((r) => tag(r.type, 'manual-fire') && distance(r, f.home) < 40 ** 2)
  // Three parked aircraft may otherwise wait indefinitely while the
  // vehicle lane consumes each ore delivery. Finish the wing on a smaller reserve.
  const finishWing =
    allies &&
    tech &&
    h.pads >= 4 &&
    h.aircraft === 3 &&
    !danger &&
    !h.low &&
    workers >= 3 &&
    (!land || armor.length >= 3) &&
    stock >= 500
  const addPlane = !land
    ? stock > 1200
    : (enemySiege && stock >= 250 && h.aircraft < (rich ? 2 : 1)) ||
      (heavy && tech && stock >= 2500 && h.aircraft < 1) ||
      (allies &&
        tech &&
        !danger &&
        h.pads >= 4 &&
        h.aircraft < 4 &&
        (rich || (workers >= 3 && armor.length >= 3 && stock >= (h.aircraft ? 1400 : 2200))))
  if (h.pads && h.aircraft < h.pads && (addPlane || finishWing))
    plan(choices.find((id) => products[id]!.group === 'aircraft' && units[id]!.weapons.length > 0))
}
