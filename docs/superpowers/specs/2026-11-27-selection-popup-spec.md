# 陪读蛙 Lite — M2 极简选区翻译浮层规格（形态甲）

- 日期：2026-11-27
- 状态：**形态已定（甲），待实现**。实现方按本文件做，不需要再回来问设计。
- 依据：`docs/superpowers/specs/2026-11-26-frog-lite-design.md` §4.6 / §5.1:195；`docs/superpowers/specs/2026-11-26-frog-lite-ui-spec.md` §0 / §1.9 / §2.6（**本文件取代 §2.6 的容器描述**）
- 截图：5 张 2x（浅/深宿主页、六态 ×2、360 视口；纯白页 = 最亮帧基准）见 item 55 附件；可点 HTML 源文件在 UI/UX 设计 bot 的 home `design/2026-11-27-selection-popup/`，二进制图不进仓库
- 与 B2 的关系：B2 的选区删除清单按本规格出；本规格只管「选区 → 浮层 → 译文」这一条，不涉及正文翻译。

---

## 0. 形态结论

**甲：选中文字 → 32px「翻译」小浮层 → 点它（或快捷键）→ 翻译卡 → 译文。**

乙（选中即翻）不采纳，三条理由：

1. 设计 §5.1:195 原文就是「选中 → 浮层 → 译文」三段，乙等于改设计；
2. 乙删掉「要不要翻」这一步，代价是每一次拖选（复制、引用、划词搜索）都发一次模型请求——费用、延迟、隐私都不可控，而选区翻译没有撤销；
3. 乙的「原位出译文」要往任意选区所在的页面 DOM 写节点，10 个真实站点遇到 flex/grid/绝对定位/输入框就会变形，与 M2 验收「不破坏原页面布局」冲突。

另外：乙**不省**四态那部分代码——加载/流式/错误/未配置在乙里一样要画、一样要占位，只是没有那颗按钮。差别是触发与意图，不是行数。

---

## 1. 流程

```
pointerup（有非空选区）→ 触发器
  ├─ click「翻译」/ 按快捷键 → 卡片：loading
  │     ├─ 首个 chunk → streaming → 流结束 → success
  │     ├─ 请求失败 → error ──「重试」──→ loading
  │     └─ 预检失败 → no-provider ──「打开设置」──→ 打开设置页（卡片关闭）
  └─ Esc / 浮层外 pointerdown / 选区被清除 / 选区离开视口（隐藏，不关）→ 关闭
```

单实例：任何时刻最多一个浮层；新的选择替换旧的，不叠加。

---

## 2. 交互规则

### 2.1 出现

| 场景                               | 行为                                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 鼠标 / 触控板 / 触屏拖选           | 指针抬起（现有实现监听 `document` 的 `mouseup`，触屏由浏览器合成）的下一帧读取选区；非空且非纯空白 → 在选区结束端出现触发器 |
| 双击选词 / 三击选段                | 同上（它们也以 pointerup 结束）                                                                                             |
| 输入框 / textarea 内选区           | 支持（沿用现有 `SelectionSnapshot.textControl`）                                                                            |
| 纯键盘选择（Shift+方向键、Ctrl+A） | **不**弹触发器（浮层会打断键盘操作）；用快捷键直接翻译                                                                      |
| 纯空白 / 图片 / 折叠光标           | 不出现                                                                                                                      |
| 触发器或卡片内点击                 | 不关闭、不清选区、不重复触发                                                                                                |

- 触发器出现时不抢焦点、不清选区。
- **选中不自动翻译**：请求只发生在点击「翻译」或按快捷键之后。

### 2.2 位置与跟随

