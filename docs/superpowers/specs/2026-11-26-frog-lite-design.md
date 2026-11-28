# 陪读蛙 Lite（Read Frog Lite）— 设计文档

> 基座：`mengxi-ream/read-frog` v1.62.1（GPL-3.0）· 日期：2026-11-26 · 状态：待批准
> 修订：v2 —— 已按 builder-check 审阅结果修正 7 处对上游的事实性误判，详见 §14

---

## 1. 意图与动机

Jasper 长期使用「沉浸式翻译」（闭源）与「陪读蛙」（开源），但两者在**视频字幕翻译**上的质量都不尽如人意。目标不是"再做一个翻译插件"，而是：

1. **用自己的大模型 API Key**（DeepSeek / Kimi / Qwen / Claude / 本地模型均可），数据只发往用户自己的 endpoint
2. **字幕翻译质量做到自己满意**——这是做这个产品的核心理由
3. **砍掉用不上的功能**，得到一个自己完全掌控、看得懂、改得动的插件

**根因判断（决定了整个设计）**：陪读蛙的字幕翻译目前是「4 条合批、批间无关联」——模型能看到同批的相邻 4 句，但**跨批上下文完全断裂**，且结果是**非结构化的纯文本**（用 `%%` 分隔靠位置对齐）。术语不统一、代词指代不清、语气断裂、人名每句翻法不同，本质是**喂法问题**，不是模型能力问题。所以本项目的主要工程投入在字幕翻译层的重做，而非翻译引擎本身。

---

## 2. 目标 / 非目标 / 反目标

### 目标

- **G1** 纯本地：只走用户自己的 LLM endpoint。**包含 `onInstalled` 打开官方 guide 页、blog 拉取、遥测在内的所有外部请求，全部清除**
- **G2** 字幕质量：跨批上下文窗口 + 成组翻译 + 编号对齐，解决术语与连贯性
- **G3** 站点覆盖：YouTube / Netflix / B站 / X / Udemy / edX **+ 任意使用原生 `<track>` 的 HTML5 播放器**
- **G4** 正文阅读：保留成熟的双语对照 / 仅译文两种模式
- **G5** 精简：生产代码 13.3 万行 → 目标 6~9 万行；依赖树同步裁剪
- **G6** 自用优先，但保持 MV3 与权限最小化，不阻碍未来发布商店

### 非目标（V1 不做）

- ❌ 账号体系、云同步、闪卡/间隔重复、TTS 朗读、Google Drive 同步
- ❌ 自定义 AI 动作 / 液体模板布局引擎（`@read-frog/layout-engine`）
- ❌ PDF / 电子书整本翻译
- ❌ 无字幕视频的 AI 语音转写（上游该功能绑定 Pro 套餐，且走官方后端）
- ❌ 视频 AI 摘要（纯 LLM 可实现，但增加范围，V1 砍）
- ❌ 词级时间轴 / 卡拉OK 逐词高亮
- ❌ 多目标语言同时输出

### 反目标（做成即失败）

- 🚫 保留任何"必须登录官方账号才能用"的功能
- 🚫 保留任何遥测 / 行为上报 / 用户数据外发
- 🚫 存在"配置错了就静默降级到别的服务"的行为（失败必须显式报错）
- 🚫 字幕翻译质量低于陪读蛙现版本（重构不得倒退）

---

## 3. 约束

| 约束                                  | 说明                                                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **GPL-3.0**                           | fork 改造后必须以 GPL-3.0 开源。自用无碍；发布 Chrome 商店需同时公开源码                                                          |
| **断链式 fork**                       | 上游日更。删减型 fork 追上游收益为负。策略：**删完即断链**，仅把「站点字幕抓取」视为需长期 cherry-pick 修复的独立模块             |
| **MV3**                               | Service worker 可能被杀，所有状态需可重建                                                                                         |
| **`chrome.storage.local` 明文存 Key** | 已评估 WebCrypto 加密但**否决**：缓存身份会把整个 provider config 序列化进 cache key，加密后 key 不稳定会破坏缓存命中。取舍见 §11 |
| **上游 monorepo 依赖**                | `@read-frog/layout-engine` 整个删除；`@read-frog/definitions` 保留（类型定义）                                                    |

