#if targetEnvironment(macCatalyst)
import SwiftUI
import UIKit

/// Use the controls exposed by the hosted views. This does not drive a system screen reader.
@MainActor
enum AccessibilityCheck {
    private struct Failure: Error, CustomStringConvertible {
        let description: String
        init(_ description: String) { self.description = description }
    }

    private static func check(_ ok: Bool, _ label: String) throws {
        guard ok else { throw Failure(label) }
        print("✓ " + label)
    }

    private static func elements(in root: UIView) -> [NSObject] {
        var found: [NSObject] = []
        var seen = Set<ObjectIdentifier>()
        @MainActor func walk(_ node: NSObject) {
            guard seen.insert(ObjectIdentifier(node)).inserted, !node.accessibilityElementsHidden else { return }
            // UIKit may represent the text view as a container for its own text ranges.
            let editor = node is UITextView
            if node.isAccessibilityElement || editor { found.append(node) }
            if let children = node.accessibilityElements {
                for case let child as NSObject in children { walk(child) }
            } else {
                let count = node.accessibilityElementCount()
                if count > 0 && count < NSNotFound {
                    for index in 0..<count {
                        if let child = node.accessibilityElement(at: index) as? NSObject { walk(child) }
                    }
                }
            }
            if let view = node as? UIView {
                for child in view.subviews where !child.isHidden { walk(child) }
            }
        }
        walk(root)
        return found
    }

    static func labels(in view: UIView) -> [String] {
        elements(in: view).compactMap(\.accessibilityLabel)
    }

    static func perform(_ prefix: String, in view: UIView, custom: String? = nil) throws {
        view.layoutIfNeeded()
        let controls = elements(in: view)
        guard let match = controls.first(where: { $0.accessibilityLabel?.hasPrefix(prefix) == true }) else {
            throw Failure("Missing \(prefix) in " + controls.compactMap(\.accessibilityLabel).joined(separator: " | "))
        }
        if let custom {
            guard let action = match.accessibilityCustomActions?.first(where: { $0.name == custom }),
                  action.actionHandler?(action) == true else { throw Failure("Cannot activate " + custom) }
        } else if !match.accessibilityActivate() { throw Failure("Cannot activate " + prefix) }
    }

    private static func find(_ prefix: String, in view: UIView) async throws -> NSObject {
        let deadline = ContinuousClock.now + .seconds(4)
        repeat {
            try await Task.sleep(for: .milliseconds(80))
            view.layoutIfNeeded()
            if let match = elements(in: view).first(where: { $0.accessibilityLabel?.hasPrefix(prefix) == true }) {
                return match
            }
        } while .now < deadline
        let available = labels(in: view).joined(separator: " | ")
        throw Failure("Missing \(prefix) in \(available)")
    }

    private static func activate(_ label: String, in view: UIView) async throws {
        let element = try await find(label, in: view)
        try check(element.accessibilityActivate(), "Activate " + label)
    }

    private static func menu(_ prefix: String, in view: UIView) async throws {
        let item = try await find(prefix, in: view)
        guard let action = item.accessibilityCustomActions?.first(where: { $0.name == "消息操作" }) else {
            throw Failure("No message action on " + prefix)
        }
        try check(action.actionHandler?(action) == true, "Message actions on " + prefix)
    }

