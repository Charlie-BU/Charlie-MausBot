import Foundation

@main @MainActor
private enum Load {
    static func main() throws {
        let clock = ContinuousClock()
        let start = clock.now
        var messages = [Message]()
        for n in 0..<200 {
            let turn = "turn-\(n)"
            let at = Double(n * 5000)
            let prompt = Message(id: "u\(n)", role: "user", kind: "text", text: "整理第 \(n) 份测试材料",
                                 at: at, sendId: "send-\(n)", attachments: [.init(kind: "file", path: "report\(n).pdf")])
            let call = Message(id: "c\(n)", role: "bot", kind: "activity", at: at + 1, parentId: prompt.id,
                               turnId: turn, tool: .init(name: "Search", label: "搜索材料"))
            let step = Message(id: "s\(n)", role: "bot", kind: "activity", at: at + 2, parentId: call.id,
                               turnId: turn, tool: .init(name: "Read", label: "核对内容", ok: true))
            let text = "## 汇总 \(n)\n\n" + String(repeating: "- **已确认** 文件、清单与日期。\n", count: 8)
                + "\n```swift\nprint(\(n))\n```\n\n| 编号 | 结果 |\n| --- | --- |\n| \(n) | 完成 |"
            let reply = Message(id: "r\(n)", role: "bot", kind: "text", text: text, at: at + 3,
                                parentId: step.id, turnId: turn, itemId: "i",
                                attachments: [.init(kind: "image", path: "report\(n).png")])
            let receipt = Message(id: "d\(n)", role: "bot", kind: "digest", at: at + 4,
                                  parentId: reply.id, turnId: turn, turnSucceeded: true)
            messages.append(contentsOf: [prompt, call, step, reply, receipt])
        }
        let connection = Connection(origin: URL(string: "https://ios-fixture.invalid")!, token: "", deviceID: "load", serverName: "")
        let workspace = Workspace(server: Server(connection: connection), file: nil)
        workspace.thread = "long"
        let end = messages.count
        var index = end - 80
        workspace.history.replace(Page(messages: Array(messages[index...]), hasMore: true))
        while index > 0 {
            let first = max(0, index - 79)
            let page = Page(messages: Array(messages[first...index]), hasMore: first > 0)
            workspace.history.prepend(page)
            index = first
        }
        let loaded = clock.now
        precondition(workspace.history.messages == messages && !workspace.history.hasMore)
        let rows = workspace.rows
        precondition(rows.count == 600 && Set(rows.map(\.id)).count == 600)
        let blocks = messages.reduce(0) { sum, message in
            guard message.kind == "text" else { return sum }
            let content = MessageContent(message)
            return sum + MarkdownBlock.parse(content.text).count
        }
        precondition(blocks == 1000)
        let parsed = clock.now
        workspace.history.apply(.init(type: "turn.started", turnId: "live"), sender: nil)
        for i in 0..<300 {
            let event = RuntimeChange(type: "content.delta", eventId: "chunk\(i)", itemId: "next",
                                      turnId: "live", streamKind: "assistant_text", delta: "好🐭")
            workspace.history.apply(event, sender: nil)
            workspace.history.apply(event, sender: nil)
            let current = workspace.rows
            precondition(current.count == 601 && current.last?.id == "reply:live:next")
        }
        let streamed = clock.now
        var frame: StreamReveal?
        var text = ""
        for index in 0..<240 {
            text += index.isMultiple(of: 5) ? "\n\n**下一步** " : "确认时间和参会人，"
            let now = Double(index) / 30
            frame = StreamReveal(text, previous: frame, now: now)
            precondition(frame!.deadline <= now + 0.397)
        }
        precondition(frame?.source == text && frame?.parts.count == 48)
        print("✓ \(text.utf8.count) UTF-8 bytes, 240 rich text updates, 48 paragraphs in \(streamed.duration(to: clock.now))")
        precondition(workspace.history.live.first?.text == String(repeating: "好🐭", count: 300))
        precondition(workspace.history.messages == messages)
        let long = String(repeating: "苹果和橙子都准备好了，优先确认时间。", count: 1_000)
        var paragraph = StreamReveal(long, previous: nil, now: 0)
        let ready = clock.now
        for index in 0..<20 {
            let appended = paragraph.source + " 明天见 👋🏽"
            paragraph = StreamReveal(appended, previous: paragraph, now: 1 + Double(index) / 30)
        }
        let advanced = clock.now
        let tail = paragraph.parts[.init(block: 0)]
        precondition(tail?.words.last?.value == "👋🏽" && paragraph.lastStart >= 1 + 19.0 / 30)
        precondition((tail?.words.count ?? Int.max) < 128 && String(tail!.rich.characters) == paragraph.source)
        print("✓ \(long.count) existing CJK characters, 20 appends in \(ready.duration(to: advanced)), \(tail!.words.count) timed tail segments")
        print("✓ 1,000 messages, 600 visible rows, 1,000 Markdown blocks, 300 Unicode deltas replayed twice")
        print("Optimized Mac run: load \(start.duration(to: loaded)), parse \(loaded.duration(to: parsed)), stream \(parsed.duration(to: streamed))")
    }
}
