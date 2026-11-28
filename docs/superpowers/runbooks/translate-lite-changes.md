# 陪读蛙 Lite（Translate）— 相对上游 Read Frog v1.62.1 的变更记录

> 交付 commit：`e60dd7b3df255d5204b92c0ed01789f1b2e6149e`（`feature/m1-strip`，tree `bbde034eb8c7f99050a6d43b7eacf9426b48242d`）
> 上游基线：`mengxi-ream/read-frog` v1.62.1 @ `faebc6393405caef0363df9c233c298d7056ddf1`
> 基线到交付头共 **107 个 commit**（`git rev-list --count faebc639..e60dd7b3`）
> 规模：`git diff --stat faebc639..e60dd7b3` = 1149 files changed, 20 961 insertions(+), 134 597 deletions(-)
>
> 下表的「证据」列只写仓库里查得到的东西（commit / 文件路径 / 文档路径）。
> 查不到对应 commit 的写「未定位」，不编 commit 号。
>
> 文中标注「本次 M6 实测」的取证来自首轮交付（基线 `952f098c`）；其后 `e60dd7b3` 的加固批见下节，
> 新基线自己的解压加载实测见 `translate-lite-delivery.md` §7。

---

## 一览

| 里程碑 | 内容 | 主要 commit |
| --- | --- | --- |
| M1 | 删 hosted-ai / 机器翻译通路，纯本地化 | `d04e68b8` `35f77ab4` `b2304827` `910e0e5a` |
| M2 | 正文：双语 / 划词 / 整页 | `7e2befb2` `211addb6` `c99e3192` `61ae697e` `8d6321ef` |
| M3 | 字幕新层：成组 / 跨批上下文 / 编号 JSON / 流式 | `36c35443` `6c931a82` `08349cdf` `da0377b2` `6ef53e7f` `81f7fc9b` `ac44c7f6` `12526b2c` |
| M4 | 通用 `<track>` 字幕 | `7e8340c0` `0abd58db` `c0ae6695` |
| M5 | 打磨（UI/UX 六步、门禁脚本、配置恢复） | `f508a699`（含 `d75cbf57`）、`405ce780`、`484aa1f8`、`ea5bbba1` |
| 附带 | MAGPIE 本地网关预设 | `e3fa8576` `04dc12a6` `4e272d58` `bcb60001` |
| M6 | 交付前加固：残留清理、品牌文案、渲染净化、代理与日志收紧、依赖卫生 | `5e0b5b19` `ea39d233` `b78fa205` `7dacc041` `7d2c2487` `bf151dcb` |

---

## M1 · 删 hosted-ai / 机器翻译通路，纯本地化

**做了什么**

- 删除所有服务端支持的界面与通路：`hosted-ai`、账号/云同步（`orpc` / `auth` / `server` / `backup`）、
  闪卡（`notebase` / `note-save` / `note-suggestion`）、TTS（`tts-playback` / `offscreen`）、
  Google Drive 同步、自定义 AI 动作、遥测（`analytics`）、`layout-engine` 布局宿主。
- `onInstalled` 的官方 guide 页跳转、blog 拉取、站点规则远程拉取（`rules.readfrog.app`）全部删除。
- 机器翻译 provider（Google / Microsoft / DeepL / DeepLX）全删；
  `videoSubtitles.providerId` 不再默认指向免费翻译，未配置时**显式报错**而不是静默降级。
- 配置迁移链**保留 v1→v132 全部 131 个脚本**（`migration.ts` 用 `import.meta.glob` 全量 eager 加载，`buildMigrationRegistry` 要求链从 v1 到 v132 连续）。链压缩（把起点提到 v131、删除 v001–v130）属设计 §7.4 的**阶段二**，本交付未做。
- provider 收敛为四类：`openai-compatible` / `anthropic` / `google` / `ollama`。
- 站点规则只保留内置规则 + 本地生效逻辑，不联网拉取。

**证据**

