# MausBot for iPhone

一个独立的 iOS 18+ 客户端。SwiftUI 负责页面和形象，UIKit、PhotosUI、VisionKit、PDFKit、Quick Look、UserNotifications 和 AVFoundation 负责系统交互。电脑或 Railway 继续运行现有 MausBot 服务，负责 Bot、任务、工具和工作目录。手机离开前台后，电脑仍可执行任务，重新打开 App 时同步结果。

**[把 MausBot 装到自己的 iPhone](docs/iphone/install.html)** · 连接并解锁 iPhone，打开这份指南，复制指令发给 Codex。安装、更新和续签都用同一段话。

## 先看界面

### 用 Xcode 调试已有的 Railway 服务

打开 [MausBot.xcodeproj](MausBot.xcodeproj)，选择 **MausBot Railway** 和你的 iPhone 或模拟器，按 **⌘R**。移除下面的离线样例参数。已有配对从钥匙串恢复，首次登录需要在 Railway 上已登录的网页核对设备名和代码。该 scheme 只用于本机 Debug，换电脑后从仓库根目录执行 `python3 apps/ios/Verification/railway.py` 重新生成。详见[本地开发说明](../../LOCAL_DEVELOPMENT.md)。

### iPhone 模拟器

用 Xcode 26 或更新版本打开 [MausBot.xcodeproj](MausBot.xcodeproj)，选择 MausBot scheme 和 iPhone 模拟器。工程已生成，运行 iOS 目标无需安装 XcodeGen 或 Node。首次构建请联网，等待 Xcode 获取锁定版本的 [LiveKit Swift SDK](https://github.com/livekit/client-sdk-swift) 与 WebRTC 依赖。建议先选支持 Liquid Glass 的系统。

使用 Xcode 27 时，模拟器显示在 [Device Hub](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub)。需要切换设备时，从 Xcode 菜单选择 Open Developer Tool → Device Hub，再在侧栏选择目标模拟器。手动检查输入时，若能用 Mac 键盘打字但屏幕上没有按键，请关闭 Simulate Hardware Keyboard，再用 Toggle Software Keyboard 显示屏幕键盘。

在 **Edit Scheme → Run → Arguments** 添加以下启动参数，按 ⌘R。

| Debug 启动参数 | 体验路径 |
| --- | --- |
| `--ui-fixture` | 打开 MausBot，展开工作过程，点按消息添加或更换表情。点标题栏的形象，换色并保存，返回查看历史气泡。发送一条消息，观察逐词淡入、换行上移、停止和重发 |
| 再加 `--ui-type` | 打开小满，对照中英混排、时间、列表和代码。切换系统的粗体文本，展开键盘检查最后一行和表情 |
| 再加 `--ui-reactions` | 使用此项时移除 `--ui-type`。打开小满查看短句、链接和多表情，打开 MausBot 查看竖图、单文件和多文件的角标 |
| 再加 `--ui-history` | 打开 MausBot，接收回复时向上翻历史，然后点向下箭头回到最新 |
| 再加 `--ui-review` | 点 MausBot 查看模型、上下文、工作和通话详情。小满有表格和消息来源，旅伴有三张可缩放的图片 |
| 再加 `--ui-permission` | 打开小绘，进入「待确认」，点「允许一次」后取消。检查确认框是否紧贴按钮 |
| 再加 `--ui-review --ui-confirm-model` | 打开 MausBot，切换模型或调整推理档位，检查权限变更提示的位置 |
| 再加 `--ui-files` | 点 MausBot，在输入区和展开的草稿中预览图片与 PDF。发送后从气泡打开相同附件。加上 `--ui-queue` 可检查排队中的附件 |
| 再加 `--ui-chat-links` | 进入 Daymark，检查气泡中的 Health Tracker 提及，点「晚餐与照片」进入协作对话，返回后回复最后一条并点摘要定位原文 |
| 再加 `--ui-work-stream` | 进入 MausBot 并发送预置草稿。观察进度说明和工具调用，收起后重新展开，核对最终答复 |
| 再加 `--ui-review --ui-routine-links` | 打开 MausBot，分别点任务卡片与定时消息标记，查看对应任务、当次运行和失效时的原始信息 |

样例在内存中播放固定回复，重新启动会重置修改。切换对话会重建样例历史。移除这些参数后正常启动，进入配对页。模型、附件等服务操作需要配对。

### 在 Mac 上连接临时服务

在仓库根目录运行以下命令。Mac 预览使用同一套页面和状态管理，窗口可缩到 320 点宽。它需要 macOS 15+、Swift 工具链、Node 24+ 和仓库依赖。首次使用新检出的仓库可执行 `pnpm install --frozen-lockfile`。

```sh
apps/ios/Verification/preview.sh --uikit
```

上面的命令通过 Mac Catalyst 运行 UIKit 输入框、手势、弹层和玻璃效果。去掉 `--uikit` 可运行 AppKit 版本。两种模式都可以加 `--build-only` 只构建预览。请通过脚本启动，独立打开生成的应用不会带入临时服务的连接信息。Mac 预览不测试真实音频输入、相机和远程推送。

预览在本机回环地址启动独立的临时服务，提供五个 Bot、一个群和样例消息。点 MausBot 查看产品走查对话，右滑引用，输入新问题看逐字回复。试试更改形象、群里输入 @、在输入框键入 `/`、搜索消息、选取原文添加评论。关闭窗口后清理临时工作区。预览不连接自己的电脑会话，也不需要 Apple 账户。相机、键盘、安全区和系统权限以 iPhone 为准。

### 体验动效和玻璃材质

点一个 Bot 进入主对话。轻点“已工作”展开步骤，再点具体步骤查看输入和结果。点气泡打开表情和操作，右滑回复，长按选取一段原文加入引用或评论。输入 Markdown 时直接显示排版，加号里的“展开输入框”沿用当前草稿。流式正文只让新内容淡入。上滑查看历史时，浮动顶栏和输入区透出下方内容。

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
| 首页 | 总协调 Bot 固定在上方。其余 Bot 按置顶、非置顶分组，各组按最近非活动消息时间降序。长按管理置顶、总协调、部门、未读和删除。底部保留设备、收件箱、应用与连接和搜索 |
| 设备与连接 | 查看连接、身份、通知与外观。管理员可生成二维码和一次性连接码，关闭面板时撤销。启动时自动恢复最近有效的主对话 |
| 应用与连接 | 在本机连接与开关 iPhone 原生能力（日历、系统闹钟、精确位置、短信与 iMessage、照片、快捷指令），查看和管理已设定的闹钟与已授权的快捷指令；只读查看非 iPhone 外部应用与自定义 MCP 状态（标注在电脑上管理） |
| 聊天 | 消息流、引用、复制、表情、置顶列表、编辑和历史版本、停止生成。双方消息支持 Markdown 排版和查看原文。点 Bot 的文字回复，可用系统语音朗读、暂停或停止 |
| 排队消息 | 点摘要查看全文和等待原因。取消只影响选中的消息。Bot 对话支持「插话」，多条时显示「全部插话」。确认会把电脑收到请求时该对话的全部排队消息补充到当前任务，包含刚加入的内容。群聊只支持取消 |
| 输入区 | 加号菜单依次为拍照、选择图片、选择文件、Goal 模式、Learn 模式、展开输入框。群聊 @ 成员作为整块头像和名称插入，退格可整体删除 |
| 长消息 | 行内和展开编辑器共享 Markdown 编辑状态，附件与引用保留在编辑区域上方。收起后继续编辑或发送。长按气泡可拖动系统选区，引用其中一段并附评论 |
| 命令 | 在 Bot 对话或群聊开头输入 `/goal 汇总本周进展并列出待确认项`，可查看轮次、进展和停止目标。设备具备相应权限时，输入 `/` 可查找当前 Bot 启用的技能 |
| 附件 | 用户图片方形裁切，Bot 图片按比例显示。全屏预览可翻页、双击和双指缩放，长按图片可在触点附近复制、保存或分享原图。PDF 支持缩放阅读，其他文档使用系统预览。图片最多 10 张，每张 10 MB、合计 40 MB，单个普通文件上限 100 MB |
| 标题栏 | 点头像查看资料，左侧选择账号、模型和推理档位。模型切换作用于整个 Bot 和已有对话，简单消息的快速路由保留。右上角有查找消息、定时任务、Skills、记忆和跟进 |
| 对话 | 首页、全局搜索和启动恢复只进入主对话。可从收件箱或消息里的协作链接进入对应对话，右滑返回原位置。阅读历史时接近顶部自动加载。点回复预览、置顶消息或搜索结果定位，点输入框上方居中的向下箭头回到最新消息 |
| 状态 | 点上下文环查看用量、压缩或重新开始。工作计时放在输入区上方。定时与主动式消息在正文前标明来源。点定时任务卡片看详情，点定时标记查当次运行 |
| 工作过程 | 公开的进度说明和工具调用一起展开或收起。支持进度标记的服务可以从第一段文字开始流式显示，其他服务会在下次工具调用或后续答复到达时归并进度。原始推理流不显示 |
| 实时通话 | Bot 对话的输入框为空时点波形，按提示允许麦克风。服务端需配置实时通话。通话提供静音、扬声器和挂断，切到后台自动结束。聊天中的通话记录可查看关联请求、工具和口述 |
| 任务 | 支持审批和提问卡，部分变更需要到电脑端审阅。历史卡片按任务标识打开，已删除或已撤销时只显示原消息。定时任务按当前 Bot 分开，可新建或编辑一次、每天、每周的计划，启停、手动运行或查看记录。跟进详情显示依据、检查时间和结果 |
| 手势 | 从聊天左边缘右滑返回列表，在气泡上右滑引用、左滑看时间，也可从消息操作菜单选择。系统「减弱动态效果」可减少动作 |

排队与待发送是两种状态。排队消息已经由电脑接收。Bot 排队列表可从电脑刷新，群聊只展示本次运行中手机收到的排队回执。群聊在其他设备上的取消没有实时通知，手机点取消时可识别失效项。群消息已送达时，会在同步历史记录后移除对应回执。未确认发送的消息留在本机，可在搜索页查找。

实际权限由服务端控制。普通配对可查看当前模型，管理员可管理账号和引擎。桌面 Companion 可切换模型，群聊置顶写入和部分管理操作受限。桌面加密通道使用本地未读和待确认项目构建收件箱。复杂计划规则、完整文件管理和工作台继续使用电脑端。

### 配套服务

Xcode 运行只会更新手机上的应用。已有 Railway 实例需要单独更新服务端，保留原有数据目录和设备配对。这次的服务端变更涉及以下功能。

- Codex 从第一段公开进度开始区分工作说明和最终答复。旧服务仍可使用聊天，进度可能稍后才归入工作过程。
- 首次运行定时任务时，已有连接保留当前消息列表。上传的图片进入受限对话后，服务器在下一次请求时重新检查可见范围。
- 主对话范围搜索、跟进的下次检查时间、首次保存记忆和移除库技能时的来源校验也需要新版服务。

通过桌面加密通道连接时，Companion 也要包含本版本的路由规则，才可使用上下文操作和实时语音中继。

### 新消息提醒

前台默认提醒其他聊天的新消息。停留在当前对话底部时静默。设备页可以关闭。个人免费签名保留前台提醒，锁屏和离开 App 后的推送需要可启用 Push Notifications 的签名和配置完成的中继。参见 [Apple 支持的应用能力](https://developer.apple.com/help/account/reference/supported-capabilities-ios/) 与 [注册 APNs](https://developer.apple.com/documentation/usernotifications/registering-your-app-with-apns)。

具备权限时，在本机 `Signing.local.xcconfig` 设置 `MAUSBOT_APS_ENTITLEMENT = development`，发行环境使用 `production`。需确保描述文件授权该能力，且中继的 APNs 环境和 topic 与 Bundle ID 一致。重新构建后在「设备与连接」中开启锁屏通知。状态变为“已注册”只说明中继接受了设备，还要在实际 iPhone 锁屏时核查送达、点击和未读状态。

### 数据与恢复

- 配对凭据写入设备 Keychain。工作区用服务地址和设备标识分区。草稿、待确认发送记录、列表和最近打开对话末尾最多 60 条已加载消息存放在受 iOS 文件保护的本地文件中，排除备份。锁屏等原因导致状态无法读取时暂停写入。
- 断网可以继续写草稿、搜索本机列表和当前已加载或缓存的对话。发送前持久化请求标识，回执丢失时用相同标识核对和重试，避免重复发送。失败内容可取回编辑。切换 Wi-Fi 与蜂窝数据、恢复联网或切回前台后从事件游标恢复，每次重连都核对会话列表和队列。游标过期时重新加载历史。搜索结果和更早的历史页也会核对送达记录。
- 从收件箱或搜索进入聊天时，按会话实际归属选择 Bot 或群。电脑端删除了当前对话时，手机重新同步后会回到列表，清掉已失效的历史。原先的本机草稿保留在对应标识下，不会移入其他对话。
- 朗读使用系统语音，离开对话、重新输入或切到后台即停止。实时通话将麦克风音频发给服务端配置的语音提供商，仅在授权并主动接通时启用。
- 图片预取与预览共用按连接分区的原图缓存。磁盘上限 128 MiB，超过 30 天未使用的文件在缓存维护时清除。断开配对会清理对应缓存。
- iOS 可能挂起后台网络操作。照片和文件在加入草稿时即可上传到所选服务。
- 授权被撤销会退出工作区。若桌面加密身份变化，需要重新核实并配对。不要用明文连接绕过设备身份校验。

## 维护与回归

安装教程位于 [docs/iphone](docs/iphone/)。更新时编辑 [正文](docs/iphone/install.content.html)，用 `report-html` 的 `publish_report.py --offline --sidebar collapsed --document-layout` 生成候选文件，复查桌面和手机截图后用 `--accept` 发布。文档不参与应用编译。

在仓库根目录运行。`verify.sh` 额外需要 XcodeGen 和根工程的开发依赖，`--motion` 需要 ffmpeg 与 ffprobe。`--speech` 使用 Mac 上可用的中文和英文系统语音，在内存中合成两句示例，不播放或保存音频。测试仅使用临时数据和假引擎，禁止对个人工作区执行写入验证。

```sh
apps/ios/Verification/verify.sh
MAUS_IOS_DEVICE='iPhone 17' apps/ios/Verification/simulator.sh
```

第一条检查设计同步、生成工程、Swift 并发、加密互操作、长会话和隔离服务。第二条使用完整 Xcode 构建未签名的 Release，在指定的单台模拟器上执行原生测试与 UI 测试，导出截图并清理临时设备。默认产物在 `apps/ios/.build/review`，可用 `MAUS_IOS_OUTPUT` 改目录。需要研究动效时可单独加 `--ui --motion` 输出视频，`--no-fixture` 可跳过隔离服务。见[本轮验收记录](docs/iphone/acceptance.md)。

```sh
node apps/ios/Verification/web-design.mjs --write
(cd apps/ios && xcodegen generate)
```

Web 形象、配色或模型图标变化时运行第一条，并审查生成差异。增删 Swift 文件或调整目标时编辑 [project.yml](project.yml)，运行第二条，同步提交工程和共享 scheme。字体由系统提供。详见 [实现与验收说明](REVIEW.md)。
