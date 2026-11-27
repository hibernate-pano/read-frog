# 手工恢复配置备份

设置页提示「部分设置无法读取」时，插件会把读不懂的那份原始配置留在磁盘上，并在真的要覆盖它之前先备份一份。插件**不会**自动把备份写回去——恢复是手工操作。这份文档给出不依赖代码知识、照着敲就能完成的步骤。

## 备份是什么、什么时候产生

- 只有「磁盘上的配置已经无法按当前 schema 解析，且某个写入路径即将覆盖它」时才会产生备份（`src/utils/config/storage.ts` 的 `backupInvalidStoredConfig`）。正常改设置不会产生备份。
- 一次备份包含两部分：一份带时间戳的**备份条目**，和一份只用于清理旧条目的**索引**。索引不是恢复所必需的。
- 最多保留 8 份（`MAX_BACKUPS_COUNT`）。超出时最旧的会被自动删掉，删除发生在下一次备份时。
- 所有内容都在 `chrome.storage.local` 里，键名是裸键（WXT 的 `local:` 前缀只存在于代码里，不存在于浏览器存储中）。

| `chrome.storage.local` 的键      | 内容                                                                 |
| -------------------------------- | -------------------------------------------------------------------- |
| `config`                         | 当前配置文档（恢复就是替换它）                                       |
| `config$`                        | 配置的元数据：`{ schemaVersion, lastModifiedAt }`（WXT 的 meta 约定） |
| `config.backup.<毫秒时间戳>`     | 一份备份：`{ key, savedAt, config }`，其中 `config` 是替换前的原始文档 |
| `config.backupIndex`             | 备份索引：`{ key, savedAt }[]`，按时间从旧到新；只用于裁剪旧备份     |
| `configRecoveryNotice`           | 设置页那条提示：`{ recoveredAt, resetSections, backupKey, droppedProviderRows }` |

备份条目里的 `key` 字段会写成 `local:config.backup.<时间戳>`（代码里的完整键名）；真正的存储键没有 `local:` 前缀，查找时以浏览器里看到的键名为准。

**一个已知限制**：备份条目只保存配置文档本身，不保存当时的 `schemaVersion`。所以恢复时要按**当前版本**写 `config$`（见步骤 4）；如果备份来自更老的版本，读不懂的 section 会再次走按 section 恢复（用默认值），而不是把整份配置丢掉。

## 恢复步骤

### 0. 打开能访问 `chrome.storage` 的控制台

1. 打开扩展的设置页：`chrome://extensions` → 找到本扩展 → 「扩展程序选项」（或右键工具栏图标 →「选项」）。
2. 在设置页按 `F12`（macOS 为 `⌥⌘I`），切到 **Console**。
3. 输入 `chrome.storage.local` 回车，能显示一个对象就说明环境对了。

下面的命令都可以整段粘贴。`await` 在 DevTools 控制台里可以直接用。

### 1. 列出所有备份

```js
const all = await chrome.storage.local.get(null)
const backupKeys = Object.keys(all)
  .filter((key) => key.startsWith("config.backup.") && key !== "config.backupIndex")
  .sort()
console.table(
  backupKeys.map((key) => ({
    key,
    savedAt: all[key]?.savedAt ? new Date(all[key].savedAt).toLocaleString() : "(无法读取)",
    bytes: JSON.stringify(all[key]?.config ?? null).length,
  })),
)
```

`key` 末尾的数字就是备份时刻的毫秒时间戳。挑一份要恢复的，记下它的 `key`。

### 2. 预览备份内容（不会显示 API Key）

```js
const key = backupKeys.at(-1) // 换成第 1 步里选中的 key
const backup = all[key]
console.log("备份时间：", new Date(backup.savedAt).toLocaleString())
console.log("顶层字段：", Object.keys(backup.config ?? {}))
backup.config?.providersConfig?.map(({ id, name, provider, model, baseURL }) => ({
  id,
  name,
  provider,
  model,
  baseURL,
}))
```

用 provider 列表和字段判断这是不是你要的那份。备份里确实含 API Key（它是原始文档的完整副本），上面的预览刻意没有打印它们。

### 3. 先保存当前的配置（推荐）

如果当前 `config` 里还有想保留的内容，先留一份再覆盖：

```js
copy(JSON.stringify(all.config, null, 2))
```

`copy()` 会把 JSON 放进剪贴板，粘贴到一个文本文件里存好。也可以先用设置页提示条上的「下载」按钮下载当前/备份配置。

### 4. 写回备份

```js
await chrome.storage.local.set({
  config: backup.config,
  "config$": { schemaVersion: 132, lastModifiedAt: Date.now() },
})
```

- 两个键放在**同一次** `set` 调用里，避免只写了一半的中间状态。
- `132` 是本次发布构建的 `CONFIG_SCHEMA_VERSION`（`src/utils/constants/config.ts`）。如果日后版本升级改了这个数字，按当时构建里的值填写；填错会让配置被当成旧版本、跑一遍迁移链。
- 不需要改 `config.backupIndex`，也不需要删备份条目：索引只服务于清理，留着备份多一份保险。

### 5. 清掉旧的恢复提示

```js
await chrome.storage.local.remove("configRecoveryNotice")
```

不清也能用，设置页会继续显示那条提示，直到点「忽略」。

### 6. 重新加载扩展

打开 `chrome://extensions`，点本扩展卡片上的刷新按钮。后台的 `initializeConfig` 会重新读入恢复后的文档；只刷新设置页的话，后台可能仍持有旧的内存副本。

## 怎么确认恢复成功

重新打开设置页，在 Console 里检查：

```js
const check = await chrome.storage.local.get(["config", "config$", "configRecoveryNotice"])
check["config$"] // 应为 { schemaVersion: 132, lastModifiedAt: <数字> }
check.config?.providersConfig?.map((p) => p.name) // 应包含你恢复的那几个 provider
check.configRecoveryNotice // 应为 undefined
```

再人工确认三件事：

1. 设置页里的模型、API Key、语言对等确实是备份里的值。
2. 页面顶部没有「部分设置无法读取」的提示。
3. 随便改一个设置（例如目标语言），刷新设置页后值还在——说明新的写入路径工作正常。

## 如果结果不对

- **恢复后又出现「部分设置无法读取」**：这份备份里有 section 与当前版本不兼容，插件已按 section 用默认值补齐。备份条目仍在磁盘上，可以换另一份备份重试。
- **恢复错了，想回到恢复前的状态**：用第 3 步存下的 JSON 写回去：
  ```js
  const saved = /* 粘贴第 3 步保存的 JSON 对象 */
  await chrome.storage.local.set({
    config: saved,
    "config$": { schemaVersion: 132, lastModifiedAt: Date.now() },
  })
  ```
  如果没存，当前 `config` 在恢复前已经被覆盖，只能从其他备份或导出文件找回。
- **找不到任何 `config.backup.<时间戳>` 键**：说明还没有产生过备份（备份只在覆盖不可解析文档前产生）。此时磁盘上的原始文档通常仍然被保留着，可直接用设置页提示条上的「下载」按钮取回。