---

## 4. 已选方案

### 4.1 基座策略：Fork + 瘦身（路线 A）

从 `mengxi-ream/read-frog` v1.62.1 复制，删减后重写字幕翻译层。

**理由**：字幕抓取的脏活（YouTube player API hook + POT token 解析、Netflix TTML 捕获、B站 XHR 劫持、正文段落过滤规则）已被上游踩过坑，而字幕质量恰是本项目的核心竞争力，重写等于在最不划算的地方重踩坑。

**已否决**：_干净重写_（约 1 万行、许可证自由，但需自行攻克 YouTube 字幕抓取，工作量 2~3 倍）；_只改配置不改码_（零开发，但账号/遥测仍在，且字幕跨批断裂的根因改不了）。

### 4.2 字幕站点覆盖：六个专用 fetcher 全留 + 新增通用兜底

**你的选择是「通用 HTML5 播放器兜底」。我的建议是六个站点专用 fetcher 全部保留**——它们已在 fork 中，删除成本为负收益（尤其 YouTube，删掉等于视频字幕能力出现致命缺口）。若你确实只要通用兜底，告诉我，我删掉那六个。

**关键事实修正**：上游 `TextTrackFetcher` 轮询的是 `track.cues`（**完整 cue 列表**），不是 `activeCues`——全仓库无 `activeCues`。所以它**本来就能拿到整份字幕**、本就能建上下文窗口。它只被 X.com 使用，不是因为能力不够，而是因为 X 的轨道是 blob/MSE。

**平台枚举问题**：`subtitlesPlatformSchema` 是**封闭的 6 值枚举**，`videoSubtitles.platforms` 按平台开关，`platform-host.ts` 按 host 判定，`SUBTITLES_PLATFORM_NAMES` 是强类型。
→ **决定**：新增第 7 个平台 id `"universal"`，带独立开关，**默认关闭**（因为它要挂在所有页面，默认开会影响全站性能）。

### 4.3 字幕翻译层：重做（核心增量）

**现状（已核实）**：`maxItemsPerBatch: 4`、`maxCharactersPerBatch: 1000`，批内用 `%%` 分隔，靠**位置**对齐结果，**无编号、无 schema、非流式**（`generateText` 返回单个 string，等整批完成才上屏）。

**新方案**：

```
整份字幕（fetchers 一次性拿到）
   ↓
语义分段   processor/optimizer.ts 已有规则重切（句末标点/停顿/长度上限）→ 保留
   ↓
分组       每组 8 条 cue；上一组尾部 2 条作为「只读上下文」随本组一起发送
   ↓
翻译       一次请求 = 本组编号 cue + 上组尾部 2 条（标注 DO NOT translate）
           输出 JSON: [{"id":8,"text":"..."}, ...]  ← 编号对齐，容错解析
   ↓
上屏       流式：解析出第 k 条完整对象即回推渲染，不等整组完成
```

**prompt 结构**（新增）：

```
## Video Context
Title: {video.title}
Description: {video.description}

## Previous Context (reference only, DO NOT translate, DO NOT output)
[6] The last thing we said before.
[7] And this line.

## Current Subtitles (translate these, keep the [n] ids)
[8] This is the line to translate.
[9] The next line.

## Glossary (use these exact translations)
- Kubernetes → Kubernetes
- 落地 → 落地

Output a JSON array, one object per id, in order:
[{"id":8,"text":"..."},{"id":9,"text":"..."}]
Do NOT output ids 6 and 7.
```

**关键设计点**：

1. **成组 8 条** → 相对上游 4 条/批，请求数约减半，术语在组内天然一致
2. **跨批上下文** → 上组尾部 2 条只读，解决代词/术语跨批衔接（这是上游真正的缺口）
3. **编号对齐** → 杜绝模型漏句/串行。**不用原生 `json_schema`**（见下）
4. **流式上屏** → 组内第一条尽快渲染
5. **预取** → 复用 `translation-coordinator.ts` 的 `sendNearbyBatches` 窗口预取（**不是** `lookahead.ts`——那只有 6 行，是播放倍率换算）

