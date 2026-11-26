# 陪读蛙 Lite（Read Frog Lite）— 设计文档

> 基座：`mengxi-ream/read-frog` v1.62.1（GPL-3.0）· 日期：2026-11-26 · 状态：待批准

---

## 1. 意图与动机

Jasper 长期使用「沉浸式翻译」（闭源）与「陪读蛙」（开源），但两者在**视频字幕翻译**上的质量都不尽如人意。目标不是"再做一个翻译插件"，而是：

1. **用自己的大模型 API Key**（DeepSeek / Kimi / Qwen / Claude / 本地模型均可），数据不出本机到用户自己的 endpoint
2. **字幕翻译质量做到自己满意**——这是做这个产品的核心理由
3. **砍掉用不上的功能**，得到一个自己完全掌控、看得懂、改得动的插件

**根因判断（决定了整个设计）**：陪读蛙的字幕翻译是**逐句孤立**送模型的——一条 cue 出去，回来一句话，句子级上下文窗口完全缺失（只有视频级的标题/简介/AI 摘要）。术语不统一、代词指代不清、语气断裂、人名每句翻法不同，**不是模型能力问题，是喂法问题**。所以本项目的主要工程投入在字幕翻译层的重做，而非翻译引擎本身。

---

## 2. 目标 / 非目标 / 反目标

### 目标
- **G1** 纯本地：只走用户自己的 LLM endpoint，不存在任何指向 readfrog.app 或第三方的强制请求
- **G2** 字幕质量：引入句子级上下文窗口 + 成组翻译 + 结构化输出，解决术语与连贯性
- **G3** 站点覆盖：YouTube / Netflix / B站 / X / Udemy / edX **+ 任意使用原生 `<track>` 的 HTML5 播放器**
- **G4** 正文阅读：保留成熟的双语对照 / 仅译文两种模式
- **G5** 精简：40 万行 → 目标 6~9 万行生产代码；依赖树同步裁剪
- **G6** 自用优先，但保持 MV3 与权限最小化，不阻碍未来发布商店

### 非目标（V1 不做）
- ❌ 账号体系、云同步、闪卡/间隔重复、TTS 朗读、Google Drive 同步
- ❌ 自定义 AI 动作 / 液体模板布局引擎（`@read-frog/layout-engine`）
- ❌ PDF / 电子书整本翻译
- ❌ 无字幕视频的 AI 语音转写（陪读蛙该功能绑定其 Pro 套餐）
- ❌ 词级时间轴 / 卡拉OK 逐词高亮
- ❌ 多目标语言同时输出

### 反目标（做成即失败）
- 🚫 保留任何"必须登录官方账号才能用"的功能
- 🚫 保留任何遥测 / 行为上报 / 用户数据外发
- 🚫 存在"配置错了就静默降级到别的服务"的行为（失败必须显式报错）
- 🚫 字幕翻译质量低于陪读蛙现版本（重构不得倒退）

---

## 3. 约束

| 约束 | 说明 |
|---|---|
| **GPL-3.0** | fork 改造后必须以 GPL-3.0 开源。自用无碍；发布 Chrome 商店需同时公开源码。（上游另提供商业授权 option，可选） |
| **断链式 fork** | 上游日更。删减型 fork 追上游收益为负（要删的正是上游的增量功能）。策略：**删完即断链**，仅把「站点字幕抓取」视为需要长期 cherry-pick 修复的独立模块（YouTube 改 DOM 会导致抓不到字幕，这是唯一需要同步的地方） |
| **MV3** | Chrome 强制。Service worker 可能被杀，所有状态需可重建 |
| **`chrome.storage.local` 明文存 Key** | 主流扩展通行做法。已评估 WebCrypto 加密方案但**否决**：陪读蛙的缓存身份 `getProviderCacheIdentity` 会把整个 provider config 序列化进 cache key，加密后 key 不稳定会破坏缓存命中。取舍记录于 §11 |
| **陪读蛙 MIT/GPL 混合依赖** | `@read-frog/definitions` / `api-contract` / `layout-engine` 来自上游 monorepo。`layout-engine` 整个删除；`definitions` 保留（类型定义） |

