# 陪读蛙 Lite

陪读蛙 Lite 是一个完全本地的浏览器翻译扩展（Chrome / Edge，Manifest V3）：双语网页翻译、划词翻译、输入翻译、视频字幕翻译。它不连接任何官方服务器，翻译请求只发给你自己配置的模型接口。

## 构建

需要 Node.js 22+ 和 pnpm。

```bash
pnpm install --frozen-lockfile && pnpm build
```

构建产物在 `.output/chrome-mv3`。

## 加载

1. 打开 `chrome://extensions`（Edge 是 `edge://extensions`），开启右上角的「开发者模式」。
2. 点「加载已解压的扩展程序」，选择 `.output/chrome-mv3` 目录（含 `manifest.json` 的那一层）。
3. 点扩展图标，按首次配置向导添加一个模型接口：接口地址、API Key、模型。

扩展没有内置任何翻译服务。不配置接口时翻译会明确报错，不会静默改用别的服务。

## 文档

- 安装、配置与使用说明：[docs/superpowers/runbooks/translate-lite-delivery.md](docs/superpowers/runbooks/translate-lite-delivery.md)
- 相对上游的修改清单：[docs/superpowers/runbooks/translate-lite-changes.md](docs/superpowers/runbooks/translate-lite-changes.md)

## 上游与许可

本仓库是 [Read Frog（陪读蛙）](https://github.com/mengxi-ream/read-frog) 的 fork。

- 上游版本：v1.62.1，基线 commit `faebc6393405caef0363df9c233c298d7056ddf1`
- 本 fork 版本：1.62.1（未从上游基线跳版本号）
- 许可：[GNU General Public License v3.0](LICENSE)（GPL-3.0）

上游版权归 Read Frog 作者所有；本 fork 的修改同样以 GPL-3.0 分发。fork 关系、修改范围与许可义务记录在 [NOTICE](NOTICE)。
