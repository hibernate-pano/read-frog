# 陪读蛙 Lite — UI 规格（分层混用：工具 + 读本 + 玻璃）

- 日期：2026-11-26
- 状态：方向已定，待实现。**本文件是实现依据，实现过程中不需要再回来问设计。**
- 依据：`docs/superpowers/specs/2026-11-26-frog-lite-design.md` §10；2026-11-26 现状诊断（真实截图 + 逐像素测量）
- 方向稿：popup / 设置页 / 读本样本 / 玻璃样本，四个可点 HTML 在 UI/UX 设计 bot 的 home，截图已发给主人

**怎么用这份文档**：先读 §0 和 §5（顺序），实现时查 §2（界面）和 §1（token），提 PR 前跑 §7（验收）。§8 是我明确判定"不成立"的地方，不要试图把它做出来。

---

## 0. 三层各管什么（一页纸）

| 层       | 用在哪                                                                    | 字体                                       | 主色                             | 阴影                          | 铁律                                                                                |
| -------- | ------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------- |
| **工具** | popup、设置页、翻译中心、所有面板/菜单/对话框、**页面浮动按钮、选区浮层** | 系统无衬线，5 档（12/13/15/20 + 读本另计） | 墨黑承担主操作；柠檬只做品牌印记 | 只有浮起来的东西有 elevation  | 不加装饰性东西                                                                      |
| **读本** | 网页翻译的正文双语区、翻译中心输出区                                      | 系统衬线（Songti SC / Georgia）            | 柠檬 = 荧光笔                    | 无                            | **只出现在整段文字处**，不进控件                                                    |
| **玻璃** | 字幕浮层、字幕设置面板、播放器里的翻译按钮                                | 无衬线，白字                               | 柠檬 = 光源                      | blur + 内高光，**与主题无关** | **只叠在别人的页面上，且静止 + 背景可预期**；可拖动或背景不可预期的浮层用工具层实底 |

三条边界，写代码时用它们判断：

1. **这个界面是"扩展自己的页面"还是"叠在别人页面上"？** 前者用工具。后者再问一句：**它会动吗？它背后的背景可预期吗？** 静止且背景可预期（视频画面上的字幕、播放器里的翻译按钮）→ 玻璃；会被拖动、或背景不可预期（页面浮动按钮、选区浮层落在任意页面上）→ **工具层实底**。
2. **这块文字用户会停下来读吗？** 会（整段正文）→ 读本。扫一眼就走（标签、按钮、字幕）→ 无衬线。
3. **这个颜色在说明"能点/已开"吗？** 是 → 墨黑或矢车菊。只在说"这是陪读蛙"→ 柠檬。

---

## 1. Token 表

> 本规格新增 / 改的 token 都落在 `src/assets/styles/theme.css`。动作只有三种：**新增 / 改 / 删**。删是硬删，不是"以后不用"。

**两套 token 族，按作用域分工，不要互相"修正"**：

| 作用域                                                                                        | token 族                                                                                        | 出处                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 影子根里的 React UI（content-runtime 浮动按钮/选区浮层 + 字幕侧栏全部面板，含 markdown 渲染） | `--rf-*`                                                                                        | `theme.css`：content-runtime 经 `src/utils/content-ui-css.ts` 把 `:root` 改写为 `:host` 注入；字幕侧栏经 `mount-subtitles-sidebar.tsx:2/:58` 的 `?inline` 注入。`.dark` 由 `ThemeProvider` 的 `container` 挂上 |
| 注入宿主页面的译文节点（**仅** `custom-translation-node.css` 的译文节点样式）                 | `--read-frog-*`（只有 5 个：`primary` / `brand` / `foreground` / `muted` / `muted-foreground`） | `src/assets/styles/host-theme.css`，经 `custom-translation-node.css` 的 `@import` 由 `style-injector.ts` 注入                                                                                                  |

**两者都真实存在，谁也不是谁的新名字。** `--read-frog-brand` 不是 `--rf-brand` 的笔误，反过来也不是——改错一个就得到一堆静默失效的类名。判据只有一句：这段 CSS 最终作用在**影子根里的 React UI**（用 `--rf-*`），还是**注入宿主页的译文节点**（用 `--read-frog-*`）。

### 1.1 字号 — 新增 5，删 7（当前 12 个散值 → 5 个 token）

现状：`text-xs/sm/base/lg/xl/2xl` 六个 Tailwind 档 + 44 处 `text-[Npx]` 任意值 = **338 处用法、12 个不同字号**。这是"11 种字号组合"的来源。

**新增**（加在 `@theme` 块内，`--font-mono` 附近 :22）：

```css
/* UI 三级 + 模态例外 + 读本正文。三级是常态，15 只给模态标题和读本英文行。 */
--text-caption: 0.75rem; /* 12px */
--text-caption--line-height: 1.5;
--text-body: 0.8125rem; /* 13px */
--text-body--line-height: 1.5;
--text-heading: 0.9375rem; /* 15px — 仅 dialog/sheet/drawer/empty 标题 */
--text-heading--line-height: 1.4;
--text-heading--font-weight: 500;
--text-title: 1.25rem; /* 20px — 仅页面标题 */
--text-title--line-height: 1.4;
--text-title--font-weight: 500;
--text-reader: 1rem; /* 16px — 仅读本正文（中文） */
--text-reader--line-height: 1.85;
```

**删**（同一块内，Tailwind v4 用 `initial` 真正移除）：

```css
--text-xs: initial;
--text-sm: initial;
--text-base: initial;
--text-lg: initial;
--text-xl: initial;
--text-2xl: initial;
--text-3xl: initial;
```

**迁移映射**（逐条 sed 可执行，338 处全覆盖）：

| 现值                                                  | 用法数  | 新值                                          | 视觉变化                |
| ----------------------------------------------------- | ------- | --------------------------------------------- | ----------------------- |
| `text-xs`                                             | 108     | `text-caption`                                | 12→12，无               |
| `text-[12px]`                                         | 5       | `text-caption`                                | 无                      |
| `text-[11px]` `text-[10px]` `text-[9px]` `text-[8px]` | 3/2/1/1 | `text-caption`                                | 放大到 12，**需逐处看** |
| `text-[13px]`                                         | 28      | `text-body`                                   | 13→13，无               |
| `text-sm`                                             | 154     | `text-body`                                   | 14→13，−1px             |
| `text-[14px]`                                         | 2       | `text-body`                                   | 无                      |
| `text-base`                                           | 22      | 标题类 → `text-heading`；正文类 → `text-body` | 16→15 / 16→13           |
| `text-lg`                                             | 4       | `text-heading` 或 `text-title`                | 18→15 / 18→20           |
| `text-[15px]`                                         | 2       | **保留**（两个都在 `*-preview.tsx`，见下）    | 无                      |
| `text-xl`                                             | 5       | `text-title`                                  | 20→20，无               |
| `text-2xl`                                            | 1       | `text-title`                                  | 24→20                   |

