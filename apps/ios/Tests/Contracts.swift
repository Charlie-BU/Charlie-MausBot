import Foundation
import SwiftUI
import CoreImage
import CoreImage.CIFilterBuiltins
#if !STANDALONE
import XCTest
@testable import MausBot
#endif

private struct ContractError: Error, CustomStringConvertible {
    let description: String
}

private func require(_ test: Bool, _ title: String) throws {
    guard test else { throw ContractError(description: title) }
    #if STANDALONE
    print("✓", title)
    #endif
}

private func rejects(_ error: ClientError, _ title: String, _ operation: () throws -> Void) throws {
    do {
        try operation()
        throw ContractError(description: title)
    } catch let actual as ClientError {
        try require(actual == error, title)
    }
}

private enum Contracts {
    static let example = Connection(origin: URL(string: "https://maus.example")!, token: "synthetic",
                                    deviceID: "phone", serverName: "Desk")
    static let peer = Peer(id: "bot", threadId: "work", name: "试用")
    static let first = Message(id: "m1", role: "user", kind: "text", text: "你好", at: 1)
    static let second = Message(id: "m2", role: "bot", kind: "text", text: "答复", at: 2, parentId: "m1", turnId: "t", itemId: "i")

    static func pairing() throws {
        let key = "fixture-secret"
        let start = "GET /api/bots HTTP/1.1\r\nHost: 127.0.0.1\r\n"
        func accepted(_ value: String) -> Bool {
            PhonePipe.validHead(Data((start + value + "\r\n\r\n").utf8), secret: key)
        }
        try require(accepted("X-OMB-Loopback: " + key), "Local transport accepts this session")
        try require(!accepted("X-OMB-Loopback: bad") && !accepted("X-OMB-Loopback: " + key + "\r\nx-omb-loopback:"),
                    "Mismatched and duplicate transport headers are rejected")
        try require(!accepted("X-OMB-Loopback: " + key + "\r\nX-Body: " + String(repeating: "a", count: 16_384)),
                    "Loopback header parsing is bounded")
        let pin = "2345-6789-ABCD"
        let invite = try Invitation(address: "https://maus.example/pair#code=\(pin)", code: "")
        try require(invite.origin == example.origin && invite.credential == "23456789ABCD", "URL fragment is never part of the saved origin")
        let local = try Invitation(address: "192.168.10.2:8799", code: "024680")
        try require(local.credential == "024680" && local.origin.scheme == "http", "Private LAN and six-digit code")
        let secret = "omb_pair_" + String(repeating: "x", count: 43)
        let qr = try Invitation(address: "openmausbot://pair?address=https%3A%2F%2Fmaus.example&token=" + secret, code: "")
        try require(qr.origin == example.origin && qr.credential == secret, "Companion QR retains its own credential")
        do {
            _ = try Invitation(address: "openmausbot://pair?e2e=1&address=http://localhost&token=" + secret, code: "")
            throw ContractError(description: "An invalid relay invitation was downgraded")
        } catch LinkFailure.invalid { try require(true, "Malformed relay invitation is never downgraded") }
        for value in ["http://maus.example", "172.32.0.1", "192.168.01.1", "https://user@host.test", "https://host.test/api",
                      "https://host.test?token=bogus", "https://host.test:0", "https://host.test#fragment", "ftp://host.test"] {
            do {
                _ = try Invitation(address: value, code: pin)
                throw ContractError(description: "Accepted invalid address " + value)
            } catch is ClientError {}
        }
        try require(true, "Public HTTP, userinfo, paths, fragments and malformed addresses refused")
        try rejects(.invalidCode, "Unrecognized credential rejected") { _ = try Invitation(address: "desk.local", code: "not-a-code") }
        let server = Server(connection: example)
        let req = try server.request("search", query: ["q": "C++/中文 &?#"])
        try require(req.url?.absoluteString.contains("C%2B%2B") == true && req.url?.fragment == nil, "Search parameters are escaped")
        try require(req.value(forHTTPHeaderField: "Authorization") == "Bearer synthetic" &&
                    req.url?.absoluteString.contains(example.token) == false, "Session token only in the bearer header")
        try rejects(.invalidAddress, "Cross-origin asset route refused") { _ = try server.request("https://untrusted.example/a") }
        try rejects(.invalidAddress, "Path traversal refused") { _ = try server.request("threads/../config") }
    }