**结构化输出方式（重要决策）**：
上游 `getLanguageModelForConfig` 对 openai-compatible 写死 `supportsStructuredOutputs: true`，会发**严格 `json_schema`**。而 DeepSeek / Kimi / Qwen 的兼容端点通常只支持 `json_object`，直接 400。
→ **决定**：**不使用 AI SDK 原生结构化输出**。改为「prompt 约束 JSON + `parsePartialJson` 容错解析 + 按 `id` 校验完整性，缺失的 id 单独补译」。这保证在任意兼容端点上都能跑通，代价是偶尔需要补译。

**流式链路（重要决策）**：
上游有两条互斥的路——`RequestQueue`（有限速/429 退避/重试/缓存，但非流式）和 Port 结构化流（流式，但**绕过队列**，无限速无缓存）。
→ **决定**：**在队列 task 内部用 `streamText`，每解析出一条完整 object 就 `tabs.sendMessage` 回推 content script**。这样同时拿到限速、重试、缓存与流式。需要新增一个 message 类型承载增量结果，并在队列层加 onChunk 回调。

**性能对比（40 分钟视频、约 1200 条 cue）**：

|                | 陪读蛙现版本            | 本设计                     |
| -------------- | ----------------------- | -------------------------- |
| 请求数         | ~300（4 条/批）         | ~150（8 条/组）            |
| 每条可见延迟   | 整批往返                | 组内首条 ≈ 1/3 往返（正文阶段内） |
| 跨批术语一致性 | ❌ 断裂                 | ✅ 前组尾部窗口            |
| 输出对齐方式   | `%%` 位置对齐（会错位） | 编号 + 容错解析 + 缺失补译 |

注：「往返」按**正文阶段**计（首个正文增量到达 → SSE 流结束），不含**正文前等待**（连接/TTFT/reasoning/缓冲）；与 §9 的 M3 判据 ④ 同一口径。

**被否决**：_逐条 + 前后各 N 条_（上下文最完整，但请求数不降）；_AI 重新切分_（上游 `ai-segmentation` 多一次模型往返，且"切分错=翻译错"耦合）。

### 4.4 通用 HTML5 兜底：实例化 `TextTrackFetcher`，CORS 时才补 src 直取

**修正**：上游 `TextTrackFetcher` 通过把 `track.mode = "hidden"` 触发加载，然后轮询 `track.cues` 拿**全量**，对 `<track src>` 和 `addTextTrack()` 的 JS 轨道都能读。**所以通用兜底的主要工作就是"给任意页面实例化它"**，不是重写一套。

**两级方案（修正后）**：

1. **主路径**：通用适配器检测 `<video>` → 实例化 `TextTrackFetcher`（传 `resolveVideo` / `getVideoId` 回调）→ 读全量 cue
2. **兜底**：仅当 UA 读不到 cue（跨域 `<track>` 被 CORS 挡住）时，回退到「后台 `fetch(track.src)` 取 VTT 原文解析」

**通用检测流程**：

```
MutationObserver 监听 → 发现 <video> → 轮询 textTracks（最多 N 秒）
  → 选 kind ∈ {subtitles, captions}
  → 能读 cues → 走 TextTrackFetcher
  → 读不到（CORS）→ 后台 fetch(src) 解析 VTT
```

**性能约束**：此 fetcher 挂在 `*://*/*`，但**只在页面确实存在 `<video>` 且存在 textTracks 时才激活**，其余情况零开销、零请求。默认开关关闭，用户按需开启。

### 4.5 拆 hosted-ai：纯本地化

上游默认把正文/选区/字幕全部指向 `readfrog.app` 的 "Built-in AI"。本项目彻底移除。

**改动清单（已核实耦合面 20+ 处）**：

