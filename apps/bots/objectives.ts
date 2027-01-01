import { building, ring } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import { passage } from './routes.js'
import { coverage, multipleRivals } from './column.js'
import { alliedFront } from './geography.js'
import { canFire } from './defense.js'
import { claimable, distance, type Front } from './front.js'

function alliedColumn(f: Front) {
  return f.teammates.filter(
    (r) =>
      f.products[r.type]!.group === 'vehicle' &&
      f.armed(r) &&
      f.units[r.type]!.movement !== 'air' &&
      !f.tag(r.type, 'miner'),
  )
}

export function supportingAttack(f: Front) {
  if (!f.teammates.length || distance(f.home, f.objective) < 32 ** 2) return false
  const near = alliedColumn(f).filter((r) => distance(r, f.objective) < 22 ** 2 && !f.near(r))
  // A nearby allied base should not be mistaken for an offensive column.
  return (
    near.length >= 3 &&
    !f.teammates.some((r) => f.profile[r.type]!.yard && distance(r, f.objective) < 24 ** 2)
  )
}

// Vehicles reach the same bend several decisions apart. A small change
// in the garrison at either base can otherwise send the tail of the
// column in the opposite direction. Read our own orders only.
export function columnTarget(
  f: Front,
  unit: Row,
  sites: Row[],
  turn: Point,
  wave: ReadonlySet<number>,
): Point | undefined {
  if (
    !f.teammates.length ||
    f.starts.length < 2 ||
    f.products[unit.type]!.group !== 'vehicle' ||
    distance(unit, turn) >= 8 ** 2 ||
    !wave.has(unit.id)
  )
    return
  const leads: Point[] = []
  for (const r of f.armor) {
    if (r === unit || !wave.has(r.id) || distance(unit, r) >= 23 ** 2) continue
    const mission = r.own!.status?.mission
    if (mission?.kind !== 'advance' || distance(unit, mission.target) <= 16 ** 2) continue
    const at = mission.target
    if (
      leads.some((p) => distance(p, at) < 4 ** 2) &&
      (sites.some((s) => distance(s, at) < 5 ** 2) ||
        f.starts.some((s) => distance(s, at) < 9 ** 2 && !f.visible(s)))
    )
      return at
    leads.push(at)
  }
  // The first arrivals can join a nearby allied column instead of
  // crossing the entire front to reach a marginally better target.
  if (
    distance(unit, f.objective) > 36 ** 2 &&
    !f.teammates.some((r) => f.profile[r.type]!.yard && distance(r, unit) < 22 ** 2) &&
    alliedColumn(f).filter((r) => distance(unit, r) < 18 ** 2).length >= 2
  )
    return sites.find((s) => distance(unit, s) < 32 ** 2)
  return undefined
}

// Two columns taking different roads can run into the same garrison
// several tanks apart. Let the lead vehicles wait outside contact for a
// partner moving towards the same objective. Never wait for a home guard.
export function waitForPartner(f: Front, column: Row[], waited: Map<number, number>) {
  if (!f.teammates.length || column.length < 3 || distance(f.home, f.objective) < 48 ** 2) return
  const gap = (r: Row) => distance(r, f.objective)
  if (gap(column[0]!) > 27 ** 2) return
  const front = column.filter((r) => gap(r) <= 27 ** 2 && !f.near(r) && !r.combat?.shield)
  if (!front.length || front.some((r) => f.armedEnemies.some((e) => distance(r, e) <= 12 ** 2))) return
  const since = Math.min(...front.map((r) => waited.get(r.id) ?? f.tick))
  if (f.tick - since >= 240) return
  const bases = f.teammates.filter((u) => f.profile[u.type]!.yard || f.profile[u.type]!.factory)
  const allies = alliedColumn(f).filter(
    (r) => gap(r) <= 43 ** 2 && !bases.some((p) => distance(p, r) < 19 ** 2),
  )
  if (allies.filter((r) => gap(r) <= 24 ** 2).length >= 2) return
  const following = allies.filter((r) => gap(r) > 27 ** 2)
  if (
    following.length < 2 ||
    (since === f.tick &&
      !following.some((r) => r.combat?.moving && distance(r.combat.moving, f.objective) < gap(r)))
  )
    return
  for (const r of front) {
    waited.set(r.id, since)
    if (!f.idle(r)) f.issue(r, 'order:stop')
    else f.assigned.add(r.id)
  }
}

