# PR 评审关卡 —— 本地化翻译插件

评审人：PR 评审 bot。基座：`mengxi-ream/read-frog` v1.62.1（GPL-3.0），上游 HEAD `faebc639`。
适用分支：`hibernate-pano/translate-m1-strip`（M1 纯本地化）及后续各阶段。评审 diff 口径 = `faebc639..<head>`。

**主人已定的口径（2026-11-26）**：
- 路线 = **裁剪上游**（fork Read Frog 瘦身），不从零重写
- V1 字幕覆盖 = **YouTube + 通用 HTML5 `<track>`**；B站 / Netflix / X 不进 V1 验收
- 发布形态 = **先只自用**：不建公开仓库、不 push 远端，代码层面不写死任何托管服务依赖

每条关卡都要求在 PR 描述或 commit message 里给**证据**（命令原文 + 输出，或 file:line），不接受"应该没问题"。

## 机器可判定的部分：`scripts/check-fork-gates.sh`

```bash
bash scripts/check-fork-gates.sh            # 在当前仓库跑
bash scripts/check-fork-gates.sh <仓库路径>  # 在别的 worktree 跑
```

退出码 0 = 没有 FAIL；1 = 有 FAIL。输出 `PASS / FAIL / INCONCLUSIVE` 三态，**INCONCLUSIVE 不是通过**。

它自动查：G0.2 type-check、G0.7 测试基线、G2.1 apiKey 是否仍在缓存 key、G2.6 默认配置是否仍引用 hosted provider、G4.1 清空托管 env 后能否构建、G4.2 产物里的托管域名、G4.3 产物权限、G4.4 十二个外联点是否归零、G4.6 迁移链是否合法、G1.5 核心资产（fetcher / interceptor / loader）是否还在。

**它查不了的（必须人工过 diff）**：G0.1 版本约束、G0.6 配置 schema 语义、G1.1 引用完整性、G1.4 commit 粒度、G1.6 先关后删、G2.2/G2.3 错误可见性、G2.4 结构化输出是否走 SDK、G2.5 缓存指纹、G3.1~G3.8 字幕翻译层全部、G5.x 发布口径。

⚠️ **脚本自身的设计原则**（已踩过的坑，改动时别退回去）：
- **路径还在就不能判 PASS**。早期版本对"目录还在但正则没命中"给 PASS，把 `guide.content` / `partner-bridge.content` 误报成"已清理"——它们没被删，只是托管域名通过常量间接引用。现在这种情况一律 INCONCLUSIVE。
- **G2.1 不能靠"函数体里有没有 apiKey 字样"判断**。`apiKey` 是 `ref.config` 的字段，被 `JSON.stringify` 整体序列化，函数体里根本不出现这个字符串。正确判据是：出现 `omit`/`delete`/`apiKey` 处理 → PASS（仍需人工确认只剔密钥），仍是 `JSON.stringify(ref.config)` → FAIL。
- **`grep` 读测试日志要加 `-a`**：vitest 输出含终端控制字符，不加 `-a` 会被当成二进制文件，摘不到 `Tests ...` 那行。

---

## G0 通用（每个 PR 都查）

| # | 关卡 | 判据 |
|---|---|---|
| 0.1 | 不改上游版本约束 | `package.json` / `pnpm-lock.yaml` 的版本字段与上游一致 |
| 0.2 | 类型干净 | `pnpm type-check` 通过，无悬空引用（上游用 `oxlint --type-aware --type-check`） |
| 0.3 | 构建过 | `pnpm build` 通过 |
| 0.4 | 不留密钥 | 仓库与产物里没有真实 API key；不提交 `.env` |
| 0.5 | 字幕抓取不被误伤 | `src/utils/subtitles/fetchers/` 与 `src/utils/host/` 的 DOM 逻辑无改动（除非 PR 就是改它们） |
| 0.6 | 配置 schema 不退化 | 删改配置结构时，要么保留迁移路径，要么显式重置版本（见 G4） |
| 0.7 | **基线数字** | 测试基线（2026-11-26，M0 实测）：`SKIP_FREE_API=true pnpm test` → **5878 passed / 1 failed / 10 skipped**（527 个测试文件，48s）。那个 1 failed 是 macOS `.DS_Store` 被 `src/utils/logging/__tests__/entrypoint-setup.test.ts:42-44` 当成 entrypoint 读成乱码（`isEntrypoint()` 判据 `name.includes(".") && !name.endsWith(".content")`），**移走 `.DS_Store` 即 14/14 全过**——它不是代码 bug，不算回归。裁剪阶段建议顺手把 `.DS_Store` 排除写进该测试或加 `describe.skipIf`。 |
| 0.8 | 别把测试数下降当回归 | 删入口点会连带删掉其目录内的测试（`entrypoints/*/__tests__/`），绿测试数下降是预期行为。PR 里必须列出**减少了哪些文件、多少个**，与"弄坏了"区分开。 |