**例外（不迁移）**：

- `src/entrypoints/subtitles.content/**` 的字幕字号走 `--rf-subtitle-font-size`（用户可调），不受本表约束。**但它里面的 `text-xl` 仍要换成 `text-title`**（都是 20px，零视觉变化）—— 否则删掉 `--text-xl` 之后那一处会失去尺寸。
- `src/components/provider-icon.tsx` 的 `text-base/lg/xl` 是给图标字形定尺寸，改用 `size-4/size-5`，不占字号 token。
- `*-preview.tsx`（选词工具条预览、浮动按钮预览、右键菜单预览）在**模拟宿主页面**，字号要跟真实网页一致。豁免，保留 `text-[15px]` 这类任意值，并在文件头注释 `// preview: 模拟宿主页面字号，不受 UI 字号约束`。

### 1.2 行高

只允许三档，随字号 token 绑定（见上，`--text-*--line-height`）：**1.5**（12/13）、**1.4**（15/20）、**1.85**（读本中文）/ **1.72**（读本英文）。

- 删掉所有 `leading-*` 工具类（`leading-tight` / `leading-relaxed` / `leading-[26px]` 等）。行高跟着字号走，不再单独指定。
- 字幕的 `leading-tight` 属于 `--rf-subtitle-*` 体系，保留。

### 1.3 字重

只允许两档：**400**（正文、标签）、**500**（标题、当前项、主按钮文字）。

- 删掉 `font-semibold`（600）与 `font-bold`（700）在 chrome 里的用法。字号只有 3 级时，600 和 500 的差别肉眼分不出，只会让层级更糊。
- 读本正文用 400；**读本层的强调允许 600** —— `strong`、术语首次出现这类必须立得住的地方。这条限定只管读本层（译文正文），**不能**拿来放开 chrome 里的 600。

### 1.4 圆角 — 改 1，删 6（当前 6 档 → 1 档）

现状：`--rf-radius: 0.625rem`（10px）派生 sm/md/lg/xl/2xl/3xl/4xl 六档，实际使用中另有 23 处任意值（`rounded-[5px]` `rounded-[20px]` `rounded-[calc(...)]` 等）。284 处圆角用法里 **113 处不在 8px 上**。

**改**（`theme.css:366`）：

```css
--rf-radius: 0.5rem; /* 0.625rem(10px) → 0.5rem(8px) */
```

**删**（`@theme inline` 块 :58-64，保留 `--radius-lg`）：

```css
--radius-sm: initial;
--radius-md: initial;
--radius-xl: initial;
--radius-2xl: initial;
--radius-3xl: initial;
--radius-4xl: initial;
/* --radius-lg: var(--rf-radius)  保留 = 8px */
```

**迁移**：`rounded-md`(43) / `rounded-sm`(13) / `rounded-xl`(31) / `rounded-2xl`(2) / `rounded-4xl`(1) / 全部 `rounded-[Npx]`(23) → `rounded-lg`。
**保留** `rounded-full`（胶囊、头像、圆点 —— 是形状不是档位）。

**为什么必须真删**：`rounded-md` 现在算出来正好 8px（0.625×0.8），如果不删，它跟着 `--rf-radius` 一起变成 6.4px，43 处会悄悄缩水。删掉之后 `rounded-md` 不生成任何 CSS，漏改的地方会**明显坏掉**，不会静默漂移。

**玻璃层例外**：字幕浮层 14px、设置面板 18px、按钮胶囊，见 §1.9。玻璃不属于 chrome 的圆角体系。

### 1.5 间距 — 4pt 底、8pt 节奏

允许：`1`(4) `2`(8) `3`(12) `4`(16) `5`(20) `6`(24) `8`(32)。

**半步值按属性分开处理**（当前 132 处）：

| 属性                         | 现值                         | 新值               | 理由                                                              |
| ---------------------------- | ---------------------------- | ------------------ | ----------------------------------------------------------------- |
| `gap-*` / `space-*`（78 处） | `gap-1.5`(6px) 等            | **保留 6px**       | 13px 文字与图标之间的光学间隙，6px 是唯一正确的值；这不是布局节奏 |
| `p*` / `m*`（54 处）         | `px-2.5`(10) `py-3.5`(14) 等 | 就近取 4/8/12/16   | 布局节奏必须是 4 的倍数，10 和 14 是节奏漂移的源头                |
| 任意值 `[Npx]`（14 处）      | —                            | 全部收敛到上面两档 | —                                                                 |

**为什么 gap 可以留 6**：8pt 网格约束的是**布局节奏**（块与块之间的距离），不是**组件内部的光学间隙**。图标与 13px 文字在视觉上需要 6px 才平衡，强行拉到 8 会让每个按钮都显松。Material 的 4dp 基础网格也是这个分法。

### 1.6 颜色 — 新增 3 组，改 0，删 0

现状：语义层本身是干净的（110 处裸 Tailwind 色是组件层的问题，不是 token 层），**但缺一个控件边界色**。缺它的代价是开关关闭态只有 1.2:1。

**新增**（`theme.css` `:root` 语义层末尾，`--rf-ring-flash-ring` 之后约 :386）：

```css
/* 控件边界。只给"有开/关两态、且关闭态不能靠填充表达"的控件用（switch、checkbox）。
   不要拿它替换 --rf-input：--rf-input 同时是 Input/Select 的边框，改它会连锁。 */
--rf-control-border: oklch(0.62 0 0); /* 对白 3.6:1，满足 WCAG 2.2 §1.4.11 的 3:1 */
```

**新增**（`.dark` 块末尾，约 :468）：

```css
--rf-control-border: oklch(0.72 0 0); /* 对 #0A0A0A 7.9:1 */
```

**新增**（`theme.css` `:root`，读本层）：

```css
/* 读本层：只在正文双语区与翻译中心输出区出现 */
--rf-reader-paper: #fbfaf7; /* 纸白，不是纯白 —— 纯白在暗色下切换会刺眼 */
--rf-reader-ink: #1a1916; /* 墨色，17:1 */
```

**新增**（`.dark` 块）：

```css
--rf-reader-paper: #14130f; /* 暗色下不是纯黑，保留"纸"的暖 */
--rf-reader-ink: #f2efe6; /* 15:1 */
```

**planned（本轮不落地，不保留在 `theme.css`）**：

| token                   | 语义                                                                                                   | 为什么本轮不做                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `--rf-reader-highlight` | 术语命中处的荧光笔：`linear-gradient(transparent 58%, var(--rf-reader-highlight) 58%)`，**只划不填充** | 术语只进提示词、输出里不标记任何术语，**没有产品表面**。硬找一处引用就是为过门写死代码。将来做术语高亮时再定义、再接线 |

**接线不是可选项**：`--rf-reader-paper` / `--rf-reader-ink` 定义了不等于读本层存在。翻译中心输出区已经用 `text-reader`（16px / 1.85，字族见 §2.3），但颜色继承容器；而 `--rf-font-serif` 在实现分支上**还不存在**（`theme.css:35-36` 只有 `1rem` 和 `1.85`，没有字族）—— 读本层现在只剩字号，**没有字族、也没有墨色**。§7 门 4 卡这件事。

