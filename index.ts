import type { BotPlugin } from '@ra2remake/engine/apps/local-match.js'
import { botRevision, defaultStrategy, createBot } from './apps/bots/roster.js'
export { isStrategy, defaultStrategy } from './apps/bots/roster.js'
// Selecting a controller changes player inputs only. It must never enter a content lock.
export const controllers = Object.freeze({
  id: 'lab:bots',
  version: '1.0.0',
  botRevision,
  defaultStrategy,
  createBot,
} satisfies BotPlugin & { id: string; version: string })