| 项 | 证据 |
| --- | --- |
| 删除服务端界面 | commit `d04e68b8` `refactor(hosted)!: remove every server-backed surface` |
| 按本地核心重建入口点 | commit `35f77ab4` `refactor(entrypoints)!: rebuild the extension around the local-only core` |
| provider 收敛为四类 | commit `b2304827` `refactor(config)!: keep four local provider kinds and default to them`；`src/utils/constants/providers.ts`（`PROVIDER_ITEMS` 只有 4 项） |
| 删测试覆盖 | commit `910e0e5a` `test: drop coverage of removed hosted features` |
| 迁移链保留（v1→v132 连续） | `src/utils/config/migration.ts`（`import.meta.glob` + `buildMigrationRegistry`）、`src/utils/config/migration-scripts/v131-to-v132.ts`、`src/utils/constants/config.ts`（`CONFIG_SCHEMA_VERSION = 132`） |
| 实际目录已不存在 | `src/utils/hosted-ai`、`src/utils/orpc`、`src/utils/auth`、`src/utils/server`、`src/utils/notebase`、`src/utils/note-save`、`src/utils/note-suggestion`、`src/utils/tts-playback`、`src/utils/google-drive`、`src/utils/annotate`、`src/utils/layout-host`、`src/entrypoints/offscreen`、`src/entrypoints/sidepanel`、`src/entrypoints/guide.content`、`src/entrypoints/partner-bridge.content`、`src/entrypoints/ebook-section.content`、`src/entrypoints/options/pages/custom-actions` |
| 机器翻译 API 已删除 | `src/utils/host/translate/api/` 下只剩 `ai.ts` / `ai-group.ts` / `index.ts`（`google` `microsoft` `deepl` `deeplx` 目录均不存在） |
| 设计依据 | `docs/superpowers/specs/2026-11-26-frog-lite-design.md` §4.5、§6 |
| 交付报告 | commit `1cba7a33` `docs(fork): record the M1 delivery report and V1 scope` |

**G1 实测（本次 M6 取证）**：装好扩展后依次打开空白页 → 弹窗 → 设置页 → 翻译中心 → `example.com`，
静置约 30 秒，扩展自身产生的外部请求 **0 个**（`example.com` 的请求是测试脚本自己导航产生的）。
证据：交付目录 `evidence/g1-network.json`、`evidence/g1-summary.json`、`evidence/g1-no-egress.log`。

---

## M2 · 正文（双语 / 划词 / 整页）

**做了什么**

- 保留 `utils/host/` 的成熟正文能力：DOM 遍历与段落判定、译文插入（双语 = 源节点后插 wrapper；
  仅译文 = 原地替换 text 并同步 `title` / `alt` / `placeholder` / `aria-label`）、样式注入。
- 选区工具栏大幅收窄为**极简选区翻译**：一个 32px 触发按钮 + 一张译文卡片。
  删掉 custom-action / annotate / speak / note-suggestion / layout-host 支线。
- 划词请求改为把 provider 配置随流式请求一起发出（不再经服务端解析 provider）。
- 修：disabled provider 与「未配置 provider」区分开报错，不再混为一句。
- 修：选区浮层在下方放不下时改在光标上方弹出。

**证据**

| 项 | 证据 |
| --- | --- |
| 极简选区浮层 | commit `7e2befb2` `feat(selection): replace the toolbar with a 32px trigger and one-card popup`；`.changeset/selection-popup.md`；`src/entrypoints/content-runtime/selection/selection-toolbar/trigger.tsx`、`card.tsx` |
| 删死代码与依赖 | commit `93673d42` `chore(selection): drop dead selection code and unused dependencies` |
| provider 随流式请求下发 | commit `c99e3192` `fix(selection): send the provider config with the stream request` |
| disabled ≠ unconfigured | commit `211addb6` `fix(selection): tell a disabled provider apart from an unconfigured one` |
| 浮层翻转 | commit `61ae697e` `fix(selection): open the popup above the cursor when it does not fit below` |
| 正文缺失 provider 显式报错 | commit `771054aa` `fix(page-translation): report a missing provider instead of failing silently` |
| M2 规格 | `docs/superpowers/specs/2026-11-27-selection-popup-spec.md` |
| 合并记录 | commit `8d6321ef` `chore: merge feat/m2-lite into the M1 baseline` |

**本次 M6 实测**：`en.wikipedia.org/wiki/Language` 整页双语翻译，53 个译文节点上屏，
整轮共 20 个请求全部打到 `127.0.0.1:3425`。证据：`evidence/m2-page-translation.png`、
`evidence/translation-summary.json`、`evidence/network.json`。