// In a line of adjacent team starts, attacking the centre exposes both
// flanks. Compare the wings before committing to an unseen start, but
// leave a specific known target or a search after elimination alone.
function teamFront(f: Front) {
  const { starts, home, objective } = f
  if (
    !f.land ||
    !f.teammates.length ||
    starts.length < 2 ||
    f.visible(objective) ||
    !starts.some((p) => distance(p, objective) < 10 ** 2)
  )
    return
  const support = alliedColumn(f)
  function cost(p: Point) {
    const adjacent = starts.filter((q) => distance(p, q) > 10 ** 2 && distance(p, q) < 36 ** 2).length
    const covering = f.armedEnemies.filter(
      (r) => distance(p, r) < 18 ** 2 && !f.profile[r.type]!.worker,
    ).length
    const help = support.filter((r) => distance(p, r) < 22 ** 2 && !f.near(r)).length
    return (
      Math.sqrt(distance(home, p)) + 12 * adjacent + Math.min(30, covering * 4) - Math.min(24, help * 6)
    )
  }
  let score = cost(objective)
  for (const p of starts) {
    if (f.visible(p) || !f.connected('track', home, p)) continue
    const value = cost(p)
    if (value < score - 3) {
      f.objective = p
      score = value
    }
  }
}

// Do not steer the entire army at a remote captured derrick. Score a flank
// by its production value and local opposition, not the global enemy count.
export function objectives(f: Front) {
  const { enemies, home, units, profile, armedEnemies } = f
  const sites = enemies.filter((r) => profile[r.type]!.priority)
  if (!sites.length) {
    const priority = f.mapPlan?.chooseFront?.(f, alliedColumn(f))
    if (priority) f.objective = priority
    else teamFront(f)
    return []
  }
  const support = alliedColumn(f)
  // Index defenders by the nine-row bands they can threaten. Preserve
  // observation order for identical floating-point sums and target ties.
  const bands: { x: number; y: number; weight: number }[][] = []
  for (const e of armedEnemies) {
    if (profile[e.type]!.worker) continue
    const defender = { x: e.x, y: e.y, weight: Math.min(9, units[e.type]!.cost / 100) }
    const band = Math.floor(e.y / 9)
    for (let i = Math.max(0, band - 1); i <= band + 1; i++) (bands[i] ??= []).push(defender)
  }
  function cost(r: Row) {
    const importance = profile[r.type]!.priority
    let guard = 0
    for (const defender of bands[Math.floor(r.y / 9)] ?? [])
      if (distance(r, defender) < 9 ** 2) guard += defender.weight
    // Prefer the front where a partner already has a column in contact.
    let help = 0
    for (const u of support) if (distance(u, r) < 18 ** 2) help++
    return (
      Math.sqrt(distance(r, home)) +
      guard -
      importance +
      (r.hp / r.maxHp) * 10 -
      (help >= 2 ? Math.min(24, help * 5) : 0)
    )
  }
  const targets = sites.map((r) => ({ r, cost: cost(r) })).sort((a, b) => a.cost - b.cost)
  // A broken bridge may isolate only one of several opponents. Keep
  // every site in the air/naval list, but send the land column to a
  // connected front while the engineers work on the other one.
  let first = targets[0]?.r
  if (first && f.land && !f.connected('track', home, f.center(first))) {
    first = targets.find(({ r }) => f.connected('track', home, f.center(r)))?.r ?? first
  }
  if (first) f.objective = f.center(first)
  return targets.map((t) => t.r)
}