**不改**：`--rf-border`（浅色 neutral-200 = 1.26:1）保持原样。它是**分割线**，不是控件边界，1.26:1 是刻意的 —— 分割线要几乎看不见。控件边界用 `--rf-control-border`。

### 1.7 阴影 — 规则写死，token 不动

现状是干净的：静态容器没有一个带装饰性阴影，35 处真实 `shadow-*` 全在菜单/弹层/浮层/预览里。**不需要删任何东西，需要写死规则**：

> **只有浮起来的东西可以有 elevation**：menu、popover、dialog、sheet、toast、以及模拟宿主页面的 preview。静态容器（card、section、sidebar、设置分组）**永远不用阴影**，分层只用 1px 线。

### 1.8 动效

| 用途                          | 时长  | 缓动       | 动什么                                                                           |
| ----------------------------- | ----- | ---------- | -------------------------------------------------------------------------------- |
| 状态切换（开关、hover、选中） | 120ms | `ease-out` | 只动 `opacity`、`background-color`、`border-color`、`transform: translate(≤2px)` |
| 浮层进出（menu、popover）     | 120ms | `ease-out` | `opacity` + `scale(0.98→1)`                                                      |
| 读本正文淡入                  | 200ms | `ease-out` | 只动 `opacity`，**不位移**（正文位移会打断阅读）                                 |

**禁止**：动 `width`/`height`/`top`/`left`（会掉帧）；超过 250ms 的 UI 动效；任何 `bounce`/`elastic`。

### 1.9 玻璃层 token — 新增一组，与主题无关

玻璃永远叠在别人的页面上，所以**它没有浅色/深色两个版本**。只写在 `:root`，**不要在 `.dark` 里覆盖**。

**适用条件（两条同时满足才用玻璃）**：

> **玻璃只用于「静止 + 背景可预期」的浮层** —— 视频画面上的字幕、字幕设置面板、播放器里的翻译按钮。
> **凡是要被拖动、或背景不可预期的浮层（页面浮动按钮、选区浮层落地在任意页面上），用工具层实底。**

页面浮动按钮因此归**工具层**：`--rf-glass-fill-solid` 实底 + `--rf-glass-foreground` 图标，不用 `backdrop-filter`。理由三条：会被拖（每帧重算模糊、`position: fixed` 掉帧）；背后无可预期背景（玻璃只在视频画面上成立）；旁边 `-left-6` 的控件浮在页面本身上，做不成同材质。

```css
/* 玻璃层。只给字幕框、字幕设置面板、播放器翻译按钮用；选区浮层与页面浮动按钮走工具层实底（§2.6）。 */
/* 玻璃的实底版：同一组 oklch 三元组，alpha = 1。给"背景不可预期"的浮层用（页面浮动按钮、选区浮层、其外侧控件），
   与 --rf-glass-fill 是同一种材质的不同不透明度，不是另一种颜色。 */
--rf-glass-fill-solid: oklch(0.19 0.008 285);
--rf-glass-fill: oklch(0.19 0.008 285 / 75%);
--rf-glass-line: oklch(1 0 0 / 14%);
--rf-glass-line-strong: oklch(1 0 0 / 22%);
--rf-glass-highlight: inset 0 1px 0 oklch(1 0 0 / 16%);
--rf-glass-blur: 18px;
--rf-glass-saturate: 150%;
--rf-glass-foreground: oklch(1 0 0);
--rf-glass-foreground-muted: oklch(1 0 0 / 82%); /* 次级图标：面板关闭钮、浮动按钮收起态 */
--rf-glass-foreground-dim: oklch(1 0 0 / 66%); /* 值、占位 */
--rf-glass-control-border: oklch(
  1 0 0 / 58%
); /* 玻璃里的关闭态开关，对玻璃底 4:1（75% 底上需 ≥57.7%） */
--rf-glass-control-fill: oklch(1 0 0 / 10%);
--rf-glass-danger: oklch(
  0.72 0.15 25
); /* 选区浮层的错误图标；对实底 7.0:1。只在实底上用，75% 玻璃上不达标 */
--rf-glass-radius-box: 14px; /* 字幕框 */
--rf-glass-radius-panel: 18px; /* 设置面板 */
--rf-glass-radius-pill: 999px; /* 翻译按钮 */
```

> **`--rf-glass-fill-solid` 与 `--rf-glass-fill` 是同一种材质的不同不透明度**（同一组 `oklch` 三元组，alpha 1 vs 75%），不是两种颜色。以后调其中一个，另一个要跟着调，否则"玻璃"和"实底玻璃"会变成两个东西。放在 `--rf-glass-fill` 的上一行、`:root` 内，**`.dark` 不覆盖**——实底与主题无关。白字/白图标在 `oklch(0.19)` 上约 15:1。

**实测（页面自己算的，不是估的）**：判定基准 = **最亮的一帧 = 纯白宿主页**（`#FFFFFF` 上叠 fill，再叠文字层），纯数学、不看具体网站。

75% 底 = `#4E4E51`：字幕白字 **8.26:1**、面板正文 muted 82% **6.21:1**、值/占位 dim 66% **4.69:1**、控件边界 58% **≈4.05:1**（要求 4.5 / 4.5 / 4.5 / 4）。

58% 底 = `#767679`：白字 4.51:1、muted **3.63:1**、dim **2.94:1**、控件边界 52% **2.41:1** —— 三档文字有两档不过，而且**靠提亮文字层救不回来**：dim 要 4.5:1 需 alpha ≈ 100%（等于取消 dim 层），控件边界要 4:1 需 alpha ≈ 90%（一条纯白描边，比玻璃本身还扎眼）。唯一可调的杠杆是把玻璃压暗：muted 要 4.5 需 fill ≥ 65%、dim 要 4.5 需 ≥ 73.6%、控件边界要 4:1 需 ≥ 79.8%。

所以 **75% 是能同时满足三档文字 + 控件边界的取值**，代价是玻璃更实 —— 接受：玻璃的职责是保证在任意宿主页面上可读，不是"看起来像玻璃"。换一张背景图数字会变，但最坏情况已被纯白页这一基准钉死，§7 照这个基准量。

**两套基准并存**：上面的解析值（纯白页，最坏情况）是**下限**；六步分支的实测（白底 fixture `#F3F3F1`/`#F5F5F4`，DPR2，合成后取样）得 白字 **8.7:1**、dim **4.9:1**、控件边界 **3.7:1**（52% 时），与解析值同量级、略高。走查以**解析值为下限**，实测更高不算问题；两套数都别混着报。

---

## 2. 分界面规格

### 2.1 popup — 320 × 422

实测宽 320px（Chrome 默认），当前内容高 ~644px，目标 **422px**。