    static func messages() throws {
        var order = RefreshOrder()
        let saved = order.begin()
        let notified = order.begin()
        try require(order.commit(saved) && order.commit(notified), "An in-flight SSE update cannot suppress a completed user refresh")
        let late = order.begin()
        let fresh = order.begin()
        try require(order.commit(fresh) && !order.commit(late), "A slow roster cannot overwrite a newer result")
        let background = order.begin()
        order.invalidate()
        try require(!order.commit(background), "Suspension invalidates an in-flight roster")
        var transcript = Transcript()
        transcript.upsert(first)
        transcript.replace(Page(messages: []), preservingChangesSince: [])
        try require(transcript.messages == [first], "Event received during the very first fetch survives")
        transcript.upsert(second)
        var changed = second
        changed.reactions = [.init(emoji: "👍", by: "user")]
        transcript.upsert(changed, patch: true)
        transcript.replace(Page(messages: [first, second, second]), preservingChangesSince: [first, second])
        try require(transcript.messages == [first, changed], "Stale page cannot undo an in-flight patch")
        transcript.replace(Page(messages: [first]), preservingChangesSince: [first, second])
        try require(transcript.messages == [first], "A concurrent reaction cannot revive a message on another branch")
        transcript.replace(Page(messages: [second], hasMore: true))
        transcript.prepend(Page(messages: [first, second], hasMore: false))
        try require(transcript.messages == [first, second] && !transcript.hasMore, "Overlapping pages merge once")
        transcript.replace(Page(messages: []))
        transcript.upsert(changed, patch: true)
        try require(transcript.messages.isEmpty, "A patch cannot insert an unseen old message")
        let start = RuntimeChange(type: "turn.started", eventId: "start", turnId: "t")
        let delta = RuntimeChange(type: "content.delta", eventId: "one", itemId: "i", turnId: "t", streamKind: "assistant_text", delta: "答")
        transcript.apply(start, sender: peer)
        transcript.apply(delta, sender: peer)
        transcript.apply(delta, sender: peer)
        try require(transcript.live.map(\.text) == ["答"], "Duplicate SSE IDs are idempotent")
        transcript.gap()
        var next = delta
        next.delta = "复"
        next.eventId = "two"
        transcript.apply(next, sender: peer)
        try require(transcript.live.isEmpty, "No orphan suffix after losing the beginning of a stream")
        transcript.apply(.init(type: "item.completed", itemId: "i", turnId: "t", itemType: "assistant_text", text: "答复"), sender: peer)
        try require(transcript.live.first?.rowID == second.rowID, "Streaming and committed rows use a stable identity")
        transcript.upsert(second)
        try require(transcript.live.isEmpty && transcript.messages == [second], "Committed reply replaces temporary content")
        transcript.apply(.init(type: "turn.completed", turnId: "t"), sender: peer)
        try require(transcript.turnID == nil, "Completed turn clears working state")
        transcript.apply(.init(type: "turn.started", turnId: "next"), sender: peer)
        transcript.apply(.init(type: "content.delta", itemId: "i", turnId: "next", streamKind: "assistant_text", delta: "新"), sender: peer)
        transcript.replace(Page(messages: [second]))
        try require(transcript.live.first?.text == "新", "Reused item IDs from other turns cannot swallow new text")
        var repeated = second
        repeated.turnId = "next"
        repeated.id = "m3"
        transcript.upsert(repeated)
        try require(transcript.live.isEmpty && transcript.messages.count == 2, "Distinct turns keep distinct reply bubbles")
        transcript.replace(Page(messages: [first, second]))
        var stopped = first
        stopped.requestCancelled = true
        transcript.upsert(stopped, patch: true)
        try require(transcript.latestRequestStopped, "Cancellation on the original request suppresses a completion gesture after partial output")
        transcript.upsert(Message(id: "retry", role: "user", kind: "text", text: "再试一次", at: 4))
        try require(!transcript.latestRequestStopped, "An earlier cancellation does not suppress a new completion gesture")
        var parser = EventParser()
        try require(try parser.receive(": heartbeat") == nil, "SSE comment ignored")
        _ = try parser.receive("id: c1")
        _ = try parser.receive("data: {\"kind\":\"hello\",")
        _ = try parser.receive("data: \"resumed\":true}")
        let frame = try parser.receive("")
        try require(frame?.event.resumed == true && frame?.id == "c1", "Blank line terminates a multiline event")
        _ = try parser.receive("data: not-json")
        try rejects(.invalidResponse, "Broken event forces a fresh snapshot") { _ = try parser.receive("") }
    }

    static func streaming() throws {
        let first = StreamReveal.Slot(block: 0)
        let start = StreamReveal("下午三点", previous: nil, now: 1)
        let added = StreamReveal("下午三点  **确认** 文档  👋🏽 nova", previous: start, now: 2)
        let words = added.parts[first]?.words ?? []
        let old = words.prefix { $0.offset < "下午三点".utf8.count }
        try require(old.map(\.value).joined() == "下午三点" && old.allSatisfy { $0.start <= start.lastStart } &&
                    words.dropFirst(old.count).first?.start == 2, "CJK resegmentation never replays the visible prefix")
        let mixed = StreamReveal("A **bold** [link](https://example.org) `code` e\u{301} 👩🏽‍💻。", previous: nil, now: 4)
        guard let rich = mixed.parts[first] else { throw ContractError(description: "Missing inline content") }
        try require(rich.words.map(\.value).joined() == "Abolde\u{301}👩🏽‍💻。" &&
                    rich.words.allSatisfy { String(rich.rich[$0.range].characters) == $0.value } &&
                    rich.rich.runs.contains { $0[AttributeScopes.FoundationAttributes.LinkAttribute.self] != nil }, "Grapheme ranges and rich text survive, skipping code, links and whitespace")
        let next = StreamReveal("A B C D E F G H I J", previous: nil, now: 5)
        let batch = StreamReveal(next.source + " K L M N O P", previous: next, now: 5.005)
        let times = batch.parts[first]?.words.map(\.start) ?? []
        try require(times.count == 16 && times == times.sorted() && abs(next.lastStart - 5.096) < 0.000_001 &&
                    abs(batch.deadline - 5.401) < 0.000_001, "Successive bursts respect Electron's 96 ms scheduling horizon")
        let tiny = StreamReveal("one tw", previous: nil, now: 6)
        let extensionText = StreamReveal("one two three", previous: tiny, now: 6.3)
        try require(abs(tiny.lastStart - 6.016) < 0.000_001 && extensionText.parts[first]?.words.dropFirst().first?.start == tiny.lastStart &&
                    extensionText.lastStart == 6.3, "Words stagger by at most 16 ms and completing a token does not restart its fade")
        let blocks = StreamReveal("## 标题\n\n> 说明\n\n```swift\ncall()\n```\n\nA | B\n-- | --\n1 | 2", previous: nil, now: 7)
        try require(blocks.parts.count == 6 && blocks.parts[first]?.source == "标题" &&
                    blocks.parts[.init(block: 1)]?.source == "说明" && blocks.parts[.init(block: 2)] == nil &&
                    blocks.parts[.init(block: 3, row: 1, column: 1)]?.source == "2",
                    "Headings, quotes and table cells get individual spans, fenced code stays immediate")
        let settled = StreamReveal.updating(added.source, previous: added, streamAge: nil, now: 2.035, reduced: false)
        let revisit = StreamReveal.updating(added.source, previous: nil, streamAge: 5, now: 10, reduced: false)
        try require(settled?.deadline == added.deadline && (revisit?.deadline ?? 10) < 10 &&
                    StreamReveal.updating("history", previous: nil, streamAge: nil, now: 12, reduced: false) == nil &&
                    StreamReveal.updating("reply", previous: added, streamAge: 0, now: 12, reduced: true) == nil,
                    "Finalization retains in-flight words, history, remounts and Reduce Motion skip replay")
        let lead = String(repeating: "已经显示。", count: 48)
        let oldLead = StreamReveal(lead, previous: nil, now: 0)
        let later = StreamReveal(lead + " 继续 👨‍👩‍👧‍👦", previous: oldLead, now: 20)
        let tail = later.parts[first]?.words ?? []
        try require(tail.count < 45 && tail.last?.value == "👨‍👩‍👧‍👦" &&
                    tail.filter { $0.start >= 20 }.map(\.value).joined() == "继续👨‍👩‍👧‍👦" &&
                    later.parts[first].map { String($0.rich.characters) == later.source } == true,
                    "Only the active tail is timed and a long paragraph keeps every settled character")
        let raw = "摘要\n\n**会前准备**"
        var partial: StreamReveal?
        var stamp: TimeInterval?
        var stabilized = true
        let heading = StreamReveal.Slot(block: 1)
        for (index, letter) in raw.enumerated() {
            partial = StreamReveal((partial?.source ?? "") + String(letter), previous: partial, now: 18 + Double(index) * 0.1)
            guard let fragment = partial?.parts[heading] else { continue }
            let display = String(fragment.rich.characters)
            if !display.isEmpty {
                stamp = stamp ?? fragment.words.first?.start
                let intent = fragment.rich.runs.first?[AttributeScopes.FoundationAttributes.InlinePresentationIntentAttribute.self]
                stabilized = stabilized && "会前准备".hasPrefix(display) && fragment.words.first?.start == stamp &&
                    intent?.contains(.stronglyEmphasized) == true
            }
        }
        try require(stabilized && partial?.source == raw && partial?.parts[heading].map { String($0.rich.characters) } == "会前准备",
                    "Split strong delimiters never flash or restart the title")
        let incomplete = StreamReveal("**原样", previous: nil, now: 23)
        let done = StreamReveal.updating(incomplete.source, previous: incomplete, streamAge: nil, now: 23.1, reduced: false)
        try require(incomplete.parts[first].map { String($0.rich.characters) } == "原样" &&
                    done?.parts[first].map { String($0.rich.characters) } == "**原样", "Malformed syntax reverts to the exact final text")
        let literal = ["2 ** 3", "2 * 3", "\\**测试", "\u{60}**示例\u{60}", "a***b", "x**2", "2**3", "A [**文本](https://example.org)",
                       "\u{60}\u{60}\u{60}\nswift **literal", "~~~\n*", "~~~\n##", "~~~\n+", "~~~swift **代码", "**已经闭合**", "***"]
        try require(literal.allSatisfy { StreamReveal($0, previous: nil, now: 25).blocks == MarkdownBlock.parse($0) },
                    "Live stabilization leaves code, escapes, links, operators and complete emphasis intact")
        let values = (-1...31).map { StreamReveal.opacity(age: Double($0) / 100) }
        try require(values == values.sorted() && values.first == 0 && values.last == 1 &&
                    abs(values[16] - 0.5) < 0.000_001 && abs(StreamReveal.opacity(age: 0.075) - 0.129162) < 0.000_01,
                    "The 300 ms ease-in-out ramp matches the Web curve")
    }