    // Give SwiftUI a real presentation hierarchy. Testing a preconfigured sheet's
    // contents alone cannot catch a lost session when the composer presents it.
    static func presentations() async throws {
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first
        else { throw Failure("No window scene") }
        scene.title = "MausBot · 本地弹层测试"
        scene.sizeRestrictions?.minimumSize = CGSize(width: 360, height: 680)
        scene.sizeRestrictions?.maximumSize = CGSize(width: 393, height: 780)
        let model = Showcase.make()
        let root = WorkspaceView(workspace: model, disconnect: {})
            .mausStyle().environment(\.locale, Locale(identifier: "zh-Hans"))
        let host = UIHostingController(rootView: root)
        host.traitOverrides.horizontalSizeClass = .compact
        let window = UIWindow(windowScene: scene)
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer { window.isHidden = true; window.windowScene = nil }

        func presented() async throws -> UIView {
            let deadline = ContinuousClock.now + .seconds(4)
            repeat {
                try await Task.sleep(for: .milliseconds(80))
                if let sheet = host.presentedViewController, !sheet.isBeingPresented,
                   let view = sheet.viewIfLoaded, view.window != nil { return view }
            } while .now < deadline
            throw Failure("No sheet presented by the chat")
        }

        func close(_ button: String, in sheet: UIView) async throws {
            try await activate(button, in: sheet)
            let deadline = ContinuousClock.now + .seconds(4)
            repeat {
                try await Task.sleep(for: .milliseconds(80))
                if host.presentedViewController == nil { return }
            } while .now < deadline
            throw Failure("Sheet didn't close after " + button)
        }

        try await activate("MausBot", in: host.view)
        _ = try await find("给 MausBot 发消息", in: host.view)
        let draft = Draft(text: "## 会前准备\n- 把走查议程放在前面\n- 结尾留下讨论时间\n\n请保留原先的时间段。", replyID: "agenda")
        model.draft = draft
        try await activate("展开输入框", in: host.view)
        let editor = try await presented()
        _ = try await find("消息正文", in: editor)
        try await activate("预览", in: editor)
        _ = try await find("会前准备", in: editor)
        try await activate("继续编辑", in: editor)
        _ = try await find("消息正文", in: editor)
        try await close("完成", in: editor)
        try check(model.draft == draft, "Presented editor preserves Markdown and reply after preview")

        let file = Attachment(kind: "file", path: "讨论记录.pdf")
        model.draft = Draft(files: [file])
        let queued = QueueEntry(queueId: "review", text: "请补充负责人。")
        model.queues[model.thread] = [queued]
        try await activate("查看排队消息", in: host.view)
        let details = try await presented()
        _ = try await find("取消排队", in: details)
        _ = try await find("移除 讨论记录.pdf", in: details)
        try await close("关闭", in: details)
        try check(model.queue == [queued] && model.draft.files == [file], "Closing details keeps the queue and attachment")

        guard let original = model.selected?.modelSelection else { throw Failure("Missing current model") }
        try await activate(original.model, in: host.view)
        let models = try await presented()
        let initial = try await find("应用到全部对话", in: models)
        try check(initial.accessibilityTraits.contains(.notEnabled), "Current model cannot be reapplied")
        try await activate("Claude Opus 5", in: models)
        let updated = try await find("应用到全部对话", in: models)
        try check(!updated.accessibilityTraits.contains(.notEnabled), "Changed model can be applied")
        try await close("关闭", in: models)
        try check(model.selected?.modelSelection == original, "Dismissed model choice stays local")
        try await sampleReplies(model, view: host.view)
    }

    private static func sampleReplies(_ model: Workspace, view: UIView) async throws {
        let thread = model.thread
        model.queues[thread] = nil
        model.draft = Draft(text: "给小满写一份会前提醒。", replyID: "agenda")
        try await activate("发送", in: view)
        _ = try await find("停止生成", in: view)
        try check(model.pending.isEmpty && model.history.messages.last?.replyToId == "agenda" &&
                  model.draft == Draft(), "Local sample sends the reply without an outbox")
        _ = try await find("小满，周五", in: view)
        try await activate("停止生成", in: view)
        _ = try await find("已停止", in: view)
        let partial = model.history.messages.last
        try check(model.history.latestRequestStopped && partial?.text?.nonempty != nil &&
                  partial?.text != Showcase.response && !model.working, "Stopped stream keeps the visible prefix")

        model.draft = Draft(text: "请再来一次。")
        try await activate("发送", in: view)
        _ = try await find("停止生成", in: view)
        let deadline = ContinuousClock.now + .seconds(18)
        while model.working && .now < deadline { try await Task.sleep(for: .milliseconds(100)) }
        _ = try await find("结束前留出", in: view)
        try check(!model.working && !model.history.latestRequestStopped && model.history.live.isEmpty &&
                  model.history.messages.last?.text == Showcase.response &&
                  model.history.messages.dropLast(2).last == partial, "Retry completes once without extending the stopped reply")

        let count = model.history.messages.count
        model.draft = Draft(text: "请稍等。")
        model.send()
        await model.stop()
        try check(model.history.messages.count == count + 1 && model.history.latestRequestStopped &&
                  !model.working, "Stopping before the first delta leaves no empty response")

        model.draft = Draft(text: "再发一份。")
        try await activate("发送", in: view)
        _ = try await find("停止生成", in: view)
        _ = model.open(model.peers[1])
        let other = model.history.messages
        try await Task.sleep(for: .milliseconds(800))
        try check(model.thread != thread && !model.working && model.history.messages == other &&
                  model.history.live.isEmpty, "Leaving during the lead-in prevents cross-thread sample text")
    }

