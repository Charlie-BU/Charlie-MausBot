import Foundation

extension String {
    var decodedAttribute: String {
        replacingOccurrences(of: "&quot;", with: "\"")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&#9;", with: "\t")
            .replacingOccurrences(of: "&#10;", with: "\n")
            .replacingOccurrences(of: "&#13;", with: "\r")
            .replacingOccurrences(of: "&amp;", with: "&")
    }

    var safeFilename: String? {
        let last = replacingOccurrences(of: "\\", with: "/").components(separatedBy: "/").last ?? ""
        let clean = last.replacingOccurrences(of: #"[\p{Cc}\u202a-\u202e\u2066-\u2069\s]+"#, with: " ", options: .regularExpression).trimmed
        guard clean != ".", clean != ".." else { return nil }
        return String(clean.prefix(180)).nonempty
    }
}

struct MessageContent: Equatable {
    var text: String
    var files: [Attachment]
    var citations: [Citation] = []

    @MainActor final class Cache {
        private final class Entry {
            let source: Message
            let content: MessageContent
            init(source: Message, content: MessageContent) {
                self.source = source
                self.content = content
            }
        }

        private static let shared: NSCache<NSString, Entry> = {
            let cache = NSCache<NSString, Entry>()
            cache.countLimit = 128
            return cache
        }()

        func content(for message: Message) -> MessageContent {
            guard message.kind == "text", !message.id.hasPrefix("stream-") else { return MessageContent(message) }
            let key = message.id as NSString
            if let cached = Self.shared.object(forKey: key), cached.source == message { return cached.content }
            let content = MessageContent(message)
            Self.shared.setObject(Entry(source: message, content: content), forKey: key)
            return content
        }
    }

    private static let tag = try! NSRegularExpression(
        pattern: #"^<attached-(image|file)[\t ]+path="([^"\r\n]+)"(?:[\t ]+name="([^"\r\n]*)")?[\t ]*/>[\t ]*$"#
    )

    init(_ message: Message) {
        text = message.text ?? ""
        if message.isMine && text.contains(Citation.marker) { (text, citations) = Citation.split(text) }
        files = message.attachments ?? []
        if message.png != nil || message.kind == "screen" {
            files.append(Attachment(kind: "screen", path: "screen.png"))
        }
        if message.role == "bot", message.kind == "text", !message.id.hasPrefix("stream-") {
            files += Attachment.links(in: text, excluding: files)
        }
        guard message.isMine, text.contains("<attached-") else { return }
        var lines: [String] = []
        var fence: String?
        var pasted = false
        for line in text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n") {
            if let marker = fence {
                if MarkdownBlock.closes(line, marker) { fence = nil }
            } else if pasted {
                if line == "</pasted-text>" { pasted = false }
            } else if line.hasPrefix("<pasted-text") {
                pasted = true
            } else if let marker = MarkdownBlock.fence(line) {
                fence = marker
            } else if line.hasPrefix("<attached-"), let match = Self.tag.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)) {
                func field(_ i: Int) -> String? {
                    Range(match.range(at: i), in: line).map { String(line[$0]).decodedAttribute }
                }
                if let kind = field(1), let path = field(2), !path.trimmed.isEmpty {
                    if !files.contains(where: { $0.path == path }) {
                        files.append(Attachment(kind: kind, path: path, name: field(3)))
                    }
                    continue
                }
            }
            lines.append(line)
        }
        text = lines.joined(separator: "\n").trimmingCharacters(in: .newlines)
    }
}

enum MarkdownBlock: Equatable {
    case text(String)
    case heading(String, Int)
    case quote(String)
    case code(String, String)
    enum Column: Equatable { case left, center, right }
    case table([[String]], align: [Column])
    case rule

    static func fence(_ line: String) -> String? {
        let clean = line.drop(while: { $0 == " " })
        guard let marker = clean.first, marker == "\u{60}" || marker == "~" else { return nil }
        let prefix = clean.prefix { $0 == marker }
        return prefix.count >= 3 ? String(prefix) : nil
    }

    static func closes(_ line: String, _ marker: String) -> Bool {
        let clean = line.trimmed
        return clean.hasPrefix(marker) && clean.allSatisfy { $0 == marker.first }
    }

    private static func provisionalLine(_ line: String) -> String {
        let clean = line.trimmed
        if ["-", "+", "*", ">"].contains(clean) ||
            (clean.first == "#" && clean.utf8.count < 7 && clean.allSatisfy({ $0 == "#" })) { return "" }
        guard line.contains("**"), !clean.hasPrefix("~~~"), !line.contains("***"), !line.contains("\\"), !line.contains("\u{60}"),
              !line.contains("]("), !line.contains("|") else { return line }
        let parts = line.components(separatedBy: "**")
        guard parts.count.isMultiple(of: 2), let tail = parts.last else { return line }
        if let prior = parts[parts.count - 2].last, prior.isASCII && (prior.isLetter || prior.isNumber) { return line }
        if tail.isEmpty { return String(line.dropLast(2)) }
        guard tail.first?.isWhitespace == false, tail.last?.isWhitespace == false,
              !tail.dropLast().contains("*") else { return line }
        return line + (tail.last == "*" ? "*" : "**")
    }