- **锚点 = 指针释放点**（选区结束端）。水平：从锚点 X 开始；向左拖选时右对齐到锚点。垂直：按拖选方向放在锚点外侧 20px（沿用 `positioning.ts` 的 `CURSOR_CLEARANCE`），选区边缘另留 8px（`SELECTION_CLEARANCE`）。
- 设置项 `selectionToolbar.placement`（`followDirection` / `above` / `below`）继续生效，语义不变。
- 卡片替换触发器时**用同一锚点、同一算法**，只是尺寸从 32×~70 变成 360×自适应；下方放不下、上方更宽裕 → 翻到上方（按卡片实测高度判断）。
- 视口夹取：距视口左右各 ≥ 8px，上下各 ≥ 8px；用 `visualViewport` 的矩形（页面缩放时同样成立）。
- 滚动 / resize / 页面缩放：跟随选区重算（rAF 节流）。
- **选区整体离开视口** → 浮层淡出（opacity 0，120ms），状态保留；回到视口淡入。不因滚动关闭。
- 窄视口：卡片宽 = `min(360px, 100vw − 16px)`，左右各留 8px，无横向滚动。

### 2.3 消失与替换

| 动作                                              | 结果                                                 |
| ------------------------------------------------- | ---------------------------------------------------- |
| Esc                                               | 关闭；焦点还给页面                                   |
| 浮层之外的 `pointerdown`                          | 立即关闭（不等 click）                               |
| 选区被清除（`selectionchange` 后 collapsed / 空） | 关闭                                                 |
| 再次选择别的文字                                  | 旧浮层关闭，新触发器出现在新选区（**替换，不叠加**） |
| 滚动到选区离开视口                                | 隐藏（不关闭，滚回即恢复）                           |
| 页面进入 iframe / 窗口失焦                        | 沿用现有处理（iframe 获焦时关闭）                    |
| 卡片打开时按快捷键                                | 用**当前选区**重开并重置为 loading（同一实例）       |

### 2.4 键盘与触控板

- 快捷键：沿用 `selectionToolbar.features.translate.shortcut`（默认 `Alt+T`）。快捷键对**键盘选择的文字**同样有效（现有 `useSelectionShortcuts` 已读实时选区）。
- 快捷键打开：跳过触发器，直接打开卡片进入 loading。
- 焦点：鼠标打开时触发器 `blur()`（现有做法），卡片**不抢焦点**，页面选区高亮保持可见；键盘打开时焦点移到卡片容器（`tabindex="-1"`，`role="dialog"`），Tab 依次到「复制 / 重试 / 打开设置」。不设焦点陷阱：Tab 出卡片不关闭。
- Esc 在卡片内、触发器上都关闭。
- 触控板：与鼠标同一路径（`mouseup`）；滚动不关闭。触屏不额外适配（Chrome 桌面扩展，触屏由浏览器合成鼠标事件）。

### 2.5 请求生命周期

- 翻译使用**指针释放时捕获的选区快照**，不在点击时重新读取实时选区（点击本身可能改变选区）。
- 卡片关闭 / Esc / 新选区 / 组件卸载 → **abort 进行中的请求**，不保留后台任务（流式端口一并断开）。
- 重试 = 用同一份快照重发；不改选区、不改语言、不换 provider。
- 请求进行中不显示复制按钮；Esc 可随时中止。
- 「打开设置」走 `sendMessage("openPage", { url })`（content script 不能用 `chrome.tabs`），目标是 `options.html#/api-providers`。

---

## 3. 状态

| 状态       | 进入条件                                        | 结构                                                          | 操作                 |
| ---------- | ----------------------------------------------- | ------------------------------------------------------------- | -------------------- |
| **触发**   | 选区出现                                        | 32px 触发器：图标 14 + 「翻译」13/500                         | 点击 / 快捷键 → 加载 |
| **加载**   | 点击或快捷键后立即                              | 原文 2 行 + spinner + 「翻译中…」                             | 无（Esc 关闭）       |
| **流式**   | 收到第一个 chunk                                | 原文 + 译文逐字 + 2×15 光标                                   | 无                   |
| **成功**   | 流结束                                          | 原文 + 译文 + 复制                                            | 复制                 |
| **错误**   | 请求失败                                        | 原文 + 错误标题/描述 + 「重试」（带 action 时多「打开设置」） | 重试 / 打开设置      |
| **未配置** | 预检 `providerUnavailable` / `providerDisabled` | 原文 + 标题/说明 + 「打开设置」                               | 打开设置（无重试）   |

