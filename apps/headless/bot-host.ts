import { Worker } from 'node:worker_threads'
import type { PlayerIntent } from '@ra2remake/engine/packages/contracts/protocol.js'
import { check } from '@ra2remake/engine/packages/contracts/data.js'
import { defaultStrategy } from '../bots/roster.js'
import type { Commander, Briefing } from '../bot.js'

export class IndependentBot {
  readonly #worker: Worker
  #pending = false
  #error: Error | undefined
  #promise: { tick: number; resolve: () => void; reject: (error: Error) => void } | undefined
  constructor(
    private readonly seat: Commander,
    map: Briefing,
    private readonly cadence = 15,
    strategy: string = defaultStrategy,
  ) {
    this.#worker = new Worker(new URL('./bot-worker.js', import.meta.url), {
      workerData: { map, cadence, strategy },
    })
    this.#worker.on('message', ({ tick, intents }: { tick: number; intents: PlayerIntent[] }) => {
      const waiting = this.#promise
      if (!waiting) return
      this.#promise = undefined
      this.#pending = false
      try {
        check(tick === waiting.tick && this.seat.output.query().nextTick === tick, 'STALE_OBSERVATION')
        for (const intent of intents) this.seat.input.submit(intent)
        waiting.resolve()
      } catch (error) {
        waiting.reject(error as Error)
      }
    })
    const reject = (error: Error) => {
      this.#error = error
      this.#promise?.reject(error)
      this.#pending = false
      this.#promise = undefined
    }
    this.#worker.on('error', (error) => reject(error as Error))
    this.#worker.on('exit', () => reject(new Error('WORKER_CLOSED')))
  }
  async step(tick: number) {
    if (tick % this.cadence) return
    check(!this.#pending, 'BUSY_BOT')
    if (this.#error) throw this.#error
    const view = this.seat.output.query()
    check(view.nextTick === tick, 'STALE_OBSERVATION')
    this.#pending = true
    return new Promise<void>((resolve, reject) => {
      this.#promise = { tick, resolve, reject }
      this.#worker.postMessage(view)
    })
  }
  async close() {
    await this.#worker.terminate()
  }
}
