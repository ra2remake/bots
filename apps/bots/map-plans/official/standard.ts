import { chart, p, slot } from './chart.js'

// Coordinates follow physical editor slots, in order. See chart.ts for defaults.
// prettier-ignore
export const standard = [
  // 9 · 杀手本能  三面各有通路，二号取近宝石并看机场，两翼优先各自外侧油井。
  chart('world:e3323edf56c64400', 'xkiller', 'standard', [
    slot(112, 93, { mine: p(118, 94), claim: p(148, 97), second: p(149, 90), roads: [0, 54, 62] }),
    slot(87, 85, {
      gems: p(101, 75), claim: p(99, 98), second: p(53, 67), contest: p(61, 60), roads: [54, 0, 57],
    }),
    slot(98, 115, { mine: p(100, 123), claim: p(98, 154), second: p(92, 155), roads: [62, 57, 0] }),
  ]),
  // 10 · 黄金之街  绕开两处封闭机场，沿街区拿近油井，装甲先走本岸较短的路线。
  chart('world:41bbff0502711b83', 'xgoldst', 'standard', [
    slot(79, 164, {
      gems: p(67, 158), claim: p(88, 146), second: p(52, 141), contest: p(101, 144),
      roads: [0, 61, 123, 167, 98, 48],
    }),
    slot(26, 110, {
      gems: p(32, 116), claim: p(43, 121), second: p(36, 85), contest: p(51, 141),
      roads: [61, 0, 50, 99, 165, 119],
    }),
    slot(63, 66, {
      gems: p(68, 58), claim: p(51, 78), second: p(73, 75), contest: p(84, 43),
      roads: [123, 50, 0, 50, 124, 118],
    }),
    slot(109, 27, {
      mine: p(105, 34), claim: p(115, 43), second: p(85, 43), contest: p(103, 63),
      roads: [167, 99, 50, 0, 62, 120],
    }),
    slot(161, 83, {
      gems: p(160, 95), claim: p(145, 87), second: p(137, 103), contest: p(143, 55),
      roads: [98, 165, 124, 62, 0, 51],
    }),
    slot(121, 123, {
      gems: p(129, 109), claim: p(103, 143), second: p(105, 107), contest: p(135, 104),
      roads: [48, 119, 118, 120, 51, 0],
    }),
  ]),
  // 11 · 失落之湖  先拿本岸油井。四个湖盆互不相通，按对手所在岸选择船厂。
  chart('world:21eeb6a9edcbe088', 'xlostlake', 'standard', [
    slot(178, 88, {
      mine: p(177, 81), claim: p(176, 64), second: p(142, 94), contest: p(156, 82),
      coasts: [[p(165, 92), [4]], [p(164, 79), [2]]], roads: [0, 112, 176, 141],
    }),
    slot(113, 33, {
      mine: p(120, 33), claim: p(141, 30), second: p(107, 72), contest: p(119, 59),
      coasts: [[p(106, 47), [3]], [p(126, 45), [1]]], roads: [112, 0, 142, 175],
    }),
    slot(27, 119, {
      mine: p(33, 125), claim: p(32, 145), second: p(68, 110), contest: p(51, 120),
      coasts: [[p(45, 114), [2]], [p(45, 131), [4]]], roads: [176, 142, 0, 120],
    }),
    slot(81, 179, {
      mine: p(92, 176), claim: p(59, 172), second: p(95, 137), contest: p(88, 157),
      coasts: [[p(81, 163), [3]], [p(93, 164), [1]]], roads: [141, 175, 120, 0],
    }),
  ]),
  // 12 · 死亡之脊  长山脊两侧先采家矿，工程师走各自山脚，装甲探第二处油井。
  chart('world:054179d2a6f783b1', 'xdeadman', 'standard', [
    slot(30, 85, {
      mine: p(39, 95), claim: p(43, 54), second: p(51, 60), contest: p(75, 50), flank: p(98, 88),
    }),
    slot(112, 65, {
      mine: p(109, 73), claim: p(93, 73), second: p(77, 78), contest: p(93, 47), flank: p(52, 99),
    }),
  ]),
  // 13 · 当东方遇上最佳  两侧各有三家，二、五号遇近敌转到外矿。队友相邻时各守本侧矿带，装甲从侧路过河。
  chart('world:b60857f3bcc00f20', 'eastvsbest', 'standard', [
    slot(29, 118, {
      mine: p(23, 113), claim: p(79, 148), contest: p(83, 129), flank: p(140, 88),
      roads: [0, 11, 26, 147, 140, 146],
    }),
    slot(34, 107, {
      mine: p(24, 102), claim: p(80, 103), contest: p(76, 48), flank: p(138, 88),
      refuge: { at: p(69, 130), mine: p(74, 125) }, roads: [11, 0, 15, 142, 135, 141],
    }),
    slot(28, 92, {
      mine: p(23, 97), claim: p(71, 64), contest: p(74, 47), flank: p(133, 88),
      roads: [26, 15, 0, 149, 152, 153],
    }),
    slot(147, 82, {
      mine: p(153, 78), contest: p(92, 36), flank: p(41, 86), roads: [147, 142, 149, 0, 15, 25],
    }),
    slot(140, 67, {
      mine: p(152, 67), claim: p(103, 47), contest: p(94, 35), flank: p(36, 86),
      refuge: { at: p(105, 45), mine: p(101, 50) }, roads: [140, 135, 152, 15, 0, 10],
    }),
    slot(144, 57, {
      mine: p(151, 63), claim: p(112, 21), contest: p(94, 35), flank: p(47, 106),
      roads: [146, 141, 153, 25, 10, 0],
    }),
  ]),
  // 14 · 谭雅的训练场  四角在原地紧凑发展，先拿成组油井，再探中间宝石，避开封闭空指部。
  chart('world:c548ed759dc624cd', 'xtanyas', 'standard', [
    slot(32, 89, {
      build: false, mine: p(43, 89), claim: p(49, 104), second: p(13, 85), contest: p(69, 81),
      roads: [0, 62, 95, 42],
    }),
    slot(86, 34, {
      build: false, mine: p(89, 42), claim: p(83, 13), second: p(86, 13), contest: p(82, 68),
      roads: [62, 0, 43, 93],
    }),
    slot(126, 72, {
      build: false, mine: p(118, 74), claim: p(109, 54), second: p(149, 80), contest: p(92, 79),
      roads: [95, 43, 0, 61],
    }),
    slot(72, 126, {
      build: false, mine: p(72, 115), claim: p(52, 108), second: p(76, 148), contest: p(79, 91),
      roads: [42, 93, 61, 0],
    }),
  ]),
  // 15 · 沙丘巡礼  无科技据点，两端沿近矿铺开，第一波从对方矿场侧翼切入。
  chart('world:c60aee4317c1fcea', 'dunepatr', 'standard', [
    slot(34, 79, { mine: p(42, 71), contest: p(81, 57), flank: p(81, 57) }),
    slot(79, 34, { mine: p(71, 42), contest: p(32, 56), flank: p(32, 56) }),
  ]),
  // 16 · 南太平洋  四家先采本侧宝石和油井，分两组争机场。主力沿岸绕侧，海军随军情发展。
  chart('world:cbb2fbbde638b611', 'xmp01t4', 'standard', [
    slot(57, 98, {
      build: false, gems: p(64, 94), claim: p(55, 82), second: p(77, 120), flank: p(103, 125),
      roads: [0, 55, 101, 90],
    }),
    slot(99, 148, {
      build: false, gems: p(97, 144), claim: p(84, 152), second: p(77, 120), flank: p(78, 98),
      roads: [55, 0, 79, 93],
    }),
    slot(152, 96, {
      build: false, gems: p(161, 93), claim: p(156, 113), second: p(134, 77), flank: p(107, 77),
      roads: [101, 85, 0, 57],
    }),
    slot(110, 55, {
      build: false, gems: p(113, 62), claim: p(121, 48), second: p(134, 77), flank: p(159, 82),
      roads: [90, 93, 57, 0],
    }),
  ]),
  // 17 · 永远的竞技场 33  二号两侧都是近敌，保住双油井与近矿，外围位置再争宝石。
  chart('world:fe2edb4cc36d82c9', 'arena33forever', 'standard', [
    slot(23, 64, {
      gems: p(41, 65), claim: p(11, 58), second: p(17, 52), contest: p(46, 60), roads: [0, 22, 42, 46],
    }),
    slot(43, 44, {
      mine: p(37, 51), claim: p(37, 32), second: p(31, 38), contest: p(48, 67), roads: [22, 0, 22, 59],
    }),
    slot(63, 24, {
      gems: p(65, 43), claim: p(51, 18), second: p(57, 12), contest: p(62, 47), roads: [42, 22, 0, 79],
    }),
    slot(61, 103, {
      gems: p(58, 86), claim: p(66, 114), second: p(72, 108), contest: p(57, 80), roads: [46, 59, 79, 0],
    }),
  ]),
  // 18 · 入侵已证实  城市四角各保两座近井，四号可利用较近的小宝石矿。
  chart('world:d23834792db1d065', 'xinvasion', 'standard', [
    slot(78, 136, {
      mine: p(71, 133), claim: p(75, 146), second: p(80, 146), contest: p(103, 105),
      roads: [0, 71, 124, 64],
    }),
    slot(137, 75, {
      mine: p(135, 82), claim: p(146, 79), second: p(146, 75), contest: p(104, 104),
      roads: [71, 0, 58, 115],
    }),
    slot(83, 25, {
      mine: p(75, 27), claim: p(79, 15), second: p(83, 13), contest: p(55, 49), roads: [124, 58, 0, 64],
    }),
    slot(27, 83, {
      gems: p(36, 66), claim: p(37, 93), second: p(16, 86), contest: p(51, 53), roads: [64, 115, 64, 0],
    }),
  ]),
  // 19 · 适者生存  各自先占一座前哨站，训练后续工程师时再比较油井。四家把建筑连向家矿，由陆军保护开局。
  chart('world:3273f9e5b5bd2012', 'nowimps', 'standard', [
    slot(43, 84, { mine: p(30, 80), claim: p(50, 95), roads: [0, 56, 116, 58] }),
    slot(82, 43, { mine: p(78, 39), claim: p(76, 50), roads: [56, 0, 60, 114] }),
    slot(131, 92, { mine: p(138, 79), claim: p(125, 96), roads: [116, 60, 0, 58] }),
    slot(91, 131, { mine: p(81, 142), claim: p(76, 120), roads: [58, 114, 58, 0] }),
  ]),
  // 22 · 围攻之都  道路把城区分成两组，各家先取本区的井。一、三、四号开采宝石，二号守近矿。
  chart('world:8483ac8211ffb1f9', 'xeb1', 'standard', [
    slot(85, 78, {
      gems: p(64, 88), claim: p(52, 105), second: p(58, 111), contest: p(62, 79), roads: [0, 51, 0, 0],
    }),
    slot(34, 78, {
      mine: p(42, 87), claim: p(58, 105), second: p(52, 105), contest: p(61, 78), roads: [51, 0, 0, 0],
    }),
    slot(41, 45, {
      gems: p(62, 36), claim: p(72, 18), second: p(67, 13), contest: p(64, 46), roads: [0, 0, 0, 46],
    }),
    slot(87, 44, {
      gems: p(66, 35), claim: p(67, 18), second: p(72, 18), contest: p(64, 46), roads: [0, 0, 46, 0],
    }),
  ]),
  // 23 · 战争园地  陆路绕行约一百三十五格，首批建筑向第二矿区延伸，侦察桥头，等经济稳定再开海线。
  chart('world:d751dce7cd361107', 'fight', 'standard', [
    slot(49, 113, { build: p(32, 86), contest: p(60, 77) }),
    slot(85, 26, { build: p(100, 53), contest: p(74, 79) }),
  ]),
  // 24 · 暴风天  先防同岸近邻，分别争桥头两端的油井，暂不指派第二名工程师穿过中央前哨站。
  chart('world:a138e078abd49cd9', 'xamazon01', 'standard', [
    slot(47, 97, { mine: p(56, 98), claim: p(82, 122), contest: p(73, 90), roads: [0, 32, 88, 95] }),
    slot(48, 65, { mine: p(56, 63), claim: p(80, 34), contest: p(73, 70), roads: [32, 0, 95, 87] }),
    slot(115, 97, { mine: p(106, 98), claim: p(82, 122), contest: p(88, 90), roads: [88, 95, 0, 35] }),
    slot(115, 62, { mine: p(106, 62), claim: p(80, 34), contest: p(88, 70), roads: [95, 87, 35, 0] }),
  ]),
  // 25 · dbltrbl  成对出生的队友分用两侧矿与外侧油井，跨区装甲先看桥口。
  chart('world:18026e5cce51e397', 'dbltrbl', 'standard', [
    slot(49, 125, {
      gems: p(56, 138), claim: p(18, 96), second: p(85, 117), contest: p(65, 94),
      roads: [0, 12, 133, 133],
    }),
    slot(61, 127, {
      mine: p(69, 126), claim: p(85, 117), second: p(18, 96), contest: p(65, 94),
      roads: [12, 0, 135, 135],
    }),
    slot(91, 27, {
      claim: p(53, 52), second: p(124, 43), contest: p(71, 77),
      refuge: { at: p(74, 39), mine: p(78, 34) }, roads: [136, 138, 0, 12],
    }),
    slot(103, 27, {
      gems: p(98, 18), claim: p(124, 43), second: p(53, 52), contest: p(71, 77), roads: [136, 138, 12, 0],
    }),
  ]),
  // 26 · 孤立之海  同岸敌对时二、三号向各自外侧矿地转移。若是队友，两家分矿、分井，从侧面过桥。
  chart('world:c54232ee3691d14c', 'xseaofiso', 'standard', [
    slot(139, 90, {
      gems: p(147, 87), claim: p(106, 83), second: p(106, 78), contest: p(108, 100), flank: p(49, 70),
      roads: [0, 12, 135, 125],
    }),
    slot(127, 102, {
      gems: p(109, 103), claim: p(106, 78), second: p(106, 83), contest: p(147, 87), flank: p(52, 72),
      refuge: { at: p(131, 61), mine: p(125, 67) }, roads: [12, 0, 142, 132],
    }),
    slot(39, 106, {
      gems: p(29, 91), claim: p(61, 76), second: p(61, 85), contest: p(61, 114), flank: p(119, 74),
      refuge: { at: p(57, 118), gems: p(60, 116) }, roads: [135, 142, 0, 17],
    }),
    slot(37, 89, {
      mine: p(40, 77), claim: p(61, 85), second: p(61, 76), contest: p(60, 113), flank: p(125, 71),
      roads: [125, 132, 17, 0],
    }),
  ]),
  // 28 · 宝石山谷  四家从不同边缘开采同一大片宝石，沿本侧双油井布置海军。
  chart('world:a1a7c759fa85355b', 'xvalley', 'standard', [
    slot(101, 151, {
      build: false, gems: p(101, 143), claim: p(89, 133), second: p(111, 133), contest: p(100, 128),
      coasts: [[p(90, 162), [2, 3, 4]]], roads: [0, 58, 92, 51],
    }),
    slot(56, 103, {
      build: false, gems: p(63, 104), claim: p(74, 93), second: p(73, 116), contest: p(79, 104),
      coasts: [[p(50, 118), [1, 3, 4]]], roads: [58, 0, 53, 91],
    }),
    slot(100, 59, {
      build: false, gems: p(100, 67), claim: p(91, 77), second: p(111, 80), contest: p(101, 82),
      coasts: [[p(88, 45), [1, 2, 4]]], roads: [92, 53, 0, 60],
    }),
    slot(147, 108, {
      build: false, gems: p(139, 106), claim: p(129, 115), second: p(129, 96), contest: p(124, 105),
      coasts: [[p(160, 118), [1, 2, 3]]], roads: [51, 91, 60, 0],
    }),
  ]),
  // 30 · 桥缝  六个位置的宝石远近悬殊，前三席先采，后三席守矿并看过桥方向。
  chart('world:5aad21fc3475438c', 'bridgegap', 'standard', [
    slot(124, 73, { gems: p(113, 72), contest: p(101, 69), roads: [0, 42, 32, 71, 74, 99] }),
    slot(92, 105, { gems: p(83, 93), contest: p(73, 92), roads: [42, 0, 83, 28, 71, 66] }),
    slot(93, 46, { gems: p(82, 54), contest: p(72, 56), roads: [32, 83, 0, 75, 42, 76] }),
    slot(64, 113, { mine: p(61, 116), contest: p(71, 91), roads: [71, 28, 75, 0, 77, 42] }),
    slot(61, 36, { mine: p(61, 32), contest: p(73, 56), roads: [74, 71, 42, 77, 0, 45] }),
    slot(26, 76, { mine: p(22, 75), contest: p(53, 76), roads: [99, 66, 76, 42, 45, 0] }),
  ]),
  // 31 · 山多纳海峡  一、二、四号分别先取机场、前哨和医院。三号争内侧油井，若四号是盟友，先取维修车间再去油井。
  chart('world:7e83e619ac7f2868', 'sedonapass', 'standard', [
    slot(40, 136, {
      build: false, mine: p(44, 125), claim: p(26, 135), second: p(34, 107), contest: p(109, 88),
      roads: [0, 66, 103, 138],
    }),
    slot(90, 178, {
      build: false, mine: p(83, 170), claim: p(82, 192), second: p(117, 191), contest: p(139, 118),
      roads: [66, 0, 53, 119],
    }),
    slot(143, 154, {
      build: false, mine: p(151, 148), claim: p(140, 118), second: p(141, 167), contest: p(117, 190),
      roads: [103, 53, 0, 120],
      cover: { ally: 4, mine: p(151, 148), claim: p(141, 167), second: p(140, 118), roads: [103, 53, 0, 120], contest: p(117, 190) },
    }),
    slot(178, 104, {
      build: false, mine: p(180, 114), claim: p(157, 97), second: p(183, 78), contest: p(124, 116),
      roads: [138, 119, 120, 0],
    }),
  ]),
  // 32 · 埃及之旅  两排各三家，分别从本侧宝石起步，按各自陆路距离选择目标，分路侦察敌矿。
  chart('world:933a637e1030ad1b', 'tourofegypt', 'standard', [
    slot(22, 72, { gems: p(40, 68), contest: p(45, 70), roads: [0, 19, 40, 55, 69, 89] }),
    slot(41, 91, { gems: p(61, 91), contest: p(45, 68), roads: [19, 0, 21, 69, 52, 70] }),
    slot(62, 111, { gems: p(64, 93), contest: p(63, 88), roads: [40, 21, 0, 89, 70, 53] }),
    slot(72, 22, { gems: p(68, 36), contest: p(92, 61), roads: [55, 69, 89, 0, 19, 39] }),
    slot(91, 41, { gems: p(94, 60), contest: p(68, 42), roads: [69, 52, 70, 19, 0, 20] }),
    slot(111, 61, { gems: p(97, 63), contest: p(70, 41), roads: [89, 70, 53, 39, 20, 0] }),
  ]),
  // 33 · 德州，奥斯汀  西侧分抢成排油井，三号先占两井，四号不闯封闭油区，沿宝石一侧找医院和机场。
  chart('world:71fbd8bb35271b6f', 'austintx', 'standard', [
    slot(41, 115, {
      gems: p(58, 119), claim: p(47, 134), second: p(51, 134), contest: p(19, 93), roads: [0, 29, 89, 70],
    }),
    slot(34, 86, {
      mine: p(40, 76), claim: p(21, 92), second: p(19, 90), contest: p(51, 133), roads: [29, 0, 79, 75],
    }),
    slot(105, 32, {
      gems: p(88, 28), claim: p(95, 12), second: p(99, 12), contest: p(63, 53), roads: [89, 79, 0, 30],
    }),
    slot(109, 62, {
      gems: p(88, 71), claim: p(83, 92), second: p(70, 35), contest: p(95, 14), roads: [70, 75, 30, 0],
    }),
  ]),
  // 34 · 海滩  多水域之间只选能接近敌岸的海湾，隔水油井交给运输队，步兵走桥到机场。
  chart('world:898df76bf0ebd50a', 'xoceansid', 'standard', [
    slot(129, 137, {
      gems: p(115, 142), claim: p(93, 120), landing: p(92, 153), contest: p(139, 92),
      coasts: [[p(131, 117), [2]]], roads: [0, 82, 137, 128],
    }),
    slot(145, 79, {
      gems: p(132, 84), claim: p(93, 70), landing: p(111, 91), contest: p(135, 119),
      coasts: [[p(128, 72), [3]], [p(133, 98), [1]]], roads: [82, 0, 120, 154],
    }),
    slot(53, 61, {
      gems: p(64, 60), claim: p(93, 70), landing: p(95, 49), contest: p(55, 83),
      coasts: [[p(44, 75), [4]], [p(74, 68), [2]]], roads: [137, 120, 0, 86],
    }),
    slot(35, 102, {
      gems: p(49, 125), claim: p(93, 120), landing: p(75, 102), contest: p(55, 83),
      coasts: [[p(35, 88), [3]]], roads: [128, 154, 86, 0],
    }),
  ]),
  // 35 · 脱逃  三个方向先分近井，一、二号采近宝石，三号稳住家矿再向外开船厂。
  chart('world:7f2432ad0c072fda', 'xbreak', 'standard', [
    slot(88, 144, {
      gems: p(94, 158), claim: p(82, 155), second: p(85, 155), contest: p(94, 112),
      coasts: [[p(74, 148), [2, 3]]], roads: [0, 68, 79],
    }),
    slot(145, 91, {
      gems: p(159, 89), claim: p(159, 95), second: p(159, 98), contest: p(115, 108),
      coasts: [[p(151, 80), [1, 3]]], roads: [68, 0, 82],
    }),
    slot(63, 66, {
      mine: p(59, 69), claim: p(56, 84), second: p(59, 84), contest: p(96, 88),
      coasts: [[p(51, 63), [1, 2]]], roads: [79, 82, 0],
    }),
  ]),
  // 36 · 拯救行动  一号矿区远，靠成排油井起步。二号向可达油井与近矿延伸，避开封闭井群。
  chart('world:825966e77d9d4ace', 'xmp31s2', 'standard', [
    slot(54, 53, { mine: p(63, 80), claim: p(59, 77), second: p(63, 77), contest: p(56, 86) }),
    slot(94, 111, { mine: p(106, 97), claim: p(64, 114), contest: p(66, 117), flank: p(48, 77) }),
  ]),
  // 40 · 快乐踪迹  两端没有中立科技建筑。一号守家矿，二号探宝石，首波装甲从侧面截矿。
  chart('world:b3a92a32b33f4ad5', 'xxmas', 'standard', [
    slot(34, 83, { mine: p(25, 82), contest: p(103, 93), flank: p(103, 93) }),
    slot(122, 76, { gems: p(102, 80), contest: p(46, 63), flank: p(46, 63) }),
  ]),
  // 41 · 万福玛利亚  忽略两边围墙内的油井，从本侧空隙拿开放井，观察两家等距的中心宝石。
  chart('world:29e0211b44f4172e', 'xhailmary', 'standard', [
    slot(79, 109, {
      mine: p(85, 109), claim: p(79, 144), second: p(89, 144), contest: p(83, 86), flank: p(72, 69),
    }),
    slot(89, 61, {
      mine: p(84, 61), claim: p(88, 24), second: p(78, 24), contest: p(85, 84), flank: p(96, 102),
    }),
  ]),
  // 42 · 地狱山丘  先控制山脚的油井，从己方方向侦察山顶机场外墙，装甲从矿区侧面上山。
  chart('world:b7a2742909ffb7c1', 'hillbtwn', 'standard', [
    slot(63, 102, {
      mine: p(72, 103), claim: p(82, 82), second: p(48, 82), gate: p(63, 67), enclosed: p(64, 63),
      contest: p(63, 68), flank: p(47, 43),
    }),
    slot(66, 27, {
      mine: p(60, 27), claim: p(49, 47), second: p(83, 47), gate: p(66, 61), enclosed: p(64, 63),
      contest: p(66, 60), flank: p(82, 91),
    }),
  ]),
  // 45 · xmp04t8  一、三号先守家矿。四号位孤岛矿量有限，先用宝石。二、四号敌对时利用共用海域施压。
  chart('world:f11a0e453c44da52', 'xmp04t8', 'standard', [
    slot(51, 145, { mine: p(45, 149), contest: p(105, 195), roads: [0, 313, 179, 0] }),
    slot(191, 76, {
      gems: p(182, 75), contest: p(157, 123), coasts: [[p(186, 91), [4]]], roads: [313, 0, 240, 0],
    }),
    slot(158, 253, { mine: p(156, 244), contest: p(150, 215), roads: [179, 240, 0, 0] }),
    slot(220, 192, { gems: p(202, 190), coasts: [[p(210, 178), [2]]] }),
  ]),
  // 47 · 死亡谷之女  同岸两家分油井，过桥前先看山谷入口，首辆矿车不去远宝石。
  chart('world:47bdd8695aa6a73e', 'deathvalleygirl', 'standard', [
    slot(106, 25, {
      mine: p(107, 21), claim: p(92, 48), second: p(144, 51), contest: p(70, 53),
      roads: [0, 44, 127, 101],
    }),
    slot(118, 69, {
      mine: p(114, 73), claim: p(144, 51), second: p(92, 48), contest: p(93, 92),
      roads: [44, 0, 104, 111],
    }),
    slot(52, 132, {
      mine: p(52, 138), claim: p(13, 106), second: p(64, 91), contest: p(85, 99),
      roads: [127, 104, 0, 41],
    }),
    slot(40, 91, {
      mine: p(45, 85), claim: p(64, 91), second: p(13, 106), contest: p(64, 64), roads: [101, 111, 41, 0],
    }),
  ]),
  // 48 · 正式锦标赛地图 A  先沿各自的宝石田展开，两家分看相反方向的油井，从外侧截矿。
  chart('world:de62149d17519e71', 'xtn01t2', 'standard', [
    slot(58, 99, {
      gems: p(47, 110), claim: p(97, 97), second: p(58, 58), contest: p(105, 78), flank: p(105, 78),
    }),
    slot(99, 58, {
      gems: p(110, 47), claim: p(58, 58), second: p(97, 97), contest: p(52, 79), flank: p(52, 79),
    }),
  ]),
  // 49 · 尤里的阴谋  沿三侧近矿发展，船厂优先外圈大水域，油井需要运输，不向岛上步行派工程师。
  chart('world:48bf8cc7b9430adf', 'xyuriplot', 'standard', [
    slot(76, 74, {
      mine: p(85, 71), landing: p(107, 88), coasts: [[p(66, 62), [2, 3]], [p(86, 82), [2, 3]]],
      roads: [0, 85, 86],
    }),
    slot(161, 109, {
      mine: p(160, 118), landing: p(128, 127), coasts: [[p(167, 97), [1, 3]], [p(149, 108), [1, 3]]],
      roads: [85, 0, 54],
    }),
    slot(110, 160, {
      gems: p(116, 137), landing: p(125, 128), coasts: [[p(106, 173), [1, 2]], [p(110, 145), [1, 2]]],
      roads: [86, 54, 0],
    }),
  ]),
  // 50 · 重入深山  一、二号分采宝石，另一侧三家沿近矿发展，四号遇近敌可向外撤，主力从矿道绕侧。
  chart('world:0be4fb1da47d0ac5', 'mountmoras', 'standard', [
    slot(42, 52, { gems: p(36, 61), contest: p(65, 39), flank: p(76, 122), roads: [0, 10, 89, 99, 109] }),
    slot(52, 42, {
      gems: p(61, 36), contest: p(39, 65), flank: p(122, 76), roads: [10, 0, 111, 101, 91],
    }),
    slot(95, 115, {
      mine: p(85, 126), contest: p(57, 58), flank: p(39, 78), roads: [89, 111, 0, 10, 20],
    }),
    slot(105, 105, {
      mine: p(99, 98), contest: p(38, 69), flank: p(40, 75), refuge: { at: p(69, 91), mine: p(65, 90) },
      roads: [99, 101, 10, 0, 10],
    }),
    slot(115, 95, {
      mine: p(125, 86), contest: p(57, 58), flank: p(78, 39), roads: [109, 91, 20, 10, 0],
    }),
  ]),
  // 55 · 电塔  一、三号先向近矿移动七格，二、四号原地发展。四口井有多层阻挡，先看东西通道。
  chart('world:f3c09c61bd75ebf8', 'xtower', 'standard', [
    slot(104, 28, { settle: p(97, 29), mine: p(91, 30), contest: p(147, 58), roads: [0, 161, 86, 90] }),
    slot(100, 170, { mine: p(113, 163), contest: p(58, 141), roads: [165, 0, 86, 89] }),
    slot(33, 104, { settle: p(34, 97), mine: p(34, 91), contest: p(63, 146), roads: [86, 89, 0, 156] }),
    slot(172, 98, { mine: p(164, 110), contest: p(143, 54), roads: [88, 89, 164, 0] }),
  ]),
  // 57 · xmp30s8  开局矿脉尚未长出，沿矿柱铺开，五、七、八号先迁往有通路的生长区。
  chart('world:e25b94dac63c6d37', 'xmp30s8', 'standard', [
    slot(41, 108, { growth: p(30, 112) }),
    slot(61, 146, { growth: p(57, 155) }),
    slot(103, 144, { growth: p(101, 129) }),
    slot(132, 157, { growth: p(133, 169) }),
    slot(136, 56, { settle: p(115, 88), growth: p(106, 88) }),
    slot(87, 88, { growth: p(82, 92) }),
    slot(141, 110, { settle: p(121, 70), growth: p(123, 78) }),
    slot(167, 110, { settle: p(155, 154), growth: p(146, 160) }),
  ]),
  // 58 · 卡维利护航舰队  家矿距离偏远，先朝矿区铺建筑，各抢一侧油井，再看桥头据点。
  chart('world:b6d82831cbc79bd7', 'xcarville', 'standard', [
    slot(49, 87, {
      mine: p(33, 75), claim: p(15, 86), second: p(58, 65), contest: p(61, 62), roads: [0, 61, 112, 59],
    }),
    slot(79, 50, {
      mine: p(90, 28), claim: p(88, 16), second: p(62, 61), contest: p(58, 64), roads: [61, 0, 76, 116],
    }),
    slot(110, 80, {
      mine: p(132, 73), claim: p(151, 78), second: p(113, 55), contest: p(107, 53),
      roads: [112, 76, 0, 79],
    }),
    slot(83, 118, {
      mine: p(82, 136), claim: p(78, 150), second: p(65, 116), contest: p(104, 99),
      roads: [59, 116, 79, 0],
    }),
  ]),
  // 59 · 海市蜃楼  稳住近矿与两翼油井，向沙漠中央宝石派小队，主力绕敌方矿区侧面。
  chart('world:09c148c7820a5f98', 'saharami', 'standard', [
    slot(86, 136, {
      mine: p(77, 132), claim: p(110, 129), second: p(141, 89), contest: p(82, 98), flank: p(105, 55),
    }),
    slot(86, 36, {
      mine: p(95, 41), claim: p(57, 41), second: p(105, 80), contest: p(86, 75), flank: p(67, 118),
    }),
  ]),
  // 60 · 美国小镇  走镇外近路接近医院，二号离医院太远，先保矿，四号可探近宝石。
  chart('world:7a390de363f79743', 'xmp03t4', 'standard', [
    slot(28, 88, { mine: p(32, 83), claim: p(58, 104), contest: p(53, 111), roads: [0, 71, 118, 57] }),
    slot(88, 31, { mine: p(79, 28), contest: p(115, 54), roads: [71, 0, 71, 115] }),
    slot(141, 81, { mine: p(138, 74), claim: p(113, 91), contest: p(123, 64), roads: [118, 71, 0, 68] }),
    slot(77, 134, { gems: p(92, 113), claim: p(58, 104), contest: p(88, 60), roads: [57, 115, 68, 0] }),
  ]),
  // 61 · 波多马克之师  一、二、五、六号先采宝石，三、四号守矿并取双井。除三号外按敌人所处水域选海岸。
  chart('world:04bac5a3efa1effa', 'xpotomac', 'standard', [
    slot(120, 125, {
      gems: p(125, 115), claim: p(131, 125), second: p(131, 122), contest: p(95, 130),
      coasts: [[p(100, 124), [3, 6]]], roads: [0, 115, 56, 86, 78, 42],
    }),
    slot(62, 53, {
      gems: p(57, 63), claim: p(54, 53), second: p(54, 56), contest: p(87, 48),
      coasts: [[p(83, 54), [4, 5]]], roads: [115, 0, 84, 55, 39, 76],
    }),
    slot(75, 137, {
      mine: p(79, 150), claim: p(60, 124), second: p(60, 127), contest: p(102, 128),
      roads: [56, 84, 0, 98, 45, 84],
    }),
    slot(106, 39, {
      mine: p(103, 26), claim: p(121, 48), second: p(121, 51), contest: p(80, 50),
      coasts: [[p(85, 39), [2, 5]]], roads: [86, 55, 98, 0, 83, 47],
    }),
    slot(63, 92, {
      gems: p(79, 106), claim: p(41, 82), second: p(41, 79), contest: p(93, 128),
      coasts: [[p(83, 91), [2, 4]]], roads: [78, 39, 45, 83, 0, 75],
    }),
    slot(118, 84, {
      gems: p(104, 73), claim: p(143, 97), second: p(143, 94), contest: p(89, 50),
      coasts: [[p(100, 88), [1, 3]]], roads: [42, 76, 84, 47, 75, 0],
    }),
  ]),
  // 62 · 双峰  两峰各有双井，先稳住山脚经济，桥头探路并尝试从水上压制。
  chart('world:dd64cb8b10d44e48', '2peaks', 'standard', [
    slot(92, 59, {
      mine: p(97, 55), claim: p(104, 78), second: p(107, 78), contest: p(71, 105), flank: p(72, 113),
      coasts: [[p(95, 41), [2]]],
    }),
    slot(90, 127, {
      mine: p(81, 127), claim: p(71, 106), second: p(74, 106), contest: p(106, 79), flank: p(110, 75),
      coasts: [[p(90, 144), [1]]],
    }),
  ]),
  // 63 · 死亡陷阱  八家争二十一井，按出生点分最近两口，装甲集结后再探外圈油区。
  chart('world:2ba0e1f93bce36c6', 'xdeath', 'standard', [
    slot(157, 177, {
      mine: p(152, 177), claim: p(163, 186), second: p(173, 178), contest: p(131, 193),
      roads: [0, 98, 82, 39, 92, 81, 36, 114],
    }),
    slot(96, 80, {
      mine: p(96, 87), claim: p(84, 75), second: p(97, 65), contest: p(104, 54),
      roads: [98, 0, 80, 99, 34, 80, 108, 24],
    }),
    slot(75, 160, {
      mine: p(84, 161), claim: p(77, 170), second: p(60, 153), contest: p(99, 123),
      roads: [82, 80, 0, 118, 47, 102, 47, 96],
    }),
    slot(192, 145, {
      mine: p(191, 138), claim: p(201, 142), second: p(190, 155), contest: p(173, 177),
      roads: [39, 99, 118, 0, 119, 49, 73, 89],
    }),
    slot(73, 114, {
      mine: p(76, 109), claim: p(62, 102), second: p(56, 115), contest: p(99, 122),
      roads: [92, 34, 47, 119, 0, 101, 76, 51],
    }),
    slot(174, 96, {
      mine: p(172, 104), claim: p(176, 81), second: p(188, 108), contest: p(146, 86),
      roads: [81, 80, 102, 49, 101, 0, 92, 55],
    }),
    slot(121, 187, {
      mine: p(122, 179), claim: p(113, 190), second: p(130, 194), contest: p(150, 135),
      roads: [36, 108, 47, 73, 76, 92, 0, 124],
    }),
    slot(120, 64, {
      mine: p(127, 65), claim: p(121, 52), second: p(105, 53), contest: p(143, 86),
      roads: [114, 24, 96, 89, 51, 55, 124, 0],
    }),
  ]),
  // 64 · 不列兹然湖  一、三号沿岸迁往宝石区，二、四号留在近矿。三号用初始部队挡住四号来路。一、二号敌对时开海线，各家另选离岛油井。
  chart('world:cb5bb3790d843f85', 'xmp12s4', 'standard', [
    slot(157, 104, {
      settle: p(153, 130), gems: p(151, 140), landing: p(95, 119), contest: p(102, 92),
      coasts: [[p(146, 130), [2]]], roads: [0, 61, 139, 111],
    }),
    slot(99, 148, {
      mine: p(101, 156), claim: p(64, 134), landing: p(97, 124), contest: p(67, 126),
      coasts: [[p(105, 140), [1]]], roads: [87, 0, 64, 129],
    }),
    slot(52, 96, {
      settle: p(60, 62), picket: p(55, 61), gems: p(57, 53), claim: p(80, 82), landing: p(89, 60),
      contest: p(83, 90), roads: [120, 98, 0, 31],
    }),
    slot(87, 36, {
      mine: p(92, 31), claim: p(121, 55), second: p(80, 82), landing: p(94, 63), contest: p(57, 61),
      roads: [85, 129, 65, 0],
    }),
  ]),
  // 65 · 污水坑  城市边缘矿区较远，先把建筑连到可通行的矿面，绕路压制近邻的外矿。
  chart('world:da567f634b46c15d', 'xeb2', 'standard', [
    slot(105, 26, { mine: p(119, 43), contest: p(169, 77), flank: p(169, 77), roads: [0, 157, 100, 79] }),
    slot(95, 175, { mine: p(89, 164), contest: p(59, 118), flank: p(59, 118), roads: [157, 0, 68, 83] }),
    slot(32, 119, { mine: p(47, 123), contest: p(93, 148), flank: p(93, 148), roads: [100, 68, 0, 144] }),
    slot(173, 104, { mine: p(169, 91), contest: p(109, 54), flank: p(109, 54), roads: [79, 83, 144, 0] }),
  ]),
  // 66 · 岛屿之战  两岛都有宝石，沿桥外侧观察陆军，船厂朝同一片海展开。
  chart('world:24ada1d0becf1b4f', 'xmp02t2', 'standard', [
    slot(135, 80, {
      gems: p(132, 89), contest: p(98, 105), flank: p(76, 93), coasts: [[p(140, 68), [2]]],
    }),
    slot(71, 118, {
      gems: p(71, 101), contest: p(109, 92), flank: p(130, 105), coasts: [[p(66, 134), [1]]],
    }),
  ]),
  // 67 · 发射中的火箭  四家各开一侧油井围墙。一、三号朝入口铺开，先占井再争中间医院和机场。二、四号沿家矿发展。
  chart('world:fd6ed2ef65bfabcf', 'xrockets', 'standard', [
    slot(87, 47, {
      build: p(87, 71), mine: p(88, 40), claim: p(85, 73), gate: p(87, 72), contest: p(87, 71),
      roads: [0, 82, 109, 107],
    }),
    slot(162, 87, {
      mine: p(167, 85), claim: p(127, 84), gate: p(129, 86), contest: p(130, 86), roads: [82, 0, 81, 124],
    }),
    slot(113, 156, {
      build: p(114, 129), mine: p(112, 161), claim: p(115, 126), gate: p(114, 128), contest: p(114, 129),
      roads: [109, 81, 0, 88],
    }),
    slot(38, 113, {
      mine: p(32, 112), claim: p(73, 115), gate: p(72, 114), contest: p(71, 114),
      roads: [107, 124, 88, 0],
    }),
  ]),
  // 68 · 雪谷  各家从谷口向近宝石延伸，装甲留意相邻谷口和矿区。
  chart('world:66235941e3bf43db', 'xmp15s4', 'standard', [
    slot(95, 51, { gems: p(93, 63), contest: p(98, 105), roads: [0, 53, 120, 97] }),
    slot(43, 87, { gems: p(56, 92), contest: p(63, 99), roads: [53, 0, 107, 118] }),
    slot(104, 148, { gems: p(104, 136), contest: p(102, 91), roads: [120, 107, 0, 63] }),
    slot(143, 100, { gems: p(135, 98), contest: p(100, 107), roads: [97, 118, 63, 0] }),
  ]),
  // 69 · 满载的油桶  先占家门口的一组油井，错开第二处目标，沿两翼迂回，绕开封闭机场。
  chart('world:0ab512c89ab06f92', 'xbarrel', 'standard', [
    slot(74, 118, { claim: p(80, 124), second: p(64, 123), flank: p(56, 50) }),
    slot(75, 30, { claim: p(67, 25), second: p(83, 22), flank: p(56, 98) }),
  ]),
  // 70 · 正面冲突  出口多为跨桥线路，一、四号能相互威胁的水域可提前布局，其余守矿看桥。
  chart('world:9cf291427903b156', 'xmp23t4', 'standard', [
    slot(103, 46, {
      mine: p(113, 49), contest: p(120, 78), coasts: [[p(93, 32), [4]]], roads: [0, 111, 147, 83],
    }),
    slot(33, 101, { mine: p(33, 107), contest: p(71, 74), roads: [111, 0, 63, 151] }),
    slot(96, 140, { mine: p(92, 143), contest: p(108, 116), roads: [147, 63, 0, 133] }),
    slot(153, 84, {
      mine: p(153, 79), contest: p(122, 77), coasts: [[p(134, 84), [1]]], roads: [83, 151, 134, 0],
    }),
  ]),
  // 71 · 草地战争  四家各采本侧宝石，三号顺路占医院，一号不让工程师长途过桥。
  chart('world:dedf2001a7da999a', 'turfwar', 'standard', [
    slot(30, 131, { gems: p(24, 120), contest: p(74, 71), roads: [0, 32, 100, 143] }),
    slot(58, 103, { gems: p(47, 97), contest: p(74, 71), roads: [32, 0, 69, 112] }),
    slot(100, 62, { gems: p(95, 56), claim: p(87, 65), contest: p(76, 72), roads: [100, 69, 0, 43] }),
    slot(133, 29, { gems: p(123, 28), contest: p(83, 95), roads: [143, 112, 43, 0] }),
  ]),
  // 72 · 黄尘地带  两侧各有一条较长的油井路线，首矿留在本侧，坦克从侧面接近敌矿。
  chart('world:277338e45fb6f97b', 'xdustbowl', 'standard', [
    slot(70, 116, {
      mine: p(80, 111), claim: p(114, 87), second: p(117, 82), contest: p(58, 50), flank: p(58, 50),
    }),
    slot(79, 34, {
      mine: p(70, 40), claim: p(34, 68), second: p(117, 82), contest: p(91, 100), flank: p(91, 100),
    }),
  ]),
  // 73 · 欧帝斯之岛  四人各盯一井，宝石在外侧较远处，先让侦察小队前探，再沿海岸施压。
  chart('world:f1e2cf8b7cc0d823', 'isleofoades', 'standard', [
    slot(47, 100, {
      mine: p(51, 94), claim: p(82, 97), second: p(64, 128), contest: p(82, 90),
      coasts: [[p(42, 87), [2, 3, 4]]], roads: [0, 49, 50, 87],
    }),
    slot(94, 52, {
      mine: p(88, 57), claim: p(115, 50), second: p(82, 97), contest: p(86, 87),
      coasts: [[p(83, 40), [1, 3, 4]]], roads: [49, 0, 89, 40],
    }),
    slot(84, 140, {
      mine: p(92, 134), claim: p(64, 128), second: p(82, 97), contest: p(98, 103),
      coasts: [[p(95, 153), [1, 2, 4]]], roads: [50, 89, 0, 50],
    }),
    slot(134, 91, {
      mine: p(129, 97), claim: p(132, 71), second: p(115, 50), contest: p(99, 99),
      coasts: [[p(146, 104), [1, 2, 3]]], roads: [87, 40, 50, 0],
    }),
  ]),
  // 75 · 秘密山谷  起点紧挨矿床，首批工程师沿本侧拿双井，不先绕路去医院。
  chart('world:2f7f9ec92afb8fba', 'hidvally', 'standard', [
    slot(46, 84, {
      mine: p(43, 84), claim: p(61, 75), second: p(63, 80), contest: p(43, 27), flank: p(77, 41),
    }),
    slot(62, 23, {
      mine: p(64, 20), claim: p(43, 30), second: p(43, 25), contest: p(43, 61), flank: p(31, 66),
    }),
  ]),
  // 76 · 君王大陆  对岸油井步行超过八十格，先经营家矿，小队沿长桥入口侦察。
  chart('world:9304de0513a3a67f', 'xeb3', 'standard', [
    slot(24, 103, { mine: p(27, 111), contest: p(70, 101), flank: p(108, 46) }),
    slot(105, 23, { mine: p(112, 25), contest: p(103, 64), flank: p(46, 108) }),
  ]),
  // 80 · 西伯利亚荒原  跨桥代价高，二、三号先采宝石。一、三、四、五号能覆盖敌岸，其余两家优先陆路。
  chart('world:78b212107ff9da51', 'xmp30s6', 'standard', [
    slot(38, 108, {
      mine: p(31, 109), contest: p(59, 122), coasts: [[p(31, 122), [2, 3]]],
      roads: [0, 81, 124, 103, 141, 181],
    }),
    slot(90, 148, { gems: p(112, 159), contest: p(78, 128), roads: [79, 0, 49, 132, 146, 116] }),
    slot(139, 169, {
      gems: p(119, 164), contest: p(144, 136), coasts: [[p(126, 179), [1, 2]]],
      roads: [123, 49, 0, 117, 131, 102],
    }),
    slot(108, 87, {
      mine: p(111, 83), contest: p(134, 99), coasts: [[p(124, 88), [5]], [p(105, 108), [1]]],
      roads: [104, 132, 117, 0, 89, 106],
    }),
    slot(136, 55, {
      mine: p(135, 61), contest: p(134, 97), coasts: [[p(122, 61), [4]]],
      roads: [141, 146, 128, 89, 0, 78],
    }),
    slot(191, 111, { mine: p(186, 107), contest: p(139, 100), roads: [181, 117, 102, 105, 78, 0] }),
  ]),
  // 84 · 山丘对决  一、三号从家门口接近宝石带，二、四号另取独立宝石区。四号让先头部队到地基外侧警戒，放弃隔崖远井。二、三号结盟时由近者取井。
  chart('world:648d4caa5e8bcb6e', 'xhills', 'standard', [
    slot(88, 38, {
      gems: p(110, 47), claim: p(97, 63), second: p(106, 87), contest: p(110, 47), roads: [0, 52, 87, 62],
    }),
    slot(136, 79, {
      settle: p(116, 104), gems: p(117, 108), claim: p(83, 85), second: p(97, 63), contest: p(116, 55),
      roads: [74, 0, 44, 88],
    }),
    slot(72, 125, { gems: p(53, 115), claim: p(83, 85), contest: p(52, 113), roads: [87, 64, 0, 46] }),
    slot(28, 83, {
      settle: p(52, 54), picket: p(57, 54), gems: p(53, 50), contest: p(49, 105), roads: [36, 88, 74, 0],
    }),
  ]),
  // 86 · 正式锦标赛地图 B  两侧开向各自宝石，争近岸两井，船厂和陆军分用不同进攻方向。
  chart('world:b3f2c481a80c2392', 'xtn04t2', 'standard', [
    slot(89, 124, {
      gems: p(73, 111), claim: p(51, 92), second: p(129, 91), contest: p(111, 75), flank: p(111, 75),
      coasts: [[p(75, 129), [2]]],
    }),
    slot(93, 58, {
      gems: p(105, 76), claim: p(129, 91), second: p(51, 92), contest: p(71, 108), flank: p(71, 108),
      coasts: [[p(93, 46), [1]]],
    }),
  ]),
  // 87 · 天寒地冻  四家只有两口油井，优先争夺本侧可达的油井，桥头受阻时用共用水道开第二条战线。
  chart('world:48f67ff9ae3b7855', 'frstbite', 'standard', [
    slot(65, 95, {
      mine: p(63, 103), claim: p(106, 97), contest: p(87, 103), coasts: [[p(49, 91), [2, 3, 4]]],
      roads: [0, 80, 96, 71],
    }),
    slot(110, 63, {
      mine: p(98, 61), claim: p(106, 97), contest: p(102, 85), coasts: [[p(116, 53), [1, 3, 4]]],
      roads: [80, 0, 74, 96],
    }),
    slot(142, 112, {
      mine: p(142, 100), claim: p(98, 106), contest: p(104, 117), coasts: [[p(157, 112), [1, 2, 4]]],
      roads: [96, 74, 0, 72],
    }),
    slot(98, 139, {
      mine: p(110, 138), claim: p(98, 106), contest: p(88, 103), coasts: [[p(92, 150), [1, 2, 3]]],
      roads: [71, 96, 72, 0],
    }),
  ]),
  // 88 · 恐怖岛  二、四号从两端靠近中部宝石，一、三号稳守近矿并侦察中央。各看一侧油井和维修车间。
  chart('world:bb454fce8deed227', 'facedown', 'standard', [
    slot(51, 95, {
      build: false, mine: p(50, 100), claim: p(77, 112), second: p(73, 72), contest: p(82, 94),
      roads: [0, 63, 90, 66],
    }),
    slot(96, 50, {
      settle: p(91, 79), gems: p(93, 82), claim: p(114, 75), second: p(73, 72), roads: [40, 0, 50, 61],
    }),
    slot(141, 95, {
      build: false, mine: p(143, 90), claim: p(114, 75), second: p(117, 116), contest: p(110, 101),
      roads: [90, 64, 0, 64],
    }),
    slot(96, 140, {
      settle: p(97, 113), gems: p(99, 109), claim: p(77, 112), second: p(117, 116),
      roads: [46, 63, 44, 0],
    }),
  ]),
  // 89 · 火线冲突  两边各短移约六格，展开在家门井与矿地之间，不派首批工程师远征。装甲从敌矿一侧切入。
  chart('world:f72fb392f0c7ffda', 'xmp29u2', 'standard', [
    slot(52, 97, { settle: p(48, 92), mine: p(47, 85), claim: p(44, 91), flank: p(80, 41) }),
    slot(65, 20, { settle: p(67, 26), mine: p(66, 31), claim: p(71, 31), flank: p(37, 77) }),
  ]),
  // 91 · 黄金国  绕桥一圈比直线远得多，两家先看各侧机场，利用共用湖面打击对岸。
  chart('world:7da404b0a959788f', 'xmp14t2', 'standard', [
    slot(27, 57, { mine: p(22, 58), claim: p(53, 77), contest: p(49, 58), coasts: [[p(44, 68), [2]]] }),
    slot(59, 28, { mine: p(61, 21), claim: p(87, 39), contest: p(60, 52), coasts: [[p(72, 41), [1]]] }),
  ]),
  // 93 · 三叉路口  一、二号和四、五号各自相距十格车程。同岸邻居为敌时各退到本侧矿地，结盟时就地展开。三、六号先采宝石，暂不派工程师远行跨桥。
  chart('world:f70b4aae01efd3ab', 'triplecrossed', 'standard', [
    slot(30, 118, {
      mine: p(21, 120), contest: p(52, 125), flank: p(132, 103),
      refuge: { at: p(22, 117), mine: p(20, 119) }, roads: [0, 10, 18, 129, 119, 145],
    }),
    slot(40, 108, {
      mine: p(44, 105), contest: p(55, 126), flank: p(131, 102),
      refuge: { at: p(45, 92), mine: p(45, 97) }, roads: [10, 0, 28, 119, 109, 135],
    }),
    slot(40, 136, {
      gems: p(47, 129), contest: p(70, 91), flank: p(137, 105), roads: [18, 28, 0, 139, 129, 155],
    }),
    slot(157, 68, {
      mine: p(169, 69), contest: p(134, 65), flank: p(55, 83),
      refuge: { at: p(168, 64), mine: p(169, 66) }, roads: [129, 119, 139, 0, 10, 18],
    }),
    slot(147, 78, {
      mine: p(144, 80), contest: p(131, 61), flank: p(56, 84),
      refuge: { at: p(143, 94), mine: p(143, 88) }, roads: [119, 109, 129, 10, 0, 28],
    }),
    slot(147, 50, {
      gems: p(140, 59), contest: p(112, 93), flank: p(50, 81), roads: [145, 135, 155, 18, 28, 0],
    }),
  ]),
  // 94 · 沙丘一角  两家近邻各取侧翼双井，先顾防守，绕向敌方矿车出入口。
  chart('world:47f9f309c1377930', 'pcofdune', 'standard', [
    slot(56, 81, {
      mine: p(60, 88), claim: p(56, 67), second: p(74, 85), contest: p(85, 68), flank: p(85, 68),
    }),
    slot(82, 54, {
      mine: p(90, 58), claim: p(68, 55), second: p(86, 73), contest: p(70, 84), flank: p(70, 84),
    }),
  ]),
  // 95 · 心脏地带  一、四号先拿本侧油井，二、三号侦察第二矿区，暂不派工程师长途争夺前哨站。
  chart('world:bec1d1a95628f0ad', 'xmp05t4', 'standard', [
    slot(114, 107, { build: false, mine: p(122, 106), claim: p(141, 80), roads: [0, 70, 61, 79] }),
    slot(98, 38, { build: false, mine: p(92, 29), contest: p(97, 57), roads: [70, 0, 98, 63] }),
    slot(70, 135, { build: false, mine: p(79, 136), contest: p(55, 118), roads: [61, 98, 0, 77] }),
    slot(59, 58, { build: false, mine: p(60, 51), claim: p(29, 86), roads: [79, 64, 77, 0] }),
  ]),
  // 96 · 水獭复仇记  各席从自家方向观察油井与桥口，近水湾不能覆盖敌岸，陆军仍走短桥。
  chart('world:4ff9d55c6233d960', 'ottersrevenge', 'standard', [
    slot(51, 50, {
      mine: p(45, 56), claim: p(79, 78), second: p(79, 83), contest: p(74, 72), roads: [0, 77, 113, 121],
    }),
    slot(49, 114, {
      mine: p(42, 108), claim: p(79, 83), second: p(84, 83), contest: p(71, 107), roads: [77, 0, 122, 74],
    }),
    slot(114, 49, {
      mine: p(106, 42), claim: p(84, 78), second: p(79, 78), contest: p(93, 56),
      roads: [113, 122, 0, 113],
    }),
    slot(112, 111, {
      mine: p(118, 105), claim: p(84, 83), second: p(84, 78), contest: p(93, 87),
      roads: [121, 74, 113, 0],
    }),
  ]),
  // 97 · 猪猡湾  六家先取近岸双井，侦察通向中间油区的道路。三、六号保留建造空间，船厂朝共用海湾展开。
  chart('world:15b761afdc3403ca', 'xbayopigs', 'standard', [
    slot(88, 177, {
      claim: p(78, 164), second: p(78, 190), contest: p(130, 172),
      coasts: [[p(98, 167), [2, 3, 4, 5, 6]]], roads: [0, 95, 69, 141, 118, 134],
    }),
    slot(183, 177, {
      claim: p(194, 164), second: p(194, 190), contest: p(141, 171),
      coasts: [[p(174, 167), [1, 3, 4, 5, 6]]], roads: [95, 0, 69, 117, 144, 134],
    }),
    slot(136, 218, {
      claim: p(136, 232), second: p(146, 231), contest: p(139, 173),
      coasts: [[p(126, 208), [1, 2, 4, 5, 6]]], roads: [69, 69, 0, 133, 134, 150],
    }),
    slot(90, 108, {
      claim: p(78, 95), second: p(78, 121), contest: p(130, 112), coasts: [[p(98, 98), [1, 2, 3, 5, 6]]],
      roads: [141, 117, 133, 0, 93, 67],
    }),
    slot(183, 108, {
      claim: p(194, 95), second: p(194, 121), contest: p(141, 111),
      coasts: [[p(174, 98), [1, 2, 3, 4, 6]]], roads: [118, 144, 134, 93, 0, 68],
    }),
    slot(136, 68, {
      claim: p(136, 54), second: p(126, 55), contest: p(140, 111),
      coasts: [[p(126, 78), [1, 2, 3, 4, 5]]], roads: [134, 134, 150, 67, 68, 0],
    }),
  ]),
  // 99 · 长征  首选能通向多家的外海，五、七、八号先采较近宝石，其他位置看护本岸矿区。
  chart('world:75b4de164c19e39a', 'xmp27t8', 'standard', [
    slot(147, 209, {
      mine: p(161, 205), contest: p(168, 188), coasts: [[p(156, 224), [2, 3, 4, 5, 6, 7, 8]]],
      roads: [0, 70, 166, 92, 128, 43, 39, 139],
    }),
    slot(209, 142, {
      mine: p(203, 148), contest: p(170, 121), coasts: [[p(216, 160), [1, 3, 4, 5, 6, 7, 8]]],
      roads: [70, 0, 97, 149, 44, 100, 33, 111],
    }),
    slot(123, 63, {
      mine: p(114, 59), contest: p(110, 109), coasts: [[p(112, 46), [1, 2, 4, 5, 6, 7, 8]]],
      roads: [170, 97, 0, 79, 56, 128, 135, 40],
    }),
    slot(69, 119, {
      mine: p(65, 127), contest: p(82, 91), coasts: [[p(83, 113), [8]]],
      roads: [92, 149, 79, 0, 105, 49, 116, 39],
    }),
    slot(167, 101, {
      gems: p(169, 114), contest: p(140, 159), coasts: [[p(177, 82), [1, 2, 3, 4, 6, 7, 8]]],
      roads: [128, 44, 56, 105, 0, 105, 89, 66],
    }),
    slot(109, 166, {
      mine: p(114, 173), contest: p(135, 158), roads: [43, 100, 128, 49, 105, 0, 68, 101],
    }),
    slot(176, 170, {
      gems: p(174, 184), contest: p(170, 121), roads: [39, 33, 135, 116, 89, 68, 0, 123],
    }),
    slot(102, 95, {
      gems: p(83, 90), contest: p(79, 91), coasts: [[p(102, 114), [4]]],
      roads: [143, 111, 40, 39, 66, 101, 123, 0],
    }),
  ]),
  // 101 · 马里布悬崖  一、二、五号先探本侧宝石，其他位置保近矿，沿崖下可走的桥口迂回。
  chart('world:762aac41f76e5cdf', 'xmp17t6', 'standard', [
    slot(147, 82, { gems: p(168, 80), contest: p(150, 115), roads: [0, 56, 93, 118, 155, 63] }),
    slot(190, 122, { gems: p(209, 125), contest: p(181, 150), roads: [56, 0, 75, 120, 178, 105] }),
    slot(150, 159, { mine: p(157, 167), contest: p(175, 158), roads: [93, 75, 0, 50, 116, 123] }),
    slot(103, 165, { mine: p(97, 155), contest: p(146, 128), roads: [118, 120, 50, 0, 68, 109] }),
    slot(38, 125, { gems: p(21, 111), contest: p(41, 90), roads: [155, 178, 116, 68, 0, 103] }),
    slot(96, 68, { mine: p(87, 76), contest: p(53, 84), roads: [63, 105, 123, 109, 103, 0] }),
  ]),
  // 102 · 绝对巅峰  一号利用山顶双宝石，二、三号分别占用同一矿带的两端，防近敌后向坡道推进。
  chart('world:5dcc9109d2475a73', 'topothehill', 'standard', [
    slot(38, 38, { gems: p(43, 33), contest: p(68, 78), flank: p(94, 78), roads: [0, 84, 85] }),
    slot(91, 105, { mine: p(95, 100), contest: p(36, 51), flank: p(63, 39), roads: [84, 0, 16] }),
    slot(105, 91, { mine: p(100, 95), contest: p(50, 36), flank: p(62, 33), roads: [85, 16, 0] }),
  ]),
  // 103 · xmp28u4  三家贴近宝石，四号先连到外侧宝石矿，避开医院绕路，沿不同街口争油井。
  chart('world:e0b74cfb3cc15566', 'xmp28u4', 'standard', [
    slot(82, 132, {
      gems: p(87, 131), claim: p(74, 94), second: p(86, 94), contest: p(77, 95), roads: [0, 104, 80, 66],
    }),
    slot(85, 28, {
      gems: p(89, 23), claim: p(88, 46), second: p(70, 46), contest: p(64, 45), roads: [104, 0, 59, 53],
    }),
    slot(46, 71, {
      gems: p(44, 66), claim: p(60, 51), second: p(60, 43), contest: p(77, 94), roads: [80, 59, 0, 108],
    }),
    slot(110, 71, {
      gems: p(128, 69), claim: p(131, 70), second: p(137, 70), contest: p(91, 107),
      roads: [66, 53, 108, 0],
    }),
  ]),
  // 105 · 拖车屋停驻场  二、四、六、八号改向外侧第二矿区铺开，分开拥挤的矿路。优先近敌，另派小队查看远处宝石。
  chart('world:1f9bd80381002fd9', 'trailerpark', 'standard', [
    slot(43, 87, { mine: p(46, 80), contest: p(70, 88), roads: [0, 28, 58, 41, 55, 83, 92, 94] }),
    slot(32, 115, { mine: p(21, 108), contest: p(70, 90), roads: [28, 0, 46, 13, 83, 95, 95, 97] }),
    slot(78, 121, { mine: p(78, 114), contest: p(79, 98), roads: [58, 46, 0, 33, 90, 92, 49, 80] }),
    slot(45, 128, { mine: p(51, 138), contest: p(74, 96), roads: [41, 13, 33, 0, 95, 98, 82, 92] }),
    slot(88, 42, { mine: p(82, 45), contest: p(81, 64), roads: [55, 83, 90, 95, 0, 30, 59, 43] }),
    slot(116, 31, { mine: p(109, 21), contest: p(84, 74), roads: [83, 95, 92, 98, 30, 0, 44, 13] }),
    slot(120, 75, { mine: p(112, 76), contest: p(87, 85), roads: [92, 95, 49, 82, 59, 44, 0, 31] }),
    slot(129, 44, { mine: p(138, 51), contest: p(84, 75), roads: [94, 97, 80, 92, 43, 13, 31, 0] }),
  ]),
  // 106 · 蒙大拿非军事区  四家各采本侧宝石，三、四号可争同一机场，结盟时让近者去，一号避开跨桥首占。
  chart('world:fcf4cd9fdc2f91da', 'xmp13s4', 'standard', [
    slot(97, 120, { gems: p(110, 126), contest: p(111, 103), roads: [0, 48, 103, 65] }),
    slot(49, 97, { gems: p(33, 80), contest: p(56, 62), roads: [48, 0, 91, 110] }),
    slot(90, 31, { gems: p(90, 19), claim: p(97, 54), contest: p(70, 56), roads: [103, 94, 0, 65] }),
    slot(142, 88, { gems: p(153, 91), claim: p(97, 54), contest: p(113, 103), roads: [66, 110, 65, 0] }),
  ]),
  // 108 · 狂野战区  二号优先看机场和油井，四号保住家矿，其余四家先采宝石，沿各自桥线侦察。
  chart('world:fab895fc23202fc7', 'xmp20t6', 'standard', [
    slot(171, 77, { gems: p(191, 80), contest: p(153, 61), roads: [0, 88, 167, 67, 158, 164] }),
    slot(216, 130, {
      mine: p(212, 121), claim: p(231, 114), second: p(175, 120), contest: p(205, 173),
      roads: [75, 0, 214, 139, 104, 180],
    }),
    slot(37, 140, { gems: p(55, 129), contest: p(61, 113), roads: [167, 214, 0, 132, 171, 99] }),
    slot(128, 43, { mine: p(119, 39), contest: p(151, 59), roads: [67, 139, 133, 0, 206, 219] }),
    slot(179, 198, { gems: p(201, 201), contest: p(202, 189), roads: [158, 104, 171, 206, 0, 76] }),
    slot(127, 216, { gems: p(111, 225), contest: p(71, 171), roads: [164, 180, 99, 219, 76, 0] }),
  ]),
  // 110 · 新顶点  两侧优先探宝石和开放油井，避开走不通的井群，装甲压向敌方矿缘。
  chart('world:5444a7c38e1c48a3', 'xnewhghts', 'standard', [
    slot(26, 50, {
      gems: p(38, 36), claim: p(39, 39), second: p(42, 39), contest: p(75, 33), flank: p(75, 33),
    }),
    slot(89, 52, {
      gems: p(81, 40), claim: p(83, 39), second: p(70, 70), contest: p(41, 32), flank: p(41, 32),
    }),
  ]),
  // 112 · 白令海峡  三号先采宝石但不限制建筑朝向，四号先采普通矿，其余取近宝石。按敌岸建船厂，四至六号分抢三座岛井。
  chart('world:263094c17a0940b2', 'xmp26s6', 'standard', [
    slot(108, 61, {
      gems: p(110, 51), landing: p(105, 116), contest: p(88, 84),
      coasts: [[p(122, 69), [2, 3, 4, 5]], [p(94, 61), [2, 3]]], roads: [0, 173, 86, 86, 155, 145],
    }),
    slot(103, 184, {
      gems: p(110, 178), landing: p(106, 130), contest: p(131, 165),
      coasts: [[p(104, 166), [1, 3, 4, 5]], [p(103, 195), [1, 3]]], roads: [173, 0, 119, 145, 76, 111],
    }),
    slot(60, 119, {
      build: false, gems: p(53, 126), landing: p(98, 123), contest: p(76, 92),
      coasts: [[p(67, 125), [1, 2, 4, 5]], [p(44, 110), [1, 2]]], roads: [86, 119, 0, 165, 179, 214],
    }),
    slot(158, 77, {
      mine: p(153, 80), landing: p(105, 116), contest: p(147, 52),
      coasts: [[p(143, 72), [1, 2, 3, 5]], [p(173, 64), [6]]], roads: [86, 145, 165, 0, 69, 59],
    }),
    slot(150, 146, {
      gems: p(161, 144), landing: p(106, 130), contest: p(133, 167),
      coasts: [[p(131, 146), [1, 2, 3, 4]]], roads: [155, 76, 179, 69, 0, 35],
    }),
    slot(171, 111, {
      gems: p(173, 119), landing: p(112, 121), contest: p(133, 167), roads: [145, 111, 214, 59, 35, 0],
    }),
  ]),
  // 113 · 正式锦标赛地图  四个出生点各对应一座过桥油井，分路侦察，二、三、四号还可看机场。
  chart('world:3a29c189ca46dc10', 'xtn02s4', 'standard', [
    slot(92, 138, {
      mine: p(102, 147), claim: p(118, 100), second: p(79, 117), contest: p(91, 96),
      roads: [0, 81, 120, 114],
    }),
    slot(40, 95, {
      mine: p(26, 94), claim: p(79, 117), second: p(85, 92), contest: p(83, 88), roads: [81, 0, 88, 121],
    }),
    slot(92, 42, {
      mine: p(83, 34), claim: p(63, 78), second: p(93, 84), contest: p(91, 82), roads: [120, 88, 0, 76],
    }),
    slot(137, 88, {
      mine: p(145, 81), claim: p(101, 62), second: p(93, 84), contest: p(97, 90),
      roads: [114, 121, 76, 0],
    }),
  ]),
  // 115 · 爆裂物  八家都有近宝石，优先陆路短的邻居，经济稳定后从共用海面开第二线。
  chart('world:4f6957b487f674b6', 'xpowdrkeg', 'standard', [
    slot(189, 109, {
      gems: p(189, 100), contest: p(161, 75), flank: p(161, 75),
      coasts: [[p(204, 109), [2, 3, 4, 5, 6, 7, 8]]], roads: [0, 115, 97, 73, 43, 41, 125, 67],
    }),
    slot(74, 162, {
      gems: p(64, 165), contest: p(52, 126), flank: p(52, 126), roads: [115, 0, 84, 49, 79, 92, 46, 104],
    }),
    slot(92, 78, {
      gems: p(82, 72), contest: p(56, 103), flank: p(56, 103),
      coasts: [[p(79, 83), [1, 2, 4, 5, 6, 7, 8]]], roads: [97, 84, 0, 96, 82, 58, 38, 50],
    }),
    slot(123, 174, {
      gems: p(114, 187), contest: p(138, 144), flank: p(138, 144),
      coasts: [[p(132, 189), [1, 2, 3, 5, 6, 7, 8]]], roads: [73, 49, 96, 0, 33, 90, 69, 114],
    }),
    slot(153, 146, {
      gems: p(149, 157), contest: p(136, 180), flank: p(136, 180),
      coasts: [[p(154, 160), [1, 2, 3, 4, 6, 7, 8]]], roads: [43, 79, 82, 33, 0, 62, 88, 86],
    }),
    slot(150, 84, {
      gems: p(157, 75), contest: p(123, 74), flank: p(123, 74), roads: [41, 92, 58, 90, 62, 0, 85, 28],
    }),
    slot(65, 116, {
      gems: p(55, 106), contest: p(97, 92), flank: p(97, 92),
      coasts: [[p(48, 113), [1, 2, 3, 4, 5, 6, 8]]], roads: [125, 46, 38, 69, 88, 85, 0, 79],
    }),
    slot(125, 60, {
      gems: p(111, 55), contest: p(152, 70), flank: p(152, 70),
      coasts: [[p(118, 74), [1, 2, 3, 4, 5, 6, 7]]], roads: [67, 104, 50, 114, 86, 28, 79, 0],
    }),
  ]),
  // 118 · 太平洋顶点  各自沿宝石开局，优先同侧油井，第二批侦察看中部资源，远湾暂缓开船厂。
  chart('world:fc3f212053cfbf3b', 'xpacific', 'standard', [
    slot(83, 146, {
      gems: p(89, 160), claim: p(77, 124), second: p(77, 121), contest: p(57, 129),
      roads: [0, 77, 126, 73],
    }),
    slot(43, 80, {
      gems: p(31, 88), claim: p(66, 76), second: p(69, 76), contest: p(62, 56), roads: [77, 0, 75, 128],
    }),
    slot(109, 44, {
      gems: p(103, 30), claim: p(115, 65), second: p(115, 68), contest: p(135, 61),
      roads: [126, 75, 0, 76],
    }),
    slot(147, 109, {
      gems: p(162, 102), claim: p(126, 114), second: p(123, 114), contest: p(131, 135),
      roads: [73, 128, 76, 0],
    }),
  ]),
  // 119 · 榴霰弹堆  二号取近前哨和宝石，三、四号各抢近井，一号先看可达路口。
  chart('world:c32e412e938e1b9a', 'xshrapnel', 'standard', [
    slot(30, 82, { mine: p(31, 95), claim: p(67, 77), contest: p(50, 102), roads: [0, 71, 129, 90] }),
    slot(79, 123, {
      gems: p(71, 135), claim: p(109, 115), second: p(118, 97), contest: p(65, 106),
      roads: [71, 0, 71, 118],
    }),
    slot(133, 75, {
      mine: p(137, 83), claim: p(118, 97), second: p(97, 75), contest: p(113, 97),
      roads: [129, 71, 0, 84],
    }),
    slot(80, 30, {
      mine: p(82, 24), claim: p(57, 48), second: p(97, 75), contest: p(99, 48), roads: [90, 118, 86, 0],
    }),
  ]),
  // 120 · 尖峰时刻  各走不同街口拿井，三号守宝石并看医院，避开被堵的实验室入口。
  chart('world:db2e6bb52109f330', 'rushhr', 'standard', [
    slot(110, 142, { gems: p(99, 158), claim: p(83, 142), contest: p(166, 77), roads: [0, 40, 55, 90] }),
    slot(144, 104, { mine: p(136, 94), claim: p(167, 77), contest: p(84, 141), roads: [40, 0, 77, 53] }),
    slot(68, 100, {
      gems: p(65, 109), claim: p(35, 102), second: p(68, 63), contest: p(83, 141), roads: [55, 77, 0, 60],
    }),
    slot(101, 52, { gems: p(87, 51), claim: p(68, 63), contest: p(166, 77), roads: [90, 53, 60, 0] }),
  ]),
  // 121 · xmp24t2  两家分别侦察共享宝石的两端，留在家矿起步。二号另给运输队标出远处油井。
  chart('world:ebbaab4f197bf4cc', 'xmp24t2', 'standard', [
    slot(24, 55, { contest: p(37, 44), flank: p(55, 43) }),
    slot(54, 28, { landing: p(109, 63), contest: p(43, 39), flank: p(41, 57) }),
  ]),
  // 122 · 竞技场  各角取近井，再看本侧机场或医院，四队从各自入口探中央大宝石矿。
  chart('world:da9a12a9a54d944a', 'xarena', 'standard', [
    slot(30, 83, {
      mine: p(26, 79), claim: p(48, 111), second: p(56, 76), contest: p(75, 83), roads: [0, 55, 110, 68],
    }),
    slot(84, 30, {
      mine: p(80, 25), claim: p(112, 48), second: p(76, 55), contest: p(83, 74), roads: [55, 0, 69, 109],
    }),
    slot(135, 83, {
      mine: p(139, 79), claim: p(121, 57), second: p(110, 88), contest: p(93, 83),
      roads: [110, 69, 0, 54],
    }),
    slot(84, 134, {
      mine: p(88, 138), claim: p(58, 121), second: p(87, 108), contest: p(83, 92),
      roads: [68, 109, 54, 0],
    }),
  ]),
  // 123 · 峡谷战争  绕峡谷陆路很长，三家守近矿并关注共用水域，一号另派小队观察宝石区。
  chart('world:c2f9a8a94b679248', 'xmp09t3', 'standard', [
    slot(116, 95, {
      mine: p(113, 103), contest: p(93, 78), coasts: [[p(123, 107), [2, 3]]], roads: [0, 89, 116],
    }),
    slot(76, 106, {
      mine: p(66, 104), contest: p(116, 78), coasts: [[p(60, 116), [1, 3]]], roads: [89, 0, 113],
    }),
    slot(96, 62, {
      mine: p(105, 64), contest: p(95, 107), coasts: [[p(103, 54), [1, 2]]], roads: [116, 113, 0],
    }),
  ]),
  // 124 · 地表零  四家近矿距离相似，不让首车远行，派小队争约二十五格外的宝石。
  chart('world:204556d9d760c08e', 'groundze', 'standard', [
    slot(27, 55, { mine: p(17, 54), contest: p(51, 54), roads: [0, 39, 54, 66] }),
    slot(55, 27, { mine: p(54, 16), contest: p(57, 51), roads: [39, 0, 66, 53] }),
    slot(65, 93, { mine: p(66, 104), contest: p(63, 68), roads: [54, 66, 0, 39] }),
    slot(93, 65, { mine: p(103, 66), contest: p(69, 65), roads: [66, 53, 39, 0] }),
  ]),
  // 126 · xmp07t4  各家优先本侧宝石，一、三号可走共用水面，二、四号以陆桥为主。
  chart('world:d9e443e0de2135cf', 'xmp07t4', 'standard', [
    slot(59, 92, {
      gems: p(46, 105), contest: p(95, 94), coasts: [[p(66, 79), [3]]], roads: [0, 65, 68, 141],
    }),
    slot(46, 145, { gems: p(55, 155), contest: p(60, 112), roads: [65, 0, 105, 177] }),
    slot(107, 97, {
      gems: p(93, 85), contest: p(79, 94), coasts: [[p(102, 83), [1]]], roads: [68, 105, 0, 94],
    }),
    slot(152, 47, { gems: p(159, 67), contest: p(120, 62), roads: [141, 177, 94, 0] }),
  ]),
  // 127 · 加州高速公路  沿公路两端分配四口油井，矿车从近处起步，另派小队观察路侧宝石。
  chart('world:d8eaa221467ebe93', 'xmp19t4', 'standard', [
    slot(52, 112, {
      build: false, mine: p(46, 112), claim: p(95, 132), second: p(86, 88), contest: p(78, 113),
      roads: [0, 58, 111, 60],
    }),
    slot(99, 55, {
      build: false, mine: p(88, 50), claim: p(86, 88), second: p(127, 91), contest: p(126, 76),
      roads: [58, 0, 68, 111],
    }),
    slot(163, 117, {
      build: false, mine: p(172, 115), claim: p(127, 91), second: p(136, 133), contest: p(136, 108),
      roads: [111, 68, 0, 54],
    }),
    slot(109, 165, {
      build: false, mine: p(110, 176), claim: p(136, 133), second: p(95, 132), contest: p(108, 137),
      roads: [60, 111, 54, 0],
    }),
  ]),
  // 128 · 纪念谷  六家各领近井，二、三、五号取宝石。四、五号结盟时，由离共享宝石带更近的四号警戒，五号继续采矿。三、四号另看机场。
  chart('world:21dbcf0fd3e1985b', 'monumentvalley', 'standard', [
    slot(64, 78, {
      mine: p(70, 72), claim: p(80, 57), contest: p(95, 88), roads: [0, 61, 108, 92, 119, 59],
    }),
    slot(32, 130, {
      gems: p(44, 151), claim: p(51, 130), contest: p(55, 118), roads: [61, 0, 72, 108, 151, 107],
    }),
    slot(97, 186, {
      gems: p(118, 173), claim: p(102, 161), second: p(112, 138), contest: p(116, 169),
      roads: [108, 72, 0, 49, 93, 142],
    }),
    slot(140, 144, {
      mine: p(148, 143), claim: p(155, 133), second: p(112, 138), contest: p(152, 118),
      roads: [92, 108, 49, 0, 46, 100],
    }),
    slot(183, 98, {
      gems: p(158, 113), claim: p(164, 77), contest: p(155, 118), coveredBy: 4,
      roads: [119, 151, 93, 46, 0, 66],
    }),
    slot(123, 44, {
      mine: p(124, 35), claim: p(107, 47), contest: p(138, 72), roads: [59, 107, 142, 100, 66, 0],
    }),
  ]),
  // 129 · 俄罗斯轮盘  八处起点沿环形道路分别拿井，相邻位置拆分首占。远宝石交给侦察队，首车留在近矿。
  chart('world:09a4c7e3df89bf20', 'xroulette', 'standard', [
    slot(50, 191, {
      mine: p(48, 184), claim: p(76, 183), second: p(55, 164), contest: p(77, 217),
      roads: [0, 53, 96, 142, 150, 146, 102, 56],
    }),
    slot(50, 138, {
      mine: p(50, 145), claim: p(55, 164), second: p(78, 147), contest: p(20, 159),
      roads: [53, 0, 46, 93, 143, 144, 101, 60],
    }),
    slot(93, 96, {
      mine: p(100, 96), claim: p(101, 118), second: p(122, 104), contest: p(95, 131),
      roads: [96, 46, 0, 48, 99, 101, 63, 97],
    }),
    slot(135, 52, {
      mine: p(138, 61), claim: p(144, 79), second: p(157, 22), contest: p(162, 57),
      roads: [142, 93, 48, 0, 55, 62, 100, 141],
    }),
    slot(190, 53, {
      mine: p(183, 48), claim: p(163, 57), second: p(185, 78), contest: p(217, 78),
      roads: [150, 143, 99, 55, 0, 55, 100, 142],
    }),
    slot(194, 108, {
      mine: p(194, 100), claim: p(218, 86), second: p(218, 78), contest: p(185, 80),
      roads: [146, 144, 101, 62, 55, 0, 47, 91],
    }),
    slot(151, 152, {
      mine: p(144, 151), claim: p(125, 140), second: p(140, 123), contest: p(149, 114),
      roads: [102, 101, 63, 100, 100, 47, 0, 45],
    }),
    slot(106, 193, {
      mine: p(99, 192), claim: p(83, 218), second: p(98, 166), contest: p(77, 217),
      roads: [56, 60, 97, 141, 142, 91, 45, 0],
    }),
  ]),
  // 131 · 紧要关头  近矿也需延伸建筑，远宝石不值得首采，从敌方侧翼矿道绕过正面。
  chart('world:aa35eb974b1befe5', 'xmp11t2', 'standard', [
    slot(53, 147, { mine: p(43, 137), contest: p(88, 105), flank: p(122, 43) }),
    slot(143, 48, { mine: p(138, 37), contest: p(104, 87), flank: p(46, 127) }),
  ]),
  // 132 · 重返巴黎  四人分抢不同街区的油井，三、四号可隔水打击，四号优先靠近宝石。
  chart('world:060776ff577a4429', 'xmp33u4', 'standard', [
    slot(51, 122, {
      mine: p(60, 131), claim: p(77, 108), second: p(41, 71), contest: p(119, 81), roads: [0, 62, 93, 79],
    }),
    slot(113, 102, {
      mine: p(104, 107), claim: p(120, 81), second: p(77, 108), contest: p(101, 62),
      roads: [62, 0, 68, 64],
    }),
    slot(101, 34, {
      mine: p(98, 24), claim: p(101, 60), second: p(120, 81), contest: p(77, 107),
      coasts: [[p(88, 33), [4]]], roads: [93, 68, 0, 47],
    }),
    slot(67, 45, {
      gems: p(81, 48), claim: p(41, 71), second: p(101, 60), contest: p(77, 107),
      coasts: [[p(80, 33), [3]]], roads: [79, 64, 47, 0],
    }),
  ]),
  // 134 · xtn03t8  一与八、二与三、四与五、六与七各有陆路近邻。二号改采另一侧矿带，过桥太远时利用外海。
  chart('world:9832c12aa00786fa', 'xtn03t8', 'standard', [
    slot(56, 134, {
      mine: p(43, 136), contest: p(102, 133), coasts: [[p(56, 117), [2, 3, 4, 5, 6, 7, 8]]],
      roads: [0, 158, 164, 179, 180, 159, 162, 69],
    }),
    slot(98, 94, {
      mine: p(111, 88), contest: p(133, 105), coasts: [[p(98, 78), [1, 3, 4, 5, 6, 7, 8]]],
      roads: [158, 0, 71, 157, 158, 172, 175, 154],
    }),
    slot(133, 56, {
      mine: p(127, 70), contest: p(133, 105), coasts: [[p(117, 56), [1, 2, 4, 5, 6, 7, 8]]],
      roads: [164, 71, 0, 163, 164, 178, 181, 160],
    }),
    slot(174, 97, {
      mine: p(185, 86), contest: p(166, 134), coasts: [[p(158, 97), [1, 2, 3, 5, 6, 7, 8]]],
      roads: [179, 157, 163, 0, 70, 159, 162, 175],
    }),
    slot(212, 135, {
      mine: p(199, 129), contest: p(166, 134), coasts: [[p(212, 118), [1, 2, 3, 4, 6, 7, 8]]],
      roads: [180, 158, 164, 70, 0, 160, 163, 176],
    }),
    slot(172, 174, {
      mine: p(159, 169), contest: p(132, 167), coasts: [[p(172, 158), [1, 2, 3, 4, 5, 7, 8]]],
      roads: [159, 172, 178, 159, 160, 0, 70, 155],
    }),
    slot(133, 213, {
      mine: p(141, 199), contest: p(132, 167), coasts: [[p(117, 213), [1, 2, 3, 4, 5, 6, 8]]],
      roads: [162, 175, 181, 162, 163, 70, 0, 158],
    }),
    slot(92, 171, {
      mine: p(87, 158), contest: p(102, 133), coasts: [[p(76, 171), [1, 2, 3, 4, 5, 6, 7]]],
      roads: [69, 154, 160, 175, 176, 155, 158, 0],
    }),
  ]),
  // 135 · 雪地生机  油井普遍偏远，一、二号不派首批工程师横穿全图，三、四号先拿本侧开放井。
  chart('world:fe1c862530f5b343', 'xmp16s4', 'standard', [
    slot(75, 67, { mine: p(80, 73), contest: p(81, 104), roads: [0, 112, 83, 75] }),
    slot(114, 111, { mine: p(106, 106), contest: p(83, 105), roads: [112, 0, 63, 69] }),
    slot(54, 148, {
      mine: p(47, 140), claim: p(81, 105), second: p(93, 98), contest: p(103, 85),
      roads: [83, 63, 0, 106],
    }),
    slot(140, 48, {
      mine: p(136, 56), claim: p(104, 85), second: p(94, 72), contest: p(93, 97), roads: [75, 69, 106, 0],
    }),
  ]),
  // 137 · 恶劣无剩  四家先拿双井。一、四号沿公共水面提前开港，二、三号给本侧双矿留出资金，船厂按经济和战况再建。
  chart('world:335c34f606804ede', 'xnorest', 'standard', [
    slot(19, 106, {
      build: p(12, 103), claim: p(12, 103), second: p(12, 106), coasts: [[p(31, 122), [2, 3, 4]]],
      roads: [0, 287, 293, 251],
    }),
    slot(106, 20, {
      build: p(102, 13), claim: p(102, 13), second: p(107, 13), roads: [287, 0, 313, 284],
    }),
    slot(184, 100, {
      build: p(191, 99), claim: p(191, 99), second: p(191, 97), roads: [293, 313, 0, 276],
    }),
    slot(97, 181, {
      claim: p(100, 190), second: p(96, 190), coasts: [[p(83, 169), [1, 2, 3]]],
      roads: [251, 284, 276, 0],
    }),
  ]),
  // 138 · 特区暴动  一号沿外侧矿带延伸，二号采宝石并看医院，三号避开穿城首占，四号取前哨。
  chart('world:bc7b1aaf30527b88', 'xmp34u4', 'standard', [
    slot(47, 114, { mine: p(52, 132), contest: p(81, 103), roads: [0, 124, 155, 85] }),
    slot(91, 137, {
      gems: p(96, 150), claim: p(138, 139), contest: p(107, 121), coasts: [[p(88, 127), [1, 3]]],
      roads: [124, 0, 126, 141],
    }),
    slot(183, 112, {
      mine: p(179, 99), contest: p(107, 120), coasts: [[p(175, 126), [1, 2]]], roads: [155, 126, 0, 99],
    }),
    slot(105, 29, { mine: p(104, 21), claim: p(113, 61), contest: p(107, 120), roads: [85, 141, 99, 0] }),
  ]),
  // 139 · 乡村乐  没有科技点，守住家矿，从相邻乡道切向近邻矿区，不为远宝石分散首批矿车。
  chart('world:1138bdd70605ebd8', 'xeb4', 'standard', [
    slot(48, 112, { mine: p(39, 111), contest: p(49, 70), flank: p(49, 70), roads: [0, 48, 82, 78] }),
    slot(66, 64, { mine: p(56, 70), contest: p(35, 100), flank: p(35, 100), roads: [48, 0, 61, 57] }),
    slot(124, 58, { mine: p(135, 63), contest: p(140, 100), flank: p(140, 100), roads: [82, 61, 0, 54] }),
    slot(123, 111, { mine: p(132, 107), contest: p(140, 70), flank: p(140, 70), roads: [78, 57, 54, 0] }),
  ]),
  // 141 · 生死斗  一号先拿开放井，二号留意近机场，水陆两路绕开隔绝的油区。
  chart('world:ac20adcbabb6cb2f', 'xgrinder', 'standard', [
    slot(98, 139, {
      build: false, mine: p(90, 139), claim: p(98, 153), second: p(103, 153), flank: p(116, 64),
      coasts: [[p(87, 155), [2]]],
    }),
    slot(97, 52, {
      build: false, mine: p(102, 52), claim: p(77, 52), second: p(91, 32), flank: p(79, 128),
      coasts: [[p(112, 39), [1]]],
    }),
  ]),
  // 142 · 甲板室后座  四家各取本侧油井和宝石，再各选一处离岛油井作为运兵登陆目标。
  chart('world:64c4b9157c7b4116', 'xround', 'standard', [
    slot(63, 64, {
      build: false, gems: p(58, 58), claim: p(51, 52), second: p(95, 52), landing: p(16, 71),
      roads: [0, 67, 36, 36],
    }),
    slot(83, 84, {
      build: false, gems: p(88, 91), claim: p(94, 96), second: p(52, 98), landing: p(76, 133),
      roads: [67, 0, 42, 40],
    }),
    slot(82, 65, {
      build: false, gems: p(90, 56), claim: p(95, 52), second: p(51, 52), landing: p(73, 16),
      roads: [36, 42, 0, 65],
    }),
    slot(64, 84, {
      build: false, gems: p(56, 92), claim: p(52, 98), second: p(51, 52), landing: p(16, 74),
      roads: [36, 40, 65, 0],
    }),
  ]),
  // 143 · 曼哈顿暴行  一、三号看维修车间，二号取医院，四号取油井和宝石。沿海用舰艇分担街区进攻。
  chart('world:3016a9b96fc0df08', 'manhatta', 'standard', [
    slot(131, 104, {
      gems: p(108, 108), claim: p(101, 63), second: p(75, 97), contest: p(92, 53),
      coasts: [[p(130, 123), [2, 3, 4]]], roads: [0, 67, 91, 78],
    }),
    slot(71, 139, {
      mine: p(71, 145), claim: p(60, 117), second: p(75, 97), contest: p(91, 53),
      coasts: [[p(76, 154), [1, 3, 4]]], roads: [67, 0, 119, 63],
    }),
    slot(88, 31, {
      mine: p(82, 31), claim: p(101, 63), second: p(88, 87), contest: p(98, 53),
      coasts: [[p(104, 32), [1, 2, 4]]], roads: [91, 119, 0, 52],
    }),
    slot(58, 76, {
      gems: p(55, 89), claim: p(88, 90), second: p(88, 87), contest: p(70, 47),
      coasts: [[p(73, 64), [1, 2, 3]]], roads: [78, 63, 52, 0],
    }),
  ]),
  // 145 · 咫尺天涯  三号向宝石矿移动八格，拉开与二号的距离。其余七家就地展开采宝石，过桥前先看本岸近敌。
  chart('world:d35a49d858e49bb3', 'nearoref', 'standard', [
    slot(38, 63, { gems: p(34, 67), contest: p(31, 88), roads: [0, 17, 33, 61, 63, 74, 79, 102] }),
    slot(53, 48, { gems: p(55, 60), contest: p(74, 74), roads: [17, 0, 18, 46, 78, 83, 79, 87] }),
    slot(71, 32, {
      settle: p(74, 40), gems: p(72, 45), contest: p(74, 74), roads: [36, 21, 0, 25, 91, 91, 74, 83],
    }),
    slot(99, 32, { gems: p(101, 39), contest: p(104, 61), roads: [61, 46, 28, 0, 110, 95, 78, 63] }),
    slot(39, 106, { gems: p(31, 95), contest: p(31, 72), roads: [63, 78, 99, 110, 0, 29, 46, 61] }),
    slot(68, 107, { gems: p(58, 96), contest: p(56, 88), roads: [73, 78, 99, 95, 29, 0, 19, 34] }),
    slot(85, 90, { gems: p(75, 81), contest: p(71, 55), roads: [78, 79, 82, 78, 46, 19, 0, 17] }),
    slot(100, 75, { gems: p(105, 64), contest: p(104, 45), roads: [102, 87, 91, 63, 61, 34, 17, 0] }),
  ]),
  // 146 · 冷战  一、三号先拿近井并留意相通的水面，二号走本岛油线，避免越桥绕路。
  chart('world:9132e035dbb9f35c', 'xmp18s3', 'standard', [
    slot(34, 118, {
      mine: p(23, 113), claim: p(30, 102), second: p(24, 100), contest: p(58, 135),
      coasts: [[p(56, 118), [3]]], roads: [0, 98, 65],
    }),
    slot(117, 39, {
      mine: p(112, 29), claim: p(143, 78), second: p(145, 83), contest: p(83, 82), roads: [98, 0, 124],
    }),
    slot(87, 138, {
      mine: p(75, 156), claim: p(96, 129), contest: p(60, 133), coasts: [[p(87, 120), [1]]],
      roads: [65, 124, 0],
    }),
  ]),
  // 149 · 海啸  四岛分离，先占本岛双井。雷达完成且油井已有收入时，抢在实验室前开港，确保有舰艇守住海岸。
  chart('world:0b1dc3b076813420', 'xtsunami', 'standard', [
    slot(56, 99, {
      mine: p(59, 91), claim: p(50, 106), second: p(51, 109), coasts: [[p(61, 116), [2, 3, 4]]],
      portBeforeLab: true,
    }),
    slot(100, 58, {
      mine: p(98, 62), claim: p(86, 49), second: p(84, 52), coasts: [[p(111, 47), [1, 3, 4]]],
      portBeforeLab: true,
    }),
    slot(134, 98, {
      mine: p(140, 89), claim: p(143, 93), second: p(145, 96), coasts: [[p(126, 84), [1, 2, 4]]],
      portBeforeLab: true,
    }),
    slot(106, 141, {
      mine: p(99, 139), claim: p(100, 149), second: p(83, 136), coasts: [[p(107, 155), [1, 2, 3]]],
      portBeforeLab: true,
    }),
  ]),
  // 150 · 百慕大三角洲  中间机场没有步行入口。三对近邻各守家矿，侦察队分向东西两侧宝石，避免挤向中心。
  chart('world:684d7ddb5d3ae7cb', 'xbermuda', 'standard', [
    slot(70, 133, { gems: p(57, 119), contest: p(51, 112), roads: [0, 74, 66, 22, 99, 47] }),
    slot(133, 86, { gems: p(122, 92), contest: p(116, 112), roads: [74, 0, 105, 52, 25, 118] }),
    slot(39, 71, { gems: p(55, 72), contest: p(45, 110), roads: [66, 105, 0, 86, 86, 19] }),
    slot(92, 133, { mine: p(84, 118), contest: p(116, 113), roads: [22, 52, 86, 0, 77, 67] }),
    slot(120, 61, { gems: p(108, 64), contest: p(119, 107), roads: [99, 25, 86, 77, 0, 99] }),
    slot(30, 90, { gems: p(47, 88), contest: p(47, 112), roads: [47, 118, 19, 67, 99, 0] }),
  ]),
  // 151 · 奥林巴斯山  沿各自山脚取不同油井，用小队看宝石，不把中立核电厂列为首选目标。
  chart('world:4c6fddfb48fe707f', 'xeb5', 'standard', [
    slot(56, 28, {
      gems: p(76, 32), claim: p(90, 38), second: p(65, 62), contest: p(78, 35), roads: [0, 51, 65, 88],
    }),
    slot(105, 74, {
      mine: p(109, 68), claim: p(77, 63), second: p(90, 38), contest: p(96, 51), roads: [51, 0, 86, 61],
    }),
    slot(30, 53, {
      mine: p(24, 70), claim: p(57, 71), second: p(49, 96), contest: p(35, 83), roads: [65, 86, 0, 62],
    }),
    slot(79, 107, {
      mine: p(77, 112), claim: p(49, 96), second: p(57, 71), contest: p(56, 105), roads: [88, 61, 62, 0],
    }),
  ]),
  // 152 · 灾难边缘  四家各取一口近井。三号朝西侧宝石带延伸，探明后先采宝石，保留家矿作退路。四号把机场列作备选。
  chart('world:ed9a5504605ad3ab', 'xdisaster', 'standard', [
    slot(53, 94, {
      gems: p(45, 105), claim: p(16, 91), second: p(53, 58), contest: p(94, 112), roads: [0, 90, 82, 100],
    }),
    slot(96, 54, {
      gems: p(79, 45), claim: p(91, 15), second: p(59, 52), contest: p(133, 76), roads: [90, 0, 87, 69],
    }),
    slot(98, 126, { gems: p(80, 134), claim: p(92, 167), contest: p(48, 107), roads: [82, 87, 0, 75] }),
    slot(134, 95, {
      gems: p(133, 76), claim: p(166, 93), second: p(127, 54), contest: p(107, 46),
      roads: [100, 69, 75, 0],
    }),
  ]),
  // 153 · 防卫区争夺  一、五号位前移到宝石圈的两侧，分采两片宝石。其余四家守住家矿，分别警戒通往宝石带的入口。
  chart('world:346f1755e0bbe739', 'xmp25t6', 'standard', [
    slot(61, 120, {
      settle: p(83, 118), gems: p(95, 112), contest: p(100, 106), roads: [0, 38, 56, 79, 67, 50],
    }),
    slot(82, 80, { mine: p(81, 66), contest: p(100, 106), roads: [50, 0, 46, 80, 71, 88] }),
    slot(118, 62, { mine: p(132, 51), contest: p(119, 91), roads: [69, 46, 0, 50, 85, 106] }),
    slot(162, 104, { mine: p(182, 110), contest: p(131, 112), roads: [101, 80, 50, 0, 51, 74] }),
    slot(150, 147, {
      settle: p(125, 132), gems: p(119, 126), contest: p(113, 131), roads: [64, 52, 70, 37, 0, 37],
    }),
    slot(104, 168, { mine: p(90, 174), contest: p(113, 131), roads: [57, 88, 106, 74, 60, 0] }),
  ]),
  // 155 · 攻击与防御  两侧各有前后位和双井，分采不同宝石，队友各拿一井，混战先顾近敌。
  chart('world:0197d1cd66a3cf23', 'offensedefense', 'standard', [
    slot(41, 92, {
      gems: p(37, 98), claim: p(29, 89), second: p(45, 104), contest: p(62, 82), flank: p(60, 49),
      roads: [0, 11, 44, 55],
    }),
    slot(52, 81, {
      gems: p(58, 76), claim: p(45, 104), second: p(29, 89), contest: p(72, 59), flank: p(67, 51),
      roads: [11, 0, 33, 44],
    }),
    slot(82, 53, {
      gems: p(76, 58), claim: p(89, 30), second: p(103, 44), contest: p(64, 78), flank: p(67, 83),
      roads: [44, 33, 0, 11],
    }),
    slot(93, 42, {
      gems: p(98, 38), claim: p(103, 44), second: p(89, 30), contest: p(72, 52), flank: p(74, 85),
      roads: [55, 44, 11, 0],
    }),
  ]),
  // 156 · 加州  六家从本侧宝石起步，沿不同公路取井，两翼分看邻近机场。
  chart('world:4c134dab5952cac7', 'xkaliforn', 'standard', [
    slot(104, 109, {
      gems: p(102, 114), claim: p(83, 86), second: p(76, 103), contest: p(100, 87),
      roads: [0, 45, 89, 68, 84, 36],
    }),
    slot(141, 66, {
      gems: p(141, 62), claim: p(126, 43), second: p(117, 34), contest: p(73, 82),
      roads: [45, 0, 51, 86, 135, 81],
    }),
    slot(96, 22, {
      gems: p(89, 20), claim: p(117, 34), second: p(126, 43), contest: p(79, 64),
      roads: [89, 51, 0, 49, 89, 134],
    }),
    slot(55, 59, {
      gems: p(56, 54), claim: p(76, 79), second: p(76, 61), contest: p(76, 85),
      roads: [68, 86, 49, 0, 42, 81],
    }),
    slot(21, 97, {
      gems: p(21, 92), claim: p(34, 118), second: p(43, 127), contest: p(60, 82),
      roads: [84, 135, 89, 42, 0, 55],
    }),
    slot(70, 140, {
      gems: p(65, 143), claim: p(43, 127), second: p(39, 121), contest: p(81, 102),
      roads: [36, 81, 134, 81, 55, 0],
    }),
  ]),
  // 157 · 坚守领土  内圈四家先取宝石和近井，外围一号可采宝石，二至四号守矿。按两个独立水域分配船厂。
  chart('world:e9d4ba081972c0e8', 'xterritor', 'standard', [
    slot(25, 125, {
      gems: p(27, 111), contest: p(57, 133), coasts: [[p(38, 135), [2, 5, 6]]],
      roads: [0, 62, 156, 115, 31, 63, 125, 121],
    }),
    slot(79, 175, {
      mine: p(85, 175), contest: p(68, 148), coasts: [[p(69, 161), [1, 5, 6]]],
      roads: [62, 0, 148, 152, 61, 29, 117, 122],
    }),
    slot(179, 77, {
      mine: p(176, 83), contest: p(147, 70), coasts: [[p(165, 66), [4, 7, 8]]],
      roads: [156, 148, 0, 59, 125, 119, 31, 67],
    }),
    slot(126, 26, {
      mine: p(120, 25), claim: p(133, 58), contest: p(145, 69), coasts: [[p(135, 38), [3, 7, 8]]],
      roads: [115, 152, 59, 0, 120, 123, 66, 30],
    }),
    slot(56, 123, {
      gems: p(56, 117), claim: p(58, 133), second: p(45, 105), contest: p(68, 145),
      coasts: [[p(44, 131), [1, 2, 6]]], roads: [31, 61, 125, 120, 0, 32, 94, 90],
    }),
    slot(79, 146, {
      gems: p(86, 141), claim: p(68, 146), second: p(98, 160), contest: p(60, 134),
      coasts: [[p(66, 139), [1, 2, 5]]], roads: [63, 29, 119, 123, 32, 0, 88, 93],
    }),
    slot(148, 80, {
      gems: p(151, 87), claim: p(145, 70), second: p(133, 58), contest: p(127, 107),
      coasts: [[p(158, 70), [3, 4, 8]]], roads: [125, 117, 31, 66, 94, 88, 0, 36],
    }),
    slot(122, 56, {
      gems: p(118, 57), claim: p(133, 58), second: p(106, 45), contest: p(144, 70),
      coasts: [[p(135, 49), [3, 4, 7]]], roads: [121, 122, 67, 30, 90, 93, 36, 0],
    }),
  ]),
  // 158 · 四角战争  四家先收本角家矿，按路程分配侧面油井，不让首辆矿车赶往远处宝石。
  chart('world:233d884456bdc8da', 'fourcorners', 'standard', [
    slot(19, 95, {
      mine: p(29, 105), claim: p(67, 68), second: p(55, 123), contest: p(61, 126),
      roads: [0, 87, 117, 153],
    }),
    slot(84, 161, {
      mine: p(75, 153), claim: p(55, 123), second: p(117, 117), contest: p(52, 120),
      roads: [87, 0, 151, 108],
    }),
    slot(95, 20, {
      mine: p(103, 28), claim: p(122, 58), second: p(67, 68), contest: p(90, 89),
      roads: [117, 151, 0, 95],
    }),
    slot(160, 85, {
      mine: p(152, 77), claim: p(117, 117), second: p(122, 58), contest: p(117, 51),
      roads: [153, 108, 95, 0],
    }),
  ]),
  // 161 · 超级大麻烦  同侧队友分采宝石和两翼油井。近邻敌对时二、三号移往外矿，四号退到宝石带东侧。
  chart('world:bfeae37bb9a58697', 'doubletrouble', 'standard', [
    slot(51, 125, {
      gems: p(55, 136), claim: p(18, 96), second: p(85, 117), contest: p(65, 94), roads: [0, 8, 131, 131],
    }),
    slot(59, 125, {
      gems: p(67, 135), claim: p(85, 117), second: p(18, 96), contest: p(65, 94),
      refuge: { at: p(62, 101), gems: p(64, 107) }, roads: [8, 0, 131, 131],
    }),
    slot(91, 29, {
      gems: p(92, 19), claim: p(53, 52), second: p(124, 43), contest: p(71, 77),
      refuge: { at: p(75, 34), mine: p(70, 38) }, roads: [134, 134, 0, 10],
    }),
    slot(101, 29, {
      gems: p(97, 17), claim: p(124, 43), second: p(53, 52), contest: p(71, 77),
      refuge: { at: p(111, 28), gems: p(104, 20) }, roads: [134, 134, 10, 0],
    }),
  ]),
]
