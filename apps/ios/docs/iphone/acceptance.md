# iPhone 聊天与工作区验收

对应 `feature/ios` 的 28 项体验反馈、6 项补充需求和后续 11 张截图。测试只用专用 iPhone 17 模拟器、样例消息、临时授权、本地回环服务和模拟提供商。个人的 Bot、聊天记录和 Railway 数据没有用于写入测试。没有在本轮使用真实账号进行 Railway 登录。

## 本机复查记录

- 用 Xcode 27.2 构建完整回归所用的 Debug 应用。本机更新到 Xcode 27.3 后，使用 iPhoneOS 27.3 SDK 编译 arm64 的 `MausBot Railway` Debug 和 `MausBot` Release，检查权限说明、通话依赖和测试资源隔离。两项构建均通过，0 警告，未签名，不能直接安装。私有方案开启调试连接，未启用离线样例。Release 中找不到调试连接变量名。两个版本的可执行文件均未发现该私有服务的完整地址。
- 同一台 iPhone 17 模拟器（iOS 27.2）上，Xcode 完整回归通过 81 项，包含 22 项原生测试和 59 项界面测试，0 失败、0 跳过。设备邀请、推送载荷、消息、附件和通话记录使用样例数据。
- 完整回归的通话协商用例结束时记录过一次 `AUIOClient_StartIO failed`。改为等待本地连接关闭再恢复测试音频设置后，原生测试和额外三轮协商复测均通过，未再出现这条日志。应用动态库和界面测试程序在两次构建中的 SHA256 相同。
- Swift 6 严格并发与警告检查通过。命令行契约包含 322 个检查点，另有 100 个传输互操作向量、5 个优化构建性能场景和 267 个本地隔离服务检查点。原生 XCTest 会复用部分契约，数量分开列出。
- Web、服务端、Companion、手机协议和本地推送中继共复测 67 个不同的测试文件，1,631 项通过，0 失败。另有 2 项仅在 Linux 运行的 Codex 会话恢复测试，macOS 按平台条件跳过。这里统计与本次修改相关的用例，没有运行仓库中所有其他功能的用例。
- 单独在 `server/index.test.ts` 按名称选择了 7 项 HTTP 测试，全部通过。检查按消息下载、图片预览的类型与缓存，以及请求与原 Bot 和会话的绑定。其余 338 项不在这次选择范围。
- 从临时工作区的聊天请求创建一次性任务，将返回的卡片和任务列表交给 Swift 核对归属、标识、计划与正文。另一条消息用模拟 Codex 提供商生成 8 段增量，Swift 从前 4 段依次还原公开进度，并核对工具、进度与最终答复的分组。
- 项目根目录、服务端、手机协议和 Cloudflare 控制平面通过 TypeScript 检查。Oxlint 检查 7,078 个文件，0 警告、0 错误。
- Web 与 Swift 各生成 8 组片段引用，交叉解码核对正文、选区和评论。测试包含重复片段、中文与多码元字符，检查 Web 和 Swift 对 UTF-16 位置的理解是否一致。

## 如何阅读结果

[界面交互](../../UITests/MausBotUITests.swift)在 iOS 上操作实际控件。[原生交互](../../Tests/NativeInteractions.swift)覆盖 TextKit、麦克风处理和本机 WebRTC 协商。[数据契约](../../Tests/Contracts.swift)检查边界值。[隔离服务](../../Verification/Smoke.swift)用临时工作区核对客户端与服务端的真实读写。下表的界面用例名省略 `test` 前缀。

### 首页、消息和连接

