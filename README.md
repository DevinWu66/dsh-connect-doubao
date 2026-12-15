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

到 [Releases](https://github.com/DevinWu66/dsh-connect-doubao/releases/latest) 下载最新 Release 里的压缩包（文件名形如 `dsh-connect-doubao-v<version>.tar.gz`），解压后进入目录：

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

## 兼容性

当前版本面向 **DeepSeek Harness 0.3.0-rc.2**，同时保留对 0.1.7-rc.1 及以上、0.4.0 以下 DSH 的声明范围：

- `package.json` 的 `engines.dsh` 与 DSH peer 依赖均为 `>=0.1.7-rc.1 <0.4.0-0`；依赖 `@deepseek-ai/schemastery` 3.20.0，对齐 DSH 0.3 运行时。
- 适配 DSH 0.3 的 `ResolvedPiAiProviderProfile`：显式提供已解析的图片请求预算字段，`PiAiAdapter` 的 `imageRequestTarget()` 不再读到缺失值。
- 适配 DSH 0.3 的 `tools.register()`：`doubao_draw_image` 改为原始 `ToolDefinition`（标准 JSON Schema + 必填 `output.render`），否则会在注册时被 `assertToolDefinition` 拒绝。
- 适配 DSH 0.3 的 `modelSelection` 投影：输入框胶囊读取 `pending`，并兼容旧版的 `next` / `lastUsed`。
- 开发时运行 `node scripts/dev-link.cjs` 会把仓库的 peer 依赖链接到解包后的 DSH 运行时；DSH 0.3 的运行时在 `resources/app.asar/dsh`，可用 `DSH_RUNTIME_ROOT` 或 `--runtime=<dir>` 指定解包目录。
- 离线兼容检查：`node scripts/dsh-compat-check.mjs`。它用真实 `PiAiAdapter` 和 DSH 0.3 的工具 schema 校验器验证目录、推理档位、重试策略、流式调用、生图工具契约，不需要登录豆包。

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

## 模型池（为什么选中的模型真的会被调用）

这里有两个各自独立的开关，缺一个都会出现「选的是 MiniMax，记账是豆包大模型」：

| 开关 | 在哪 | 作用 |
| --- | --- | --- |
| `mode_id` | `option.conversation_init_ext` / `model_config` / `aggregate_params` | 选池：`1` 对话、`3` 工作任务 |
| `agent_mode` | `option` 与 `ext` | `2` 交给对话 agent，`1` 交给 `Agent-GeneralTask` |

**两个都要对。** 只改 `mode_id` 而 `agent_mode` 仍是 `2`，回合交给对话 agent，记账落成「豆包大模型」；两者都设为工作任务，才由 `Agent-GeneralTask` 执行，并按所选第三方模型计费（额度明细里能看到 `MiniMax M4 58–134` 这样的条目）。

### `device_id` 才是那个开关（0.1.7 修正）

上面两个开关都对了之后，任务轮仍可能被拒（`712010202` / `710022004`）。原因不在 body 的 `mode_id`，而在**请求 URL 里的 `device_id`**：

`general_task_param.agent_task_param.local_device_id` 与 query 里的 `device_id` / `tea_uuid` / `fp` 必须是**本机**客户端自己的那个号，因为 `server_do_compare: true` 会让上游拿它去核对「这轮任务是哪台机器发起的」。用别的机器（哪怕是同一个账号抓下来的）那个号，就等于声称自己不是当前安装。

实测（同一 body、同一 cookie，只改 URL 里那三个参数）：

| 改动 | 结果 |
| --- | --- |
| 不动（用本机 id） | 200，`Agent-GeneralTask`，14,864 字节 |
| 只把 `device_id`/`tea_uuid`/`fp` 换成冻结值 | 200，但 **1,053 字节空流** |
| 只换 `web_id` / 版本号 / workspace | 200，正常 |

而这个号以前一直读不到：客户端运行时锁着它的 cookie 库（`EBUSY`），`desktopClientIdentity()` 复制失败后返回 `undefined`，代码于是回退到写死的常量。现在两条路都修了——cookie 库读不到时只取 device id（它在 Local Storage 里，不锁），并且按 key 的含义挑选（`user_unique_id` / `client_device_info` 优先，`web_id` 垫底，还要容忍 LevelDB 把 key 截断成 `user_unique_` + 控制字节）。

### 为什么工具调用只能靠围栏模拟

对比 `dsh-connect-workbuddy`（同为 DSH 插件，带工具工作正常）可以看清差别：

| | WorkBuddy | 豆包 |
| --- | --- | --- |
| 上游接口 | OpenAI 兼容 | `/chat/completion`，私有协议 |
| `tools` 字段 | **原生支持**，插件原样转发 | **不读**，字段被静默忽略 |
| 工具在哪执行 | DSH | 豆包自己的运行时 |

WorkBuddy 的 `prepareChatBody` 对 `tools` 是「原样转发」，只额外重写网关拒收的 JSON Schema 写法（元组式 `items`、布尔式 `exclusiveMinimum` 等，见其 `normalizeToolSchemas`）。它不需要模拟，因为上游认这个字段。

豆包不认。实测（0.1.9）：给 `/chat/completion` 加 `tools` + `tool_choice: auto`，回复是「在 Linux 上跑 `echo ok > hello.txt`」这样的散文，**零个 `tool_calls`、零个围栏**。字段确实被丢了。

豆包唯一的原生工具通道是 `task_input_json.localConnectors[].mcpToolsList`（抓包里 24 个工具，全是剪映的），它在豆包自己的运行时里执行，外部客户端接不上。

所以豆包这条路只有围栏模拟：把工具契约写进提示词，模型输出 ```` ```doubao-tool ```` 围栏，shim 再转成标准 `tool_calls`。实测 `finish_reason: tool_calls`，DSH 会执行并渲染轨迹。

**本插件的选择：账单优先。** 带工具的回合仍然走工作任务通道，因此按所选第三方模型计费——这是这个插件存在的理由。代价是那一轮的工具在豆包自己的运行时里执行，DSH 侧看不到轨迹。

想让轨迹优先：`DSH_DOUBAO_CHAT_WITH_TOOLS=1`。那一轮改走对话形状 + 围栏模拟，轨迹完整，但会被记成「豆包大模型」。

### 怎么验证这一轮到底走了谁

回包里 `model_choice` / `model_id` / `llm_model_type` / `agent_name` 都会写出来。正常任务轮应该看到：

```
agent_name           : Agent-GeneralTask
model_choice         : minimax-m4
commerce_feature_key : doubao_asynchronous_task
```

`commerce_feature_key` 是 `doubao_asynchronous_task` 而不是 `doubao_main_bot` / `doubao_usage_expert`，就说明这一轮走的是工作任务通道。

### 两个菜单不是同一份数据

客户端把「对话」和「工作」两个选择器分别存了两处，后者是前者的超集：

| 位置 | 模型数 | 独有内容 |
| --- | --- | --- |
| `Preferences` → `frontend-request-cache` | 15 | 对话池的 `0`/`3` |
| `saman_shell_persistent_storage_v1`（LevelDB） | 20 | `person-minimax-m4`、`person-glm-5-4`、`person-step-5`、两个 `person-mimo-*` |

只读第一处就会漏掉 5 个「工作」里明明可见的模型。现在两处都读（[desktop-menu.js](lib/desktop-menu.js)），20 个模型全在目录里。

网络接口 `action_bar_v3/brief_list` 对这个账号返回的是**空列表**，所以它只能当兜底，不能当权威——以前拿它刷新，失败后就把 2026-12-10 的旧缓存当成最新数据用了两天。

### 请求里必须带上的两个字段

客户端菜单里每个模型还带这两个，网络接口不返回：

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `item_id` | `person-*` 全是 `10001`；`0`/`3` 对话；`5`/`9` 工作任务 | 服务端匹配模型用的 id |
| `model_extra_params` | `{ memory_profile: "300k_230", total_window_size: "300000" }` | 该模型被提供的窗口 |

### 三个不能用来判断「模型有没有生效」的东西

- **额度明细的「模型」栏**：它区分的是**场景**（专家模式 vs 工作任务），不是这一轮具体用了哪个第三方模型。同为工作任务池的 MiniMax 和 Kimi 都显示成各自的名字，但对话池里的一切都显示「豆包大模型」。
- **回包的 `model_id` / `llm_model_type`**：恒为 `0`，与请求的 key 无关，是产品级标签。
- **思考字数**：同一 key 连跑两次差 10,614 字，两个不同 key 平均只差 3,263 字。同 key 波动比跨 key 差异还大，「跑一次看字数」得到的结论都不成立。

### 任务轮被拒时会发生什么

工作任务这一路偶尔会被风控挡住（`710022004`），此时插件用对话形状重发一次，并在终止帧带 `downgraded: "task_to_chat"`。**这是一次真实降级**：那一轮会记成「豆包大模型」，所以它被显式标出来，而不是悄悄发生。要彻底关掉任务模式用 `DSH_DOUBAO_TASK=0`。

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

### brief 里的工具速查表

只有 `run_code` 可直调时，brief 会附一张固定速查表。它来自一次真实会话：模型连着 12 步都在猜工具形状——先在同一段程序里调用刚 `ops_load_sdk` 的名字（必抛 `is not a function`），再把 `expectedRevision` 漏掉四次，又给 `ops_edit_file` 传了不存在的 `content` 字段。把这些契约写进 brief 后，正常一轮是「load → write → 汇报」三步。

| 事项 | 契约 |
| --- | --- |
| 加载时机 | `ops_load_sdk` 只对**下一段**程序生效，同段调用必失败 |
| 常驻读者 | `ops_inspect_local_file` / `ops_glob` / `ops_grep` / `ops_stat` / `ops_bash` / `ops_status` |
| 新建文件 | `ops_write_file({ path, content, expectedRevision: "absent" })`，该字段必填 |
| 覆盖文件 | 先 `ops_stat` 取 `data.revision`，再带 `expectedRevision` 写 |
| 局部修改 | `ops_edit_file({ path, expectedRevision, edits:[{oldText,newText}] })`，没有 `content` 字段 |
| `status: "partial"` | 是分页，不是错误，按 `nextOffset` 续读 |
| 返回值 | 只给字符串/数字/数组/字面量对象，字段不留 `undefined` |

## 空回答

上游有时在思考块之后就关流：正文一个字都没有，终止帧却是正常结束。宿主 `@deepseek-ai/dsh-llm-pi-ai` 的空回答保护只对**零内容块**生效，而一个思考块就能满足它——于是这类残缺回答会被记成「已完成」，界面上只剩一个空白回答。实测会话正是这个现象：turn 1 只有 176 字思考，`turn/end` 却是 `{kind:'completed'}`，耗时 187 秒。

现在 shim 在发终止帧之前判定（`emptyAnswerNotice()`）：

- 正文为空且没有 tool_call → 发 `EMPTY_RESPONSE` 错误帧，不再发 `finish_reason: stop`；
- 报错文案带 `stream ended without`，让 pi-ai 的 `classifyPiAiError` 归到可重试的 `TRANSPORT`；
- provider 的重试策略收紧为 `maxRetries: 1`，只重试 `EMPTY_RESPONSE / TRANSPORT`；`TIMEOUT` 不重试，因为每次重试都会新建一条上游对话并再次计费。宿主默认 5 次，每次都是整段 transcript 重发，同一个空回答不会因为重发 5 次变好，只会多花额度、多等几分钟。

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
  desktop-client.js 读取豆包桌面客户端身份与 cookie
  desktop-fetch.js  工作任务通道的桌面请求
  desktop-menu.js   读取桌面客户端模型菜单
  tool-local.js     Agent-GeneralTask 的 tool_local 记账应答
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
  install-to-profile.cjs  安装到 profile 并写入 bundles
  dev-link.cjs            链接 DSH 0.3 运行时依赖
  dsh-compat-check.mjs    DSH 0.3 离线兼容检查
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