---

## G1 删代码类改动（裁剪、剥离）

| # | 关卡 | 判据 |
|---|---|---|
| 1.1 | 无人引用 | 给出 grep 证据：被删符号/模块在全仓（含 `src/`、`scripts/`、`wxt.config.ts`）无残留引用 |
| 1.2 | 入口连带处理 | 删 `src/entrypoints/*` 时同步处理 `wxt.config.ts` 的入口声明、权限、web_accessible_resources |
| 1.3 | 测试基线 | 对照 G0.7 的基线：`SKIP_FREE_API=true pnpm test` 通过数不减少；若因删功能而减少，列出减少的文件与数量 |
| 1.4 | 提交粒度 | 按子系统拆分 commit，每个 commit 单独通过 `pnpm type-check` |
| 1.5 | **不删站点适配器** | 本阶段**不得**删除 `src/utils/subtitles/fetchers/` 下的站点适配器（youtube / bilibili / netflix / text-track / udemy / edx）。它们是上游代码、删除收益低，却会让日后 cherry-pick 上游 fetcher 修复时，与已裁剪的 provider 管线 / 队列 / 提示词全面冲突。**"删站点适配器"与"断链"必须拆成两个 PR**，且断链 PR 只能在同步策略定下来之后做。<br>⚠️ **术语对齐**（M1 已澄清）：本项目里有两个"断链"，别混——<br>· **运行时断链** = 断开与官方服务的联网（readfrog.app / posthog / hosted-ai / rules.readfrog / featurebase 等）→ **M1 就做**，见 G4.4。<br>· **git 断链** = 与上游仓库断开关系（不再 pull upstream）→ **M1 不做**，留到阶段二与同步策略（跟哪些补丁、怎么跟、多久跟）一起决定。M1 期间 `upstream` remote 保持可 fetch，README 写明「上游仍可 fetch，本 fork 暂不同步」。 |
| 1.6 | 先关后删 | 砍功能优先用 feature flag / 配置关掉（能一行回滚），物理删除放后续独立 PR。删了才发现要用，比没删成本高 |
| 1.7 | 入口点删除的分级 | ⚠️ **判据不是"有没有跨入口 import"**——那只是 M0 的静态 import 图，**不代表运行时装配**。删任何入口点前必须确认"它在运行时被谁依赖"。<br>⚠️ **归属口径以主人的设计文档 `docs/superpowers/specs/2026-11-26-frog-lite-design.md` §5.1 为准**（它才是本项目的权威 spec），下面与它一致：<br>**保留**：`background/`、`content-runtime/`、`loader.content.ts`、`popup/`（重写为极简 + 三步首次引导）、`options/`（重写为极简）、`sidepanel/`（**设计文档 §5.1 标删除**——上游是空壳）、`interceptor.content/`（**注入 YouTube player API**，`inject-player-api.ts` 在 MAIN world 匹配 `*://*.youtube.com/*`，是 YouTube 字幕抓取的前置——**V1 验收范围正是 YouTube**）、`subtitles.content/` + `subtitles-loader.content.ts`（字幕 overlay）、`translation-hub/`（渲染翻译结果）、`input-injector.content/`（输入框翻译，§7.2 四个功能之一）。<br>**删除**：`guide.content/`、`ebook-section.content/`、`partner-bridge.content/`、`offscreen/`（TTS 专用；若改作字幕流式容器则保留并给 G3.3 证据）、`sidepanel/`（若设计文档最终改判保留需说明）。<br>**保留但未验收**：`bilibili-interceptor.content/`、`netflix-interceptor.content/`（连同 `src/utils/subtitles/fetchers/` 下的全部站点适配器，见 G1.5）。<br>**需先给运行时消费者证据才能定**：`iframe-selection-trigger.content.ts`（设计文档未点名）。<br>另：删扩展页要同步 `logging/__tests__/entrypoint-setup.test.ts:11` 的 `EXTENSION_PAGES` 列表；删 `subtitles.content/` 必须连带改 `utils/content-runtime/parts.ts:5` 的 `CONTENT_RUNTIME_PARTS`、`loader.ts:48-52` 的 `isSwitchedOff`、`background/subtitles-translation.ts`、`utils/subtitles/**`、config 的 `videoSubtitles` 字段 |

