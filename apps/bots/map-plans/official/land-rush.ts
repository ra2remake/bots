import { chart, p, slot } from './chart.js'

// Coordinates follow physical editor slots, in order. See chart.ts for defaults.
// prettier-ignore
export const landRush = [
  // 8 · 防衛區爭奪  六辆车分采环形宝石带。一号默认原地展开，三号是队友时移到同一侧的另一处矿缘，互相掩护。
  chart('world:205a0395ba63830c', 'xmp25du', 'duel', [
    slot(116, 115, {
      settle: p(116, 115), gems: p(118, 116), contest: p(114, 92),
      cover: { ally: 3, settle: p(104, 87), gems: p(111, 94), build: p(111, 94), contest: p(114, 92) },
    }),
    slot(110, 121, { settle: p(96, 135), gems: p(103, 128), contest: p(104, 113) }),
    slot(117, 105, { settle: p(119, 87), gems: p(119, 91), contest: p(106, 106) }),
    slot(122, 109, { settle: p(140, 106), gems: p(130, 110), contest: p(118, 98) }),
    slot(97, 100, { settle: p(91, 103), gems: p(95, 110), contest: p(114, 104) }),
    slot(129, 127, { settle: p(123, 138), gems: p(115, 131), contest: p(128, 115) }),
  ]),
  // 27 · 冰天雪地  八车从盆地分散，六、八号争中间宝石，三号绕到南面普通矿的远侧，避开盆地出口。其余五家分采宝石。
  chart('world:85a2a0862efe3d82', 'xmp32du', 'duel', [
    slot(84, 84, { settle: p(34, 96), gems: p(30, 96), contest: p(58, 114) }),
    slot(84, 90, { settle: p(67, 117), gems: p(61, 117), contest: p(86, 92) }),
    slot(92, 98, { settle: p(103, 132), mine: p(96, 132), contest: p(93, 95) }),
    slot(99, 96, { settle: p(116, 162), gems: p(113, 165), contest: p(96, 94) }),
    slot(103, 91, { settle: p(157, 105), gems: p(161, 105), contest: p(100, 92) }),
    slot(98, 84, { settle: p(103, 79), gems: p(99, 88), contest: p(105, 28) }),
    slot(94, 81, { settle: p(97, 32), gems: p(97, 28), contest: p(94, 84) }),
    slot(86, 80, { settle: p(86, 80), gems: p(88, 83), contest: p(60, 114) }),
  ]),
  // 44 · 心臟地帶  四辆基地车分两岸散向不同矿区，按新基地位置重新分前哨和油井。
  chart('world:51a041c0fbb2405d', 'xmp05du', 'duel', [
    slot(90, 79, {
      settle: p(96, 71), mine: p(96, 68), claim: p(110, 78), second: p(141, 80), contest: p(76, 82),
    }),
    slot(92, 92, {
      settle: p(102, 113), mine: p(103, 117), claim: p(110, 78), second: p(141, 80), contest: p(88, 87),
    }),
    slot(74, 82, {
      settle: p(61, 82), mine: p(56, 77), claim: p(48, 93), second: p(29, 86), contest: p(90, 81),
    }),
    slot(76, 86, {
      settle: p(51, 107), mine: p(51, 109), claim: p(48, 93), second: p(29, 86), contest: p(76, 83),
    }),
  ]),
  // 51 · 雪谷  谷底远离资源，四辆车分别外移，优先能继续摆兵营和矿场的平台。
  chart('world:41c06d7d2089ed9b', 'xmp15du', 'duel', [
    slot(100, 99, { settle: p(69, 106), mine: p(73, 103), contest: p(63, 139) }),
    slot(92, 92, { settle: p(72, 72), mine: p(71, 74), contest: p(63, 95) }),
    slot(112, 105, { settle: p(136, 128), mine: p(133, 127), contest: p(133, 101) }),
    slot(118, 96, { settle: p(125, 92), mine: p(121, 97), contest: p(135, 61) }),
  ]),
  // 54 · 長征  两组基地车错开展开。二号位就近采矿，三号位前往西侧成片宝石，六号位转到南部矿带，与五号位结盟时留在近矿。
  chart('world:c90b2a427d384b24', 'xmp27du', 'duel', [
    slot(130, 122, { settle: p(133, 152), gems: p(136, 157), contest: p(168, 120) }),
    slot(141, 126, { settle: p(146, 129), mine: p(150, 122), contest: p(141, 160) }),
    slot(124, 119, { settle: p(90, 98), gems: p(83, 90), contest: p(83, 90) }),
    slot(138, 114, { settle: p(123, 77), mine: p(123, 79), contest: p(110, 109) }),
    slot(169, 161, { settle: p(170, 181), gems: p(169, 183), contest: p(170, 121) }),
    slot(170, 155, {
      settle: p(156, 208), mine: p(161, 208), contest: p(170, 121),
      cover: { ally: 5, settle: p(170, 155), mine: p(176, 160), build: p(176, 160), contest: p(170, 121) },
    }),
    slot(167, 128, { settle: p(193, 145), mine: p(195, 145), contest: p(170, 121) }),
    slot(167, 123, { settle: p(162, 88), mine: p(163, 84), contest: p(168, 114) }),
  ]),
  // 82 · 峽谷戰爭  一号在谷口宝石另一侧展开，避开二号出生地。二、三号各守一处近岸矿和水道。
  chart('world:bef3027fdeec01bd', 'xmp09du', 'duel', [
    slot(81, 94, { settle: p(100, 98), gems: p(92, 91), contest: p(73, 63) }),
    slot(77, 87, {
      settle: p(79, 47), mine: p(86, 44), contest: p(74, 78), coasts: [[p(79, 35), [1, 3]]],
    }),
    slot(101, 70, { settle: p(101, 70), mine: p(106, 70), coasts: [[p(104, 55), [1, 2]]] }),
  ]),
  // 85 · 馬里布懸崖  沿悬崖两侧分散展开，二号在家矿东侧留出车间，另外五家各取可达的矿台，不跨崖追宝石。
  chart('world:2ba513ace73802cb', 'xmp17du', 'duel', [
    slot(150, 131, { settle: p(102, 152), mine: p(98, 152), contest: p(146, 128) }),
    slot(150, 135, { settle: p(147, 141), mine: p(135, 143), contest: p(148, 118) }),
    slot(154, 138, { settle: p(157, 162), mine: p(158, 165), contest: p(180, 152) }),
    slot(149, 116, { settle: p(164, 84), gems: p(168, 80), contest: p(149, 115) }),
    slot(149, 112, { settle: p(202, 125), gems: p(209, 125), contest: p(181, 150) }),
    slot(145, 110, { settle: p(140, 106), mine: p(140, 97), contest: p(148, 128) }),
  ]),
  // 111 · 冷戰  二号从中央机场附近的宝石开局，一号向西侧宝石转移，三、四号分散采矿。二、三号兼顾海岸。
  chart('world:60bbefac145ffd56', 'xmp18du', 'duel', [
    slot(81, 97, {
      settle: p(47, 82), gems: p(54, 82), claim: p(44, 78), second: p(47, 74), contest: p(73, 97),
    }),
    slot(85, 98, {
      settle: p(85, 98), gems: p(85, 94), claim: p(86, 100), second: p(110, 100), contest: p(61, 95),
      coasts: [[p(94, 103), [1, 3]]],
    }),
    slot(83, 102, {
      settle: p(70, 154), mine: p(70, 156), contest: p(83, 124), coasts: [[p(65, 148), [1, 2]]],
    }),
    slot(84, 81, {
      settle: p(108, 35), mine: p(108, 30), claim: p(141, 75), second: p(145, 82), contest: p(83, 82),
    }),
  ]),
  // 116 · 南太平洋  四家分取不同宝石。一号先看机场，二、三号绕到矿带外侧，兼顾油井和通向敌岸的深水，四号向东拿油井。
  chart('world:529422af55f2213e', 'xmp01du', 'duel', [
    slot(106, 105, {
      settle: p(106, 105), gems: p(108, 105), claim: p(134, 77), second: p(55, 82), contest: p(78, 101),
      coasts: [[p(98, 95), [2, 3, 4]]],
    }),
    slot(113, 111, {
      settle: p(100, 144), gems: p(97, 144), claim: p(84, 152), second: p(77, 120), contest: p(118, 108),
      coasts: [[p(119, 139), [1, 3, 4]]],
    }),
    slot(111, 100, {
      settle: p(119, 54), gems: p(119, 57), claim: p(121, 48), second: p(134, 77), contest: p(118, 100),
      coasts: [[p(124, 43), [1, 2, 4]]],
    }),
    slot(123, 104, {
      settle: p(159, 97), gems: p(161, 93), claim: p(156, 113), second: p(134, 77), contest: p(121, 106),
      coasts: [[p(165, 84), [1, 2, 3]]],
    }),
  ]),
  // 130 · 大礦區  一、二号分别走东边桥口，三号取西侧普通矿，四号绕过西北宝石矿正面展开。油井分配给不同队员。
  chart('world:10dde92f9555af0f', 'xmp24du', 'duel', [
    slot(74, 85, {
      settle: p(109, 93), gems: p(111, 91), claim: p(70, 101), second: p(59, 89), contest: p(103, 71),
    }),
    slot(83, 73, {
      settle: p(106, 68), gems: p(106, 83), claim: p(81, 64), second: p(70, 55), contest: p(65, 53),
    }),
    slot(73, 81, {
      settle: p(22, 65), mine: p(18, 64), claim: p(59, 89), second: p(70, 101), contest: p(43, 41),
    }),
    slot(86, 79, {
      settle: p(37, 38), gems: p(38, 41), claim: p(70, 55), second: p(81, 64), contest: p(65, 53),
    }),
  ]),
  // 160 · 蒙大拿非軍事區  四车分赴南北矿区，一、三、四号取宝石，二号守普通矿，三号另争机场。
  chart('world:cc7145d92a779753', 'xmp13du', 'duel', [
    slot(84, 92, { settle: p(63, 125), gems: p(63, 127), contest: p(33, 80) }),
    slot(79, 88, { settle: p(70, 99), mine: p(66, 103), contest: p(58, 126) }),
    slot(85, 85, { settle: p(105, 58), gems: p(115, 57), claim: p(97, 54), contest: p(91, 19) }),
    slot(96, 95, { settle: p(108, 122), gems: p(111, 125), contest: p(153, 91) }),
  ]),
]
