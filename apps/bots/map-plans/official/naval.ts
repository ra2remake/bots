import { chart, p, slot } from './chart.js'

// The alternative Naval War rules on these five maps leave a land route.
// Bridges need a larger column. Shared coasts can use smaller groups with
// naval support, leaving the shipyard enough cash for the first destroyer.
export const inland: ReadonlyMap<string, number> = new Map([
  ['world:825966e77d9d4ace', 9], // 036 · 拯救行动，两端城镇的守军多
  ['world:9cf291427903b156', 7], // 070 · 正面冲突，二三号之间的陆路
  ['world:78b212107ff9da51', 8], // 080 · 西伯利亚荒原，两片海域间的桥
  ['world:fab895fc23202fc7', 9], // 108 · 狂野战区，内陆油田和多座桥
  ['world:263094c17a0940b2', 7], // 112 · 白令海峡，东侧陆路较短
])

// Coordinates follow physical editor slots, in order. See chart.ts for defaults.
// prettier-ignore
export const naval = [
  // 21 · 深水炸弹  各岛先采宝石，船厂朝共用外海延伸，运输队分赴离岛油井。
  chart('world:6843c6d136f1f785', 'xmp10s4', 'navalwar', [
    slot(125, 81, { gems: p(132, 79), landing: p(97, 90), coasts: [[p(116, 88), [2, 3, 4]]] }),
    slot(84, 40, { gems: p(80, 33), landing: p(112, 51), coasts: [[p(72, 48), [1, 3, 4]]] }),
    slot(44, 87, { gems: p(32, 84), landing: p(71, 79), coasts: [[p(44, 73), [1, 2, 4]]] }),
    slot(80, 124, { gems: p(77, 133), landing: p(56, 116), coasts: [[p(91, 132), [1, 2, 3]]] }),
  ]),
  // 46 · 阿拉斯加油矿  双岛先探宝石，船厂对准外海，优先输送工程师到不同的油岛。
  chart('world:f22f8cdd20eef1cf', 'xmp21s2', 'navalwar', [
    slot(67, 81, { gems: p(68, 69), landing: p(98, 79), coasts: [[p(84, 81), [2]]] }),
    slot(135, 102, { gems: p(152, 106), landing: p(119, 139), coasts: [[p(119, 97), [1]]] }),
  ]),
]