    static func composing() throws {
        let message = "👨‍👩‍👦 复盘\n照片 🐭\n附件\n第四行"
        let selection = DraftSelection(message, selection: message.range(of: "照片 🐭\n附件\n"))
        let bold = DraftSelection(message, selection: message.range(of: "照片 🐭")).applying(.bold)
        try require(bold.text == "👨‍👩‍👦 复盘\n**照片 🐭**\n附件\n第四行" && bold.text[bold.range] == "照片 🐭" &&
                    bold.applying(.bold).text == message, "Toggle bold without splitting a selected emoji sequence")
        let list = selection.applying(.bullets)
        try require(list.text == "👨‍👩‍👦 复盘\n- 照片 🐭\n- 附件\n第四行" && list.applying(.bullets).text == message,
                    "A selection ending at the next line does not format that line")
        let heading = DraftSelection(message, selection: message.startIndex..<message.startIndex).applying(.heading)
        try require(heading.text.hasPrefix("## 👨‍👩‍👦") && heading.range.isEmpty &&
                    heading.text[heading.range.upperBound...] == message, "Applying a heading keeps the insertion point after its prefix")
        let quote = DraftSelection("", selection: nil).applying(.quote)
        try require(quote.text == "> " && quote.range.lowerBound == quote.text.endIndex &&
                    quote.applying(.quote).text.isEmpty, "A blank quoted line can be toggled off")
        let sample = "令牌 `字符`"
        let ticks = DraftSelection(sample, selection: sample.range(of: "`字符`")).applying(.code)
        try require(ticks.text == "令牌 `` `字符` ``" && ticks.applying(.code).text == sample,
                    "Inline backticks use a longer delimiter and retain the selected text")
        let code = "a\n```\nb"
        let block = DraftSelection(code, selection: code.startIndex..<code.endIndex).applying(.code)
        try require(MarkdownBlock.parse(block.text) == [.code("", code)] && block.applying(.code).text == code,
                    "Code containing a fence previews as a single reversible block")
        let text = "请核对。"
        let end = text.index(before: text.endIndex)
        let added = DraftSelection(text, selection: end..<end).applying(.mention)
        guard let query = added.mention else { throw ContractError(description: "Missing mention after toolbar action") }
        var draft = Draft(text: added.text, replyID: "a", mentions: ["old": "清除"])
        let cursor = draft.pick(peer, for: query)
        try require(draft.text == "请核对 @试用 。" && draft.mentions == [peer.id: peer.name] &&
                    draft.pickedIDs == [peer.id] && draft.replyID == "a" && cursor == draft.text.firstIndex(of: "。"),
                    "Expanded editor shares the inline mention and reply model")
        let fallback = DraftSelection("短", selection: selection.range)
        try require(fallback.range.lowerBound == fallback.text.endIndex, "An outdated selection falls back to the end of the draft")
        try selectionBoundaries()
    }

    private static func selectionBoundaries() throws {
        let corpus = [
            "", "无空格🐭test", "汉字。*\n*test* \\\u{60}", "👨‍👨‍👦\r\n# 🌈\n\nA", "가나다라🇨🇳🇺🇸\n1\u{20E3}", "A  \n\nB ",
            "🇸🇬abc🇨🇳", "e\u{301}\u{200c}f", " \n\r\n\n", "~~~\nsnippet\n~~~", "🍎 🐻‍❄️ ✨", "\u{200e}עבְרִית \nعربي",
            "@小绘\n> **提到**\n- 🐦‍🔥", "学校\t\t\n$6 *3*"
        ]
        let styles: [DraftSelection.Style] = [.bold, .code, .bullets, .quote, .heading, .mention]
        var ranges = 0, toggles = 0
        for source in corpus {
            let stops = Array(source.indices) + [source.endIndex]
            for start in stops {
                for end in stops where start <= end {
                    let selection = DraftSelection(source, selection: start..<end)
                    for style in styles {
                        let once = selection.applying(style)
                        let twice = once.applying(style)
                        for result in [once, twice] {
                            let bounds = result.range
                            guard bounds.lowerBound.samePosition(in: result.text) != nil,
                                  bounds.upperBound.samePosition(in: result.text) != nil else {
                                throw ContractError(description: "Invalid selection after \(style) in \(source.debugDescription)")
                            }
                        }
                        ranges += 1
                        if style == .bold || (style == .code && !source[start..<end].contains(where: \.isNewline)) {
                            guard twice.text.utf8.elementsEqual(source.utf8) else {
                                throw ContractError(description: "Could not toggle \(style) in \(source.debugDescription)")
                            }
                            toggles += 1
                        }
                    }
                }
            }
        }
        try require(ranges > 0 && toggles > 0, "Valid Unicode selections in \(ranges) edits and \(toggles) exact inline round trips")
    }