| 编号 | 应有行为 | 复查位置 |
| --- | --- | --- |
| 01 | 初次连接、短时断开和重试保持安静。前台连续离线 10 秒后才显示重试。授权被撤销仍立即提示 | OfflineGrace，WorkspaceView |
| 02 | 首页、全局搜索、恢复和列表手势只进入主对话。副对话的通知先定位到收件箱，再由用户打开 | AlertToInboxOnly，InteractiveDrawerRoundTrip，主对话与恢复契约 |
| 03 | 返回后整行取消高亮，草稿和未读状态各自保留 | HomeAndSelection，DraftBelongsToItsConversation |
| 04 | 表格按内容分配列宽，中文自动换行，整行跟随最高单元格，过宽时可横滚 | HomeAndSelection 逐行比较相邻边界，Markdown 契约 |
| 05 | 首页删去前进按钮，保留新建入口 | HomeAndSelection，SearchAndReturn |
| 06 | 不显示未读筛选，不保存筛选值，读过的 Bot 仍在列表 | Sidebar，HomeAndSelection |
| 07 | 当前对话读到底时静默。其他新消息按配对身份、会话和序列号去重，可点回对应会话。设备页区分仅前台、待注册、拒绝与已注册 | AlertOpensPrimaryOnce，AlertToInboxOnly，SimulatedNotificationTap，推送路由和中继用例。真实 APNs 见下文 |
| 08 | 主形象固定。其余 Bot 先置顶再非置顶，各组按活动记录以外的最后一条消息倒序，无本地记录时使用服务端预览时间。当天只显示时分，跨天同时显示日期 | Sidebar，MessageStamp，HomeAndSelection，[Web 排序](../../../../src/lib/sidebar-layout.ts) |

### 聊天、输入与模型

| 编号 | 应有行为 | 复查位置 |
| --- | --- | --- |
| 09 | 上下文显示占比、分类、预留和空余。支持压缩和 Start fresh，重置先确认，保留历史 | ContextBreakdownAndFreshCancel，ContextUsage，服务端上下文测试 |
| 10 | 波形键进入实时通话。拒绝权限、服务未开通、中断或重复挂断后仍能回到草稿。检查静音、扬声器、音频转换和挂断回收 | LiveCallControlsAndExit，VoicePermissionDenied，VoiceUnavailableReturnsToDraft，VoicePCM，RapidHangupAndAudioInterruption，LocalWebRTCNegotiation。真机通音见下文 |
| 11 | 加号固定为拍照、选择图片、选择文件、Goal 模式、Learn 模式、展开输入框。切换模式保留正文 | InputMenuOrderAndModes，GoalRequiresAnInstruction，隔离工作区的 Goal 卡与停止用例 |
| 12 | 两种尺寸共用同一个原生 Markdown 编辑核心，边输入边排版。移除格式工具栏和草稿预览 | LongDraftRoundTrip，DraftAfterResumeAndRotation，IMEListsLongTailAndCaret |
| 13 | 多行中英文草稿可滚到末字继续输入，组合输入期间不重置标记区，回车可续列表 | IMEListsLongTailAndCaret，LongDraftRoundTrip |
| 14 | 群聊提及由头像与名称组成，光标停在两端，回删、复制、撤销与发送保留语义 | RoomMentionsAndDraftRestore，TokenBackspaceUndoAndCopy，SendingClearsUndoHistoryOnlyForThisDraft |
| 15 | 竖屏唤起键盘、键入、清空和切换发送状态时顶部形象保持可见。横屏键盘占满可用高度时收起顶栏并提供收键盘键。返回列表再进入时保留文字，键盘保持收起 | ComposerKeepsFocusAcrossActionChanges，LongDraftRoundTrip，DraftAfterResumeAndRotation |
| 16 | 模型面板包含账号用量、套餐、提供商、搜索、全部模型、推理选项和账号管理。确认权限冲突后，切换对整个 Bot 的新旧对话生效。运行中只允许支持的下轮调节 | ModelSelectionAndProviderAccounts，BusyModelAndWorkTime，SearchAndReturn，隔离服务的直连和 Companion 写入 |

### 管理与导航