| 区块   | 高    | 内容                                                                    | token                                               |
| ------ | ----- | ----------------------------------------------------------------------- | --------------------------------------------------- |
| 头部   | 44    | 品牌点 6px + 「陪读蛙」13/500                                           | 点用 `--rf-brand`；文字 `text-body` + `font-medium` |
| 语言对 | 56    | `grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)]`，gap 8，1px 边，8px 圆角 | 见 §3.2                                             |
| 开关区 | 40/行 | 标签 13/400 + switch 32×18                                              | 关闭态用 `--rf-control-border`                      |
| 主按钮 | 32    | 「翻译」13/500，墨黑实底                                                | `bg-primary`，8px 圆角                              |
| 底部   | 36    | 版本号 12/400 muted，1px 上边线                                         | `text-caption`                                      |

- 左右 padding **16**（`px-4`），区块之间 **16**。
- 不允许出现：促销卡、登录入口、"New" 角标、任何外链。
- 主操作**永远只有一个**（翻译），其余是 ghost。

### 2.2 设置页 — 侧边栏 232 + 内容 880

| 区块       | 规格                                                                                                                               |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 侧边栏     | 232px 固定；分组标题 12/400 muted；项 30px 高、8px 圆角、13/400；**当前项**：13/500 + `--rf-muted` 底 + 左缘 2px `--rf-brand` 竖条 |
| 内容列     | 最大 1024px（`max-w-5xl` 已有，不动），左右 padding 24/32/56（`px-6 md:px-8 lg:px-14`，已有，不动）                                |
| 分组       | 组标题 15/500；组内行 44（单行）/ 52（带说明），行间 1px `--rf-border`，**无卡片无阴影**                                           |
| 行控件     | 右对齐，宽度不固定；switch / select / segmented 三选一                                                                             |
| 侧边栏底部 | **只有版本号**，无卡片、无请求                                                                                                     |

### 2.3 正文双语区（读本层）

| 项       | 值                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 纸面     | `--rf-reader-paper`（浅 #FBFAF7 / 深 #14130F），3px 圆角                                                                        |
| 中文正文 | `--text-reader` 16px / 1.85 / 400 / 衬线                                                                                        |
| 英文原文 | `--text-heading` 15px / 1.72 / 400 / 衬线 / 不透明度 0.72                                                                       |
| 字族     | `"Songti SC", "Noto Serif SC", Georgia, serif` —— **系统字体，零新依赖**                                                        |
| 荧光笔   | **planned，本轮不落地**（§1.6）—— 术语命中处 `linear-gradient(transparent 58%, var(--rf-reader-highlight) 58%)`，**只划不填充** |
| 列宽     | 62 个字符（约 620px），超过就换行，不做多栏                                                                                     |

**只在这两个地方用**：网页翻译的正文双语对照区、翻译中心的输出区。

### 2.4 字幕浮层（玻璃层）

| 项     | 值                                                                                                                         |
| ------ | -------------------------------------------------------------------------------------------------------------------------- |
| 容器   | **填充走用户设置 `backgroundOpacity`（默认 75%，范围 0–100），不是 `--rf-glass-fill`**（`subtitles-view.tsx:28` 内联 `rgba(0,0,0,opacity/100)`）；描边 1px `--rf-glass-line`、`backdrop-filter: blur(18px) saturate(150%)`、`--rf-glass-highlight`、14px 圆角走 token |
| 原文行 | **默认字号 = 0.03 × 视频高度**（`use-vertical-drag.ts:120`；620px 高视频实测 **18.6px**），`--rf-subtitle-font-size` = `fontScale`%（默认 100，范围 30–150）；字重默认 **400**（300–700）；颜色默认 **`#FFFFFF`**；字族默认 `system`（`subtitles.ts:189-199`） |
| 译文行 | 取 `style.translation.*`，**默认与原文行完全相同** → 双语默认**同字号、同字重、同色**，只靠上下顺序区分（`translationPosition` 决定谁在上） |
| 宽度   | `max-width: min(560px, 82%)`，居中                                                                                         |
| 内边距 | 6px 18px                                                                                                                   |
| 阴影   | `0 12px 32px -12px oklch(0 0 0 / 55%)` —— 字幕必须从画面上"浮起来"，这条阴影不可省                                         |

**对比度数字只在默认 75% 成立。** §7 的白字 / muted / dim 对比度都是以「`backgroundOpacity = 75` + 纯白画面」为底测得的（实测填充合成 (64,64,64)：白 10.37:1、muted 7.63:1、dim 5.58:1）。它是用户可调项，调到 0 时白字直接压在白画面上（1:1）。**别把 4.5:1 当成任意 opacity 都成立**；改默认值或给下限，都要重测。

**双语没有字级差，这是现状，不是遗漏。** 旧版这里写的「中文 20/500、英文 13/`--rf-glass-foreground-muted`」从未落地——实测两行同字号、同字重、同色（620px 高视频：18.6px / 400 / #FFFFFF）。2026-11-27 裁定按实测改写，**不返工实现**。`--rf-glass-foreground-muted` 因此不再是副字幕色，它现在只用于面板关闭钮这类次级图标。要不要给译文降一档是产品取舍，记在下一版；真要做，得先解决它和「用户可调字号 / 字重 / 颜色」谁优先。

**字体不换衬线。** 21px 宋体在动态画面上比同尺寸无衬线轻一档，而字幕是"1 秒读完"的场景。这条我改过一次判断，见 §8。

### 2.5 字幕设置面板（玻璃层）

| 项         | 值                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| 容器       | 描边 / 模糊 / 高光 / 圆角同 §2.4；**填充是 `--rf-glass-fill`**（面板没有用户不透明度设置），`--rf-glass-radius-panel` 18px，宽 272px，`w-[min(17rem,calc(100cqw-2rem))]`（已有，不动）      |
| 头部       | 28px：返回圆钮 22px + 标题 12/500                                                                        |
| 行         | 34px：标签 12.5→**13**/400 + 值 12/`--rf-glass-foreground-dim`                                           |
| 开关       | 关闭 = `--rf-glass-control-border` 1px 描边 + 62% 白滑块；打开 = `--rf-lemon-450` 实底 + 深色滑块        |
| 底部       | 两枚按钮 28px：次「重置」+ 主「完成」（柠檬实底 + `#201A06` 文字）                                       |
| **必须删** | `panel-shell.tsx` 里 `bg-popover` + `backdrop-blur-2xl` 的组合 —— 不透明底上做模糊是**死模糊**，白烧 GPU |

### 2.6 选区翻译浮层（工具层实底）

**不是玻璃。** 选区浮层落在任意页面上，背后背景不可预期；用 `backdrop-filter` 既保证不了对比度，也是白烧 GPU。

完整规格见 `docs/superpowers/specs/2026-11-27-selection-popup-spec.md`（M2，形态甲：选中 → 浮层 → 点翻译 → 译文）。本节的旧「32 高工具栏」描述已作废，摘要：

