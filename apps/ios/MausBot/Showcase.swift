#if DEBUG || VERIFICATION
import SwiftUI
#if os(iOS) && targetEnvironment(simulator)
import UserNotifications
#endif

@MainActor private final class ShowcaseAlarmScheduler: PhoneAlarmScheduler {
    var live: [UUID: SystemAlarmSnapshot] = [:]

    func permissionState() -> PhonePermissionState { .authorized(grant: "full") }
    func requestAccess() async -> Bool { true }
    func liveAlarms() throws -> [SystemAlarmSnapshot] { Array(live.values) }
    func schedule(_ record: PhoneAlarmRecord) async throws {
        live[record.id] = SystemAlarmSnapshot(
            id: record.id,
            hour: record.hour,
            minute: record.minute,
            weekdays: record.weekdays,
            state: "scheduled"
        )
    }
    func cancel(id: UUID) throws { live.removeValue(forKey: id) }
    func stop(id: UUID) throws { live.removeValue(forKey: id) }
}

@MainActor enum Showcase {
    static let morningAlarmID = UUID(uuidString: "00000000-0000-0000-0000-000000000730")!
    static let eveningAlarmID = UUID(uuidString: "00000000-0000-0000-0000-000000002230")!

    static func stamp(_ minute: Int) -> Double {
        let date = DateComponents(year: 2026, month: 12, day: 10, hour: 14, minute: minute)
        return (Calendar(identifier: .gregorian).date(from: date) ?? .now).timeIntervalSince1970 * 1000
    }