    static func run() async throws {
        let model = Showcase.make()
        let bounds = CGRect(x: 0, y: 0, width: 390, height: 764)
        let root = WorkspaceView(workspace: model, disconnect: {})
            .frame(width: bounds.width, height: bounds.height)
            .environment(\.scenePhase, .active).environment(\.locale, Locale(identifier: "zh-Hans"))
        let host = try CaptureHost(root, bounds: bounds, dark: false)
        defer { host.detach() }
        let view = host.view
        try await activate("展开小满的对话", in: view)
        try await activate("收起小满的对话", in: view)
        try await activate("展开小满的对话", in: view)
        try await activate("收起小满的对话", in: view)
        _ = try await find("展开小满的对话", in: view)
        try await activate("MausBot", in: view)
        try await activate("工作过程", in: view)
        _ = try await find("检查团队日历", in: view)
        try await activate("工作过程", in: view)
        try await Task.sleep(for: .milliseconds(320))
        try check(!labels(in: view).contains { $0.hasPrefix("检查团队日历") },
                  "Closed tool steps do not remain accessible")
        try await menu("产品走查", in: view)
        try await activate("查看原文", in: view)
        try await menu("## 产品走查", in: view)
        try await activate("查看排版", in: view)
        try await menu("产品走查", in: view)
        guard let composer = elements(in: view).compactMap({ $0 as? UITextView }).first(where: {
            $0.accessibilityLabel == "给 MausBot 发消息"
        }) else { throw Failure("Missing the multiline composer") }
        composer.insertText("再看看")
        _ = try await find("发送", in: view)
        try check(elements(in: view).contains { $0 === composer }, "Changing from dictation to send keeps the same text view")
        composer.setMarkedText("ri li", selectedRange: NSRange(location: 5, length: 0))
        try await Task.sleep(for: .milliseconds(90))
        try check(composer.markedTextRange != nil, "Composer retains marked text")
        composer.setMarkedText("日历", selectedRange: NSRange(location: 2, length: 0))
        composer.unmarkText()
        _ = try await find("发送", in: view)
        try check(model.draft.text == "再看看日历" && model.pending.isEmpty, "Committing Chinese text does not submit the draft")
        try await activate("引用回复", in: view)
        try check(model.draft.replyID == "agenda", "Reply selects the displayed message")
        try await activate("取消引用或编辑", in: view)
        try check(model.draft.replyID == nil && model.draft.text == "再看看日历", "Cancel keeps existing text")
        try await activate("Bot 列表", in: view)
        try await activate("发布小组", in: view)
        _ = try await find("给 发布小组 发消息", in: view)
        guard let peer = model.selected, let ids = peer.memberIds else { throw Failure("Group was not opened") }
        try check(model.thread == "room" && model.draft == Draft(), "Room has a separate draft")

        let text = "走查\n演示"
        model.draft.text = text
        let editor = Editor(model: model, peer: peer, members: model.peers.filter { ids.contains($0.id) })
            .frame(width: 320, height: 548)
            .environment(model).environment(Navigation()).environment(\.locale, Locale(identifier: "zh-Hans"))
        let narrow = try CaptureHost(editor, bounds: CGRect(x: 0, y: 0, width: 320, height: 548), dark: false)
        defer { narrow.detach() }
        let page = narrow.view
        _ = try await find("消息正文", in: page)
        try await activate("项目符号列表", in: page)
        try check(model.draft.text == "走查\n- 演示", "List action at the current caret")
        try await activate("预览", in: page)
        _ = try await find("继续编辑", in: page)
        try check(!elements(in: page).contains { $0.accessibilityLabel == "消息正文" }, "Preview hides the source editor")
        try await activate("继续编辑", in: page)
        try await activate("项目符号列表", in: page)
        try check(model.draft.text == text, "Preview keeps the list toggle reversible")
        try await activate("提及 Bot", in: page)
        try await activate("小绘", in: page)
        try check(model.draft.pickedIDs == ["art"] && model.draft.text.hasSuffix("@小绘 "), "Mention keeps the member ID")
        _ = try await find("完成", in: page)
        try check(!elements(in: page).contains { $0.accessibilityLabel == "发送" }, "Editor cannot send by mistake")
        try check(model.local.drafts["plan"]?.text == "再看看日历", "Editing in the room preserves the original draft")
        try await checkQueue(room: peer)
        try await checkBottomAnchor()
        try await checkCompactRequest(width: 393, height: 336)
        try await checkCompactRequest(width: 320, height: 272)
        try await checkCompactRequest(width: 674, height: 292)
    }