---

## 4. 已选方案

### 4.1 基座策略：Fork + 瘦身（路线 A）

从 `mengxi-ream/read-frog` v1.62.1 复制，删减后重写字幕翻译层。

**理由**：字幕抓取的脏活（YouTube player API hook + POT token 解析、Netflix TTML 捕获、B站 XHR 劫持、正文段落过滤规则）已被上游踩过坑，而字幕质量恰是本项目的核心竞争力，重写等于在最不划算的地方重踩坑。改动形态以"删除 + 接线"为主，风险低。

**已否决的替代方案**：
- *干净重写*：约 1 万行、许可证自由，但需自行攻克 YouTube 字幕抓取，工作量 2~3 倍且质量投入最不划算
- *只改配置不改码*：零开发，但账号/遥测代码仍在，且字幕逐句孤立的根因改不了

### 4.2 字幕站点覆盖：全部保留 + 新增通用兜底

**用户选择**了「通用 HTML5 播放器兜底」。经核实：陪读蛙的 `TextTrackFetcher` 依赖原生 `video.textTracks` API，而 **YouTube 播放器不用原生 track**（自绘字幕 DOM），这正是上游为 YouTube 单独实现 player API + POT token 拦截器的原因。**故通用兜底不覆盖 YouTube。**

**本设计决定**：**全部保留** YouTube / Netflix / B站 / X / Udemy / edX 六个站点专用 fetcher，并新增通用兜底。

**理由**：六个 fetcher 代码已在 fork 中，边际成本为零；删掉 YouTube 会让视频字幕能力出现致命缺口。而每个 fetcher 在上游已是独立模块（`fetchers/<site>/`），删除任一为单目录删除。通用兜底覆盖的是**上游完全没覆盖**的增量场景。

### 4.3 字幕翻译层：重做（核心增量）

**新方案：成组翻译 + 上下文窗口 + 结构化输出**

```
整份字幕 (fetchers 一次性拿到)
   ↓
语义分段  processor/optimizer.ts 已有规则重切（句末标点/停顿/长度上限）→ 保留
   ↓
分组      每组 6~10 条 cue（约 20~40 秒），组间可重叠 1~2 条作衔接
   ↓
翻译      一次请求 = 本组全部 cue（编号）+ 上组尾部 2 条（纯上下文，不输出）
          输出 JSON: [{id, text}, ...]  ← 结构化，流式接收
   ↓
上屏      流式：收到第 k 条即渲染第 k 条，不等整组完成
```

**prompt 结构**（新增，中文示例）：

```
## Video Context
Title: {video.title}
Description: {video.description}

## Previous Context (for reference only, DO NOT translate)
[1] The last thing we said before.
[2] And this line.

## Current Subtitles (translate these, keep the [n] ids)
[3] This is the line to translate.
[4] The next line.
[5] And another one.

## Glossary (use these exact translations)
- Kubernetes → Kubernetes（不译）
- 落地 → 落地

Output JSON array, one object per id, in order: [{"id":3,"text":"..."}, ...]
Do NOT output ids 1 and 2.
```

**关键设计点**：
1. **成组而非逐条** → 请求数降到 1/6~1/10，术语在组内天然一致（模型一次看到多句），速度与成本同时改善
2. **上下文窗口** → 上一组尾部作为只读上下文，解决代词/术语跨组衔接
3. **编号对齐** → 结构化输出，杜绝模型漏句/串行
4. **流式上屏** → 组内第一条尽快渲染，解决首句延迟
5. **预取** → 视频开始时并行请求前 2~3 组，其余在播放过程中滚动预取（现有 `lookahead.ts` 的预取时机机制可复用）

**性能对比（以 40 分钟视频、平均 4.5 字/条、约 1200 条计）**：