---

## G2 provider / API 层改动（最易出错）

| # | 关卡 | 判据 |
|---|---|---|
| 2.1 | **API key 不进缓存 key** | `getProviderCacheIdentity`（`src/utils/providers/provider-ref.ts:151`）当前对 local provider 直接 `JSON.stringify(ref.config)`，而 `apiKey` 在 `LLMProviderConfig` 里（`src/types/config/provider/schemas.ts:59`）。**必须把 `apiKey` 剔除**（只留 provider / baseURL / model / temperature / 推理档位等影响请求的字段）。判据：改动后同一 provider 换 key，缓存仍命中（给测试或手工验证步骤）；且缓存 key 不再随 key 变化。 |
| 2.2 | 不静默降级 | 缺 key / endpoint 不可达 / 401 / 429 → 显式报错，**不得**悄悄切到别的服务或降级成机器翻译（机器翻译占位仅限字幕"尚未返回"这一既有语义） |
| 2.3 | 错误可见 | 429 尊重 `Retry-After`；其余错误展示原始信息 + 重试入口 |
| 2.4 | 新 provider 只用 SDK | 结构化输出必须走 `generateObject` / `streamObject`（上游全仓 0 处用过），**不接受**"提示词里要求输出 JSON" |
| 2.5 | 缓存指纹含新配置 | 字幕缓存 key 必须纳入新翻译层配置指纹（组大小 / 上下文窗口大小 / prompt 版本），否则调完上下文仍命中旧缓存，质量改进看不出来 |
| 2.6 | **默认配置必须自洽（blocker）** | 删掉 hosted provider（或 free MT 端点）后，**默认配置里不得残留指向已删 provider 的引用**。`buildFreshDefaultConfig()`（`src/utils/constants/config.ts:379+`）把 `DEFAULT_BUILT_IN_AI_PROVIDER_ID`（= `read-frog-ai:claude-haiku-5-5`）硬编码进 **7 处**：pageTranslation / inputTranslation / videoSubtitles / selectionToolbar.features.translate / builtInActions.dictionary / .sentenceAnalysis / .improveWriting；`DEFAULT_CONFIG` 另有 `MICROSOFT_TRANSLATE_PROVIDER_ID` 的 4 处（`config.ts:179/241/297/314`）与 `DEFAULT_BUILT_IN_AI_PROVIDER_ID` 的 3 处（`:257/262/267`）。<br>**为什么是 blocker**：顶层 `.superRefine`（`config.ts:239-260`）逐个功能校验"指派的 providerId 必须存在、enabled 且能力兼容"；`doesProviderSupportsCapability`（`providers/provider-registry.ts:224-232`）在 providersConfig 里找不到时只认 `isSystemProviderId(providerId)`——hosted 删掉后 `read-frog-ai:*` 一律判 false ⇒ `safeParse` 失败 ⇒ `utils/config/init.ts:71-80` 回落 `buildFreshDefaultConfig()`（**同一个非法配置**）⇒ 每次启动都 "Config is invalid, using default config"，**用户配好的 baseURL / key / 术语表存不住，每次保存后下次启动被清空**——静默失败，只有一条 warn 日志。<br>⚠️ **空字符串不是合法默认值**：providerId 为 `""` 同样走 `isSystemProviderId("")` → false → 判非法。所以必须指向一个**存在且 enabled** 的本地 provider（如默认的 openai-compatible 那个），不能留空。<br>**必加单测断言**：`configSchema.safeParse(buildFreshDefaultConfig()).success === true`。这比任何迁移 fixture 都更能守住核心用途。<br>⚠️ **别只改 4 个主功能**：selectionToolbar 的 3 个 builtInActions 引用、以及 free MT 端点被删后 `MICROSOFT_TRANSLATE_PROVIDER_ID` 的 4 处，同样会失效。 |

