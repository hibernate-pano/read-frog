# 依赖基线（Dependency Baseline）

本文件记录本 fork 的依赖事实与供应链约束，是后续升级决策的唯一依据。
基线版本：Read Frog v1.62.1（上游 commit `faebc639`）· 建立日期 2026-11-26

---

## 1. 工具链

| 项 | 值 | 约束来源 |
|---|---|---|
| 包管理器 | **pnpm 12.21.0** | `package.json` `packageManager`，corepack 锁定 |
| lockfile | `pnpm-lock.yaml` v9 | **必须提交**，是构建可复现的唯一依据 |
| Node | 22.23.2 可用 | 上游 `devEngines.runtime` 声明 `^26.13.1` |
| 构建 | WXT 0.21.5 + Vite 8.3.8 | `wxt.config.ts` |
| 类型检查 | oxlint `--type-aware --type-check`（非 `tsc`） | `pnpm type-check` |
| 格式化 | oxfmt（非 Prettier） | `pnpm fmt` |
| 测试 | Vitest 5.1.1 | `pnpm test` |
| 注册表 | **npmmirror**（本机默认） | 审计需手动指定，见 §3 |

### 关于 Node 版本 —— 不是阻塞项

上游 `package.json` 声明 `devEngines.runtime: ^26.13.1`。实测结论：

| 命令 | Node 22.23.2 结果 |
|---|---|
| `pnpm install` | **通过**（exit 0） |
| `pnpm build` | **通过**（exit 0） |
| `pnpm type-check` | **通过**（exit 0） |
| `pnpm test` | **通过**（exit 0，5878 passed / 10 skipped） |

`EBADDEVENGINES` **只在 `npm view` / `npm install` 时出现**，来自 npm 自身的 devEngines 元数据校验，
pnpm 不强制执行该检查。上游用的是 pnpm，所以这条约束对本 fork 无实际约束力。

**结论：不必为 Node 26 升级本机环境。** 保持 Node 22 + pnpm 12.21.0。
（若将来改用 npm 作为包管理器，则必须升 Node 26 —— 本 fork 不走这条路。）

---

## 2. 依赖规模与裁剪依据

上游基线：**94 个运行时依赖 + 41 个开发依赖**。

### 2.1 `@ai-sdk/*` provider 是 22 个（上游共 94 运行时依赖中的大头）

**本 fork 的 provider 收敛决定：以主人的设计文档为准，保留 4 类。**

权威依据：`docs/superpowers/specs/2026-11-26-frog-lite-design.md`
（§7.1 类型联合、§5.3 依赖保留表、§11「多 provider 并存 ✅ 保留 4 类」三处一致）

| 保留 | 本 fork 锁定 | npm 最新 | 理由 |
|---|---|---|---|
| `@ai-sdk/openai-compatible` | `^3.0.94` | **3.0.96** | 自填 baseURL / apiKey / model，通吃 DeepSeek / Kimi / Qwen / Groq / 硅基流动 / LM Studio / vLLM / Ollama 的 OpenAI 兼容端点 |
| `@ai-sdk/anthropic` | `^4.0.107` | **4.0.110** | Claude 用户直连 |
| `@ai-sdk/google` | `^4.0.124` | **4.0.128** | Gemini 用户直连 |
| `ai-sdk-ollama` | `^4.6.3` | 4.6.3 | 本地模型免 key + 能列模型。**非官方包** |

同时保留的 AI 核心包：`ai`（`^7.0.179`，npm 最新 7.0.183）、`@ai-sdk/react`（`^4.0.183`，UI 用）。

**其余 18 个 `@ai-sdk/*` 全删**，包括 `google-legacy` / `deepl` / `deeplx` / `microsoft`
这类**免费抓取式 MT 端点** —— 它们的稳定性和合规性都不适合自用版。

> **Ollama 的引导文案优先推 `openai-compatible` + `http://localhost:11434/v1`**，
> 因为 `ai-sdk-ollama` 是非官方包。保留 `ai-sdk-ollama` 只是为了本地模型免 key + 能列模型，
> 引导路径仍走 openai-compatible。
>
> 保留 4 类是**便利性与攻击面的平衡**：多两个官方 SDK 换 Claude/Gemini 用户免去绕 baseURL；
> 删掉的是其余 18 个，含各家小众 provider 与免费抓取式端点。
>
> 保留 4 类对体积影响很小 —— 与 §2.2 实测的「删 18 个才省 1.05 MB」一致，
> **体积优先级依然是官方云专属入口**，不是 provider SDK。

### 2.2 体积实测 —— 纠正一个常见误解

在真实构建（Chrome MV3）上测得：

| 方案 | 产物体积 |
|---|---|
| 上游原样 | **18.27 MB** |
| 删掉 18 个 `@ai-sdk/*` provider 后 | **17.22 MB** |
| **净省** | **仅 1.05 MB** |