---

## M3 · 字幕新层：成组翻译、跨批上下文、编号 JSON、流式逐条上屏

**做了什么**

- 每条请求翻译 **一组 8 条 cue**（上游是 4 条/批）：
  `DEFAULT_SUBTITLE_GROUP_SIZE = 8`、`DEFAULT_SUBTITLE_GROUP_MAX_CHARACTERS = 2000`。
- **跨批上下文**：上一组尾部 `SUBTITLE_GROUP_CONTEXT_WINDOW = 2` 条作为只读上下文随本组发送，标注不翻译、不输出。
- **编号 JSON 对齐**：prompt 要求输出 `[{"id":n,"text":"..."}]`，按 id 校验完整性；
  缺失的 id 单独补译一次，仍失败则显示原文，不按位置硬对齐。
  **不使用** AI SDK 原生 `json_schema`（兼容端点常只支持 `json_object`，会 400）。
- **流式逐条上屏**：在队列 task 内部用 `streamText`，每解析出一条完整 object 就回推 content script，
  不等整组完成。
- 修：空源文本的 cue 直接预填，不发给模型。
- 修：整组答案为空视为缺失；空白译文视为缺失而不是显示空行。
- 修：每条 cue 单独的重试刹车（一次答案不回来时按 cue 退避，不拖垮整组）。
- 修：重切后的 cue 不再沿用旧失败计数。
- 缓存 key 纳入新翻译层的配置指纹（组大小、上下文窗口、prompt 版本、解析模式）。

**证据**

| 项 | 证据 |
| --- | --- |
| 成组 + 编号 + 流式 | commit `36c35443` `feat(subtitles)!: translate cues in groups with id-aligned streaming` |
| 组 prompt 契约 | commit `6c931a82` `test(prompts): cover the grouped subtitle prompt contract` |
| 空源 cue 预填 | commit `08349cdf` `fix(subtitles): pre-fill blank-source cues instead of sending them to the model` |
| 空答案视为缺失 | commit `da0377b2` `fix(subtitles): treat a blank group answer as missing, and guard the M1 no-cache rule` |
| 逐条上屏 | commit `6ef53e7f` `fix(subtitles): apply each settled line before the group finishes`；`.changeset/fresh-subtitle-lines.md` |
| 按 cue 重试刹车 | commit `ac44c7f6` `fix(subtitles): brake per cue when an answer never comes back` |
| 重切后清失败计数 | commit `12526b2c` `fix(subtitles): forget a recut cue's failure count` |
| 常量 | `src/utils/constants/subtitles.ts`（`DEFAULT_SUBTITLE_GROUP_SIZE`、`DEFAULT_SUBTITLE_GROUP_MAX_CHARACTERS`、`SUBTITLE_GROUP_CONTEXT_WINDOW`） |
| 实现 | `src/utils/subtitles/processor/group-translator.ts`、`group-batch.ts`、`group-reconcile.ts`、`cache-key.ts`；`src/utils/host/translate/api/ai-group.ts`；`src/types/subtitles-group.ts` |
| 设计依据 | `docs/superpowers/specs/2026-11-26-frog-lite-design.md` §4.3（含 2026-11-27 审定的判据 ④ 口径：按正文阶段计） |
| 判据口径修订 | commit `952f098c` `docs(frog-lite): M3 判据 ④ 改按正文阶段计` |

**本次 M6 实测（M4 通用轨道上验证同一新层）**：本地 `<video>+<track>` 页面，
首条译文「集群已就绪，所有 pod 都已调度到各节点上。」在 t+6s 上屏，
第二条「部署无停机上线，每个副本保持相同配置。」在 t+11s 上屏——
组内逐条到达，不是等整组完成才一次性出现。
证据：`evidence/subtitle.log`、`evidence/m3-subtitles-on.png`。

---

## M4 · 通用 `<track>` 字幕

**做了什么**

- `subtitles-loader.content.ts` 的 matches 从 10 个具名站点扩到 `*://*/*` + `file:///*`。
- 通用路径**只在这一页真有字幕轨时才激活**：`<video>` 带 `kind` 为 `subtitles` / `captions`
  （或不写 `kind`）的 `<track>`。没有 track 的页面只读 DOM、挂两个捕获监听就停：
  不读配置、不发请求、不挂 UI、不起 observer。