### 3.1 加载

- 文案「翻译中…」；若模型上报 thinking，同一位置换成「思考中…」，首个 token 到达后进入流式。
- 卡片与触发器同锚点，出现即卡片尺寸（不保留按钮形态）。

### 3.2 流式

- 译文逐字追加；末尾 2px×15px 光标，`opacity 1 ↔ 0.2`、1s 循环（`prefers-reduced-motion` 下常亮）。
- **不自动滚动**：用户从第一行开始读，新 token 在下方自然增长；译文区超过 300px 后内部滚动。
- 流式期间不显示复制。

### 3.3 成功

- 译文完整显示，右下角一个 28×28 复制按钮（图标 14）。
- 复制成功：图标换成对勾 1.2s，`aria-label` 变「已复制」；不弹 toast，不位移。
- 不显示「重新生成」：重新划选同一段再点翻译即可（少一个按钮、少一个状态）。

### 3.4 错误

- 标题「翻译失败」；描述优先用服务端/网络返回的 message（如 `401 Invalid API key`、超时），没有可读信息时用兜底「请检查接口地址、Key 与模型名后重试。」
- 描述最多 6 行，超出内部滚动。
- 按钮：**「重试」永远有**（白底深字，主操作）；错误对象带 `action`（鉴权类）时，左侧多一个「打开设置」（描边次按钮）。
- 重试：清空错误 → loading → 用同一快照重发。

### 3.5 未配置 provider

- `providerUnavailable`：标题「未配置翻译模型」，说明「在设置里填好接口地址和 Key，就能翻译选中的文字。」
- `providerDisabled`：标题「翻译模型已停用」，说明「在设置里重新启用后即可翻译。」
- 只有「打开设置」（白底深字）；**不显示重试**——没配置，重试没有意义。

### 3.6 文案表（中文；实现走 i18n，优先复用现有 key）

| 位置       | 文案                                             |
| ---------- | ------------------------------------------------ |
| 触发器     | 翻译                                             |
| 加载       | 翻译中…（thinking：思考中…）                     |
| 成功操作   | 复制译文 / 已复制                                |
| 错误标题   | 翻译失败                                         |
| 错误兜底   | 请检查接口地址、Key 与模型名后重试。             |
| 重试       | 重试                                             |
| 未配置标题 | 未配置翻译模型                                   |
| 未配置说明 | 在设置里填好接口地址和 Key，就能翻译选中的文字。 |
| 停用标题   | 翻译模型已停用                                   |
| 停用说明   | 在设置里重新启用后即可翻译。                     |
| 打开设置   | 打开设置                                         |

现有可复用：`action.copy`、`translationHub.translating`、`translationHub.translationFailed`、`translationHub.translationFailedFallback`、`action.retry`；其余补 `selectionPopup.*`。

---

## 4. 视觉

### 4.1 材质：工具层实底，不是玻璃

选区浮层落在任意页面上，背后背景不可预期 → 按 §1.9 的铁律用**实底**，不用 `backdrop-filter`（实底上做模糊是死模糊，白烧 GPU）。

| 属性   | 值                                                             | 为什么                                                                                                    |
| ------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 背景   | `--rf-glass-fill-solid`（`oklch(0.19 0.008 285)` ≈ `#131317`） | 与页面浮动按钮同一材质；alpha=1，最坏情况（纯白页）可算                                                   |
| 边框   | 1px `--rf-glass-line-strong`（白 22%）                         | **比浮动按钮的 `--rf-glass-line`（14%）强一档**：卡片是落在任意页面上的最大暗面，深色页上这条线是唯一分界 |
| 内高光 | `--rf-glass-highlight`（inset 0 1px 0 白 16%）                 | 上缘浮起                                                                                                  |
| 阴影   | `0 12px 32px -12px oklch(0 0 0 / 55%)`                         | 与工具栏/浮动按钮同一档                                                                                   |
| 圆角   | 8px                                                            | 工具层唯一一档圆角                                                                                        |
| 主题   | **不随 `.dark` 覆盖**                                          | 浮层叠在别人的页面上，与主题无关                                                                          |