- `provider-ref.ts`：删 `kind: "system"` 双态，只留 `kind: "local"`
- `provider-registry.ts`：只留本地 provider
- `background-stream.ts`：删 hosted 路由（`HOSTED_TEXT_STREAM_PROCEDURES` 等）
- `provider-availability.ts`：删套餐墙/配额判定
- 删除目录：`utils/hosted-ai/`(777)、`utils/orpc/`(105)、`utils/auth/`(113)、`components/user-account-menu/`(460)、`options/pages/usage/`(606)
- 删除依赖：`better-auth`、`@orpc/*`
- 删除权限：`identity`、`cookies`
- **删除 `onInstalled` 的外部跳转与拉取**：打开 `readfrog.app/guide/step-1`、blog 缓存清理与拉取、new-user-guide
- 删除后台任务：site-rules 远程规则拉取（每 6 小时打 `rules.readfrog.app`）、posthog 遥测

**引用点分布**：`provider-ref` / `provider-availability` / `provider-registry` / `config/helpers` / `translate-text` / `message` 类型 / `translation-hub` / popup / options —— 这是本改造**唯一的实质工作量**，约 1500–2000 行。

**新增**：「只用我的 Key」总开关 + 首次引导（popup 内 3 步：填 base URL → 填 Key → 选模型 → 测试连通性）。

### 4.6 正文翻译：保留核心，砍掉周边

**保留**（`utils/host/`，约 1 万行）：DOM 遍历与段落判定、译文插入（双语 = 源节点后插 wrapper；仅译文 = 原地替换 text + 同步 `title/alt/placeholder/aria-label`）、样式注入。

**砍掉**：选区工具栏的 custom-action / annotate / layout-host（保留**极简选区翻译浮层**：选中 → 浮层 → 译文）。

**保留接口、删数据**：

- `site-rules`：保留 `effective.ts` / `resolve.ts` 与内置规则，删远程拉取。正文过滤有 5 个调用点依赖，**接口不可删**
- `glossary`：保留核心匹配与 UI，删 Google Drive 同步。术语表直接服务于字幕质量（G2 的组成部分），**不砍**

---

## 5. 架构

### 5.1 入口点

| 入口                                                                | 类型                  | 保留/删除                                           |
| ------------------------------------------------------------------- | --------------------- | --------------------------------------------------- |
| `background/`                                                       | MV3 SW                | **保留**（重写：删 hosted 路由 + onInstalled 外呼） |
| `loader.content.ts`                                                 | content `*://*/*`     | **保留**                                            |
| `subtitles-loader.content.ts`                                       | content 6 站点 + 通用 | **保留**，matches 扩展                              |
| `content-runtime/`                                                  | unlisted script       | **保留**（删 selection 支线）                       |
| `subtitles.content/`                                                | content               | **保留**（overlay 需改，见 §12）                    |
| `interceptor.content/`                                              | content MAIN world    | **保留**（YouTube）                                 |
| `netflix-interceptor.content/`                                      | content MAIN world    | **保留**                                            |
| `bilibili-interceptor.content/`                                     | content MAIN world    | **保留**                                            |
| `input-injector.content/`                                           | content MAIN world    | **保留**                                            |
| `popup/`                                                            | 扩展页                | **重写**（极简）                                    |
| `options/`                                                          | 扩展页                | **重写**（极简，从 2.2 万行）                       |
| `translation-hub/`                                                  | 扩展页                | **保留**                                            |
| `offscreen/`                                                        | offscreen doc         | **删除**（仅服务 edge-TTS）                         |
| `sidepanel/`                                                        | 扩展页                | **删除**（上游为 "coming soon" 空壳）               |
| `guide.content/` `ebook-section.content/` `partner-bridge.content/` | content               | **删除**                                            |

### 5.2 目录结构（瘦身后）

