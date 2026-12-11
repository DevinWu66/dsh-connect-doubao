# dsh-connect-doubao

把 **豆包（doubao.com）网页版**接入 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)：复用本机浏览器登录态，模型目录实时来自豆包自己的菜单接口，每一轮对话直接消耗你账号的额度。

不需要 API Key，不需要额外付费通道，也不用把 cookie 交出去——凭据在本机用 Windows DPAPI 密封保存。

## 它能做什么

| 能力 | 说明 |
| --- | --- |
| 独立设置页 | 左侧导航多一栏「豆包」，四页：账号 / 模型 / 能力 / 诊断 |
| 模型目录实时发现 | 读 `brief_list` 菜单接口，拿到当前账号真实可用的模型（实测 20 个），不可达时回落内置 5 条 |
| 倍率与活动标签 | 从 `tag_list` 解析出 `x0.01`、`限时优惠`，直接写进模型名，选择器里一眼可比价 |
| 逐模型思考档位 | 按 `reasoning_effort_config.option_list` 为每个模型声明**它自己**的档位（GLM 只有低/高/最高，Qwen 有低/高/极高），选择器里不会出现该模型没有的深度 |
| 关闭思考 | 「关闭」档发 `reasoning_effort: 0`，上游不产生任何思考块；这与不传该字段不同——不传会回落到模型默认，而默认会思考 |
| 模型勾选 | 草稿式编辑，未保存有提示，保存后立即重建 provider |
| 多账号 | `~/.dsh/doubao-vault/<id>.dpapi` 一账号一文件，可切换、可删除、可测试 |
| 失败自动换号 | 一个回合内按 active → 其余可用账号依次重试；请求本身不合法时不换号 |
| 额度看板 | 套餐额度与活动赠送分项显示，含到期时间与剩余百分比 |
| 输入框胶囊 | 只在当前选中豆包模型时出现；生成中显示实时 `tok/s`，空闲显示剩余额度 |
| 实时速率 | 首字延迟（TTFT）与输出速率（tok/s）逐轮测量，点开胶囊看详情 |
| 逐模型测速 | 每个模型一个「测速」按钮，发一条短请求实测，结果会记住 |
| 可用性测试 | 逐模型「可用性」按钮，发真实体积请求，区分 可用 / 限流 / 风控 |
| 生图工具 | `doubao_draw_image`，默认关闭；走同一条 `/chat/completion` 通道 |
| 目录定时刷新 | 6 小时一次 + 10% 抖动，失败按 5/15/60 分钟退避，成功落盘复用 |
| 诊断页 | 只读表：区域、目录数、指纹、已注册 provider、工具开关状态 |
| 命令行 | `login` / `status` / `quota` / `models` 四个子命令 |

## 安装

两种方式，选一种。

**方式一：下载发行版（不需要 git）**

