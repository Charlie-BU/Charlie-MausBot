import CoreText
import SwiftUI

#if targetEnvironment(macCatalyst)
import UIKit

@MainActor
final class CaptureHost<Content: View> {
    private let controller: UIHostingController<Content>
    private let window: UIWindow

    var view: UIView { controller.view }

    init(_ content: Content, bounds: CGRect, dark: Bool) throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first
        else { throw ClientError.invalidResponse }
        window = UIWindow(windowScene: scene)
        window.isHidden = true
        controller = UIHostingController(rootView: content)
        controller.overrideUserInterfaceStyle = dark ? .dark : .light
        controller.traitOverrides.horizontalSizeClass = .compact
        controller.traitOverrides.verticalSizeClass = bounds.height < 320 ? .compact : .regular
        controller.traitOverrides.preferredContentSizeCategory = .large
        controller.safeAreaRegions = []
        view.frame = bounds
        // Without a persistent window, drawHierarchy restarts SwiftUI's lifecycle tasks on every frame.
        window.addSubview(view)
        view.layoutIfNeeded()
    }

    func detach() {
        view.removeFromSuperview()
        window.windowScene = nil
    }
}

@main @MainActor
private final class Host: NSObject, UIApplicationDelegate {
    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        Task { @MainActor in
            do {
                switch CommandLine.arguments.dropFirst(2).first {
                case "--walkthrough", "--effects", "--stream":
                    Render.registerFonts()
                    try await Walkthrough.record(take: CommandLine.arguments[2])
                case "--reveal":
                    Render.registerFonts()
                    try await Walkthrough.reveal()
                case "--presentations":
                    Render.registerFonts()
                    try await AccessibilityCheck.presentations()
                case "--accessibility":
                    Render.registerFonts()
                    try await AccessibilityCheck.run()
                default: try Render.run()
                }
                exit(0)
            } catch {
                FileHandle.standardError.write(Data(String(describing: error).utf8))
                exit(1)
            }
        }
        return true
    }
}
#else
import AppKit

private final class PreviewWindow: NSWindow {
    override var backingScaleFactor: CGFloat { 2 }
}

@main @MainActor
private enum Host {
    static func main() throws {
        NSApplication.shared.setActivationPolicy(.prohibited)
        if CommandLine.arguments.count == 3 && CommandLine.arguments[1] == "--marks" {
            let root = URL(filePath: CommandLine.arguments[2], directoryHint: .isDirectory)
            try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
            for name in ["MarkClaude", "MarkCodex", "MarkGrok"] {
                let path = "MausBot/Resources/Images.xcassets/" + name + ".imageset/mark.svg"
                guard let source = NSImage(contentsOfFile: path),
                      let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 128, pixelsHigh: 128,
                         bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                         colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
                else { throw ClientError.invalidFile }
                NSGraphicsContext.saveGraphicsState()
                NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
                source.draw(in: NSRect(x: 0, y: 0, width: 128, height: 128))
                NSGraphicsContext.restoreGraphicsState()
                guard let png = rep.representation(using: .png, properties: [:]) else { throw ClientError.invalidFile }
                try png.write(to: root.appending(path: name + ".png"))
            }
            return
        }
        try Render.run()
    }
}
#endif

extension Showcase {
    static var permission: Message {
        Message(id: "review", role: "bot", kind: "options", at: Showcase.stamp(1),
            card: Card(title: "可以读取走查记录吗？", subtitle: "只读取本周的记录，用于整理周五的议程。",
                       requestId: "review-only", requestType: "permission", tool: "Read · Notes/走查记录.md"))
    }

    static func prepareCompact(_ model: Workspace, request: Message) {
        model.history.replace(Page(messages: [request]))
        model.queues[model.thread] = ["请补充负责人。", "附上上周的时间表。", "再发我一份简短版。"].enumerated().map {
            QueueEntry(queueId: "q" + String($0.offset), text: $0.element)
        }
        model.draft = Draft(text: "再补充几条。\n\n这份资料里还包括了大家刚才提到的几个疑问，请按照优先级排一下。\n谢谢。",
                            files: [Attachment(kind: "file", path: "讨论记录.pdf")], replyID: request.id)
    }
}