---

## G3 字幕翻译层（V1 核心竞争力）

| # | 关卡 | 判据 |
|---|---|---|
| 3.1 | id 集合校验 | 模型返回的 id 集合必须与请求集合**完全相等**；缺哪条就只重试哪条，不得让该 cue 永久停在机器翻译占位 |
| 3.2 | 流式可解析 | 若用流式，必须能在**流式增量**下解析出已完成条目（不能等整段 JSON 到齐才渲染）；不接受依赖提示词约束的裸 JSON |
| 3.3 | 流式发起方明确 | MV3 service worker 空闲 30s 会被杀。给出流式请求由谁发起的说明（background SW / content script / offscreen document），以及 SW 被杀时的重试路径。offscreen 入口目前只服务 edge-TTS，但它是长连接的自然容器——若删它，需给出替代方案 |
| 3.4 | 分组不破坏时间轴 | 成组翻译后，译文必须回到正确的 cue 下；给出映射校验（请求 id ↔ 返回 id ↔ cue 索引） |
| 3.5 | 上下文不误译 | 上一组尾部作为只读上下文送入时，必须验证模型没有把上下文行也翻译并输出（否则会出现重复字幕） |
| 3.6 | 术语表生效 | `glossary` 命中的术语在字幕里被正确采用（该功能保留，是质量的一部分） |
| 3.7 | **V1 验收范围** | 主人已定：V1 字幕只验收 **YouTube + 通用 HTML5 `<track>`**。B站 / Netflix / X 的适配器**保留但未验收**——README 里必须标注"未验收"，文档与界面上不得宣称支持这三个站点 |
| 3.8 | **字幕占位路径不能跟着 free MT 一起死** | `src/entrypoints/background/subtitles-translation.ts:124-131` 的机器翻译占位**硬编码** `DEFAULT_PROVIDER_CONFIG["microsoft-translate"]`。若 M1 删掉 free MT 端点（google/microsoft/deepl/deeplx），这一行要么编译不过、要么仍在打微软的翻译接口。<br>**推荐做法（与"只走用户自己的 endpoint"一致）**：把占位改成**直接显示原文**，不做机器翻译——占位期间本来就是临时代码，而且机器译文会被 AI 译文替换，用户看到的是闪烁的劣质译文；若保留占位翻译则必须保留至少一个 free MT provider，并在 README 写明它会发到第三方。<br>要么改占位、要么保留 provider，**不能是"删了以后这条路径静默失效"**——字幕在 AI 返回前没有内容，是能被用户直接看见的故障。 |

---

## G4 纯本地化（M1）