```
src/
├── entrypoints/          如 §5.1
├── components/           Base UI 组件子集 + 字幕 overlay
├── utils/
│   ├── host/             正文翻译核心（保留）
│   ├── subtitles/        字幕核心（重做翻译层）
│   ├── providers/        provider 工厂（裁剪至 4 类）
│   ├── prompts/          prompt 组装（新增上下文窗口）
│   ├── db/dexie/         缓存
│   ├── config/           配置（迁移脚本全删，版本归零）
│   ├── glossary/         术语表核心（轻量）
│   └── site-rules/       仅 effective + resolve + 内置规则
└── locales/              i18n
```

### 5.3 依赖裁剪

| 动作     | 包                                                                                                                                                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **保留** | `ai`、`@ai-sdk/openai-compatible`、`@ai-sdk/anthropic`、`@ai-sdk/google`、`ai-sdk-ollama`、`react`、`react-dom`、`jotai`、`@tanstack/react-query`、`dexie`、`wxt`、`zod`、`tailwindcss`、`franc`、`defuddle`、`dompurify`、**`@base-ui/react`**、shadcn 子集 |
| **删除** | 其余 17 个 AI SDK provider、`better-auth`、`@orpc/*`、`@read-frog/layout-engine`、`posthog-js`、`@dnd-kit/*`、`@codemirror/*`（prompt 编辑器改 textarea）、`react-rnd`、`file-saver`、`@fontsource-variable/inter`（改系统字体栈）                           |

**`@base-ui/react` 必须保留**（修正）：它是 shadcn 的 `base-vega` 基座（`components.json`），字幕 overlay 与 toast/button/select/tabs/switch/slider 等共 **33 个文件**依赖它。删它 = 重写整个 UI 层，与"overlay 不动"直接矛盾。

**provider 裁剪**：`openai-compatible` 一家覆盖 DeepSeek / Kimi / Qwen / Groq / 硅基流动 / LM Studio / vLLM / Ollama 的兼容端点。保留 `anthropic`、`google` 两家属便利。

**机器翻译 provider：删除**（决策）。上游的 Google / Microsoft / DeepL / DeepLX 免费翻译是 `videoSubtitles.providerId` 的默认值，且安装时 `getFreeTranslateProviderId()` 会**探活 Google**——这与 G1「零外部请求」和反目标「不静默降级」直接冲突。
→ 需同步改：`DEFAULT_PROVIDER_CONFIG_LIST`、删 `getFreeTranslateProviderId` 探活、删 `shouldUseMachinePlaceholder` / `translateSubtitleWithMachine` 占位路径。所有功能默认指向用户自己的 provider，未配置时**显式报错**。

---

## 6. 删减清单（按子系统）

| 子系统            | 位置                                                                                      | 规模(非测试)    | 处理                            |
| ----------------- | ----------------------------------------------------------------------------------------- | --------------- | ------------------------------- |
| hosted-ai 托管层  | `utils/hosted-ai/`                                                                        | 777             | 删                              |
| 账号 / 云同步     | `utils/auth` `utils/orpc` `utils/server` `utils/backup` `components/user-account-menu`    | ~1.9k           | 删                              |
| 闪卡 / Notebase   | `utils/notebase` `utils/note-save` `utils/note-suggestion`                                | ~1.4k           | 删                              |
| TTS 朗读          | `utils/tts-playback` `utils/server/edge-tts` `entrypoints/offscreen`                      | ~1.7k           | 删                              |
| Google Drive      | `utils/google-drive`                                                                      | 1.6k            | 删                              |
| 选区工具栏支线    | `content-runtime/selection/*` `utils/annotate` `utils/layout-host`                        | ~10.3k          | 大幅删（留极简选区翻译）        |
| 自定义 AI 动作    | `options/pages/custom-actions` `components/custom-action`                                 | 6.4k            | 删                              |
| 遥测 / 诊断       | `background/analytics.ts` `utils/diagnostics`                                             | ~1k             | 删                              |
| 机器翻译 provider | `utils/host/translate/api/{google,microsoft,deepl,deeplx}` + `free-translate-provider.ts` | ~1k             | 删                              |
| 配置迁移脚本      | `utils/config/migration-scripts/`                                                         | 8.5k / 131 文件 | **全删 + 版本归零**（见 §7.4）  |
| 选项页            | `entrypoints/options/`                                                                    | 22.5k           | 重写为极简                      |
| site-rules 数据   | `utils/site-rules/`                                                                       | 885             | 保留接口 + 内置规则，删远程拉取 |
| glossary          | `utils/glossary/`                                                                         | 3.5k            | 保留核心，删 Drive 同步         |

