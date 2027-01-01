import { site, seaway, coastPriority, fortify } from './construction.js'
import { nearest, stageDelay, type Row } from '@ra2remake/engine/modules/tactics/api.js'
import { distance, type Front } from './front.js'
import { abundantOre, economy, recycle } from './economy.js'
import { airDefenses, counterBattery } from './siege.js'
import { mobileAA } from './perimeter.js'
export { economy } from './economy.js'

export type Requests = { infantry?: string; vehicle?: string }
const incomeGoal = { classic: 3, vanguard: 3, marshal: 5, adaptive: 4 }

// Count the original seats so the last two survivors of a melee do not
// switch to a slow economic opening after eliminating a neighbour.
function longApproach(f: Front) {
  return f.b.starts.length === 2 && f.starts.length === 1 && distance(f.starts[0]!, f.home) > 70 ** 2
}

// Waiting for another Rhino costs the element of surprise. Pay that
// cost only with funds in hand and a confirmed line of defenders.
export function openingRhinos(f: Front) {
  if (f.tick >= 8500 || f.h.credits < 3000 || !f.has('tech') || !f.choices.includes('htnk')) return 4
  const screen = f.armedEnemies.filter(
    (r) =>
      distance(r, f.objective) < 16 ** 2 &&
      f.products[r.type]!.group === 'defense' &&
      (r.combat?.passengers || f.profile[r.type]!.range >= 7),
  )
  return screen.length >= 2 ? 5 : 4
}