    static func make() -> Workspace {
        let endpoint = URL(string: "https://ios-fixture.invalid")!
        let connection = Connection(origin: endpoint, token: "", deviceID: "ui-test", serverName: "MausBot")
        let alarmScheduler = ShowcaseAlarmScheduler()
        let morning = PhoneAlarmRecord(
            id: morningAlarmID,
            title: "早间站会",
            hour: 7,
            minute: 30,
            weekdays: ["MO", "TU", "WE", "TH", "FR"],
            snoozeMinutes: 9,
            enabled: true,
            state: "scheduled",
            updatedAt: stamp(1)
        )
        let evening = PhoneAlarmRecord(
            id: eveningAlarmID,
            title: "睡前整理",
            hour: 22,
            minute: 30,
            weekdays: [],
            snoozeMinutes: 9,
            enabled: false,
            state: "inactive",
            updatedAt: stamp(2)
        )
        alarmScheduler.live[morning.id] = SystemAlarmSnapshot(
            id: morning.id,
            hour: morning.hour,
            minute: morning.minute,
            weekdays: morning.weekdays,
            state: "scheduled"
        )
        let model = Workspace(server: Server(connection: connection), file: nil, alarmScheduler: alarmScheduler)
        model.preview = true
        model.status = .online
        model.admin = true
        model.local.phoneApps = ["calendar", "alarms"]
        model.phoneBridge.alarms.seedPreview([morning, evening])
        model.phoneBridge.shortcuts.seedPreview([
            PhoneShortcutRecord(
                id: UUID(uuidString: "00000000-0000-0000-0000-000000000901")!,
                name: "晨间简报",
                summary: "读取今日日程与天气播报",
                inputHint: "",
                returnsOutput: true,
                confirmBeforeRun: true,
                enabled: true,
                updatedAt: stamp(1)
            ),
        ])
        model.phoneBridge.setPermissionOverride(.authorized(grant: "full"), for: .calendar)
        model.phoneBridge.setPermissionOverride(.authorized(grant: "full"), for: .alarms)
        model.phoneBridge.setPermissionOverride(.authorized(grant: "when_in_use_precise"), for: .location)
        model.phoneBridge.setPermissionOverride(.authorized(grant: "send"), for: .messages)
        model.phoneBridge.setPermissionOverride(.authorized(grant: "full"), for: .photos)
        model.phoneBridge.setPermissionOverride(.authorized(grant: "enabled"), for: .shortcuts)
        if CommandLine.arguments.contains("--ui-dark") { model.local.appearance = .dark }
        model.peers = [
            Peer(defaultBot: Peer.Original(), id: "maus", threadId: "plan", name: "MausBot", color: "blue",
                 chiefOfStaff: true, tasks: [Conversation(threadId: "plan", title: "周五的产品走查"),
                     Conversation(threadId: "idea", title: "下周的灵感清单")],
                 modelSelection: ModelChoice(instanceId: "claude", model: "claude-sonnet-5-5"), description: "整理日程、跟进项目，协调其他 Bot。"),
            Peer(id: "read", threadId: "notes", name: "小满", color: "green", mascotBody: "glyph-clover-green",
                 section: "常用", unread: true, tasks: [Conversation(threadId: "notes", title: "设计观察 · 第 42 期", unread: true)]),
            Peer(id: "trip", threadId: "routes", name: "旅伴", color: "purple", mascotBody: "glyph-cloud-purple",
                 section: "常用", tasks: [Conversation(threadId: "routes", title: "周末去杭州的路线")]),
            Peer(id: "flow", threadId: "ci", name: "开发搭档", color: "blue", mascotBody: "glyph-hex-blue",
                 section: "工作", working: true, tasks: [Conversation(threadId: "ci", title: "检查构建", busy: true)]),
            Peer(id: "art", threadId: "cover", name: "小绘", color: "pink", mascotBody: "glyph-flower-pink",
                 section: "工作", activity: "waiting-on-you", tasks: [Conversation(threadId: "cover", title: "封面方向")]),
            Peer(id: "team", threadId: "room", name: "发布小组", memberIds: ["flow", "art", "read"],
                 tasks: [Conversation(threadId: "room", title: "上线前检查")])
        ]
        model.engines = Engines(instances: [
            Engines.Instance(instanceId: "claude", displayName: "Claude", models: .init(options: [
                .init(id: "claude-opus-5", label: "Claude Opus 5"),
                .init(id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5"),
                .init(id: "claude-haiku-4-5", label: "Claude Haiku 4.5")
            ]), capabilities: .init(effortLevels: ["low", "medium", "high"], agentsMcp: true))
        ])
        if CommandLine.arguments.contains("--ui-review") {
            let now = Double.nowMS
            for i in model.peers.indices {
                model.peers[i].previewMessageAt = now - Double(i) * 28_800_000
            }
            model.engines?.instances[0].driverKind = "claudeAgent"
            model.engines?.instances[0].snapshot = .init(state: "available", authenticated: true,
                                                         account: .init(email: "studio@example.org"), version: "2.1")
            model.engines?.instances[0].models?.default = "claude-opus-5"
            model.engines?.instances[0].models?.options += [
                .init(id: "fast", label: "Sonnet Fast"), .init(id: "next", label: "Opus Fast"),
                .init(id: "blocked", label: "Archive", orgBlocked: true)
            ]
            model.engines?.instances.append(.init(instanceId: "antigravity", displayName: "Google Gemini (Antigravity)",
                driverKind: "antigravityAgent", models: .init(options: [.init(id: "gemini-3-pro", label: "Gemini 3 Pro")]),
                snapshot: .init(state: "available", authenticated: true, account: .init(email: "long.account.name@example.org"))))
            model.engines?.instances.append(.init(instanceId: "local", displayName: "Ollama", driverKind: "openai-compat",
                models: .init(options: [.init(id: "local-vision", label: "Vision", variants: [
                    .init(id: "low", label: "低"), .init(id: "high", label: "高")
                ], loaded: true)]), capabilities: .init(modelVariants: true), snapshot: .init(state: "available"), access: "custom"))
            model.peers[3].modelSelection = model.peers[0].modelSelection
            model.peers[2].pinned = true
            model.peers[2].modelSelection = model.peers[0].modelSelection
            model.peers[0].tasks?[0].pinnedMessageIds = [CommandLine.arguments.contains("--ui-partial-pin") ? "row-2" : "row-1"]
            if CommandLine.arguments.contains("--ui-confirm-model") {
                model.peers[0].tasks?[1].approvalMode = "custom"
                model.engines?.instances[0].capabilities?.effortLevels = ["low", "medium", "high", "xhigh", "max", "minimal", "default"]
            }
            model.peers[3].turnStartedAt = now - 72_000
            model.peers[3].busy = true
            model.peers[0].usage = Usage(context: .init(tokens: 75000, window: 200000))
            for (index, file) in photos.enumerated() {
                if let pixels = poster(model.peers[index + 1].glyph, tall: index % 2 == 0) {
                    model.thumbnails.store(pixels, for: file, thread: "routes", message: "gallery")
                    #if os(iOS)
                    if let bytes = UIImage(cgImage: pixels).pngData() {
                        Task { await model.thumbnails.originals.insert(bytes, for: ChatImage(file: file, thread: "routes", message: "gallery")) }
                    }
                    #endif
                }
            }
        }
        if CommandLine.arguments.contains("--ui-chat-links") {
            model.peers[0].name = "Daymark"
            model.peers[0].mascotBody = "glyph-flower-teal"
            model.peers[1].name = "Health Tracker"
            model.peers[1].tasks?.append(Conversation(threadId: "dinner", title: "晚餐与照片"))
            model.setDraft(Draft(text: "还有明天的早餐"), in: "plan")
        }
        if CommandLine.arguments.contains("--ui-work-stream") {
            model.setDraft(Draft(text: "帮我确认周五的走查安排。"), in: "plan")
        }
        if CommandLine.arguments.contains("--ui-files"), let photo = photos.first {
            let document = Attachment(kind: "file", path: "notes.pdf", name: "发布清单.pdf")
            model.setDraft(Draft(text: "确认附件", files: [photo, document]), in: "plan")
            if let pixels = poster(model.peers[1].glyph, tall: true) {
                model.thumbnails.store(pixels, for: photo, thread: "plan", message: "")
                #if os(iOS)
                let image = UIImage(cgImage: pixels)
                let bytes = image.pngData()
                let documentData = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 390, height: 520)).pdfData { page in
                    page.beginPage()
                    image.draw(in: CGRect(x: 30, y: 32, width: 114, height: 152))
                    ("发布清单" as NSString).draw(at: CGPoint(x: 30, y: 212), withAttributes: [.font: UIFont.boldSystemFont(ofSize: 25)])
                    ("01   确认新图标\n02   检查消息预览\n03   整理反馈" as NSString)
                        .draw(at: CGPoint(x: 30, y: 270), withAttributes: [.font: UIFont.systemFont(ofSize: 18)])
                }
                Task {
                    if let bytes { await model.thumbnails.originals.insert(bytes, for: ChatImage(file: photo, thread: "plan", message: "")) }
                    try? await model.documents.insert(documentData, for: document, in: "plan")
                }
                #endif
            }
        }
        #if os(iOS) && targetEnvironment(simulator)
        if CommandLine.arguments.contains("--ui-system-alert") {
            Task {
                let center = UNUserNotificationCenter.current()
                guard (try? await center.requestAuthorization(options: [.alert])) == true else { return }
                if UIApplication.shared.applicationState != .background {
                    for await _ in NotificationCenter.default.notifications(named: UIApplication.didEnterBackgroundNotification) { break }
                }
                let sample = UNMutableNotificationContent()
                sample.title = "小满有新的测试回复"
                sample.userInfo = ["omb": ["v": 1, "pairing": connection.notificationKey, "kind": "done",
                                              "threadId": "notes", "botId": "read", "botName": "小满"]]
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 2, repeats: false)
                try? await center.add(UNNotificationRequest(identifier: "openmaus.notes.81", content: sample, trigger: trigger))
            }
        }
        #endif
        let secondary = CommandLine.arguments.contains("--ui-secondary")
        if CommandLine.arguments.contains("--ui-notify") || secondary {
            Task {
                try? await Task.sleep(for: .seconds(1.5))
                let data = secondary
                    ? Data(#"{"kind":"notify","seq":25,"notification":{"id":"second","botId":"maus","botName":"MausBot","threadId":"idea","kind":"done","title":"灵感清单有新回复"}}"#.utf8)
                    : Data(#"{"kind":"notify","seq":23,"notification":{"id":"new","botId":"read","botName":"小满","threadId":"notes","kind":"done","title":"小满发来了一条新消息"}}"#.utf8)
                if let event = try? JSONDecoder().decode(Event.self, from: data), let alert = event.notification {
                    model.receive(alert, sequence: event.seq)
                    try? await Task.sleep(for: .seconds(4))
                    model.receive(alert, sequence: event.seq)
                }
            }
        }
        if CommandLine.arguments.contains("--ui-offline") { model.status = .reconnecting }
        if CommandLine.arguments.contains("--ui-queue") {
            model.queues["plan"] = queue
            if CommandLine.arguments.contains("--ui-files") {
                model.queues["plan"]?.insert(QueueEntry(queueId: "draft", text: model.local.drafts["plan"]?.composed ?? ""), at: 0)
            }
        }
        if CommandLine.arguments.contains("--ui-reactions"), let image = poster(Glyph("flower", "pink"), tall: true) {
            model.thumbnails.store(image, for: portrait, thread: "plan", message: "poster")
        }
        return model
    }

    private static let portrait = Attachment(kind: "image", path: "portrait.png", name: "花朵.png", mime: "image/png")

    static func poster(_ glyph: Glyph, tall: Bool) -> CGImage? {
        let face = GlyphFrame(glyph: glyph, size: 94, state: .happy, elapsed: 1, pose: Pose(),
                              previous: .happy, previousTime: 0, previousPose: Pose())
        let art = face.frame(width: tall ? 180 : 240, height: tall ? 240 : 180)
            .background(LinearGradient(colors: [.white, glyph.color.opacity(0.24)],
                                       startPoint: .topLeading, endPoint: .bottomTrailing))
            .background(.white)
        let renderer = ImageRenderer(content: art)
        renderer.scale = 2
        return renderer.cgImage
    }

    static let response = """
    小满，周五下午两点我们一起走查新版，预计一小时。

    **会前准备**
    - 带上一份可以直接演示的设计稿。
    - 准备好小屏和深色模式的截图。

    **现场一起看**
    - 首次配对时，步骤够不够清楚？
    - 从群聊切回会话，草稿还在吗？
    - 输入框收起时，最后一条消息能不能看全？

    结束前留出 **15 分钟**，把需要跟进的问题和负责人记下来。
    """

    // The Debug sample exercises the same transcript and renderer as a live reply.
    // No pairing, persistence, or network delivery is involved in this exchange.
    static func send(_ item: Outgoing, in model: Workspace) {
        finish(in: model, cancelled: true)
        let turn = "sample-" + item.id
        var prompt = item.optimistic
        prompt.id = "prompt-" + item.id
        prompt.turnId = turn
        model.draft = Draft()
        model.arrivedAt = .now
        model.lastSendID = item.id
        model.accept(prompt, in: item.thread)
        model.history.apply(.init(type: "turn.started", turnId: turn), sender: nil)
        Task { @MainActor [weak model] in
            do { try await Task.sleep(for: .milliseconds(550)) } catch { return }
            if CommandLine.arguments.contains("--ui-work-stream") {
                guard let model else { return }
                await streamWork(on: model, thread: item.thread, turn: turn)
                return
            }
            for character in response {
                // Stopping, changing conversations, and sending again retire the old turn.
                guard let model, model.online, model.thread == item.thread, model.history.turnID == turn else { return }
                model.history.apply(.init(type: "content.delta", itemId: "reply", turnId: turn,
                                          streamKind: "assistant_text", delta: String(character)), sender: nil)
                do { try await Task.sleep(for: .milliseconds(character.isNewline ? 90 : 32)) } catch { return }
            }
            guard let model, model.online, model.thread == item.thread, model.history.turnID == turn else { return }
            finish(in: model, cancelled: false)
        }
    }

    private static func streamWork(on model: Workspace, thread: String, turn: String) async {
        func active() -> Bool { model.online && model.thread == thread && model.history.turnID == turn }
        func write(_ text: String, id: String, commentary: Bool) async {
            for character in text {
                guard active() else { return }
                model.history.apply(.init(type: "content.delta", itemId: id, turnId: turn, streamKind: "assistant_text",
                                          commentary: commentary, delta: String(character)), sender: nil)
                do { try await Task.sleep(for: .milliseconds(commentary ? 125 : 65)) } catch { return }
            }
            guard active() else { return }
            model.history.apply(.init(type: "item.completed", itemId: id, turnId: turn, commentary: commentary,
                                      itemType: "assistant_text", text: text), sender: nil)
            model.accept(Message(id: "saved-" + id, role: "bot", kind: "text", text: text, at: .nowMS, turnId: turn,
                                 itemId: id, turnSucceeded: commentary ? nil : true, turnTerminal: !commentary, commentary: commentary), in: thread)
        }
        await write("我会先核对周五的会议时间，再检查参会人的日程，确认设计走查和产品评审之间是否有冲突。", id: "progress", commentary: true)
        guard active() else { return }
        model.accept(Message(id: "lookup", role: "bot", kind: "activity", at: .nowMS, turnId: turn,
                             tool: .init(name: "Calendar", output: "14:00 – 15:00", label: "查看日历", itemId: "lookup", ok: true)), in: thread)
        do { try await Task.sleep(for: .seconds(7)) } catch { return }
        await write("周五下午两点到三点进行设计走查，所有参会人都可以参加。", id: "result", commentary: false)
        guard active() else { return }
        finish(in: model, cancelled: false)
    }

    static func finish(in model: Workspace, cancelled: Bool) {
        guard let turn = model.history.turnID, turn.hasPrefix("sample-") else { return }
        if cancelled, var prompt = model.history.messages.last(where: { $0.isMine && $0.turnId == turn }) {
            prompt.requestCancelled = true
            model.accept(prompt, in: model.thread, patch: true)
        }
        if var reply = model.history.live.first(where: { $0.turnId == turn }) {
            reply.id = "answer-" + turn
            model.accept(reply, in: model.thread)
        }
        model.history.apply(.init(type: "turn.completed", turnId: turn, ok: !cancelled,
                                  stopReason: cancelled ? "interrupted" : nil), sender: nil)
    }

    static let queue = [
        QueueEntry(queueId: "agenda", text: "请把周五的走查安排整理成一份清单，先给我会议版。\n每一项列出负责人和预计用时。",
                   why: "已排入队列——等这个机器人有空闲的对话名额时就会开始。"),
        QueueEntry(queueId: "phone", text: "请把周五的走查安排整理成一份清单，再写一份适合在手机上看的短版。")
    ]

    static let question = Message(id: "choice", role: "bot", kind: "options", at: stamp(8),
        card: Card(title: "封面想用哪种风格？", requestId: "cover-options", requestType: "question",
                   questionRequest: Questionnaire(version: 1, questions: [
                    ChoiceQuestion(question: "选择主视觉", options: [
                        .init(label: "极简留白", description: "突出标题和日期，适合手机阅读。"),
                        .init(label: "实景照片", description: "用一张横幅照片作为背景。")
                    ])
                   ])))

    static let photos = ["山间", "午后", "海边"].enumerated().map { index, name in
        Attachment(kind: "image", path: "gallery-\(index).png", name: name + ".png", mime: "image/png")
    }

    static func history(_ range: ClosedRange<Int>) -> [Message] {
        range.map { n in
            Message(id: "row-\(n)", role: n % 3 == 1 ? "user" : "bot", kind: "text",
                    text: "第 \(n) 条 · " + (n.isMultiple(of: 2) ? "一起看看本周的日程。" : "请把材料发给我，我会先标出需要你确认的部分。"),
                    at: stamp(n))
        }
    }

    static func page(_ id: String) -> Page {
        if CommandLine.arguments.contains("--ui-chat-links") {
            if id == "plan" {
                return Page(messages: history(1...18) + [
                    Message(id: "dinner-request", role: "user", kind: "text", text: "晚餐相关的信息和图片需要汇报给 @Health Tracker ，今天大概两点半睡觉。", at: stamp(19)),
                    Message(id: "handoff", role: "bot", kind: "activity", at: stamp(20), turnId: "meal",
                            tool: .init(name: "Sent", ok: true), threadRef: .init(botId: "read", threadId: "dinner", title: "晚餐与照片")),
                    Message(id: "check", role: "bot", kind: "activity", at: stamp(20), turnId: "meal", tool: .init(name: "核对饮食记录", ok: true)),
                    Message(id: "dinner", role: "bot", kind: "text", text: "已通知 **@Health Tracker** 同步更正饮食日志。", at: stamp(21),
                            turnId: "meal", turnSucceeded: true, turnTerminal: true)
                ])
            }
            if id == "dinner" {
                return Page(messages: [
                    Message(id: "handoff-in", role: "bot", kind: "text", text: "请把晚餐补进今天的饮食日志。", at: stamp(20),
                            from: .init(name: "Daymark", botId: "maus")),
                    Message(id: "handoff-out", role: "bot", kind: "text", text: "已补上晚餐记录和两张照片。", at: stamp(21))
                ])
            }
        }
        if id == "plan" && CommandLine.arguments.contains("--ui-work-stream") {
            return Page(messages: [Message(id: "start", role: "bot", kind: "text", text: "日历已同步，可以查看本周的会议。", at: .nowMS)])
        }
        if CommandLine.arguments.contains("--ui-review") {
            if id == "routes" { return Page(messages: [
                Message(id: "gallery", role: "bot", kind: "text", text: "画了一组新形象。", at: stamp(5), attachments: photos)
            ]) }
            if id == "idea" { return Page(messages: [
                Message(id: "bookmarks", role: "bot", kind: "text", text: "已补上周五的灵感。", at: stamp(5))
            ]) }
            if id == "notes" {
                return Page(messages: [
                    Message(id: "task", role: "bot", kind: "text", text: "今天的学习计划已整理好。", at: stamp(3),
                            automation: AutomationLine(routineId: "r", name: "早间简报", scheduledFor: stamp(2))),
                    Message(id: "summary", role: "bot", kind: "compaction", at: stamp(3) + 10_000,
                            compaction: .init(summary: "已确认本周学习计划、重点术语表和周五走查安排。")),
                    Message(id: "excerpt", role: "bot", kind: "compaction", at: stamp(3) + 20_000,
                            compaction: .init(summary: Message.Compaction.excerptHeader + "\n用户：整理光影与留白的笔记。")),
                    Message(id: "table", role: "bot", kind: "text", text: """
                    | 词语 | 释义 |
                    | :--- | :--- |
                    | 光影 | **光与影的变化**，让原本平面的物体有了层次。 |
                    | 轮廓 | 组成物体的外缘线条，与内部细节相互呼应。 |
                    | 韵律 | 相同或近似的元素在空间中**连续出现**，形成有节奏的视觉体验。 |
                    | 留白 | 为视线留出休息的空间。 |
                    """, at: stamp(4)),
                    Message(id: "quote", role: "bot", kind: "text", text: "周五下午两点见。请重点检查表格与滚动体验。", at: stamp(5), proactive: true)
                ])
            }
            if id == "plan", CommandLine.arguments.contains("--ui-routine-links") {
                func proposal(_ id: String, _ target: String, _ minute: Int) -> Message {
                    let definition = RoutineProposal.Definition(name: "周五走查提醒", instructions: "核对发布事项与参会名单。",
                                                               schedule: .init(type: "once", at: stamp(42)))
                    let card = Card(title: "Schedule “周五走查提醒”?", requestId: id, answered: "allow",
                                    dismissed: id == "created", autoApplied: id == "created", routineRequest: .init(version: 1, botId: "maus",
                                        operation: .init(action: "create", routine: definition), resultId: target))
                    return Message(id: id, role: "bot", kind: "options", at: stamp(minute), card: card)
                }
                return Page(messages: [
                    proposal("missing", "unused", 1),
                    Message(id: "receipt", role: "bot", kind: "routine.run", at: stamp(3),
                            routineRun: .init(routineId: "review", routineName: "周五走查提醒", runId: "prev", status: "completed")),
                    proposal("created", "brief", 4),
                    Message(id: "delivery", role: "bot", kind: "text", text: "今天的发布安排已经整理好。", at: stamp(5),
                            automation: AutomationLine(routineId: "brief", name: "每日产品简报", scheduledFor: stamp(5), runId: "recent"))
                ])
            }
            if id == "plan" {
                let tall = CommandLine.arguments.contains("--ui-tall-work")
                let start = stamp(tall ? 90 : 20)
                let output = "周五 14:00 产品走查"
                let steps = (0..<(tall ? 7 : 1)).map { index in
                    let key = index == 0 ? "steps" : "steps-\(index)"
                    let result = tall && index == 6 ? String(repeating: output + "\n", count: 24) : output
                    return Message(id: key, role: "bot", kind: "activity", at: start + 1000 + Double(index), turnId: "work",
                                   tool: .init(name: "Calendar", output: result, label: "查看日历", input: "本周", itemId: key, ok: true),
                                   requestMessageId: "q")
                }
                return Page(messages: history(1...(tall ? 85 : 12)) + [
                    Message(id: "q", role: "user", kind: "text", text: "本周要关注什么？", at: start, callId: "demo")
                ] + steps + [
                    Message(id: "answer", role: "bot", kind: "text", text: "周五下午两点有产品走查，已留出一个小时。",
                            at: start + 15000, turnId: "work", turnTerminal: true, requestMessageId: "q"),
                    Message(id: "voice", role: "bot", kind: "call", at: start + 16000,
                            call: CallRecord(callId: "demo", startedAt: start, endedAt: start + 15000, seconds: 15,
                                             spoken: [.init(at: start + 3000, text: "我看一下日历。")]))
                ], hasMore: true)
            }
        }
        if id == "plan", CommandLine.arguments.contains("--ui-reactions") {
            return Page(messages: [
                Message(id: "poster", role: "bot", kind: "text", at: stamp(1), attachments: [portrait],
                        reactions: [.init(emoji: "❤️", by: "user")]),
                Message(id: "document", role: "user", kind: "text", at: stamp(2),
                        attachments: [.init(kind: "file", path: "walk.pdf", name: "走查.pdf")],
                        reactions: [.init(emoji: "👍", by: "maus"), .init(emoji: "❤️", by: "user")]),
                Message(id: "files", role: "bot", kind: "text", at: stamp(3),
                        attachments: ["封面", "排版", "配色"].map { .init(kind: "file", path: $0 + ".pdf") },
                        reactions: [.init(emoji: "👍", by: "user")])
            ])
        }
        if id == "notes", CommandLine.arguments.contains("--ui-type") {
            return Page(messages: [
                Message(id: "brief", role: "user", kind: "text",
                        text: "小满，帮我整理一下 Design Review 的要点。", at: stamp(1)),
                Message(id: "minutes", role: "bot", kind: "text", text: """
                    ## 周五走查 · Design Review
                    14:00 到 15:00，在 3 楼的 Studio A 见。

                    **开始之前**，请先在 iPhone 上打开小组对话，把最新的设计稿放到共享目录。

                    - 14:00 体验第一次登录和发送消息
                    - 14:30 对照浅色与深色两套界面

                    打开项目时，可以从 Terminal 运行这条命令。

                    ```sh
                    open MausBot.xcodeproj
                    ```

                    最后留 10 分钟，一起确认下一步。
                    """, at: stamp(2), reactions: [.init(emoji: "👍", by: "user")])
            ])
        }
        if id == "notes", CommandLine.arguments.contains("--ui-reactions") {
            return Page(messages: [
                Message(id: "short", role: "user", kind: "text", text: "好", at: stamp(1),
                        reactions: [.init(emoji: "👍", by: "read")]),
                Message(id: "many", role: "bot", kind: "text", text: "收到", at: stamp(2),
                        reactions: [.init(emoji: "👍", by: "user"), .init(emoji: "🎉", by: "art"),
                                    .init(emoji: "👍", by: "flow"), .init(emoji: "❤️", by: "trip")]),
                Message(id: "long", role: "user", kind: "text",
                        text: "请把设计走查的记录、演示稿和下周的时间安排放在一起，方便大家从手机上查看。", at: stamp(3),
                        reactions: [.init(emoji: "👀", by: "read"), .init(emoji: "👀", by: "art")]),
                Message(id: "link", role: "bot", kind: "text",
                        text: "## 走查记录\n我给首页和会话页各留了十分钟。\n\n[打开本周的产品走查记录](https://example.org/notes)", at: stamp(4),
                        reactions: [.init(emoji: "👍", by: "user")])
            ])
        }
        if id == "room" {
            return Page(messages: [
                Message(id: "design", role: "bot", kind: "text",
                        text: "首页和深色模式已经检查过了。还有一处小屏上的标题会换行，我来调整。", at: stamp(1),
                        from: .init(name: "小绘", botId: "art")),
                Message(id: "build", role: "bot", kind: "text", text: "回归测试通过了。变更记录也整理好了。", at: stamp(2),
                        from: .init(name: "开发搭档", botId: "flow")),
                Message(id: "mine", role: "user", kind: "text", text: "收到。发版前再过一遍配对流程。", at: stamp(3),
                        replyToId: "build", attachments: [.init(kind: "file", path: "check.pdf", name: "发布清单.pdf")])
            ])
        }
        if id == "cover", CommandLine.arguments.contains("--ui-permission") {
            let card = Card(title: "读取本次走查的排版清单？", subtitle: "只读打开当前项目内的清单文件。",
                            requestId: "proof", requestType: "permission", tool: "read")
            return Page(messages: [Message(id: "request", role: "bot", kind: "options", at: stamp(8), card: card)])
        }
        if id == "cover" { return Page(messages: [question]) }
        if id == "plan", CommandLine.arguments.contains("--ui-long") {
            return Page(messages: [
                Message(id: "ask", role: "user", kind: "text", text: "给我一份完整报告", at: stamp(1)),
                Message(id: "long", role: "bot", kind: "text", text: longMarkdown, at: stamp(2), turnId: "t-long", itemId: "i-long")
            ])
        }
        guard id == "plan" else { return Page(messages: []) }
        let earlier = CommandLine.arguments.contains("--ui-history") ? previousMessages : []
        return Page(messages: earlier + [
            Message(id: "ask", role: "user", kind: "text", text: "周五的走查，大家都能参加吗？", at: stamp(1)),
            Message(id: "calendar", role: "bot", kind: "activity", at: stamp(2),
                    tool: .init(name: "Calendar", output: "周五 14:00 – 15:00", label: "检查团队日历", ok: true)),
            Message(id: "meeting", role: "bot", kind: "activity", at: stamp(3),
                    tool: .init(name: "Search", label: "对照参会名单", ok: true)),
            Message(id: "availability", role: "bot", kind: "text",
                    text: "周五 **14:00–15:00** 大家都有空。小绘上午在外面拍照，下午可以赶回来。", at: stamp(4)),
            Message(id: "next", role: "user", kind: "text", text: "那就两点。先帮我整理一份议程。", at: stamp(5)),
            Message(id: "agenda", role: "bot", kind: "text",
                    text: "## 产品走查\n周五 · 14:00–15:00\n\n- **14:00** 过一遍这周上线的改动\n- **14:15** 体验第一次配对和发送消息\n- **14:45** 确认问题和跟进人\n\n需要我把议程放进日历邀请吗？", at: CommandLine.arguments.contains("--ui-today") ? .nowMS : stamp(6),
                    reactions: [.init(emoji: "👍", by: "user")])
        ])
    }

    private static let previousMessages = [
        Message(id: "scope", role: "user", kind: "text", text: "这次走查重点看什么？", at: stamp(-5)),
        Message(id: "goals", role: "bot", kind: "text", text: """
            **先用手机走一遍**
            - 连接工作区，找到上次的对话。
            - 在群聊里提及小绘，请她发一份预览。
            - 写一段比较长的消息，检查键盘有没有挡住最后一行。
            """, at: stamp(-4)),
        Message(id: "review", role: "user", kind: "text", text: "手机上阅读长回复的体验也很重要。", at: stamp(-3)),
        Message(id: "reading", role: "bot", kind: "text", text: """
            我会给大家留出时间试试这两个动作。

            **往回翻**
            新内容出现时，刚才读到的那句话应该留在原位。

            **回到最新消息**
            点一下向下的箭头，应该能直接接着读。
            """, at: stamp(-2))
    ]

    static let longMarkdown: String = {
        let topics = [
            "渲染管线与布局基线", "静态文本解析缓存", "表格列宽与滚动容器", "历史消息几何开销",
            "长回复分段与虚拟化", "图片与附件预加载", "流式输出与逐词显现", "翻页锚点与回底稳定",
            "深浅色与字体缩放", "真机采样与掉帧定位", "回归验证与边界清单", "上线发布与后续观察"
        ]
        return topics.enumerated().map { idx, topic in
            let section = idx + 1
            let p1 = "在第 \(section) 阶段关于**\(topic)**的复盘中，我们在 iPhone 真机和模拟器上连续滚动超长 Markdown 回复，观察文本分块、富文本属性构建、表格测量与布局提交对主线程帧时间的综合影响。**关键结论非常明确。**当单条回复包含大量段落、加粗短语、引用块与多张宽表格时，只要在滚动或状态刷新期间触发重复解析或二次几何回流，主线程就会在短时间内堆积超过单帧预算的计算任务，从而在连续滑屏时出现每隔数帧才刷新一次位移的卡顿感。尤其在包含密集表格单元格与多段中英混排内容时，视图树的构建成本会随着块数线性放大。"
            let p2 = "为了在不改变现有视觉排版和交互语义的前提下稳定提升帧率，我们对**静态消息路径**与**流式消息路径**做了清晰边界划分：已经完成的历史消息不再重复执行 Markdown 分块与内联正则修复，而是通过受容量限制的内存缓存直接复用解析结果；同时保留原有链接打开策略（[查看指标](https://example.org/metrics/\(section))）、代码复制操作、无障碍标识符与长按划词引用流程，确保所有既有测试场景与用户习惯完全一致。这样既能显著缩短重复布局耗时，也能避免改动消息数据结构或破坏历史消息定位。"
            let p3 = "在表格呈现环节，需要同时照顾窄屏可读性与多列表格的横向滑动能力。当列宽总和未超出容器可用宽度时，避免为每张表格无条件挂载嵌套横向滚动容器，并将已测得的可用宽度作为后续表格的初始猜测值，减少首次挂载后因默认宽度偏差引起的二次布局抖动。**实测指标是唯一验收标准。**每一项改动都需要在固定长文本样本上对比布局耗时与滚动掉帧比例，确认带来真实收益。若单阶段优化仍未达到流畅门槛，就需要继续针对超长正文做块级按需加载。"
            let rows = (1...10).map { row in
                "| 指标 \(section)-\(row) | **\(topic)**第 \(row) 项检查，覆盖中文加粗、标点混排、列宽估算与多行折行验证 | 第 \(section) 组 · 样本 \(row * 17) ms · 持续追踪中 |"
            }.joined(separator: "\n")
            let table = "| 检查项 | 详细说明 | 观测状态 |\n| --- | --- | --- |\n" + rows
            let quote = "> 提示 \(section)：在执行**\(topic)**回归检查时，请同步验证快速上滑、惯性减速以及回到底部按钮的响应一致性，避免局部优化引入跳屏或空白。"
            return "## \(section). \(topic)\n\n\(p1)\n\n\(p2)\n\n\(table)\n\n\(p3)\n\n\(quote)"
        }.joined(separator: "\n\n")
    }()
}
#endif

