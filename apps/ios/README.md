# MausBot for iPhone

一个独立的 iOS 18+ 客户端。SwiftUI 负责页面和形象，UIKit、PhotosUI、VisionKit、Quick Look 和 Speech 负责系统交互。电脑继续运行现有 MausBot 服务，负责 Bot、任务、工具和工作目录。手机离开前台后，电脑仍可执行任务，重新打开 App 时同步结果。

**[把 MausBot 装到自己的 iPhone](docs/iphone/install.html)** · 个人签名、构建安装、连接电脑、续签和报错排查。可以直接在浏览器打开。在线浏览仓库时先下载 `install.html` 原文件，正文和截图均已内嵌。

## 先看界面

### iPhone 模拟器

用 Xcode 26 或更新版本打开 [MausBot.xcodeproj](MausBot.xcodeproj)，选择 MausBot scheme 和 iPhone 模拟器。工程已生成，运行 iOS 目标无需安装 XcodeGen、Node 或第三方 Swift 包。建议先选支持 Liquid Glass 的系统。

使用 Xcode 27 时，模拟器显示在 [Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub)。需要切换设备时，从 Xcode 菜单选择 Open Developer Tool → Device Hub，再在侧栏选择目标模拟器。手动检查输入时，若能用 Mac 键盘打字但屏幕上没有按键，请关闭 Simulate Hardware Keyboard，再用 Toggle Software Keyboard 显示屏幕键盘。

在 **Edit Scheme → Run → Arguments** 添加以下启动参数，按 ⌘R。

| Debug 启动参数 | 体验路径 |
| --- | --- |
| `--ui-fixture` | 打开 MausBot，展开工作过程，点按消息添加或更换表情。点标题栏的形象，换色并保存，返回查看历史气泡。发送一条消息，观察逐词淡入、换行上移、停止和重发 |
| 再加 `--ui-type` | 打开小满，对照中英混排、时间、列表和代码。切换系统的粗体文本，展开键盘检查最后一行和表情 |
| 再加 `--ui-reactions` | 使用此项时移除 `--ui-type`。打开小满查看短句、链接和多表情，打开 MausBot 查看竖图、单文件和多文件的角标 |
| 再加 `--ui-history` | 打开 MausBot，接收回复时向上翻历史，然后点向下箭头回到最新 |

样例在内存中播放固定回复，重新启动会重置修改。切换对话会重建样例历史。移除这些参数后正常启动，进入配对页。模型、附件等服务操作需要配对。

### 在 Mac 上连接临时服务

在仓库根目录运行以下命令。Mac 预览使用同一套页面和状态管理，窗口可缩到 320 点宽。它需要 macOS 15+、Swift 工具链、Node 24+ 和仓库依赖。首次使用新检出的仓库可执行 `pnpm install --frozen-lockfile`。

```sh
apps/ios/Verification/preview.sh --uikit
```

上面的命令通过 Mac Catalyst 运行 UIKit 输入框、手势、弹层和玻璃效果。去掉 `--uikit` 可运行 AppKit 版本。两种模式都可以加 `--build-only` 只构建预览。请通过脚本启动，独立打开生成的应用不会带入临时服务的连接信息。Mac 预览不启用听写和相机。

预览在本机回环地址启动独立的临时服务，提供五个 Bot、一个群和样例消息。点 MausBot 查看产品走查对话，右滑引用，输入新问题看逐字回复。试试更改形象、群里输入 @、在输入框键入 `/`、搜索对话标题、归档和恢复。关闭窗口后清理临时工作区。预览不连接自己的电脑会话，也不需要 Apple 账户。相机、键盘、安全区和系统权限以 iPhone 为准。

### 体验动效和玻璃材质

先展开某个 Bot 的对话，再进入聊天，点开“工作过程”。点气泡可打开表情和操作，右滑引用。连续输入几行后展开编辑器，可以在编辑和 Markdown 预览之间切换。接收回复时只有新增词语淡入，代码和链接直接显示。上滑看历史时，浮动顶栏和输入框能透出下方内容。