- 复用 `TextTrackFetcher` 读**全量** `track.cues`（不是 `activeCues`），复用 `UniversalVideoAdapter`。
- 站内播放器加命名空间属性（`data-read-frog-track-video` / `data-read-frog-track-player`）；
  `<video>` 直接挂在 `<body>` 下时补一层无样式 wrapper，给浮层一个盒子。
- 视频右上角一个小悬浮按钮打开面板；`generic` 平台默认 `manual`，只有读者点了才翻译。
- `generic` 加入 platform 枚举，旧配置通过 record 默认值补上；它的 `off` 在任意非具名站点生效。
- 选播放中的视频优先，而不是文档里第一个 video（列表页的 0×0 预览会抢走 UI）。
- 修：要求视频**有渲染盒子**才允许「正在播放」胜出。

**证据**

| 项 | 证据 |
| --- | --- |
| 通用轨道兜底 | commit `7e8340c0` `feat(subtitles): take over any page whose video carries an HTML5 <track>`；`.changeset/generic-track-subtitles.md` |
| 取正在看的视频 | commit `0abd58db` `fix(subtitles): take the video the reader is watching, not the first one` |
| 要求渲染盒子 | commit `c0ae6695` `fix(subtitles): require a rendered box for the playing video to win` |
| 实现 | `src/entrypoints/subtitles.content/platforms/universal/{detect,config,translate-button,index}.ts`；`src/entrypoints/subtitles.content/init-universal-subtitles.ts`；`src/entrypoints/subtitles-loader.content.ts` |
| 设计依据 | `docs/superpowers/specs/2026-11-26-frog-lite-design.md` §4.4 |

**本次 M6 实测**：本地 `http://127.0.0.1:8899/index.html`（`<video>` + `<track kind="subtitles">`，
16 条 WebVTT cue）在**非白名单站点**上挂出浮层并翻译成功。
证据：`evidence/m3-subtitles-on.png`、`evidence/subtitle-summary.json`。

---

## M5 · 打磨

**做了什么**

- UI/UX 六步：颜色 token（`--rf-*` 控制/读本/玻璃三族）、8px 圆角、4pt 间距刻度、
  5 个字号 token 替换 12 个、玻璃层落在四个 content-script 表面、开关与语言名去重。
- 可机检的 UI 门禁脚本 `scripts/check-ui-gates.sh`（5 个门）+ 可审计的豁免清单
  `scripts/ui-gate-exemptions.txt`；PR 门禁 `scripts/check-fork-gates.sh`。
- 配置恢复：读不出来的设置**先备份、再按分区恢复**，不再整体重置为默认值；
  被丢弃的 provider 行在恢复提示里如实显示；可「下载原始设置」；
  恢复说明写在 `docs/superpowers/runbooks/config-backup-restore.md`。
- 翻译中心工具行在 408px 以下换两行；字幕侧栏外壳方正化。

**证据**

| 项 | 证据 |
| --- | --- |
| UI 六步打磨合并 | commit `f508a699` `chore: merge UI six-step polish (M5 @ d75cbf57) into the M1 baseline`；`d75cbf57` `feat(ui): wrap the hub tool row into two lines under 408px` |
| token / 间距 / 圆角 / 字号 | commits `c60d4c42`、`a27b491a`、`45d01b29`、`936c2890`、`d0b540be`、`993b7b18` |
| UI 门禁脚本 | commit `484aa1f8` `feat(ui): make the section 7 gates a script with an auditable exemption list`；`scripts/check-ui-gates.sh`、`scripts/ui-gate-exemptions.txt` |
| 门禁口径修订 | commits `60a10ebf`、`75d6bcb5`、`b1c14f61`、`a84b769d`、`e23bb897`、`3541617d`、`7033c67c`、`84a1a6d9` |
| 配置恢复 | commits `ea5bbba1`、`67ab7367`、`e08f75c0`、`2ca143ff`、`800d6ad5`；`src/utils/config/recovery.ts`；`docs/superpowers/runbooks/config-backup-restore.md` |
| UI 规格 | `docs/superpowers/specs/2026-11-26-frog-lite-ui-spec.md` |
| PR 门禁 | `docs/review/pr-gates.md` |