| 编号 | 应有行为 | 复查位置 |
| --- | --- | --- |
| 17 | 长按和右键共用菜单。置顶、总协调、部门、标记未读、删除依次排列，删除二次确认 | HomeAndSelection，HomeView，管理操作契约 |
| 18 | 设备页可查看状态、身份、服务地址、生成并刷新二维码和一次性连接码。最近有效主对话自动恢复 | ConnectionAppearance，DeviceInviteAndPreferences，临时配对、重放拒绝、刷新和撤销 |
| 19 | 首页底部仅设备、收件箱、搜索。定时任务由当前 Bot 的工具菜单进入 | SearchAndReturn，HomeAndSelection |
| 20 | 查找消息、定时任务、Skills、记忆、跟进按此顺序排列。查找保留关键词，另外四项按 Bot 取数、管理并校验权限 | BotMenuAndSearch，BotRoutines，BotSkills，BotMemory，BotFollowUps，服务端限制会话范围的搜索用例 |
| 21 | 跟进整行打开详情，菜单按钮独立对齐。计划、证据、检查与时间线各有独立标识。变更校验版本 | BotFollowUps，bot-followups-v2 路由测试 |
| 22 | 通话记录可点入，查看时长、状态、记录和时间线 | InlineWorkAndCallRecord，隔离通话结束后重复挂断只生成一条记录 |
| 23 | 气泡操作条为浮层，不参与消息排版。展开和收起工作步骤时保持阅读位置 | InlineWorkAndCallRecord，SwitchBetweenMarkdownAndSource，ReactionOnBubbleCorner |
| 24 | 定时任务和主动式消息标记在气泡顶部，显示来源与时间，隐藏一次性回执 | HomeAndSelection，消息来源契约 |
| 25 | 工作中状态和计时常驻输入框左上方，向上翻阅仍可见。开始事件先到时先在本地计时，收到服务端开始时间后校准 | BusyModelAndWorkTime，LocalStreamFinishesAtTheLatestMessage，ReadEarlierMessagesWhileStreaming |
| 26 | 置顶、搜索和回到底部使用减速滚动。跨历史窗口使用有方向的过渡，开启减弱动态效果时简化 | PinAndAutomaticPagination，BotMenuAndSearch，隔离工作区的 90 条消息历史窗口 |
| 27 | 已完成的过程显示工作时长，点开后在原位展开单步和输出 | InlineWorkAndCallRecord，ChatWorkView，工作分组契约 |
| 28 | 接近顶部自动加载，等待拖动结束再合并，以第一条可见原始消息和纵向偏移恢复位置 | PinAndAutomaticPagination，PartiallyVisiblePageAnchor，Transcript.prepend，TimelinePosition |

### 补充的六项体验

| 编号 | 应有行为 | 复查位置 |
| --- | --- | --- |
| 29 | 全屏画廊可翻页、双击、双指缩放、拖动、单击退出，长按复制、保存或分享 | FullScreenGallery，SaveAndShareOriginal。分享只打开系统面板，不发给第三方 |
| 30 | 消息行准备显示时预取前后各七条以内的邻近图片，缩略图与预览共用原图。同一授权下重启可从磁盘读取，超过容量和有效期时淘汰，解除配对后清除 | CitationAndImageStorage，7 张图的两批并发预取，隔离服务的授权插图下载和离线读取 |
| 31 | 左滑时间与首页共用规则，当天只显示时分，跨天带日期，跨年带年份 | SlowSwipeOnReplyAndEdgeNavigation，MessageStamp，ChatView |
| 32 | 避免流式增量重复构建整个列表。图片处理离开主线程，内存告警时回收，纠正编辑器撤销和通话结束时的生命周期问题 | [长对话压力脚本](../../Verification/Load.swift)，LocalStreamFinishesAtTheLatestMessage，StopPartialReplyAndSendAgain。真机持续滚动见下文 |
| 33 | 可选取气泡中的部分文字，直接引用或附加评论，保留重复片段的准确位置并沿用 Web 引用格式 | HomeAndSelection，NativeSelectiveCitation，Swift 与 Web 引用测试 |
| 34 | 折叠和展开时，文件、图片与引用在文字输入区上方，支持移除 | DraftFilesAboveBothEditors，ReplyAndCancelPreservesText |

## 后续图片与同类场景

以下按原图文件名排序。测试在同一台模拟器的隔离会话运行，照片、文档、任务与聊天内容都来自测试数据。