新增一个 token（加在 `theme.css` 的玻璃组里，`.dark` 不覆盖）：

```css
--rf-glass-danger: oklch(
  0.72 0.15 25
); /* 浮层错误图标；对实底 7.0:1。只在实底上用，75% 玻璃上不达标 */
```

**不用柠檬色。** 单一动作面不需要品牌点；§2.6 原先的「左侧 6px 柠檬圆点」随旧工具栏一起废弃（柠檬留给品牌印记与玻璃光源）。

### 4.2 尺寸与排版

| 元素        | 值                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------- |
| 触发器      | 高 32 · 内边距 `0 12` · 图标 14（stroke 1.6）· 文案 13/500 · 间距 6                                 |
| 卡片        | 宽 `min(360px, 100vw − 16px)` · 内边距 12 · 圆角 8                                                  |
| 原文引用    | 13/1.5 · `--rf-glass-foreground-dim` · 最多 2 行（`-webkit-line-clamp`）· `overflow-wrap: anywhere` |
| 原文 → 译文 | 间距 8                                                                                              |
| 译文        | 15/1.6/400 · 白 · `white-space: pre-wrap` · `max-height: 300px` 内部滚动 · 不自动滚                 |
| 滚动条      | `scrollbar-width: thin`；`scrollbar-color: oklch(1 0 0 / 25%) transparent`                          |
| 操作行      | 高 28 · 距译文 8 · 右对齐 · 间距 8                                                                  |
| 复制按钮    | 28×28 · 图标 14 · 透明底 · 白 82% · hover 白 8% 底                                                  |
| 卡片按钮    | 高 28 · 左右 10 · 12/500 · 圆角 8                                                                   |
| 主按钮      | 白底 `--rf-glass-foreground` · 文字 `--rf-glass-fill-solid`                                         |
| 次按钮      | 透明底 · 1px `--rf-glass-line-strong` · 白字                                                        |
| 错误标题    | 13/500 白 · 图标 14 `--rf-glass-danger` · 间距 6                                                    |
| 错误描述    | 12/1.5 · dim · 距标题 4 · 最多 6 行                                                                 |
| spinner     | 12px · 1.5px 环（白 25% + 顶部白）                                                                  |
| 光标        | 2×15 · 白 85%                                                                                       |
| 文字方向    | 原文/译文 `dir="auto"`，`unicode-bidi: plaintext`（目标语言是阿拉伯语/希伯来语时正确排版）          |

字重只用 400 / 500（§1.3）；行高跟随字号 token；间距 8/12（4 的倍数）。

### 4.3 对比度（解析值，最坏情况 = 纯白页）

浮层是实底，页面内容不参与合成，所以下面就是最终值：

| 前景                                 | 对 `#131317` | 要求                                                              |
| ------------------------------------ | ------------ | ----------------------------------------------------------------- |
| 白 `--rf-glass-foreground`           | **18.5:1**   | ≥ 4.5                                                             |
| `--rf-glass-foreground-muted`（82%） | **12.6:1**   | ≥ 4.5                                                             |
| `--rf-glass-foreground-dim`（66%）   | **8.5:1**    | ≥ 4.5                                                             |
| `--rf-glass-danger`                  | **7.0:1**    | ≥ 4.5                                                             |
| 白底按钮文字（深色 on 白）           | **18.5:1**   | ≥ 4.5                                                             |
| 焦点环（白 60%）                     | **7.2:1**    | ≥ 3                                                               |
| 边框（白 22%，非文字）               | 2.0:1 对底色 | 装饰边界，不受 3:1 约束；深色页上可辨（见截图 `states-dark.png`） |