**砍 provider 的体积收益远低于直觉**，因为 provider SDK 大部分被 tree-shake 掉。
22 个 `@ai-sdk/*` 在 node_modules 合计 24 MB，但打进产物的只有约 1 MB。

### 2.3 体积真正的来源

JS 共 14.2 MB，非 JS 资源 2.87 MB。最大 chunk：

| 文件 | 体积 | 性质 |
|---|---|---|
| `content-runtime/analytics-*.js` | 2.07 MB | **官方遥测，应整块移除** |
| `content-scripts/guide.js` | 1.37 MB | **只在 readfrog.app 官网域名运行，本地版用不上** |
| `chunks/jsx-runtime-*.js` | 1.37 MB | React 运行时，必需 |
| `chunks/execute-translate-*.js` | 2.1 MB → 1.17 MB（裁剪后） | 翻译核心，裁 provider 后减半 |
| `chunks/esm-*.js` | 428 KB | CodeMirror 相关 |
| `background.js` | 508 KB | 后台核心 |

**结论：体积优化要动的是「官方云专属入口」，不是 provider SDK。**
M1 的体积优先级顺序：`guide.content`（1.37 MB）+ `partner-bridge.content`（官网专属）
→ `analytics` chunk（2.07 MB）+ posthog（遥测）→ better-auth 账号 → `@orpc/*` 云端调用
→ hosted-ai 订阅分支。

### 2.4 官方云耦合点清单

| 模块 | 涉及文件数 | 处理 |
|---|---|---|
| `notebase`（云端笔记/闪卡） | 76 | 移除 |
| `hosted-ai`（官方托管 AI） | 72 | 移除 |
| `@orpc/*`（官方 API 客户端） | 33 | 移除 |
| `upgrade-plan`（订阅升级引导） | 10 | 移除 |
| `better-auth`（账号登录） | 3 | 移除 |
| `posthog-js`（遥测） | 3 | 移除 |
| `guide.content`（官网引导页） | 1 entrypoint | 移除（仅官网域名运行） |
| `partner-bridge.content`（官网桥接） | 1 entrypoint | 移除（仅合作方域名运行） |

移除后需验证：**屏蔽 `readfrog.app` 相关域名后，功能完全正常**。

---

## 3. 安全基线

### 3.1 审计结果（registry.npmjs.org）

`pnpm audit --registry=https://registry.npmjs.org/` → **1 个 moderate，0 个 high/critical**

| 包 | 通告 | 路径 | 是否进产物 |
|---|---|---|---|
| `minimatch` ≥7.0.0 <11.0.1（DoS via globparts amplification） | GHSA-g3hv-75wg-m249 | `shadcn>ts-morph>minimatch` / `nx>minimatch` | **否**，全在 devDependencies |

**生产依赖零漏洞。** 唯一漏洞在 dev 链路的 nx/shadcn 上，不影响扩展运行时。

> ⚠️ **本机默认 registry 是 npmmirror，其 audit 端点不存在**：
> `ERR_PNPM_AUDIT_ENDPOINT_NOT_EXISTS`。审计必须显式加
> `--registry=https://registry.npmjs.org/`，否则会误判为"没有漏洞"。

### 3.2 上游已有的供应链策略（**必须沿用**）

`pnpm-workspace.yaml` 中上游已配置：

```yaml
minimumReleaseAge: 0
trustPolicy: no-downgrade
trustPolicyExclude:
  - react-redux@9.2.0
  - reselect@5.1.1
  - semver@6.3.1
  - solid-js@1.9.20
  - why-is-node-running@3.2.2
overrides:
  # @modyfi/vite-plugin-yaml@1.1.1 钉住有漏洞的 js-yaml
  "@modyfi/vite-plugin-yaml>js-yaml": ^4.3.2
```

裁剪依赖时**不要删掉 `overrides`**，它挡的是真实的 js-yaml 漏洞。

---

## 4. 内部包（fork 的最大约束）

| 包 | 本 fork 锁定 | npm 最新 | 引用文件数 | 本 fork 处置 |
|---|---|---|---|---|
| `@read-frog/definitions` | 0.21.0 | 0.21.0 | — | **保留**（类型定义） |
| `@read-frog/api-contract` | 0.36.0 | **0.37.0** | 23 | 随官方云客户端一并移除 |
| `@read-frog/layout-engine` | 0.8.0 | 0.9.0 | 32 | **整个删除**（见 §4.1，已实测） |

**三个关键事实：**

1. **上游 monorepo 仓库 404（私有）** —— `mengxi-ream/read-frog-monorepo` 不存在。
2. **npm 上只有编译产物** —— `layout-engine` 的 tarball 仅 20 个文件（`dist/*.js` + `.d.ts`），**无源码**。
3. **版本是精确锁定**（无 `^`）—— 升版必须手工改 `package.json`。