| # | 关卡 | 判据 |
|---|---|---|
| 4.1 | **无 .env 可构建** | 删除 `.env` / `.env.production` 后 `pnpm build` + `pnpm zip` 成功。（M0 实测：生产构建要求 `WXT_GOOGLE_CLIENT_ID` / `WXT_POSTHOG_HOST` / `WXT_POSTHOG_API_KEY`，缺失时报错在 `src/env/index.ts:11` 与 `wxt.config.ts:213`；上游 CI 用的 `WXT_SKIP_ENV_VALIDATION=true` 可绕过且零源码改动。**但绕过只是止血**——M1 删掉 Google Drive 与 posthog 后，这三个 env 需求应降到 0，那时 `WXT_SKIP_ENV_VALIDATION` 这个开关本身也该退休。） |
| 4.2 | 产物零托管痕迹 | 产物 zip 内检索不到 `readfrog.app` / `posthog` / `api.readfrog` / `rules.readfrog` / `feedback.readfrog` / `.i.posthog.com` |
| 4.3 | 权限收敛 | 产物 `manifest.json` 的 permissions 不含 `cookies`、`identity`（基线 11 项：storage / unlimitedStorage / tabs / alarms / cookies / contextMenus / identity / scripting / webNavigation / offscreen / sidePanel）。`identity` 只被 Google Drive 用（`src/utils/google-drive/auth.ts:9` 是 `WXT_GOOGLE_CLIENT_ID` 的**唯一**消费者）；`cookies` 只被 `background/proxy-fetch.ts:53-54` 与 `background/notebase-pending-save.ts:759-760` 用（session cookie 监听）。`unlimitedStorage` **保留**——上游注释说明它是为了用户手打的 glossary 不被浏览器清掉 |
| 4.4 | 外联点清单 | 以下 10 处逐个给出处理前后的 file:line：<br>1 `src/env/shared.ts:3-8`（4 个 readfrog.app 默认值）<br>2 `src/env/shared.ts:129`（WXT_GOOGLE_CLIENT_ID）<br>3 `src/env/shared.ts:130-131`（posthog host/key）<br>4 `src/entrypoints/background/analytics.ts`（posthog 遥测）<br>5 `src/entrypoints/background/site-rules-update.ts:23,42,92`（每 6 小时拉 rules.readfrog.app，已核实 `SITE_RULES_UPDATE_INTERVAL_MINUTES = 6 * 60`）<br>6 `src/utils/blog.ts:149`（readfrog.app/api/blog/latest）<br>7 `src/utils/featurebase.ts:3`（feedback.readfrog.app）<br>8 `src/utils/auth/`（`host-permission.ts:13` 读 readfrog.app session cookie）<br>9 `src/utils/hosted-ai/` `src/utils/orpc/`（托管 AI 通路；`utils/orpc/client.ts:12` 与 `background-client.ts:9` → `${env.WXT_API_URL}${ORPC_PREFIX}` 即 api.readfrog.app；`utils/auth/auth-client.ts:42` 与 `background-auth-client.ts:8` → better-auth baseURL）<br>10 `src/entrypoints/ebook-section.content.ts` `guide.content/` `partner-bridge.content/`（只对 readfrog.app 官方站与 ifapi/jalapeno-cloud 合作方站生效）<br>**补充**：`src/utils/google-drive/`（7 个文件）是 `WXT_GOOGLE_CLIENT_ID` 与 `identity` 权限的唯一来源，删它才能同时满足 4.1 与 4.3 |
| 4.5 | 不误伤 site-rules | 只删远程拉取的定时器与 fetch；**保留**内置规则与 `effective.ts` / `resolve.ts` 接口（正文过滤有多个调用点依赖：`utils/host/dom/filter.ts:148`、`translate/dom/translation-insertion.ts:165`、`filter-small-paragraph.ts:21`、`node-manipulation.ts:37`） |
| 4.6 | **迁移脚本必须成对改** | `src/utils/config/migration-scripts/` 共 131 个文件（620 KB / 8501 行，且因 `import.meta.glob` 是 `eager: true` 全部打进 background.js）。M1 采**追加式**：保留 v001→v131 全链，新增 `v131-to-v132.ts`，`CONFIG_SCHEMA_VERSION` 改 **132**（`src/utils/constants/config.ts:81`）；物理删除放阶段二。<br>**为什么追加式可接受**：只要不删脚本，链就完整，`import.meta.glob` 永远非空，结构性避开 `buildMigrationRegistry` 在模块顶层抛错（`utils/config/migration.ts:96`）→ 构建成功但扩展一启动就炸（CI 只 build 不 run，抓不到）。<br>**删脚本时的硬约束**（阶段二用）：registry 非空 / 文件名必须 `vN-to-vN+1` / 链首必须 v1 / 链尾必须 == `CONFIG_SCHEMA_VERSION`（`migration.ts:39-81`），且版本号**不能设成 1**。只删脚本不改版本号 → registry 空 → 启动即崩。<br>**`CONFIG_STORAGE_KEY` 不换**（已定）：fork 以未打包方式从固定路径加载 → 扩展 ID 固定 → `chrome.storage.local` 跨重建保留；换 key 会导致每次重建/换 ID 都要重配模型与术语表。安全性无问题：上游商店版与本 fork 扩展 ID 不同、存储互不相通，读到的只有本 fork 自己写过的配置。<br>⚠️ **由此得出的两条硬事实**：① 迁移链的**唯一验证途径是单元测试**（`migration.test.ts` / `init.test.ts` + fixture + 幂等断言）；② **`v131→v132` 在真实运行时永远不会执行**——首次启动无存储配置 → `utils/config/init.ts:41-48` 直接 `buildFreshDefaultConfig()` 且 `currentVersion = CONFIG_SCHEMA_VERSION`，**完全跳过迁移**；之后本 fork 自己写的配置 schemaVersion 就是 132，`while (currentVersion < CONFIG_SCHEMA_VERSION)` 一次都不进。<br>⇒ **所以"老配置里残留 hosted 引用"这个风险不在迁移里，而在默认配置里**——见 **G2.6**。v132 的正确性对当前用户零影响，但链的合法性仍是 blocker。 |
| 4.7 | 第三方地址不算违规 | 以下属于"用户自配 provider"或"字幕文件 CDN"，保留但要在 PR 里列出来让人确认：`api.openai.com`、`api.deepseek.com`、`generativelanguage.googleapis.com`、`openrouter.ai`、`api.jalapeno-cloud.ai`、`cn.ifapi.org`、`deeplx.vercel.app`、`api.deeplx.com`、`vtt-c.udemycdn.com` |