纯白页是最亮的一帧；深色页上数值更高（文字），边界靠 22% 线与阴影（`scene-dark.png` 实测可见）。

### 4.4 动效

| 场景          | 时长          | 缓动     | 动什么                                          |
| ------------- | ------------- | -------- | ----------------------------------------------- |
| 触发器出现    | 100ms         | ease-out | opacity 0→1 + scale .98→1                       |
| 触发器 → 卡片 | 120ms         | ease-out | opacity + scale；**不做宽高形变**（形变会掉帧） |
| 关闭          | 80–100ms      | ease-out | opacity                                         |
| 流式光标      | 1s 循环       | steps(2) | opacity 1 ↔ 0.2                                 |
| spinner       | 0.8s 循环     | linear   | rotate                                          |
| 复制反馈      | 1200ms 后复原 | —        | 图标对勾                                        |

`prefers-reduced-motion: reduce`：去掉 scale，只保留 opacity（或无动画）；光标常亮、spinner 静止。

### 4.5 无障碍

- 触发器：`<button type="button" aria-label="翻译选中的文字">`，可见文案「翻译」。
- 卡片：`role="dialog"`、`aria-label="选区翻译"`、`tabindex="-1"`；译文容器 `aria-live="polite"`，加载时 `aria-busy="true"`。
- 错误区 `role="alert"`。
- 复制按钮 `aria-label="复制译文"` → 成功后「已复制」，1.2s 复原。
- 对比度见 4.3；焦点环 2px 白 60%、offset 2。
- 所有操作可只用键盘完成：选字（键盘选区）+ 快捷键打开 + Tab 到复制/重试/打开设置 + Esc 关闭。

---

## 5. 与正文翻译 UI 的层级

**选区浮层是扩展在页面上的最上层。**

| 表面                                          | 层级                                                                         | 与浮层的关系       |
| --------------------------------------------- | ---------------------------------------------------------------------------- | ------------------ |
| 选区浮层（触发器/卡片）                       | `z-index: 2147483647`（`SELECTION_CONTENT_OVERLAY_LAYERS.selectionOverlay`） | 最上层             |
| 正文译文节点（`custom-translation-node.css`） | 页面流内，无 z-index                                                         | 浮层在其上         |
| 字幕框                                        | 默认 `z-index: 60`（`DEFAULT_SUBTITLES_UI_Z_INDEX`，用户可调）               | 浮层在其上         |
| 字幕侧栏 host                                 | `2147483000`                                                                 | 浮层在其上         |
| 页面浮动按钮                                  | `2147483647`                                                                 | 同层，DOM 顺序决胜 |

**同层处理**：打开浮层时若选区 host 直接挂在 `<body>` 下，把它 `append` 到 `<body>` 末尾一次（移动 host 不会重建 shadow root，React 状态保留），保证盖过浮动按钮。若选区在页面原生 `<dialog>` 里（现有 `placeHostForSelection` 把 host 放进 dialog 的 top layer），**不要移动**——移出去会掉出 top layer，反而被遮住。

主题：浮层在 `selection` part 的 shadow root 里，`--rf-*` 由 `content-ui-css.ts` 注入，`.dark` 由 ThemeProvider 挂在容器上；浮层自己**不**消费 `.dark`（材质恒定）。

---

## 6. 不做清单

1. **不恢复** custom-action（自定义动作）、annotate（行间注释）、layout-host（自定义 HTML 布局）。
2. **不恢复**旧工具栏的：more menu、pin、拖拽 / 缩放（react-rnd）、目标语言选择器、provider 选择器、context details、review tab、note suggestion、发音按钮（TTS 在 M1 已删）。
3. **不做「选中即翻」**（形态乙），不做任何自动翻译。
4. **不做**多实例 / 叠加 / 固定位置（常驻角落、顶栏）。
5. **不用玻璃**：不出现 `backdrop-filter`；浮层不随主题变浅色，不写 `.dark` 覆盖。
6. **不加柠檬点缀**（含 §2.6 原「左侧 6px 圆点」）；不加标题栏、图标装饰、01/02 编号。
7. **不改**选区文本处理 / 截断策略（本轮不新增长度限制）。