// Use only visible contacts. Move a small reserve to the partner's line,
// leaving two vehicles at home. Never recall an offensive wave to do so.
export function reinforce(f: Front, wave: ReadonlySet<number>) {
  const ally = alliedFront(f, true)
  if (!ally) return
  const reserve = f.armor.filter(
    (r) =>
      !wave.has(r.id) &&
      !r.combat?.deployed &&
      r.hp * 2 >= r.maxHp &&
      f.near(r) &&
      !f.assigned.has(r.id) &&
      !f.tag(r.type, 'robot') &&
      r.own!.status?.mission?.kind !== 'service',
  )
  const target = ally.attackers[0]!
  const committed = f.armor.filter(
    (r) =>
      !wave.has(r.id) &&
      !f.near(r) &&
      (distance(r, ally.yard) < 15 ** 2 ||
        (r.own!.status?.mission?.kind === 'advance' &&
          distance(r.own!.status.mission.target, ally.yard) < 16 ** 2)),
  )
  const need = Math.max(0, 3 - committed.length)
  if (!need) return
  if (
    reserve.length < need + 2 &&
    f.h.credits >= 2500 &&
    (f.miners.length >= 2 || f.h.credits >= 4500) &&
    f.has('factory')
  )
    f.plan(f.find('vehicle', 'tank') ?? f.find('infantry', 'basic'))
  const squad = reserve
    .filter(
      (r) =>
        !f.assigned.has(r.id) &&
        canFire(f, r, target) &&
        f.connected(f.units[r.type]!.movement, r, target),
    )
    .sort((a, b) => distance(a, target) - distance(b, target))
  for (const r of squad.slice(0, Math.max(0, Math.min(reserve.length - 2, need)))) {
    const m = r.own!.status?.mission
    if (m?.kind === 'advance' && distance(m.target, target) <= 6 ** 2) f.assigned.add(r.id)
    else f.move(r, target, true)
  }
}

// When both field income and the armoured force are gone, avoid
// keeping every rifleman on an empty mining run. Let one scout the
// unseen fringe of a cleared base from reachable land, including a
// nearby shore. Only an actual sighting can become an attack target.
export function sweepBase(f: Front, targets: Row[]) {
  const { h, starts } = f
  if (
    f.tick < 27000 ||
    !f.land ||
    h.satellite ||
    !h.harvested ||
    h.credits >= 300 ||
    h.fields.length ||
    h.fundsPerPeriod ||
    f.threats.length ||
    f.armor.length ||
    f.armedEnemies.some((e) => !f.tag(e.type, 'miner') && !f.tag(e.type, 'worker'))
  )
    return
  const r = f.force.find((u) => f.tag(u.type, 'basic') && !u.combat?.deployed && !f.assigned.has(u.id))
  if (!r) return
  const mission = r.own!.status?.mission
  if (mission?.kind === 'advance') {
    f.assigned.add(r.id)
    return
  }
  if (targets.length) {
    // A flash of contact with an engineer may have interrupted the
    // search. Resume on a visible nearby structure within firing reach.
    const site = targets.find(
      (e) =>
        distance(r, e) <= 22 ** 2 &&
        !e.combat?.c4 &&
        !e.combat?.construction?.reverse &&
        canFire(f, r, e),
    )
    if (site && f.idle(r)) f.issue(r, 'order:attack', { target: site.id })
    return
  }
  if (f.tick % 450 || !f.idle(r)) return
  for (const start of starts) {
    if (!f.visible(start) || !f.connected('foot', r, start)) continue
    for (let n = 1; n <= 16; n++) {
      for (const p of ring(start, 1, 1, n)) {
        const tile = f.b.tiles[p.y]?.[p.x]
        if (!tile || !f.b.terrain[tile]!.air || f.visible(p)) continue
        const at = f.approach(r, p, 2)
        if (!at || distance(at, r) < 4 || f.blocked().has(at.y * f.b.width + at.x)) continue
        if (f.armedEnemies.some((e) => distance(e, at) <= (f.profile[e.type]!.range + 2) ** 2)) continue
        f.move(r, at, true)
        return
      }
    }
  }
}