到 [Releases](https://github.com/DevinWu66/dsh-connect-doubao/releases/latest) 下载 `dsh-connect-doubao-v0.1.0.tar.gz`，解压后进入目录：

```bash
node scripts/install-to-profile.cjs
```

**方式二：从仓库克隆**

```bash
git clone https://github.com/DevinWu66/dsh-connect-doubao.git
cd dsh-connect-doubao
node scripts/install-to-profile.cjs
```

安装脚本做三件事：复制到 `~/.dsh/profiles/<profile>/.local-packages/dsh-connect-doubao`、junction 进 profile 的 `node_modules`、把包名写进 `dsh.profile.bundles`。完成后重启 DeepSeek Harness。

登录：设置 → 豆包 → 账号 → 扫码登录。会拉起一个真实浏览器窗口，扫码后自动取回 cookie 并用 Windows DPAPI 密封到 `~/.dsh`。

依赖：Node 22.19+ 或 24+；`puppeteer-core` 可选（缺它时页面签名不可用，插件会在面板上说明）。

## 命令行

```bash
node lib/bin.js login     # 拉起 Chrome/Edge，扫码后密封 cookie
node lib/bin.js status    # 登录状态与到期时间
node lib/bin.js quota     # 额度明细
node lib/bin.js models    # 菜单发现到的模型列表
```

## 工作原理

```
DeepSeek Harness
      │  OpenAI /v1/chat/completions
      ▼
本机 shim（127.0.0.1，随机端口，进程内 bearer token）
      │  翻成豆包的 /chat/completion
      ▼
常驻无头标签页（已登录的 doubao.com）
      │  页面自己的 fetch 补 a_bogus / msToken
      ▼
豆包上游
```

三个关键点：

1. **请求必须由页面发出。** 豆包对每个 `/chat/completion` 校验页面脚本算出的签名 `a_bogus` 和一次性的 `msToken`。从 Node 直接构造的请求没有有效签名，上游回 `710022004`，`extra.decision` 里写的是 `type:"verify"`——这是风控拒绝，不是限流，也没有滑块可拖。同一份 body 换成页面内 `fetch` 就能正常回答。
2. **适配器走标准协议。** shim 把豆包帧翻成 OpenAI SSE，交给 `@deepseek-ai/dsh-llm-pi-ai` 消费，所以流式 delta、`tool_calls`、finish 原因、usage 都按标准路径处理，不是手写适配器。
3. **工具调用用围栏模拟。** 豆包没有 tools 字段，所以工具契约写在 prompt 里，模型用 ```doubao-tool 围栏输出调用，shim 再把它还原成真正的 `tool_calls`。

## 协议细节（都已在代码里处理）

| 现象 | 真因 |
| --- | --- |
| 回复丢第一个字 | 开头在 `STREAM_MSG_NOTIFY`，其余在 `CHUNK_DELTA`，只读一半就丢字 |
| 回复重复两遍 | `STREAM_CHUNK` 的 `patch_object:111` 是 `tts_content`，与正文同源，必须跳过 |
| 深度思考回合正文为空 | 开思考时整段正文落在 `STREAM_CHUNK(patch_object:1)` |
| `710022004` | 请求没有页面签名（见上），或真的被限流 |
| `710020202` | 请求体超 256 KiB |
| 答非所问 | `agent_mode` / `mode_id` / `need_deep_think` 三个开关没成套 |

多轮对话的结论：`SSE_ACK` 返回的 `conversation_id` 恒为 `"0"`，没有可续的服务端会话，所以每轮都重发完整 transcript。这也是为什么上下文越大越慢、越贵。

## 系统提示词

豆包会审核**发过去的提示词本身**。实测 DSH 注入的完整提示词（约 21 KB）在多种切分形式下都会被拦，而一段几百字节的中性说明可以通过且不影响工具调用。

所以 `systemPromptMode` 提供四档：

| 值 | 发送内容 |
| --- | --- |
| `brief`（默认） | 紧凑运行说明：语言、先做后说、工具围栏格式、不许谎报完成 |
| `sanitized` | 过滤后的原文（删掉罗列违规类别的段落，压到 6000 字符） |
| `raw` | 原文 |
| `off` | 完全不发 system |

`brief` 会看本次请求声明了哪些工具再决定措辞：只有 `run_code` 时说明「其它工具要在程序里调用」，声明了文件类工具时才讲围栏格式。

另外 `hoistInjected()` 会把用户消息里粘进来的同一段块取出、只保留问题。

## 内容审核

上游的审核通知是**一整段普通文本**，直接透传会被当成模型的回答显示在对话里。shim 的处理方式：

- 只对回答的**开头**做一次判定（`该内容涉嫌违反` 前缀匹配），确认是通知就丢 `error` 帧，一个字都不进正文；
- 一旦开头分叉，说明是正常回答，缓冲立即释放，不会吃掉第一个词；
- 报错里带上上游原文，并说明「同一段文字重发不会通过」，因为判定是对已发出的文本做的。

## 速率与用量

豆包不返回任何 token 计数，所以：

- **速率是实测的**：记录每一片文字的到达时刻，`tps` 只算第一片到末片之间的跨度（不含思考时间），`ttftMs` 单独给出。
- **缓存命中是本地估算**：每轮都重发完整 transcript，两轮之间重复的前缀可以逐字节比对，这个数填进 `cached_tokens`。它不是服务端的 KV 缓存——上游从不报告后者。
- 极短回答（不足 40 字）算不出速率，会明确显示「太短」，而不是编一个数字。

## 目录结构

```
lib/
  index.js          插件入口：注册 provider、路由、工具、定时刷新
  shim.js           豆包帧 → OpenAI SSE，围栏 → tool_calls
  pi-ai.js          provider / profiles / PiAiAdapter 装配
  page-transport.js 常驻无头标签页，页面内签名
  api.js            请求体构造、帧解析、额度视图
  catalog.js        模型目录发现、倍率解析、缓存与回落
  credentials.js    DPAPI 密封的 cookie 读写
  accounts.js       多账号库
  routes.js         HTTP 面：status / quota / models / accounts / probe / speed / rate / login / verify / settings
  metrics.js        逐轮速率测量与历史
  rate-probe.js     单模型测速
  probe.js          单模型可用性探测
  risk.js           风控冷却
  prompt-filter.js  系统提示词过滤与紧凑说明
  image-tool.js     生图工具
  store.js          设置读写
  paths.js          路径与协议常量
  client.js         浏览器侧：设置卡片、输入框胶囊、侧边栏行
  bin.js            命令行
scripts/
  install-to-profile.cjs  安装到 profile
  ui-check.mjs            渲染并点击四个 tab、断言胶囊门禁
  runtime-check.mjs       带假 fetch 的运行时检查
  theme-check.mjs         主题变量与控件可见性检查
  theme-probe.mjs         明暗判定单测
  pill-offline.mjs        无响应时胶囊仍然渲染
```

## 已知边界

- 需要一个已登录的豆包账号，且该账号能正常使用网页版对话。
- 上游对请求体有 256 KiB 上限，超长对话会被明确拒绝。
- 内容审核由上游决定，被拦时插件只能如实转述原文，不能绕过。
- 生视频、联网搜索接管、每日签到尚未实现。

## License

MIT