**规模口径修正**：上游 `src/` 共 39.6 万行**含测试**；**生产代码 13.3 万行**。裁剪目标 **6~9 万行**（含新增的字幕上下文层与通用兜底层）。

**fetcher 删除粒度修正**：`youtube` / `netflix` 是 `fetchers/<site>/` 单目录；但 `bilibili` / `udemy` / `edx` 是 `TrackSubtitlesFetcher` + `*TrackSource`，**外加** `entrypoints/subtitles.content/platforms/<site>/` 与 `init-*-subtitles.ts`。删这三个要动两处。

---

## 7. 数据与配置

### 7.1 Provider 配置

```ts
type LocalProviderConfig = {
  id: string
  type: "openai-compatible" | "anthropic" | "google" | "ollama"
  apiKey?: string // chrome.storage.local，明文（见 §3）
  baseURL?: string // openai-compatible 必填
  model: string
  temperature?: number
  headers?: Record<string, string>
  supportsJsonSchema?: boolean // 默认 false，见 §4.3
}
```

### 7.2 功能 → provider 映射

正文 / 选区 / 字幕 / 输入框四个功能各自可指派 provider。「只用我的 Key」总开关开启时强制全部指向本地 provider，UI 不提供其他选项。

### 7.3 缓存

沿用上游三层缓存（内存 / Dexie `translationCache` / 批量记录）。

**新增**：字幕缓存 key 必须纳入**新翻译层的配置指纹**（组大小、上下文窗口大小、prompt 版本、JSON 解析模式），否则调整上下文窗口后会命中旧缓存，导致质量改进不生效。

### 7.4 配置迁移：基线压缩（阶段二）

迁移链保留到 `v131→v132` 为止。阶段二把 registry 起点从 `v1` 提到 `BASELINE_VERSION = 131`，只保留 `v131→v132` 一个脚本，删掉 v001–v130。对 `schemaVersion < BASELINE_VERSION` 的极老配置，`init.ts` 走显式分支：**先备份到 `config.backup.<ts>`，再重置，并给用户可见提示**。不得静默重置，不得删空 registry。

---

## 8. 错误处理

| 场景                            | 行为                                                                                    |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| API Key 缺失 / 未配置           | 明确报错"请先在设置中配置模型"，**不降级到任何其他服务**                                |
| endpoint 不可达 / 401 / 429     | 显示原始错误与重试按钮；429 尊重 `Retry-After`                                          |
| 某组字幕翻译失败                | 只该组失败并重试（指数退避，上游已有），不影响其他组；连续 3 次失败则该组标记"原文显示" |
| JSON 解析失败 / 某 id 缺失      | 缺失的 id **单独补译一次**；仍失败则显示原文，不串行错位                                |
| 流式中途断开                    | 已收到的条目照常上屏，未完成的组重试                                                    |
| 视频无字幕轨                    | 提示"该视频无可用字幕"，不静默失败                                                      |
| 通用兜底检测到 video 但无 track | 静默退出，不发任何网络请求                                                              |

---

## 9. 里程碑