export function protectMines(f: Front, wave: ReadonlySet<number>) {
  const { mines, force, tag, home, armedEnemies, assigned } = f
  const protectedFields: Point[] = []
  let guards = 0
  for (const mine of mines) {
    // A miner crossing a short front shouldn't pull each fresh tank
    // or Initiate through the opposing line after it.
    if (distance(mine, home) < 12 ** 2 || f.beyondLine(mine)) continue
    const slave = f.profile[mine.type]!.slaveMine
    const attackers = armedEnemies.filter((e) => distance(mine, e) < 12 ** 2 && !f.beyondLine(e))
    if (!slave) {
      if (
        guards >= 2 ||
        protectedFields.some((p) => distance(mine, p) < 10 ** 2) ||
        f.threats.some((e) => f.near(e)) ||
        attackers.some((e) => building(f.products[e.type]!))
      )
        continue
      const reserve = f.armor.filter(
        (r) => !wave.has(r.id) && !assigned.has(r.id) && !f.tag(r.type, 'robot'),
      )
      if (reserve.length < (attackers.length ? 3 : 6)) continue
      // Guard a live patch on our side of the front, not the empty truck
      // all the way to a hostile starting position.
      if (
        !attackers.length &&
        (distance(mine, home) < 15 ** 2 ||
          !f.h.fields.some((p) => distance(p, mine) < 6 ** 2) ||
          f.starts.some((p) => distance(p, mine) < 18 ** 2))
      )
        continue
      const escorts = reserve
        .filter(
          (r) =>
            !r.combat?.deployed &&
            r.hp * 2 >= r.maxHp &&
            (tag(r.type, 'tank') || ['mgtk', 'ytnk', 'ttnk'].includes(r.type)) &&
            distance(r, mine) < (attackers.length ? 34 : 23) ** 2 &&
            f.connected(f.units[r.type]!.movement, r, mine) &&
            // A guard trapped behind the base's own buildings cannot
            // cover a distant miner. Keep the post for a reachable escort.
            !!f.roads.approach(r, mine, 7),
        )
        .sort((a, b) => distance(a, mine) - distance(b, mine))
      for (const r of escorts.slice(
        0,
        Math.min(2 - guards, reserve.length - 2, attackers.length ? 2 : 1),
      )) {
        const victim = attackers.find(
          (e) => canFire(f, r, e) && !tag(e.type, 'worker') && !tag(e.type, 'miner'),
        )
        const order = r.own!.order
        if (victim) {
          if (order.kind !== 'attack' || order.target !== victim.id)
            f.issue(r, 'order:attack', { target: victim.id })
        } else if (distance(mine, r) > 7 ** 2) {
          const spot = [...ring(mine, 1, 1, 4)]
            .filter(
              (p) =>
                !f.blocked().has(p.y * f.b.width + p.x) && f.connected(f.units[r.type]!.movement, r, p),
            )
            .sort((a, b) => distance(a, f.objective) - distance(b, f.objective))[0]
          if (!spot) continue
          const m = r.own!.status?.mission
          if (m?.kind !== 'advance' || distance(m.target, mine) > 7 ** 2) f.move(r, spot, true)
        }
        assigned.add(r.id)
        protectedFields.push(mine)
        guards++
      }
      continue
    }
    const escort = force
      .filter(
        (r) =>
          !assigned.has(r.id) &&
          (tag(r.type, 'basic') || tag(r.type, 'mutant')) &&
          f.connected(f.units[r.type]!.movement, r, mine),
      )
      .sort((a, b) => distance(a, mine) - distance(b, mine))
    // Two guards crossing a bend may keep swapping destinations as the
    // nearest one changes. Preserve both marches until a route fails or
    // the mine actually needs help. No saved association outlives a move.
    const lead = escort[0]?.own?.status?.mission
    if (
      !attackers.length &&
      escort.length > 1 &&
      lead?.kind === 'advance' &&
      mines.some((m) => m !== mine && f.profile[m.type]!.slaveMine && !distance(lead.target, m))
    ) {
      const enRoute = escort.find((r) => {
        const status = r.own!.status
        return (
          !status?.pathBlocked &&
          status?.mission?.kind === 'advance' &&
          !distance(status.mission.target, mine)
        )
      })
      if (enRoute) {
        assigned.add(enRoute.id)
        continue
      }
    }
    for (const r of escort.slice(0, attackers.length ? 2 : 1)) {
      // An isolated defensive escort must not chase a miner into a turret.
      const local = f.contested && attackers.length ? f.shortRoute(r, 16) : undefined
      const victim = attackers.find(
        (e) =>
          canFire(f, r, e) && (!local || distance(r, e) <= f.profile[r.type]!.range ** 2 || local(e)),
      )
      const order = r.own!.order
      if (victim) {
        assigned.add(r.id)
        if (order.kind !== 'attack' || order.target !== victim.id)
          f.issue(r, 'order:attack', { target: victim.id })
      } else if (distance(r, mine) > 6 ** 2) f.move(r, mine, true)
      else if (!attackers.length) assigned.add(r.id)
    }
  }
}