- 材质：`--rf-glass-fill-solid` 实底 + 1px `--rf-glass-line-strong`（22%）+ `--rf-glass-highlight` + `0 12px 32px -12px oklch(0 0 0/55%)`，8px 圆角，**不出现 `backdrop-filter`**，`.dark` 不覆盖。
- 触发器 32 高（图标 14 + 文字 13/500）；翻译卡宽 `min(360px, 100vw−16px)`；原文 13/1.5 dim 两行截断，译文 15/1.6 白。
- **柠檬不出现**在这一层：单一动作面不需要品牌点（原「左侧 6px 圆点」随旧工具栏废弃）。
- 与页面浮动按钮同一材质；浮动按钮仍用 `--rf-glass-line`（14%），浮层用 `--rf-glass-line-strong`（22%）——浮层更大，且深色页上这条线是唯一分界。

**页面浮动按钮用同一套实底**（不用 `backdrop-filter`）；浮动按钮外侧的关闭/锁定/设置三个控件同规则：`bg-[var(--rf-glass-fill-solid)] text-[var(--rf-glass-foreground)] rounded-full`。它们裸着浮在页面上时是 `text-neutral-300`，浅色页面上 1.4:1，等于看不见；**背景不可预期就不借背景**。配套改 `floating-button/__tests__/index.test.tsx` 的 7 条断言（`:207 :210 :211 :233 :236 :237 :253`）的字符串，**断言行为保留**。

### 2.7 翻译中心

- 输入区、输出区 = 读本层（§2.3）。
- 工具栏、按钮、标签 = 工具层。
- 同一个界面里两层并存是**允许的**：文字区用读本，控件用工具。这是分层混用的本意。

### 2.8 markdown 渲染（字幕侧栏的 AI 总结）— 影子根 UI，用 `--rf-*`

`MarkdownRenderer`（`src/components/markdown-renderer.tsx`）全仓唯一调用点是字幕侧栏的总结区（`subtitles.content/ui/subtitles-sidebar/sections/summary.tsx:88/:140/:164`），而侧栏由 `createReactShadowHost` 挂载、注入 `theme.css?inline`（`mount-subtitles-sidebar.tsx:2/:51/:58`）。**所以它用 `--rf-*`，不是 `--read-frog-*`。**

| 元素       | 类                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------- |
| h1         | `mt-6 mb-4 border-b border-border pb-2 text-heading font-medium text-foreground first:mt-0` |
| h2         | `mt-5 mb-3 text-heading font-medium text-foreground first:mt-0`                             |
| h3         | `mt-4 mb-2 text-body font-medium text-foreground first:mt-0`                                |
| h4         | `mt-4 mb-2 text-body text-muted-foreground first:mt-0`                                      |
| p          | `mt-3 mb-3 text-body text-foreground first:mt-0`                                            |
| li 圆点    | `bg-muted-foreground/40`，`h-1.5 w-1.5 rounded-full`                                        |
| strong     | `font-semibold`（600 —— 读本层例外，见 §1.3）                                               |
| em         | `font-medium not-italic`（可选 `text-emphasis: dot`，**不作默认**）                         |
| blockquote | `border-l-2 border-muted-foreground/40 py-1 pl-3 text-body text-foreground`，**无底色**     |

**两条硬规矩**：

1. **h1–h4 一律不带装饰圆点。** 层级由 h1 的下边线 + 字重 + 文字色表达。
2. **`strong` / `em` / `blockquote` 一律无底色、无内边距、无圆角。** 块级背景（翻译样式）已经上过色了，再叠一层就是两层底。

---

## 3. 三个硬伤的最终修法

> 与方向无关，任何情况下都必须改。三条可以一个 PR，也可以拆三个。

### 修 1｜设置页首屏的官网促销卡

**现状**：打开设置页约 1.5 秒后，一张从 `readfrog.app` 拉的促销卡自动弹出压在左侧导航上。

| #   | 位置                                                          | 动作                                                                                         |
| --- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1.1 | `src/entrypoints/options/app-sidebar/whats-new-footer.tsx:43` | 删。这行 `getLatestBlogDate(`${env.WXT_WEBSITE_URL}/api/blog/latest`, …)` 是设置页唯一的外呼 |
| 1.2 | 同文件 `:95`                                                  | 删。`openPopover()` —— 自动展开就是它                                                        |
| 1.3 | 整个 `whats-new-footer.tsx`                                   | 删；`app-sidebar/index.tsx:19` 的 import 与 `:49` 的 `<WhatsNewFooter />` 一并删             |
| 1.4 | `src/entrypoints/popup/components/use-latest-blog-post.ts:30` | 删。popup「更多」菜单里的第二处 `WXT_WEBSITE_URL` 请求                                       |
| 1.5 | `.../app-sidebar/__tests__/whats-new-footer.test.tsx`         | 随组件删                                                                                     |
| 1.6 | `src/utils/blog.ts`                                           | 1.3/1.4 之后 `grep -rn "getLatestBlogDate" src` 应为空，再删                                 |

**若想保留「更新日志」入口**：用 `chrome.runtime.getManifest().version` 显示版本号，链到仓库里的 `CHANGELOG.md`。零请求。

**验收**：DevTools Network 过滤 `readfrog.app`，打开设置页 30 秒 → **0 条请求**；侧边栏底部无卡片。

### 修 2｜popup 语言选择器默认就截断