    private static func checkCompactRequest(width: CGFloat, height: CGFloat) async throws {
        let model = Showcase.make()
        model.open(model.peers[0])
        let request = Showcase.permission
        guard let card = request.card else { throw Failure("Missing request fixture") }
        Showcase.prepareCompact(model, request: request)
        let draft = model.draft
        let navigation = Navigation()
        let bounds = CGRect(x: 0, y: 0, width: width, height: height)
        let chat = ChatView(peer: model.peers[0], width: width, height: height)
            .environment(model).environment(navigation).mausStyle()
            .frame(width: width, height: height)
            .environment(\.displayScale, 2).environment(\.scenePhase, .active)
            .environment(\.locale, Locale(identifier: "zh-Hans"))
        let host = try CaptureHost(chat, bounds: bounds, dark: false)
        defer { host.detach() }
        try await Task.sleep(for: .milliseconds(520))
        host.view.layoutIfNeeded()
        let names = labels(in: host.view)
        let size = "\(Int(width)) × \(Int(height))"
        try check(!names.contains("Bot 列表") && names.contains("对话与附件") && names.contains("发送") &&
                  names.contains(where: { $0.contains(card.title) }),
                  "The request has room above the draft with navigation in the menu at \(size)")
        guard let action = elements(in: host.view).first(where: { $0.accessibilityLabel?.contains("查看权限请求") == true }),
              action.accessibilityActivate(), case .approval(let presented) = navigation.panel else {
            throw Failure("Missing request action at \(size): " + names.joined(separator: " | "))
        }
        try check(presented.id == request.id && presented.card == request.card && model.draft == draft,
                  "The request opens with all details without losing the draft at \(size)")
    }

    private static func checkBottomAnchor() async throws {
        let watchdog = Task.detached {
            do { try await Task.sleep(for: .seconds(20)) } catch { return }
            FileHandle.standardError.write(Data("Chat layout timed out at the scrolling threshold\n".utf8))
            exit(2)
        }
        defer { watchdog.cancel() }

        let model = Showcase.make()
        model.open(model.peers[0])
        let bounds = CGRect(x: 0, y: 0, width: 390, height: 646)
        let chat = ChatView(peer: model.peers[0], width: bounds.width, height: bounds.height)
            .environment(model).environment(Navigation()).mausStyle()
            .frame(width: bounds.width, height: bounds.height)
            .environment(\.displayScale, 2).environment(\.scenePhase, .active)
            .environment(\.locale, Locale(identifier: "zh-Hans"))
        let host = try CaptureHost(chat, bounds: bounds, dark: true)
        defer { host.detach() }
        let view = host.view
        let renderer = UIGraphicsImageRenderer(bounds: bounds)
        func draw() {
            view.layoutIfNeeded()
            _ = renderer.image { _ in view.drawHierarchy(in: bounds, afterScreenUpdates: true) }
        }
        func settle() async throws {
            draw()
            try await Task.sleep(for: .milliseconds(420))
            draw()
        }
        try await settle()
        guard let scroll = Effects.transcript(in: view) else { throw Failure("Missing transcript") }
        func distance() -> CGFloat {
            scroll.contentSize.height - scroll.bounds.height + scroll.adjustedContentInset.bottom - scroll.contentOffset.y
        }
        func distanceFromTop() -> CGFloat {
            scroll.contentOffset.y + scroll.adjustedContentInset.top
        }
        let initial = distance()
        try perform("工作过程", in: view)
        try await settle()
        try check(initial < 0 && distanceFromTop() > 0 && abs(distance()) < 2,
                  "Opening work at 390 × 646 crosses the scroll boundary and settles at the bottom")
        try perform("工作过程", in: view)
        try await settle()
        try check(abs(distance() - initial) < 2 && abs(distanceFromTop()) < 2,
                  "Closing work restores the short transcript without overscrolling")
        model.history.apply(.init(type: "turn.started", turnId: "anchor"), sender: nil)
        func append(_ text: String) {
            model.history.apply(.init(type: "content.delta", itemId: "reply", turnId: "anchor",
                                      streamKind: "assistant_text", delta: text), sender: nil)
        }
        append(String(repeating: "现在继续。\n", count: 8))
        try await settle()
        let first = distanceFromTop()
        append(String(repeating: "下一段。\n", count: 8))
        try await settle()
        try check(first > 0 && distanceFromTop() > first && abs(distance()) < 2,
                  "Streaming growth follows the bottom across multiple size changes")
        model.focus = Workspace.Focus(thread: "plan", message: "availability")
        try await settle()
        let reading = scroll.contentOffset.y
        append(String(repeating: "继续输出。\n", count: 4))
        try await settle()
        try check(distance() > 100 && abs(scroll.contentOffset.y - reading) < 2,
                  "Streaming growth keeps an earlier search result in place")
    }