export type MineRaid = Point & { ids: number[]; until: number }

// Dispatch just a pair. Keep the location of the ore, not a reference
// to a truck that might have warped back under its own towers.
export function harass(
  f: Front,
  wave: ReadonlySet<number>,
  allow: boolean,
  raid?: MineRaid,
  probe?: Point,
): MineRaid | undefined {
  const { enemies, tag, armor, threats, assigned } = f
  if (f.style === 'classic' || (!allow && !raid && !probe && wave.size < 2)) return
  const targets = enemies.filter(
    (r) =>
      !r.combat?.shield &&
      !r.combat?.phasing &&
      (f.profile[r.type]!.miner || f.profile[r.type]!.slaveMine),
  )
  if (!raid && ((!targets.length && !probe) || threats.length || armor.length < (probe ? 3 : 4))) return
  // Keep detachments within recall distance when several independent
  // rivals can reach us. A pair should not strand a small spearhead.
  const contested = multipleRivals(f)
  // A passing scout or an AA battery cannot protect a harvester.
  // Stay away from tanks, deployed infantry and overlapping ground fire.
  const cover = f.armedEnemies.flatMap((e) => {
    if (f.profile[e.type]!.miner || f.profile[e.type]!.slaveMine || tag(e.type, 'scout')) return []
    const zone = coverage(f, e)
    return zone ? [zone] : []
  })
  const exposed = (at: Point) => {
    let danger = 0
    for (const z of cover) {
      if (distance(at, z.at) >= Math.max(8, z.range + 1) ** 2) continue
      danger += z.weight
      if (danger >= 10) return false
    }
    return true
  }
  const active = (p: Point) => f.h.fields.some((h) => distance(h, p) <= 6 ** 2)
  const available = armor.filter(
    (r) =>
      !assigned.has(r.id) &&
      (tag(r.type, 'tank') || tag(r.type, 'magnet') || ['mgtk', 'ytnk', 'ttnk'].includes(r.type)),
  )
  const route = passage(f, 'track', 'assault')
  // One opening patrol can challenge a public seam before a truck
  // has been spotted. Use the same recall, cover and loss checks as
  // a normal raid. Do not peel vehicles off a committed column.
  if (!raid && probe && !wave.size && exposed(probe) && distance(f.home, probe) > 22 ** 2) {
    const pair = available
      .filter(
        (r) =>
          f.idle(r) &&
          r.hp * 4 >= r.maxHp * 3 &&
          f.near(r) &&
          f.connected(f.units[r.type]!.movement, r, probe) &&
          route(r, probe) === probe,
      )
      .slice(0, 2)
    if (pair.length === 2 && distance(pair[0]!, pair[1]!) < 18 ** 2) {
      const path = f.roads.path(pair[0]!, probe)
      if (path && path.length < 100 && path.every(exposed)) {
        raid = {
          x: probe.x,
          y: probe.y,
          ids: pair.map((r) => r.id),
          until: f.tick + Math.min(2100, 600 + path.length * 22),
        }
      }
    }
    if (!raid && !allow) return
  }
  const attack = (pair: Row[], target: Row) => {
    for (const r of pair) {
      const order = r.own!.order
      if (order.kind !== 'attack' || order.target !== target.id)
        f.issue(r, 'order:attack', { target: target.id })
      else assigned.add(r.id)
    }
  }
  if (raid) {
    const pair = available.filter((r) => raid.ids.includes(r.id))
    if (!pair.length) return
    if (
      pair.length === 2 &&
      f.tick < raid.until &&
      !threats.some((e) => f.near(e) && (f.attackers.has(e.id) || distance(e, f.home) < 10 ** 2)) &&
      pair.every((r) => r.hp * 3 >= r.maxHp && !r.own!.status?.pathBlocked) &&
      exposed(raid)
    ) {
      const victim = targets.find(
        (t) =>
          distance(t, raid) < 10 ** 2 &&
          pair.every((r) => distance(r, t) <= 42 ** 2) &&
          exposed(t) &&
          pair.every((r) => canFire(f, r, t) && route(r, t) === t),
      )
      if (victim) {
        attack(pair, victim)
        return raid
      }
      // Wait briefly at a live patch for the next load. Do not follow
      // an empty vehicle into a base, even with satellite vision.
      const scouting = f.mapPlan?.contest && distance(raid, f.mapPlan.contest) === 0 && !f.visible(raid)
      if ((active(raid) || scouting) && pair.every((r) => route(r, raid) === raid)) {
        for (const r of pair) {
          if (distance(r, raid) > 6 ** 2) f.move(r, raid, !!scouting)
          else if (!f.idle(r)) f.issue(r, 'order:stop')
          else assigned.add(r.id)
        }
        return raid
      }
    }
    for (const r of pair) {
      if (!wave.has(r.id)) f.regroup(r)
      else if (!f.idle(r)) f.issue(r, 'order:stop')
    }
    return
  }
  if (available.length < 2) return
  const choices = targets
    .filter(exposed)
    .sort(
      (a, b) =>
        Number(f.profile[b.type]!.miner) - Number(f.profile[a.type]!.miner) ||
        distance(a, f.home) - distance(b, f.home),
    )
  // Take a passing opportunity with a nearby pair from an advancing
  // column. A detachment from home needs a real patch for a longer trip.
  for (const prey of choices) {
    const limit = !contested && active(prey) ? 70 : 42
    const candidates = available
      .filter(
        (r) =>
          (wave.has(r.id)
            ? !f.near(r) &&
              (!contested || wave.size >= 6) &&
              distance(r, prey) <= (contested ? 12 : 18) ** 2 &&
              r.own!.order.kind !== 'attack' &&
              !r.combat?.shield
            : allow && f.idle(r) && distance(r, prey) <= limit ** 2) &&
          r.hp * 3 >= r.maxHp * 2 &&
          canFire(f, r, prey) &&
          f.connected(f.units[r.type]!.movement, r, prey) &&
          route(r, prey) === prey,
      )
      .sort((a, b) => distance(a, prey) - distance(b, prey))
    // Do not send a lone reserve to catch up with the vanguard.
    const front = candidates.filter((r) => wave.has(r.id))
    const pair = (front.length >= 2 ? front : candidates.filter((r) => !wave.has(r.id))).slice(0, 2)
    if (pair.length < 2) continue
    if (pair.every((r) => distance(r, prey) <= 42 ** 2)) attack(pair, prey)
    else for (const r of pair) f.move(r, prey)
    return { x: prey.x, y: prey.y, ids: pair.map((r) => r.id), until: f.tick + (contested ? 1050 : 1800) }
  }
  return undefined
}