| | 陪读蛙现版本 | 本设计 |
|---|---|---|
| 请求数 | ~1200（逐条）+ 合批后 ~300 | ~150（每组 8 条） |
| 每条可见延迟 | 整条往返（合批后为批次往返） | 组内首条 ≈ 1/3 往返，总延迟 ≈ 单次往返 |
| 术语一致性 | 无上下文，弱 | 组内强 + 跨组窗口 |
| 上下文来源 | 仅标题/简介/摘要 | + 前组尾部 cue + 组内完整邻句 |

**被否决的替代方案**：
- *逐条 + 前后各 N 条上下文*：上下文最完整，但请求数不降，字幕延迟与成本无改善
- *AI 重新切分后再逐条*（上游 `ai-segmentation.ts` 已有）：切分质量好但仍逐条孤立翻译，未解决核心问题；本设计改用规则重切（上游已有）+ 成组翻译，更简单可控

### 4.4 通用 HTML5 兜底：直取 VTT src，而非轮询 cue

上游 `TextTrackFetcher` 的做法是**轮询 `video.textTracks` 的 activeCues**——只能拿到"当前生效"的字幕，拿不到完整历史，因此无法建立上下文窗口（这也正是它只被 X.com 使用的原因：X 的轨道是 blob/MSE，src 不可读）。

**本设计改为两级**：
1. **首选：直取 VTT src** —— 找到 `<video>` → 找到同域 `<track kind="subtitles|captions">` → `fetch(track.src)` → 解析完整 VTT → 整份在手 → 可建上下文
2. **兜底：轮询 cue** —— 保留上游 `TextTrackFetcher` 原逻辑，用于 src 不可读（CORS/Blob/MSE）的站点

**通用检测流程**：
```
MutationObserver 监听页面 → 发现 <video> 元素
  → 轮询该 video 的 textTracks（最多 N 秒）
  → 选 kind ∈ {subtitles, captions} 且 mode 可见 或有 src 的 track
  → 有 src 且可 fetch → 走 VTT 直取
  → 否则 → 走 cue 轮询
```

**注意**：此 fetcher 挂在**所有页面**（`*://*/*`）而非白名单——这会增加内容脚本注入面。缓解：只在页面确实存在 `<video>` 且存在 `textTracks` 时才激活，其余情况零开销、不发任何请求。

### 4.5 拆 hosted-ai：纯本地化

陪读蛙默认把正文/选区/字幕**全部**指向 `readfrog.app` 的 "Built-in AI"（官方托管，走其账号与配额）。本项目彻底移除该通路。

**改动清单**：
- `provider-ref.ts`：删除 `kind: "system"` 双态，只保留 `kind: "local"`
- `provider-registry.ts`：只保留本地 provider（system provider 全删）
- `background-stream.ts`：删除 hosted 路由表（`HOSTED_TEXT_STREAM_PROCEDURES` 等 6 条路由）
- `provider-availability.ts`：删除套餐墙/配额判定（本地 provider 恒可用，不再因 status 拉取而发网）
- 删除目录：`utils/hosted-ai/`(777行)、`utils/orpc/`(105)、`utils/auth/`(113)、`components/user-account-menu/`(460)、`options/pages/usage/`(606)
- 删除依赖：`better-auth`、`@orpc/*`
- 删除权限：`identity`、`cookies`
- 删除后台任务：`site-rules` 远程规则拉取（每 6 小时打 `rules.readfrog.app`）、blog 拉取、posthog 遥测

**新增**：「只用我的 Key」总开关 + 首次使用引导（popup 内 3 步：填 base URL → 填 Key → 选模型 → 测试连通性）。

### 4.6 正文翻译：保留核心，砍掉周边

**保留**（`utils/host/`，约 1 万行）：DOM 遍历与段落判定、译文插入（双语 = 源节点后插 wrapper；仅译文 = 原地替换 text + 同步 `title/alt/placeholder/aria-label`）、样式注入。

**砍掉**：选区工具栏的 custom-action / annotate / layout-host（保留一个**极简选区翻译浮层**：选中 → 浮层 → 译文，仅依赖 LLM provider）。