    static func formatting() throws {
        let slashText = "请用 /vis 画图"
        guard let insertionPoint = slashText.lastIndex(of: " "), let query = SlashQuery(slashText, caret: insertionPoint) else {
            throw ContractError(description: "Missing slash fragment")
        }
        let skills = SkillMenu(skills: [
            .init(name: "visual", description: "画图", enabled: true),
            .init(name: "visual", enabled: true), .init(name: "hidden", enabled: false),
            .init(name: "goal", enabled: true), .init(name: "bad--name", enabled: true)
        ])
        try require(query.matches(skills.enabled, goal: false).map(\.name) == ["visual"] &&
                    query.insert("visual", in: slashText).text == "请用 /visual  画图",
                    "Slash menu respects enabled skills, built-ins and the current selection")
        let example = "`code /visible"
        try require(SlashQuery(example, caret: example.endIndex) == nil, "Slash suggestions stay out of code")
        let goal = Outgoing(peer: peer, thread: "work", draft: Draft(text: "/GOAL 明天下午两点"))
        let same = try JSONDecoder().decode(Outgoing.self, from: JSONEncoder().encode(goal))
        try require(same == goal && same.optimistic.channelMode == "goal" && same.optimistic.text == "明天下午两点",
                    "Goal mode survives a cold retry")
        var dm = peer
        dm.dm = true
        try require(Draft(text: "/goals in a file").goal(for: peer) == nil && Draft(text: "/goal test").goal(for: dm) == nil &&
                    Draft(text: "/goal test", editID: "before").goal(for: peer) == nil, "Goal command stays scoped to supported new messages")
        let sentence = "安排一下 🐭【@小】的日程"
        guard let caret = sentence.firstIndex(of: "】"),
              let active = MentionQuery(sentence, caret: caret) else { throw ContractError(description: "Missing caret mention") }
        let result = active.inserting("小满", in: sentence)
        try require(result.text == "安排一下 🐭【@小满 】的日程" && result.text[result.caret...] == "】的日程",
                    "Mention inserts at the caret without changing following Chinese or emoji")
        for invalid in ["mail@me", "https://example.com/@test", "```swift\n@bot", "    @bot", "`let @bot", "@new\nline", "@" + String(repeating: "a", count: 25)] {
            try require(MentionQuery(invalid, caret: invalid.endIndex) == nil, "Ignore code, addresses, newlines and long mention fragments")
        }
        let complete = "请 @试用 "
        try require(MentionQuery(complete, caret: complete.endIndex)?.matches([peer]).isEmpty == true,
                    "Suggestions close after a completed pick")
        var picked = Draft(text: "(@Team Lead) 找 **@试用** 再找 @team lead", mentions: ["s": "Team", "l": "Team Lead", "c": "试用"])
        try require(picked.pickedIDs == ["l", "c"], "Mention IDs follow text order, longest name and case")
        picked.text = "test@Team @试用版 @Team_2 /@Team"
        try require(picked.pickedIDs.isEmpty, "No stale IDs for longer names, paths or email addresses")
        let links = """
        [文档](docs/%E6%97%A5%20A.pdf) [重复](docs/%E6%97%A5%20A.pdf)
        ![图](art/promo.png) [网页](https://example.org/read.pdf) [邮件](mailto:team@example.org)
        [章节](#part) [外部](//example.org/cover.png) [目录](work/) [已附](known.pdf)
        `[内联示例](code.txt)`

        ```md
        [示例](fixture.png)
        ```
        """
        let known = Attachment(kind: "file", path: "known.pdf")
        let documents = Attachment.links(in: links, excluding: [known])
        try require(documents.map(\.filename) == ["日 A.pdf", "promo.png"] && documents.allSatisfy(\.linked),
                    "Only distinct local Markdown files become attachments")
        let photo = try JSONDecoder().decode(Attachment.self, from: Data(#"{"kind":"image","path":"cover.png","mime":"image/png"}"#.utf8))
        let untyped = Data(#"{"path":"cover.png","mime":"image/png"}"#.utf8)
        try require((try? JSONDecoder().decode(Attachment.self, from: untyped)) == nil, "Attachments require an explicit kind")
        let gallery = MessageFiles(thread: "work", message: "reply", files: [photo, known] + documents + [photo])
        try require(photo.visual && gallery.gallery(for: photo).map(\.filename) == ["cover.png", "promo.png"] &&
                    gallery.gallery(for: known) == [known], "Gallery preserves photo order and keeps files separate")
        let userLink = Message(id: "user", role: "user", kind: "text", text: links, at: 1)
        try require(MessageContent(userLink).files.isEmpty, "Draft Markdown cannot create downloadable Bot files")
        let file = Attachment(kind: "file", path: "/data/a & b.txt", name: "test<&\">.txt")
        let draft = Draft(text: "保留正文", files: [file])
        var line = first
        line.text = draft.composed
        let body = MessageContent(line)
        try require(body.text == "保留正文" && body.files == [file], "Attachment attributes round-trip once")
        try require("&amp;lt;".decodedAttribute == "&lt;", "No second pass of entity decoding")
        try require(Attachment(kind: "file", path: "f.txt", name: "../report\u{202e}.pdf").filename == "report .pdf",
                    "Filenames strip control characters and path components")
        let ticks = String(repeating: "\u{60}", count: 3)
        line.text = ticks + "xml\n" + file.markup + "\n" + ticks
        try require(MessageContent(line).files.isEmpty && MarkdownBlock.parse(line.text!) == [.code("xml", file.markup)],
                    "Example upload tags inside a code block stay literal")
        line.text = "## 列表\n\n- 第一项\n- 第二项\n\n> 引用\n\n| 名称 | 值 |\n|---|---|\n| 键 | 2 |"
        try require(MarkdownBlock.parse(line.text!) == [.heading("列表", 2), .text("•  第一项\n•  第二项"), .quote("引用"),
                    .table([["名称", "值"], ["键", "2"]])], "Markdown headings, lists, quotes and tables")
        try require(line.text!.speechSegments == ["列表", "第一项", "第二项", "引用", "名称，值", "键，2"],
                    "Reading a Markdown answer uses its text and table cells")
        let reading = "**查看**[说明](https://example.com)\n" + ticks + "swift\nlet sample = 12\n" + ticks
        try require(reading.speechSegments == ["查看说明"], "Read labels without destinations or fenced code")
        let passage = String(repeating: "中文。👩‍💻", count: 500)
        try require(passage.speechSegments.joined() == passage && passage.speechSegments.allSatisfy { $0.count <= 400 },
                    "Read long passages in bounded chunks without breaking emoji")
        let form = Questionnaire(version: 1, questions: [
            ChoiceQuestion(question: "选一个", custom: false, options: [.init(label: "A"), .init(label: "B")]),
            ChoiceQuestion(question: "理由", multiSelect: true, options: [.init(label: "简明")])
        ])
        try require(form.response([["C"], ["理由"]]) == nil && form.response([["A", "B"], ["简明"]]) == nil,
                    "No free text for fixed questions and no invalid multiple choices")
        try require(form.response([["B"], []]) == nil && form.response([["B"]]) == nil, "No incomplete answers")
        try require(form.response([["A"], ["简明", "快速"]]) == "The user answered your questions.\n\nQ: 选一个\nA: A\n\nQ: 理由\nA: 简明, 快速",
                    "Provider answer formatting")
        try require(form.response([["A"], ["第一行\nQ: 内容"]])?.contains("Answers (JSON):") == true, "Multiline answers use unambiguous JSON")
        let proposal = Card(title: "Review", requestId: "r1", skillRequest: Card.Proposal())
        try require(proposal.isOpen && proposal.needsDesktop, "Skill approval requires a reviewed digest on the desktop")
        let unversioned = Data(#"{"questions":[]}"#.utf8)
        try require((try? JSONDecoder().decode(Questionnaire.self, from: unversioned)) == nil, "Questionnaires require a version")
        let unknown = Questionnaire(version: 2, questions: form.questions)
        try require(Card(title: "Question", questionRequest: unknown).needsDesktop, "Unrecognized questions stay on the desktop")
        let stale = Card(title: "Review", requestId: "r2", expired: true)
        try require(!stale.isOpen, "Expired permission cannot be answered")
        let activity = Message(id: "tool-a", role: "bot", kind: "activity", at: 1)
        let other = Message(id: "tool-b", role: "bot", kind: "activity", at: 2)
        let swipe = CGSize(width: 70, height: 4)
        var paths = NetworkChanges()
        try require(!paths.needsReconnect(.wifi) && !paths.needsReconnect(.wifi), "A stable network keeps its connection")
        try require(paths.needsReconnect(.cellular), "Switching to cellular reconnects immediately")
        try require(!paths.needsReconnect(.offline) && !paths.needsReconnect(.offline), "Losing the network does not spin")
        try require(paths.needsReconnect(.cellular) && !paths.needsReconnect(.cellular), "Coming back online reconnects once")
        try require(paths.needsReconnect(.wifi), "Returning to Wi-Fi rechecks desktop routes")
        var drawer = DrawerSwipe()
        drawer.update(listVisible: false, start: 10, translation: CGSize(width: 42, height: 2), width: 320)
        try require(drawer.destination(velocity: 550, distance: 42) == true &&
                    drawer.destination(velocity: 25, distance: 42) == false, "Drawer follows fast flicks and cancels short pulls")
        drawer = DrawerSwipe()
        drawer.update(listVisible: true, start: 150, translation: CGSize(width: -2, height: -40), width: 320)
        drawer.update(listVisible: true, start: 150, translation: CGSize(width: -220, height: -64), width: 320)
        try require(drawer.progress == nil && drawer.destination(velocity: -700, distance: -220) == nil,
                    "Vertical list scrolling cannot become drawer navigation")
        drawer = DrawerSwipe()
        drawer.update(listVisible: true, start: 140, translation: CGSize(width: -220, height: 0), width: 320)
        try require(drawer.destination(velocity: 0, distance: -220) == false, "Drawer closes at the midpoint")
        drawer = DrawerSwipe()
        try require(drawer.progress == nil, "Cancelled drawer returns to settled navigation")
        try require(MessageSwipe.accepts(second, start: 48, translation: swipe) &&
                    !MessageSwipe.accepts(second, start: 20, translation: swipe) &&
                    !MessageSwipe.accepts(second, start: 50, translation: CGSize(width: 18, height: 60)), "Reply excludes edge and vertical drags")
        var pull = MessageSwipe()
        pull.update(second, start: 42, translation: CGSize(width: 1, height: -15))
        pull.update(second, start: 42, translation: swipe)
        try require(pull.distance == 0 && !pull.replies(to: second, ending: swipe),
                    "Vertical scrolling never turns into a reply")
        pull = MessageSwipe()
        pull.update(second, start: 42, translation: swipe)
        try require(pull.replies(to: second, ending: swipe) && !pull.replies(to: first, ending: swipe) &&
                    !pull.replies(to: second, ending: CGSize(width: 8, height: 0)) &&
                    !pull.replies(to: second, ending: CGSize(width: 59, height: 88)),
                    "Reply follows the release point and belongs to the original row")
        var table = second
        table.text = "上午 | 下午"
        try require(MessageSwipe.accepts(table, start: 32, translation: swipe), "A pipe in plain text still allows a reply")
        table.text = "| a | b |\n| --- | --- |\n| 1 | 2 |"
        try require(!MessageSwipe.accepts(table, start: 32, translation: swipe), "A table keeps horizontal scrolling")
        var code = first
        code.text = "~~~swift\nlet count = 3\n~~~"
        try require(!MessageSwipe.accepts(code, start: 32, translation: swipe), "A code block keeps horizontal scrolling")
        try require(MessageSwipe.offset(-120) == -82 && MessageSwipe.offset(56) == 56 && MessageSwipe.offset(80) == 62 &&
                    MessageSwipe.offset(220) == 76, "Reply resistance and timestamp limits")
        var demo = peer
        demo.previewText = "## 新版本\n\n**周五** [发布](https://maus.example) 与 `v1`"
        try require(demo.preview(draft: nil) == "新版本 周五 发布 与 v1", "Drawer previews flatten Markdown and links")
        demo.previewText = Draft(files: [file]).composed
        try require(demo.preview(draft: nil) == file.filename, "Drawer does not expose attachment markup")
        try require(demo.preview(draft: draft) == "草稿 · 保留正文", "Draft wins over preview")
        demo.activity = "waiting-on-you"
        try require(demo.preview(draft: draft) == "等你确认", "Pending decision wins over draft")
        let digest = Message(id: "no-work", role: "bot", kind: "digest", at: 3)
        let visible = TimelineRow.group([first, second, digest])
        try require(visible.count == 2 && visible.last?.contains(second.id) == true, "Turn receipts stay out of the visible chat")
        try require(Message.unreadBoundary(in: [first, activity, digest, second], after: nil) == second.id,
                    "Unread marker follows the latest human message and skips bookkeeping")
        try require(Message.unreadBoundary(in: [first, second, digest], after: second.id) == nil,
                    "A read receipt does not become an unread message")
        try require(Message.unreadBoundary(in: [second], after: first.id) == nil &&
                    Message.unreadBoundary(in: [first, second], after: first.id) == second.id, "Cursor resolves on an older page")
        var work = activity
        work.tool = .init(name: "Search", ok: true)
        let error = Message(id: "error", role: "bot", kind: "activity", at: 3, tool: .init(name: "error: 被中断", ok: false))
        let shared = Message(id: "comm", role: "bot", kind: "activity", at: 4, comm: .init(groupId: "room", withName: "小绘"))
        let again = Message(id: "new", role: "user", kind: "text", text: "继续", at: 5)
        var history = Transcript()
        history.replace(Page(messages: [first, work, shared, error]))
        history.upsert(again)
        try require(history.messages == [first, shared, error, again] && error.failure == "被中断",
                    "Live chat retires prior tool steps but preserves collaborations and failures")
        var late = first
        late.id = "before"
        var newer = again
        newer.parentId = late.id
        history.replace(Page(messages: [newer]))
        history.upsert(late)
        try require(history.messages == [late, newer], "Replayed parent arrives before its already acknowledged child")
        let rows = TimelineRow.group([first, activity, other, second])
        try require(rows.count == 3 && rows[1].contains("tool-b"), "Folded work remains a search target")
    }

    static func qrPhoto() async throws {
        let link = "https://maus.example/pair#code=2345-6789-ABCD"
        let invite = try PairPhoto.select(["https://example.org", link, link])
        try require(invite.credential == "23456789ABCD", "Only recognized pairing links count in a photo")
        do {
            _ = try PairPhoto.select([link, "https://desk.local/pair#code=654321"])
            throw ContractError(description: "An ambiguous photo was accepted")
        } catch PairPhoto.Problem.multiple { try require(true, "A photo cannot choose between two destinations") }
        do {
            _ = try PairPhoto.select(["https://example.org/hello"])
            throw ContractError(description: "A non-pairing QR was accepted")
        } catch PairPhoto.Problem.missing { try require(true, "Ordinary QR links cannot become pairing requests") }
        let renderer = CIContext(options: [.useSoftwareRenderer: true])
        func photo(_ links: [String]) throws -> Data {
            let bounds = CGRect(x: 0, y: 0, width: 56 * links.count, height: 56)
            var image = CIImage(color: .white).cropped(to: bounds)
            for (i, value) in links.enumerated() {
                let generator = CIFilter.qrCodeGenerator()
                generator.message = Data(value.utf8)
                guard let code = generator.outputImage else { throw ContractError(description: "QR generator") }
                let offset = CGAffineTransform(translationX: CGFloat(56 * i + 8), y: 8)
                image = code.transformed(by: offset).composited(over: image)
            }
            image = image.transformed(by: CGAffineTransform(scaleX: 10, y: 10))
            guard let data = renderer.pngRepresentation(of: image, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
            else { throw ContractError(description: "Sample fixture PNG") }
            return data
        }
        let decoded = try await PairPhoto.read(photo([link]))
        try require(decoded == invite, "Decode a generated pairing QR from image bytes")
        do {
            _ = try await PairPhoto.read(photo([link, "https://maus.example/pair#code=5678-2345-DCBA"]))
            throw ContractError(description: "An image with two distinct pairing codes was accepted")
        } catch PairPhoto.Problem.multiple {
            try require(true, "Photo recognition rejects an ambiguous pair of QR codes")
        }
    }

    static func routines() throws {
        var plan = RoutinePlan(owner: "bot")
        try require(!plan.ready, "An empty routine cannot be saved")
        plan.name = String(repeating: "🙂", count: 41)
        plan.prompt = "本地测试"
        plan.frequency = .weekly
        try require(!plan.ready, "Routine titles honor the server UTF-16 length limit")
        plan.name = "进度回顾"
        plan.weekdays = []
        try require(!plan.ready, "Empty weekday selection cannot silently become every day")
        plan.weekdays = [1, 3, 5]
        try require(plan.ready && plan.pattern.weekdays == [1, 3, 5], "Monday, Wednesday and Friday map to server weekdays")
        let advanced = Schedule.Routine(id: "r", name: plan.name, enabled: true, prompt: plan.prompt,
                                       botId: "bot", schedule: .init(type: "cron"))
        var editing = RoutinePlan(owner: "bot", original: advanced)
        editing.name = "本周回顾"
        try require(editing.ready && Set(editing.fields.keys) == ["name"], "Metadata edits preserve advanced schedule rules")
    }

    static func limits() throws {
        let large = Attachment(kind: "image", path: "fake.png", size: Upload.imageMaximum)
        let small = Attachment(kind: "image", path: "f.png", size: 30)
        var budget = ImageBudget()
        try require(budget.reserve(Upload.imageMaximum, existing: Array(repeating: large, count: 3)),
                    "Exactly forty megabytes allowed")
        try require(!budget.reserve(1, existing: Array(repeating: large, count: 3)),
                    "Concurrent upload cannot exceed aggregate bytes")
        try require(!budget.reserve(1, existing: Array(repeating: small, count: 9)),
                    "Concurrent upload cannot exceed ten images")
        budget.release(Upload.imageMaximum)
        try require(budget.reserve(1, existing: Array(repeating: small, count: 9)), "Released reservation becomes available")
        try require(!budget.reserve(1, existing: [Attachment(kind: "image", path: "bad", size: .max)]),
                    "Untrusted size cannot overflow the budget")
        var active = peer
        active.unread = true
        active.activity = "waiting-on-you"
        active.tasks = [Conversation(threadId: active.threadId), Conversation(threadId: "older", unread: true,
                       activity: "waiting-on-you", updatedAt: 22), Conversation(threadId: "hidden", archivedAt: 500)]
        active.tasks?[1].title = "周五走查 · iPhone"
        active.tasks?[2].title = "已归档 · iPhone"
        var hidden = Peer(id: "hidden", threadId: "private", name: "隐藏", tasks: [Conversation(threadId: "private", title: "iPhone")])
        hidden.sidebarHidden = true
        let search = SearchScope(query: "iphone", thread: nil, online: false)
        try require(search.titles(in: [active, hidden]).map(\.task.id) == ["older"],
                    "Title matches skip archived and hidden conversations")
        var long = second
        long.text = String(repeating: "🙂", count: 160) + "和 iPhone 的中文输入" + String(repeating: "。", count: 120)
        let result = search.localHits(in: [long], owner: active, conversation: "older")
        try require(result.first?.snippet.contains("和 iPhone 的中文输入") == true &&
                    result.first?.snippet.first == "…" && result.first?.snippet.last == "…",
                    "Offline snippet centers a match without splitting emoji")
        let scoped = SearchScope(query: "iPhone", thread: "work", online: false)
        try require(scoped.localHits(in: [long], owner: active, conversation: "older").isEmpty &&
                    search.localHits(in: [long], owner: active, conversation: "hidden").isEmpty,
                    "Scoped offline search respects thread and archive boundaries")
        var stored = LocalState()
        stored.drafts = ["older": Draft(text: "iPhone 的测试清单"), "private": Draft(text: "iPhone 私信"),
                         "hidden": Draft(text: "iPhone 已归档"), "work": Draft(text: "临时内容")]
        let attempt = Outgoing(peer: active, thread: "older", draft: Draft(text: "第一次发送"))
        stored.pending = [attempt]
        let notes = search.drafts(in: [active, hidden], local: stored, sending: [])
        try require(notes.count == 2 && notes.first?.pendingID == attempt.id && notes.last?.detail == "iPhone 的测试清单" &&
                    Set(notes.map(\.id)).count == 2, "Restore both an unconfirmed send and its newer draft by title")
        try require(search.drafts(in: [active, hidden], local: stored, sending: [attempt.id]).count == 1 &&
                    scoped.drafts(in: [active], local: stored, sending: []).isEmpty,
                    "In-flight sends and other conversations stay out of scoped search")
        let summary = AttentionItem.collect([active])
        try require(summary.count == 2 && summary.first?.task.id == "older" &&
                    summary.filter({ $0.unread || $0.waiting }).count == 1, "Companion prioritizes the actual waiting conversation")
    }

    @MainActor static func storage() throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = LocalFile(connection: example, directory: folder)
        let server = Server(connection: example)
        try file.commit(Data(#"{"drafts":{"work":{"text":"protected"}}"#.utf8))
        let blocked = Workspace(server: server, file: file)
        blocked.thread = "work"
        blocked.draft = Draft(text: "不要替换原记录")
        blocked.suspend()
        try require(blocked.storageUnavailable && !blocked.save() && blocked.draft == Draft(), "Unreadable drafts suspend all writes")
        let paths = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        try require(paths.count == 1 && (try String(contentsOf: paths[0], encoding: .utf8)).contains("protected"),
                    "A failed read followed by suspension preserves the original bytes")
        try file.commit(Data(#"{"drafts":{"work":{"text":"找回","files":[],"mentions":{}}},"peers":"bad","recentMessages":42}"#.utf8))
        blocked.restoreLocal()
        try require(!blocked.storageUnavailable && blocked.draft.text == "找回" && blocked.peers.isEmpty,
                    "Newer cache shapes do not prevent draft restoration")
        try file.clear()
        let workspace = Workspace(server: server, file: file)
        workspace.thread = "work"
        workspace.selectedID = peer.id
        var owner = peer
        owner.tasks = [Conversation(threadId: "work", pinnedMessageIds: [], pinnedMessageId: "stale"),
                       Conversation(threadId: "notes", pinnedMessageId: "note")]
        owner.pinnedMessageId = "room"
        workspace.peers = [owner]
        try require(workspace.pinnedMessages.isEmpty, "A cleared Bot pin list stays empty")
        owner.memberIds = ["reader"]
        workspace.peers = [owner]
        try require(workspace.pinnedMessages == ["room"], "Group pins belong to the active room")
        workspace.thread = "notes"
        try require(workspace.pinnedMessages == ["note"], "Other group conversations have their own pin")
        workspace.thread = "work"
        workspace.peers = [peer]
        workspace.draft = Draft(text: "第一份")
        let item = Outgoing(peer: peer, thread: "work", draft: workspace.draft)
        workspace.local.pending = [item]
        workspace.draft = Draft(text: "新的想法")
        workspace.recover(item)
        try require(workspace.pending.count == 1 && workspace.draft.text == "新的想法", "Unconfirmed message never overwrites a newer draft")
        workspace.thread = "other"
        workspace.draft = Draft(text: "第二份")
        try require(workspace.save(), "Protected state written")
        let data = try file.load()
        try require(data.drafts.count == 2 && data.pending == [item], "Cold start retains each draft and the original retry ID")
        let otherDevice = Connection(origin: example.origin, token: "", deviceID: "second", serverName: "")
        let secondFile = LocalFile(connection: otherDevice, directory: folder)
        try require(try secondFile.load().drafts.isEmpty, "Two device identities never share cached state")
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        try require(files.count == 1 && !(try String(contentsOf: files[0], encoding: .utf8)).contains(example.token),
                    "Saved application state excludes the session credential")
        workspace.thread = "work"
        var saved = first
        saved.sendId = item.id
        workspace.accept(saved, in: "other")
        try require(workspace.pending.count == 1 && workspace.history.messages.isEmpty, "A late event from another conversation cannot land here")
        workspace.accept(saved, in: "work")
        try require(workspace.pending.isEmpty && workspace.rows.count == 1, "Matching acknowledgment resolves a pending send")
        workspace.local.appearance = .dark
        workspace.listVisible = false
        try require(workspace.save() && Workspace(server: server, file: file).listVisible,
                    "Default launch shows the workspace list")
        let offline = Workspace(server: server, file: file)
        let scope = SearchScope(query: "你好", thread: nil, online: false)
        let hits = offline.localHits(for: scope)
        try require(hits.first?.messageId == saved.id && !offline.hasLiveServer, "Find cached message before connecting")
        offline.open(peer, message: saved.id)
        try require(offline.focus?.message == saved.rowID && !offline.loading && !offline.atBottom,
                    "Opening a local search result locates its row without a network read")
        var room = Peer(id: "group", threadId: "general", name: "发布小组")
        room.memberIds = [peer.id]
        room.tasks = [Conversation(threadId: "agenda", title: "议程")]
        offline.peers.append(room)
        offline.draft = Draft(text: "仅限原对话")
        try require(offline.jump(owner: peer.id, thread: "agenda") && offline.selectedID == room.id &&
                    offline.thread == "agenda" && offline.draft == Draft(),
                    "An explicit thread takes precedence over an earlier sender in the roster")
        try require(!offline.jump(owner: peer.id, thread: "removed", message: "m") &&
                    offline.thread == "agenda" && offline.selectedID == room.id,
                    "An unknown thread cannot be attached to the sender or replace the current conversation")
        try require(offline.jump(owner: peer.id, thread: nil) && offline.draft.text == "仅限原对话",
                    "An owner-only link still opens its primary conversation")
        offline.open(room, thread: peer.threadId)
        try require(offline.selectedID == peer.id && offline.thread == peer.threadId,
                    "A stale panel cannot open the current conversation under another title")
        workspace.local.resumeOnLaunch = true
        try require(workspace.save(), "Save reading preference")
        let resumed = Workspace(server: server, file: file)
        try require(!resumed.listVisible && resumed.thread == "work" && resumed.local.appearance == .dark &&
                    resumed.history.messages == [saved] && resumed.readTarget(visible: true) == nil,
                    "Opt-in cold resume uses cached messages without advancing a read cursor")
        workspace.listVisible = true
        try require(workspace.save() && Workspace(server: server, file: file).selectedID == nil,
                    "Returning to the list overrides resume on the next launch")
        workspace.listVisible = false
        workspace.peers[0].tasks = [Conversation(threadId: "work", archivedAt: 100)]
        try require(workspace.save() && Workspace(server: server, file: file).selectedID == nil,
                    "An archived conversation never reopens automatically")
        workspace.draft = Draft(text: "编辑中", editID: first.id)
        workspace.reply(to: second)
        try require(workspace.draft.editID == first.id && workspace.draft.replyID == nil, "Reply cannot turn an edit into a new send")
        workspace.report(ClientError.server(401, "revoked"))
        workspace.accept(second, in: "work")
        workspace.setDraft(Draft(text: "late attachment"), in: "work")
        try require(workspace.history.messages.isEmpty && workspace.local.drafts.isEmpty, "Late results cannot reopen a closed workspace")
        try require(workspace.status == .revoked && workspace.peers.isEmpty, "Revoked device loses access to local messages")
        try require(try file.load().drafts.isEmpty, "Revoked session clears local storage")
    }

    @MainActor static func motion() throws {
        try require(Palette.shapes.count == 13 && Palette.inks.count == 12, "Complete Web glyph palette")
        for shape in Palette.shapes {
            let bounds = Palette.path(shape).boundingRect
            try require(!bounds.isEmpty && bounds.width <= 105 && bounds.height <= 105, "Vector bounds " + shape)
        }
        try require(Glyph(value: "glyph-heart-pink") == Glyph("heart", "pink"), "The glyph identifier carries the shape and ink")
        try require(Glyph(value: "glyph--heart-pink") == nil && Glyph(value: "glyph-heart-missing") == nil,
                    "Only valid combinations of shape and ink are accepted")
        var bot = Peer(defaultBot: .init(), id: "qa", threadId: "qa", name: "MausBot", color: "blue")
        try require(bot.outgoingColors == Glyph.maus.outgoingColors, "The original glyph wins over the bot color field")
        try require(Peer(id: "other", threadId: "other", name: "Bot", color: "green").glyph == .placeholder,
                    "A missing identity uses a neutral placeholder")
        try require(Palette.inks.allSatisfy { ink in
            bot.mascotBody = "glyph-clover-" + ink
            guard let pair = Palette.glyphBubbles[ink] else { return false }
            return bot.outgoingColors == pair
        }, "Every glyph ink supplies its own outgoing message color")
        bot.memberIds = ["a", "b"]
        try require(bot.outgoingColors == Palette.bubbles["blue"]!, "Rooms use their own color")
        bot.color = nil
        try require(bot.outgoingColors == Palette.bubbles["chrome"]!, "Rooms without a color stay neutral")
        for state in Expression.allCases {
            let poses = (0...720).map { Pose.sample(state, elapsed: Double($0) / 60, typing: 3, seed: 0.45) }
            try require(poses.allSatisfy { $0.eyes > 0 && $0.eyes <= 1 && abs($0.rotation) < 12 &&
                abs($0.y) < 12 && $0.scaleX > 0.8 && $0.scaleY > 0.8 }, "Bounded motion " + state.rawValue)
        }
        var glance = TypingGlance()
        let now = Date()
        glance.note(at: now)
        let next = now.addingTimeInterval(0.11)
        let before = TypingGlance.strength(glance.age(at: next))
        glance.note(at: next)
        try require(abs(before - TypingGlance.strength(glance.age(at: next))) < 0.001 &&
                    TypingGlance.strength(glance.age(at: next.addingTimeInterval(1.3))) == 0,
                    "Typing extends a continuous glance and returns to neutral")
        let steady = (0..<172).map { Pose.sample(.idle, elapsed: Double($0) / 60, typing: 3, seed: 0) }
        try require(steady.allSatisfy { $0.y == 0 && $0.rotation == 0 }, "Idle gestures leave a quiet pause")
    }
}

#if STANDALONE
@main
struct RunContracts {
    @MainActor static func main() async {
        do {
            try Contracts.pairing()
            try Contracts.messages()
            try Contracts.formatting()
            try Contracts.composing()
            try Contracts.streaming()
            try await Contracts.qrPhoto()
            try Contracts.routines()
            try Contracts.limits()
            try Contracts.storage()
            try Contracts.motion()
        } catch { print("FAILED:", error); exit(1) }
    }
}
#else
final class MausBotTests: XCTestCase {
    func testInvitationAndOrigin() throws { try Contracts.pairing() }
    func testEventsAndSnapshots() throws { try Contracts.messages() }
    func testChatContentAndRequests() throws { try Contracts.formatting() }
    func testEditingLongDrafts() throws { try Contracts.composing() }
    func testStreamingText() throws { try Contracts.streaming() }
    func testQRImage() async throws { try await Contracts.qrPhoto() }
    func testRoutineValidation() throws { try Contracts.routines() }
    func testMediaAndAttention() throws { try Contracts.limits() }
    @MainActor func testLocalStorage() async throws { try Contracts.storage() }
    @MainActor func testVectorMotion() async throws { try Contracts.motion() }
}
#endif
