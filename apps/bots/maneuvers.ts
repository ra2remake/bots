import { building, CELL, ring, type staticRegions } from '@ra2remake/engine/modules/tactics/api.js'
import type { Point, Row } from '@ra2remake/engine/modules/tactics/api.js'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import { check, integer, record, type Json } from '@ra2remake/engine/packages/contracts/data.js'
import { placementMask, type PlacementMask, type Briefing } from '@ra2remake/engine/apps/briefing.js'

type Attempt = { key: string; at: number; cell: number; tries: number }
const distance = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

// An accepted order can still fail to find a path or a firing position.
// Track actual progress at the issuing seat, and avoid paying for identical
// path searches every decision while a bottleneck is blocked.
export class Maneuvers {
  private attempts = new Map<number, Attempt>()
  private contacts = new Map<number, Row>()
  private blocked: PlacementMask | undefined
  constructor(
    private readonly b: Briefing,
    private readonly routes: ReturnType<typeof staticRegions>,
  ) {}
  save(): Json {
    return [...this.attempts].map(([entity, a]) => ({ entity, ...a }))
  }
  restore(value: Json) {
    check(Array.isArray(value), 'INVALID_MANEUVER_MEMORY')
    this.attempts.clear()
    for (const v of value) {
      check(record(v) && typeof v.key === 'string', 'INVALID_ATTEMPT')
      this.attempts.set(integer(v.entity, 'entity', 1), {
        at: integer(v.at, 'attempt.at'),
        cell: integer(v.cell, 'attempt.cell', 0, this.b.width * this.b.tiles.length - 1),
        key: v.key,
        tries: integer(v.tries, 'attempt.tries', 1, 10),
      })
    }
  }
  observe(rows: readonly Row[], tick: number) {
    this.contacts.clear()
    for (const row of rows) this.contacts.set(row.id, row)
    this.blocked = undefined
    for (const [id, data] of this.attempts)
      if (!this.contacts.get(id)?.own || tick - data.at > 450) this.attempts.delete(id)
  }
  private alternative(unit: Row, goal: Point, tries: number, min = 0, max = 0) {
    const { width, products, units, terrain, tiles } = this.b
    const movement = units[unit.type]!.movement
    const def = 'type' in goal && typeof goal.type === 'string' ? products[goal.type] : undefined
    const w = def?.width ?? 1,
      h = def?.height ?? 1
    const reachable = this.routes(movement)
    const r = min ? Math.min(Math.floor(max), Math.ceil(min) + 2) : Math.min(4, tries)
    let spot: Point | undefined,
      best = Infinity
    this.blocked ??= placementMask(this.b, [...this.contacts.values()], [])
    for (const p of ring(goal, w, h, r)) {
      const tile = tiles[p.y]?.[p.x]
      if (
        !tile ||
        !terrain[tile]![movement] ||
        !reachable(unit, p) ||
        (movement !== 'air' && this.blocked.has(p.y * width + p.x))
      )
        continue
      if (min) {
        const dx = Math.max(0, goal.x - p.x, p.x - goal.x - w + 1)
        const dy = Math.max(0, goal.y - p.y, p.y - goal.y - h + 1)
        if (dx * dx + dy * dy > max * max || dx * dx + dy * dy < min * min) continue
      }
      const score = distance(unit, p)
      if (!score || score >= best) continue
      best = score
      spot = p
    }
    return spot
  }
  resolve(order: PlayerIntent, tick: number): PlayerIntent | undefined {
    const { type, payload } = order
    const id = payload.entity
    if (typeof id !== 'number') return order
    const unit = this.contacts.get(id)
    if (!unit?.own) return order
    const target = this.contacts.get(Number(payload.target))
    const moving = type === 'order:advance' || type === 'order:move'
    if (
      !moving &&
      type !== 'order:enter' &&
      !(type === 'order:attack' && target && building(this.b.products[target.type]!))
    )
      return order
    const cell = unit.y * this.b.width + unit.x
    const key = type + ' ' + (target?.id ?? String(payload.x) + ' ' + payload.y)
    const old = this.attempts.get(id)
    const same = old && old.cell === cell && old.key === key && tick - old.at <= 450
    if (same && tick - old.at < Math.min(300, old.tries * 45)) return
    const tries = same ? Math.min(10, old.tries + 1) : 1
    this.attempts.set(id, { key, cell, tries, at: tick })
    if (moving) {
      const goal = { x: Number(payload.x), y: Number(payload.y) }
      if (!distance(unit, goal)) return
      if (tries >= 3) {
        const at = this.alternative(unit, goal, tries - 2)
        if (at) return { type, payload: { entity: id, ...at } }
      }
    } else if (target && type === 'order:enter' && tries >= 3) {
      const at = this.alternative(unit, target, tries - 2)
      if (at) return { type: 'order:move', payload: { entity: id, ...at } }
    } else if (target && type === 'order:attack') {
      const def = this.b.products[unit.type]!
      const weapon = def.landTarget === 'secondary' ? def.secondary : this.b.units[unit.type]!.weapons[0]
      if (weapon) {
        const min = this.b.weapons[weapon]!.minimum / CELL
        const footprint = this.b.products[target.type]!
        const dx = Math.max(0, target.x - unit.x, unit.x - target.x - footprint.width + 1)
        const dy = Math.max(0, target.y - unit.y, unit.y - target.y - footprint.height + 1)
        if (min && dx * dx + dy * dy < min * min) {
          if (unit.own.order.kind === 'move' && !unit.own.status?.mission) return
          const at = this.alternative(unit, target, tries, min, this.b.guns[weapon]!.range / CELL)
          if (at) return { type: 'order:move', payload: { entity: id, ...at } }
        }
      }
    }
    return order
  }
}