---

## 7. 实现落点（建议，供工单引用）

**复用**

- `selection-toolbar/index.tsx`：`pointerdown` / `mouseup` / `selectionchange` 监听、浮层内部 pointerdown 保护、`placeHostForSelection`（原生 dialog）。
- `positioning.ts`：`getToolbarViewportPosition` / `measureSelectionAnchor` / `getViewportRect`（滚动跟随、离开视口判定）。
- `translate-button/dispatch.ts`：`checkSelectionTranslateProvider`（三态预检）、`translateSelection`（流式 + abort）。
- `useSelectionShortcuts`：键盘选区 + 快捷键。
- `components/ui/selection-popover/copy-button.tsx`：复制与「已复制」反馈。

**删除（仅选区支线自己的）**

- `selection-toolbar/`：`more-menu`、`pinned-items`、`note-suggestion/`、`custom-action-button/`、`annotation/`、`speak-button`、`shortcut-hint`、`target-language-selector`、`close-button`（浮层不再需要关闭按钮：Esc / 外点 / 换选都已覆盖）。
- 选区翻译不再使用：`use-selection-popover-layout`（react-rnd 拖拽/缩放）、`selection-toolbar-footer-content`、`selection-toolbar-title-content`、`review-due-tab`、`selection-tooltip`（触发器不再带 tooltip）。
- 配置与设置页里对应的开关分节（speak / annotation / custom actions / note suggestion）——随 B2 清单。

> **共享外壳的先别删**：`SelectionPopover.Root/Content` 与 `use-selection-popover-layout` 仍被字幕侧栏的 `word-lookup-card.tsx:90/:108` 使用。选区翻译改用轻量容器后，这套共享壳是否保留由架构师按字幕支线的去留决定；**本规格不要求删共享组件**，只要求选区翻译不再依赖拖拽/缩放/pin/footer。

**改写**

- 卡片结构：单卡片（原文 / 译文 / 操作 / 错误），无页眉页脚；`SelectionPopover.Content` 的 Rnd 外壳换成普通绝对定位容器 + `getToolbarViewportPosition`。
- 触发器与卡片共用一个锚点；尺寸变化后重新执行定位（measure → position）。
- `SelectionPopover.Root` 的「同时只开一个」行为保留（peer 事件）。

**新增**

- token `--rf-glass-danger`（§4.1）。
- 文案 key `selectionPopup.*`（§3.6）。

---

## 8. 验收清单（实现后走查用）

- [ ] 截图五张（2x）：`scene-light` / `scene-dark` / `states-light` / `states-dark` / `scene-narrow` 对照实现无偏差（尺寸、颜色、间距）。
- [ ] 纯白页上：白字 18.5:1、dim 8.5:1、muted 12.6:1、错误图标 7.0:1（浏览器取色复算）。
- [ ] 深色页上：浮层边界可见（1px 22% 线 + 阴影），与页面可区分。
- [ ] 360 视口：卡片 344 宽、左右各 8、无横向滚动。
- [ ] 键盘：键盘选字 + `Alt+T` 直接出 loading 卡；Tab 可达复制/重试/打开设置；Esc 关闭。
- [ ] 再选别的文字：旧浮层关闭、新触发器出现（不叠加）。
- [ ] 滚动：跟随选区；选区离开视口浮层隐藏，滚回恢复。
- [ ] 关闭/换选时进行中的请求被 abort（DevTools Network 无残留流）。
- [ ] 亮/暗两种宿主页上都不出现 `backdrop-filter`（computed style）。
- [ ] 未配置 provider：不出现重试按钮；「打开设置」直达 `options.html#/api-providers`。
