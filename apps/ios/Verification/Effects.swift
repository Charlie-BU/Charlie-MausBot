#if targetEnvironment(macCatalyst)
import SwiftUI
import UIKit

@MainActor
enum Effects {
    private static let question = "给小满也写一份会前提醒吧。"
    private static let response = """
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

    static func update(_ model: Workspace, view: UIView, frame: Int) throws {
        switch frame {
        case 32: try AccessibilityCheck.perform("展开小满的对话", in: view)
        case 58: try AccessibilityCheck.perform("收起小满的对话", in: view)
        case 75: try AccessibilityCheck.perform("MausBot", in: view)
        case 105, 133: try AccessibilityCheck.perform("工作过程", in: view)
        case 150: try AccessibilityCheck.perform("产品走查", in: view, custom: "消息操作")
        case 180: try AccessibilityCheck.perform("引用回复", in: view)
        case 201...225:
            let count = (frame - 200) * question.count / 25
            model.draft.text = String(question.prefix(count))
        case 237:
            let line = Message(id: "prompt", role: "user", kind: "text", text: question, at: Showcase.stamp(7),
                               sendId: "followup", replyToId: model.draft.replyID)
            model.arrivedAt = .now
            model.lastSendID = line.sendId
            model.draft = Draft()
            model.accept(line, in: "plan")
            model.history.apply(.init(type: "turn.started", turnId: "review"), sender: nil)
        case 262...379:
            let from = response.index(response.startIndex, offsetBy: (frame - 262) * response.count / 118)
            let until = response.index(response.startIndex, offsetBy: (frame - 261) * response.count / 118)
            model.history.apply(.init(type: "content.delta", eventId: "part-\(frame)", itemId: "reply",
                                      turnId: "review", streamKind: "assistant_text", delta: String(response[from..<until])), sender: nil)
        case 380:
            model.accept(Message(id: "answer", role: "bot", kind: "text", text: response, at: Showcase.stamp(8),
                                 turnId: "review", itemId: "reply"), in: "plan")
            model.history.apply(.init(type: "turn.completed", turnId: "review"), sender: nil)
        case 396: model.focus = Workspace.Focus(thread: "plan", message: "reply:review:reply")
        case 402...464:
            guard let scroll = transcript(in: view, minimumOverflow: 170) else { throw ClientError.invalidResponse }
            let extent = scroll.contentSize.height - scroll.bounds.height + scroll.adjustedContentInset.bottom
            let t = Double(frame - 402) / 62
            let movement = pow(sin(.pi * t), 2)
            scroll.setContentOffset(CGPoint(x: 0, y: extent - min(285, extent) * movement), animated: false)
        default: break
        }
    }

    static func transcript(in view: UIView, minimumOverflow: CGFloat? = nil) -> UIScrollView? {
        if let scroll = view as? UIScrollView, scroll.bounds.width > 300, scroll.bounds.height > 400,
           minimumOverflow.map({ scroll.contentSize.height - scroll.bounds.height > $0 }) ?? true { return scroll }
        for child in view.subviews {
            if let match = transcript(in: child, minimumOverflow: minimumOverflow) { return match }
        }
        return nil
    }
}

struct StreamingExchange: View {
    let model: Workspace

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(model.rows) { row in
                if case let .message(message) = row {
                    MessageView(message: message, peer: model.peers[0], expanded: false, action: {})
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 12).padding(.vertical, 20)
        .environment(model).mausStyle()
    }

    private static let chunks = [
        "## 产品走查", "\n周五 · ", "14:00", "–15:00",
        "\n\n- **14:00** ", "过一遍", "这周上线的", "改动",
        "\n- **14:15** ", "体验第一次", "配对", "和发送消息",
        "\n- **14:45** ", "确认问题", "和跟进人",
        "\n\n需要我", "把议程", "放进", "日历邀请吗？"
    ]

    static func prepare(_ model: Workspace) {
        model.open(model.peers[0])
        model.history.replace(Page(messages: [Message(id: "opening", role: "user", kind: "text",
            text: "周五下午两点走查，帮我整理一份议程。", at: Showcase.stamp(5))]))
        model.history.apply(.init(type: "turn.started", turnId: "draft"), sender: nil)
    }

    static func update(_ model: Workspace, frame: Int) {
        let index = (frame - 12) / 8
        if frame >= 12, (frame - 12).isMultiple(of: 8), chunks.indices.contains(index) {
            model.history.apply(.init(type: "content.delta", eventId: "word-\(index)", itemId: "agenda",
                                      turnId: "draft", streamKind: "assistant_text", delta: chunks[index]), sender: nil)
        } else if frame == 12 + (chunks.count - 1) * 8 + 2 {
            model.accept(Message(id: "result", role: "bot", kind: "text", text: chunks.joined(), at: Showcase.stamp(6),
                                 turnId: "draft", itemId: "agenda"), in: "plan")
            model.history.apply(.init(type: "turn.completed", turnId: "draft"), sender: nil)
        }
    }
}
#endif
