window.__ModuleLoader__.load({
  id: 'dsh-connect-doubao',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    let react = require('react')
    const h = react.createElement
    const { useState, useEffect, useCallback, useRef } = react

    const NS = 'settings.doubao'
    const SECTION_ID = 'dsh-connect-doubao'
    const API = '/plugins/dsh-connect-doubao'
    const PROVIDER_ID = 'doubao'
    /* ------------------------------------------------------------------ *
     * HTTP.
     *
     * These three were dropped when the card was rebuilt, and the omission was
     * invisible in the mock: the mock stubs `fetch` out of existence, so every
     * call site simply threw inside a try/catch and the card sat on its loading
     * state forever. A helper that does not exist is not a type error in plain
     * JS — it is a runtime ReferenceError on the first paint.
     * ------------------------------------------------------------------ */

    /** Resolve a plugin route against whatever origin the GUI is served from. */
    function resolvePath(path) {
      if (typeof window === 'undefined' || window === null) return path
      try {
        return new URL(path, window.location.origin).toString()
      } catch {
        return path
      }
    }

    async function getJson(path) {
      const response = await fetch(resolvePath(path), { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return response.json()
    }

    /**
     * POST a settings-shaped write.
     *
     * The header is not optional: the route refuses any write that does not carry
     * it, so a browser tab the user did not open cannot change this plugin's
     * state. Sending it from the card is what makes the guard a guard rather than
     * a speed bump.
     */
    async function postJson(path, body) {
      const response = await fetch(resolvePath(path), {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-dsh-doubao-write': '1'
        },
        body: JSON.stringify(body === undefined ? {} : body)
      })
      return response.json().catch(() => ({ ok: false, error: 'HTTP ' + response.status }))
    }


    const zh =
{
"nav.panel": "豆包",
  "card.subtitle": "本机浏览器登录态直接接入；模型与额度都来自豆包自己的接口。",
  "tab.account": "账号",
  "tab.models": "模型",
  "tab.capability": "能力",
  "tab.diagnostic": "诊断",
  "state.signedIn": "已登录",
  "state.signedOut": "未登录",
  "state.loading": "读取中…",
  "account.expires": "到期",
  "account.daysLeft": "还剩 {n} 天",
  "account.login": "扫码登录",
  "account.relogin": "重新登录",
  "account.loggingIn": "等待扫码…（浏览器窗口已打开）",
  "account.hint": "点开会拉起真实浏览器窗口；扫码后自动取回 cookie，用 Windows DPAPI 密封到 ~/.dsh。",
  "account.list": "账号列表",
  "account.recheck": "重新检测",
  "account.remove": "删除",
  "account.missing": "缺失",
  "account.test": "测试",
  "risk.title": "豆包要求人机验证",
  "risk.hint": "这不是限流，重试没有用。点右边按钮打开浏览器过一次滑块，插件会自己发现并解除冷却。",
  "risk.button": "打开浏览器过滑块",
  "risk.running": "等待你在浏览器里完成…",
  "risk.ok": "已通过，冷却解除",
  "account.active": "当前",
  "credits.title": "额度",
  "credits.plan": "套餐",
  "credits.used": "{used} / {total}",
  "credits.refresh": "刷新额度",
  "credits.none": "还没有额度数据",
  "models.refresh": "刷新目录",
  "models.all": "全选",
  "models.none": "全不选",
  "models.save": "保存勾选",
  "models.saved": "已保存",
  "models.draft": "有未保存改动",
  "models.count": "已启用 {n} / {m}",
  "models.source.menu": "来源：豆包菜单（实时）",
  "models.source.fallback": "来源：内置兜底表（菜单不可达）",
  "models.empty": "目录为空，先点刷新目录。",
  "cap.live": "改动立即生效",
  "cap.toolEmulation": "模拟工具调用",
  "cap.toolEmulation.hint": "豆包没有 tools 字段，用标记围栏模拟；关掉后模型不再调用本工作区工具。",
  "cap.imageTool": "生图工具 doubao_draw_image",
  "cap.imageTool.hint": "开给模型才会注册；每张真实扣豆包额度。",
  "cap.systemPromptMode": "系统提示词",
  "cap.systemPromptMode.hint": "豆包会审核提示词本身，DSH 的完整提示词实测每轮都被拦。默认只发一段紧凑的运行说明（仍能驱动工具）。",
  "mode.brief": "紧凑说明（推荐）",
  "mode.sanitized": "过滤后的原文",
  "mode.raw": "原文（大概率被拦）",
  "mode.off": "不发送",
  "cap.systemPromptFilter": "过滤系统提示词",
  "cap.systemPromptFilter.hint": "去掉模板标记、以及那些罗列违规类别的段落（它们是对模型的指令，但会被审核当成请求）。实测 21 KB 原始提示词每轮被拦，过滤后 3 KB 正常回答且工具可用。",
  "cap.sendSystemPrompt.hint": "DSH 的系统提示词也会过豆包的内容审核；提示词很大时可能整轮被拦（回复变成\"该内容涉嫌违反…\"）。关掉后只发对话本身。",
  "cap.sidebarPanel": "侧边栏独立面板",
  "cap.sidebarPanel.hint": "在侧边栏加一行豆包，点开是同一张卡片的整页版；占全局座位，默认关闭。",
  "cap.deepThink": "允许深度思考",
  "cap.deepThink.hint": "关掉时同时把思考强度设为「关闭」，上游返回空正文的那种组合会一起被避免。",
  "cap.effort": "默认思考强度",
  "effort.off": "关闭",
  "effort.low": "低",
  "effort.medium": "中",
  "effort.high": "高",
  "effort.xhigh": "极高",
  "effort.max": "最高",
  "cap.context": "声明的上下文窗口",
  "cap.maxTokens": "声明的输出上限",
  "cap.defaultModel": "默认模型 key",
  "on": "已开启",
  "off": "已关闭",
  "diag.title": "只读诊断",
  "diag.region": "区域",
  "diag.catalog": "目录模型数",
  "diag.identity": "网页身份指纹",
  "diag.providers": "已注册路由",
  "diag.tools": "工具模拟",
  "diag.image": "生图工具",
  "diag.yes": "有",
  "diag.no": "无",
  "pill.credits": "豆包",
  "pill.hint": "点开额度详情",
  "models.rate": "倍率",
  "models.rateHint": "倍率是该模型每千 token 消耗的积分倍数：x0.65 表示按 65% 计价，x0.01 表示几乎免费。它不是能力评分。",
  "models.speed": "测速",
  "models.speedHint": "发一条短请求，测量这个模型每秒输出多少 token（会消耗少量积分）",
  "models.test": "可用性",
  "pill.tps": "tok/s",
  "pill.ttft": "首字",
  "pill.live": "生成中",
  "error.prefix": "读取失败：",
  "account.section": "登录状态",
  "account.present": "有凭据",
  "account.missing": "凭据缺失",
  "account.left": "剩余 {n}%",
  "account.empty": "还没有账号。点上面的按钮登录一次即可。",
  "credits.planFallback": "个人订阅",
  "risk.failed": "没有通过验证",
  "cap.group.tools": "工具",
  "cap.group.prompt": "系统提示词",
  "cap.group.sampling": "生成参数",
  "cap.context.hint": "每轮都会重发完整对话，所以这个值越大越慢、越贵。",
  "diag.group": "当前状态",
  "diag.regionValue": "豆包网页版（本机浏览器登录态）",
}

    const en = {
"nav.panel": "Doubao",
  "card.subtitle": "Your local browser session, used directly: models and quota come from Doubao itself.",
  "tab.account": "Account",
  "tab.models": "Models",
  "tab.capability": "Capabilities",
  "tab.diagnostic": "Diagnostics",
  "state.signedIn": "Signed in",
  "state.signedOut": "Signed out",
  "state.loading": "Loading…",
  "account.expires": "Expires",
  "account.daysLeft": "{n} days left",
  "account.login": "Scan to sign in",
  "account.relogin": "Sign in again",
  "account.loggingIn": "Waiting for the scan… (browser window open)",
  "account.hint": "Opens a real browser window; cookies are sealed to ~/.dsh with Windows DPAPI.",
  "account.list": "Accounts",
  "account.recheck": "Recheck",
  "account.remove": "Remove",
  "account.missing": "missing",
  "account.test": "Test",
  "risk.title": "Doubao wants a human check",
  "risk.hint": "This is a challenge, not a rate limit, so retrying cannot pass it. Open the browser once; the plugin notices and cools down on its own.",
  "risk.button": "Open browser to solve",
  "risk.running": "Waiting for you in the browser…",
  "risk.ok": "Passed; cooldown cleared",
  "account.active": "active",
  "credits.title": "Credits",
  "credits.plan": "Plan",
  "credits.used": "{used} / {total}",
  "credits.refresh": "Refresh",
  "credits.none": "No credit data yet",
  "models.refresh": "Refresh catalog",
  "models.all": "All",
  "models.none": "None",
  "models.save": "Save selection",
  "models.saved": "Saved",
  "models.draft": "Unsaved changes",
  "models.count": "{n} of {m} enabled",
  "models.source.menu": "Source: Doubao menu (live)",
  "models.source.fallback": "Source: built-in fallback",
  "models.empty": "Empty catalog — refresh it first.",
  "cap.live": "Applies immediately",
  "cap.toolEmulation": "Emulate tool calls",
  "cap.toolEmulation.hint": "No tools field on Doubao; a fenced block stands in.",
  "cap.imageTool": "Image tool doubao_draw_image",
  "cap.imageTool.hint": "Registered only when on; each image spends quota.",
  "cap.systemPromptMode": "System prompt",
  "cap.systemPromptMode.hint": "Doubao reviews the prompt itself; the full DSH block was blocked every turn in testing. Default sends a short runtime note that still drives tools.",
  "mode.brief": "Compact note (recommended)",
  "mode.sanitized": "Filtered original",
  "mode.raw": "Original (usually blocked)",
  "mode.off": "Do not send",
  "cap.systemPromptFilter": "Filter the system prompt",
  "cap.systemPromptFilter.hint": "Drops template markers and the sections that enumerate abuse categories — instructions to the model, but read as requests by the reviewer. Measured: raw 21 KB blocked every turn; filtered 3 KB answers with tools.",
  "cap.sendSystemPrompt.hint": "DSH's system prompt also passes Doubao's review; a large one can get the whole turn blocked. Off sends only the conversation.",
  "cap.sidebarPanel": "Sidebar panel",
  "cap.sidebarPanel.hint": "Adds a Doubao row to the sidebar opening this card as a full page; global seat, off by default.",
  "cap.deepThink": "Allow deep thinking",
  "cap.deepThink.hint": "Turning this off also sets effort to Off, which avoids the one combination upstream answers with an empty body.",
  "cap.effort": "Default thinking effort",
  "effort.off": "Off",
  "effort.low": "Low",
  "effort.medium": "Medium",
  "effort.high": "High",
  "effort.xhigh": "Extra high",
  "effort.max": "Max",
  "cap.context": "Declared context window",
  "cap.maxTokens": "Declared output limit",
  "cap.defaultModel": "Default model key",
  "on": "on",
  "off": "off",
  "diag.title": "Read-only diagnostics",
  "diag.region": "Region",
  "diag.catalog": "Catalog models",
  "diag.identity": "Captured web identity",
  "diag.providers": "Registered routes",
  "diag.tools": "Tool emulation",
  "diag.image": "Image tool",
  "diag.yes": "yes",
  "diag.no": "no",
  "pill.credits": "Doubao",
  "pill.hint": "Open credit details",
  "models.rate": "Rate",
  "models.rateHint": "The multiplier scales how many credits the model costs per thousand tokens: x0.65 bills at 65%, x0.01 is nearly free. It is not a capability score.",
  "models.speed": "Speed",
  "models.speedHint": "Sends one short request and measures tokens per second (costs a little credit)",
  "models.test": "Availability",
  "pill.tps": "tok/s",
  "pill.ttft": "TTFT",
  "pill.live": "streaming",
  "error.prefix": "Read failed: ",
  "account.section": "Session",
  "account.present": "Credentials present",
  "account.missing": "Credentials missing",
  "account.left": "{n}% left",
  "account.empty": "No accounts yet. Sign in once with the button above.",
  "credits.planFallback": "Personal plan",
  "risk.failed": "Verification did not pass",
  "cap.group.tools": "Tools",
  "cap.group.prompt": "System prompt",
  "cap.group.sampling": "Generation",
  "cap.context.hint": "Every turn resends the whole conversation, so a larger value is slower and costs more.",
  "diag.group": "Current state",
  "diag.regionValue": "Doubao web (local browser session)",
}

    /* ------------------------------------------------------------------ *
     * Styles.
     *
     * A real stylesheet rather than inline objects, because the states that
     * make a control feel alive cannot be written inline: `:active`, `:hover`,
     * `:focus-visible` and `prefers-reduced-motion` are all pseudo-classes or
     * media queries. Inline styles can express the resting state and nothing
     * else — which is why the previous card's buttons never moved when pressed.
     *
     * Every duration and curve here is deliberate:
     * - press feedback 140ms (the budget is 100-160ms; slower reads as lag)
     * - hover 120ms on colour only
     * - popover 160ms with a 0.96 start, never scale(0)
     * - `--ease-out` is a strong curve, because the built-in `ease-out` is too
     *   weak to read as intentional at these durations.
     * ------------------------------------------------------------------ */
    const CSS = [
      '.dsbd-card{display:flex;flex-direction:column;gap:0;padding:2px 2px 20px;font-size:13px;color:inherit;--dsbd-ease-out:cubic-bezier(.23,1,.32,1);--dsbd-ease:cubic-bezier(.4,0,.2,1)}',
      '.dsbd-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:2px 2px 14px}',
      '.dsbd-title{margin:0;font-size:14px;font-weight:600;letter-spacing:-.01em;line-height:1.3}',
      '.dsbd-sub{margin:3px 0 0;font-size:11.5px;line-height:1.55;opacity:.6;max-width:62ch}',
      '.dsbd-status{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-variant-numeric:tabular-nums;white-space:nowrap;opacity:.9}',
      '.dsbd-dot{width:6px;height:6px;border-radius:50%;flex:none;background:currentColor;opacity:.4;box-shadow:0 0 0 3px rgba(128,128,128,.12)}',
      '.dsbd-dot[data-on="1"]{background:#43a047;opacity:1;box-shadow:0 0 0 3px rgba(67,160,71,.16)}',

      '.dsbd-seg{display:inline-flex;gap:2px;padding:2px;border-radius:9px;background:rgba(128,128,128,.1);align-self:flex-start;margin-bottom:14px}',
      '.dsbd-seg-btn{appearance:none;border:0;background:transparent;color:inherit;font:inherit;font-size:12px;line-height:1;padding:6px 11px;border-radius:7px;cursor:pointer;opacity:.6;transition:background-color 120ms var(--dsbd-ease),opacity 120ms var(--dsbd-ease)}',
      '.dsbd-seg-btn:hover{opacity:.85}',
      '.dsbd-seg-btn[data-on="1"]{background:rgba(128,128,128,.2);opacity:1;font-weight:600}',
      '.dsbd-seg-btn:active{transform:scale(.97)}',
      '.dsbd-seg-btn:focus-visible{outline:2px solid rgba(120,160,255,.75);outline-offset:1px}',

      '.dsbd-panel{display:flex;flex-direction:column;gap:18px;min-height:188px}',
      '.dsbd-section{display:flex;flex-direction:column}',
      '.dsbd-section-label{font-size:10.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;opacity:.5;padding:0 2px 6px}',
      '.dsbd-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:9px 2px;border-bottom:1px solid rgba(128,128,128,.13);min-height:34px;box-sizing:border-box}',
      '.dsbd-row:last-child{border-bottom:0}',
      '.dsbd-row-main{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.dsbd-row-title{font-size:12.5px;line-height:1.4}',
      '.dsbd-row-hint{font-size:11px;line-height:1.5;opacity:.55;max-width:56ch}',
      '.dsbd-hint{font-size:11px;line-height:1.5;opacity:.55;max-width:62ch;margin:0}',
      '.dsbd-num{font-variant-numeric:tabular-nums;font-feature-settings:"tnum" 1}',
      '.dsbd-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-variant-numeric:tabular-nums}',

      '.dsbd-btn{appearance:none;font:inherit;font-size:12px;line-height:1;color:inherit;background:rgba(128,128,128,.07);border:1px solid rgba(128,128,128,.26);border-radius:8px;padding:6px 10px;cursor:pointer;white-space:nowrap;transition:background-color 120ms var(--dsbd-ease),border-color 120ms var(--dsbd-ease),transform 140ms var(--dsbd-ease-out)}',
      '.dsbd-btn:hover:not([disabled]){background:rgba(128,128,128,.14);border-color:rgba(128,128,128,.4)}',
      '.dsbd-btn:active:not([disabled]){transform:scale(.97)}',
      '.dsbd-btn:focus-visible{outline:2px solid rgba(120,160,255,.75);outline-offset:2px}',
      '.dsbd-btn[disabled]{opacity:.42;cursor:default}',
      '.dsbd-btn[data-tone="primary"]{background:rgba(120,160,255,.16);border-color:rgba(120,160,255,.4)}',
      '.dsbd-btn[data-tone="primary"]:hover:not([disabled]){background:rgba(120,160,255,.24)}',
      '.dsbd-btn[data-tone="danger"]{color:#e06c60;border-color:rgba(224,108,96,.32)}',

      '.dsbd-switch{position:relative;width:34px;height:20px;flex:none;border-radius:999px;border:1px solid rgba(128,128,128,.3);background:rgba(128,128,128,.14);cursor:pointer;padding:0;transition:background-color 140ms var(--dsbd-ease),border-color 140ms var(--dsbd-ease)}',
      '.dsbd-switch[data-on="1"]{background:rgba(67,160,71,.75);border-color:rgba(67,160,71,.6)}',
      '.dsbd-switch:active{transform:scale(.96)}',
      '.dsbd-switch:focus-visible{outline:2px solid rgba(120,160,255,.75);outline-offset:2px}',
      '.dsbd-knob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;transition:transform 140ms var(--dsbd-ease-out)}',
      '.dsbd-switch[data-on="1"] .dsbd-knob{transform:translateX(14px)}',

      '.dsbd-badge{display:inline-flex;align-items:center;font-size:10.5px;line-height:1;padding:3px 6px;border-radius:5px;background:rgba(128,128,128,.14);font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.dsbd-badge[data-tone="good"]{background:rgba(67,160,71,.18);color:#5cb85c}',
      '.dsbd-badge[data-tone="warn"]{background:rgba(217,160,64,.18);color:#d9a040}',
      '.dsbd-badge[data-tone="bad"]{background:rgba(224,108,96,.16);color:#e06c60}',

      '.dsbd-check{appearance:none;width:15px;height:15px;flex:none;border-radius:4px;border:1px solid rgba(128,128,128,.42);background:transparent;cursor:pointer;position:relative;transition:background-color 120ms var(--dsbd-ease),border-color 120ms var(--dsbd-ease)}',
      '.dsbd-check:checked{background:rgba(120,160,255,.9);border-color:rgba(120,160,255,.9)}',
      '.dsbd-check:checked::after{content:"";position:absolute;left:4px;top:1px;width:5px;height:9px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}',
      '.dsbd-check:focus-visible{outline:2px solid rgba(120,160,255,.75);outline-offset:2px}',
      '.dsbd-radio{appearance:none;width:14px;height:14px;flex:none;border-radius:50%;border:1px solid rgba(128,128,128,.45);background:transparent;cursor:pointer;transition:border-color 120ms var(--dsbd-ease)}',
      '.dsbd-radio:checked{border-color:rgba(120,160,255,.95);border-width:4px}',
      '.dsbd-radio:focus-visible{outline:2px solid rgba(120,160,255,.75);outline-offset:2px}',

      '.dsbd-empty{padding:22px 2px;font-size:12px;opacity:.55;text-align:center;max-width:44ch;margin:0 auto;line-height:1.6}',
      '.dsbd-note{font-size:11.5px;line-height:1.5}',
      '.dsbd-note[data-tone="bad"]{color:#e06c60}',
      '.dsbd-note[data-tone="good"]{color:#5cb85c}',
      '.dsbd-scroll{max-height:320px;overflow-y:auto;overscroll-behavior:contain;margin:0 -2px;padding:0 2px}',


      '.dsbd-card[data-theme="dark"]{--dsbd-pop-bg:rgba(28,30,34,.96);--dsbd-pop-shadow:0 14px 40px -12px rgba(0,0,0,.6),0 2px 8px rgba(0,0,0,.3);--dsbd-field-bg:#1c1e22;--dsbd-field-fg:#e6e8eb;--dsbd-field-border:rgba(255,255,255,.16);--dsbd-field-hover:rgba(255,255,255,.07)}',
      '.dsbd-card[data-theme="light"]{--dsbd-pop-bg:rgba(255,255,255,.98);--dsbd-pop-shadow:0 14px 40px -12px rgba(0,0,0,.22),0 2px 8px rgba(0,0,0,.08);--dsbd-field-bg:#ffffff;--dsbd-field-fg:#1a1c20;--dsbd-field-border:rgba(0,0,0,.18);--dsbd-field-hover:rgba(0,0,0,.04)}',
      '.dsbd-input,.dsbd-select{font:inherit;font-size:12px;padding:6px 8px;border-radius:7px;border:1px solid var(--dsbd-field-border);background:var(--dsbd-field-bg);color:var(--dsbd-field-fg);width:auto;box-sizing:border-box;transition:border-color 120ms var(--dsbd-ease)}',
      '.dsbd-input{width:180px}',
      '.dsbd-input:hover,.dsbd-select:hover{border-color:var(--dsbd-field-border);background:var(--dsbd-field-hover)}',
      '.dsbd-input:focus-visible,.dsbd-select:focus-visible{outline:2px solid rgba(120,160,255,.6);outline-offset:1px;border-color:transparent}',
      '.dsbd-select{-webkit-appearance:none;appearance:none;padding-right:24px;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:calc(100% - 13px) calc(50% - 1px),calc(100% - 9px) calc(50% - 1px);background-size:4px 4px,4px 4px;background-repeat:no-repeat;cursor:pointer}',
      '.dsbd-select option{background:var(--dsbd-field-bg);color:var(--dsbd-field-fg)}',
      '.dsbd-pill-wrap{display:inline-flex;position:relative;align-items:center;padding:0;margin:0;--dsbd-ease-out:cubic-bezier(.23,1,.32,1);--dsbd-ease:cubic-bezier(.4,0,.2,1)}',
      '.dsbd-pill{appearance:none;font:inherit;font-size:11.5px;line-height:1;color:inherit;background:transparent;border:1px solid rgba(128,128,128,.3);border-radius:999px;padding:4px 9px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;font-variant-numeric:tabular-nums;transition:background-color 120ms var(--dsbd-ease),border-color 120ms var(--dsbd-ease),transform 140ms var(--dsbd-ease-out)}',
      '.dsbd-pill:hover{background:rgba(128,128,128,.1)}',
      '.dsbd-pill:active{transform:scale(.97)}',
      '.dsbd-pill:focus-visible{outline:2px solid rgba(120,160,255,.7);outline-offset:2px}',
      '.dsbd-pop{position:absolute;bottom:32px;right:0;z-index:40;min-width:248px;padding:12px;border-radius:12px;border:1px solid rgba(128,128,128,.24);background:var(--dsbd-pop-bg);color:var(--dsbd-field-fg);box-shadow:var(--dsbd-pop-shadow);backdrop-filter:blur(18px);transform-origin:bottom right;opacity:1;transition:opacity 160ms var(--dsbd-ease-out),transform 160ms var(--dsbd-ease-out)}',
      '@starting-style{.dsbd-pop{opacity:0;transform:scale(.96) translateY(3px)}}',
      '.dsbd-pop-row{display:flex;align-items:baseline;justify-content:space-between;gap:16px;padding:4px 0;font-size:11.5px}',
      '.dsbd-pop-row>span:first-child{opacity:.62}',

      '@media (prefers-reduced-motion: reduce){',
      '  .dsbd-btn,.dsbd-pill,.dsbd-switch,.dsbd-knob,.dsbd-seg-btn,.dsbd-check,.dsbd-radio{transition:none}',
      '  .dsbd-btn:active,.dsbd-pill:active,.dsbd-switch:active,.dsbd-seg-btn:active{transform:none}',
      '  .dsbd-pop{transition:none;transform:none;opacity:1}',
      '  @starting-style{.dsbd-pop{opacity:1;transform:none}}',
      '}'
    ].join('\n')

    /**
     * Install the stylesheet once per document.
     *
     * Guarded because the same module is imported by a Node-side mock that has no
     * `document`: a hard reference there would fail the whole bundle, and the
     * bundle failing takes the host provider's settings section with it.
     */
    function ensureStyles() {
      if (typeof document === 'undefined' || document === null) return
      const id = 'dsh-connect-doubao-css'
      if (document.querySelector('style[data-plugin-css="' + id + '"]') !== null) return
      const tag = document.createElement('style')
      tag.dataset.pluginCss = id
      tag.textContent = CSS
      document.head.appendChild(tag)
    }


    /**
     * The theme in effect, read from the page rather than assumed.
     *
     * A native <select> popup is drawn by the OS, not by our stylesheet, so it
     * needs `color-scheme` to match or the list renders white-on-white in dark
     * mode — the exact failure this fixes. `Document` reports the effective
     * background, which is the only reliable signal here: the host has more than
     * one way to switch themes and no stable attribute to read.
     * @returns {'dark'|'light'}
     */
    function themeOf() {
      if (typeof document === 'undefined' || document === null) return 'dark'
      // Walk up from <body> until an element actually paints a background. A
      // transparent body is common — the shell puts the colour on a wrapper — and
      // reading only body would then fall back to dark while the app is light.
      const nodes = [document.body, document.documentElement].filter((node) => node !== null && node !== undefined)
      for (const node of nodes) {
        try {
          const seen = getComputedStyle(node).backgroundColor
          const parts = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(seen)
          if (parts === null) continue
          const alpha = parts[4] === undefined ? 1 : Number(parts[4])
          if (alpha < 0.5) continue
          // Rec. 709 luma: green dominates perceived brightness, blue barely counts.
          const luma = 0.2126 * Number(parts[1]) + 0.7152 * Number(parts[2]) + 0.0722 * Number(parts[3])
          return luma > 140 ? 'light' : 'dark'
        } catch {}
      }
      return 'dark'
    }

    /* ------------------------------------------------------------------ *
     * Primitives.
     * ------------------------------------------------------------------ */

    /** A titled group of rows; the title is a small caps label, not a box. */
    function Section(props) {
      return h('section', { className: 'dsbd-section' },
        props.title === undefined || props.title === null || props.title === ''
          ? null
          : h('div', { className: 'dsbd-section-label' }, props.title),
        props.children)
    }

    /** Label (with optional hint) on the left, control on the right. */
    function Row(props) {
      return h('div', { className: 'dsbd-row', style: props.style },
        h('div', { className: 'dsbd-row-main' },
          h('span', { className: 'dsbd-row-title' }, props.title),
          props.hint === undefined || props.hint === null || props.hint === ''
            ? null
            : h('span', { className: 'dsbd-row-hint' }, props.hint)),
        props.children)
    }

    function Button(props) {
      return h('button', {
        type: 'button',
        className: 'dsbd-btn',
        'data-tone': props.tone,
        disabled: props.disabled === true,
        title: props.title,
        onClick: props.onClick
      }, props.children)
    }

    /**
     * A real switch.
     *
     * The old control was a text button alternating `● 开` / `○ 关`, which asks
     * the reader to parse two glyphs and a word to learn one bit. A switch shows
     * the state spatially, and its knob carries the transition — the one animation
     * on this panel that earns its place (state indication, ~a few times a visit).
     */
    function Switch(props) {
      const on = props.value === true
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': on,
        'aria-label': props.label,
        className: 'dsbd-switch',
        'data-on': on ? '1' : '0',
        disabled: props.disabled === true,
        onClick: () => props.onChange(!on)
      }, h('span', { className: 'dsbd-knob' }))
    }

    function Badge(props) {
      return h('span', { className: 'dsbd-badge', 'data-tone': props.tone }, props.children)
    }

    /** The tab bar: a segmented control, so the active tab reads as a position. */
    function Segmented(props) {
      return h('div', { className: 'dsbd-seg', role: 'tablist' }, props.items.map((item) => h('button', {
        key: item[0],
        type: 'button',
        role: 'tab',
        'aria-selected': props.value === item[0],
        className: 'dsbd-seg-btn',
        'data-on': props.value === item[0] ? '1' : '0',
        onClick: () => props.onChange(item[0])
      }, item[1])))
    }
    /* ------------------------------------------------------------------ *
     * The settings card.
     * ------------------------------------------------------------------ */
    function DoubaoCard(props) {
      const t = props.t
      const [tab, setTab] = useState('account')
      const [status, setStatus] = useState(undefined)
      const [quota, setQuota] = useState(undefined)
      const [catalog, setCatalog] = useState(undefined)
      const [accounts, setAccounts] = useState(undefined)
      const [settings, setSettings] = useState(undefined)
      const [draft, setDraft] = useState(undefined)
      const [busy, setBusy] = useState('')
      const [probes, setProbes] = useState({})
      const [speeds, setSpeeds] = useState({})
      const [error, setError] = useState('')
      const [verifying, setVerifying] = useState('')
      const [verifyNote, setVerifyNote] = useState('')
      const [accountQuota, setAccountQuota] = useState({})
      const [accountProbe, setAccountProbe] = useState({})

      const loadStatus = useCallback(async () => {
        try {
          const next = await getJson(API + '/status')
          setStatus(next)
          setSettings(next.settings)
          setError('')
        } catch (failure) {
          setError(String(failure && failure.message ? failure.message : failure))
        }
      }, [])

      const loadQuota = useCallback(async () => {
        try {
          setQuota(await getJson(API + '/quota'))
        } catch (failure) {
          setQuota({ ok: false, error: String(failure && failure.message ? failure.message : failure) })
        }
      }, [])

      const readAccountQuota = useCallback(async (id) => {
        try {
          const view = await getJson(API + '/quota?account=' + encodeURIComponent(id))
          setAccountQuota((current) => Object.assign({}, current, { [id]: view }))
        } catch {}
      }, [])

      const testAccount = useCallback(async (id) => {
        setAccountProbe((current) => Object.assign({}, current, { [id]: '…' }))
        try {
          const result = await postJson(API + '/accounts', { action: 'test', id: id })
          const verdict = result && result.ok === true
            ? '✓'
            : (result && result.code === 'RISK_CHALLENGE' ? '⚠' : '✗')
          setAccountProbe((current) => Object.assign({}, current, { [id]: verdict }))
        } catch {
          setAccountProbe((current) => Object.assign({}, current, { [id]: '✗' }))
        }
      }, [])

      const loadAccounts = useCallback(async () => {
        try {
          const next = await getJson(API + '/accounts')
          setAccounts(next)
          const list = next && Array.isArray(next.accounts) ? next.accounts : []
          for (const entry of list) readAccountQuota(entry.id)
        } catch {}
      }, [readAccountQuota])

      const loadCatalog = useCallback(async (force) => {
        try {
          const next = force === true ? await postJson(API + '/models') : await getJson(API + '/models')
          setCatalog(next)
          const models = next && Array.isArray(next.models) ? next.models : []
          const saved = settings && Array.isArray(settings.enabledModelIds) ? settings.enabledModelIds : []
          setDraft((current) => (Array.isArray(current) ? current : (saved.length === 0 ? models.map((model) => model.key) : saved)))
        } catch (failure) {
          setCatalog({ ok: false, error: String(failure && failure.message ? failure.message : failure) })
        }
      }, [settings])

      useEffect(() => {
        loadStatus()
        loadQuota()
        loadAccounts()
        loadCatalog(false)
      }, [])

      const writeSetting = useCallback(async (field, value) => {
        const result = await postJson(API + '/settings', { field: field, value: value })
        if (field === 'sidebarPanel' && typeof globalThis.__dshDoubaoApplySidebar === 'function') {
          globalThis.__dshDoubaoApplySidebar(value === true)
        }
        if (result && result.ok === true) setSettings(result.value)
        else setError(String(result && result.error ? result.error : t('error.prefix')))
        return result
      }, [])

      const runVerify = useCallback(async () => {
        setVerifying('1')
        setVerifyNote('')
        try {
          const result = await postJson(API + '/verify')
          if (result && result.ok === true) {
            setVerifyNote(t('risk.ok'))
            await loadStatus()
          } else {
            setVerifyNote(String(result && result.message ? result.message : t('risk.failed')))
          }
        } catch (failure) {
          setVerifyNote(String(failure && failure.message ? failure.message : failure))
        } finally {
          setVerifying('')
        }
      }, [loadStatus])

      const startLogin = useCallback(async () => {
        setBusy('login')
        try {
          const result = await postJson(API + '/login')
          if (!result || result.ok !== true) setError(String(result && result.message ? result.message : t('error.prefix')))
          await loadStatus()
          await loadAccounts()
        } catch (failure) {
          setError(String(failure && failure.message ? failure.message : failure))
        } finally {
          setBusy('')
        }
      }, [loadStatus, loadAccounts])

      const refreshCatalog = useCallback(async () => {
        setBusy('models')
        try {
          const next = await postJson(API + '/models')
          setCatalog(next)
          const models = Array.isArray(next.models) ? next.models : []
          const ids = settings && Array.isArray(settings.enabledModelIds) ? settings.enabledModelIds : []
          setDraft(ids.length === 0 ? models.map((model) => model.key) : ids)
        } catch (failure) {
          setError(String(failure && failure.message ? failure.message : failure))
        } finally {
          setBusy('')
        }
      }, [settings])

      const refreshQuota = useCallback(async () => {
        setBusy('quota')
        try {
          await postJson(API + '/quota')
          await loadQuota()
        } catch (failure) {
          setError(String(failure && failure.message ? failure.message : failure))
        } finally {
          setBusy('')
        }
      }, [loadQuota])

      const saveSelection = useCallback(async () => {
        setBusy('save')
        try {
          await writeSetting('enabledModelIds', Array.isArray(draft) ? draft : [])
        } catch (failure) {
          setError(String(failure && failure.message ? failure.message : failure))
        } finally {
          setBusy('')
        }
      }, [draft, writeSetting])

      const runProbe = useCallback(async (key) => {
        setProbes((current) => Object.assign({}, current, { [key]: '…' }))
        try {
          const result = await postJson(API + '/probe', { model: key })
          const verdict = result && result.ok === true
            ? '✓'
            : (result && result.code === 'RISK_CHALLENGE' ? '⚠' : (result && result.code === 'RATE_LIMIT' ? '⏳' : '✗'))
          setProbes((current) => Object.assign({}, current, { [key]: verdict }))
        } catch {
          setProbes((current) => Object.assign({}, current, { [key]: '✗' }))
        }
      }, [])

      const runSpeed = useCallback(async (key) => {
        setSpeeds((current) => Object.assign({}, current, { [key]: '…' }))
        try {
          const result = await postJson(API + '/speed', { model: key })
          const text = result && result.ok === true && typeof result.tps === 'number'
            ? result.tps + ' tok/s'
            : (result && result.code === 'RISK_CHALLENGE' ? '⚠' : (result && result.code === 'RATE_LIMIT' ? '⏳' : '—'))
          setSpeeds((current) => Object.assign({}, current, { [key]: text }))
        } catch {
          setSpeeds((current) => Object.assign({}, current, { [key]: '—' }))
        }
      }, [])

      const toggleDraft = useCallback((key) => {
        setDraft((current) => {
          const list = Array.isArray(current) ? current.slice() : []
          const at = list.indexOf(key)
          if (at >= 0) list.splice(at, 1)
          else list.push(key)
          return list
        })
      }, [])

      const activateAccount = useCallback(async (id) => {
        try {
          await postJson(API + '/accounts', { action: 'activate', id: id })
          await loadAccounts()
          await loadStatus()
        } catch (failure) {
      setError(String(failure && failure.message ? failure.message : failure))
        }
      }, [loadAccounts, loadStatus])

      const removeAccountById = useCallback(async (id) => {
        try {
          await postJson(API + '/accounts', { action: 'remove', id: id })
          await loadAccounts()
          await loadStatus()
        } catch (failure) {
      setError(String(failure && failure.message ? failure.message : failure))
        }
      }, [loadAccounts, loadStatus])

      ensureStyles()

      const windows = quota && quota.quota && Array.isArray(quota.quota.windows) ? quota.quota.windows : []
      const models = catalog && Array.isArray(catalog.models) ? catalog.models : []
      const enabled = Array.isArray(draft) ? draft : []
      const savedIds = settings && Array.isArray(settings.enabledModelIds) ? settings.enabledModelIds : []
      const dirty = JSON.stringify(savedIds.slice().sort()) !== JSON.stringify(enabled.slice().sort())
      const planName = quota && quota.quota && quota.quota.plan ? quota.quota.plan : ''
      const accountList = accounts && Array.isArray(accounts.accounts) ? accounts.accounts : []
      const activeId = accounts && accounts.active ? accounts.active : undefined
      const signedIn = status !== undefined && status.signedIn === true
      const riskMs = status && typeof status.riskCooldownMs === 'number' ? status.riskCooldownMs : 0

      /* ---- Account ---- */

      const accountRows = accountList.map((entry) => {
        const view = accountQuota[entry.id]
        const wins = view && view.quota && Array.isArray(view.quota.windows) ? view.quota.windows : []
        const head = wins.length > 0 ? wins[0] : undefined
        const pct = head && typeof head.usedPercent === 'number' ? Math.max(0, Math.round(100 - head.usedPercent)) : undefined
        return h('div', { className: 'dsbd-row', key: entry.id },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 } },
            h('input', {
              type: 'radio',
              className: 'dsbd-radio',
              name: 'dsbd-account',
              'aria-label': entry.label,
              checked: activeId === entry.id,
              onChange: () => activateAccount(entry.id)
            }),
            h('div', { className: 'dsbd-row-main' },
              h('span', { className: 'dsbd-row-title' }, entry.label),
              h('span', { className: 'dsbd-row-hint' },
                (entry.present === true ? t('account.present') : t('account.missing')) +
                (pct === undefined ? '' : ' · ' + t('account.left', { n: pct }))))),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flex: 'none' } },
            accountProbe[entry.id] === undefined ? null : h(Badge, {
              tone: accountProbe[entry.id] === '✓' ? 'good' : (accountProbe[entry.id] === '⚠' ? 'warn' : 'bad')
            }, accountProbe[entry.id]),
            h(Button, { onClick: () => testAccount(entry.id) }, t('account.test')),
            h(Button, { tone: 'danger', onClick: () => removeAccountById(entry.id) }, t('account.remove'))))
      })

      const quotaRows = windows.map((entry, index) => h('div', { className: 'dsbd-row', key: String(index) },
        h('div', { className: 'dsbd-row-main' },
          h('span', { className: 'dsbd-row-title' }, entry.label === '' ? t('credits.planFallback') : entry.label),
          entry.endTime === undefined || entry.endTime === null || entry.endTime === 0
            ? null
            : h('span', { className: 'dsbd-row-hint' }, t('account.expires') + ' ' + new Date(entry.endTime).toLocaleDateString())),
        h('span', { className: 'dsbd-num', style: { fontSize: 12 } },
          (entry.usedAmount === null || entry.usedAmount === undefined ? '?' : entry.usedAmount) +
          ' / ' +
          (entry.totalAmount === null || entry.totalAmount === undefined ? '?' : entry.totalAmount))))

      const accountTab = h('div', { className: 'dsbd-panel' },
        riskMs > 0 ? h(Section, { title: t('risk.title') },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 6 } },
            h('span', { className: 'dsbd-num', style: { fontSize: 12, color: '#e06c60' } }, Math.ceil(riskMs / 60000) + ' min'),
            h(Button, { disabled: verifying !== '', onClick: runVerify },
              verifying === '' ? t('risk.button') : t('risk.running'))),
          h('p', { className: 'dsbd-hint' }, t('risk.hint')),
          verifyNote === '' ? null : h('p', { className: 'dsbd-note', style: { paddingTop: 6 }, 'data-tone': 'good' }, verifyNote))
        : null,

        h(Section, { title: t('account.section') },
          h('div', { className: 'dsbd-row' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('span', { className: 'dsbd-dot', 'data-on': signedIn ? '1' : '0' }),
              h('span', { className: 'dsbd-row-title' }, status === undefined
                ? t('state.loading')
                : (signedIn ? t('state.signedIn') : t('state.signedOut'))),
              status && typeof status.daysLeft === 'number'
                ? h(Badge, null, t('account.daysLeft', { n: status.daysLeft }))
                : null),
            h(Button, {
              tone: signedIn ? undefined : 'primary',
              disabled: busy === 'login',
              onClick: startLogin
            }, busy === 'login' ? t('account.loggingIn') : (signedIn ? t('account.relogin') : t('account.login')))),
          h('div', { className: 'dsbd-row' },
            h('p', { className: 'dsbd-hint' }, t('account.hint')),
            h(Button, { onClick: loadAccounts }, t('account.recheck')))),

        h(Section, { title: t('account.list') },
          accountRows.length === 0
            ? h('p', { className: 'dsbd-empty' }, t('account.empty'))
            : h('div', null, accountRows)),

        h(Section, { title: t('credits.title') },
          h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, padding: '2px 2px 4px' } },
            h('span', { className: 'dsbd-hint' }, planName === '' ? t('credits.planFallback') : planName),
            h(Button, { disabled: busy === 'quota', onClick: refreshQuota }, t('credits.refresh'))),
          quotaRows.length === 0
            ? h('p', { className: 'dsbd-empty' }, t('credits.none'))
            : h('div', null, quotaRows)))

      /* ---- Models ---- */

      const modelRows = models.map((model) => {
        const picked = enabled.indexOf(model.key) >= 0
        const speed = speeds[model.key]
        const probe = probes[model.key]
        return h('div', { className: 'dsbd-row', key: model.key },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 } },
            h('input', {
              type: 'checkbox',
              className: 'dsbd-check',
              'aria-label': model.name,
              checked: picked,
              onChange: () => toggleDraft(model.key)
            }),
            h('div', { className: 'dsbd-row-main' },
              h('span', { className: 'dsbd-row-title' }, model.name),
              h('span', { className: 'dsbd-row-hint dsbd-mono' }, model.key))),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flex: 'none' } },
            model.multiplier === undefined
              ? (model.rate === null || model.rate === undefined ? null : h(Badge, null, model.rate))
              : h(Badge, { tone: model.multiplier <= 0.05 ? 'good' : undefined },
                  'x' + model.multiplier.toFixed(2) + (model.tag ? ' · ' + model.tag : '')),
            probe === undefined ? null : h(Badge, {
              tone: probe === '✓' ? 'good' : (probe === '⚠' || probe === '⏳' ? 'warn' : 'bad')
            }, probe),
            h(Button, { title: t('models.speedHint'), onClick: () => runSpeed(model.key) },
              speed === undefined ? t('models.speed') : speed),
            h(Button, { onClick: () => runProbe(model.key) }, t('models.test'))))
      })

      const modelsTab = h('div', { className: 'dsbd-panel' },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 } },
          h('p', { className: 'dsbd-hint' }, t(catalog && catalog.source === 'menu' ? 'models.source.menu' : 'models.source.fallback')),
          h('span', { className: 'dsbd-hint dsbd-num' }, t('models.count', { n: enabled.length, m: models.length }))),
        h('p', { className: 'dsbd-hint' }, t('models.rateHint')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
          h(Button, { disabled: busy === 'models', onClick: refreshCatalog }, t('models.refresh')),
          h(Button, { onClick: () => setDraft(models.map((model) => model.key)) }, t('models.all')),
          h(Button, { onClick: () => setDraft([]) }, t('models.none'))),
        models.length === 0
          ? h('p', { className: 'dsbd-empty' }, t('models.empty'))
          : h('div', { className: 'dsbd-scroll' }, modelRows),
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 2 } },
          h('span', { className: 'dsbd-note', 'data-tone': dirty ? undefined : 'good', style: { opacity: dirty ? 0.6 : 1 } },
            dirty ? t('models.draft') : t('models.saved')),
          h(Button, { tone: 'primary', disabled: busy === 'save' || !dirty, onClick: saveSelection }, t('models.save'))))
      /* ---- Capabilities ---- */

      const modeValue = settings && typeof settings.systemPromptMode === 'string' ? settings.systemPromptMode : 'brief'
      const modeOptions = ['brief', 'sanitized', 'raw', 'off'].map((id) => h('option', { key: id, value: id }, t('mode.' + id)))

      const capabilityTab = h('div', { className: 'dsbd-panel' },
        h('p', { className: 'dsbd-hint' }, t('cap.live')),

        h(Section, { title: t('cap.group.tools') },
          h(Row, { title: t('cap.toolEmulation'), hint: t('cap.toolEmulation.hint') },
            h(Switch, {
              value: !settings || settings.toolEmulation !== false,
              label: t('cap.toolEmulation'),
              onChange: (next) => writeSetting('toolEmulation', next)
            })),
          h(Row, { title: t('cap.imageTool'), hint: t('cap.imageTool.hint') },
            h(Switch, {
              value: settings ? settings.imageTool === true : false,
              label: t('cap.imageTool'),
              onChange: (next) => writeSetting('imageTool', next)
            })),
          h(Row, { title: t('cap.sidebarPanel'), hint: t('cap.sidebarPanel.hint') },
            h(Switch, {
              value: settings ? settings.sidebarPanel === true : false,
              label: t('cap.sidebarPanel'),
              onChange: (next) => writeSetting('sidebarPanel', next)
            }))),

        h(Section, { title: t('cap.group.prompt') },
          h(Row, { title: t('cap.systemPromptMode'), hint: t('cap.systemPromptMode.hint') },
            h('select', {
              className: 'dsbd-select',
              'aria-label': t('cap.systemPromptMode'),
              value: modeValue,
              onChange: (event) => writeSetting('systemPromptMode', event.target.value)
            }, modeOptions)),
          h(Row, { title: t('cap.systemPromptFilter'), hint: t('cap.systemPromptFilter.hint') },
            h(Switch, {
              value: settings ? settings.systemPromptFilter !== false : true,
              label: t('cap.systemPromptFilter'),
              onChange: (next) => writeSetting('systemPromptFilter', next)
            }))),

        h(Section, { title: t('cap.group.sampling') },
          h(Row, { title: t('cap.defaultModel') },
            h('select', {
              className: 'dsbd-select',
              'aria-label': t('cap.defaultModel'),
              value: settings && settings.defaultModel ? settings.defaultModel : '0',
              onChange: (event) => writeSetting('defaultModel', event.target.value)
            }, models.map((model) => h('option', { key: model.key, value: model.key },
                model.name + (model.multiplier === undefined ? '' : ' · x' + model.multiplier.toFixed(2)))))),
          h(Row, { title: t('cap.effort') },
            h('select', {
              className: 'dsbd-select',
              'aria-label': t('cap.effort'),
              value: settings && settings.effort ? settings.effort : 'high',
              onChange: (event) => writeSetting('effort', event.target.value)
            }, ['off', 'low', 'medium', 'high', 'xhigh', 'max'].map((id) => h('option', { key: id, value: id }, t('effort.' + id))))),
          h(Row, { title: t('cap.deepThink'), hint: t('cap.deepThink.hint') },
            h(Switch, {
              // The switch is ON unless thinking is actually off. Reading only the
              // `deepThink` flag was misleading: with the effort set to 「关闭」 the
              // flag stayed true while the request carried level 0, so the control
              // claimed thinking was on when it was not.
              value: settings !== undefined && settings.effort !== 'off' && settings.deepThink !== false,
              label: t('cap.deepThink'),
              onChange: (next) => {
                // Turning it off must clear BOTH halves of the request, or the next
                // turn sends need_deep_think=3 with level 0 — a combination upstream
                // answers with an empty body.
                writeSetting('deepThink', next)
                writeSetting('effort', next ? 'high' : 'off')
              }
            })),
          h(Row, { title: t('cap.context'), hint: t('cap.context.hint') },
            h('input', {
              className: 'dsbd-input dsbd-num',
              type: 'number',
              'aria-label': t('cap.context'),
              value: settings && typeof settings.contextWindow === 'number' ? settings.contextWindow : 128000,
              onChange: (event) => writeSetting('contextWindow', Number(event.target.value))
            })),
          h(Row, { title: t('cap.maxTokens') },
            h('input', {
              className: 'dsbd-input dsbd-num',
              type: 'number',
              'aria-label': t('cap.maxTokens'),
              value: settings && typeof settings.maxTokens === 'number' ? settings.maxTokens : 8192,
              onChange: (event) => writeSetting('maxTokens', Number(event.target.value))
            }))))

      /* ---- Diagnostics ---- */

      const diagRows = [
        [t('diag.region'), t('diag.regionValue')],
        [t('diag.catalog'), String(models.length) + ' · ' + String(catalog && catalog.source ? catalog.source : '—')],
        [t('diag.identity'), status && status.capturedIdentity === true ? t('diag.yes') : t('diag.no')],
        [t('diag.providers'), status && Array.isArray(status.providers) ? status.providers.map((entry) => entry.id).join(', ') : 'doubao'],
        [t('diag.tools'), settings && settings.toolEmulation === false ? t('diag.no') : t('diag.yes')],
        [t('diag.image'), settings && settings.imageTool === true ? t('diag.yes') : t('diag.no')]
      ]

      const diagnosticTab = h('div', { className: 'dsbd-panel' },
        h('p', { className: 'dsbd-hint' }, t('diag.title')),
        h(Section, { title: t('diag.group') },
          diagRows.map((entry) => h('div', { className: 'dsbd-row', key: entry[0] },
            h('span', { className: 'dsbd-row-title', style: { opacity: 0.72 } }, entry[0]),
            h('span', { className: 'dsbd-mono' }, entry[1])))))

      const theme = themeOf()
      return h('div', {
        className: 'dsbd-card',
        'data-theme': theme,
        // color-scheme is what makes the OS draw the <select> popup in the same
        // polarity as the panel; a stylesheet alone cannot reach that popup.
        style: { colorScheme: theme }
      },

        h('div', { className: 'dsbd-head' },
          h('div', null,
            h('h3', { className: 'dsbd-title' }, t('nav.panel')),
            h('p', { className: 'dsbd-sub' }, t('card.subtitle'))),
          h('span', { className: 'dsbd-status' },
            h('span', { className: 'dsbd-dot', 'data-on': signedIn ? '1' : '0' }),
            status === undefined
              ? t('state.loading')
              : (signedIn
                  ? (typeof status.daysLeft === 'number' ? t('account.daysLeft', { n: status.daysLeft }) : t('state.signedIn'))
                  : t('state.signedOut')))),
        error === '' ? null : h('p', { className: 'dsbd-note', 'data-tone': 'bad', style: { paddingBottom: 10 } }, t('error.prefix') + error),
        h(Segmented, {
          value: tab,
          onChange: setTab,
          items: [
            ['account', t('tab.account')],
            ['models', t('tab.models')],
            ['capability', t('tab.capability')],
            ['diagnostic', t('tab.diagnostic')]
          ]
        }),
        tab === 'account' ? accountTab : null,
        tab === 'models' ? modelsTab : null,
        tab === 'capability' ? capabilityTab : null,
        tab === 'diagnostic' ? diagnosticTab : null)
    }
    /* ------------------------------------------------------------------ *
     * The composer readout.
     * ------------------------------------------------------------------ */

    /**
     * The provider this session's composer is pointed at.
     *
     * DSH 0.3 names the pending choice `pending`; older builds used `next`.
     * Either outranks `lastUsed`: a switch that has landed but not been sent is
     * still what the composer shows, which is the precedence the shell uses when
     * it picks the model for the next request.
     * @param {object} projection
     * @returns {string|undefined}
     */
    function selectedProviderOf(projection) {
      if (projection === null || typeof projection !== 'object') return undefined
      const choice = projection.pending ?? projection.next ?? projection.lastUsed
      const provider = choice === null || typeof choice !== 'object' ? undefined : choice.provider
      return typeof provider === 'string' && provider !== '' ? provider : undefined
    }

    /**
     * The composer pill, shown only while this plugin's model is selected.
     *
     * The composer row already carries the permission selector, the model picker
     * and the mode switch. A credit readout for a provider the session is not
     * using says nothing about the model that will answer, and pushes the picker
     * further from the send button — so the gate returns null and takes the whole
     * cell with it. Registration stays unconditional; only rendering is gated.
     */
    function CreditsPill(props) {
      const useProjection = props.useProjection
      const projection = typeof useProjection === 'function' ? useProjection('modelSelection') : undefined
      const provider = selectedProviderOf(projection)
      if (provider !== undefined && provider !== PROVIDER_ID) return null
      return h(CreditsReadout, { t: props.t })
    }

    /** The readout: a dot, one number, and a popover for the detail. */
    function CreditsReadout(props) {
      const t = props.t
      const [status, setStatus] = useState(undefined)
      const [quota, setQuota] = useState(undefined)
      const [rate, setRate] = useState(undefined)
      const [open, setOpen] = useState(false)

      // Read by the polling loop through a ref: a captured state value would be
      // the value from the render that armed the timer, never the current one.
      const activeRef = useRef(false)
      activeRef.current = rate !== undefined && rate.rate !== undefined && rate.rate.active === true

      useEffect(() => {
        ensureStyles()
        let alive = true
        let timer
        const read = async () => {
          try {
            const next = await getJson(API + '/status')
            if (alive) setStatus(next)
          } catch {}
          try {
            const next = await getJson(API + '/quota')
            if (alive) setQuota(next)
          } catch {}
          try {
            const next = await getJson(API + '/rate')
            if (alive) setRate(next)
          } catch {}
        }
        // One second while a turn streams, twenty when idle: a fixed timer would
        // show the previous turn's speed for the whole of the current one.
        const loop = async () => {
          await read()
          if (!alive) return
          timer = setTimeout(loop, activeRef.current ? 1000 : 20000)
        }
        loop()
        return () => {
          alive = false
          clearTimeout(timer)
        }
      }, [])

      // Rendered before the first response lands, on purpose: a pill that
      // exists only after a fetch is indistinguishable from a pill that is
      // missing, and the reader has no way to tell a slow load from a bug.
      const signedIn = status !== undefined && status.signedIn === true
      const windows = quota && quota.quota && Array.isArray(quota.quota.windows) ? quota.quota.windows : []
      const main = windows.length > 0 ? windows[0] : undefined
      const remaining = main && typeof main.usedPercent === 'number'
        ? Math.max(0, Math.round(100 - main.usedPercent))
        : undefined
      const live = rate && rate.rate ? rate.rate : undefined
      const streaming = live !== undefined && live.active === true
      const tps = live === undefined || typeof live.tps !== 'number' ? undefined : live.tps
      // While an answer streams the pill shows the speed; otherwise the quota.
      // One seat, one readout, and speed is the value that changes second by second.
      const label = streaming && tps !== undefined
        ? tps + ' ' + t('pill.tps')
        : (remaining === undefined ? t('pill.credits') : t('pill.credits') + ' ' + remaining + '%')

      const detail = [
        h('div', { className: 'dsbd-pop-row', key: 'state' },
          h('span', null, status === undefined || status.daysLeft === null || status.daysLeft === undefined
            ? t('state.signedIn')
            : t('account.daysLeft', { n: status.daysLeft })),
          h('span', { className: 'dsbd-dot', 'data-on': signedIn ? '1' : '0' })),
        live === undefined ? null : h('div', { className: 'dsbd-pop-row', key: 'tps' },
          h('span', null, streaming ? t('pill.live') : t('pill.tps')),
          h('span', { className: 'dsbd-mono' }, tps === undefined ? '—' : (tps + ' ' + t('pill.tps')))),
        live === undefined || typeof live.ttftMs !== 'number' ? null : h('div', { className: 'dsbd-pop-row', key: 'ttft' },
          h('span', null, t('pill.ttft')),
          h('span', { className: 'dsbd-mono' }, String(live.ttftMs) + ' ms'))
      ]

      const rows = windows.map((entry, index) => h('div', { className: 'dsbd-pop-row', key: 'w' + String(index) },
        h('span', null, entry.label === '' ? t('credits.planFallback') : entry.label),
        h('span', { className: 'dsbd-mono' },
          (entry.usedAmount === null || entry.usedAmount === undefined ? '?' : entry.usedAmount) +
          ' / ' +
          (entry.totalAmount === null || entry.totalAmount === undefined ? '?' : entry.totalAmount))))

      const pillTheme = themeOf()
      return h('div', {
        className: 'dsbd-pill-wrap',
        'data-theme': pillTheme,
        style: { position: 'relative', display: 'inline-flex', alignItems: 'center', colorScheme: pillTheme }
      },
        h('button', {
          type: 'button',
          className: 'dsbd-pill',
          'aria-expanded': open ? 'true' : 'false',
          title: t('pill.hint'),
          onClick: () => setOpen(!open)
        },
          h('span', { className: 'dsbd-dot', 'data-on': signedIn ? '1' : '0' }),
          h('span', null, label)),
        open
          ? h('div', { className: 'dsbd-pop', role: 'dialog' },
              h('div', { style: { fontSize: 11, fontWeight: 600, letterSpacing: '.05em', textTransform: 'uppercase', opacity: 0.5, paddingBottom: 6 } },
                t('credits.title')),
              detail,
              windows.length === 0
                ? h('p', { className: 'dsbd-hint', style: { paddingTop: 6 } }, t('credits.none'))
                : h('div', { style: { borderTop: '1px solid rgba(128,128,128,.18)', marginTop: 6, paddingTop: 6 } }, rows))
          : null)
    }

    /* ------------------------------------------------------------------ *
     * Registration.
     * ------------------------------------------------------------------ */
    function apply(ctx) {
      try {
        ctx.effect(() => ctx.locale.register(NS, { zh: zh, en: en }), 'dsh-connect-doubao: settings copy')
        const t = ctx.locale.bind(NS)

        ctx.slots.inject('settings.section', () => {
          const disposers = []
          disposers.push(ctx.slots.register({
            name: 'settings.section',
            id: SECTION_ID,
            order: 45,
            label: () => t('nav.panel'),
            locale: NS,
            inject: () => ({ t: t, surface: 'settings' })
          }, DoubaoCard))
          return () => {
            for (const dispose of disposers) {
              try { dispose() } catch {}
            }
          }
        })

        const backToConversation = () => {
          const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
          if (layout !== undefined && typeof layout.selectPanel === 'function') layout.selectPanel(null)
        }

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: SECTION_ID,
          locale: NS,
          inject: () => ({ t: t, surface: 'page', backToConversation: backToConversation })
        }, DoubaoCard))

        var sidebarRowDisposer
        const syncSidebarRow = () => {
          if (sidebarRowDisposer !== undefined) {
            try { sidebarRowDisposer() } catch {}
            sidebarRowDisposer = undefined
          }
          sidebarRowDisposer = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: SECTION_ID,
            order: 4,
            label: () => t('nav.panel'),
            locale: NS
          }, () => h('span', { style: { fontSize: 15 } }, 'D')))
        }

        globalThis.__dshDoubaoApplySidebar = (on) => {
          if (on === true) syncSidebarRow()
          else if (sidebarRowDisposer !== undefined) {
            try { sidebarRowDisposer() } catch {}
            sidebarRowDisposer = undefined
          }
        }

        ;(async () => {
          try {
            const state = await getJson(API + '/status')
            if (state && state.settings && state.settings.sidebarPanel === true) syncSidebarRow()
          } catch {}
        })()

        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'dsh-connect-doubao-credits',
          order: 20,
          locale: NS,
          inject: () => ({ t: t })
        }, CreditsPill))
      } catch (failure) {
        console.error('[dsh-connect-doubao] client card failed to load (host provider unaffected):', failure)
      }
    }

    const name = 'dsh-connect-doubao-client'
    const inject = ['slots', 'locale']

    exports.apply = apply
    exports.inject = inject
    exports.name = name
    return module.exports
  }
})