**保留接口、删数据**：
- `site-rules`：保留 `effective.ts` / `resolve.ts` 与内置规则，删远程规则拉取与内置规则之外的数据。正文过滤有 5 个调用点依赖（`utils/host/dom/filter.ts:148`、`translate/dom/translation-insertion.ts:165`、`filter-small-paragraph.ts:21`、`node-manipulation.ts:37` 等），**接口不可删**
- `glossary`：保留核心匹配与 UI，删 Google Drive 同步（`utils/google-drive/` 整个删）。术语表直接服务于字幕质量，是 G2 的组成部分，**不砍**

---

## 5. 架构

### 5.1 入口点

| 入口 | 类型 | matches | 保留/删除 |
|---|---|---|---|
| `background/` | MV3 SW | — | **保留**（重写：删 hosted 路由） |
| `loader.content.ts` | content | `*://*/*`, `file:///*` | **保留** |
| `subtitles-loader.content.ts` | content | 6 站点 + `*://*/*`（通用兜底） | **保留**，matches 扩展 |
| `content-runtime/` | unlisted script | — | **保留**（删 selection 支线） |
| `subtitles.content/` | content | 同上 | **保留**（React overlay 不动） |
| `interceptor.content/` | content MAIN world | YouTube | **保留** |
| `netflix-interceptor.content/` | content MAIN world | Netflix | **保留** |
| `bilibili-interceptor.content/` | content MAIN world | B站 | **保留** |
| `input-injector.content/` | content MAIN world | `*://*/*` | **保留** |
| `popup/` | 扩展页 | — | **重写**（极简） |
| `options/` | 扩展页 | — | **重写**（极简，从 2.2 万行） |
| `translation-hub/` | 扩展页 | — | **保留**（渲染翻译结果） |
| `offscreen/` | offscreen doc | — | **删除**（仅服务 edge-TTS） |
| `sidepanel/` | 扩展页 | — | **删除**（上游为 "coming soon" 空壳） |
| `guide.content/` | content | 官方站点 | **删除** |
| `ebook-section.content/` | content | 官方站点 | **删除** |
| `partner-bridge.content/` | content | 合作方站点 | **删除** |

### 5.2 目录结构（瘦身后）

```
src/
├── entrypoints/          如 §5.1
├── components/           React UI 原语（shadcn 子集）+ 字幕 overlay
├── utils/
│   ├── host/             正文翻译核心（保留）
│   ├── subtitles/        字幕核心（重做翻译层）
│   ├── providers/        provider 工厂（裁剪至 4 家）
│   ├── prompts/          prompt 组装（新增上下文窗口）
│   ├── db/dexie/         缓存
│   ├── config/           配置（删 131 个迁移脚本）
│   ├── glossary/         术语表核心（轻量）
│   └── site-rules/       仅 effective + resolve + 内置规则
└── locales/              i18n
```

### 5.3 依赖裁剪

| 动作 | 包 |
|---|---|
| 保留 | `ai`、`@ai-sdk/openai-compatible`、`@ai-sdk/anthropic`、`@ai-sdk/google`、`ai-sdk-ollama`、`react`、`react-dom`、`jotai`、`@tanstack/react-query`、`dexie`、`wxt`、`zod`、`tailwindcss`、`franc`、`defuddle`、`dompurify`、shadcn 子集 |
| 删除 | 其余 17 个 AI SDK provider、`better-auth`、`@orpc/*`、`@read-frog/layout-engine`、`posthog-js`、`@dnd-kit/*`、`@codemirror/*`（prompt 编辑器改 textarea）、`@base-ui/react`、`@react-rnd`、`file-saver`、`@fontsource-variable/inter`（改用系统字体栈） |

**provider 裁剪说明**：`openai-compatible` 一家即可覆盖 DeepSeek / Kimi / Qwen / Groq / 硅基流动 / LM Studio / Ollama 的 OpenAI 兼容端点 / vLLM。保留 `anthropic`（Claude 用户）与 `google`（Gemini 用户）两家属额外便利。`ai-sdk-ollama` 为非官方包，优先引导用 `openai-compatible` + `http://localhost:11434/v1`。