@MainActor private enum Render {
    static func registerFonts() {
        for name in ["geist", "geist-mono"] {
            let file = URL(filePath: "MausBot/Resources/\(name).ttf")
            CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
        }
    }

    static func run() throws {
        let root = URL(filePath: CommandLine.arguments[1], directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        registerFonts()
        let snapshot = try CommandLine.arguments.dropFirst(2).first.map {
            try JSONDecoder().decode(PreviewSeed.Snapshot.self, from: Data(contentsOf: URL(filePath: $0)))
        }
        let sizes = snapshot == nil ? [(393, 765), (320, 548)] : [(375, 667), (390, 764), (430, 844)]
        for scheme: ColorScheme in [.light, .dark] {
            for (w, h) in sizes {
                if w == 320 && scheme == .dark { continue }
                let size = CGSize(width: w, height: h)
                try scenes(in: root, size: size, scheme: scheme, snapshot: snapshot)
            }
        }
    }

    static func scenes(in root: URL, size: CGSize, scheme: ColorScheme, snapshot: PreviewSeed.Snapshot?) throws {
        let model = Showcase.make()
        let navigation = Navigation()
        let theme = scheme == .dark ? "dark" : "light"
        @MainActor func save(_ name: String, _ view: some View, viewport: CGSize? = nil) throws {
            let size = viewport ?? size
            let file = root.appending(path: "\(name)-\(Int(size.width))-\(theme).png")
            let content = view.mausStyle().frame(width: size.width, height: size.height)
                .background(Palette.app)
                .environment(model).environment(navigation)
                .environment(\.colorScheme, scheme)
                .environment(\.displayScale, 2)
                .environment(\.locale, Locale(identifier: "zh-Hans"))
            let png = try capture(content, size: size, dark: scheme == .dark,
                                  settle: name.hasPrefix("home") ? 0.76 : (["compact", "landscape", "long-draft"].contains(name) ? 0.48 : 0.18))
            try png.write(to: file)
            print(file.lastPathComponent)
        }
        let main = WorkspaceView(workspace: model, disconnect: {})
        if let snapshot {
            model.peers = snapshot.peers
            model.engines = nil
            guard let owner = model.peers.first(where: { $0.chiefOfStaff == true }) else { throw ClientError.invalidResponse }
            try save("home", main)
            model.open(owner)
            model.history.replace(Page(messages: snapshot.messages))
            if owner.unread == true {
                model.unreadStart = Message.unreadBoundary(in: snapshot.messages, after: owner.lastReadMessageId)
            }
            try save("chat", main)
            return
        }

        let primary = model.peers[0]
        let pair = PairView(working: false, issue: nil) { _ in }
        try save("pair", pair)
        try save("home", main)
        try save("account", AccountView(disconnect: {}))
        model.peers[0].chiefOfStaff = false
        try save("list", main)
        model.peers[0] = primary
        model.open(primary)
        try save("chat", main)
        if let answer = model.history.messages.first(where: { $0.id == "agenda" }) {
            try save("actions", VStack(spacing: 8) {
                MessageView(message: answer, peer: primary, expanded: true, action: {})
                Spacer(minLength: 0)
            }.padding(12))
        }
        try save("profile", BotForm(peer: primary))
        try save("inbox", CompanionActivityView(today: false))
        try save("routine", RoutineForm(owner: primary.id, original: .init(
            id: "sample", name: "产品进展周报", enabled: true,
            prompt: "梳理本周已完成的需求和需要确认的问题，整理成一页周报。",
            botId: primary.id, schedule: .init(type: "daily", time: "17:30", weekdays: [5]))))
        try save("search", SearchView(thread: nil))
        try save("search-match", SearchView(thread: nil, query: "走查"))
        model.peers[0].tasks?[0].pinnedMessageIds = ["agenda", "next"]
        try save("pinned", main)
        try save("pins", PinsView(thread: model.thread))
        model.peers[0] = primary
        if let step = model.history.messages.first(where: { $0.tool != nil }) {
            try save("trace", TraceView(message: step))
        }
        try save("models", ModelView(peer: primary))
        model.open(model.peers[4])
        try save("question", ApprovalView(message: Showcase.question))
        model.open(model.peers[5])
        model.draft = Draft(text: "@", replyID: "design")
        try save("room", main)
        model.draft.text = "另外，周五走查时请带上最新版的动效，\n一起确认一下。"
        try save("reply", main)
        model.open(primary)
        let request = Showcase.permission
        model.history.replace(Page(messages: [request]))
        try save("permission", ApprovalView(message: request))
        model.history.replace(Page(messages: []))
        try save("empty", main)
        model.history.replace(try media(model))
        try save("media", main)
        model.history.replace(Page(messages: [
            Message(id: "brief", role: "user", kind: "text", text: "本周的改动能整理成文档吗？", at: Showcase.stamp(1)),
            Message(id: "files", role: "bot", kind: "text",
                    text: "已整理好[走查记录](output/走查记录.pdf)。\n\n| 页面 | 进展 |\n| --- | --- |\n| 配对 | 已通过 |\n| 资料 | 待确认 |\n\n运行这条命令可以复查。\n\n```sh\napps/ios/Verification/verify.sh --ui\n```", at: Showcase.stamp(2))
        ]))
        try save("document", main)
        let goal = GoalRun(runId: "qa", goal: "整理周五走查需要的材料", status: "working", coordinatorName: primary.name,
                           turnCount: 1, maxTurns: 6, detail: "已经读完上周的记录，正在按负责人整理意见。")
        model.history.replace(Page(messages: [
            Message(id: "goal", role: "user", kind: "text", text: goal.goal, at: Showcase.stamp(3), channelMode: "goal"),
            Message(id: "progress", role: "bot", kind: "goal.run", at: Showcase.stamp(4), goalRun: goal)
        ]))
        try save("goal", main)
        model.history.replace(Page(messages: [
            Message(id: "schedule", role: "bot", kind: "text", text: "这周的资料准备好了。请确认会议时间。", at: Showcase.stamp(1))
        ]))
        model.local.pending = [Outgoing(peer: primary, thread: model.thread, draft: Draft(text: "可以，周五下午两点。"))]
        model.status = .reconnecting
        model.draft = Draft(text: "请再帮我核对一下参会人名单，\n把各自的反馈整理在下面。")
        try save("offline", main)
        try save("drafts", SearchView(thread: nil))
        model.status = .online
        model.local.pending = []
        model.draft = Draft(text: """
            ## 周五的小组走查

            请把下面三项整理成一份 **15 分钟** 的演示提纲。

            - 从手机扫码连接电脑
            - 切到群聊，请小绘检查动效
            - 断网时写下反馈，回到首页再打开草稿

            > 小满上周提到，小屏下也要留意键盘和附件的位置。

            演示结束前请提醒我，问问大家还有哪些细节需要调整。
            """, files: [Attachment(kind: "file", path: "走查清单.pdf")])
        try save("long-draft", main)
        func editor(_ preview: Bool) -> some View {
            DraftEditor(thread: model.thread, peer: primary, members: [model.peers[1]],
                        text: .constant(model.draft.text), selection: .constant(nil), previewing: preview)
        }
        try save("editor", editor(false))
        try save("markdown-preview", editor(true))
        let formatted = Message(id: "format", role: "user", kind: "text",
                                text: model.draft.text, at: Showcase.stamp(3))
        try save("my-message", VStack {
            MessageView(message: formatted, peer: primary, expanded: true, action: {})
            Spacer(minLength: 0)
        }.padding(12))
        try save("raw-message", VStack {
            MessageView(message: formatted, peer: primary, expanded: false, action: {}, showSource: true)
            Spacer(minLength: 0)
        }.padding(12))
        let longDraft = model.draft
        model.draft = Draft(text: "还有一项补充。")
        model.queues[model.thread] = Showcase.queue
        try save("queue", ComposerDetails(peer: primary, hasFiles: false, detailID: "phone") { EmptyView() })
        if size.width == 393 {
            try save("queue-strip", main)
            model.draft = longDraft
            model.queues[model.thread] = nil
            try save("editor-landscape", editor(false), viewport: CGSize(width: 674, height: 292))
            model.draft = Draft()
            model.history.replace(Page(messages: [formatted]))
            try save("actions-compact", ChatView(peer: primary, width: 393, height: 310, actions: formatted.rowID),
                     viewport: CGSize(width: 393, height: 310))
            Showcase.prepareCompact(model, request: request)
            try save("compact", main, viewport: CGSize(width: 393, height: 336))
            if scheme == .light { try save("compact", main, viewport: CGSize(width: 320, height: 272)) }
            try save("landscape", main, viewport: CGSize(width: 674, height: 292))
        }
    }

    private static func media(_ model: Workspace) throws -> Page {
        func poster(_ glyph: Glyph, _ name: String, id: String, tall: Bool) throws -> Attachment {
            let file = Attachment(kind: "image", path: name + ".png", mime: "image/png")
            let face = GlyphFrame(glyph: glyph, size: 94, state: .happy, elapsed: 1, pose: Pose(),
                                  previous: .happy, previousTime: 0, previousPose: Pose())
            let art = face.frame(width: tall ? 180 : 240, height: tall ? 240 : 180)
                .background(LinearGradient(colors: [.white, glyph.color.opacity(0.24)],
                                           startPoint: .topLeading, endPoint: .bottomTrailing))
                .background(.white)
            let renderer = ImageRenderer(content: art)
            renderer.scale = 2
            guard let image = renderer.cgImage else { throw ClientError.invalidFile }
            model.thumbnails.store(image, for: file, thread: model.thread, message: id)
            return file
        }
        let reference = try poster(.maus, "reference", id: "before", tall: false)
        let wide = try poster(Glyph("clover", "green"), "landscape", id: "options", tall: false)
        let tall = try poster(Glyph("flower", "pink"), "portrait", id: "options", tall: true)
        return Page(messages: [
            Message(id: "before", role: "user", kind: "text", text: "也帮小满和小绘做一张。", at: Showcase.stamp(1), attachments: [reference]),
            Message(id: "options", role: "bot", kind: "text", text: "左边是小满，右边是小绘。", at: Showcase.stamp(2), attachments: [wide, tall])
        ])
    }

    static func capture(_ content: some View, size: CGSize, dark: Bool, settle: Double) throws -> Data {
        let bounds = CGRect(origin: .zero, size: size)
        #if targetEnvironment(macCatalyst)
        let host = try CaptureHost(content, bounds: bounds, dark: dark)
        defer { host.detach() }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        let renderer = UIGraphicsImageRenderer(bounds: bounds, format: format)
        func draw() throws -> Data {
            var drawn = false
            let png = renderer.pngData { _ in drawn = host.view.drawHierarchy(in: bounds, afterScreenUpdates: true) }
            guard drawn else { throw ClientError.invalidFile }
            return png
        }
        _ = try draw()
        RunLoop.main.run(until: Date().addingTimeInterval(settle))
        host.view.layoutIfNeeded()
        return try draw()
        #else
        let appearance = NSAppearance(named: dark ? .darkAqua : .aqua)!
        NSApplication.shared.appearance = appearance
        var png: Data?
        appearance.performAsCurrentDrawingAppearance {
            let host = NSHostingView(rootView: content)
            host.frame = bounds
            let window = PreviewWindow(contentRect: bounds, styleMask: .borderless, backing: .buffered, defer: false)
            window.appearance = appearance
            window.contentView = host
            window.makeFirstResponder(nil)
            host.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(settle))
            host.layoutSubtreeIfNeeded()
            host.displayIfNeeded()
            guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width) * 2, pixelsHigh: Int(size.height) * 2,
                bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return }
            bitmap.size = bounds.size
            host.cacheDisplay(in: bounds, to: bitmap)
            png = bitmap.representation(using: .png, properties: [:])
            window.contentView = nil
        }
        guard let png else { throw ClientError.invalidFile }
        return png
        #endif
    }
}
