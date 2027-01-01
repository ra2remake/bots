import { chart, p, slot } from './chart.js'
import { arcticFront } from '../arctic.js'

// Coordinates follow physical editor slots, in order. See chart.ts for defaults.
// prettier-ignore
export const wealth = [
  // 20 · 正式錦標賽地圖  混战各赴四井区。若一与二、三与四结盟，一、三号分别守本侧双井先出坦克，掩护搭档迁移。
  chart('world:ea37898917287a29', 'xtn02mw', 'megawealth', [
    slot(92, 138, {
      settle: p(63, 130), claim: p(63, 134), second: p(68, 134), roads: [0, 40, 114, 150],
      cover: { ally: 2, claim: p(101, 150), second: p(97, 153), roads: [0, 81, 120, 115] },
    }),
    slot(40, 95, { settle: p(53, 62), claim: p(47, 61), second: p(47, 66), roads: [141, 0, 48, 111] }),
    slot(92, 42, {
      settle: p(111, 53), claim: p(111, 46), second: p(116, 46), roads: [113, 159, 0, 51],
      cover: { ally: 4, claim: p(79, 29), second: p(75, 32), roads: [120, 88, 0, 76] },
    }),
    slot(137, 88, {
      settle: p(134, 120), claim: p(132, 115), second: p(132, 110), roads: [42, 107, 148, 0],
    }),
  ]),
  // 29 · 正面衝突  各家从两座近油井起步，沿本侧桥头分抢外围油井，避开对岸绕路。
  chart('world:b856562cc0aa08fd', 'xmp23mw', 'megawealth', [
    slot(103, 46, {
      claim: p(98, 40), second: p(106, 35), contest: p(120, 78), roads: [0, 112, 147, 85],
    }),
    slot(33, 101, { claim: p(28, 95), second: p(24, 101), contest: p(71, 73), roads: [112, 0, 66, 152] }),
    slot(96, 140, {
      claim: p(93, 131), second: p(95, 150), contest: p(106, 117), roads: [147, 66, 0, 134],
    }),
    slot(153, 84, {
      claim: p(159, 77), second: p(161, 86), contest: p(122, 77), roads: [85, 152, 133, 0],
    }),
  ]),
  // 37 · 電塔  四角先抢脚下油井，再沿通路分组拿外井，不让工程师卡在电塔旁的围墙外。
  chart('world:631679eb7747d17f', 'xtowermw', 'megawealth', [
    slot(104, 28, { claim: p(98, 22), second: p(94, 23), contest: p(147, 58), roads: [0, 165, 93, 88] }),
    slot(100, 170, {
      claim: p(105, 175), second: p(104, 179), contest: p(58, 141), roads: [165, 0, 86, 89],
    }),
    slot(33, 104, { claim: p(27, 98), second: p(23, 99), contest: p(63, 146), roads: [93, 86, 0, 164] }),
    slot(172, 98, {
      claim: p(177, 103), second: p(176, 107), contest: p(143, 54), roads: [88, 89, 164, 0],
    }),
  ]),
  // 38 · 蒙大拿非軍事區  一号位移到三井之间，四号位向双井靠拢。另两家沿同岸近井发展，过桥前侦察机场方向。
  chart('world:9153d26964e5f6d7', 'xmp13mw', 'megawealth', [
    slot(97, 120, {
      settle: p(105, 129), claim: p(92, 132), second: p(112, 127), contest: p(111, 103),
      roads: [0, 56, 112, 70],
    }),
    slot(49, 97, { claim: p(58, 102), second: p(65, 105), contest: p(56, 62), roads: [48, 0, 91, 110] }),
    slot(90, 31, { claim: p(88, 39), second: p(93, 45), contest: p(70, 56), roads: [103, 94, 0, 65] }),
    slot(142, 88, {
      settle: p(145, 85), claim: p(142, 76), second: p(155, 89), contest: p(113, 103),
      roads: [69, 113, 62, 0],
    }),
  ]),
  // 39 · 太平洋頂點  家门井近在三至五格，工程师沿本侧井群展开，侦察队查看过桥方向。
  chart('world:861c662d745ad500', 'xpacificmw', 'megawealth', [
    slot(83, 146, {
      claim: p(87, 141), second: p(87, 137), contest: p(77, 123), roads: [0, 77, 130, 74],
    }),
    slot(43, 80, { claim: p(49, 86), second: p(49, 90), contest: p(68, 76), roads: [77, 0, 75, 133] }),
    slot(109, 44, {
      claim: p(104, 48), second: p(100, 48), contest: p(115, 67), roads: [130, 75, 0, 75],
    }),
    slot(148, 108, {
      claim: p(143, 103), second: p(139, 103), contest: p(124, 113), roads: [74, 133, 75, 0],
    }),
  ]),
  // 43 · 黃金國  一号迁往机场旁的油田，先占油井再取机场。二号守住出生点北侧的双井，兼顾桥头和海岸。
  chart('world:db465c6023236b36', 'xmp14mw', 'megawealth', [
    slot(27, 57, { settle: p(63, 79), claim: p(58, 84), second: p(53, 77) }),
    slot(59, 28, { claim: p(65, 18), second: p(58, 16), coasts: [[p(72, 41), [1]]] }),
  ]),
  // 52 · 四角戰爭  各守一角的成组油井，第二批侦察沿通往中部的道路展开。
  chart('world:30e861a97e2d1d42', 'fourcornersmw', 'megawealth', [
    slot(19, 95, {
      build: p(30, 106), claim: p(31, 107), second: p(31, 111), contest: p(54, 123),
      roads: [0, 87, 117, 153],
    }),
    slot(84, 161, {
      claim: p(73, 150), second: p(69, 150), contest: p(55, 125), roads: [87, 0, 151, 108],
    }),
    slot(95, 20, {
      claim: p(105, 30), second: p(109, 30), contest: p(121, 58), roads: [117, 151, 0, 95],
    }),
    slot(160, 85, {
      claim: p(149, 74), second: p(145, 74), contest: p(124, 58), roads: [153, 108, 95, 0],
    }),
  ]),
  // 53 · 山多納海峽  一、二号沿山口短移到密集油田，三、四号守住近井。先取两井，再看周围的机场、前哨和维修车间。
  chart('world:c58ff8d5c2d0cfc8', 'sedonapassmw', 'megawealth', [
    slot(40, 136, { settle: p(42, 129), claim: p(42, 124), second: p(45, 124), roads: [0, 73, 62, 102] }),
    slot(90, 178, { settle: p(85, 181), claim: p(80, 182), second: p(80, 179), roads: [61, 0, 110, 58] }),
    slot(78, 73, { claim: p(73, 61), second: p(76, 61), roads: [64, 105, 0, 114] }),
    slot(143, 148, { claim: p(151, 141), second: p(151, 144), roads: [104, 53, 114, 0] }),
  ]),
  // 56 · 黃塵地帶  发电厂和兵营沿本侧四井区铺开，先取近处两井，再沿侧路逼近另一排油田。
  chart('world:9916b38beb75fc8f', 'xdustbowlmw', 'megawealth', [
    slot(70, 116, { build: p(81, 106), claim: p(81, 106), second: p(81, 110), flank: p(59, 50) }),
    slot(79, 34, { build: p(68, 44), claim: p(68, 44), second: p(68, 40), flank: p(90, 100) }),
  ]),
  // 74 · 死亡谷之女  四家各自拿下近井后观察过谷桥口，搭档不重复走同一条油线。
  chart('world:e131c58a802ad5d8', 'deathvalleygirlmw', 'megawealth', [
    slot(106, 25, {
      claim: p(106, 18), second: p(102, 16), contest: p(70, 53), roads: [0, 44, 127, 101],
    }),
    slot(118, 69, {
      claim: p(113, 74), second: p(109, 74), contest: p(93, 92), roads: [44, 0, 104, 111],
    }),
    slot(52, 132, {
      claim: p(52, 140), second: p(49, 143), contest: p(85, 99), roads: [127, 104, 0, 41],
    }),
    slot(40, 91, { claim: p(43, 80), second: p(47, 80), contest: p(64, 64), roads: [101, 111, 41, 0] }),
  ]),
  // 77 · 湖泊之戰  沿湖两侧先拿双井，等收入和科技稳定后考虑船厂，装甲绕湖看外侧油井。
  chart('world:82f45baddb8e0ecb', 'xmp08mw', 'megawealth', [
    slot(27, 50, { claim: p(23, 45), second: p(19, 49), flank: p(59, 94), coasts: [[p(42, 50), [2]]] }),
    slot(82, 87, { claim: p(73, 94), second: p(79, 95), flank: p(49, 42), coasts: [[p(82, 70), [1]]] }),
  ]),
  // 78 · 雪地生機  一、二号从内圈移向各自的密集油井，三、四号就地取双井，侦察队回看内圈的空井。
  chart('world:95d52267cba8d5a1', 'xmp16mw', 'megawealth', [
    slot(76, 72, {
      settle: p(55, 79), claim: p(54, 86), second: p(49, 91), contest: p(82, 73), roads: [0, 101, 67, 75],
    }),
    slot(111, 108, {
      settle: p(146, 94), claim: p(144, 88), second: p(152, 88), contest: p(105, 105),
      roads: [106, 0, 99, 40],
    }),
    slot(48, 143, { claim: p(42, 143), second: p(57, 149), contest: p(75, 143), roads: [84, 72, 0, 94] }),
    slot(128, 55, { claim: p(126, 45), second: p(111, 40), contest: p(102, 41), roads: [68, 68, 94, 0] }),
  ]),
  // 79 · 圍攻之都  上下城区道路分割，各组就近取双井，只在有车道的城区选首攻方向。
  chart('world:5e2909546a084514', 'xeb1mw', 'megawealth', [
    slot(85, 78, { claim: p(78, 87), second: p(82, 87), contest: p(52, 104), roads: [0, 51, 0, 0] }),
    slot(34, 78, { claim: p(42, 87), second: p(46, 87), contest: p(58, 104), roads: [51, 0, 0, 0] }),
    slot(41, 45, { claim: p(43, 36), second: p(47, 36), contest: p(71, 18), roads: [0, 0, 0, 46] }),
    slot(87, 44, { claim: p(79, 36), second: p(83, 36), contest: p(68, 20), roads: [0, 0, 46, 0] }),
  ]),
  // 81 · 寶石山谷  四个岸段各拿两井，改以外井为侦察目标，有稳定油收后争海权。
  chart('world:84ac6b1130fe625a', 'xvalleymw', 'megawealth', [
    slot(101, 151, {
      claim: p(102, 158), second: p(106, 158), contest: p(128, 115), coasts: [[p(90, 162), [2, 3, 4]]],
      roads: [0, 57, 92, 51],
    }),
    slot(56, 103, {
      claim: p(48, 102), second: p(48, 106), contest: p(90, 77), coasts: [[p(50, 118), [1, 3, 4]]],
      roads: [57, 0, 53, 91],
    }),
    slot(100, 59, {
      claim: p(97, 50), second: p(101, 50), contest: p(74, 92), coasts: [[p(88, 45), [1, 2, 4]]],
      roads: [92, 53, 0, 59],
    }),
    slot(147, 108, {
      claim: p(154, 104), second: p(154, 108), contest: p(111, 132), coasts: [[p(160, 118), [1, 2, 3]]],
      roads: [51, 91, 59, 0],
    }),
  ]),
  // 83 · 城市突擊戰  两家先抢本侧双井，保住收入再从南北两侧探查机场围墙。
  chart('world:2150c8c39da2a137', 'xmp06mw', 'megawealth', [
    slot(38, 73, {
      claim: p(33, 76), second: p(33, 61), gate: p(52, 57), enclosed: p(53, 54), contest: p(75, 54),
      flank: p(75, 55),
    }),
    slot(71, 37, {
      claim: p(76, 33), second: p(74, 47), gate: p(56, 53), enclosed: p(53, 54), contest: p(53, 76),
      flank: p(33, 56),
    }),
  ]),
  // 90 · 西伯利亞荒原  先取本侧双井中靠外的一口，把内侧近井留给后续工程师。远井仍须比较步行风险，船厂限能威胁敌岸的海湾。
  chart('world:9d1d90c83ec7140e', 'xmp30mw', 'megawealth', [
    slot(33, 107, {
      claim: p(21, 106), second: p(59, 85), contest: p(59, 122), coasts: [[p(31, 122), [2, 3]]],
      roads: [0, 86, 126, 103, 143, 186],
    }),
    slot(90, 148, {
      claim: p(81, 151), second: p(82, 127), contest: p(78, 128), roads: [84, 0, 49, 132, 146, 116],
    }),
    slot(139, 164, {
      claim: p(147, 156), second: p(110, 161), contest: p(144, 136), roads: [125, 49, 0, 112, 126, 97],
    }),
    slot(107, 93, {
      claim: p(104, 86), second: p(139, 115), contest: p(134, 99), coasts: [[p(124, 91), [5]]],
      roads: [104, 132, 112, 0, 89, 107],
    }),
    slot(136, 55, {
      claim: p(145, 52), second: p(147, 116), contest: p(134, 97), coasts: [[p(122, 61), [4]]],
      roads: [143, 146, 123, 89, 0, 78],
    }),
    slot(191, 111, {
      claim: p(178, 100), second: p(139, 115), contest: p(139, 100), roads: [186, 117, 97, 105, 78, 0],
    }),
  ]),
  // 92 · 海市蜃樓  首批工程师保两翼家门井，随后从侧翼油田穿插，不先远行拿车间。
  chart('world:6014872a1eb6ce10', 'saharamimw', 'megawealth', [
    slot(86, 136, { claim: p(83, 143), second: p(88, 146), contest: p(109, 129), flank: p(105, 52) }),
    slot(86, 36, { claim: p(88, 28), second: p(83, 25), contest: p(58, 40), flank: p(67, 121) }),
  ]),
  // 98 · 火線衝突  一号沿本侧成排的油井向城镇推进。二号先移到中场井群外，沿西侧连续占两井，阻止对手包揽中央油田。
  chart('world:1454ef2618b9727a', 'xmp29mw', 'megawealth', [
    slot(52, 97, {
      build: p(61, 101), claim: p(62, 102), second: p(62, 93), contest: p(55, 70), flank: p(82, 35),
    }),
    slot(65, 22, {
      settle: p(62, 55), claim: p(56, 61), second: p(56, 65), contest: p(55, 70), flank: p(72, 93),
    }),
  ]),
  // 100 · xmp20mw  多座断桥会切开路线，沿可达井群发展，首攻按过桥距离取舍。
  chart('world:a62b7294bbf4b723', 'xmp20mw', 'megawealth', [
    slot(171, 77, {
      claim: p(172, 66), second: p(164, 65), contest: p(153, 61), roads: [0, 88, 167, 67, 158, 164],
    }),
    slot(216, 130, {
      claim: p(215, 119), second: p(208, 118), contest: p(205, 173), roads: [75, 0, 213, 139, 104, 180],
    }),
    slot(37, 140, {
      claim: p(49, 147), second: p(49, 140), contest: p(61, 113), roads: [167, 213, 0, 140, 171, 100],
    }),
    slot(128, 43, {
      claim: p(118, 34), second: p(115, 39), contest: p(151, 59), roads: [67, 139, 140, 0, 206, 219],
    }),
    slot(179, 198, {
      claim: p(169, 204), second: p(169, 198), contest: p(202, 189), roads: [158, 104, 171, 206, 0, 76],
    }),
    slot(127, 216, {
      build: p(118, 206), claim: p(116, 204), second: p(119, 199), contest: p(107, 168),
      roads: [164, 180, 100, 219, 76, 0],
    }),
  ]),
  // 104 · 長征  五、六号向本侧井群铺开。若有搭档离目标油井更近，交给搭档警戒，侦察兵和装甲不重复前往。有稳定收入后再布船厂。
  chart('world:211b874d6c505692', 'xmp27mw', 'megawealth', [
    slot(140, 204, {
      claim: p(129, 211), second: p(127, 204), contest: p(117, 181),
      coasts: [[p(120, 211), [2, 3, 4, 5, 7, 8]]], coveredBy: 6,
      roads: [0, 73, 161, 90, 128, 42, 38, 134],
    }),
    slot(209, 142, {
      claim: p(199, 148), second: p(205, 153), contest: p(185, 163),
      coasts: [[p(216, 160), [1, 3, 4, 5, 7, 8]]], coveredBy: 7,
      roads: [73, 0, 96, 147, 45, 108, 36, 110],
    }),
    slot(123, 63, {
      claim: p(111, 57), second: p(109, 62), contest: p(157, 81),
      coasts: [[p(112, 46), [1, 2, 4, 5, 7, 8]]], coveredBy: 5, roads: [165, 96, 0, 74, 55, 131, 138, 37],
    }),
    slot(68, 118, {
      claim: p(62, 129), second: p(67, 102), contest: p(93, 144), coasts: [[p(83, 113), [8]]],
      coveredBy: 6, roads: [90, 147, 74, 0, 103, 49, 118, 37],
    }),
    slot(167, 101, {
      build: p(182, 114), claim: p(183, 115), second: p(165, 82), contest: p(161, 124),
      coasts: [[p(177, 82), [1, 2, 3, 4, 7, 8]]], roads: [128, 45, 55, 103, 0, 107, 92, 66],
    }),
    slot(103, 163, {
      build: p(90, 152), claim: p(88, 150), second: p(116, 179), contest: p(127, 203), coveredBy: 1,
      roads: [42, 108, 131, 49, 107, 0, 73, 82],
    }),
    slot(175, 173, {
      claim: p(170, 178), second: p(185, 164), contest: p(198, 148),
      coasts: [[p(185, 192), [1, 2, 3, 4, 5, 8]]], coveredBy: 2,
      roads: [38, 36, 138, 118, 92, 73, 0, 126],
    }),
    slot(102, 95, {
      claim: p(96, 83), second: p(93, 77), contest: p(127, 105), coasts: [[p(102, 114), [4]]],
      roads: [138, 110, 37, 37, 66, 82, 126, 0],
    }),
  ]),
  // 107 · 正式錦標賽地圖 A  两车分别向外侧油田移动约十三格，避开中央直道，先取外井并沿另一条油路绕侧。
  chart('world:ad8e2e02abc78d4c', 'xtn01mw', 'megawealth', [
    slot(58, 99, {
      settle: p(56, 112), claim: p(45, 111), second: p(36, 94), contest: p(81, 50), flank: p(81, 50),
    }),
    slot(99, 58, {
      settle: p(112, 56), claim: p(111, 45), second: p(94, 36), contest: p(50, 81), flank: p(50, 81),
    }),
  ]),
  // 109 · 馬里布懸崖  崖上六家各拿两井，再沿可达桥头观察，避免向孤立水域投钱。
  chart('world:99323c998f70dafe', 'xmp17mw', 'megawealth', [
    slot(147, 82, {
      claim: p(156, 72), second: p(154, 68), contest: p(150, 115), roads: [0, 56, 93, 118, 155, 63],
    }),
    slot(190, 122, {
      build: p(198, 135), claim: p(199, 136), second: p(202, 136), contest: p(181, 150),
      roads: [56, 0, 75, 120, 179, 105],
    }),
    slot(150, 159, {
      claim: p(158, 170), second: p(161, 170), contest: p(175, 158), roads: [93, 75, 0, 50, 117, 123],
    }),
    slot(103, 165, {
      build: p(96, 154), claim: p(94, 152), second: p(91, 152), contest: p(146, 128),
      roads: [118, 120, 50, 0, 69, 111],
    }),
    slot(38, 125, {
      claim: p(46, 135), second: p(48, 133), contest: p(41, 90), roads: [155, 179, 117, 69, 0, 103],
    }),
    slot(96, 68, {
      claim: p(108, 62), second: p(110, 60), contest: p(53, 84), roads: [63, 105, 123, 111, 103, 0],
    }),
  ]),
  // 114 · 地表零  四家环形相邻，先守家门井，再朝两侧空井铺开。
  chart('world:01bc2f7363cdddb7', 'groundzemw', 'megawealth', [
    slot(27, 55, { claim: p(16, 53), second: p(16, 58), contest: p(52, 66), roads: [0, 39, 55, 66] }),
    slot(55, 27, { claim: p(51, 15), second: p(56, 15), contest: p(53, 51), roads: [39, 0, 66, 53] }),
    slot(65, 93, { claim: p(68, 104), second: p(63, 104), contest: p(64, 67), roads: [55, 66, 0, 39] }),
    slot(93, 65, { claim: p(103, 66), second: p(103, 61), contest: p(67, 52), roads: [66, 53, 39, 0] }),
  ]),
  // 117 · 紀念谷  建筑向本侧油井群延伸，先拿双井再侦察谷口，留意另一条油路上的空井。
  chart('world:cf6066770e752c92', 'monumentvalleymw', 'megawealth', [
    slot(32, 130, {
      build: p(24, 123), claim: p(24, 123), second: p(24, 119), contest: p(55, 77),
      roads: [0, 61, 107, 72],
    }),
    slot(64, 78, {
      build: p(58, 74), claim: p(58, 74), second: p(60, 72), contest: p(106, 47), roads: [61, 0, 59, 108],
    }),
    slot(123, 44, {
      build: p(119, 33), claim: p(119, 33), second: p(123, 33), contest: p(81, 56),
      roads: [107, 59, 0, 142],
    }),
    slot(97, 186, {
      build: p(91, 193), claim: p(91, 193), second: p(95, 193), contest: p(101, 162),
      roads: [72, 108, 142, 0],
    }),
  ]),
  // 125 · 冰天雪地  油井版中央盆地没有宝石，八家留在外围取双井，再观察向内延伸的油线。
  chart('world:2f691e0eddf4cedc', 'xmp32mw', 'megawealth', [
    slot(39, 82, {
      claim: p(30, 83), second: p(27, 88), contest: p(64, 54), roads: [0, 51, 127, 78, 39, 98, 107, 121],
    }),
    slot(88, 34, {
      claim: p(87, 25), second: p(93, 22), contest: p(57, 58), roads: [51, 0, 98, 126, 90, 137, 64, 88],
    }),
    slot(151, 119, {
      claim: p(144, 127), second: p(142, 133), contest: p(121, 127),
      roads: [127, 98, 0, 69, 101, 37, 43, 42],
    }),
    slot(87, 157, {
      claim: p(80, 149), second: p(76, 153), contest: p(117, 161),
      roads: [78, 126, 69, 0, 39, 32, 94, 84],
    }),
    slot(50, 121, {
      claim: p(44, 122), second: p(50, 128), contest: p(28, 90), roads: [39, 90, 101, 39, 0, 72, 105, 95],
    }),
    slot(119, 152, {
      claim: p(128, 151), second: p(118, 161), contest: p(143, 127),
      roads: [98, 137, 37, 32, 72, 0, 79, 72],
    }),
    slot(146, 76, {
      claim: p(153, 74), second: p(146, 67), contest: p(124, 95),
      roads: [107, 64, 43, 94, 105, 79, 0, 33],
    }),
    slot(120, 83, {
      claim: p(117, 94), second: p(124, 96), contest: p(96, 94), roads: [121, 88, 42, 84, 95, 72, 33, 0],
    }),
  ]),
  // 133 · 北極圈  四号先过长桥，向两口油井之间的开阔地展开，再朝第一口井延伸。其余位置先防同岸近敌，搭档按两翼桥口分兵。
  chart('world:99da2588951c76eb', 'xmp22mw', 'megawealth', [
    slot(72, 210, {
      build: p(82, 222), claim: p(83, 223), second: p(78, 224), contest: p(91, 197),
      coasts: [[p(84, 195), [2, 3, 4]]],
    }),
    slot(32, 165, {
      claim: p(18, 165), second: p(18, 160), contest: p(43, 141), coasts: [[p(49, 157), [1, 3, 4]]],
    }),
    slot(45, 136, {
      claim: p(56, 143), second: p(52, 147), contest: p(42, 158),
      coasts: [[p(49, 155), [1, 2, 4]], [p(63, 131), [6]]],
    }),
    slot(100, 192, {
      settle: p(107, 160), build: p(115, 165), claim: p(115, 165), second: p(113, 154),
      contest: p(101, 138), coasts: [[p(115, 176), [5]], [p(93, 167), [1, 2, 3]]],
    }),
    slot(195, 107, {
      claim: p(191, 95), second: p(197, 95), contest: p(209, 85),
      coasts: [[p(182, 96), [6, 7, 8]], [p(185, 113), [4]]],
    }),
    slot(130, 54, {
      claim: p(140, 51), second: p(143, 47), contest: p(155, 39),
      coasts: [[p(144, 62), [5, 7, 8]], [p(124, 64), [3]]],
    }),
    slot(162, 30, { claim: p(159, 20), second: p(165, 19), contest: p(206, 82) }),
    slot(210, 74, {
      claim: p(198, 73), second: p(223, 76), contest: p(204, 96), coasts: [[p(197, 84), [5, 6, 7]]],
    }),
  ], arcticFront),
  // 136 · 正式錦標賽地圖 B  沿湖岸拿第一口家门井，备选井放在另一片油区，保留侧翼拐点和外海出口。
  chart('world:4b0e61cac3fd7349', 'xtn04mw', 'megawealth', [
    slot(89, 124, {
      claim: p(102, 126), second: p(67, 110), flank: p(74, 63), coasts: [[p(75, 129), [2]]],
    }),
    slot(93, 58, {
      claim: p(78, 58), second: p(114, 74), flank: p(108, 117), coasts: [[p(93, 46), [1]]],
    }),
  ]),
  // 140 · 防衛區爭奪  六家依次先取一侧的共用油井，兵营朝井口延伸，再争另一侧。与邻家结盟时把第二口井让给队友。
  chart('world:9c5e926b5fe2a736', 'xmp25mw', 'megawealth', [
    slot(61, 120, {
      build: p(86, 135), claim: p(87, 136), second: p(79, 105), contest: p(86, 135),
      roads: [0, 50, 69, 101, 89, 59],
    }),
    slot(82, 80, {
      build: p(81, 104), claim: p(79, 105), second: p(104, 78), contest: p(81, 104),
      roads: [50, 0, 46, 80, 72, 88],
    }),
    slot(118, 62, {
      build: p(106, 77), claim: p(104, 78), second: p(136, 85), contest: p(106, 77),
      roads: [69, 46, 0, 52, 85, 106],
    }),
    slot(162, 104, {
      build: p(138, 87), claim: p(136, 85), second: p(149, 119), contest: p(138, 87),
      roads: [101, 80, 52, 0, 51, 74],
    }),
    slot(150, 147, {
      build: p(150, 121), claim: p(149, 119), second: p(119, 146), contest: p(150, 121),
      roads: [89, 72, 85, 51, 0, 60],
    }),
    slot(104, 168, {
      build: p(118, 148), claim: p(119, 146), second: p(87, 136), contest: p(118, 148),
      roads: [59, 88, 106, 74, 60, 0],
    }),
  ]),
  // 144 · xtn03mw  八号保留紧凑布局，避免朝一号附近的油井拉长防线。各家先取双井，再从共用水面与短桥方向出击。
  chart('world:cf2bb46fe9c47faa', 'xtn03mw', 'megawealth', [
    slot(56, 134, {
      build: p(70, 143), claim: p(71, 144), second: p(71, 124), contest: p(102, 133),
      coasts: [[p(56, 117), [2, 3, 4, 5, 6, 7, 8]]], roads: [0, 160, 166, 179, 180, 160, 163, 69],
    }),
    slot(98, 94, {
      build: p(112, 103), claim: p(113, 104), second: p(113, 86), contest: p(133, 105),
      coasts: [[p(98, 78), [1, 3, 4, 5, 6, 7, 8]]], roads: [160, 0, 71, 158, 159, 172, 175, 156],
    }),
    slot(133, 56, {
      build: p(127, 72), claim: p(125, 73), second: p(144, 73), contest: p(133, 105),
      coasts: [[p(117, 56), [1, 2, 4, 5, 6, 7, 8]]], roads: [166, 71, 0, 164, 165, 178, 181, 162],
    }),
    slot(174, 97, {
      build: p(168, 112), claim: p(166, 113), second: p(184, 114), contest: p(166, 134),
      coasts: [[p(158, 97), [1, 2, 3, 5, 6, 7, 8]]], roads: [179, 158, 164, 0, 70, 160, 163, 175],
    }),
    slot(212, 135, {
      build: p(199, 128), claim: p(197, 126), second: p(198, 144), contest: p(167, 135),
      coasts: [[p(212, 118), [1, 2, 3, 4, 6, 7, 8]]], roads: [180, 159, 165, 70, 0, 161, 164, 176],
    }),
    slot(172, 174, {
      build: p(158, 183), claim: p(156, 184), second: p(156, 165), contest: p(132, 167),
      coasts: [[p(172, 158), [1, 2, 3, 4, 5, 7, 8]]], roads: [160, 172, 178, 160, 161, 0, 70, 156],
    }),
    slot(133, 213, {
      build: p(126, 200), claim: p(124, 198), second: p(144, 199), contest: p(132, 167),
      coasts: [[p(117, 213), [1, 2, 3, 4, 5, 6, 8]]], roads: [163, 175, 181, 163, 164, 70, 0, 159],
    }),
    slot(92, 171, {
      claim: p(84, 157), second: p(102, 157), contest: p(102, 133),
      coasts: [[p(76, 171), [1, 2, 3, 4, 5, 6, 7]]], roads: [69, 156, 162, 175, 176, 156, 159, 0],
    }),
  ]),
  // 147 · 雪谷  谷口四处油井群替代宝石，工程师分头占领本侧双井，装甲看另一条油线。
  chart('world:96cc031943125db7', 'xmp15mw', 'megawealth', [
    slot(95, 51, { claim: p(97, 42), second: p(95, 38), contest: p(107, 72), roads: [0, 53, 120, 96] }),
    slot(43, 87, { claim: p(44, 96), second: p(48, 100), contest: p(26, 110), roads: [53, 0, 108, 118] }),
    slot(104, 148, {
      build: p(112, 159), claim: p(113, 160), second: p(109, 163), contest: p(128, 132),
      roads: [120, 108, 0, 63],
    }),
    slot(143, 100, {
      claim: p(151, 92), second: p(146, 90), contest: p(172, 105), roads: [96, 118, 63, 0],
    }),
  ]),
  // 148 · xmp22s8mw  按本版平移后的出生点调整。四号过桥后在两井西侧靠岸展开，另看中部油田。搭档分走外侧通道，优先支援被袭的一侧。
  chart('world:673d4cf25508849d', 'xmp22s8mw', 'megawealth', [
    slot(69, 207, {
      build: p(79, 219), claim: p(80, 220), second: p(75, 221), contest: p(88, 194),
      coasts: [[p(81, 192), [2, 3, 4]]],
    }),
    slot(29, 162, {
      claim: p(15, 162), second: p(15, 157), contest: p(40, 138), coasts: [[p(46, 154), [1, 3, 4]]],
    }),
    slot(42, 133, {
      claim: p(53, 140), second: p(49, 144), contest: p(39, 155),
      coasts: [[p(46, 152), [1, 2, 4]], [p(60, 128), [6]]],
    }),
    slot(97, 189, {
      settle: p(103, 160), claim: p(112, 162), second: p(110, 151), contest: p(98, 135),
      coasts: [[p(112, 173), [5]], [p(90, 164), [1, 2, 3]]],
    }),
    slot(192, 104, {
      claim: p(188, 92), second: p(194, 92), contest: p(206, 82),
      coasts: [[p(179, 93), [6, 7, 8]], [p(182, 110), [4]]],
    }),
    slot(127, 51, {
      claim: p(137, 48), second: p(140, 44), contest: p(152, 36),
      coasts: [[p(141, 59), [5, 7, 8]], [p(121, 61), [3]]],
    }),
    slot(159, 27, { claim: p(156, 17), second: p(162, 16), contest: p(203, 79) }),
    slot(207, 71, {
      claim: p(195, 70), second: p(220, 73), contest: p(201, 93), coasts: [[p(194, 81), [5, 6, 7]]],
    }),
  ], arcticFront),
  // 154 · 酷熱乾旱  四家沿外圈分取相邻两井，用第二批侦察观察中央油线。
  chart('world:b1cb7ea3c69231df', 'dryheatmw', 'megawealth', [
    slot(43, 86, { claim: p(35, 89), second: p(39, 93), contest: p(15, 68), roads: [0, 42, 43, 42] }),
    slot(45, 44, { claim: p(37, 39), second: p(40, 36), contest: p(13, 66), roads: [42, 0, 40, 39] }),
    slot(85, 44, { claim: p(89, 35), second: p(93, 39), contest: p(110, 57), roads: [43, 40, 0, 39] }),
    slot(84, 83, { claim: p(88, 90), second: p(91, 87), contest: p(58, 107), roads: [42, 39, 39, 0] }),
  ]),
  // 159 · 心臟地帶  建筑朝第一口井延伸，接力占第二口。侦察队看通往两侧前哨的桥口，主力按实际陆路分线。
  chart('world:b8302503e338ca7b', 'xmp05mw', 'megawealth', [
    slot(114, 107, {
      build: p(124, 102), claim: p(124, 102), second: p(125, 109), contest: p(88, 87),
      roads: [0, 70, 61, 79],
    }),
    slot(98, 38, {
      build: p(88, 26), claim: p(88, 26), second: p(94, 23), contest: p(81, 57), roads: [70, 0, 98, 63],
    }),
    slot(70, 135, {
      build: p(81, 135), claim: p(81, 135), second: p(88, 135), contest: p(53, 110),
      roads: [61, 98, 0, 77],
    }),
    slot(59, 58, {
      build: p(57, 46), claim: p(57, 46), second: p(64, 46), contest: p(92, 53), roads: [79, 64, 77, 0],
    }),
  ]),
]