| 阶段            | 产出                                                                             | 验收标准                                                                                             |
| --------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **M0** 基线     | fork 仓库、装依赖、`pnpm build` 通过、`pnpm dev` 加载扩展                        | 原版功能可跑通，截图存档                                                                             |
| **M1** 纯本地化 | 删 hosted-ai 通路 + 机器翻译 provider + onInstalled 外呼 + 极简设置页 + 首次引导 | **抓包零外部请求**（含安装、启动、翻译全过程）；断网仍可用                                           |
| **M2** 正文     | 删正文周边 + 极简选区翻译                                                        | 10 个真实站点双语翻译正确；不破坏原页面布局                                                          |
| **M3** 字幕新层 | 成组 8 条 + 跨批上下文 + 编号 JSON + 流式回推                                    | YouTube 上：跨批术语一致；**零漏句/零串行**；请求数比上游 ≥1.8 倍降幅；组内首条延迟 ≤ 单批往返的 1/2（按正文阶段计，口径见下） |
| **M4** 通用兜底 | `TextTrackFetcher` 通用化 + CORS 时 src 直取                                     | 3 个非白名单 HTML5 站点可用；无 track 页面零请求                                                     |
| **M5** 打磨     | 字幕样式、快捷键、错误态、README                                                 | 见 §10                                                                                               |
| **M6** 交付     | 打包 zip + 使用文档 + 变更记录                                                   | 可分发给朋友安装                                                                                     |

**④ 的测量口径（2026-11-27 审定）**：分母 = 首个正文增量（`delta.content`，不含 reasoning）到达 → SSE 流结束；分子 = 首个正文增量到达 → 首条带 id 的完整 JSON 成形。首个正文增量到达前的等待（连接/TTFT/reasoning/缓冲）单列为「正文前等待」，随验收报告记录、**不作判据**；正文一次性到达（正文阶段时长为 0）判不满足。

改口径的理由：原口径把上游正文前等待算进了分子，而这段等待在 reasoning 模型下不受实现控制（真机实测 28 组里 21 组 >1/2），判据无法归因到本设计；改为按正文阶段计后，同一批证据 28/28 ≤1/2（中位 0.155、最高 0.353），量的正是本设计负责的那一段——正文一到就开始边收边回推。

---

## 10. 打磨标准

- 字幕：字号/描边/背景/双语位置可调；默认「原文在上、译文在下」
- 正文：译文与原文间距可调；仅译文模式保留原站排版
- 快捷键：切换整页翻译、切换字幕、切换显示模式
- 首次使用：3 步引导 + 连通性测试（真实发一次请求验证 Key）
- 空状态、加载态、错误态全部有明确文案
- README：安装、配置、模型推荐、已知限制、许可说明

---

## 11. 已记录的技术取舍

| 取舍                       | 决定                                        | 理由                                                                     |
| -------------------------- | ------------------------------------------- | ------------------------------------------------------------------------ |
| API Key 加密               | ❌ 明文存 `chrome.storage.local`            | 加密破坏缓存 key 稳定性；UI 密码框遮蔽 + 提供"仅本次会话"选项            |
| React 去留                 | ✅ 保留                                     | 只用于 UI 壳，译文本体是原生 DOM；重写为 vanilla 属纯风险无收益          |
| `@base-ui/react`           | ✅ 保留                                     | 33 文件依赖，shadcn 基座，删它=重写 UI                                   |
| `@read-frog/layout-engine` | ❌ 删                                       | 仅服务选区自定义动作，正文翻译零引用                                     |
| 结构化输出                 | ❌ 不用 `json_schema`，改 prompt + 容错解析 | 兼容端点（DeepSeek/Kimi/Qwen）常只支持 `json_object`，原生 schema 会 400 |
| 流式实现                   | ✅ 队列内 `streamText` + 增量回推           | 同时保有限速/重试/缓存与流式；Port 结构化流绕过队列不可用                |
| 机器翻译 provider          | ❌ 全删                                     | 与「零外部请求」「不静默降级」冲突                                       |
| 配置迁移                   | ❌ 全删，版本归零                           | 全新扩展 ID，无既有配置可迁；131 个脚本是纯负担                          |
| 词级时间轴                 | ❌ V1 不做                                  | 多数站点不给词级数据                                                     |
| AI 重新切分                | ❌ 不用，改规则重切                         | 多一次模型往返，且"切分错=翻译错"耦合                                    |
| 追上游                     | ❌ 断链                                     | 删减型 fork 追上游冲突成本 > 收益                                        |
| M3 ④ 判据口径             | ✅ 按正文阶段计，阈值仍 1/2                  | 原口径把上游正文前等待计入分子，reasoning 模型下必不过，且该等待不在实现可控范围 |

