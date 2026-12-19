import { parentPort, workerData } from 'node:worker_threads'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import type { Commander, Briefing } from '../bot.js'
import { createBot } from '../bots/roster.js'

// Only a public map description and the seat's filtered view cross the
// thread boundary. The private host is the sole issuer of player input.
const port = parentPort!
const { map, cadence, strategy } = workerData as { map: Briefing; cadence: number; strategy: string }
type View = ReturnType<Commander['output']['query']>
let view: View
const requests: PlayerIntent[] = []
const bot = createBot(
  strategy,
  { input: { submit: (intent) => requests.push(intent) }, output: { query: () => view } },
  map,
  cadence,
)
port.on('message', (snapshot: View) => {
  view = snapshot
  bot.step(snapshot.nextTick)
  port.postMessage({ tick: view.nextTick, intents: requests.splice(0) })
})