---

## 附带 · MAGPIE 本地网关预设

**做了什么**

- 设置页新增一键预设 **MAGPIE 本地网关**（`id: magpie-local-gateway`，`label: MAGPIE 本地网关`），
  预填 `http://127.0.0.1:3425/v1`，`needsApiKey: false`，**不预填模型**。
- 该预设在 `PROVIDER_PRESETS` 里，**不属于** `buildFreshDefaultConfig()` ——也就是预置模板，不是默认值（ADR-005）。
- provider 行可拉取网关的 `GET /v1/models`（含 `auto/…` 路由组），失败时字段保持可手填。
- 网关不带 CORS 头，所以模型清单请求走 background。
- 回环地址（`127.0.0.0/8`、`localhost`、`[::1]`）上的 provider 允许不填 API Key；其余仍强制要求。

**证据**

| 项 | 证据 |
| --- | --- |
| 预设与模型清单 | commit `e3fa8576` `feat(providers): add the MAGPIE local gateway preset and model list`；`.changeset/magpie-local-gateway.md` |
| 回环免 Key | commit `bcb60001` `fix(page-translation): allow keyless providers on loopback endpoints` |
| 模型错误归属网关 | commit `4e272d58` `fix(providers): keep model errors bounded and tied to their gateway` |
| 合并与审阅后续 | commit `04dc12a6` `chore(providers): merge the MAGPIE preset with the review follow-ups` |
| 代码 | `src/utils/constants/providers.ts`（`magpie-local-gateway` 项，含 `baseURL: "http://127.0.0.1:3425/v1"`）；`src/utils/providers/model-list.ts`；`src/entrypoints/options/options-app.tsx`（预设按钮 + 拉取模型） |

**本次 M6 实测**：设置页点 `MAGPIE 本地网关` → 卡片出现且接口地址为 `http://127.0.0.1:3425/v1`、
API Key 为空 → 点「拉取模型」拿回 8 个模型（含 `auto/…` 路由组）→ 选中 → 保存成功。
证据：`evidence/m0-extension-page-magpie-preset.png`、`evidence/translation.log`。

---

## 上游残留

上游赞助商与品牌残留已清理（2026-11-28，见下节）。

---

## 交付前安全加固（2026-11-28）

以下为 `e60dd7b3` 上合入的交付前加固，覆盖渲染注入面、回退渲染断言、后台代理、日志与依赖卫生，以及上游赞助商与品牌残留的清理。

### S1 · 渲染注入面

- 模型返回的 HTML 在落地前过 DOMPurify 白名单净化（`src/utils/host/translate/dom/translation-html-sanitizer.ts`）。白名单由本次请求的源片段派生：源元素自己的 tag，加固定的行内标签集（`b` `strong` `i` `em` `u` `s` `code` `br` `wbr`）；属性只保留可翻译属性与属性标记。`script` / `style` / `iframe` / `object` / `embed` / `link` / `meta` / `base` / `form` 即使源片段里有也不进白名单。
- 源文本里的 tag/属性按源派生白名单回贴：译文里出现的属性标记只有能在源快照里找到时才还原，模型自己编的标记被丢弃。
- marker 位置绑定只在 tag 序列与原始 `href` / `src` / `id` 全等时进行；任何一处不一致，整段不绑定源属性，只渲染净化后的译文。
- 空译文保护：净化后可见文本为空、而模型返回的原文本身有文字时，把原文按转义后的纯文本渲染，不出空壳。

### B · 兜底断言（行为变化，用户可感知）

`translationOnly` 模式回退 `innerHTML` 前，断言译文里没有模型新增的活动内容：

