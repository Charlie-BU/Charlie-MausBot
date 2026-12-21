# Charlie-MausBot

本地优先的多 AI Bot 协作工作区，包含基于 **Beautiful UI** 重构的桌面/Web 客户端、具备稳定自签名与原位自动更新的 macOS 应用、Windows 桌面端，以及支持系统原生能力的 **iOS 18+ 伴侣 App**。

本项目源自 [OpenMausBot](https://github.com/milind-soni/OpenMausBot)（Apache 2.0），并在界面设计系统、macOS 打包与自动更新、电脑控制设置与审批、以及原生 iOS 客户端等方向进行了持续的独立演进与重构。

---

## 安装与使用指南

| 平台 | 获取方式 | 文档 |
| --- | --- | --- |
| **macOS（Apple Silicon）** | [GitHub Releases](https://github.com/Charlie-BU/Charlie-MausBot/releases/latest)（`arm64.dmg` / `arm64.zip`） | [macOS 安装与使用指南](docs/macos-desktop.md) |
| **Windows（x64）** | [GitHub Releases](https://github.com/Charlie-BU/Charlie-MausBot/releases/latest)（`setup.exe`，支持应用内更新） | — |
| **iPhone（iOS 18+）** | 通过 Xcode 或独立安装脚本构建安装 | [MausBot for iPhone](apps/ios/README.md) |
| **Linux / 自托管 / Railway** | 从源码构建或容器部署 | [Ubuntu 桌面](docs/linux-desktop.md) · [自托管](docs/self-hosting.md) · [VPS 部署](docs/deploy-vps.md) |

> **macOS 首次安装必看**：本仓库通过固定自签名证书构建 macOS 正式版以在升级时保留系统权限；首次在新 Mac 上安装前请按 [macOS 安装与使用指南](docs/macos-desktop.md) 信任公钥证书 `openmausbot.crt` 并完成首次 Gatekeeper 放行。

---

## 核心特性与本分支演进

### 1. Beautiful UI 桌面与 Web 设计系统（M0–M6）

桌面端与 Web 端已完成向 **Beautiful UI**（[`src/beautiful/`](src/beautiful/)）的全面迁移，详细设计规范见 [DESIGN.md](DESIGN.md)：

- **零外部 UI 组件库依赖**：基于 Light / Dark / System 三态 `oklch` 语义令牌（`var(--b-*)`）、`1px` 发丝线层级、克制的单色主控件与虚线/实线结构分隔。
- **全工作区一致体验**：覆盖主外壳与收件箱、应用级设置面板、模型选择器与用量花费、应用目录与 MCP 编辑器、单个 Bot 的 16 项设置面板、自动化/日历/团队画布，以及工作台、数据视图、文件、托管页面与诊断界面。

### 2. 本地优先的多 Bot 团队与多引擎接入

- **多 Bot 协作**：为不同任务创建独立 Bot，各自拥有身份与 SOUL 设定、独立记忆、可按需启停的 Skills、专属工作目录和权限边界；支持群聊协作、总协调 Bot、引用回复与排队插话。
- **统一接入本机代理 CLI 与 API**：支持 Claude Code、Codex、Grok、Gemini、Cursor、Antigravity ACP、Ollama 等本机/外部引擎以及 OpenAI 兼容 API 服务，在 **设置 → AI 与模型** 中统一管理账号、模型与推理档位。
- **数据留在本地或私有实例**：桌面端默认将数据保存在本机 `~/.openmausbot`；也可随时接入自托管的 Railway / Docker 实例实现多端同步。

### 3. macOS 稳定签名、电脑控制与无缝更新

- **独立「电脑控制」设置页**：内置 `cua-driver`（`0.45.4`），集中展示辅助功能、录屏与系统录音、自动化、完全磁盘访问与麦克风权限状态，支持按操作审批与借出主机控制隔离。
- **自签名持久化与 `.zip` 自动更新**：CI 使用长期固定证书签名 macOS 正式版，客户端支持手动触发、随时取消下载；更新前在临时目录完成 SHA-256、Bundle ID、`codesign --verify --deep --strict` 与证书叶指纹一致性预检，随后脱离主进程原子替换 `/Applications/OpenMausBot.app`（失败自动回滚）并自动重启，不再需要反复手拖 `.dmg` 或重加系统权限。

### 4. 原生 iOS 18+ 伴侣 App

位于 [`apps/ios/`](apps/ios/)，使用 SwiftUI + UIKit 原生构建（兼容 iOS 26 Liquid Glass 与 iOS 18 系统模糊材质）：

- **安全配对**：支持端到端加密桌面通道与 Railway HTTPS 服务端配对，凭据存储在设备 Keychain。
- **iPhone 原生能力**：支持在 App 内授权与管理日历、系统闹钟、精确位置、短信与 iMessage、照片、快捷指令等原生连接，并可查看外部应用与 MCP 状态。
- **长对话与媒体体验**：内置长 Markdown 懒切片虚拟化滚动优化、原生图片/视频/PDF 预览、工作过程展开、语音朗读与实时通话。
- **便捷安装与续签**：提供独立安装与个人证书 7 天续签脚本（[`apps/ios/install-ios.sh`](apps/ios/install-ios.sh)、[`apps/ios/renew-iphone.sh`](apps/ios/renew-iphone.sh)）及交互式说明，详见 [apps/ios/README.md](apps/ios/README.md)。

### 5. 工具链、自动化与无头集成

- **内置受控浏览器与工作台**：支持 Bot 独立浏览器会话、文件预览、DuckDB 数据查询、托管页面与可视化工作台。
- **定时任务与主动跟进**：支持一次/每日/每周例行任务与主动式跟进检查。
- **CLI 与 MCP 集成**：支持通过无头命令行编排团队任务（见 [docs/headless-cli.md](docs/headless-cli.md)），或以 MCP Server 形式向外部工具暴露工作区能力（见 [docs/mcp-server.md](docs/mcp-server.md)）。

---

## 仓库结构

| 目录 / 文件 | 说明 |
| --- | --- |
| [`src/`](src/) | React 19 + Vite 前端与 Beautiful UI 组件库（`src/beautiful/`） |
| [`electron/`](electron/) | Electron 桌面主进程、preload、系统托盘、语音助手与 macOS/Windows 更新器 |
| [`server/`](server/) | Node.js（TypeScript）本地/远程工作区后端、各引擎驱动与 HTTP/WebSocket API |
| [`shared/`](shared/) | 前后端与客户端共享的协议类型与通用逻辑 |
| [`apps/ios/`](apps/ios/) | 原生 iOS 18+ SwiftUI / UIKit 伴侣应用与验证脚本 |
| [`companion/`](companion/) | 桌面端加密配对与远程访问 sidecar 进程 |
| [`packages/phone-protocol/`](packages/phone-protocol/) | 桌面端与移动端共享通信协议定义 |
| [`skills/`](skills/) | 内置技能定义 |
| [`docs/`](docs/) | 各平台指南、架构设计与验证手册 |
| [`enterprise/`](enterprise/) | 可选源码可见的企业扩展层（未配置许可时默认不启用，详见 [LICENSING.md](LICENSING.md)） |

---

## 本地开发与构建

环境要求：**Node.js `>=24`**、**`pnpm@10.33.0`**。

```bash
pnpm install --frozen-lockfile
```

### 运行开发环境

- **连接本地后端（Web + Electron）**：

  ```bash
  # 终端 1：启动本地开发后端（使用独立数据目录，不影响个人工作区）
  OMB_DATA_DIR="$HOME/.openmausbot-dev" pnpm dev:server

  # 终端 2：启动 Vite 前端（默认 http://127.0.0.1:5199）
  pnpm dev

  # 终端 3（可选）：启动 Electron 桌面壳
  OMB_DATA_DIR="$HOME/.openmausbot-dev" pnpm dev:desktop
  ```

- **连接 Railway 生产/远程后端或调试 iOS 真机/模拟器**：完整步骤见 [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md)。

### 校验与测试

```bash
pnpm typecheck          # TypeScript 类型检查（前端、后端、phone-protocol）
pnpm lint               # oxlint 静态检查（零警告）
pnpm test               # Vitest + broker + Electron node:test + 打包服务端冒烟测试
pnpm test:electron      # 单独运行 Electron 主进程与更新器单元测试
```

> 修改服务端或会话行为时，请先阅读 [docs/verification/README.md](docs/verification/README.md)，始终在隔离测试实例中验证，切勿对个人真实工作区数据执行写入测试。

### 本地打包桌面安装包

```bash
bash package-installer.sh mac      # 在 macOS 上构建当前架构的 .dmg 与 .zip
bash package-installer.sh windows  # 在 Windows x64（Git Bash）上构建 NSIS setup.exe
```

产物输出在 `release/` 目录。

---

## 自动发布（CI/CD）

推送到 `release` 分支会自动触发 [`.github/workflows/release-installers.yml`](.github/workflows/release-installers.yml)：

1. 自动根据已有 Release / Tag 递增下一个 `v1.0.x` 版本号。
2. 在 `macos-latest` 与 `windows-latest` 上并行打包：
   - **macOS `arm64`**：导入 GitHub Secrets 中的 `MAC_SELF_SIGN_P12` 与 `MAC_SELF_SIGN_PASSWORD` 对应用及内嵌辅助程序进行签名，产出 `OpenMausBot-<version>-arm64.dmg` 与 `OpenMausBot-<version>-arm64.zip`，并在 CI 中通过 `codesign --verify --deep --strict` 和 `codesign -d -r-` 叶证书指纹门禁校验。
   - **Windows `x64`**：产出 `OpenMausBot-<version>-setup.exe`、`.blockmap` 与 `latest.yml`。
3. 自动创建正式 GitHub Release 并标记为 Latest，所有已安装客户端随后可通过应用内更新获取新版。

---

## 更多文档

- [macOS 安装与使用指南](docs/macos-desktop.md)
- [本地开发指南（含 Railway 与 iOS 联调）](LOCAL_DEVELOPMENT.md)
- [MausBot for iPhone](apps/ios/README.md)
- [Beautiful UI 设计规范](DESIGN.md)
- [隔离验证手册](docs/verification/README.md)
- [电脑控制集成说明](docs/computer-use-integration.md)
- [桌面端远程配对与 Companion](docs/desktop-companion.md)
- [自定义引擎接入](docs/custom-engines.md) · [自定义 MCP Server](docs/custom-mcp-servers.md) · [内置 MCP Server](docs/mcp-server.md)
- [无头 CLI 与脚本编排](docs/headless-cli.md) · [自托管指南](docs/self-hosting.md) · [Ubuntu 桌面指南](docs/linux-desktop.md)

---

## 许可证与致谢

- 核心代码遵循 **[Apache License 2.0](LICENSE)**，许可边界与商标说明见 [LICENSING.md](LICENSING.md)。
- [`enterprise/`](enterprise/) 目录下的可选企业功能遵循 [OpenMausBot Enterprise License](enterprise/LICENSE)；删除该目录即为纯开源版本。
- 第三方组件版权与开源许可声明见 [NOTICE](NOTICE) 及 [`third_party/`](third_party/)。
- 感谢上游项目 [milind-soni/OpenMausBot](https://github.com/milind-soni/OpenMausBot) 及其所有贡献者打下的基础。