| 原图 | 在手机上的检查 | 复查位置 |
| --- | --- | --- |
| 01 | 回到最新按钮水平居中。发送前、展开草稿、排队中和发送后都能预览附件。检查首次出现工作步骤时的透明度 | ReadEarlierMessagesWhileStreaming，PreviewBeforeAndAfterSending，QueuePreviews，WorkStreamAndCollapse |
| 02 | 详情长标题多行左对齐。展开后核对粗体、中文标点、列表、表格和链接 | BotRoutines，Markdown 契约 |
| 03 | 最近运行列表的第二行与首行左侧一致，状态和展开箭头留在右边 | RunListAndInboxWidths，ToolRow，RoutineRunRow |
| 04 | 记忆编辑页的取消和保存按钮给文字留出横向内边距，放弃修改的确认面板指向取消 | BotMemory |
| 05 | 阅读记忆文件时，编辑按钮随文字加宽。返回图标保留圆形触控区 | BotMemory |
| 06 | 确认框靠近触发按钮。覆盖断开配对、邀请管理员、删除 Bot 或任务、放弃编辑、重置上下文、处理排队消息、停止跟进、停用技能、测试服务连接、授权一次和模型权限 | DeviceConfirmationAnchor，HomeAndSelection，BotRoutines，BotMemory，ContextBreakdownAndFreshCancel，InspectQueuedMessageAndKeepIt，BotFollowUps，BotSkills，ModelSelectionAndProviderAccounts，PermissionConfirmation，ModelPermissionAnchors |
| 07 | 收件箱、外观、邀请权限、记忆和任务频率的分段选择占满内容区。推理档位较少时铺满整行，较多时可横向滑动 | RunListAndInboxWidths，DeviceConfirmationAnchor，BotMemory，ModelSelectionAndProviderAccounts，ModelPermissionAnchors |
| 08 | 公开进度使用正文颜色、工具行字号，不带圆点、独立箭头或时间。增量追加，随工具整组展开和收起，保留独立的最终答复 | WorkStreamAndCollapse，工作分组和协议契约 |
| 09 | 长按气泡选字，引用、添加评论、完成淡入。点完成或引用后淡出。另查引用与评论草稿 | LongPressSelectionFade，HomeAndSelection，NativeSelectiveCitation |
| 10 | 分别在放大后的左上、右下和翻页后的横图内长按，检查菜单与按压点距离。在图片外的黑边长按不触发菜单。复制、写入模拟器照片、打开系统分享面板 | GalleryMenuFollowsPress，FullScreenGallery，SaveAndShareOriginal |
| 11 | 点同名卡片，按所属 Bot 和任务 ID 打开详情。运行回执和气泡上的定时标记能进入当次运行。不可用时保留只读消息，不显示管理操作 | ChatRoutineLinks，RoutineValidation |

### 范围与限制

- **定时任务**　创建卡片用 `resultId` 定位任务，变更和手动运行用 `operation.routineId`。跨 Bot 请求使用 `forBot.botId`。仅显示目标 Bot 可见的任务。自动批准的任务可能同时带有 `dismissed`，表示审批提示已经关闭，按批准结果打开详情。过期、撤销、拒绝、无权限或已清理的卡片不会按名称匹配别的任务。待确认的敏感变更仍需从电脑端审阅。
- **文件预览**　对样例 PDF 检查可见页中的图案、白纸和清单文字。其他可预览格式由系统处理，格式不支持时可调用系统分享。自己的文档副本按配对与会话隔离，最多 256 MB，超过七天失效。缓存未命中时，已发送文件仍需服务端允许下载。
- **图片菜单**　使用滚动视图中手指所在的可见坐标，缩放和平移后重新计算。放大后的左上、右下和翻页后的横图三处长按，触点到三个按钮外接矩形的最近距离依次为 28.85、29.03、19.48 pt。矩形没有包含指向触点的箭头、菜单内边距或阴影。
- **原图核验**　从全屏预览复制，在独立接收应用的系统编辑菜单选择粘贴。测试用 PNG 的原始缓存、模拟器照片和粘贴结果均为 360 × 480、162,570 字节，SHA256 相同。分享测试打开系统面板后取消。
- **确认面板**　确认框以发起按钮定位。对 13 个入口共检查 15 种情况，分别记录发起按钮和取消选项的屏幕坐标。错误提示和需要文字输入的操作保留系统对话框。模型和推理档位使用同一确认框，额外检查了横向滚动后的位置。没有在个人环境执行删除、授权或账号变更，也未覆盖所有服务商的权限组合。