#if DEBUG || VERIFICATION
extension Showcase {
    nonisolated static func tools(path: String, query: [String: String]) -> Data? {
        if path == "connections/overview" {
            let overview = """
            {"externalApps":[
                {"id":"connector:github","name":"GitHub","kind":"connector","status":"connected","detail":"@charlie"},
                {"id":"connector:gmail","name":"Gmail","kind":"connector","status":"connected","detail":"charlie@example.com"},
                {"id":"hosted:whop","name":"Whop","kind":"hosted_mcp","status":"needs_attention"}
            ],"customMcp":[
                {"name":"notes-mcp","enabled":true,"status":"needs_sign_in","transport":"http","scope":"person"},
                {"name":"local-sqlite","enabled":false,"status":"disabled","transport":"stdio","scope":"team","botName":"开发搭档"}
            ]}
            """
            return Data(overview.utf8)
        }
        guard CommandLine.arguments.contains("--ui-review") else { return nil }
        let now = Int64(Double.nowMS)
        let text: String
        switch path {
        case "inbox":
            text = """
            {"rows":[{"id":"feedback","from":{"name":"MausBot","botId":"maus"},"origin":{"threadId":"idea","botId":"maus","messageId":"bookmarks"},"text":"已补上周五的灵感。","at":\(now),"tab":"info"}]}
            """
        case "routines":
            text = """
            {"routines":[
                {"id":"brief","botId":"maus","name":"每日产品简报","enabled":true,"schedule":{"type":"daily","time":"08:30"},"nextRunAt":\(now + 3600000),"prompt":"汇总今日发布安排和待确认事项。"},
                {"id":"unused","botId":"trip","name":"其他 Bot 的任务","enabled":true},
                {"id":"review","botId":"maus","name":"周五走查提醒","enabled":false,"schedule":{"type":"daily","time":"14:00","weekdays":[5]}}
            ],"runs":[{"id":"recent","botId":"maus","routineId":"brief","routineName":"复核设计走查与发布提醒是否已全部恢复","status":"completed",
                       "startedAt":\(now-2860000),"finishedAt":\(now-2800000),
                       "output":"**两项提醒均已恢复。 ** 已复核送达记录。\\n\\n| 提醒 | 时间 | 状态 |\\n|---|---|---|\\n| 设计走查 | 08:15 | 已送达 |\\n| 发布简报 | 08:30 | 已送达 |\\n\\n- **下一步** 检查周五安排。\\n[查看记录](https://example.org/brief)"}]}
            """
        case "bots/maus/skills":
            text = """
            {"skills":[{"name":"design-review","description":"检查排版、对比度和触控区域","enabled":true,"origin":"imported"},
            {"name":"release-notes","description":"整理新版本变化","enabled":false}],"library":[{"name":"weekly-report","description":"将工作记录整理为周报"}]}
            """
        case "bots/maus/skills/design-review":
            text = #"{"text":"逐项检查字号、垂直间距和操作反馈。"}"#
        case "bots/maus/memory":
            text = """
            {"botId":"maus","index":{"lines":54,"maxLines":200,"bytes":18601,"maxBytes":25600,"truncated":false},
            "topics":[{"path":"projects.md","name":"项目习惯","bytes":502,"modifiedAt":\(now-50000)}],
            "logs":[{"path":"logs/2026-12-10.md","name":"12 月 10 日","bytes":1162,"modifiedAt":\(now-90000000)}]}
            """
        case "bots/maus/memory/file" where query["path"] == "MEMORY.md":
            text = #"{"path":"MEMORY.md","text":"周报用简体中文，先写结论。","hash":"abc"}"#
        case "bots/maus/memory/journal":
            text = """
            {"entries":[{"id":"update","path":"MEMORY.md","at":\(now - 60000),"actor":"person","kind":"edit","diff":"+ 周报用简体中文，先写结论。","added":1,"removed":0}]}
            """
        case "bots/maus/followups":
            let content = query["detail"] == "launch" ? """
            ,"detail":{"id":"launch","botId":"maus","summary":"发布清单已核对，等待设计确认。","evidence":[{"at":\(now-2400000),"text":"走查清单已更新到第 3 版。"}],"trace":[{"at":\(now-60000),"text":"已检查发布计划。"}],"wakes":[{"at":\(now+3600000),"text":"再次核对设计意见。"}],"watches":[]}
            """ : ""
            text = """
            {"canManage":true,"matters":[
                {"id":"launch","botId":"maus","threadId":"plan","title":"跟进本周发布准备","status":"active","version":1,"updatedAt":\(now-30000),"nextWakeAt":\(now+3600000)},
                {"id":"noise","botId":"trip","threadId":"routes","title":"其他 Bot 的跟进","status":"active","version":1},
                {"id":"done","botId":"maus","threadId":"plan","title":"确认走查时间","status":"completed","version":2,"updatedAt":\(now-86400000)}
            ]\(content)}
            """
        default: return nil
        }
        return Data(text.utf8)
    }
}
#endif