---

## G5 发布 / 分发

| # | 关卡 | 判据 |
|---|---|---|
| 5.1 | 只自用 | 当前决定：先只自用。**不建公开 GitHub 仓库、不 push 到远端**。改动只落在本地分支 |
| 5.2 | LICENSE 声明 | 仓库内保留 GPL-3.0 与上游署名（`LICENSE` + README 里说明基座与改动）。README 由 hygiene worker 重写为 fork 自己的 README，上游原文另存 `README.upstream.md`；末尾「V1 验收范围」小节归 M1 worker，两边手工合并。fork 文档里还要有「上游工作流 → 本 fork 处置与理由」清单（哪些上游 `.github/workflows/` 删了、为什么） |
| 5.3 | 未来发布的前置 | 若将来要发布：GPL-3.0 要求公开源码；闭源商用需向上游购买商业授权（上游给美团那份免费闭源授权只覆盖到 v1.21.3，本项目基于 v1.62.1，不适用） |
| 5.4 | **V1 口径** | 主人已定：路线 = **裁剪上游**；V1 字幕覆盖 = **YouTube + 通用 HTML5 `<track>`**。实现、README、验收清单都按这个口径，不得按上游的全量能力宣称 |

---

## 判定口径

- **必须改**（blocker）：G0.1~G0.4、G0.7、G1.1~G1.3、G1.5~G1.7、G2.1、G2.2、G2.6、G3.7、G3.8、G4.1~G4.4、G4.6
- **必须澄清**（需回复才能过）：G3.3、G3.5、G5.x
- **建议**：其余

---

## 基线来源

M0 构建验证报告（2026-11-26）：`/Users/panbo/Library/Application Support/orca/chat-scratch/a495e5549f5be63828969187a62908f2/M0-buildability-report.md`
构建产物：`.output/read-frogextension-1.62.1-chrome.zip`（5.69 MB / 233 文件，`unzip -t` 通过）
工具链：pnpm 12.21.0 按 `devEngines.runtime` 自动拉起 **Node 26.13.1**（本机 shell 是 22.23.2，构建走 26.13.1，**不需要改 package.json / lockfile**）；`pnpm install --frozen-lockfile` 1m25s，`pnpm build` 4s，`pnpm zip` ~5s，`pnpm test` 48s。
⚠️ 上游 `SOURCE_CODE_REVIEW.md` 已过时（写 Node ^26.7.0 / pnpm 12.3.4，实际 ^26.13.1 / 12.21.0），照它装会拿到不匹配的工具链。
