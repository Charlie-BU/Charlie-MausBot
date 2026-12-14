#if DEBUG || VERIFICATION
import Foundation

@MainActor enum Showcase {
    static func stamp(_ minute: Int) -> Double {
        let date = DateComponents(year: 2026, month: 12, day: 10, hour: 14, minute: minute)
        return (Calendar(identifier: .gregorian).date(from: date) ?? .now).timeIntervalSince1970 * 1000
    }

    static func make() -> Workspace {
        let endpoint = URL(string: "https://ios-fixture.invalid")!
        let connection = Connection(origin: endpoint, token: "", deviceID: "ui-test", serverName: "MausBot")
        let model = Workspace(server: Server(connection: connection), file: nil)
        model.preview = true
        model.status = .online
        model.admin = true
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
            ]))
        ])
        if CommandLine.arguments.contains("--ui-queue") { model.queues["plan"] = queue }
        return model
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
            try await Task.sleep(for: .milliseconds(550))
            for character in response {
                // Stopping, changing conversations, and sending again retire the old turn.
                guard let model, model.online, model.thread == item.thread, model.history.turnID == turn else { return }
                model.history.apply(.init(type: "content.delta", itemId: "reply", turnId: turn,
                                          streamKind: "assistant_text", delta: String(character)), sender: nil)
                try await Task.sleep(for: .milliseconds(character.isNewline ? 90 : 32))
            }
            guard let model, model.online, model.thread == item.thread, model.history.turnID == turn else { return }
            finish(in: model, cancelled: false)
        }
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
        model.history.apply(.init(type: "turn.completed", turnId: turn), sender: nil)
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

    static func page(_ id: String) -> Page {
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
        if id == "cover" { return Page(messages: [question]) }
        guard id == "plan" else { return Page(messages: []) }
        return Page(messages: [
            Message(id: "ask", role: "user", kind: "text", text: "周五的走查，大家都能参加吗？", at: stamp(1)),
            Message(id: "calendar", role: "bot", kind: "activity", at: stamp(2),
                    tool: .init(name: "Calendar", output: "周五 14:00 – 15:00", label: "检查团队日历", ok: true)),
            Message(id: "meeting", role: "bot", kind: "activity", at: stamp(3),
                    tool: .init(name: "Search", label: "对照参会名单", ok: true)),
            Message(id: "availability", role: "bot", kind: "text",
                    text: "周五 **14:00–15:00** 大家都有空。小绘上午在外面拍照，下午可以赶回来。", at: stamp(4)),
            Message(id: "next", role: "user", kind: "text", text: "那就两点。先帮我整理一份议程。", at: stamp(5)),
            Message(id: "agenda", role: "bot", kind: "text",
                    text: "## 产品走查\n周五 · 14:00–15:00\n\n- **14:00** 过一遍这周上线的改动\n- **14:15** 体验第一次配对和发送消息\n- **14:45** 确认问题和跟进人\n\n需要我把议程放进日历邀请吗？", at: stamp(6),
                    reactions: [.init(emoji: "👍", by: "user")])
        ])
    }
}
#endif
