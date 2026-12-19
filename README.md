# BOT 输入插件

原版和扩展共用 `lab:bots`。`index.ts` 导出 `controllers`，实现核心的 `BotPlugin` 接口。`apps/bot.ts` 是基础策略，`apps/bots/roster.ts` 注册 classic、showcase、adaptive、marshal、vanguard 五种策略。`apps/headless` 提供 Node Worker 入口。

```js
import { localMatch } from '@ra2remake/engine/apps/local-match.js'
import { controllers } from '@ra2remake/bots/index.js'
const game = localMatch(packs, id, 42, true, { controllers, strategies: ['showcase', 'adaptive'] })
game.advance(300)
game.close()
```

BOT 只获取公开简报、席位查询和指令接口。增加策略时实现 step、save、restore 和 cadence，更新注册表。更改存档脑状态格式时调整 botRevision。对局按输入回放时无需加载 BOT。可按版本替换控制器，无须将其写入数值层。

## 构建与迁移

包名 `@ra2remake/bots`。声明的运行和类型依赖包括 `@ra2remake/engine`。使用 Node.js 22 以上版本和 npm。多库工作区先在根目录执行 `npm ci` 和 `npm run build`。单独迁移时保留源码层级，将内部依赖按包名放入目标 npm workspace，先构建依赖，再在本库运行 `npm run build`。`dist` 提供 ESM，导入路径使用 `.js`。

本库有独立的 Git 历史，允许通过 npm 发布代码和规则，官方地图正文与媒体不进入发布包。迁移时核对依赖版本和本地资源，发布前检查授权及 `npm pack --dry-run` 清单。