    private static func checkQueue(room: Peer) async throws {
        let model = Showcase.make()
        guard let bot = model.peers.first(where: { !$0.isGroup }) else { throw Failure("Missing bot") }
        model.open(bot)
        let first = QueueEntry(queueId: "first", text: "整理会议资料，保留所有批注。", why: "正在等待空闲名额。")
        let second = QueueEntry(queueId: "second", text: "整理会议资料，只保留正文。")
        model.queues[model.thread] = [first, second]
        let bounds = CGRect(x: 0, y: 0, width: 320, height: 548)
        var selected: QueueEntry?
        let strip = QueuedMessages(peer: bot, queuePrompt: .constant(nil)) { selected = $0 }
            .frame(width: bounds.width).mausStyle().environment(model)
        let host = try CaptureHost(strip, bounds: bounds, dark: false)
        defer { host.detach() }
        let row = host.view
        _ = try await find("全部插话", in: row)
        let batchLabels = elements(in: row).compactMap(\.accessibilityLabel)
        try check(batchLabels.filter { $0 == "全部插话" }.count == 1 && !batchLabels.contains("插话"),
                  "A multi-message queue offers one batch action")
        try await activate("查看排队消息，" + second.text, in: row)
        try check(selected == second, "Opening a truncated row selects its own queue receipt")
        model.status = .reconnecting
        let cancel = try await find("取消排队", in: row)
        let steer = try await find("全部插话", in: row)
        try check(cancel.accessibilityTraits.contains(.notEnabled) && steer.accessibilityTraits.contains(.notEnabled),
                  "Offline queue actions are disabled")
        try await activate("查看排队消息，" + first.text, in: row)
        try check(selected == first, "An offline reader can still check queued messages")

        model.status = .online
        model.open(room)
        model.queues[model.thread] = [first, second]
        let details = ComposerDetails(peer: room, hasFiles: false, detailID: second.id) { EmptyView() }
            .frame(width: bounds.width, height: bounds.height)
            .environment(model).environment(\.locale, Locale(identifier: "zh-Hans"))
        let sheet = try CaptureHost(details, bounds: bounds, dark: false)
        defer { sheet.detach() }
        _ = try await find("正在等待空闲名额", in: sheet.view)
        _ = try await find(second.text, in: sheet.view)
        let controls = elements(in: sheet.view)
        let selectedTitles = controls.filter { $0.accessibilityTraits.contains(.selected) }.compactMap(\.accessibilityLabel)
        try check(selectedTitles.contains { $0.contains("第 2 条") },
                  "The opened queue item is identified in the full list")
        let cancellations = controls.filter { $0.accessibilityLabel == "取消排队" }
        try check(cancellations.compactMap(\.accessibilityValue) == [first.text, second.text],
                  "Cancel identifies the message it would remove")
        let labels = controls.compactMap(\.accessibilityLabel)
        try check(labels.contains(first.text) && cancellations.count == 2,
                  "Queue details include full text, waiting reason and cancel for each message")
        try check(!labels.contains("插话") && !labels.contains("全部插话"), "Rooms have no unsupported steering action")
    }

    private struct Editor: View {
        let model: Workspace
        let peer: Peer
        let members: [Peer]
        @State private var selection: TextSelection?
        var body: some View {
            @Bindable var workspace = model
            DraftEditor(thread: model.thread, peer: peer, members: members,
                        text: $workspace.draft.text, selection: $selection)
        }
    }
}
#endif