### 4.1 `layout-engine` 整个删除 —— 已实测核实（2026-11-26）

设计文档 §5.3 / §11 判定它「整个删除，仅服务选区工具栏的自定义动作渲染；正文翻译零引用」。
**我逐文件核实了这个断言，成立**：

- 32 个引用文件**全部**落在自定义动作 / liquid 模板路径：
  `src/components/custom-action/*`、`src/components/layout-host/*`、
  `src/entrypoints/options/pages/custom-actions/*`、
  `src/utils/layout-host/*`、`src/utils/constants/custom-action-templates.ts`
- **正文翻译核心路径零引用** —— 实测 `src/utils/host/translate`、
  `src/entrypoints/content-runtime/translation`、`src/utils/host` 下
  引用 `layout-host` / `layout-engine` 的文件数均为 **0**
- 唯一看似在通用路径的 `src/utils/constants/config.ts`，其
  `DEFAULT_LAYOUT` 导入服务于 `buildDictionaryActionLayout` /
  `buildImproveWritingActionLayout` —— 随自定义动作一并删除

**结论：`layout-engine` 可以整个删掉，不影响正文翻译与视频字幕。**
它既然要删，那「fork 后改不了排版实现」这个约束也就不存在了 ——
**不需要评估 0.8.0 → 0.9.0 的升版风险**，因为这个包不会留在最终产物里。

> 修正记录：本文档早前把 `layout-engine` 记作「双语 DOM 排版引擎、自用版核心体验」，
> 并据此写了升版须实测排版。核实后发现它**只服务自定义动作**，
> 正文翻译与字幕都不依赖它。该结论已按设计文档更正。

---

## 5. 上游同步策略

上游**日更**（v1.62.1 发布于 2026-11-26，同日多次提交）。因此：

- **不追上游版本**。远端 `upstream` 保持只读，不推送。
- 同步节奏：**每月一次**检查上游 release 与安全通告，**不自动合并**。
- 同步方式：手动 `git fetch upstream` 后人工看 diff，重点看 `package.json` / `wxt.config.ts` / `src/utils/providers/`。
- **升级依赖时一次只升一组**，每组跑完 `type-check` + `test` + `build` 再进下一组。

### 内部包升版检查清单

`layout-engine` 与 `api-contract` 都会随 M1 删除，**最终产物里只剩 `@read-frog/definitions`**
（111 个文件引用，零依赖，必须保留）。所以：

- [ ] `definitions` 0.21.0 —— **不升**。零依赖、纯类型层，升版只增风险无收益
- [ ] `api-contract` 0.36.0 → 0.37.0 —— **无需升**，随官方云客户端一并删除
- [ ] `layout-engine` 0.8.0 → 0.9.0 —— **无需升**，整个删除（见 §4.1，已实测正文翻译零引用）
- [ ] 升版后 `pnpm type-check` / `pnpm test` / `pnpm build` 全绿
- [ ] 产物体积无异常增长（对照基线 17.22 MB）

---

## 6. 本地构建注意事项

```bash
# 目标：M1 完成后，pnpm build 不带任何 flag 直接成功。
# 上游原本强制要求 WXT_GOOGLE_CLIENT_ID / WXT_POSTHOG_HOST / WXT_POSTHOG_API_KEY，
# 否则 env 校验失败、构建直接中断。M1 要把官方 env 从 schema 中移除，
# 而不只是靠 WXT_SKIP_ENV_VALIDATION=true 绕过 —— 绕过后 schema 里的
# 官方凭证要求还在，下次有人加回来就又会卡住。
pnpm build

# 过渡期（官方 env 尚未从 schema 移除时）才需要：
WXT_SKIP_ENV_VALIDATION=true pnpm build

# 跑测试需要跳过依赖外部翻译服务的用例
SKIP_FREE_API=true pnpm test
```

`.env.example` 中列出的官方凭证（`WXT_GOOGLE_CLIENT_ID` / `WXT_POSTHOG_*`）在本 fork 中
**全部作废**，M1 需从 env schema 与 `.env.example` 中一并移除。

---

## 7. 升级依赖的判定标准

一个依赖该不该升级，看四件事，任一不满足就不升：

1. **有安全通告**且影响生产依赖 → 立即升
2. **影响功能**（上游功能更新依赖了新版 API）→ 跟上游走
3. **阻塞开发**（类型错误、构建失败）→ 立即升
4. 其余情况 → **不升**。上游日更，追逐小版本只会带来合并冲突。

**升级分组建议**（一次一组，每组独立 PR/提交）：
1. 安全通告组（仅 devDependencies）
2. `@ai-sdk/*` 组（provider 相关，含 `ai` 核心包）
3. `@read-frog/*` 内部包组（需读 CHANGELOG + 验证排版）
4. 构建工具组（vite / wxt / typescript）
5. UI 库组（react / tailwind / radix / base-ui）