用户消息的玻璃底色随 Bot 形象变化。表情贴在对应气泡右下角，多个回应合并显示。中英文、标点、数字由系统排版，正文使用系统正文样式，代码使用系统等宽样式。标题和 Markdown 强调保留层级。App 跟随动态字体大小、粗体文本、减弱动态效果、降低透明度和增强对比度。iOS 26 及以上启用 Liquid Glass，iOS 18 使用系统模糊材质。详见 [交互实现与对照](REVIEW.md#手机上如何呈现动效)。

## 安装到自己的 iPhone

1. 从 [Mac App Store 安装 Xcode](https://apps.apple.com/app/xcode/id497799835)，打开一次，按提示完成组件安装。使用支持手机系统的 Xcode。可在 Xcode 的 Settings → Components 安装 iOS Simulator，也可用 `xcodebuild -downloadPlatform iOS`。[Apple 的组件说明](https://developer.apple.com/documentation/xcode/downloading-and-installing-additional-xcode-components)
2. 模拟器试用可跳过。若运行过离线样例，在 Edit Scheme → Run → Arguments 取消勾选样例启动参数。
3. 上真机时，在 Xcode 的 Settings → Apple Accounts（部分版本为 Accounts）登录 Apple 账户，在 MausBot 应用目标的 Signing & Capabilities 选自己的 Personal Team，保留自动签名。把默认 Bundle Identifier `app.mausbot.personal` 改成自己唯一且固定的值。个人 Team 和证书留在本地。如果后续需要重新生成工程，可以按下方说明把签名配置独立保存。
4. 连接 iPhone，完成信任和配对，按系统提示[开启开发者模式](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)。在 Xcode 选择这台手机并按 ⌘R。
5. 个人自用可用免费账户。按 [Apple 的 Personal Team 说明](https://developer.apple.com/help/account/basics/about-your-developer-account/)，免费描述文件自签发起 7 天失效，届时用相同的 Apple 账户和 Bundle ID 再构建安装。先保护重要草稿，保留原 App 并覆盖安装。无需购买开发者会员或分发到商店。

也可以保留工程里的变量设置，在 `apps/ios` 下创建只保留在本机的 `Signing.local.xcconfig`。用自己的唯一标识和 Xcode 显示的 Team ID 替换下面两项。工程会自动读取该文件，重新生成时继续保留这些值。普通的模拟器调试可跳过。

```xcconfig
MAUSBOT_APP_ID = com.example.mymausbot
DEVELOPMENT_TEAM = YOURTEAMID
```

## 连接自己的工作区

- 电脑端打开「设置 → 手机和设备 → 配对手机」，在 iPhone 扫码，核对目标，再按「连接」。二维码也可从相册选择。仅使用自己生成且仍在有效期内的配对信息。
- 桌面加密配对需要完整邀请，保留其中的设备公钥和可用线路。短码适用于提供短码的服务。直连可用服务根地址与配对码，也可粘贴完整的配对链接。手机上的 localhost 指向手机本身。
- 首次连接同网段电脑时允许本地网络访问。优先使用桌面加密配对或 HTTPS。普通局域网 HTTP 仅限可信网络，内容和授权信息在传输中没有加密。不要把明文服务暴露到公网。
- 首页的「设备与连接」显示当前连接。断开配对会清理本机授权、缓存、草稿和未发送消息。要吊销远端设备授权，在电脑的设备列表操作。不要把二维码、配对码和访问令牌放进截图或日志。

## 日常操作与边界

| 入口 | 可以做什么 |
| --- | --- |
| 首页 | 首席助理、Bot 和群聊、分组与未读、置顶对话、下拉刷新、新建 Bot 或群聊、修改名称与形象 |
| 设备与连接 | 查看授权范围和传输方式，选择跟随系统、浅色或深色，可选启动时继续上次打开的对话 |
| 聊天 | 消息流、引用、复制、表情、置顶列表、编辑和历史版本、停止生成。双方消息支持 Markdown 排版和查看原文。点 Bot 的文字回复，可用系统语音朗读、暂停或停止 |
| 排队消息 | 点摘要查看全文和等待原因。取消只影响选中的消息。Bot 对话支持「插话」，多条时显示「全部插话」。确认会把电脑收到请求时该对话的全部排队消息补充到当前任务，包含刚加入的内容。群聊只支持取消 |
| 输入区 | 多行草稿、群聊 @、相册、相机、粘贴图片、文件、设备端普通话听写。识别结果先进入草稿，确认后再发送 |
| 长消息 | 点加号选「展开输入框」，多行草稿还会显示展开按钮。可以选中文字加粗、设为标题、清单、引用或代码，预览排版后点「完成」返回。保留附件、群聊提及和引用，仍需点发送键 |
| 命令 | 在 Bot 对话或群聊开头输入 `/goal 汇总本周进展并列出待确认项`，可查看轮次、进展和停止目标。设备具备相应权限时，输入 `/` 可查找当前 Bot 启用的技能 |
| 附件 | 用户图片方形裁切，Bot 图片按比例显示，点开缩放或左右切换。支持打开回复中的本地文件链接，文件通过系统预览或分享。图片最多 10 张，每张 10 MB、合计 40 MB，单个普通文件上限 100 MB |
| 标题栏 | 点头像看资料，打开模型菜单、全部对话或消息查找。模型选择作用于整个 Bot，包含已有对话，保留服务端的简单消息快速路由 |
| 辅助字号 | 长按首页搜索或聊天标题放大查看。会话摘要最多排三行，输入框保留系统字号。模型列表可滚动，勾选后点「应用到全部对话」才提交 |
| 对话管理 | 新建、切换、重命名、置顶、归档、恢复、按标题或消息内容搜索。点搜索可集中找回草稿和未确认发送的记录，跳转后可回到最新。向上阅读历史时保留位置 |
| 任务 | 审批与提问卡、跟进事项、收件箱、今日概览、定时任务。可新建或编辑一次、每天、每周的基础计划，也可启停或手动运行 |
| 手势 | 从聊天左边缘右滑返回列表，在气泡上右滑引用、左滑看时间，也可从消息操作菜单选择。系统「减弱动态效果」可减少动作 |

排队与待发送是两种状态。排队消息已经由电脑接收。Bot 排队列表可从电脑刷新，群聊只展示本次运行中手机收到的排队回执。群聊在其他设备上的取消没有实时通知，手机点取消时可识别失效项。群消息已送达时，会在同步历史记录后移除对应回执。未确认发送的消息留在本机，可在搜索页查找。

实际能力由原服务授权决定。桌面 Companion 支持专用模型接口。直连服务修改模型或新建 Bot 需要管理员权限。普通配对可以查看当前模型。桌面加密通道不提供群聊置顶写入。桌面通道未开放完整收件箱和今日接口时，首页使用 Bot 与对话的未读、待确认和活跃状态。复杂任务规则、引擎和密钥配置、插件管理、文件系统和完整工作台继续使用电脑端。

### 数据与恢复

- 配对凭据写入设备 Keychain。工作区用服务地址和设备标识分区。草稿、待确认发送记录、列表和最近打开对话末尾最多 60 条已加载消息存放在受 iOS 文件保护的本地文件中，排除备份。锁屏等原因导致状态无法读取时暂停写入。
- 断网可以继续写草稿、搜索本机列表和当前已加载或缓存的对话。发送前持久化请求标识，回执丢失时用相同标识核对和重试，避免重复发送。失败内容可取回编辑。切换 Wi-Fi 与蜂窝数据、恢复联网或切回前台后从事件游标恢复，每次重连都核对会话列表和队列。游标过期时重新加载历史。搜索结果和更早的历史页也会核对送达记录。
- 从收件箱或搜索进入聊天时，按会话实际归属选择 Bot 或群。电脑端删除了当前对话时，手机重新同步后会回到列表，清掉已失效的历史。原先的本机草稿保留在对应标识下，不会移入其他对话。
- 朗读使用系统语音，跳过整段代码，只在主动选择后播放。离开当前对话、开始输入或切换到后台即停止。听写和朗读都不调用云端语音提供商。
- 没有常驻后台连接、远程推送、共享扩展或小组件。iOS 可能挂起网络操作。照片和文件在加入草稿时即可上传到所选服务。听写只在设备支持[本地识别](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition)时工作。
- 授权被撤销会退出工作区。若桌面加密身份变化，需要重新核实并配对。不要用明文连接绕过设备身份校验。

## 维护与回归

安装教程位于 [docs/iphone](docs/iphone/)。更新时编辑 [正文](docs/iphone/install.content.html) 和同目录的 `shots/` 示例图，用 `report-html` 的 `publish_report.py --offline` 生成候选文件，复查桌面和手机截图后用 `--accept` 发布。文档不参与应用编译。

在仓库根目录运行。`verify.sh` 额外需要 XcodeGen 和根工程的开发依赖，`--motion` 需要 ffmpeg 与 ffprobe。`--speech` 使用 Mac 上可用的中文和英文系统语音，在内存中合成两句示例，不播放或保存音频。测试仅使用临时数据和假引擎，禁止对个人工作区执行写入验证。

```sh
apps/ios/Verification/verify.sh --ui --motion --speech
apps/ios/Verification/simulator.sh
MAUS_IOS_DEVICE='iPhone SE (3rd generation)' MAUS_IOS_APPEARANCE=dark apps/ios/Verification/simulator.sh
```

第一条完成设计同步检查、工程再生成比对、语法与并发检查、共享代码编译、Swift 契约、加密互操作、长会话和隔离服务测试，再用 Mac Catalyst 的 UIKit 窗口生成 SwiftUI 界面快照，并输出角色动效短片和界面操作演示。加上 `--ui` 后还会在 Mac Catalyst 的隐藏窗口中通过辅助功能接口操作真实控件，结果见 `accessibility.log`。希望验证实际弹层时再加 `--presentations`，它临时打开一个可见的 UIKit 窗口，检查长文往返、附件、排队、切换模型和样例回复的停止与重发，结果见 `presentations.log`。`--ui --motion` 同时输出 `MausBot-flow.mp4`、`MausBot-effects.mp4`、`MausBot-stream.mp4`、`MausBot-motion.mp4` 和流式文字逐帧对照 `Reveal/`、`reveal.log`。建议先看 6.4 秒的 `MausBot-stream.mp4`，再看深色模式的 `MausBot-effects.mp4`。离屏录像按帧编码，`walkthrough.csv`、`effects.csv`、`stream.csv` 记录每帧实际采样毫秒数，动画时长以代码和实时采样为准。`--no-fixture` 可跳过本地服务。后两条需要完整 Xcode 26 或更高版本及 iOS 18+ 运行时，构建未签名的 Release，创建临时模拟器执行两个测试目标，导出附件后清理本次创建的模拟器。第三条指定小屏设备和深色外观，需要所选运行时支持该设备。也可在第一条末尾添加 `--ios`。默认产物位于 `apps/ios/.build/review`，可用 `MAUS_IOS_OUTPUT` 指定其他目录。

```sh
node apps/ios/Verification/web-design.mjs --write
(cd apps/ios && xcodegen generate)
```

Web 形象、配色或模型图标变化时运行第一条，并审查生成差异。增删 Swift 文件或调整目标时编辑 [project.yml](project.yml)，运行第二条，同步提交工程和共享 scheme。字体由系统提供。详见 [实现与验收说明](REVIEW.md)。