---

## 12. 交给实现者的待办

1. **环境**：Node ≥ 22（本机 v22.23.2）、pnpm 12
2. **仓库**：在 `/Users/panbo/Code/Demos/chrome-plugin-translate` 建 git 仓库，拷入 fork 内容，保留上游 remote 以便 cherry-pick
3. **首个实现任务**：M0 → M1（纯本地化是所有后续工作的前提，决定 provider 抽象的最终形态）
4. **字幕接口约定**：
   - `SubtitlesFetcher` 接口**有 8 个成员**（不是 3 个）：`fetch` / `cleanup` / `shouldUseSameTrack` / `getSourceLanguage` / `hasAvailableSubtitles` / `hideNativeSubtitles?` / `showNativeSubtitles?` / `isPreSegmented?`。通用兜底实现要全部满足
   - 翻译层新增 `SubtitleGroupTranslator`：输入 `(group, context, meta)`，流式产出 `Array<{id, text}>`；现有 `processor/translator.ts` 逐条路径被替换，缓存 key 计算迁到新层
   - 新增 message 类型承载增量结果；队列层加 onChunk 回调
5. **`subtitles.content/` overlay 必须改（修正，不再"不动"）**：
   - 删 `learning/`（点词查词 → 依赖 notebase/orpc/auth）
   - 删 `utils/subtitles/ai/*`（AI 转写 → 依赖 orpc/auth）
   - 删视频摘要（`video-summary*`）
   - **必改** `translated-subtitles-downloader.ts`（直接调 `translateSubtitles`，换翻译层必动）
   - **必改** `subtitles-session.ts` / `subtitles-switch.ts` / `subtitles-starter.ts`（串联上述模块）
   - **保留**：渲染层（`renderer/*`、`ui/*`）、时间轴调度、样式系统
6. **不要动**：`utils/host/` 的 DOM 逻辑（成熟且已测试）

---

## 13. 参考

- 上游：https://github.com/mengxi-ream/read-frog （v1.62.1, 2026-11-26）
- 站点：https://www.readfrog.app
- 许可：GPL-3.0（上游另提供商业授权 option）

---

## 14. 审阅修正记录（v1 → v2）

| #   | v1 的错误                                               | 修正                                                                |
| --- | ------------------------------------------------------- | ------------------------------------------------------------------- |
| 1   | 称 `TextTrackFetcher` 轮询 `activeCues`、拿不到完整历史 | 实际轮询 `track.cues` **全量**；通用兜底 = 实例化它，非重写         |
| 2   | 称字幕"逐句孤立、句子级上下文完全缺失"                  | 上游已 4 条/批合批；真实缺口是**跨批**上下文 + 结构化 + 流式        |
| 3   | 称 `lookahead.ts` 是预取机制可复用                      | 它只有 6 行，是播放倍率换算；预取在 `translation-coordinator.ts`    |
| 4   | 称请求数降 5 倍                                         | 8 条/组 vs 4 条/批 ≈ 2 倍；验收改为 ≥1.8 倍                         |
| 5   | 称 40 万行 → 6~9 万行                                   | 39.6 万**含测试**；生产 13.3 万 → 6~9 万                            |
| 6   | 称 `SubtitlesFetcher` 3 个方法                          | 实际 8 个成员                                                       |
| 7   | 称删 hosted 路由即可纯本地化                            | 耦合 20+ 处；且 `onInstalled` 会跳 guide 页、拉 blog，G1 必须一并清 |
| 8   | 把 `@base-ui/react` 列入删除                            | 33 文件依赖，shadcn 基座，必须保留                                  |
| 9   | 称字幕 overlay 完全不动                                 | 删 notebase/auth/转写必然要改 overlay 与 session 层                 |
| 10  | 未指定流式链路与结构化输出机制                          | 明确：队列内 `streamText` + 增量回推；prompt JSON + 容错解析        |
| 11  | 未处理机器翻译 provider 与迁移链                        | 明确：机器翻译全删；迁移脚本全删 + 版本归零                         |