**现状实测**（320px）：渲染成「英语 (Engl…」「简体中文 (…」—— **默认状态就截断**，不是边界情况。

**根因不在宽度。** 根因是 `language-labels.ts:17-19` 对 CJK 目标语言恒等地产生重复括注：`getLanguageLabel('zh-CN')` → `「简体中文 (简体中文)」`。三层一起改：

| #   | 位置                                    | 现值                                                                  | 应为值                                                                                                  |
| --- | --------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 2.1 | `src/utils/language-labels.ts:17-19`    | `` return `${getLanguageName(code)} (${getLanguageEndonym(code)})` `` | `` const n = getLanguageName(code), e = getLanguageEndonym(code); return n === e ? n : `${n} (${e})` `` |
| 2.2 | `language-options-selector.tsx:104-106` | 源语言标签后缀 `` `${label} (auto)` ``                                | 去掉 ` (auto)`（副标题已写「自动检测」，重复）                                                          |
| 2.3 | 同文件 `:32`                            | `"!h-14 w-30 rounded-lg pr-2 gap-1 justify-between bg-transparent"`   | `"!h-14 w-full min-w-0 rounded-lg pr-2 gap-1 justify-between bg-transparent"`（`w-30` = 固定 120px）    |
| 2.4 | 同文件 `:111`                           | `<div className="flex items-center justify-between">`                 | `<div className="grid grid-cols-[minmax(0,1fr)_16px_minmax(0,1fr)] items-center gap-2">`                |
| 2.5 | 同文件 `:142`                           | `className="h-4 w-4 text-neutral-500"`                                | `className="h-4 w-4 justify-self-center text-muted-foreground"`                                         |
| 2.6 | 同文件 `:59`                            | `text-sm text-neutral-500`                                            | `text-caption text-muted-foreground`                                                                    |
| 2.7 | 同文件 `:176`                           | `bg-neutral-200 … dark:bg-neutral-800`                                | `bg-muted`                                                                                              |

**算一遍**（popup 口径；注意下表「每格 120px」是 `w-30` 的固定宽，不是算出来的格子宽 —— hub 的格子宽另见下文「M1 落点迁移」）：320 减去左右 padding 后，两列等分减箭头 16、减 gap 16：

| padding           | 每格  | 扣 `pr-2` 8 与 chevron 16 后可用 | 结论                            |
| ----------------- | ----- | -------------------------------- | ------------------------------- |
| 24（现状 `px-6`） | 120px | **96px**                         | 够：最长「英语 (English)」≈76px |
| 16（§2.1 的目标） | 128px | **104px**                        | 更宽裕                          |

- 2.1 之前「简体中文 (简体中文)」13px ≈ 117px → 两种 padding 下都溢出。
- 2.1 之后「简体中文」≈ 52px、「英语 (English)」≈ 76px → 都在 96px 内，**零截断**。

**所以这个修复不依赖 padding 从 24 收到 16**，两步可以分开做、分开验收。

`truncate` 保留，只作长语言名（如「巴西葡萄牙语 (Português do Brasil)」）的兜底。

**验收**：320px 下源/目标两格**零截断**（必过名单见下，条件：窄宽度时堆叠）；切自动检测时标签不再变长。

**M1 落点迁移（2026-11-26 核）**：上表 2.2–2.7 指向的 `src/entrypoints/popup/components/language-options-selector.tsx` **在 M1 树里已不存在**（M1 把 popup 拆到只剩 `popup-app.tsx`，语言选择整体搬到翻译中心）。语言格现在唯一的宿主是：

- `src/entrypoints/translation-hub/components/language-control-panel.tsx` —— 两格 + 中间交换按钮的结构（`flex w-full items-center gap-3` + 两个 `min-w-0 flex-1` + 32px 图标按钮）
- `src/entrypoints/translation-hub/components/searchable-language-selector.tsx`
- `src/components/language-combobox.tsx` —— 截断点在 `<span className="min-w-0 flex-1 truncate">`

已落地：2.1（`language-labels.ts` 的 `name === endonym` 去重）在六步分支上已生效；「 (auto)」后缀在 hub 不存在（hub 用 `AutoBadge` 徽标 `bg-muted px-1 text-caption`，且只在选项列表里，六步分支的 trigger 不渲染它）。

**hub 的格子宽要重算（2026-11-26 实测，`text-body` 13px，Inter + 系统 CJK）**：

| 量                   | 320px 视口，两格并排 | 算式                                                         |
| -------------------- | -------------------- | ------------------------------------------------------------ |
| 容器内宽             | 272px                | 320 − `px-6` 24×2                                            |
| 每格（trigger）      | **108px**            | (272 − 交换按钮 `size-8` 32 − `gap-3` 12×2) / 2              |
| 标签可用宽           | **60px**             | 108 − `px-3` 24 − 边框 2 − `gap-1.5` 6 − chevron `size-4` 16 |
| 320px 视口，**堆叠** | **224px**            | 272 − 48（trigger 占满一行）                                 |

标签自然宽：英语 (English) **83.5** · 简体中文 **52** · 日语 (日本語) **78.1** · 巴西葡萄牙语 (Português do Brasil) **211.2** · 全库 180 条唯一名里最长的是科米-彼尔米亚克语 (Перем Коми кыв) **229.4**。

**结论（与旧稿相反，按实测翻盘）**：**320px 两格并排做不到必过名单** —— 60px 只放得下「简体中文」（余 8px），「英语 (English)」溢出 23.5px、「日语 (日本語)」溢出 18.1px；180 条里只有 1 条能进 60px。所以 **320px 零截断的前提是窄宽度堆叠**（堆叠后 224px，180 条里 179 条放得下，只有最长那条溢出 5.4px）。

**并排的最低门槛**：标签可用宽 ≥ 94px（「英语 (English)」留 10px 余量）→ 面板 ≥ 340px ≈ 视口 ≥ 388px（`px-6`）。低于这个宽度必须堆叠。反过来说，只要不并排，320px 也够。

**断点（UI/UX 设计已定）**：**容器 ≥ 360px 并排（标签可用宽 104）、< 360px 堆叠（224）**。实现用**容器查询**，挂在减掉 padding 后的那个元素上；退路是 `@media (min-width: 408px)`（= 360 + `px-6` 48），两者等价。360 高于「面板 ≥ 340」的硬下限，为 Windows 字体 3–5% 的度量差留余量，不冲突。

**必过名单（§3 修 2 的口径，§7 按此改写）**：零截断只保证 **「英语 (English)」（83.5）· 「简体中文」（52）· 「日语 (日本語)」（78.1）**。注意语言名是「中文名 (本地名)」的合并串 —— 写「日本語」是错的，实际渲染是「日语 (日本語)」。其余 177 条（含「巴西葡萄牙语 (Português do Brasil)」211.2）允许 `truncate` 兜底，但必须能用 `title` / `aria-label` 拿到全名。**禁止**缩字号、砍 endonym 来换空间。

### 修 3｜开关关闭态对比度 1.2:1

**现状实测**：轨道 `--rf-input`（= neutral-200，`oklch(0.922)`）上放纯白滑块 → **1.2:1**；轨道对页面白 1.06:1。等于关闭态只能靠滑块位置推断，看不出控件边界。

| #   | 位置                                       | 现值                                                      | 应为值                                                                                          |
| --- | ------------------------------------------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 3.1 | `theme.css` `:root` 语义层                 | —                                                         | 新增 `--rf-control-border: oklch(0.62 0 0)`（§1.6）                                             |
| 3.2 | `theme.css` `.dark`                        | —                                                         | 新增 `--rf-control-border: oklch(0.72 0 0)`                                                     |
| 3.3 | `src/components/ui/base-ui/switch.tsx:183` | `data-unchecked:bg-input dark:data-unchecked:bg-input/80` | `data-unchecked:bg-transparent data-unchecked:border-[color:var(--rf-control-border)]`          |
| 3.4 | 同文件 `:207`                              | `className="… rounded-full bg-white"`                     | `className="… rounded-full bg-[var(--rf-control-border)] group-data-[checked]/switch:bg-white"` |

效果：关闭 = 透明底 + 1px 描边 + 中灰实心滑块（边界 3.6:1）；打开 = 矢车菊填充 + 白滑块（不变）。

> **不要改 `--rf-input`。** 它同时是 Input / Select 的边框色，改它会连锁影响所有输入框。新增一个专用 token 是唯一安全的做法。

**验收**：关闭态截图，量「描边像素 vs 页面底色」≥ 3:1；**灰阶打印出来仍能看出开关的坑位**（这条比数字更能抓住问题）。

---

## 4. 保持原样清单 —— 以下东西不要动

实现的人最容易"顺手统一"掉的就是这些。它们是有意为之的：

| 东西                                                               | 位置                          | 为什么不能动                                                                                                          |
| ------------------------------------------------------------------ | ----------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `--rf-elevation-ink` / `--rf-elevation-strength`（浅 1、深 **8**） | `theme.css:398-399` / `.dark` | 暗色把不透明度乘 8 是让"同一个投影"在近黑页面上仍然读得出来。改成 1 会让所有弹层在暗色下**消失**                      |
| 三套 bevel（`--rf-primary/brand/accent-bevel`）                    | `theme.css` 语义层            | 实心按钮的立体感来自这四层（顶部高光 + 上溢光 + 底部暗边 + 落影）。这是全套系统里唯一的"材质"细节，删了按钮会变成色块 |
| `--rf-input`                                                       | `theme.css`                   | 同时是 Input/Select 边框。开关的问题用新 token 解，不要改它                                                           |
| lemon / cornflower 色阶（含 450/550/650 半步）                     | `theme.css:235-268`           | 450/550/650 是按明暗两套品牌色反推出来的，改任何一个都会让某一侧的对比度掉下去                                        |
| `--rf-subtitle-color/font-family/font-size/font-weight`            | `subtitle-lines.css:16-19`    | 这四个是**用户设置**写进来的内联变量，不是主题 token。玻璃层只包容器，不接管字号                                      |
| `glass-badge.css` 的 liquid-glass 变体                             | `src/assets/styles/`          | 宿主页面上的商店角标，与本次浮层无关，不要合并                                                                        |
| `translation-node-preset.css` 的语言字族                           | 同目录                        | 每种语言的正文要用该语言的正确字体，与读本层不冲突                                                                    |
| `options/style.css` 的 `--rf-field-pill-*`                         | 同目录                        | Layout 编辑器的字段胶囊，颜色来自 accent，正常                                                                        |
| `.dark` 的表面层级（card=900 / popover=900 / background=950）      | `theme.css` `.dark`           | 暗色下 card 比 background **亮**是刻意的（近黑页面上"浮起来"= 变亮），不要按浅色逻辑反过来                            |

---

## 5. 落地顺序（六步，每步可独立验收）

顺序不能换：**token 先行，界面后改**。反过来做会出现"改了一半、整站字号回落到 16px"的中间状态。

| 步    | 做什么                                                                                                                                                                             | 改动量              | 验收                                                                                                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1** | 只加 token：`--rf-control-border`、5 个 `--text-*`、读本 3 个、玻璃 12 个                                                                                                          | 纯新增              | `pnpm build` 通过，**界面零变化**（截图 diff 为空）                                                                                                                                  |
| **2** | 三个硬伤（§3）                                                                                                                                                                     | 3 个 PR 或 1 个     | §3 各自的验收                                                                                                                                                                        |
| **3** | 字号收敛：按 §1.1 映射表全量替换，然后**才**加 `--text-*: initial`                                                                                                                 | 338 处              | `grep -rE "text-(xs\|sm\|base\|lg\|xl\|2xl)\b" src` = 0                                                                                                                              |
| **4** | 圆角收敛：`--rf-radius` 改 8px，全量换 `rounded-lg`，然后**才**加 `--radius-*: initial`                                                                                            | 113 处              | `grep -rE "rounded-(sm\|md\|xl\|2xl\|3xl\|4xl\|\[)" src` = 0（玻璃 `rounded-[var(--rf-glass-radius-pill)]` 与 preview 除外；**本仓库没有 eslint，只有 oxlint**，白名单写在门脚本里） |
| **5** | 间距收敛（54 处 padding/margin）+ 删 `options/style.css` 的 16px reset                                                                                                             | 54 处               | popup 与设置页**同组件同字号**（截图并排）                                                                                                                                           |
| **6** | 玻璃层落地 → 工具层实底收回：新增 token → 改造 `panel-shell.tsx`（删死模糊）→ 字幕框 → 播放器翻译按钮（玻璃）；**选区浮层与页面浮动按钮改成 `--rf-glass-fill-solid` 实底**（§2.6） | content script 四处 | §7 的对比度在最亮一帧上达标；选区浮层/浮动按钮**不出现 `backdrop-filter`**                                                                                                           |

**第 3、4 步的顺序是硬要求**：先迁移所有用法，**最后一步才**把旧 token 设为 `initial`。反过来的话，中间状态的构建会有一半文字回落到浏览器默认 16px。

**第 5 步的隐藏收益**：`options/style.css` 里那句 `font-size: initial /* reset to 16px */` 之所以存在，是因为 Chrome 给扩展页注入 `body{font-size:75%}`，popup 是 12px 而设置页被强制拉回 16px。**同一个组件在两个页面字号不同**，是"11 种字号组合"的真正来源。字号全部 token 化之后，这句 reset 可以删，两个页面共用 13px 基准。

---

## 6. 最容易做歪的六处

1. **改 `--rf-input` 而不是新增 `--rf-control-border`** → 所有输入框边框一起变深，连锁一整片。这是本次最容易犯的错。
2. **在 `.dark` 里覆盖玻璃 token** → 玻璃叠在别人的页面上，与主题无关。写进 `.dark` 会让暗色用户看到两种不同的浮层。
3. **`text-base` 一律改 `text-body`** → 对话框标题会塌成正文大小。22 处要逐处看：标题类 → `text-heading`，正文类 → `text-body`。
4. **先设 `initial` 再迁移** → 中间构建整站文字回落 16px，看起来像"全部样式失效"。
5. **把 `*-preview.tsx` 里的 15px 也收敛掉** → 预览是在**模拟宿主页面**（选词工具条、浮动按钮），收敛后预览会失真，用户就判断不了效果。preview 文件豁免。
6. **给静态卡片加阴影来"补层次"** → 工具方向的分层只有 1px 线。觉得平就加间距，不要加阴影。

---

## 7. 验收清单

实现完成、提 PR 前逐条跑（`scripts/check-ui-gates.sh` 是这五条的自动化版本，一命令判 0/1）：

```bash
# 门 1 字号已收敛（应为 0；preview 除外）
# 与门 2 同构：排除走 grep 自己的文件选择（--exclude），别挂输出管道
#   `| grep -v preview`（原因见门 2 注释）。
grep -rnE 'text-(xs|sm|base|lg|xl|2xl)\b' src --include='*.tsx' --exclude='*preview*' | wc -l

# 门 2 圆角已收敛（目标 0；玻璃 pill/box/panel 与 preview 除外）
# 六步分支（3541617d）现状 1：subtitles-sidebar/sidebar-shell.tsx:18 的 rounded-[20px]
#   + bg-popover/90 + backdrop-blur-2xl 死模糊，不在任何玻璃规格内，无豁免资格，待修。
# 排除必须由 grep 自己完成（文件选择 / 内容匹配），不能靠输出里的路径匹配 ——
#   按路径排除时加个 -h 就静默失效（实测 0 变 4）。另：`--` 只能放在末尾那条 grep
#   的 pattern 前（其 pattern 以 - 开头）；放在第一条 pattern 前会把后面的
#   --include/--exclude 当文件名（ugrep 会警告并忽略）。
grep -rnE 'rounded-(sm|md|xl|2xl|3xl|4xl|\[)' src --include='*.tsx' --exclude='*preview*' | grep -vE -- '--rf-glass-radius-(pill|box|panel)' | wc -l

# 门 3 主题中性裸色已收回语义层（应为 0；M1 树基线 51 → 六步分支 45）
grep -rhoE "\b(text|bg|border)-(neutral|slate|zinc|gray)-[0-9]+" src --include="*.tsx" | wc -l

# 门 4 / U4 读本层（已定义的必须被引用）—— 判据全文见下方口径修正第 2 条
# 只匹配行尾带冒号的定义行：@theme inline 里的 `--color-reader-X: var(--rf-reader-X)`
# 是引用不是定义，算进来的话，一个只被引用、从未定义过的 token 会变成假红。
defined=$(grep -ohE -- "--rf-reader-[a-z-]+[[:space:]]*:" src/assets/styles/theme.css | sed 's/[[:space:]]*:$//' | sort -u)
[ -n "$defined" ] || { echo "已定义读本 token 数为 0（防空判）"; exit 1; }
for t in $defined; do
  n=$(grep -rhoE "var\($t\)|(bg|text|border|fill|stroke)-${t#--rf-}" src --include="*.ts" --include="*.tsx" | wc -l)
  [ "$n" -ge 1 ] || { echo "未被引用: $t"; exit 1; }
done

# 门 5 零外部请求（应为 0）
grep -rn "WXT_WEBSITE_URL" src --include="*.ts" --include="*.tsx" | wc -l
```

**四条口径修正（2026-11-26 裁定）**：

1. **门 3 的基线是 45，目标 0，不是「≤10」。** 原来写的 110 是上游 read-frog 的基线；M1 删掉 598 个文件后，M1 树基线是 **51**（`1cba7a33`），六步分支上是 **45**。写成 ≤10 有两个问题：那 10 处会以「过了门」的名义永久留下硬编码色；而这条 grep 只抓 `neutral|slate|zinc|gray`，`bg-white` / `bg-blue-50` / `border-blue-500` / `bg-black/75` 全漏（tsx 全调色板裸色实际 37 行），≤10 不是一个能表示「清零」的数。**存量 45 处主题中性色全部收回语义层**，目标 0。
2. **门 4 / U4 读本层（§7：已定义的必须被引用）**

   > 从 `theme.css` 读出**已定义**的读本 token；**每一个已定义的 token** 在 `src/**/*.{ts,tsx}` 里至少一个引用（认 `var(--rf-reader-X)` 字面或 `(bg|text|border|fill|stroke)-reader-X` 映射类名，**不扫 css**）。**已定义数必须 ≥1**（防空判）。未落地的读本 token **不保留在 `theme.css`**，在 §1.6 登记为 planned。

   附注：`--rf-reader-paper` / `--rf-reader-ink` 是已定义且已接线的（翻译中心输出区的纸面与墨色）。`--rf-reader-highlight` 已按 U4 裁定移出 `theme.css`，在 §1.6 登记为 planned —— 术语只进提示词、输出里不标记任何术语，**没有产品表面**，硬找一处引用就是为过门写死代码。

3. **门 2 的排除项按 token 精确匹配**（`--rf-glass-radius-pill`），不要按文件排除整个 `selection-toolbar` —— 否则同文件里的真违规会被一起放过。
4. **门测效果，不测写法；更不能为了好数而规定写法。** 上面这几条 grep 全是**粗筛**：它们能排除「完全没接线」，但证明不了「这一层真的存在」。如果实现不得不换一种写法才能让 grep 数到，那是门在指挥实现，不是实现在满足门（门 4 原先只 grep `*.tsx` 里的 `var(--rf-reader-*)` 字面，用 `@theme inline` 映射类名写的就会被误判为 0——已按此改为两种写法都认）。所以每一层的最终判定永远是 §7 走查里的**真实截图**；grep 只决定「要不要去看这一眼」。

界面逐条走查（浅色 + 深色各一遍）：

- [ ] 对比度：正文 ≥ 4.5:1，控件边界 ≥ 3:1（开关关闭态、Select 边框、分段控件未选中项）
- [ ] 间距节奏：随机取三个区块，所有 padding/margin 都是 4 的倍数
- [ ] 圆角：随机取三处，都是 8px（玻璃除外）
- [ ] 长文本：语言格零截断 —— 必过名单「英语 (English)」「简体中文」「日语 (日本語)」（**320px 必须堆叠**；两格并排只在面板 ≥ 340px 时允许，算法见 §3 修 2 的 M1 落点迁移）；其余 177 条允许 truncate 兜底，但 `title` / `aria-label` 要有全名
- [ ] 窄屏：popup 320px 无横向滚动；设置页 1280px 下侧边栏不被挤压
- [ ] 空 / 加载 / 错误三态：每个列表页都有；错误态文案说"怎么办"，不说"出错了"
- [ ] 暗色：开关、分割线、弹层三个层级仍可分
- [ ] 灰阶：截图转灰度，开关状态仍可辨
- [ ] 玻璃：在**最亮的一帧**（= 纯白宿主页）上量，三档文字 ≥ 4.5:1、控件边界 ≥ 4:1（算法与四个数见 §1.9）

---

## 8. 明确不成立的地方（不要做）

这三条是我做过稿子、看过真实渲染之后判定不成立的。写在这里是为了防止后来的人重新"发现"它们：

1. **玻璃不能用在 320px 的 popup 里。** 玻璃叠玻璃 = 灰糊，模糊和边框会吃掉本来就不多的对比度。玻璃只用于 content script 里**静止且背景可预期**的浮层 —— 字幕、字幕设置面板、播放器里的翻译按钮；会被拖动或背景不可预期的（页面浮动按钮、选区浮层）用工具层实底，见 §1.9。
2. **字幕不换衬线。** 我第一版报告写过「读本让字幕变好」，做出来看是错的：21px 宋体在动态画面上比同尺寸无衬线轻一档，而字幕是 1 秒读完的场景。**读本只用于整段正文。**
3. **读本不能用在控件标签上。** 13px 衬线能认，但比同尺寸无衬线轻一档，塞进按钮和标签会整片发虚。读本的下限是 15px 且必须是成段文字。

---

## 附：与设计文档的关系

`2026-11-26-frog-lite-design.md` §10 的打磨标准里写了「字幕字号/描边/背景/位置可调」「3 步引导」「所有空/加载/错误态」「README」。本规格**不覆盖**这四项中的引导、错误态文案与 README，只覆盖视觉与 token 层。这四项另开规格。