- **保留**：源元素**自带**的 `onclick` / `javascript:` 链接等，在强制原地替换失败、回退 `innerHTML` 时**保留**。旧版本会把整段降级成纯文本，页面自带的行为随之丢失。
- **剥除或降级**：模型**新增或改动**的活动内容（换 tag、改属性值、新增 `onerror` / `style` / `script` / 链接）仍被剥除；命中即整段降级为纯文本。
- **判据**：`tag|属性名|属性值` 三元组与请求前源 HTML 完全一致才豁免（属性值按解析后的值比较；SVG `xlink:href` 按带前缀的名字单独成键，不借用 HTML `href` 的信任）。脚本 URL 只检查 9 个执行面 URL 属性：`href` `src` `xlink:href` `srcset` `action` `formaction` `poster` `data` `background`；`title` / `alt` / `aria-*` / `value` 里出现的字面 `javascript:` 不触发降级。

### S2 · 后台代理收紧

- `backgroundFetch` 只代理 `http:` / `https:` URL，其它协议直接报错。
- 只接受扩展自身发件人：`sender.id` 必须等于本扩展 id，来自其它扩展的消息在进入代理前被拒绝。
- `credentials` 默认 `omit`（旧版本默认带 cookie）。

### S4 · 日志脱敏

- 请求体、响应体与响应头在日志中记为 `[omitted]`（`body` / `requestBodyValues` / `messages` / `prompt` / `html` / `responseBody` / `responseHeaders`）。
- 代理按 `[name, value]` 数组形式记录的表头，按表头名匹配敏感键名（`api-key` / `authorization` / `cookie` / `token` 等）后把值掩码为 `[redacted]`；表头名与非敏感值保留，便于诊断。

### S3 · 依赖卫生

- `pnpm-workspace.yaml` 不再覆盖 `minimumReleaseAge`，恢复 pnpm 12 默认的 1440 分钟发布冷却。
- `@iconify/react` 从开发依赖移到生产依赖（9 个生产模块 import `@iconify/react/offline`）。

### B1 · 上游赞助商与品牌残留清理

- `jalapeno` / `ifapi` 字符串已从构建产物与生产源码移除。测试夹具仍保留这两个名字，用于验证迁移链会丢弃赞助商条目。
- 迁移链不再种入或重指这两个 provider：`v097-to-v098`、`v122-to-v123` 改为 pass-through；`v131-to-v132` 对未知 provider 类型整条丢弃，不回指默认 provider。
- `readmes/` 下 8 个上游语种 README 已删除；根 `README.md` 重写为陪读蛙 Lite。
- 扩展名与描述已改为「陪读蛙 Lite」，描述只列实际功能；赞助商 CTA、赞助徽章（含价格文案）与 `uninstallSurveyUrl` 等文案键已从 `src/locales/*.yml` 删除；赞助商 logo 资源一并删除。

**证据**

| 项 | 证据 |
| --- | --- |
| S1 渲染净化 | commit `b78fa205` `fix(translate): sanitize provider HTML before it reaches the page`；`src/utils/host/translate/dom/translation-html-sanitizer.ts`；`src/utils/host/translate/dom/__tests__/translation-html-injection.test.ts`、`src/utils/host/translate/core/__tests__/translation-request-sanitizer.test.ts` |
| B 兜底断言 | commits `bf151dcb` `fix(translate): trust the source run's own active attributes at the render point`、`110a032e` `test(translate): pin parsed-value and xlink identity of trusted attributes`；`src/utils/host/translate/core/__tests__/translation-modes-fallback-guard.test.ts`、`translation-modes-fallback-legacy-guard.test.ts` |
| S2 + S4 | commit `7dacc041` `fix(security): tighten background fetch and mask proxy headers in logs`；`src/entrypoints/background/proxy-fetch.ts`、`src/utils/logging/sanitize.ts`；`src/entrypoints/background/__tests__/proxy-fetch.test.ts`、`src/utils/logging/__tests__/sanitize.test.ts` |
| S3 依赖卫生 | commit `7d2c2487` `chore(deps): restore release cooldown and make iconify a runtime dependency`；`package.json`、`pnpm-workspace.yaml` |
| B1 残留清理 | commits `5e0b5b19` `fix(config): remove sponsor residue from the built extension`、`ea39d233` `fix(brand): ship 陪读蛙 Lite and a truthful description`、`8a224e50` `test(config): guard sponsor-entry upgrades across the migration chain`；`src/utils/config/migration-scripts/v097-to-v098.ts`、`v122-to-v123.ts`、`v131-to-v132.ts`；`src/utils/i18n/__tests__/manifest-copy.test.ts` |