---

## 6. 删减清单（按子系统）

| 子系统 | 位置 | 规模(非测试) | 处理 |
|---|---|---|---|
| hosted-ai 托管层 | `utils/hosted-ai/` | 777 | 删 |
| 账号 / 云同步 | `utils/auth` `utils/orpc` `utils/server` `utils/backup` `components/user-account-menu` | ~1.9k | 删 |
| 闪卡 / Notebase | `utils/notebase` `utils/note-save` `utils/note-suggestion` | ~1.4k | 删 |
| TTS 朗读 | `utils/tts-playback` `utils/server/edge-tts` `entrypoints/offscreen` | ~1.7k | 删 |
| Google Drive | `utils/google-drive` | 1.6k | 删 |
| 选区工具栏支线 | `content-runtime/selection/*` `utils/annotate` `utils/layout-host` | ~10.3k | 大幅删（仅留极简选区翻译） |
| 自定义 AI 动作 | `options/pages/custom-actions` `components/custom-action` | 6.4k | 删 |
| 遥测 / 诊断 | `background/analytics.ts` `utils/diagnostics` | ~1k | 删 |
| 配置迁移脚本 | `utils/config/migration-scripts/` | 8.5k / 131 文件 | 删（保留 1 个到当前版本） |
| 选项页 | `entrypoints/options/` | 22.5k | 重写为极简 |
| site-rules 数据 | `utils/site-rules/` | 885 | 保留接口 + 内置规则，删远程拉取 |
| glossary | `utils/glossary/` | 3.5k | 保留核心，删 Drive 同步 |

**规模预估**：396k → **60k~90k 生产代码**（含新增的字幕上下文层与通用兜底层）。

---

## 7. 数据与配置

### 7.1 Provider 配置（用户填写）

```ts
type LocalProviderConfig = {
  id: string
  type: "openai-compatible" | "anthropic" | "google" | "ollama"
  apiKey?: string          // 存 chrome.storage.local（明文，见 §3）
  baseURL?: string         // openai-compatible 必填
  model: string
  temperature?: number
  headers?: Record<string, string>
}
```

### 7.2 功能 → provider 映射

正文翻译 / 选区翻译 / 字幕翻译 / 输入框翻译 四个功能各自可指派 provider。**新增「只用我的 Key」总开关**：开启时四个功能强制指向用户本地 provider，且 UI 不提供 hosted 选项。

### 7.3 缓存

沿用陪读蛙的三层缓存（内存 / Dexie `translationCache` / 批量记录）。

**新增**：字幕缓存 key 必须纳入 **新翻译层的配置指纹**（组大小、上下文窗口大小、prompt 版本），否则调整上下文窗口后会命中旧缓存导致质量改进不生效。

上游 cache key 已包含 `systemPrompt + prompt + provider 完整 config + 语向 + 文本`，基础正确。

---

## 8. 错误处理

| 场景 | 行为 |
|---|---|
| API Key 缺失 / 未配置 | 明确报错"请先在设置中配置模型"，**不降级到任何其他服务** |
| endpoint 不可达 / 401 / 429 | 显示原始错误与重试按钮；429 尊重 `Retry-After` |
| 某组字幕翻译失败 | 只该组失败并重试（指数退避，上游已有），不影响其他组；连续失败 3 次则该组标记为"原文显示" |
| 流式中途断开 | 已收到的条目照常上屏，未完成的组重试 |
| 视频无字幕轨 | 提示"该视频无可用字幕"，不静默失败 |
| 通用兜底检测到 video 但无 track | 静默退出，不发任何网络请求 |

---

## 9. 里程碑

