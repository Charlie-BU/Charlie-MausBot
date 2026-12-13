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
        func walk(_ node: NSObject) {
            guard seen.insert(ObjectIdentifier(node)).inserted, !node.accessibilityElementsHidden else { return }
            // UIKit may represent the text view as a container for its own text ranges.
            if node.isAccessibilityElement || node is UITextView { found.append(node) }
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

    private static func find(_ prefix: String, in view: UIView) async throws -> NSObject {
        let deadline = ContinuousClock.now + .seconds(4)
        repeat {
            try await Task.sleep(for: .milliseconds(80))
            view.layoutIfNeeded()
            if let match = elements(in: view).first(where: { $0.accessibilityLabel?.hasPrefix(prefix) == true }) {
                return match
            }
        } while .now < deadline
        let available = elements(in: view).compactMap(\.accessibilityLabel).joined(separator: " | ")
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

    static func run() async throws {
        let model = Showcase.make()
        let bounds = CGRect(x: 0, y: 0, width: 390, height: 764)
        let root = WorkspaceView(workspace: model, disconnect: {})
            .frame(width: bounds.width, height: bounds.height)
            .environment(\.scenePhase, .active).environment(\.locale, Locale(identifier: "zh-Hans"))
        let host = try CaptureHost(root, bounds: bounds, dark: false)
        defer { host.detach() }
        let view = host.view
        try await activate("MausBot", in: view)
        try await menu("产品走查", in: view)
        try await activate("查看原文", in: view)
        try await menu("## 产品走查", in: view)
        try await activate("查看排版", in: view)
        try await menu("产品走查", in: view)
        guard let composer = elements(in: view).compactMap({ $0 as? UITextView }).first(where: {
            $0.accessibilityLabel == "给 MausBot 发消息"
        }) else { throw Failure("Missing the multiline composer") }
        composer.insertText("再看看")
        composer.setMarkedText("ri li", selectedRange: NSRange(location: 5, length: 0))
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
