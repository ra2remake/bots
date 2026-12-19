import { Showcase } from './showcase.js'
import { check } from '@ra2remake/engine/packages/contracts/data.js'
import type { Json } from '@ra2remake/engine/packages/contracts/data.js'
import { Bot } from '../bot.js'
import type { BotSeat, Briefing } from '../bot.js'
import { Vanguard } from './vanguard.js'
import { Adaptive } from './adaptive.js'
import { Marshal } from './marshal.js'

const strategies = {
  showcase: Showcase,
  classic: Bot,
  vanguard: Vanguard,
  marshal: Marshal,
  adaptive: Adaptive,
}
export type Strategy = keyof typeof strategies
export const defaultStrategy: Strategy = 'adaptive'
export const botRevision = 1
export const isStrategy = (id: string): id is Strategy => Object.hasOwn(strategies, id)
export interface Controller {
  readonly cadence: number
  step(tick: number): void
  save(): Json
  restore(data: Json): void
}
export function createBot(id: string, seat: BotSeat, map: Briefing, cadence = 15): Controller {
  check(isStrategy(id), 'UNKNOWN_BOT ' + id)
  // No session, grant management, subscriptions or unfiltered simulations.
  const port: BotSeat = { input: seat.input, output: { query: seat.output.query } }
  return new strategies[id](port, map, cadence)
}