    static func parse(_ value: String, streaming: Bool = false) -> [MarkdownBlock] {
        let lines = value.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        var result: [MarkdownBlock] = []
        var body: [String] = []
        func flush() {
            if !body.isEmpty {
                result.append(.text(body.joined(separator: "\n")))
                body.removeAll(keepingCapacity: true)
            }
        }
        func cells(_ line: String) -> [String] {
            let trimmed = line.trimmed
            var row: [String] = []
            var cell = ""
            var escaped = false
            var code = false
            for char in trimmed.dropFirst(trimmed.first == "|" ? 1 : 0) {
                if escaped {
                    if char != "|" { cell.append("\\") }
                    cell.append(char)
                    escaped = false
                } else if char == "\\" {
                    escaped = true
                } else if char == "|" && !code {
                    row.append(cell.trimmed)
                    cell = ""
                } else {
                    if char == "\u{60}" { code.toggle() }
                    cell.append(char)
                }
            }
            if escaped { cell.append("\\") }
            if !cell.isEmpty || trimmed.last != "|" { row.append(cell.trimmed) }
            return row
        }
        var i = 0
        func currentLine() -> String {
            streaming && i == lines.count - 1 ? provisionalLine(lines[i]) : lines[i]
        }
        while i < lines.count {
            let line = currentLine()
            let clean = line.trimmed
            i += 1
            if clean.isEmpty { flush(); continue }
            if let marker = fence(line) {
                flush()
                let start = i
                while i < lines.count && !closes(lines[i], marker) { i += 1 }
                result.append(.code(String(clean.dropFirst(marker.count)).trimmed, lines[start..<i].joined(separator: "\n")))
                i += 1
                continue
            }
            if clean == "---" || clean == "***" { flush(); result.append(.rule); continue }
            if line.hasPrefix("> ") {
                flush()
                var quote = [String(line.dropFirst(2))]
                while i < lines.count && lines[i].hasPrefix("> ") { quote.append(String(currentLine().dropFirst(2))); i += 1 }
                result.append(.quote(quote.joined(separator: "\n")))
                continue
            }
            let hashes = line.prefix { $0 == "#" }.count
            if 1...6 ~= hashes, line.dropFirst(hashes).first == " " {
                flush()
                result.append(.heading(String(line.dropFirst(hashes + 1)), hashes))
                continue
            }
            if line.contains("|"), i < lines.count, lines[i].contains("|") {
                let head = cells(line)
                let delimiters = cells(lines[i])
                if !head.isEmpty, head.count == delimiters.count, delimiters.allSatisfy({ $0.range(of: #"^:?-{2,}:?$"#, options: .regularExpression) != nil }) {
                    flush()
                    i += 1
                    var rows = [head]
                    while i < lines.count && lines[i].contains("|") {
                        let row = cells(lines[i])
                        let partial = streaming && i == lines.count - 1 && (row.count < head.count || row.last?.isEmpty == true)
                        if !partial {
                            rows.append(Array(row.prefix(head.count)) + Array(repeating: "", count: max(0, head.count - row.count)))
                        }
                        i += 1
                    }
                    let align = delimiters.map { value -> Column in
                        if !value.hasSuffix(":") { return .left }
                        return value.hasPrefix(":") ? .center : .right
                    }
                    result.append(.table(rows, align: align))
                    continue
                }
            }
            if line.hasPrefix("["), clean.hasSuffix(")"), clean.contains("](") {
                flush()
                result.append(.text(clean))
            } else if ["- ", "* ", "+ "].contains(String(clean.prefix(2))) {
                body.append(String(line.prefix { $0.isWhitespace }) + "•  " + clean.dropFirst(2))
            } else { body.append(line) }
        }
        flush()
        return result
    }
}

struct DrawerSwipe {
    private(set) var progress: CGFloat?
    private var initial: CGFloat?
    private var rejected = false

    mutating func update(listVisible: Bool, start: CGFloat, translation: CGSize, width: CGFloat) {
        guard !rejected, width > 0 else { return }
        let x = translation.width
        if initial == nil {
            guard abs(x) > abs(translation.height) * 1.2,
                  listVisible ? x < 0 : (start <= 24 && x > 0) else {
                rejected = true
                return
            }
            initial = listVisible ? 1 : 0
        }
        if let initial { progress = min(1, max(0, initial + x / width)) }
    }

    func destination(velocity: CGFloat, distance: CGFloat) -> Bool? {
        guard let progress else { return nil }
        if abs(distance) >= 24 && abs(velocity) > 450 { return velocity > 0 }
        return progress >= 0.5
    }
}

struct MessageSwipe {
    static let replyThreshold: CGFloat = 56
    static let timestampTravel: CGFloat = 134
    private(set) var message: String?
    private(set) var distance: CGFloat = 0
    private var rejected = false

    mutating func update(_ item: Message, start: CGFloat, translation: CGSize) {
        guard !rejected else { return }
        if message == nil {
            guard Self.accepts(item, start: start, translation: translation) else { rejected = true; return }
            message = item.id
        }
        guard message == item.id else { return }
        distance = Self.offset(translation.width)
    }

    func replies(to item: Message, ending translation: CGSize) -> Bool {
        message == item.id && translation.width >= Self.replyThreshold &&
            translation.width > abs(translation.height)
    }

    static func offset(_ x: CGFloat) -> CGFloat {
        if x < 0 { return max(-timestampTravel, x) }
        return min(76, min(x, replyThreshold) + max(0, x - replyThreshold) * 0.25)
    }

    static func accepts(_ message: Message, start: CGFloat, translation: CGSize) -> Bool {
        guard start > 24, abs(translation.width) > abs(translation.height) * 1.4 else { return false }
        guard let text = message.text,
              text.contains("```") || text.contains("~~~") || text.contains("|") else { return true }
        return !MarkdownBlock.parse(text).contains { block in
            switch block {
            case .code, .table: true
            default: false
            }
        }
    }
}

extension String {
    var previewLine: String {
        let clean = replacingOccurrences(of: #"(?m)^\s*(?:#{1,6}|[-*+>•])\s+"#, with: "", options: .regularExpression)
        let formatted = try? AttributedString(markdown: clean, options: .init(interpretedSyntax: .inlineOnly))
        return (formatted.map { String($0.characters) } ?? clean).split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    var speechSegments: [String] {
        var result = [String]()
        for block in MarkdownBlock.parse(self) {
            let value: String
            switch block {
            case .text(let body), .heading(let body, _), .quote(let body): value = body
            case .table(let rows, _): value = rows.map { $0.joined(separator: "，") }.joined(separator: "\n")
            case .rule, .code: continue
            }
            for line in value.split(whereSeparator: \.isNewline) {
                var text = String(line).previewLine[...]
                while !text.isEmpty {
                    let part = text.prefix(400)
                    if part.endIndex == text.endIndex {
                        result.append(String(part))
                        break
                    }
                    let end = part.lastIndex(where: { "。！？.!?，, ".contains($0) }).map { part.index(after: $0) } ?? part.endIndex
                    result.append(String(part[..<end]))
                    text = text[end...]
                }
            }
        }
        return result
    }
}

extension Peer {
    func preview(draft: Draft?) -> String {
        if waiting { return "等你确认" }
        if let draft, draft.ready {
            let text = draft.text.nonempty ?? draft.files.first?.filename ?? draft.citations?.first?.quote ?? "附件"
            return "草稿 · " + text
        }
        if active { return "正在处理…" }
        if let preview = previewText?.nonempty {
            let content = MessageContent(Message(id: "", role: "user", kind: "text", text: preview, at: 0))
            if let text = content.text.components(separatedBy: Citation.marker).first?.nonempty {
                return text.previewLine
            }
            if preview.contains(Citation.marker) { return content.citations.first?.quote ?? "引用消息" }
            if let file = content.files.first { return file.visual ? "图片" : file.filename }
        }
        if let title = thread(primaryThread)?.title?.nonempty,
           !["New task", "New thread", "New conversation", "新对话", "新任务"].contains(title) { return title }
        return "还没有消息"
    }
}

extension Message {
    static func unreadBoundary(in messages: [Message], after id: String?) -> String? {
        let cursor = id.flatMap { value in messages.lastIndex { $0.id == value } } ?? -1
        let sent = messages.lastIndex(where: \.isMine) ?? -1
        let start = max(cursor, sent)
        guard start >= 0 else { return nil }
        return messages[(start + 1)...].first {
            !$0.ordinaryStep && $0.reaction == nil && !["digest", "compaction", "call"].contains($0.kind)
        }?.id
    }
}

extension Message {
    var replyExcerpt: String {
        let body = MessageContent(self)
        if let text = body.text.nonempty { return String(text.prefix(240)).previewLine }
        if let file = body.files.first {
            if file.visual { return body.files.allSatisfy(\.visual) && body.files.count > 1 ? "[图片] \(body.files.count) 张" : "[图片]" }
            if file.mime?.hasPrefix("audio/") == true { return "[语音]" }
            return "[文件] " + file.filename
        }
        if let quote = body.citations.first?.quote { return String(quote.prefix(240)).previewLine }
        return call?.title ?? card?.title ?? "原消息"
    }

    var shortText: String {
        let body = MessageContent(self)
        return body.text.nonempty.map { String($0.prefix(600)).previewLine } ?? body.files.first?.filename ?? summary
    }
}