## 手势和滚动复查

- **连续加载**　跳到第一条置顶消息后下拉，再向上翻一页。两次加载前后，页首的屏幕纵坐标都为 174 pt。另一次从第二条消息下拉 44 pt，第一条只露出一部分。手指松开后，原消息相对于起点移动了 34 pt，未被对齐到页首。随后向下拖动，确认更早的消息已经可见。
- **时间和引用**　同一屏左滑时，跨天消息同时显示日期与时分，当天消息只显示时分。松手后恢复原位置，右滑气泡进入引用，从屏幕边缘右滑返回列表。
- **键盘与长回复**　切后台、回前台、横竖屏切换后可继续编辑同一草稿。定向连续复测三次，输出前后阅读中的同一条消息均停在 369 pt。回复时留在底部会自动跟随，向上阅读时不强制拉回。当前回复完成后可点输入区上方居中的向下箭头回到最新消息。402 pt 宽的模拟器上，按钮中心的横坐标为 201 pt。

## 性能抽查

在同一台 Mac 上用两个版本的 Swift 运行优化构建。对同一条包含 80 个图片链接的消息连续处理 60 次，分别测量每次解析和复用解析结果的总耗时。另一项测量在已有 18,000 个字符的中文回复末尾追加 20 次的总耗时。

| 编译器 | 重复解析 | 复用结果 | 长回复追加 |
| --- | --- | --- | --- |
| Swift 6.4.2 | 141 ms | 4.6 ms | 122 ms |
| Swift 6.4.4 | 109 ms | 3.2 ms | 93 ms |

另载入 1,000 条消息，把 300 个 Unicode 增量各回放两次，检查消息顺序、去重和显示行数。这组结果只反映各次运行的解析与数据处理开销。两次测试时 Mac 负载不同，不能把耗时差异归因于编译器版本。设备帧率需要单独测量。

之前的完整回归在旋转时记录到 SwiftUI 滚动位置与可见性回调在同一帧多次更新的提示。现在会话保持在底部时由末行判断是否跟随，拖动、减速或阅读历史时才跟踪滚动区间。图片预取由相邻消息行的出现驱动。针对滚动阈值、旋转并切换后台、流式回复中上翻和搜索返回各复测两次，全部通过。这 8 次定向复测和随后包含 81 项用例的完整回归期间，在 MausBot 进程的 SwiftUI、AttributeGraph 和 KeyboardArbiter 日志中均没有匹配到错误或故障。

## 设备与外部服务边界

- **通知**　使用系统本地通知测试点击后返回正确对话。另将本地中继生成的远程推送载荷注入模拟器，确认错误配对不会弹出前台横幅，正确配对会提醒后自动收起。真实锁屏推送还需要 [Apple 的推送能力](https://developer.apple.com/help/account/reference/supported-capabilities-ios/)、匹配 Bundle ID 的签名与中继。已核对 Xcode 解析的构建设置，默认不请求推送签名权限，开发版和发布版分别映射到沙箱与生产环境。在具备这些条件的设备上，应锁屏接收一条新消息，点开后核对定位、去重和已读清除。个人免费签名默认启用前台提醒。
- **语音**　本机 WebRTC 协商、PCM 编解码、通话控制和模拟提供商能验证分开的环节。真实 iPhone 仍需在授权工作区中检查麦克风、听筒、扬声器、蓝牙切换、双向语音、挂断与记录落库。
- **性能**　Mac 压力测试覆盖长消息、流式数据与去重。真机需要在日常聊天量下检查长图列表、连续分页及键盘动画的响应。模拟器结果无法排除特定设备、音频路由和网络条件下的卡顿。
