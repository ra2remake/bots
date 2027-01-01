import { partners, type Point } from '@ra2remake/engine/modules/tactics/api.js'
import type { Briefing } from '../../bot.js'
import type { Strategy } from '../roster.js'
import { arcticFront } from './arctic.js'
import { officialBooks, officialPlans } from './official/index.js'
import { opening, type MapBook, type Plan } from './plan.js'

export type { MapBook, Plan, Position } from './plan.js'

const p = (x: number, y: number) => ({ x, y })
// IDs are the engine's world IDs (first 16 hex digits of the map SHA-256).
// Rotated copies, 16-player derivatives and imports sharing a filename stay generic.
export const books: ReadonlyMap<string, MapBook> = new Map([
  [
    'world:1098b6556114e5a6',
    {
      name: 'xmp32s8',
      slots: [
        // Outer plateaus have their own jewels. Intercept in the basin rather
        // than crossing two ramps with an undefended construction vehicle.
        { spawn: p(39, 82), gems: p(27, 92), build: p(28, 91), contest: p(82, 90) },
        { spawn: p(88, 34), gems: p(99, 26), contest: p(91, 79) },
        { spawn: p(151, 119), gems: p(164, 107), build: p(161, 109), contest: p(105, 96) },
        {
          spawn: p(87, 157),
          mine: p(78, 146),
          relocation: { phase: 'escort', at: p(92, 99) },
          contest: p(92, 99),
        },
        { spawn: p(50, 121), gems: p(59, 115), contest: p(83, 96) },
        { spawn: p(119, 152), gems: p(110, 169), build: p(112, 162), contest: p(100, 99) },
        {
          spawn: p(146, 76),
          mine: p(158, 81),
          relocation: { phase: 'refinery', at: p(101, 82) },
          contest: p(103, 86),
        },
        { spawn: p(120, 83), relocation: { phase: 'start', at: p(103, 89) }, contest: p(103, 89) },
      ],
    },
  ],
  [
    'world:aa6c1300fc1eeec7',
    {
      name: 'xmp22s8',
      chooseFront: arcticFront,
      slots: [
        {
          spawn: p(72, 210),
          build: p(49, 191),
          gems: p(49, 191),
          claim: p(58, 183),
          second: p(113, 154),
        },
        {
          spawn: p(32, 165),
          build: p(49, 191),
          gems: p(49, 191),
          mine: p(19, 163),
          claim: p(58, 183),
          second: p(86, 127),
        },
        { spawn: p(45, 136), claim: p(86, 127), second: p(85, 89) },
        { spawn: p(100, 192), claim: p(113, 154), second: p(151, 156) },
        { spawn: p(195, 107), claim: p(160, 111), second: p(161, 146) },
        { spawn: p(130, 54), claim: p(125, 89), second: p(95, 79) },
        {
          spawn: p(162, 30),
          build: p(197, 52),
          gems: p(197, 52),
          mine: p(162, 19),
          claim: p(187, 61),
          second: p(125, 89),
        },
        {
          spawn: p(210, 74),
          build: p(197, 52),
          gems: p(197, 52),
          claim: p(187, 61),
          second: p(160, 111),
        },
      ],
    },
  ],
  [
    'world:208cd7fa71dc827c',
    {
      name: 'xmp08t2',
      slots: [
        {
          spawn: p(27, 50),
          build: p(40, 29),
          gems: p(40, 29),
          port: p(44, 52),
          flank: p(68, 88),
          // Observe the outer edge. The inner entrance is in range
          // of a sentry at the southern refinery.
          contest: p(68, 96),
        },
        {
          spawn: p(82, 87),
          build: p(75, 97),
          gems: p(75, 97),
          port: p(80, 67),
          flank: p(50, 37),
          // The direct approach at (40,32) is a cliff. Aim at the
          // narrow western entrance to the jewel field instead.
          contest: p(36, 33),
        },
      ],
    },
  ],
  [
    'world:fda257a6b0cdf0a9',
    {
      name: 'xmp06t2',
      slots: [
        {
          spawn: p(38, 73),
          claim: p(53, 54),
          gate: p(54, 57),
          build: p(48, 91),
          mine: p(48, 91),
          flank: p(42, 39),
        },
        {
          spawn: p(71, 37),
          claim: p(53, 54),
          gate: p(54, 53),
          build: p(60, 20),
          mine: p(60, 20),
          flank: p(68, 71),
        },
      ],
    },
  ],
  [
    'world:bf66f8ea4ca023cc',
    {
      name: 'bldfeud',
      slots: [
        // The two lateral hills split the approach. Pass the central sentry
        // on the flat side of the opponent's rear ore instead of climbing it.
        { spawn: p(36, 77), build: p(58, 75), mine: p(57, 75), flank: p(51, 33) },
        { spawn: p(77, 36), build: p(68, 30), mine: p(64, 24), flank: p(64, 76) },
      ],
    },
  ],
  [
    'world:2c922ac63feecfba',
    {
      name: 'dryheat',
      slots: [
        {
          spawn: p(43, 86),
          claim: p(58, 108),
          second: p(13, 67),
          build: p(27, 80),
          mine: p(27, 80),
          contest: p(60, 66),
        },
        {
          spawn: p(45, 44),
          claim: p(13, 67),
          second: p(65, 11),
          build: p(24, 61),
          gems: p(24, 61),
          contest: p(63, 60),
        },
        {
          spawn: p(85, 44),
          claim: p(65, 11),
          second: p(111, 57),
          build: p(102, 51),
          mine: p(102, 51),
          contest: p(66, 60),
        },
        {
          spawn: p(84, 83),
          claim: p(111, 57),
          second: p(58, 108),
          build: p(96, 64),
          gems: p(96, 64),
          contest: p(65, 65),
        },
      ],
    },
  ],
  [
    'world:427bf97cbecdc4c7',
    {
      name: 'downtown',
      slots: [
        {
          spawn: p(61, 59),
          build: p(58, 71),
          gems: p(52, 81),
          claim: p(66, 54),
          second: p(88, 87),
          contest: p(85, 85),
        },
        {
          spawn: p(123, 121),
          build: p(126, 111),
          gems: p(132, 100),
          claim: p(116, 124),
          second: p(94, 93),
          contest: p(99, 98),
        },
        {
          spawn: p(61, 121),
          build: p(72, 125),
          gems: p(82, 130),
          claim: p(55, 113),
          second: p(88, 93),
          contest: p(85, 98),
        },
        {
          spawn: p(123, 59),
          build: p(113, 55),
          gems: p(101, 50),
          claim: p(127, 65),
          second: p(94, 87),
          contest: p(99, 85),
        },
      ],
    },
  ],
])
const cache = new WeakMap<Briefing, (Plan | undefined)[]>()
export function mapPlan(b: Briefing, style: Strategy, player: number): Plan | undefined {
  if (style !== 'adaptive' || b.front) return
  let plans = cache.get(b)
  if (!plans) {
    const book = books.get(b.mapId)
    if (!book) {
      const chart = officialBooks.get(b.mapId)
      if (!chart) return
      plans = officialPlans(b, chart)
      cache.set(b, plans)
      return plans[player - 1]
    }
    const { slots, ...options } = book
    const initial = b.starts.map((start) => {
      const index = slots.findIndex(({ spawn }) => spawn.x === start.x && spawn.y === start.y)
      return index < 0 ? undefined : { ...opening(b, slots[index]!), ...options, slot: index + 1 }
    })
    // Two Arctic partners share an outpost. Leave the shorter walk to
    // one crew and put the other on its own bridgehead's oil route.
    plans = initial.map((plan, i) => {
      if (!plan?.claim || !plan.second) return plan
      const site = plan.claim
      const gap = (a: Point) => (a.x - site.x) ** 2 + (a.y - site.y) ** 2
      if (
        initial.some(
          (q, j) =>
            q?.claim &&
            j !== i &&
            partners(b.teams, i + 1, j + 1) &&
            gap(q.claim) === 0 &&
            (gap(q.spawn) < gap(plan.spawn) || (gap(q.spawn) === gap(plan.spawn) && q.slot < plan.slot)),
        )
      ) {
        // If the outpost serves a shared gem field, let the second
        // partner cover its home ore rather than competing for jewels.
        const alternate = { ...plan, claim: plan.second }
        delete alternate.second
        delete alternate.gate
        if (plan.mine && plan.gems) {
          alternate.build = plan.mine
          delete alternate.gems
        }
        return alternate
      }
      return plan
    })
    cache.set(b, plans)
  }
  return plans[player - 1]
}

export function claimPriority(plan: Plan | undefined, at: Point) {
  if (!plan) return 0
  if (plan.claim?.x === at.x && plan.claim.y === at.y) return 28
  if (plan.second?.x === at.x && plan.second.y === at.y) return 12
  return 0
}