function unknown(f: Front, from: Row, at: Point) {
  const tile = f.b.tiles[at.y]?.[at.x]
  const move = f.units[from.type]!.movement
  return tile && f.b.terrain[tile]![move] && !f.visible(at) && f.connected(move, from, at)
}

// Once a known base is cleared, fan out towards undiscovered resources
// (especially mobile slave miners), then sweep the surrounding terrain.
export function search(f: Front, r: Row) {
  const { starts, b, tick } = f
  if (!starts.length || f.h.satellite) return
  const center = starts[r.id % starts.length]!
  if (!f.visible(center)) return
  const phase = Math.floor(tick / 900) + r.id
  const n = b.minerals.length
  for (let j = 0; j < 32 && n; j++) {
    const p = b.minerals[(phase * 37 + j * 19) % n]!
    if (unknown(f, r, p)) return p
  }
  // A remote derrick may still have a garrison after the starting
  // base falls. The briefing supplies locations, never current owners.
  for (let j = 0; j < b.sites.length; j++) {
    const site = b.sites[(phase + j) % b.sites.length]!
    const box = f.products[site.type]!
    if (!claimable(box) || f.visible(site)) continue
    for (const p of ring(site, box.width, box.height)) if (unknown(f, r, p)) return p
  }
  for (let i = 0; i < 3; i++) {
    const radius = 10 * (((phase + i) % 3) + 1)
    const points = [...ring(center, 1, 1, radius)]
    for (let j = 0; j < points.length; j += 6) {
      const p = points[(phase * 17 + j) % points.length]!
      if (unknown(f, r, p)) return p
    }
  }
  return undefined
}
