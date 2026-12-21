# macOS 安装与使用指南

本指南适用于 [Charlie-BU/Charlie-MausBot](https://github.com/Charlie-BU/Charlie-MausBot) 的 macOS 桌面客户端（`OpenMausBot.app`，Bundle ID：`com.openmausbot.app`）。

安装包已内嵌 Electron、服务端、电脑控制驱动（`cua-driver`）和语音辅助程序（`OpenMausBot Speech.app`），日常运行不需要额外安装 Node.js 或 pnpm。

## 支持的设备与架构

- **Apple Silicon（M1–M4，`arm64`）**：直接在 [GitHub Releases](https://github.com/Charlie-BU/Charlie-MausBot/releases/latest) 下载预编译的 `OpenMausBot-<version>-arm64.dmg` 安装；后续通过应用内自动更新下载 `OpenMausBot-<version>-arm64.zip` 完成原位升级。
- **Intel Mac（`x64`）**：Releases 暂不提供 Intel 预编译包，可在 Intel Mac 上按文末[从源码本地打包](#从源码本地打包含-intel-mac)自行构建。

---

## 首次安装（主 Mac 与新增 MacBook 通用）

### 1. 下载并安装到「应用程序」

1. 打开 [GitHub Releases 最新版本](https://github.com/Charlie-BU/Charlie-MausBot/releases/latest)，下载 `OpenMausBot-<version>-arm64.dmg`。
2. 双击打开 `.dmg`，将 `OpenMausBot.app` 拖入 **`/Applications`（应用程序）**。

> **重要**：请务必把应用放到可写的 `/Applications` 目录运行，不要直接双击运行挂载在 `/Volumes/` 里的 `.app`，否则应用内自动更新无法覆盖原位，会退回手动打开 `.dmg`。

### 2. 信任自签名公钥证书（每台 Mac 只需一次）

`Charlie-MausBot` 使用固定、长期有效的自签名代码签名证书（`OpenMausBot Self-Sign`）构建所有 macOS 正式版，而不是 Apple 付费开发者公证证书。在系统钥匙串信任对应的**公钥证书 `openmausbot.crt`** 后，macOS 会把辅助功能、录屏等系统权限稳定绑定到该证书指纹，后续应用内升级不会反复丢失权限。

1. 准备公钥文件 `openmausbot.crt`（二选一）：
   - 从你自己的安全备份（例如个人 iCloud 备忘录）导出 `openmausbot.crt`。
   - 或在另一台已经信任过该证书的 Mac 上执行以下命令导出公钥：

     ```bash
     security find-certificate -c "OpenMausBot Self-Sign" -p /Library/Keychains/System.keychain > openmausbot.crt
     ```

2. 核对证书指纹，确认文件无误：

   ```bash
   openssl x509 -in openmausbot.crt -noout -fingerprint -sha1
   ```

   预期输出应为：

   ```text
   SHA1 Fingerprint=4C:12:6C:2A:B8:CF:BC:DD:31:5B:11:AA:C7:2F:76:05:75:99:58:00
   ```

3. 将公钥添加到系统钥匙串并信任其用于代码签名（会提示输入 macOS 登录密码）：

   ```bash
   sudo security add-trusted-cert -d -r trustRoot -p codeSign \
     -k /Library/Keychains/System.keychain ./openmausbot.crt
   ```

> **安全提醒**：新 MacBook 安装运行**只需要公钥 `openmausbot.crt`**。包含私钥的 `.p12` / `.key` 文件及其密码只用于 CI 打包签名与离线备份，切勿复制到日常电脑、通过聊天工具传输或提交到 Git 仓库。

### 3. 首次启动清除 Gatekeeper 隔离提示

浏览器下载的 `.dmg` 会附带 macOS 的 `com.apple.quarantine` 隔离属性；由于自签名包未经过 Apple 公证，首次打开时系统可能提示“无法验证开发者”或拦截启动。用以下任意一种方式放行一次即可：

- **方式 A（终端一行，推荐）**：

  ```bash
  xattr -dr com.apple.quarantine /Applications/OpenMausBot.app
  ```

- **方式 B（系统设置界面）**：先尝试打开一次 `OpenMausBot`，被拦截后进入 **系统设置 → 隐私与安全性**，滑到底部点击 **仍要打开**。

后续通过**应用内自动更新**下载的 `.zip` 由客户端直接拉取，不带浏览器隔离标记，因此不会再次弹出 Gatekeeper 拦截。

---

## 配置 macOS 系统权限

启动 MausBot 后，打开 **设置 → 电脑控制**，可以一目了然地看到当前授权状态并一键跳转系统设置：

| 权限项 | 级别 | 用途说明 |
| --- | --- | --- |
| 辅助功能 | 必需 | 读取应用界面结构，向窗口发送点击与键盘输入 |
| 录屏与系统录音 | 必需 | 截取窗口画面，让 Bot 看到屏幕上的当前内容 |
| 麦克风 | 可选 | 听写和语音输入功能 |
| 自动化 (Apple Events) | 按需询问 | Bot 通过系统事件操控某个应用时由 macOS 逐应用确认 |
| 完全磁盘访问权限 | 可选 | 仅在需要访问邮件、信息、Safari 数据等受保护目录时开启 |
| 输入监控 | 不需要 | 本应用不监听全局键盘输入 |

### 从旧版（`v1.0.2` 及更早 ad-hoc 版本）升级

如果你之前安装过未固定证书签名的旧版（`v1.0.2` 及更早），升级到 `v1.0.3` 及以上后，需要做**最后一次**权限刷新：

1. 打开 **系统设置 → 隐私与安全性**，分别进入 **辅助功能** 与 **录屏与系统录音**。
2. 选中旧的 `OpenMausBot` 条目点击 **`-`** 移除。
3. 点击 **`+`** 重新选择 `/Applications/OpenMausBot.app`。
4. 完全退出并重新打开 MausBot，在 **设置 → 电脑控制** 中点击 **重新检测**，确认状态变为「已就绪」。

完成这一次绑定后，后续同证书版本升级将保持权限有效。

> **关于 macOS 15+ 录屏权限月度提示**：macOS Sequoia 及更新系统会对所有具备录屏权限的第三方应用按月弹出系统级续期确认，这是 macOS 自身的隐私策略，并非应用签名失效。

---

## 日常使用速览

1. **选择本地工作区或连接远程服务端**
   - **本地模式（默认）**：开箱即用，服务端随桌面端在本地运行，聊天、Bot 配置、技能与记忆保存在 `~/.openmausbot`。
   - **连接远程服务端（如 Railway / 自托管 VPS）**：在左侧栏点击 **＋ → Connect to a server**，粘贴服务端生成的配对链接，或分别填写服务地址和配对码即可接入。
2. **接入 AI 引擎与模型**
   - 打开 **设置 → AI 与模型**，按提示连接本机已安装的代理 CLI（如 Claude Code、Codex、Grok、Gemini、Cursor 等）或配置兼容的 API 服务。
   - 若在 MausBot 启动后才新安装或重新登录了某个 CLI，重启一次 MausBot 让它刷新检测状态。
3. **管理单个 Bot 与团队工作流**
   - 应用级配置集中在 **设置**（外观主题、通用、Skills 库、AI 与模型、浏览器与沙盒、保险库、用量与花费、数据与备份、设备与连接、电脑控制、更新与诊断）。
   - 单个 Bot 的配置（身份、SOUL、技能、记忆、资料库、跟进事项、例行任务、访问、模型、权限、语音与提醒等）在对应 Bot 的设置面板中管理。
4. **配对 iPhone 客户端**
   - 在 **设置 → 设备与连接** 中生成配对二维码，使用 [MausBot for iPhone](../apps/ios/README.md) 扫码连接，可在手机上收发消息、审批操作并调用已授权的 iPhone 原生能力。

---

## 应用内自动更新

当 [GitHub Releases](https://github.com/Charlie-BU/Charlie-MausBot/releases) 发布新版本后，应用会自动检测到更新，也可以在 **设置 → 更新与诊断** 手动检查更新。

- **手动触发与可随时取消**：检测到新版本后可先查看更新说明，按需点击下载；下载过程中支持随时取消。
- **原位原子替换 + 自动重启**：
  1. 客户端下载对应架构的 `OpenMausBot-<version>-arm64.zip`，并核对 GitHub Release 记录的 SHA-256 摘要。
  2. 点击 **重启以更新** 时，先在临时目录解包预检：校验 `CFBundleIdentifier` 为 `com.openmausbot.app`、主可执行文件完整、`codesign --verify --deep --strict` 通过，且**新版与当前版本的签名叶证书指纹一致**。
  3. 全部通过后，拉起脱离主进程的替换脚本：等待旧进程退出 → 原子替换 `/Applications/OpenMausBot.app`（若替换失败自动回滚旧版）→ 清理临时文件 → 自动启动新版。
- **自动回退 `.dmg` 的条件**：若应用正从只读卷（`/Volumes/`）、系统随机路径（`/AppTranslocation/`）或当前用户无写权限的目录运行，更新器不会强行替换，而是安全回退为下载并打开 `.dmg` 供手动拖拽。

---

## 数据路径与排查

### 关键路径

| 用途 | 默认路径 |
| --- | --- |
| 工作区数据（Bot、对话、记忆、技能） | `~/.openmausbot`（可用环境变量 `OMB_DATA_DIR` 覆盖） |
| Electron 应用状态、凭据与更新缓存 | `~/Library/Application Support/OpenMausBot` |
| 自动更新日志 | `~/Library/Logs/OpenMausBot/updater.log` |

### 自检代码签名状态

```bash
codesign --verify --deep --strict /Applications/OpenMausBot.app
codesign -d -r- /Applications/OpenMausBot.app
```

第二条命令的正常输出应包含：

```text
designated => identifier "com.openmausbot.app" and certificate leaf = H"4c126c2ab8cfbcdd315b11aac72f760575995800"
```

### 常见问题

- **更新失败并提示签名不匹配（`codesign mismatch`）**
  - 说明目标安装包与当前安装的应用签名证书不同（或目标包为 ad-hoc 签名），更新器出于保护系统权限的考虑已主动中止替换。请检查 `~/Library/Logs/OpenMausBot/updater.log` 并确认 Release 签名正常。
- **自动更新提示目标目录不可写**
  - 确认是从 `/Applications/OpenMausBot.app` 启动，而不是从 DMG 或「下载」目录启动；若该应用曾由其他管理员账号安装，可修正目录归属：

    ```bash
    sudo chown -R "$(id -un):staff" /Applications/OpenMausBot.app
    ```

- **未检测到已安装的代理 CLI（如 `claude`、`codex`）**
  - 先在终端确认对应命令可执行且已完成登录，然后重启 MausBot；若命令安装在非标准目录，可通过 `OMB_EXTRA_PATH` 临时指定路径启动排查：

    ```bash
    OMB_EXTRA_PATH=/your/custom/bin open -a OpenMausBot
    ```

---

## 从源码本地打包（含 Intel Mac）

要求：macOS、Node.js `>=24`、`pnpm@10.33.0`。

```bash
git clone https://github.com/Charlie-BU/Charlie-MausBot.git
cd Charlie-MausBot
corepack enable
pnpm install --frozen-lockfile
bash package-installer.sh mac
```

构建产物输出在 `release/` 目录（同时生成当前架构的 `.dmg` 与 `.zip`）。

- 默认情况下本地打包使用 ad-hoc 签名（`-`）。
- 如需用本地钥匙串中的签名证书打包，传入证书 SHA-1 指纹即可：

  ```bash
  MAC_SIGN_IDENTITY=4C126C2AB8CFBCDD315B11AAC72F760575995800 bash package-installer.sh mac
  ```

更多本地前后端联调、Electron 源码运行与 Railway 调试方式，见 [本地开发指南](../LOCAL_DEVELOPMENT.md)。