| 阶段 | 产出 | 验收标准 |
|---|---|---|
| **M0** 基线 | fork 仓库、装依赖、`pnpm build` 通过、`pnpm dev` 加载扩展 | 原版功能可跑通，截图存档 |
| **M1** 纯本地化 | 删 hosted-ai 通路 + 极简设置页 + 首次引导 | 断网后扩展仍可用；抓包零外部请求 |
| **M2** 正文 | 删正文周边 + 极简选区翻译 | 10 个真实站点双语翻译正确；不破坏原页面布局 |
| **M3** 字幕新层 | 成组翻译 + 上下文窗口 + 结构化输出 + 流式 | YouTube 上术语一致、请求数下降 ≥5 倍、组内无漏句 |
| **M4** 通用兜底 | VTT src 直取 + cue 轮询兜底 | 3 个非白名单 HTML5 站点可用 |
| **M5** 打磨 | 字幕样式、快捷键、错误态、README | 见 §10 |
| **M6** 交付 | 打包 zip + 使用文档 + 变更记录 | 可分发给朋友安装 |

---

## 10. 打磨标准（Phase 4）

- 字幕：字号/描边/背景/双语位置可调；双语默认「原文在上、译文在下」
- 正文：译文与原文间距可调；仅译文模式保留原站排版
- 快捷键：切换整页翻译、切换字幕、切换显示模式
- 首次使用：3 步引导 + 连通性测试（含真实发一次请求验证 Key）
- 空状态、加载态、错误态全部有明确文案（不出现空白或裸英文异常）
- README：安装、配置、模型推荐、已知限制、许可说明

---

## 11. 已记录的技术取舍

| 取舍 | 决定 | 理由 |
|---|---|---|
| API Key 加密存储 | ❌ 不做，明文存 `chrome.storage.local` | 加密会破坏缓存 key 稳定性（cache key 序列化整个 provider config）。主流扩展通行做法；UI 用密码框遮蔽 + 提供"仅本次会话"选项 |
| React 去留 | ✅ 保留 | React 只用于扩展自己的 UI 壳，译文本体是原生 DOM。保留 React 可零成本继承已测试的字幕 overlay 与设置页交互；重写为 vanilla 属纯风险无收益 |
| `@read-frog/layout-engine` | ❌ 整个删 | 仅服务选区工具栏的自定义动作渲染；正文翻译零引用 |
| 词级时间轴 | ❌ V1 不做 | 需要字幕源提供词级数据，多数站点不给；收益不匹配成本 |
| AI 重新切分 | ❌ 不用，改规则重切 | 上游 `ai-segmentation` 效果好但增加一次模型往返；规则重切已足够，且避免"切分错=翻译错"的耦合 |
| 追上游 | ❌ 断链 | 删减型 fork 追上游冲突成本 > 收益。仅按需 cherry-pick 站点 fetcher 的 bugfix |
| 多 provider 并存 | ✅ 保留 4 类 | `openai-compatible` 通吃大多数场景；anthropic/google 覆盖 Claude/Gemini 用户 |

---

## 12. 交给实现者的待办

1. **环境**：Node ≥ 22（本机 v22.23.2 可用）、pnpm 12
2. **仓库**：在 `/Users/panbo/Code/Demos/chrome-plugin-translate` 建 git 仓库，拷入 fork 内容，保留上游 git remote 以便 cherry-pick
3. **首个实现任务**：M0 → M1（纯本地化是所有后续工作的前提，因为它决定了 provider 抽象的最终形态）
4. **字幕重做的接口约定**：
   - `SubtitlesFetcher` 保持上游接口不变（`fetch()` / `getSourceLanguage()` / `hasAvailableSubtitles()`），新增通用兜底实现
   - 翻译层新增 `SubtitleGroupTranslator`，输入 `(group: SubtitleFragment[], context: SubtitleFragment[], meta)`，输出 `Array<{id, text}>`（流式增量产出）
   - 现有 `processor/translator.ts` 的逐条路径被替换，缓存 key 计算逻辑迁到新层
5. **不要动**：`utils/host/` 的 DOM 逻辑（成熟且已测试）、`subtitles.content/` 的 React overlay（除新增样式外）

---

## 13. 参考

- 上游仓库：https://github.com/mengxi-ream/read-frog （v1.62.1, 2026-11-26）
- 站点：https://www.readfrog.app
- 许可：GPL-3.0（上游另提供商业授权 option）