// A YR base can hold its first line with a bunker or deployed infantry.
// Reserve the construction lane for the radar, its power and the lab. A
// stalled mine, a locked tech level or a real attack releases the reserve.
export function research(f: Front, raiding: boolean) {
  const { h, has, products } = f
  if (!has('factory') || !has('proc') || has('tech') || !f.count('yard') || f.threats.length >= 2)
    return false
  const radar = has('radar')
  const next = f.find('structure', radar ? 'tech' : 'radar')
  if (!next) return false
  const { workers, spare, stock, fields } = economy(f)
  if (!workers && !h.fundsPerPeriod) return false
  const pending = h.queues.structure[0]?.type
  // One early delivery cannot fund the radar, power, lab, four Rhinos
  // and a home guard on several fronts. Start just the second refinery
  // alongside the first tank in that case, never a three-miner opening.
  const thinIncome = f.starts.length > 1 && h.harvested < 1600 && !h.fundsPerPeriod
  if (
    !radar &&
    !pending &&
    fields &&
    h.faction === 'soviet' &&
    workers === 1 &&
    stock < (thinIncome ? 10500 : 4200) &&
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
  // One Chrono Miner's half loads may stall research. With several
  // opponents the yard also has to fund a larger screen. Only use a
  // parallel slot after the first tank, while the yard is tied up.
  const multiple = f.starts.length > 1
  const parallel =
    (h.faction === 'allies' || (h.faction === 'soviet' && multiple)) &&
    stock >= (multiple ? 4200 : 8500) &&
    f.count('tank') > 0
  if (
    fields &&
    workers === 1 &&
    !f.threats.length &&
    pending === next &&
    ((!raiding && parallel) ||
      (h.faction === 'allies' && (!raiding || stock < 4800) && (stock < 4200 || longApproach(f))))
  )
    f.plan(f.find('vehicle', 'miner'))
  return true
}

export function industry(f: Front) {
  if (
    !f.has('tech') ||
    !f.has('power') ||
    f.h.low ||
    f.h.queues.structure.length ||
    f.queue.has('structure')
  )
    return
  const upgrade = f.choices.find((id) =>
    ['purifier', 'discount', 'cloner'].some((key) => f.provides(id, key) && !f.has(key)),
  )
  if (!upgrade) return
  const { workers, spare, fields, refineries } = economy(f)
  const investment =
    (f.provides(upgrade, 'purifier') || f.provides(upgrade, 'discount')) &&
    workers >= 3 &&
    f.h.harvested >= 2500 &&
    !f.threats.length &&
    (!f.land || f.armor.length >= (f.h.faction === 'soviet' ? 3 : 2)) &&
    abundantOre(f, refineries)
  if (f.h.credits < (investment ? 250 : 900)) return
  if (fields && workers === 1 && f.find('structure', 'proc') && f.find('vehicle', 'miner')) return
  if (!workers && !f.h.fundsPerPeriod && f.h.credits < 3000) return
  if (
    !investment &&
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
  airStrength: number,
  request: Requests,
  ferry: boolean,
  dockReady: (id: string) => boolean,
  sustained: boolean,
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
  const post = f.airPost
  const air = airStrength > 0 || !!post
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
  // On a sealed island keep the naval lane and the strike force funded.
  // Save a heavy emplacement for an actual landing or a nearby incursion.
  const isolated =
    !land &&
    !danger &&
    !f.enemies.some(
      (r) =>
        f.profile[r.type]!.combatant &&
        !products[r.type]!.marine &&
        units[r.type]!.movement !== 'air' &&
        distance(f.home, r) < 28 ** 2,
    )
  const deferEmplacements = isolated || (distantDuel && mobilize && !danger && !bombardment)
  const miner = choices.find(
    (id) =>
      products[id]!.group === 'vehicle' &&
      tag(id, 'miner') &&
      (e.refineries.length || tag(id, 'slave-mine')),
  )
  const grow = yr && !oil && fields && factories && !danger && !bombardment && workers > 0 && workers < 3
  const catchUp = grow && tech && !buildingIncome && !h.low
  // Prefer the bonus vehicle and retire only genuine surplus docks after
  // rollout. A locked yard, an unattractive refund or a missing bonus
  // still permits a truck order. Never count a slave mine as a free truck.
  // A stock Industrial Plant discounts both ways of buying a miner.
  // Selling the refinery still costs 300 more than buying a truck, and
  // keeps the vehicle queue available. Require ore and a screen before
  // extending this investment beyond the initial three trucks.
  const growIndustry =
    yr &&
    soviet &&
    tech &&
    has('discount') &&
    land &&
    !oil &&
    !h.low &&
    !danger &&
    !bombardment &&
    workers >= 3 &&
    workers < 5 &&
    e.miners.length === workers &&
    armor.length >= (workers === 4 ? 5 : workers) &&
    stock >= (workers === 4 ? 900 : 400) &&
    abundantOre(f, e.refineries, (workers + 1) * 80)
  const bonusMine =
    refinery &&
    miner &&
    products[refinery]!.bonus === miner &&
    products[refinery]!.sellable &&
    !orphaned &&
    (h.prices[refinery] ?? units[refinery]!.cost) -
      (products[refinery]!.recycleValue ??
        ((units[refinery]!.cost - units[miner]!.cost) * (f.b.refund ?? 50)) / 100) <=
      (h.prices[miner] ?? units[miner]!.cost) + 0.5 * (units[find('vehicle', 'tank') ?? '']?.cost ?? 800)
  const expandFleet = growAllied || (soviet && f.starts.length > 1 && tech)
  const fleetGoal =
    growAllied && distantDuel && tech && armor.length >= 3 ? 6 : growIndustry ? 5 : expandFleet ? 4 : 3
  const investMine =
    bonusMine &&
    !researching &&
    fields &&
    !oil &&
    !h.low &&
    !danger &&
    workers > 0 &&
    workers < fleetGoal &&
    !buildingIncome &&
    !h.queues.vehicle.some((j) => j.type === miner) &&
    (workers === 1 || ((tech || !yr) && (armor.length >= (soviet ? 2 : 1) || rich || tick >= 9500))) &&
    (stock >= 400 || (workers < 3 && h.harvested >= 1200))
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
  const firstCannon =
    cannon &&
    !numbers(cannon) &&
    !h.low &&
    land &&
    workers >= 2 &&
    (tech || danger) &&
    (armor.length >= 2 || danger || stock >= 2800)
  const wantCannon =
    (!deferEmplacements || (firstCannon && armor.length >= 3)) &&
    cannon &&
    stock >= (numbers(cannon) ? 3800 : firstCannon ? 450 : danger ? 1800 : 2400) &&
    numbers(cannon) < (rich ? 3 : 2)
      ? cannon
      : undefined
  const superweapon = (kind: string) =>
    choices.find((id) => tag(id, 'superweapon') && products[id]!.special === kind)
  const support = superweapon(soviet ? 'shield' : yuri ? 'mutate' : 'teleport')
  const strike = superweapon(soviet ? 'strike' : allies ? 'storm' : 'control')
  const safe = !danger && !h.low && income && (force.length >= 5 || !land)
  // When fighting alone, leave enough cash to replace tanks. An allied
  // column can start funding the Curtain earlier. Use the match lineup since
  // nearby allied units can leave our sight at any time.
  const team = f.b.teams?.[f.info.player]
  const ironColumn =
    yr &&
    soviet &&
    tech &&
    workers >= 4 &&
    armor.length >= 5 &&
    !bombardment &&
    !!team &&
    Object.entries(f.b.teams ?? {}).some(
      ([player, id]) => id === team && Number(player) !== f.info.player,
    )
  const wantSupport =
    support &&
    safe &&
    stock >= (ironColumn ? 1500 : 2700) &&
    (soviet || (yuri ? rich : armor.length >= 2 || (!land && factories && rich)))
  const earlySupport = wantSupport && allies && tech && rich && (workers >= 2 || oil || stock >= 11000)
  // In a long exchange the active queues can absorb every delivery.
  // With steady recent income and a full screen we can pay in instalments
  // rather than waiting for 6500 idle credits. Never borrow under siege.
  const strongIncome =
    sustained &&
    tick >= 30000 &&
    tech &&
    factories &&
    workers >= 3 &&
    armor.length >= 6 &&
    !bombardment &&
    !post
  const wantStrike = strike && safe && stock >= (strongIncome ? 1500 : 6500) && !wantSupport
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
    allies && tech && rich && land && !danger && !h.low && !count('gap')
      ? find('defense', 'gap')
      : undefined
  const ports = my.filter((r) => products[r.type]!.producers.includes('naval'))
  const navalBase = ports.length > 0
  const squad = f.landSquad
  const expandArmor = land && !squad
  // On shared coasts, cover the land front first. Oil maps need both
  // a steady income and a technology base before opening another queue.
  const earlyFleet =
    !!f.mapPlan?.port &&
    !!f.factories &&
    !danger &&
    !h.low &&
    (!f.mapPlan.secondaryCoast || !land || (armor.length >= 3 && (tech || stock >= 3200))) &&
    (workers >= 2 || (oil && tech && h.fundsPerPeriod >= 60 && stock >= 1600))
  const earlyPort = earlyFleet && !navalBase && stock >= 500
  const secondCoast = ports.length < 2 && (bombardment || (tech && stock >= 2500 && tick >= 12000))
  const wantShips =
    naval &&
    (!navalBase || secondCoast) &&
    !h.queues.structure.length &&
    (earlyPort ||
      ferry ||
      (!land && stock >= 650) ||
      (bombardment && stock >= 1000) ||
      (tech && !mobilize && stock >= (allies ? 1800 : 3200) && (rich || !danger))) &&
    dockReady(naval)
  const fastTech =
    yr || !land || yuri || (f.sides.size > 1 && rich) || (allies && stock > 3600) || tick >= 22000
  const advanced = fastTech && (workers >= 2 || oil || rich || !land)
  // A busy tank line can spend every delivery before cash reaches 1300.
  // Oil-only games can spend each small payment immediately, even with
  // three derricks. A mature, safe base can fund late research in instalments.
  const established =
    tick >= 22000 &&
    !tech &&
    armor.length >= 5 &&
    (oil ? h.fundsPerPeriod >= 60 : !yr && workers >= 3 && stock >= 500) &&
    !danger &&
    !bombardment &&
    !post &&
    !h.low
  const ready =
    established ||
    stock > 1300 ||
    (!land && stock > 600) ||
    (soviet && rush >= 3 && workers >= 2 && stock > 800)
  const basic = find('infantry', 'basic'),
    barracks = find('structure', 'barracks')
  // A captured Soviet factory can supply a longer-ranged, splash
  // damage screen even when the native IFV is available.
  const screen = post && choices.includes('htk') ? 'htk' : find('vehicle', 'antiair'),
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
    (tag(bunker, 'tankbunker')
      ? !!armor.length && site(f, bunker, true)
      : !soviet || !danger || site(f, bunker, true))
      ? bunker
      : undefined
  const guard = shelter ?? cheap
  // A rear drop is already inside the AA screen. Cover the blind side
  // with a cheap gun rather than waiting for a costly turret or bunker.
  if (
    cheap &&
    rush >= 3 &&
    income &&
    !needPower(cheap) &&
    !h.queues.defense.length &&
    guards.length < 4
  ) {
    const drop = threats.filter(
      (r) =>
        products[r.type]!.group === 'infantry' &&
        units[r.type]!.movement !== 'air' &&
        distance(r, f.home) < 10 ** 2 &&
        f.armed(r),
    )
    if (drop.length >= 3 && !guards.some((u) => f.armed(u) && drop.some((r) => distance(u, r) <= 5 ** 2)))
      plan(cheap)
  }
  const batteries = my.filter((r) => products[r.type]!.group === 'defense' && tag(r.type, 'antiair'))
  const airCover = batteries.length
  const heavy = airStrength >= 4
  const coverage = Math.min(4, Math.max(bombardment ? 2 : 0, Math.ceil(airStrength / 3)))
  const exposed =
    post &&
    airCover < 5 &&
    batteries.filter(
      (r) =>
        !r.combat?.construction?.reverse &&
        distance(f.center(r), post) <= (f.profile[r.type]!.airRange - 2) ** 2,
    ).length < (heavy ? 3 : 2)
  const needAA = airCover < coverage || exposed
  // A fresh heavy vehicle order can tie up the only line for an entire
  // bombing run. Use the refund to field the first mobile battery in time.
  if (
    post &&
    screen &&
    factories &&
    needAA &&
    f.enemies.some((r) => tag(r.type, 'bomber') && f.armed(r) && distance(r, f.home) <= 18 ** 2) &&
    !my.some((r) => mobileAA(f, r) && distance(r, f.home) <= 22 ** 2)
  ) {
    const job = h.queues.vehicle[0]
    const cost = h.prices[screen] ?? units[screen]!.cost
    if (
      job &&
      job.paid * 2 < job.cost &&
      job.cost - job.paid > cost &&
      stock + job.paid >= cost &&
      !tag(job.type, 'antiair') &&
      !tag(job.type, 'miner') &&
      !tag(job.type, 'mcv') &&
      !tag(job.type, 'slave-mine') &&
      !products[job.type]!.marine
    ) {
      f.send('build:cancel', { lane: 'vehicle' })
      f.queue.set('vehicle', screen)
    } else if (!job && income) plan(screen)
  }
  if (f.bridgeHead && !post && guards.length < 4 && cheap && income && stock >= 300 && !needPower(cheap))
    plan(cheap)
  if (post && income && stock >= 150) {
    if (needAA && !needPower(aa)) plan(aa)
    // An outlying oil derrick can draw carrier fire across a strait.
    // A home factory cannot fill a distant post indefinitely. Fund a
    // second screen only when a local producer can supply it.
    const local = (r: Row) => distance(r, post) <= 22 ** 2
    const reinforce = (group: Row[], goal: number, lane: 'vehicle' | 'infantry') =>
      group.length < goal ||
      (group.length < 2 * goal &&
        group.filter(local).length < goal &&
        my.some(
          (r) =>
            products[r.type]!.producers.includes(lane) &&
            f.ready(r) &&
            (local(r) ||
              (distance(f.center(r), post) <= 32 ** 2 &&
                f.connected(lane === 'infantry' ? 'foot' : 'track', f.center(r), post))),
        ))
    if (
      factories &&
      reinforce(
        my.filter((r) => mobileAA(f, r)),
        heavy ? 3 : 2,
        'vehicle',
      )
    )
      plan(screen)
    const troops = my.filter((r) => products[r.type]!.group === 'infantry' && tag(r.type, 'antiair'))
    if (reinforce(troops, heavy ? 5 : 3, 'infantry')) plan(find('infantry', 'antiair'))
  }
  const prism = find('defense', 'prism')
  if (f.portGun && income && stock >= 450 && !h.queues.defense.length && !f.queue.has('defense')) {
    const shore = prism ?? find('defense', 'tesla')
    if (shore && !needPower(shore)) {
      const at = site(f, shore, true)
      if (at && distance(at, f.center(f.portGun)) <= f.profile[shore]!.range ** 2) plan(shore)
    }
  }
  const wantPrism =
    (!deferEmplacements || (isolated && rich && !numbers(prism))) &&
    prism &&
    !wantCannon &&
    stock >= 1100 &&
    numbers(prism) < (rich ? 3 : 2)
      ? prism
      : undefined
  const selling = !oil && recycle(f, e)
  // Each lane gets at most one purchase. The economy must come online
  // before ancillary production can consume the last construction funds.
  if (!has('power') || (h.low && h.blackout <= tick)) plan(power)
  if (!has('barracks') && (oil || land) && stock >= 3200) plan(barracks)
  if (!oil && !has('proc') && (fields || !h.fundsPerPeriod || stock >= 2000)) plan(refinery)
  if (!has('barracks')) plan(barracks)
  if (!factories) plan(factory)
  if (factories && income) {
    let next: string | undefined
    const maintenance =
      !count('depot') &&
      land &&
      workers >= 2 &&
      !danger &&
      armor.length >= 3 &&
      (stock >= 850 || (stock >= 350 && armor.some((r) => r.hp * 4 < r.maxHp * 3))) &&
      (!yr || tech) &&
      (!soviet || count('tank') >= 4)
    if (earlyPort && wantShips) next = naval
    else if (investMine && (workers < 3 || growIndustry)) next = refinery
    else if (catchUp && (yuri || !miner) && workers < 2) next = refinery
    else if (maintenance && find('structure', 'depot')) next = find('structure', 'depot')
    else if (investMine) next = refinery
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
      const barracksCount = my.filter(
        (r) => products[r.type]!.producers.includes('infantry') && !r.combat?.construction?.reverse,
      ).length
      const goal = stock > 12000 ? 8 : 5
      if (fields && !oil && workers < Math.min(goal, factories + 3, 6)) next = refinery
      if (!next && factories < goal && (expandArmor || yuri || factories < 2)) next = factory
      if (!next && !count('depot') && allies) next = find('structure', 'depot')
      // Compare the actual integer delays. A new barracks can discount
      // training time without saving even one tick per progress step.
      const trainee = h.queues.infantry[0]
      const timing = trainee && products[trainee.type]!.factoryTiming
      const factor = f.b.multipleFactory
      const accelerate =
        trainee &&
        !trainee.paused &&
        !trainee.stuck &&
        (workers >= 2 || oil) &&
        (tech || tick >= 15000) &&
        !h.low &&
        factor < 100 &&
        (!timing ||
          stageDelay(timing, 100, barracksCount + 1, factor) <
            stageDelay(timing, 100, barracksCount, factor))
      if (!next && !tech) next = find('structure', radar ? 'tech' : 'radar')
      if (!next && accelerate && barracksCount < (land ? 3 : 2)) next = barracks
      if (!next && allies && h.pads < 12) next = find('structure', 'radar')
      if (!next && spare < 250) next = power
      if (!next && expandArmor && factories < 15 && h.queues.vehicle.length) next = factory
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
      if (!next && accelerate && barracksCount < 5) next = barracks
    }
    const demand =
      (needAA ? aa : undefined) ??
      f.queue.get('defense') ??
      satellite ??
      (earlySupport ? support : undefined) ??
      gap ??
      wantCannon ??
      wantPrism ??
      (wantSupport ? support : wantStrike ? strike : undefined)
    const pending = h.queues.defense[0]?.type ?? (firstCannon && wantCannon && !air ? wantCannon : demand)
    const combined = (next ? products[next]!.power : 0) + (pending ? products[pending]!.power : 0)
    const reservePower =
      allies && tech && stock >= 1500 && (air || heavy || rich) ? (heavy ? 200 : 90) : 0
    // A temporary second refinery can leave too little power for a
    // third. Let the bonus roll out and the sale settle before deciding
    // whether we actually have to pay for another power plant.
    const boost = investMine && workers < 3 && next === refinery && !air
    const settling =
      boost &&
      needPower(next) &&
      e.refineries.length > 1 &&
      (selling || e.refineries.some((r) => r.combat?.construction || r.own?.status?.bonusPending))
    if (!settling) {
      if (
        needPower(next) ||
        (!boost &&
          (needPower(pending) || (spare + combined < reservePower && (rich || needAA || reservePower))))
      )
        plan(power)
      plan(next)
    }
  }
  if (!income && !oil && stock < 3000 && !danger) return
  if (oil && !income && stock < 1200 && !danger) return
  // Four cheap corners are a better early screen against captures than
  // waiting for an idle defense lane after all the high-tech purchases.
  if (
    allies &&
    yr &&
    factories &&
    income &&
    land &&
    guards.length &&
    !danger &&
    !air &&
    !h.low &&
    stock >= (count('wall') ? 450 : 1000) &&
    tick < 12000
  )
    fortify(f, true)
  // Don't split the last instalment between rockets, a second turret and
  // the lab. Retain the first tank and emergency anti-air response.
  if (researching && !danger && !bombardment) {
    if (air && !airCover && stock >= 700 && !needPower(aa)) plan(aa)
    // Once the radar has a slot, a sole miner cannot reliably pay for a
    // lab, power plant and tank on a tight opening. In that case invest
    // the parallel vehicle lane in one truck, never a third before tech.
    if (
      grow &&
      workers === 1 &&
      stock < 5200 &&
      !buildingIncome &&
      (radar || stock < 3000) &&
      (!bonusMine || (allies && stock < 2000 && !armor.length))
    )
      plan(miner)
    if (stock < 8500 || (workers === 1 && stock < 13500)) {
      const reserveMiner = (distantDuel || stock < 4200) && allies && workers === 1 && !radar && miner
      if (land && !reserveMiner) {
        if (!armor.length && stock >= 700) plan(tank)
        else if (soviet && workers >= 2 && numbers(tank) < 4 && stock >= 350) plan(tank)
        else if (!distantDuel && stock >= 4000 && armor.length < 3) plan(tank)
      }
      return
    }
  }
  // An unavailable refinery and an idle structure lane are both undefined.
  // Only hold the vehicle lane for a real incoming refinery and its bonus.
  const structure = f.queue.get('structure')
  const addingRefinery = buildingIncome || (!!structure && f.provides(structure, 'proc'))
  if (income && factories && (allies || soviet)) counterBattery(f)
  // With a single income stream, splitting each load between four queues
  // can leave the next bonus truck in production for several minutes.
  // Protect the unpaid balance, keeping a screen and the first Rhino raid.
  if (
    yr &&
    bonusMine &&
    !danger &&
    !bombardment &&
    !oil &&
    workers > 0 &&
    workers < 3 &&
    (addingRefinery ||
      (investMine && e.refineries.length > 1) ||
      (investMine && power && (structure === power || h.queues.structure[0]?.type === power)))
  ) {
    const job = h.queues.structure[0]
    const mineCost = h.prices[refinery] ?? units[refinery]!.cost
    const due = (job ? job.cost - job.paid : 0) + (buildingIncome ? 0 : mineCost)
    if (stock < due + (workers === 1 ? 2200 : 800)) {
      if (air && !airCover && stock >= 700 && !needPower(aa)) plan(aa)
      const screenSize = soviet ? (tick >= 9000 ? 2 : 4) : workers
      if (land && tank && stock >= 250) {
        // Two active miners can cover a small shortfall before the
        // refinery is complete. Leave the factory making front-line tanks.
        const incoming = e.miners.length >= 2 && h.harvested >= 1200 ? 1000 : 0
        const price = h.prices[tank] ?? units[tank]!.cost
        if (armor.length < screenSize || (stock >= price && stock + incoming >= due + price)) plan(tank)
      }
      return
    }
  }
  if (catchUp && (!air || airCover) && miner && !bonusMine) {
    // Two Slave Miners can fund a cheap screen. Queuing a third in the
    // only factory before any armour can tie it up through the first raid.
    if (
      yuri &&
      land &&
      workers === 2 &&
      !armor.length &&
      tick < 15000 &&
      stock < (h.prices[miner] ?? units[miner]!.cost)
    )
      plan(tank ?? screen)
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
  if (wantCannon && !numbers(wantCannon) && !needPower(wantCannon) && (!air || airCover)) plan(wantCannon)
  if (needAA && stock >= 700 && !needPower(aa)) plan(aa)
  if (satellite && !needPower(satellite)) plan(satellite)
  if (earlySupport && !needPower(support)) plan(support)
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
  if (allies && yr && land && rush >= 3 && troops < 2 && count('sentry') >= 2 && !post) plan(basic)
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
  // Entrenched defenders do not fill the five places in a mobile
  // infantry squad after the last factory and construction yard fall.
  const infantryOnly = orphaned && !factories && land && !f.mcvs.length && f.has('barracks')
  const infantryGoal = infantryOnly ? Math.max(goal, 10) : goal
  if (
    (danger && troops < 3) ||
    (orphaned && basic && stock >= units[basic]!.cost && troops < infantryGoal)
  )
    plan(basic)
  if (!danger && request.infantry && workers >= 3 && armor.length >= 3 && stock >= 350)
    plan(request.infantry)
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
  // Keep cash for the fleet on a shared coast. A blocked shipyard
  // should not indefinitely prevent an attack on the land front.
  if (
    squad &&
    factories &&
    !danger &&
    !h.low &&
    income &&
    (!f.mapPlan?.port || navalBase || tick > 9000) &&
    stock >= (f.mapPlan?.port ? 1400 : 850)
  ) {
    if (soviet && choices.includes('shk') && numbers('shk') < 4 && troops >= 4) plan('shk')
    if (troops < squad + (allies ? 6 : 3)) plan(basic)
    if (stock >= 2200 && choices.includes('ttnk') && numbers('ttnk') < 5) plan('ttnk')
    if (stock >= 2100 && numbers(screen) < 2) plan(screen)
  }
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
  const firstShip = earlyFleet && navalBase && !my.some((r) => products[r.type]!.group === 'naval')
  const navalBudget = post && income ? 300 : bombardment ? 550 : firstShip ? 400 : land ? 950 : 650
  if (
    navalBase &&
    (!mobilize || bombardment || post) &&
    !h.queues.naval.length &&
    !f.queue.has('naval') &&
    stock >= navalBudget &&
    (bombardment || ports.map(f.center).some(seaway(f)))
  ) {
    const water = f.zones('float').at
    const priority = coastPriority(f)
    const hulls = my.filter((r) => products[r.type]!.group === 'naval')
    const rating = (r: Row) => {
      const port = f.center(r)
      const rank = priority(port)
      if (!rank) return -1000
      const fleet = hulls.filter((s) => water(s) === water(port))
      return rank - fleet.length * 2 - (fleet.some((s) => tag(s.type, 'artillery')) ? 3 : 0)
    }
    const active = ports.filter(f.ready).sort((a, b) => rating(b) - rating(a))[0]
    if (active && ports.length > 1 && !active.own?.status?.primary && !f.assigned.has(active.id))
      f.issue(active, 'order:deploy')
    // A yard unlocks its queue on placement, several decisions before
    // the opening animation finishes. Size its very first order for
    // this coast too, without issuing a primary order during construction.
    const dock = active ?? ports.find((p) => p.combat?.construction && !p.combat.construction.reverse)
    const ships = dock ? hulls.filter((s) => water(s) === water(f.center(dock))) : hulls
    const afloat = (id: string) => ships.filter((s) => s.type === id).length
    const capital = ships.filter((r) => tag(r.type, 'artillery')).length
    const escort = allies ? 'dest' : 'sub'
    const screenSize = Math.min(4, Math.max(2, capital + 1))
    // Do not keep replacing destroyers in front of the first AA ship.
    // Count only vessels on the coast this yard can actually defend.
    const seaAA = choices.find((id) => products[id]!.group === 'naval' && f.profile[id]!.airRange >= 9)
    const underAttack = post && dock && distance(f.center(dock), post) < 26 ** 2
    const navalCover = ships.filter((r) => f.profile[r.type]!.airRange >= 9).length
    // The Aegis cannot fight off a destroyer already shelling the
    // slipway. A single local escort can cover its launch. Do not
    // postpone the AA ship for a surface contact in another basin.
    const exposedPort =
      dock &&
      !afloat(escort) &&
      f.enemies.some(
        (e) =>
          products[e.type]!.group === 'naval' &&
          !tag(e.type, 'artillery') &&
          f.armed(e) &&
          water(e) === water(f.center(dock)) &&
          ((tag(e.type, 'submerged') && distance(dock, e) < 20 ** 2) ||
            (f.profile[e.type]!.range > 0 &&
              distance(e, nearest(e, dock, products[dock.type]!)) <=
                (f.profile[e.type]!.range + 1) ** 2)),
      )
    if (exposedPort && choices.includes(escort)) plan(escort)
    // A single AA ship can handle a returning wing, but two missile
    // ships can saturate it with simultaneous salvos before a pair
    // of escorts is ready. Count launchers in reach of this slipway.
    const salvo =
      underAttack &&
      f.siegeFleet.filter(
        (e) =>
          tag(e.type, 'manual-fire') &&
          distance(e, nearest(e, dock, products[dock.type]!)) <= (f.profile[e.type]!.range + 2) ** 2,
      ).length >= 2
    if (
      seaAA &&
      (underAttack || (air && heavy && ships.length)) &&
      navalCover < (underAttack && heavy && (afloat(escort) >= 2 || salvo) ? 2 : 1)
    )
      plan(seaAA)
    // Get a detector into the water before committing the whole lane
    // to a carrier while hostile submarines are already in production.
    if (
      allies &&
      (!land || bombardment) &&
      !ships.length &&
      choices.includes(escort) &&
      f.enemies.some(
        (e) =>
          tag(e.type, 'submerged') ||
          (products[e.type]!.faction !== 'allies' && products[e.type]!.producers.includes('naval')),
      )
    )
      plan(escort)
    if (bombardment || capital) {
      if (choices.includes(escort) && afloat(escort) < (bombardment ? screenSize : 1)) plan(escort)
      if (allies && afloat('dlph') < (bombardment ? 2 : 1)) plan(find('naval', 'dolphin'))
      if (choices.includes(escort) && afloat(escort) < screenSize) plan(escort)
    }
    if (ships.length < 10) {
      if (allies && air && ships.length && !afloat('aegis') && choices.includes('aegis')) plan('aegis')
      if ((land || ships.length || tech) && !ships.some((r) => tag(r.type, 'artillery')))
        plan(find('naval', 'artillery'))
      if (allies && ships.length >= 2 && !afloat('dlph')) plan(find('naval', 'dolphin'))
      if (allies && !afloat('aegis') && ships.length >= 3 && choices.includes('aegis')) plan('aegis')
      if (choices.includes(escort) && afloat(escort) < 2) plan(escort)
      if (allies && !afloat('dlph')) plan(find('naval', 'dolphin'))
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
    !bonusMine &&
    (!danger || armor.length >= 2) &&
    (stock > 900 || (workers === 1 && (armor.length >= 1 || tech) && h.harvested >= 1200))
  )
    plan(miner)
  // A plane seen over the enemy's own runway also sets the air alert.
  // Do not answer a ground breakthrough with a string of Flak Tracks.
  const armouredAttack =
    soviet &&
    land &&
    threats.some(
      (r) =>
        products[r.type]!.group === 'vehicle' &&
        units[r.type]!.movement !== 'air' &&
        !tag(r.type, 'miner') &&
        f.armed(r),
    )
  if (
    armouredAttack &&
    numbers(tank) < 3 &&
    !bombardment &&
    !f.armedEnemies.some((r) => units[r.type]!.movement === 'air' && f.near(r))
  )
    plan(tank)
  if (
    (bombardment && my.filter((r) => mobileAA(f, r)).length < 2) ||
    (air &&
      (allies
        ? heavy && my.filter((r) => mobileAA(f, r)).length < 2 && count('tank') >= 3
        : count('antiair') < 4)) ||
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
    !bonusMine &&
    !addingRefinery
  )
    plan(miner)
  // Keep the first YR armoured group intact before diverting the factory
  // to raid transports, siege weapons or a blimp. Replace front-line losses.
  if (land && choices.includes('htnk') && choices.includes('tele') && armor.length < 24) {
    const heavy = numbers('htnk')
    plan(heavy >= 2 && numbers('tele') < Math.ceil(heavy / 3) ? 'tele' : 'htnk')
  }
  if (
    yr &&
    land &&
    soviet &&
    tank &&
    numbers(tank) < openingRhinos(f) &&
    (tick < 12000 || numbers(tank) < 2)
  )
    plan(tank)
  if (!danger && request.vehicle && armor.length >= 3 && workers >= 3 && stock >= 450)
    plan(request.vehicle)
  if (soviet && tech && workers >= 2 && (!land || armor.length >= 2)) {
    const relevant = (r: Row) => distance(r, f.objective) < 26 ** 2 || distance(r, f.home) < 30 ** 2
    const prisms = f.enemies.filter((r) => r.type === 'sref' && !r.combat?.shield && relevant(r))
    const { flak } = airDefenses(f)
    const heavyAA = flak.filter(relevant).length >= 4
    // Two escorting IFVs can screen a Prism just like fixed batteries.
    // Reassess as they separate so the factory can exploit a fresh gap.
    const exposedPrism = prisms.some((p) => flak.filter((g) => distance(g, p) < 10 ** 2).length < 2)
    if (
      choices.includes('zep') &&
      !heavyAA &&
      !danger &&
      !numbers('zep') &&
      (!prisms.length || (exposedPrism && numbers('schp'))) &&
      stock >= (workers >= 3 ? 750 : 2500) &&
      (!land || numbers(tank) >= 3) &&
      (numbers('schp') || tick > 14000 || stock >= 5500)
    )
      plan('zep')
    if (
      choices.includes('schp') &&
      numbers('schp') < (exposedPrism && armor.length >= 6 ? 2 : 1) &&
      (prisms.length ? exposedPrism : !heavyAA) &&
      stock >= (prisms.length ? 350 : 800) &&
      (!danger || prisms.length)
    )
      plan('schp')
  }
  // Keep the first Rhino attack fast. In a sustained fight a factory
  // replacing the fifth Rhino every time may never build a heavy tank.
  // Do not feed that investment to a visible mind-control screen.
  const reinforceHeavy =
    yr &&
    land &&
    soviet &&
    tech &&
    tick >= 12000 &&
    workers >= 3 &&
    numbers(tank) >= 3 &&
    stock >= 450 &&
    !danger &&
    !bombardment
  const control =
    reinforceHeavy &&
    f.armedEnemies.some(
      (r) =>
        tag(r.type, 'tether') &&
        !r.combat?.shield &&
        (distance(r, f.home) < 30 ** 2 || distance(r, f.objective) < 24 ** 2),
    )
  if (control && radar && !numbers(siege) && !numbers('schp')) plan(siege)
  if (yr && land && soviet && tank && numbers(tank) < 5 && !reinforceHeavy) plan(tank)
  // A half-paid Apocalypse can occupy the factory through an entire
  // counterattack. Keep the quicker replacement when under pressure.
  if (
    yr &&
    land &&
    soviet &&
    tech &&
    (numbers(tank) >= 4 || reinforceHeavy) &&
    !control &&
    (stock >= 900 ||
      (!armouredAttack &&
        !f.armedEnemies.some(
          (r) => (r.type === 'sref' || r.type === 'bfrt') && distance(r, f.home) <= 38 ** 2,
        ))) &&
    numbers('apoc') < (reinforceHeavy ? Math.min(3, Math.floor(numbers(tank) / 3)) : 1) &&
    choices.includes('apoc')
  )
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
    if (
      soviet &&
      tech &&
      count('tank') >= 4 &&
      !danger &&
      stock > 3500 &&
      !count('bomber') &&
      !f.armedEnemies.some((e) => tag(e.type, 'antiair') && distance(e, f.objective) < 20 ** 2)
    )
      plan(bomber)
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
