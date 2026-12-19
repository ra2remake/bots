# BOT 输入插件

本包以 `lab:bots` 出现在 MOD 管理中，默认启用。关闭后，遭遇战会移除强力、突击、发展和经典四种策略。“生产测试”由 `@ra2remake/mechanics` 提供。`bots.ts` 导出网页和 Node 宿主按需加载的工厂。`index.ts` 仍导出可直接传给引擎的 `controllers`，`apps/headless` 提供 Node Worker 入口。

```js
import { localMatch } from '@ra2remake/engine/apps/local-match.js'
import { controllers } from '@ra2remake/bots/index.js'
const game = localMatch(packs, id, 42, true, { controllers, strategies: ['classic', 'adaptive'] })
game.advance(300)
game.close()
```

BOT 只获取公开简报、席位查询和指令接口。增加策略时实现 step、save、restore 和 cadence，更新注册表与 package.json 中的 ra2remake.bots 清单。更改存档脑状态格式时调整 botRevision。对局按输入回放时无需加载 BOT。可按版本替换控制器，无须将其写入数值层。

## 遭遇战决策

| 类型            | 出击与经营                                                                     |
| --------------- | ------------------------------------------------------------------------------ |
| 强力 `adaptive` | 评估局部兵力、寻找暴露的矿区和基地侧翼，受阻时重新选路。                       |
| 突击 `vanguard` | 较小的装甲编队即可出击，优先集火和补充前线。                                   |
| 发展 `marshal`  | 保留更多矿车和工厂，等兵力占优后推进。                                         |
| 经典 `classic`  | 共用侦察、占领、生产和守备逻辑，以常规部队推进为主，不组织载具偷袭或间谍潜入。 |

开局根据公开出生区域、地形连通性和中立建筑类型安排侦察。工程师优先选择有收益、路程短、对方较难到达的目标。有守军时评估附近友军支援，跳过盟友建筑和已经失效的目标。失去视野后，BOT 只保留已知位置，实际攻击和进入命令仍需当前席位的可见目标。

原版苏军偏向犀牛坦克和动员兵，近距离更早施压。盟军以灰熊坦克和守备火力过渡。尤里版会更早考虑科技，苏军补战斗碉堡和铁幕，盟军装载战斗要塞，尤里以磁电坦克和镭射幽浮配合，派兵保护外出的奴隶矿场。隔海时优先考虑船厂与海空火力。最终可造单位、建筑和能力受当前规则、科技、资金与电力约束。

侦察分工、突袭队、进攻波次和冷却时间保存在可选的 `campaign` 字段中。读取不含该字段的旧存档时会重新规划，后续决策可能随 BOT 版本变化。地形连通缓存由公开信息重建。没有这些阵营的简化场景沿用通用控制器。

## 构建与迁移

包名 `@ra2remake/bots`。声明的运行和类型依赖包括 `@ra2remake/engine`。使用 Node.js 22 以上版本和 npm。多库工作区先在根目录执行 `npm ci` 和 `npm run build`。单独迁移时保留源码层级，将内部依赖按包名放入目标 npm workspace，先构建依赖，再在本库运行 `npm run build`。`dist` 提供 ESM，导入路径使用 `.js`。

本库有独立的 Git 历史，允许通过 npm 发布代码和规则，官方地图正文与媒体不进入发布包。迁移时核对依赖版本和本地资源，发布前检查授权及 `npm pack --dry-run` 清单。
