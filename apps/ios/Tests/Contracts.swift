import CryptoKit
import Foundation
import Network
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
        let started = transcript.observedTurnStart
        transcript.apply(.init(type: "turn.started", turnId: "t"), sender: peer)
        try require(started != nil && transcript.observedTurnStart == started, "A repeated start does not reset elapsed time")
        transcript.apply(delta, sender: peer)
        transcript.apply(delta, sender: peer)
        try require(transcript.live.map(\.text) == ["答"], "Duplicate SSE IDs are idempotent")
        transcript.gap()
        try require(transcript.observedTurnStart == nil, "A gap clears the elapsed time of a previous turn")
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
        let clipped = #"{"id":"cut","kind":"digest","role":"bot","at":1,"text":"摘要\ud83d"}"#
        let intact = #"{"id":"ok","kind":"text","role":"bot","at":2,"text":"\uD83D\uDCF1 \\ud83d \uDC00 \uD800\uD83D\uDCF1"}"#
        let pageData = Data(#"{"messages":[\#(clipped),\#(intact)],"hasMore":true}"#.utf8)
        let repaired = try WireJSON.decode(Page.self, from: pageData)
        try require(repaired.messages.map(\.text) == ["摘要�", #"📱 \ud83d � �📱"#] && repaired.hasMore == true,
                    "Repair only isolated surrogates without losing history or changing literal escapes")
        try require((try? WireJSON.decode(String.self, from: Data(#""\ud83d\uZZZZ""#.utf8))) == nil,
                    "Reject malformed JSON even beside an isolated surrogate")
        var parser = EventParser()
        _ = try parser.receive(#"data: {"kind":"message","message":\#(clipped)}"#)
        try require(try parser.receive("")?.event.message?.text == "摘要�", "Repair old truncated SSE text")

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
        let cjk = StreamReveal.Fragment.parse("**检查完成。 ** 已同步。**明天复核！**下周[查看](https://example.org)。")
        try require(String(cjk.characters) == "检查完成。 已同步。明天复核！下周查看。" &&
                    cjk.runs.filter { $0.inlinePresentationIntent == .stronglyEmphasized }.count == 2 &&
                    cjk.runs.contains { $0.link?.host == "example.org" },
                    "CJK sentences with a stray space or no gap keep strong emphasis and links")
        let literalCJK = StreamReveal.Fragment.parse("`**字形。**示例` [**链接。**不变](https://example.org)")
        try require(String(literalCJK.characters) == "**字形。**示例 **链接。**不变" &&
                    String(StreamReveal.Fragment.parse("\\*\\*示例。**不加粗").characters) == "**示例。**不加粗",
                    "Escaped delimiters, code and links keep literal stars")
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
        let playback = StreamReveal.Playback()
        let origin = playback.frame("正在", streamAge: 0, now: 10, reduced: false)
        let again = playback.frame("正在", streamAge: 0.01, now: 10.01, reduced: false)
        let latest = playback.frame("正在核对", streamAge: 0.02, now: 10.02, reduced: false)
        let last = playback.frame("正在核对", streamAge: nil, now: 10.03, reduced: false)
        try require(origin?.deadline == again?.deadline && origin != nil &&
                    (latest?.deadline ?? 0) > (origin?.deadline ?? 0) && last?.deadline == latest?.deadline,
                    "Repeated layouts do not restart fades and finalization preserves the latest arrivals")
        playback.discardFinished(at: 11)
        try require(playback.frame("正在核对", streamAge: nil, now: 11, reduced: false) == nil,
                    "A settled transcript releases the animation state")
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

    static func contextUsage() throws {
        let report = ContextReport.Breakdown(tokens: 795, window: 1000, categories: [
            .init(id: "system_tools", kind: "used", tokens: 71),
            .init(id: "mcp_instructions", kind: "used", tokens: 4),
            .init(id: "messages", kind: "used", tokens: 700),
            .init(id: "unreported", kind: "used", tokens: 20),
            .init(id: "autocompact_buffer", kind: "buffer", tokens: 100),
            .init(id: "free_space", kind: "free", tokens: 105)
        ], messages: .init(toolCalls: 120, toolResults: 380))
        try require(report.reading?.percent == 80 && report.rows.map(\.tokens) == [75, 500, 200, 20, 100, 105],
                    "Web context buckets count calls once, including reserved space and unknown categories")
        let reset = Message(id: "fresh", role: "system", kind: "compaction", at: 1, compaction: .init(fresh: true))
        let next = Message(id: "request", role: "user", kind: "text", at: 2)
        let answer = Message(id: "answer", role: "bot", kind: "text", at: 3)
        let fresh = ContextMoment(thread: "p", messages: [reset], busy: false)
        let active = ContextMoment(thread: "p", messages: [reset, next, answer], busy: true)
        let finished = ContextMoment(thread: "p", messages: [reset, next, answer], busy: false)
        try require(fresh.withheld && !fresh.canReset && active.withheld && !active.canCompact &&
                    !finished.withheld && finished.canCompact && finished.canReset, "After a fresh start wait for the next complete turn")
    }

    @MainActor static func turnCompletion() throws {
        let model = Workspace(server: Server(connection: example), file: nil)
        var bot = peer
        bot.busy = true
        bot.tasks = [Conversation(threadId: "work", title: "主对话", busy: false),
                     Conversation(threadId: "meal", busy: true)]
        model.peers = [bot]
        model.open(bot)
        func receive(_ json: String) throws {
            model.consume(try JSONDecoder().decode(Event.self, from: Data(json.utf8)))
        }
        func runtime(_ event: String) throws { try receive(#"{"kind":"runtime","event":\#(event)}"#) }
        func block() -> WorkRun? {
            for row in model.rows { if case .work(let work) = row { return work } }
            return nil
        }
        let busy = #"{"kind":"bot","tasksPartial":true,"bot":{"id":"bot","threadId":"work","name":"试用","busy":true,"tasks":[{"threadId":"work","busy":true,"turnStartedAt":1000}]}}"#
        let idle = #"{"kind":"bot","tasksPartial":true,"bot":{"id":"bot","threadId":"work","name":"试用","busy":true,"tasks":[{"threadId":"work","busy":false}]}}"#
        let finish = #"{"type":"turn.completed","threadId":"work","turnId":"t","createdAt":"1970-01-01T00:00:05.000Z","ok":true}"#
        try require(!model.working && model.selected?.active == true, "A busy collaboration cannot keep the main chat working")
        let fetch = model.rosterOrder.begin()
        try receive(busy)
        try require(model.working && model.workStartedAt == 1000 && model.currentTask?.title == "主对话" &&
                    model.selected?.thread("meal")?.busy == true && !model.rosterOrder.commit(fetch),
                    "A partial activity push wins over an older fetch without replacing metadata or siblings")
        var step = Message(id: "tool", role: "bot", kind: "activity", at: 1100, turnId: "t", tool: .init(name: "核对"))
        model.history.replace(Page(messages: [first, step]))
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"t","createdAt":"1970-01-01T00:00:01Z"}"#)
        try runtime(#"{"type":"content.delta","threadId":"work","turnId":"t","itemId":"i","streamKind":"assistant_text","delta":"答复"}"#)
        try runtime(#"{"type":"turn.completed","threadId":"meal","turnId":"t","ok":true}"#)
        try runtime(#"{"type":"turn.completed","threadId":"work","turnId":"old","ok":true}"#)
        try require(model.working && block()?.state == .active && model.history.live.count == 1,
                    "Completions from another thread or turn cannot interrupt the stream")
        let identity = block()?.id
        try runtime(finish)
        try require(model.currentTask?.busy == true && !model.working && model.workStartedAt == nil &&
                    block()?.state == .finished && block()?.id == identity && block()?.duration == 4999,
                    "The matching terminal settles the same work row immediately even while the roster says busy")
        try require(model.history.live.first?.text == "答复", "An answer remains visible until its persisted row arrives")
        try runtime(#"{"type":"content.delta","threadId":"work","turnId":"t","itemId":"i","streamKind":"assistant_text","delta":"迟到"}"#)
        model.accept(second, in: "work")
        var answer = second
        answer.turnTerminal = true
        answer.turnCompletedAt = 6250
        model.accept(answer, in: "work", patch: true)
        answer.turnSucceeded = true
        model.accept(answer, in: "work", patch: true)
        try require(block()?.duration == 4999, "A later save timestamp cannot advance the already stopped work timer")
        try receive(idle)
        try receive(busy)
        try runtime(finish)
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"t"}"#)
        try require(!model.working && model.history.live.isEmpty && block()?.state == .finished &&
                    model.rows.filter { $0.contains("m2") }.count == 1,
                    "Late deltas, duplicate terminals, replayed starts and stale busy frames cannot reopen a settled turn")
        try receive(busy.replacingOccurrences(of: "1000", with: "6000"))
        try require(model.working && model.workStartedAt == 6000, "A newer server start is not masked by the previous completion")
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"next","createdAt":"1970-01-01T00:00:06Z"}"#)
        try require(model.working && block()?.state == .finished, "A new start cannot animate the last tool as working again")
        try receive(busy)
        try require(model.workStartedAt == model.history.observedTurnStart && model.workStartedAt != nil,
                    "A late roster snapshot cannot reset the new timer to the previous turn's start")
        try receive(busy.replacingOccurrences(of: "1000", with: "6000"))
        step.id = "next-tool"
        step.turnId = "next"
        model.accept(step, in: "work")
        try runtime(finish)
        try runtime(#"{"type":"turn.completed","threadId":"work","createdAt":"1970-01-01T00:00:05.250Z","ok":true}"#)
        try runtime(#"{"type":"turn.completed","threadId":"work","ok":true}"#)
        model.accept(answer, in: "work", patch: true)
        try require(model.working && model.history.turnID == "next" && block()?.state == .active,
                    "A later turn survives an old runtime completion, an old untagged exit and an old terminal patch")
        try runtime(#"{"type":"turn.completed","threadId":"work","turnId":"next","stopReason":"interrupted","ok":false}"#)
        try require(!model.working && block()?.state == .stopped, "An interrupted run never shows a success check")
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"steered-1"}"#)
        step.id = "steered-tool"
        step.turnId = "steered-1"
        model.accept(step, in: "work")
        try runtime(#"{"type":"turn.completed","threadId":"work","turnId":"steered-1","stopReason":"steered","ok":true}"#)
        try require(!model.working && block()?.state != .stopped && block()?.state != .failed,
                    "A steered turn never displays a stopped or failed state")
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"steered-2"}"#)
        step.id = "steered-tool-2"
        step.turnId = "steered-2"
        model.accept(step, in: "work")
        model.accept(Message(id: "follow-up-steer", role: "user", kind: "text", text: "改一下方向", at: 7000), in: "work")
        try runtime(#"{"type":"turn.completed","threadId":"work","turnId":"steered-2","stopReason":"cancelled","ok":false}"#)
        try require(model.history.completion?.state == .ended,
                    "A turn superseded by a newer user message does not settle as stopped")
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"bad"}"#)
        step.turnId = "bad"
        model.accept(step, in: "work")
        try runtime(#"{"type":"runtime.error","threadId":"work","turnId":"bad","terminal":false}"#)
        try require(model.working, "A recoverable error does not stop a turn")
        try runtime(#"{"type":"turn.completed","threadId":"work","turnId":"bad","ok":false}"#)
        try require(!model.working && block()?.state == .failed, "Failure is visible before the roster and saved reply catch up")
        model.history.gap()
        try require(model.working, "A stream gap invalidates local assumptions and trusts the refreshed task")
        try receive(idle)
        try require(!model.working, "A thread idle push updates the chat without polling for the roster")
        try receive(busy)
        model.history = Transcript()
        step.turnId = "t"
        model.history.replace(Page(messages: [first, step, second]))
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"t"}"#)
        answer.turnSucceeded = nil
        model.accept(answer, in: "work", patch: true)
        try require(!model.working && model.history.turnID == nil && block()?.state == .ended,
                    "A terminal patch retires the timer without drawing a check before the verdict")
        answer.turnSucceeded = false
        model.accept(answer, in: "work", patch: true)
        try require(block()?.state == .failed, "A delayed failure verdict transitions directly to failure")
        var legacy = Transcript()
        legacy.apply(.init(type: "content.delta", itemId: "i", streamKind: "assistant_text", delta: "临时"), sender: nil)
        legacy.apply(.init(type: "turn.completed", ok: true), sender: nil)
        try require(!legacy.streaming && legacy.live.isEmpty, "Untagged stream content can still settle without a known turn")
        legacy.apply(.init(type: "turn.started", turnId: "t"), sender: nil)
        legacy.apply(.init(type: "content.delta", itemId: "i", streamKind: "assistant_text", delta: "答复"), sender: nil)
        legacy.apply(.init(type: "turn.completed", turnId: "t", ok: true), sender: nil)
        try require(!legacy.streaming && legacy.live.first?.rowID == second.rowID,
                    "An untagged fragment inherits its turn and settles without leaving the timer running")
        legacy.upsert(second)
        try require(legacy.live.isEmpty, "A saved answer replaces the untagged fragment in place")
        model.history = Transcript()
        var goal = Message(id: "goal", role: "bot", kind: "goal.run", text: "目标进行中", at: 1000,
                           goalRun: .init(runId: "r", goal: "核对", status: "working", coordinatorName: "试用", turnCount: 1, maxTurns: 3))
        model.accept(goal, in: "work")
        try runtime(#"{"type":"turn.started","threadId":"work","turnId":"t"}"#)
        try runtime(finish)
        try require(model.working, "A goal spanning multiple turns keeps its own progress")
        goal.goalRun?.status = "completed"
        model.accept(goal, in: "work", patch: true)
        try require(!model.working, "Goal completion releases the progress indicator despite a stale busy snapshot")
        let group = Peer(id: "g", threadId: "main", name: "群", working: true, memberIds: ["bot", "other"],
                         tasks: [Conversation(threadId: "main", working: true, busyBotId: "bot")])
        model.peers.append(group)
        model.open(group)
        try runtime(#"{"type":"turn.started","threadId":"main","turnId":"room","botId":"bot"}"#)
        try runtime(#"{"type":"turn.completed","threadId":"main","turnId":"room","botId":"bot","ok":true}"#)
        try require(!model.working, "A group member's terminal overrides its own stale speaking state")
        try receive(#"{"kind":"group","group":{"id":"g","threadId":"main","name":"群","working":true,"tasks":[{"threadId":"main","working":true,"busyBotId":"other"}]}}"#)
        try require(model.working, "A different group speaker can continue immediately")
    }

    @MainActor static func chatLinks() async throws {
        let tracker = Peer(id: "health", threadId: "main", name: "Health Tracker",
                           tasks: [Conversation(threadId: "meal", title: "晚餐")])
        let shorter = Peer(id: "other", threadId: "short", name: "Health")
        let room = Peer(id: "team", threadId: "group", name: "组", memberIds: [peer.id, tracker.id])
        let roster = [peer, shorter, tracker, room]
        let text = "今晚 **@Health Tracker** 还有 (@health) 和 @试用。 a@Health /@Health @Healthier @试用中 @Health_2 [@Health](https://maus.example) `@试用`"
        let rich = StreamReveal.Fragment.parse(text)
        let matches = BotMention.matches(in: rich, peers: roster)
        try require(matches.map(\.peer.id) == ["health", "other", "bot"] &&
                    matches.map { String(rich[$0.range].characters) } == ["@Health Tracker", "@health", "@试用"],
                    "Match whole visible bot names inside rich text without changing case, links or code")
        let model = Workspace(server: Server(connection: example), file: nil)
        model.peers = roster
        model.open(peer)
        model.history.replace(Page(messages: [first, second]))
        let original = model.history.identity
        model.draft = Draft(text: "保留草稿")
        model.reply(to: second)
        try require(model.draft.replyPreview == "答复" && model.draft.composed == "保留草稿" &&
                    model.draft.replyID == second.id, "Reply preview stays local and preserves the original ID")
        model.reload(message: second.id)
        try require(model.focus?.source == second.id && model.draft.text == "保留草稿" && model.draft.replyID == second.id,
                    "Following the reply preview focuses the source without leaving reply mode or changing the draft")
        var photo = first
        photo.text = nil
        photo.attachments = [.init(kind: "image", path: "photo.jpg")]
        try require(photo.replyExcerpt == "[图片]", "Media replies use a readable label")
        let link = Message(id: "ref", role: "bot", kind: "activity", at: 3,
                           threadRef: .init(botId: "health", threadId: "meal", title: "晚餐"))
        let group = Message(id: "room", role: "bot", kind: "activity", at: 4, tool: .init(name: "Sent"),
                            comm: .init(groupId: "team", withName: "小组"))
        guard let dest = link.chatLink, let nested = group.chatLink,
              case .message = TimelineRow.group([first, group], busy: true).last else {
            throw ContractError(description: "Both collaboration formats must stay outside folded work")
        }
        try require(!model.open(tracker, thread: "meal"), "A generic open cannot bypass the main conversation")
        await model.follow(dest)
        try require(model.linkedPath == ["meal"] && model.selectedID == tracker.id && model.draft == Draft() &&
                    model.linkedTitle == "晚餐", "Thread link selects the specified conversation, not the main one")
        model.draft = Draft(text: "另一个草稿")
        await model.follow(nested)
        try require(model.linkedPath == ["meal", "group"] && model.selectedID == room.id, "Legacy group links resolve the owning room")
        model.accept(Message(id: "late", role: "bot", kind: "text", text: "新消息", at: 5), in: peer.threadId)
        await model.follow(dest)
        try require(model.linkedPath == ["meal"] && model.draft.text == "另一个草稿", "A reverse reference pops to its existing page")
        model.returnToChat(at: 0)
        try require(model.linkedPath.isEmpty && model.history.identity == original && model.history.lastID == "late" &&
                    model.draft.text == "保留草稿" && model.draft.replyID == second.id,
                    "Back restores the same transcript, newer events and reply draft")
        await model.follow(.init(owner: "health", thread: "gone", title: "已移除"))
        try require(model.thread == peer.threadId && model.linkedPath.isEmpty && model.notice != nil,
                    "A missing link does not open an unrelated primary thread")
    }

    static func composing() throws {
        var draft = Draft(text: "请核对 @。", replyID: "a")
        guard let query = MentionQuery(draft.text, caret: draft.text.index(before: draft.text.endIndex)),
              let cursor = draft.pick(peer, for: query) else { throw ContractError(description: "Mention insertion failed") }
        try require(draft.text == "请核对 @试用 。" && draft.pickedIDs == [peer.id] && draft.replyID == "a" &&
                    cursor == NSRange(location: 8, length: 0), "Mention insertion at the caret preserves following text and reply")
        draft.toggleMode("/learn")
        draft.toggleMode("/goal")
        try require(draft.pickedIDs == [peer.id] && draft.text == "/goal 请核对 @试用 。", "Mode changes keep one prefix and move mention spans")
        draft.toggleMode("/goal")
        let layout = DraftLayout(draft)
        let chip = layout.displayed(NSRange(location: 4, length: 3))
        try require(layout.text == "请核对 \u{fffc} 。" && chip == NSRange(location: 4, length: 1) &&
                    layout.rawRange(chip) == NSRange(location: 4, length: 3), "A mention occupies one visible position")
        let restored = try JSONDecoder().decode(Draft.self, from: JSONEncoder().encode(draft))
        try require(restored == draft && restored.pickedIDs == [peer.id], "Saved drafts preserve mention nodes")
        draft.replace(NSRange(location: 5, length: 1), with: "")
        try require(draft.text == "请核对  。" && draft.pickedIDs.isEmpty, "Deletion touching a name removes its whole token")
        draft.replace(NSRange(location: 4, length: 0), with: "@试用")
        try require(draft.pickedIDs.isEmpty, "Pasting plain text cannot impersonate a picked Bot")
        let duplicate = Draft(text: "@同名@同名 @同名", nodes: [.init(id: "B", name: "同名", start: 0), .init(id: "A", name: "同名", start: 3)])
        try require(duplicate.pickedIDs == ["B", "A"] && DraftLayout(duplicate).text == "\u{fffc}\u{fffc} @同名",
                    "Adjacent identical names preserve independent IDs and do not tag other words")
        let source = "## 👨‍👩‍👦 复盘\n**照片 🐭** 和 *附件* [跳转](https://example.org)\n- 事项\n> ~~略~~\n\u{60}行内\u{60}\n~~~\n- **原样**\n~~~"
        let projected = DraftLayout(Draft(text: source))
        try require(projected.text == "👨‍👩‍👦 复盘\n照片 🐭 和 附件 跳转\n• 事项\n▏ 略\n行内\n~~~\n- **原样**\n~~~",
                    "Live headings, emphasis, links, lists, quotes and code share raw Markdown")
        let selection = (projected.text as NSString).range(of: "照片 🐭")
        try require((source as NSString).substring(with: projected.rawRange(selection, editing: true)) == "**照片 🐭**",
                    "Deleting an entire styled span removes its delimiters")
        for pos in projected.text.indices {
            let range = NSRange(pos..<projected.text.index(after: pos), in: projected.text)
            try require(projected.displayed(projected.rawRange(range)) == range, "Visible grapheme ranges survive Markdown projection")
        }
        let list = DraftLayout(Draft(text: "## 周末\n1. 早起"))
        let blank = DraftLayout(Draft(text: "1. 早起\n2. "))
        try require(list.continuing(at: list.source.utf16.count)?.1 == "\n2. " &&
                    blank.continuing(at: blank.source.utf16.count)?.1 == "" &&
                    projected.continuing(at: source.utf16.count - 4) == nil, "Return continues a list, exits an empty item, leaves code alone")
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
        var commandDraft = Draft(text: slashText)
        try require(query.matches(skills.enabled, goal: false).map(\.name) == ["visual"] &&
                    commandDraft.pick(command: "visual", for: query) != nil && commandDraft.text == "请用 /visual 画图",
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
        var mention = Draft(text: sentence)
        let cursor = mention.pick(Peer(id: "read", threadId: "notes", name: "小满"), for: active)
        try require(mention.text == "安排一下 🐭【@小满 】的日程" && mention.pickedIDs == ["read"] &&
                    cursor?.location == "安排一下 🐭【@小满 ".utf16.count,
                    "Mention inserts at the caret without changing following Chinese or emoji")
        for invalid in ["mail@me", "https://example.com/@test", "```swift\n@bot", "    @bot", "`let @bot", "@new\nline", "@" + String(repeating: "a", count: 25)] {
            try require(MentionQuery(invalid, caret: invalid.endIndex) == nil, "Ignore code, addresses, newlines and long mention fragments")
        }
        let complete = "请 @试用 "
        try require(MentionQuery(complete, caret: complete.endIndex)?.matches([peer]).isEmpty == true,
                    "Suggestions close after a completed pick")
        var picked = Draft(text: "(@Team Lead) 找 **@试用** 再找 @team lead", nodes: [.init(id: "l", name: "Team Lead", start: 1), .init(id: "c", name: "试用", start: 17)])
        try require(picked.pickedIDs == ["l", "c"], "Mention IDs follow node order, including inside emphasis")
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
        let movie = Attachment(kind: "file", path: "upload", name: "Clip.MOV")
        let clips = [movie, Attachment(kind: "linked", path: "clip.MP4"),
                     Attachment(kind: "file", path: "upload", mime: "video/quicktime")]
        try require(clips.allSatisfy { $0.hasThumbnail && $0.videoFile && !$0.imageFile },
                    "Videos get thumbnails without entering the photo decoder")
        try require(!known.hasThumbnail && !photo.videoFile && !Attachment(kind: "audio", path: "audio.mp4").videoFile &&
                    !Attachment(kind: "linked", path: "clip.mp4.html").videoFile,
                    "Documents and audio keep their own previews")
        let gallery = MessageFiles(thread: "work", message: "reply", files: [photo, movie, known] + documents + [photo])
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
                    .table([["名称", "值"], ["键", "2"]], align: [.left, .left])], "Markdown headings, lists, quotes and tables")
        let cells = "名称|大小|笔记\n:--|--:|:--:\nA\\|B|12|中\n第二行|3\n第三行|"
        try require(MarkdownBlock.parse(cells, streaming: true) ==
                    [.table([["名称", "大小", "笔记"], ["A|B", "12", "中"], ["第二行", "3", ""]],
                            align: [.left, .right, .center])], "Table alignment, escaped pipes and incomplete cells")
        try require(MarkdownBlock.parse("A|B\n--|--\n1|", streaming: true) ==
                    [.table([["A", "B"]], align: [.left, .left])], "Do not animate an unstable last row")
        let recordLink = "[查看记录](https://example.org/brief)"
        let report = "- **下一步** 检查周五安排。\n" + recordLink
        try require([true, false].allSatisfy {
            MarkdownBlock.parse(report, streaming: $0) == [.text("•  **下一步** 检查周五安排。"), .text(recordLink)]
        }, "A link on its own line has paragraph spacing below a list")
        try require(MarkdownBlock.parse("请" + recordLink + "\n  " + recordLink) == [.text("请" + recordLink + "\n  " + recordLink)],
                    "Inline and indented links keep their original paragraph")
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
        try require(MessageSwipe.offset(-160) == -134 && MessageSwipe.offset(56) == 56 && MessageSwipe.offset(80) == 62 &&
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
        let request = Message(id: "req", role: "user", kind: "text", text: "查资料", at: 1000, callId: "c")
        let step = Message(id: "step", role: "bot", kind: "activity", at: 2000, turnId: "t",
                           tool: .init(name: "搜索", itemId: "a"), requestMessageId: "req")
        var more = step; more.id = "step-b"; more.at = 5000
        var answer = second; answer.turnTerminal = true; answer.at = 16000; answer.requestMessageId = "req"
        var receipt = digest; receipt.at = 17000; receipt.digest = TurnDigest(turnId: "t", durationMs: 16000)
        guard case .work(let run) = TimelineRow.group([request, step, more, answer, receipt])[1],
              case .work(let summary) = TimelineRow.group([request, step, receipt])[1],
              case .work(let partial) = TimelineRow.group([more, answer])[0] else {
            throw ContractError(description: "Work groups missing")
        }
        try require(run.duration == 15000 && summary.duration == 16000 && partial.id == run.id && partial.duration == 11000 &&
                    WorkTime.label(run.duration) == "已工作 15 秒" && WorkTime.label(65000) == "已工作 1 分 05 秒" &&
                    WorkTime.label(20) == "已工作", "Stable work identity, answer time, digest fallback and seconds")
        let record = CallRecord(callId: "c", startedAt: 1000, endedAt: 16000, seconds: 15,
                               spoken: [.init(at: 3000, text: "找到了")])
        let lines = record.conversation([request, step, more, answer, receipt])
        try require(lines.map(\.kind) == [.request, .tool, .spoken, .tool, .answer], "Spoken lines arrive between associated tools")
        try workNarration(request: request, tool: step)
        var timed = second
        timed.automation = AutomationLine(routineId: "weekly", name: "周报", scheduledFor: 500, failed: true, partial: true)
        try require(timed.origin(hidden: [], lastUserAt: nil)?.status == "部分完成" &&
                    timed.origin(hidden: [], lastUserAt: nil)?.at == 500 &&
                    timed.origin(hidden: ["weekly"], lastUserAt: nil) == nil, "Scheduled badge uses schedule time and excludes hidden runs")
        timed.automation = nil; timed.proactive = true
        try require(timed.origin(hidden: [], lastUserAt: nil)?.at == timed.at, "Proactive badge uses the actual message time")
    }

    private static func workNarration(request: Message, tool: Message) throws {
        var transcript = Transcript()
        transcript.upsert(request)
        transcript.apply(.init(type: "turn.started", turnId: "t"), sender: nil)
        transcript.apply(.init(type: "content.delta", itemId: "hidden", turnId: "t", streamKind: "reasoning_text",
                               delta: "private"), sender: nil)
        try require(transcript.live.isEmpty, "Reasoning streams are not public progress")
        let change = RuntimeChange(type: "content.delta", itemId: "p", turnId: "t", streamKind: "assistant_text",
                                   commentary: true, delta: "核对")
        transcript.apply(change, sender: nil)
        var timeline = TimelineIndex()
        func rows() -> [TimelineRow] { timeline.rows(transcript, pending: [], busy: true, focus: nil, hidden: []) }
        guard case .work(let start) = rows()[1] else { throw ContractError(description: "Live narration was a separate reply") }
        var more = change
        more.delta = "时间"
        transcript.apply(more, sender: nil)
        guard case .work(let next) = rows()[1] else { throw ContractError(description: "Lost progress") }
        try require(start.steps.first?.text == "核对" && next.steps.first?.text == "核对时间" && start.id == next.id,
                    "Cached work rows replace just the streaming text step on a delta")
        var settled = Message(id: "saved", role: "bot", kind: "text", text: "核对时间", at: 1500, turnId: "t", itemId: "p")
        transcript.upsert(settled)
        transcript.upsert(tool)
        guard case .work(let complete) = rows()[1] else { throw ContractError(description: "Tool and public progress were split") }
        try require(complete.steps.map(\.id) == ["saved", "step"] && rows().count == 2 && transcript.live.isEmpty,
                    "A following tool groups the preceding untagged reply on older servers")
        let note = Message(id: "notice", role: "bot", kind: "activity", text: "继续核对", at: 2100, turnId: "t")
        transcript.upsert(note)
        transcript.apply(.init(type: "content.delta", itemId: "answer", turnId: "t", streamKind: "assistant_text", delta: "已确认"), sender: nil)
        try require(rows().count == 3 && rows()[1].contains("notice"), "A plain activity with text is kept and the answer stays separate")
        settled.turnTerminal = true
        settled.commentary = true
        let terminal = TimelineRow.group([request, settled], busy: true)
        guard case .message = terminal[1] else { throw ContractError(description: "A terminal reply must stay visible") }
    }

    static func citationsAndCache() async throws {
        let body = "周五   下午两点 🐭\n  看一下表格，下午两点"
        let selected = (body as NSString).range(of: "下午两点", options: .backwards)
        guard let quote = Citation(peer: peer, thread: "work", message: "m", text: body, selected: selected),
              let note = quote.annotated("  看这个  ") else { throw ContractError(description: "Citation creation") }
        try require(note.range(in: body) == selected && note.quote == "下午两点" && note.comment == "看这个" &&
                    note.size == 21 && note.annotated(String(repeating: "x", count: 4001)) == nil,
                    "Repeated quotes use normalized surrounding text and UTF-8 size")
        let overlap = "🐭   aaa   结束"
        let tail = (overlap as NSString).range(of: "aa   ", options: .backwards)
        let exact = Citation(peer: peer, thread: "work", message: "m", text: overlap, selected: tail)
        try require(exact?.range(in: overlap) == tail && exact?.range(in: "🐭 a aa 结束") == NSRange(location: 5, length: 3),
                    "Selections keep trailing whitespace and UTF-16 boundaries after Markdown normalisation")
        let repeats = String(repeating: "a", count: 512)
        let uncertain = Citation(peer: peer, thread: "work", message: "m", text: repeats, selected: NSRange(location: 100, length: 2))
        try require(uncertain?.range(in: repeats) == nil, "An ambiguous repeated selection never targets an arbitrary occurrence")
        let draft = Draft(text: "周五", citations: [note])
        let composed = draft.composed
        let output = MessageContent(Message(id: "sent", role: "user", kind: "text", text: composed, at: 1))
        try require(composed.contains("<!--omb-citation-v1:") && composed.hasSuffix("> Quoted message:\n> 下午两点\n\nComment:\n看这个") &&
                    output.citations == [note] && output.text == draft.text && Draft(citations: [note]).ready,
                    "Web citation wire marker and readable fallback survive posting and editing")
        try require(Citation.split(String(composed.dropLast())).citations.isEmpty &&
                    Citation.split("<!--omb-citation-v1:abcd-->").citations.isEmpty, "Damaged citation markers do not hide real text")
        let remote = "已完成 👋🏻\n![示例](https://cdn.example.org/images/1.png)"
        let links = Attachment.links(in: remote, excluding: [])
        try require(links.count == 1 && links[0].kind == "remoteImage" && links[0].imageReference == ("已完成 👋🏻\n" as NSString).length,
                    "A displayed remote image uses the message's UTF-16 offset, never an authenticated external URL")
        let actual = "![](https://cdn.example.org/chart_(1).png)"
        let reference = "![资料][plot]"
        let gallery = "`\(actual)` 🐭 \(actual) \(reference) \(reference)\n\n[plot]: https://cdn.example.org/images/2.png"
        let references = Attachment.links(in: gallery, excluding: [])
        try require(references.map(\.imageReference) == [
            (gallery as NSString).range(of: actual, options: .backwards).location,
            (gallery as NSString).range(of: reference).location
        ], "Empty alt text, a repeated code sample, URL parentheses and a named image preserve original source positions")
        let item = ChatImage(file: Attachment(kind: "image", path: "1.png"), thread: "work", message: "post")
        let inventory = ImageInventory(thread: "work", messages: [first, Message(id: "post", role: "bot", kind: "text", at: 2,
                                                                     attachments: [item.file]), second])
        try require(inventory.near(first.id) == [item] && inventory.near(second.id) == [item], "Prefetch considers both scroll directions")
        try require(inventory.nearVisible([first.id, "stale"]) == [item] &&
                    inventory.nearVisible([second.id]) == [item] && inventory.nearVisible([]).isEmpty &&
                    inventory.nearVisible([first.id, second.id]).isEmpty,
                    "Preload outside both visible edges without depending on every message's frame")
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: folder) }
        let image = CIImage(color: .white).cropped(to: CGRect(x: 0, y: 0, width: 120, height: 160))
        let context = CIContext(options: [.useSoftwareRenderer: true])
        guard let png = context.pngRepresentation(of: image, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB()) else {
            throw ContractError(description: "Cache sample generation")
        }
        actor Source {
            var count = 0
            func fetch(_ data: Data) async throws -> Data {
                count += 1
                try await Task.sleep(for: .milliseconds(60))
                return data
            }
        }
        let source = Source()
        let cache = ImageStore(connection: example, root: folder)
        async let a = cache.data(for: item) { try await source.fetch(png) }
        async let b = cache.data(for: item) { try await source.fetch(png) }
        let result = try await (a, b)
        let count = await source.count
        try require(count == 1 && result.0 == png && result.1 == png, "Concurrent thumbnails and full previews share one download")
        let reopened = ImageStore(connection: example, root: folder)
        let cached = try await reopened.data(for: item, online: false) { throw ClientError.invalidFile }
        try require(cached == png, "An offline relaunch reads the protected original without downloading")
        let secondDevice = Connection(origin: example.origin, token: "second", deviceID: example.deviceID, serverName: "")
        let separate = ImageStore(connection: secondDevice, root: folder)
        let miss = try? await separate.data(for: item, online: false) { throw ClientError.invalidFile }
        try require(miss == nil, "Rotating authorization cannot read an old original")
        await reopened.erase()
        let cleared = ImageStore(connection: example, root: folder)
        let deleted = try? await cleared.data(for: item, online: false) { throw ClientError.invalidFile }
        try require(deleted == nil, "Unpairing removes the image cache from disk")
        let doc = Attachment(kind: "file", path: "upload/8.pdf", name: "../清单.pdf")
        let documents = UploadPreviews(connection: example, root: folder)
        let contents = Data("%PDF-1.6".utf8)
        try await documents.insert(contents, for: doc, in: "plan")
        let other = UploadPreviews(connection: secondDevice, root: folder)
        try require(try await documents.export(doc, in: "other") == nil, "A document preview stays in its original thread")
        try require(try await other.export(doc, in: "plan") == nil, "A new pairing cannot open draft documents")
        let restored = UploadPreviews(connection: example, root: folder)
        guard let temporary = try await restored.export(doc, in: "plan") else { throw ContractError(description: "Missing draft PDF") }
        defer { try? FileManager.default.removeItem(at: temporary.deletingLastPathComponent()) }
        await documents.remove(doc, in: "plan")
        try require(try await restored.export(doc, in: "plan") == nil && temporary.lastPathComponent == "清单.pdf" &&
                    (try Data(contentsOf: temporary)) == contents, "Quick Look retains a safe copy until the preview closes")
        try await documents.insert(contents, for: doc, in: "plan")
        await documents.erase()
        try require(try await restored.export(doc, in: "plan") == nil, "Disconnecting erases document previews")
        try await imagePrefetch(png, root: folder)
    }

    @MainActor private static func imagePrefetch(_ png: Data, root: URL) async throws {
        let items = (1...7).map { index in
            ChatImage(file: .init(kind: "image", path: "\(index).png"), thread: "work", message: "m\(index)")
        }
        let images = Thumbnails(connection: example, root: root)
        for image in items { await images.originals.insert(png, for: image) }
        await images.originals.trimMemory()
        let server = Server(connection: example)
        images.prefetch(Array(items.prefix(3)), using: server)
        images.prefetch(Array(items.suffix(5)), using: server)
        func ready() -> Bool {
            items.allSatisfy { images.cached($0.file, thread: $0.thread, message: $0.message)?.height == 160 }
        }
        for _ in 0..<150 where !ready() { try await Task.sleep(for: .milliseconds(20)) }
        try require(ready(), "All seven nearby images warm up, including a second batch while three slots are full")
        let small = ImageStore(connection: example, root: root, limit: png.count * 2)
        await small.insert(png, for: items[0])
        try await Task.sleep(for: .milliseconds(5))
        await small.insert(png, for: items[1])
        try await Task.sleep(for: .milliseconds(5))
        await small.insert(png, for: items[2])
        await small.trimMemory()
        let first = try? await small.data(for: items[0], online: false) { throw ClientError.invalidFile }
        let last = try await small.data(for: items[2], online: false) { throw ClientError.invalidFile }
        try require(first == nil && last == png, "Exceeding the disk budget evicts older images")
        let directory = root.appending(path: "MausBot-Images")
        guard let list = FileManager.default.enumerator(at: directory, includingPropertiesForKeys: [.isRegularFileKey]) else {
            throw ContractError(description: "Image directory unavailable")
        }
        let files = list.allObjects.compactMap { $0 as? URL }.filter { !$0.hasDirectoryPath }
        try require(files.count == 2, "The permanent image budget also holds after reopening")
        for file in files {
            try FileManager.default.setAttributes([.modificationDate: Date.now.addingTimeInterval(-31 * 86400)], ofItemAtPath: file.path)
        }
        let expired = ImageStore(connection: example, root: root)
        let previous = try? await expired.data(for: items[2], online: false) { throw ClientError.invalidFile }
        try require(previous == nil && files.allSatisfy { !FileManager.default.fileExists(atPath: $0.path) },
                    "Originals unused for over thirty days are removed on the next open")
    }

    @MainActor static func alertsAndModels() throws {
        let data = Data(#"{"kind":"notify","seq":99,"notification":{"id":"n1","botId":"b","botName":"MausBot","threadId":"t","kind":"done","title":"新回复","body":"No inline body"}}"#.utf8)
        let notification = try JSONDecoder().decode(Event.self, from: data)
        guard var alert = notification.notification else { throw ContractError(description: "A notification was silently discarded") }
        let example = Connection(origin: try Invitation.origin("https://demo.example"), token: "first", deviceID: "phone", serverName: "bot")
        let model = Workspace(server: Server(connection: example), file: nil)
        var peer = Peer(id: "b", threadId: "t", name: "MausBot", tasks: [Conversation(threadId: "t"), Conversation(threadId: "secondary")])
        model.peers = [peer]
        model.status = .online
        model.receive(alert, sequence: notification.seq)
        try require(model.incomingAlert?.id == "n1" && model.alertPeer(alert)?.id == "b", "A foreground tap locates the primary conversation")
        model.incomingAlert = nil
        model.receive(alert, sequence: 99)
        try require(model.incomingAlert == nil, "SSE replay cannot repeat an alert")
        let payload: [String: Any] = ["v": 1, "pairing": example.notificationKey, "threadId": "t",
                                      "botId": "b", "botName": "MausBot", "kind": "done"]
        let display = ["aps": ["alert": ["title": "MausBot 有新回复", "body": "Private"]], "omb": payload] as [AnyHashable: Any]
        guard let remote = MessageAlert.remote(display, identifier: "openmaus.t.99") else {
            throw ContractError(description: "System notification payload")
        }
        try require(remote.label == "MausBot 有新回复", "The foreground banner mirrors the system title without the body")
        model.receive(remote, sequence: nil)
        try require(model.incomingAlert == nil && remote.collapseSequence == 99, "SSE and APNs share the same collapse sequence")
        try require(MessageAlert.remote(["omb": payload], identifier: "openmaus.other.99")?.collapseSequence == nil &&
                    MessageAlert.remote(["omb": payload.filter { $0.key != "pairing" }], identifier: "openmaus.t.99") == nil,
                    "The system notification requires pairing and only trusts its own thread's sequence")
        model.listVisible = false
        model.thread = "t"
        model.readingLatest = true
        alert.id = "n3"
        model.receive(alert, sequence: 102)
        try require(model.incomingAlert == nil, "An open conversation following the tail is quiet")
        alert.id = "n4"
        model.atBottom = false
        model.receive(alert, sequence: 103)
        try require(model.incomingAlert?.id == "n4", "Reading earlier history still allows a new-message alert")
        let secondary = try JSONDecoder().decode(MessageAlert.self, from: Data(#"{"kind":"done","botId":"b","botName":"Bot","threadId":"secondary"}"#.utf8))
        try require(model.alertPeer(secondary) == nil, "An alert for a side conversation must go through the inbox")
        alert.id = "n5"
        alert.pairing = "other-device"
        model.receive(alert, sequence: 104)
        try require(model.incomingAlert?.id == "n4", "Other pairing payloads are discarded")
        try require(example.notificationKey.count == 43 && !example.notificationKey.contains("first"), "Push tag never discloses the credential")
        model.selectedID = peer.id
        model.history.apply(.init(type: "turn.started", turnId: "elapsed"), sender: peer)
        try require(model.workStartedAt != nil, "A turn starts its timer before the fleet snapshot arrives")
        model.peers[0].tasks?[0].turnStartedAt = 1234
        try require(model.workStartedAt == 1234, "The task snapshot calibrates the local timer")
        model.peers[0].tasks?[0].turnStartedAt = nil
        model.history.apply(.init(type: "turn.completed", turnId: "elapsed"), sender: peer)
        try require(!model.working && model.workStartedAt == nil, "Finishing a turn retires its local timer")
        let old = Message(id: "old-tool", role: "bot", kind: "activity", at: 1, tool: .init(name: "Search"))
        let newer = Message(id: "later", role: "user", kind: "text", text: "下一项", at: 2)
        model.history.replace(Page(messages: [old, newer]))
        try require(!model.rows.contains { $0.contains(old.id) }, "The Web timeline hides old tool output by default")
        model.reload(message: old.id)
        try require(model.focus?.source == old.id, "An old tool search result resolves without an extra network round trip")
        model.focus = nil
        try require(model.rows.contains { $0.contains(old.id) }, "Dismissing the highlight cannot make a search result disappear")
        model.showLatest()
        try require(!model.rows.contains { $0.contains(old.id) }, "Returning to the latest messages restores normal grouping")
        let config = Data(#"{"instances":[{"instanceId":"go","driverKind":"opencodeGo","capabilities":{"modelVariants":true},"models":{"options":[{"id":"valid/base","label":"Base","variants":[{"id":"max","label":"Max"}]}]}},{"instanceId":"codex","driverKind":"codex"},{"instanceId":"other","driverKind":"claudeAgent"}]}"#.utf8)
        let engines = try JSONDecoder().decode(Engines.self, from: config)
        let go = engines.instances[0]
        try require(go.typed("valid/other:one")?.id == "typed::valid/other:one" && go.typed("foreign/other") == nil &&
                    go.typed("valid/raw\\key") == nil && go.typed("valid/base") == nil, "Typed selections require a known provider, a valid ID and no duplicate")
        let choice = ModelChoice(instanceId: "go", model: "valid/base")
        let open = RuntimeChange(type: "turn.started", turnId: "one", providerInstanceId: "go", createdAt: "2026-01")
        let initial = ModelSession.reduce(nil, event: open, choice: choice)
        let update = RuntimeChange(type: "session.model-variants", turnId: "one", providerInstanceId: "go", model: choice.model,
                                   variants: ReportedVariants(options: [.init(id: "fast", label: "Fast")]))
        let active = ModelSession.reduce(initial, event: update, choice: choice)
        try require(go.variants(for: choice, reported: active)?.options.first?.id == "fast", "Fresh provider variants can supersede static ones")
        let next = RuntimeChange(type: "turn.started", turnId: "two", providerInstanceId: "go", createdAt: "2026-02")
        let current = ModelSession.reduce(active, event: next, choice: choice)
        let late = ModelSession.reduce(current, event: update, choice: choice)
        try require(go.variants(for: choice, reported: late)?.options.first?.id == "max", "Late variant reports cannot cross a turn")
        peer.tasks?[1].approvalMode = "custom"
        peer.tasks?[1].modelSelection = ModelChoice(instanceId: "codex", model: "x")
        try require(engines.needsAsk(peer, movingTo: go) && !engines.needsAsk(peer, movingTo: engines.instances[1]), "A Bot-wide model switch checks approvals in old conversations")
        let denied = ProviderAccess(phase: "waiting", authorizationUrl: "https://auth.openai.com.invalid/codex/device")
        try require(denied.address(for: "codex") == nil, "Provider login cannot be redirected to an unrelated host")
    }

    static func providerMarks() throws {
        func mark(_ provider: Engines.Instance) -> String? { WebDesign.providerMark(instance: provider) }
        let local = Engines.Instance(instanceId: "local", displayName: "Ollama", driverKind: "openai-compat")
        var renamed = local
        renamed.displayName = "Studio"
        renamed.serverKind = "ollama"
        try require(mark(local) == "Ollama" && mark(renamed) == "Ollama", "Recognize both the local sample and a renamed Ollama server")
        let payload = Data(#"{"instanceId":"lab","driverKind":"codex","icon":{"kind":"preset","preset":"moonshot"}}"#.utf8)
        let override = try JSONDecoder().decode(Engines.Instance.self, from: payload)
        try require(mark(override) == "Kimi", "A configured Web preset wins over the driver")
        let drivers = ["kimiAgent", "museCode", "mistralVibeAgent", "cursorAgent", "antigravityAgent", "openai",
                       "qwenAgent", "clineAgent", "opencodeGo", "ompAgent", "cerebras", "groq"]
        try require(drivers.allSatisfy { mark(.init(instanceId: "local", driverKind: $0)) != nil }, "Agent and vendor marks survive custom account names")
        let choice = ModelChoice(instanceId: "local", model: "deepseek-ai/DeepSeek-V3.2")
        try require(WebDesign.providerMark(instance: nil, selection: choice) == WebDesign.providerMarks["deepseek"] &&
                    WebDesign.providerMark(instance: local, selection: choice) == "Ollama", "Model family is a fallback until the provider is known")
        try require(mark(.init(instanceId: "unlisted", driverKind: "openai-compat")) == nil,
                    "Protocol compatibility alone does not imply an OpenAI provider")
        let sample = CIImage(color: .white).cropped(to: CGRect(x: 0, y: 0, width: 192, height: 96))
        let image = CIContext(options: [.useSoftwareRenderer: true]).pngRepresentation(
            of: sample, format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
        guard let encoded = image?.base64EncodedString() else { throw ContractError(description: "Provider PNG") }
        func custom(_ url: String) throws -> Engines.Instance {
            let data = try JSONSerialization.data(withJSONObject: ["instanceId": "codex", "icon": ["kind": "custom", "dataUrl": url]])
            return try JSONDecoder().decode(Engines.Instance.self, from: data)
        }
        guard case let .custom(pixels) = try custom("data:image/png;base64," + encoded).icon else {
            throw ContractError(description: "Discarded a valid custom icon")
        }
        try require(pixels.width == 96 && pixels.height == 48, "Custom provider icons are decoded once at display resolution")
        for url in ["https://example.org/logo.png", "data:image/jpeg;base64," + encoded, "data:image/png;base64,invalid"] {
            let entry = try custom(url)
            guard case .unavailable = entry.icon else { throw ContractError(description: "Accepted an invalid custom icon") }
            try require(mark(entry) == "Codex", "Invalid icon data falls back without losing the provider")
        }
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
        let offer = DeviceOffer(id: UUID().uuidString, code: "2345-6789-ABCD", expiresAt: Double.nowMS + 90_000, inviteUrl: link, url: link)
        guard let cg = await offer.qr(),
              let bytes = renderer.pngRepresentation(of: CIImage(cgImage: cg), format: .RGBA8, colorSpace: CGColorSpaceCreateDeviceRGB())
        else { throw ContractError(description: "Cannot render the iOS device pairing card") }
        try require(try await PairPhoto.read(bytes) == invite, "The iOS camera can read a generated device invitation without dropping its credential")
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
        let request = Data(#"{"title":"Schedule?","answered":"allow","routineRequest":{"version":1,"botId":"maus","operation":{"action":"create","routine":{"name":"复核","instructions":"核实结果","schedule":{"type":"once","at":218000000}}},"resultId":"scheduled"}}"#.utf8)
        var confirmation = try JSONDecoder().decode(Card.self, from: request)
        let link = ChatRoutine(confirmation)
        try require(confirmation.needsDesktop && link?.id == "scheduled" && link?.instructions == "核实结果" && link?.name == "复核",
                    "A confirmed scheduled card targets its actual task even if the title has changed")
        confirmation.routineRequest?.operation = .init(action: "run_now", routineId: "correct", forBot: .init(botId: "other"))
        let run = ChatRoutine(confirmation)
        try require(run?.id == "correct" && run?.owner == "other" && run?.run == "scheduled",
                    "The selected run and the target routine use distinct ids and respect forBot")
        confirmation.answered = "deny"
        try require(ChatRoutine(confirmation)?.id == nil, "Rejected cards only show a snapshot")
        confirmation.autoApplied = true
        try require(ChatRoutine(confirmation)?.id == nil && ChatRoutine(confirmation)?.status == "未批准",
                    "A rejected task cannot be reopened by an automatic receipt flag")
        confirmation.answered = "allow"
        confirmation.dismissed = true
        try require(ChatRoutine(confirmation)?.id == "correct" && ChatRoutine(confirmation)?.status == "已确认",
                    "An automatic approval with a dismissed prompt still opens the confirmed routine")
        var pending = confirmation
        pending.answered = nil
        pending.autoApplied = nil
        try require(ChatRoutine(pending)?.id == nil && ChatRoutine(pending)?.status == "已取消",
                    "A dismissed prompt without approval stays read only")
        for field in [\Card.expired, \Card.stopped, \Card.undone] {
            var historical = confirmation
            historical[keyPath: field] = true
            let snapshot = ChatRoutine(historical)
            try require(snapshot != nil && snapshot?.id == nil && snapshot?.run == nil,
                        "A stale or revoked task receipt must remain read only")
        }
        confirmation.routineRequest?.operation?.action = "delete"
        try require(ChatRoutine(confirmation)?.id == nil && ChatRoutine(confirmation)?.status == "已删除",
                    "Deleted task receipts never reopen live management")
        confirmation.routineRequest?.version = 2
        try require(ChatRoutine(confirmation) == nil && confirmation.needsDesktop, "Unsupported proposals do not open or mutate tasks")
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
        let hero = Peer(defaultBot: .init(), id: "hero", threadId: "primary", name: "MausBot")
        let earlyPin = Peer(id: "2", threadId: "2", name: "早", section: "乙", pinned: true, previewMessageAt: 10)
        let latePin = Peer(id: "1", threadId: "1", name: "晚", section: "甲", pinned: true, previewMessageAt: 20)
        var fresh = Peer(id: "3", threadId: "3", name: "新", previewMessageAt: 50)
        fresh.applyPreview([Message(id: "tool", role: "bot", kind: "activity", at: 1000)])
        try require(fresh.previewMessageAt == 50, "An activity does not advance the sidebar clock")
        fresh.applyPreview([first, Message(id: "call", role: "bot", kind: "call", at: 100),
                            Message(id: "tool", role: "bot", kind: "activity", at: 101)])
        let same = Peer(id: "4", threadId: "4", name: "同时间", previewMessageAt: 100)
        let list = Sidebar([peer, earlyPin, fresh, hero, latePin, same])
        try require(list.hero?.id == hero.id && list.bots.map(\.id) == ["1", "2", "3", "4", "bot"] && fresh.previewMessageAt == 100,
                    "Primary, pinned and ordinary bots use stable last non-activity order irrespective of section")
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 28800)!
        let morning = calendar.date(from: DateComponents(year: 2026, month: 12, day: 15, hour: 8, minute: 5))!
        try require(MessageStamp.string(morning, now: morning, calendar: calendar) == "08:05" &&
                    MessageStamp.string(morning, now: morning.addingTimeInterval(86400), calendar: calendar) == "12/15 08:05" &&
                    MessageStamp.string(morning, now: morning.addingTimeInterval(31 * 86400), calendar: calendar) == "2026/12/15 08:05",
                    "Home and swipe timestamps include time and only show dates outside today")
        let scopedTasks = Schedule(routines: [.init(id: "mine", name: "1", enabled: true, botId: "bot"),
                                            .init(id: "other", name: "2", enabled: true, botId: "other")],
                                 runs: [.init(id: "room", routineName: "1", status: "running", botId: "bot", groupId: "g"),
                                        .init(id: "only", routineName: "1", status: "running", botId: "bot")]).scoped(to: "bot")
        try require(scopedTasks.routines.map(\.id) == ["mine"] && scopedTasks.runs?.map(\.id) == ["only"],
                    "Routine records and runs stay in one Bot and exclude room tasks")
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
        var long = second
        long.text = String(repeating: "🙂", count: 160) + "和 iPhone 的中文输入" + String(repeating: "。", count: 120)
        try require(search.localHits(in: [long], owner: active, conversation: "older").isEmpty,
                    "Global results are limited to each Bot's main conversation")
        let result = search.localHits(in: [long], owner: active, conversation: "work")
        try require(result.first?.snippet.contains("和 iPhone 的中文输入") == true &&
                    result.first?.snippet.first == "…" && result.first?.snippet.last == "…",
                    "Offline snippet centers a match without splitting emoji")
        let scoped = SearchScope(query: "iPhone", thread: "work", online: false)
        try require(scoped.localHits(in: [long], owner: active, conversation: "older").isEmpty &&
                    search.localHits(in: [long], owner: active, conversation: "hidden").isEmpty,
                    "Scoped offline search respects thread and archive boundaries")
        let liveGlobal = SearchScope(query: "iPhone", thread: nil, online: true)
        let liveThread = SearchScope(query: "iPhone", thread: "work", online: true)
        let liveEmpty = SearchScope(query: "", thread: "work", online: true)
        try require(liveGlobal.isLoading(fetching: false, completed: nil) &&
                    liveThread.isLoading(fetching: false, completed: nil) &&
                    !liveGlobal.isLoading(fetching: false, completed: liveGlobal) &&
                    liveThread.isLoading(fetching: false, completed: liveGlobal) &&
                    !liveEmpty.isLoading(fetching: true, completed: nil) &&
                    !search.isLoading(fetching: true, completed: nil),
                    "Online global and thread search show loading until the active scope finishes, never when empty or offline")
        var stored = LocalState()
        stored.drafts = ["older": Draft(text: "iPhone 的测试清单"), "private": Draft(text: "iPhone 私信"),
                         "hidden": Draft(text: "iPhone 已归档"), "work": Draft(text: "iPhone 主对话")]
        let attempt = Outgoing(peer: active, thread: "work", draft: Draft(text: "iPhone 第一次发送"))
        stored.pending = [attempt]
        let notes = search.drafts(in: [active, hidden], local: stored, sending: [])
        try require(notes.count == 2 && notes.first?.pendingID == attempt.id && notes.last?.detail == "iPhone 主对话" && notes.allSatisfy { $0.thread == "work" } &&
                    Set(notes.map(\.id)).count == 2, "Only main conversation drafts and pending messages are searchable")
        try require(search.drafts(in: [active, hidden], local: stored, sending: [attempt.id]).count == 1 &&
                    scoped.drafts(in: [active], local: stored, sending: []).isEmpty,
                    "In-flight sends and other conversations stay out of scoped search")
        active.mainThreadId = "older"
        try require(active.primaryThread == "older" && search.drafts(in: [active], local: stored, sending: []).first?.thread == "older",
                    "A designated main thread wins over the active server thread")
        active.mainThreadId = "hidden"
        try require(active.primaryThread == "work", "Archived main thread falls back to the active thread")
        let summary = AttentionItem.collect([active])
        try require(summary.count == 2 && summary.first?.task.id == "older" &&
                    summary.filter({ $0.unread || $0.waiting }).count == 1, "Companion prioritizes the actual waiting conversation")
        var archivedOnly = peer
        archivedOnly.unread = true
        archivedOnly.tasks = [
            Conversation(threadId: peer.threadId, unread: false),
            Conversation(threadId: "archived-unread", unread: true, archivedAt: 500),
            Conversation(threadId: "routine-unread", unread: true, routineRunId: "r1"),
        ]
        try require(!archivedOnly.showsUnread, "Archived and routine unread threads never keep a peer unread")
    }

    @MainActor static func storage() throws {
        let optimistic = Workspace(server: Server(connection: example), file: nil)
        var unreadPeer = peer
        unreadPeer.unread = true
        unreadPeer.tasks = [Conversation(threadId: peer.threadId, unread: true)]
        optimistic.peers = [unreadPeer]
        try require(optimistic.peers[0].showsUnread, "Peer starts unread before opening")
        optimistic.open(unreadPeer)
        try require(!optimistic.peers[0].showsUnread && optimistic.peers[0].unread == false,
                    "Opening an unread peer clears its unread indicator immediately on the frontend")
        optimistic.pendingReads.insert(peer.threadId)
        optimistic.setLocalUnread(true, peerID: unreadPeer.id, threadID: peer.threadId)
        try require(optimistic.peers[0].showsUnread && !optimistic.pendingReads.contains(peer.threadId),
                    "Local unread toggle sets unread immediately and clears pending read suppression")
        optimistic.setLocalUnread(false, peerID: unreadPeer.id)
        try require(!optimistic.peers[0].showsUnread, "Local unread toggle clears unread immediately")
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
        try require(workspace.save() && Workspace(server: server, file: file).listVisible,
                    "A cached conversation alone does not open a chat")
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
        try require(!offline.jump(owner: peer.id, thread: "agenda"), "Non-main threads require an inbox action")
        try require(offline.jump(owner: peer.id, thread: "agenda", fromInbox: true) && offline.selectedID == room.id &&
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
        workspace.open(peer)
        try require(workspace.save(), "Save the last main conversation")
        let resumed = Workspace(server: server, file: file)
        try require(!resumed.listVisible && resumed.thread == "work" && resumed.local.appearance == .dark &&
                    resumed.history.messages == [saved] && resumed.readTarget(visible: true) == nil,
                    "Automatic cold resume uses cached messages without advancing a read cursor")
        let legacy = try String(contentsOf: paths[0], encoding: .utf8)
            .replacingOccurrences(of: "\"navigationVersion\"", with: "\"ignored\"")
        try file.commit(Data(legacy.utf8))
        let migrated = Workspace(server: server, file: file)
        try require(migrated.listVisible && migrated.local.cached("work")?.messages == [saved] && migrated.local.drafts == data.drafts,
                    "Ambiguous legacy navigation does not reopen a chat or discard cached data")
        workspace.listVisible = true
        try require(workspace.local.activeThread == nil, "Returning home clears the launch target immediately")
        workspace.suspend()
        let home = Workspace(server: server, file: file)
        try require(home.listVisible && home.selectedID == nil && home.local.cached("work")?.messages == [saved] &&
                    home.local.drafts == data.drafts,
                    "Suspending on the list preserves drafts and history without restoring the chat")
        workspace.listVisible = false
        try require(workspace.save() && Workspace(server: server, file: file).thread == "work",
                    "Swiping back into the main conversation restores its launch target")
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

    @MainActor static func phoneCapabilities() async throws {
        var parser = EventParser()
        try require(try parser.receive("event: device-location") == nil, "Named SSE header buffered")
        try require(try parser.receive("data: non-json-challenge") == nil, "Named SSE data buffered")
        try require(try parser.receive("") == nil, "Non-default named SSE frame is ignored without decoding failure")
        _ = try parser.receive("id: 42")
        _ = try parser.receive(#"data: {"kind":"device.job","phone":"session:p1","id":"job-9"}"#)
        let jobFrame = try parser.receive("")
        try require(jobFrame?.id == "42" && jobFrame?.event.deviceJob == DeviceJobNotice(phone: "session:p1", id: "job-9"),
                    "SSE device.job frame decodes phone key and job id")

        let overviewJSON = Data("""
        {"externalApps":[{"id":"connector:github","name":"GitHub","kind":"connector","status":"connected","detail":"@octo"}],
         "customMcp":[
           {"name":"notes","enabled":true,"status":"needs_sign_in","transport":"http","scope":"person"},
           {"name":"db","enabled":true,"status":"connected","transport":"stdio","scope":"team","botName":"开发搭档"}
         ]}
        """.utf8)
        let overview = try WireJSON.decode(ConnectionsOverview.self, from: overviewJSON)
        try require(overview.externalApps.first?.isConnected == true &&
                    overview.externalApps.first?.symbol == "chevron.left.forwardslash.chevron.right" &&
                    overview.customMcp.first?.transportLabel == "远程 HTTP" &&
                    overview.customMcp.first?.statusLabel == "待在电脑登录" &&
                    overview.customMcp.first?.scopeLabel == "个人" &&
                    overview.customMcp.last?.statusLabel == "已启用" &&
                    overview.customMcp.last?.scopeLabel == "仅 开发搭档",
                    "ConnectionsOverview decodes server wire status, scope and prefixed app symbols")

        let base = Date(timeIntervalSince1970: 1_760_000_000)
        let windowEnd = base.addingTimeInterval(4 * 3600)
        let busy: [(start: Date, end: Date)] = [
            (base.addingTimeInterval(-1800), base.addingTimeInterval(1800)),
            (base.addingTimeInterval(3600), base.addingTimeInterval(5400)),
            (base.addingTimeInterval(4500), base.addingTimeInterval(7200)),
        ]
        let slots = PhoneCalendarExecutor.freeSlots(
            windowStart: base,
            windowEnd: windowEnd,
            busyIntervals: busy,
            minDuration: 30 * 60
        )
        try require(slots.count == 2 &&
                    slots[0].start == base.addingTimeInterval(1800) &&
                    slots[0].end == base.addingTimeInterval(3600) &&
                    slots[1].start == base.addingTimeInterval(7200) &&
                    slots[1].end == windowEnd,
                    "Free-time computation clips and merges overlapping busy intervals")

        try require(PhoneCalendarExecutor.parseTargetLookup(id: "evt-1", occurrenceStart: nil) == .master("evt-1") &&
                    PhoneCalendarExecutor.parseTargetLookup(id: "evt-1", occurrenceStart: "not-a-date") == .invalidOccurrenceStart &&
                    PhoneCalendarExecutor.parseTargetLookup(id: "evt-1#bad", occurrenceStart: nil) == .notFound,
                    "Recurring event lookup distinguishes master IDs, occurrence timestamps and invalid inputs")
        if case .occurrence(let occBase, let occDate) = PhoneCalendarExecutor.parseTargetLookup(id: "evt-1#1760000000000", occurrenceStart: nil) {
            try require(occBase == "evt-1" && occDate == Date(timeIntervalSince1970: 1_760_000_000),
                        "Occurrence #timestampMs resolves strictly to that occurrence without master fallback")
        } else {
            throw ContractError(description: "Expected .occurrence lookup for #timestampMs ID")
        }
        let calendarValidation = PhoneCalendarExecutor()
        let badOccurrence = calendarValidation.execute(tool: "PHONE_GET_EVENT", arguments: ["id": .string("evt-1"), "occurrenceStart": .string("bad")])
        let badRange = calendarValidation.execute(tool: "PHONE_LIST_EVENTS", arguments: ["from": .string("2026-10-25T00:00:00Z"), "to": .string("2026-10-24T00:00:00Z")])
        try require(!badOccurrence.ok && badOccurrence.code == nil && !badRange.ok && badRange.code == nil,
                    "Calendar tools validate input arguments before touching EKEventStore")

        @MainActor final class MockAlarmScheduler: PhoneAlarmScheduler {
            var state: PhonePermissionState = .authorized(grant: "full")
            var live: [UUID: SystemAlarmSnapshot] = [:]
            var stopped: Set<UUID> = []

            func permissionState() -> PhonePermissionState { state }
            func requestAccess() async -> Bool {
                state = .authorized(grant: "full")
                return true
            }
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
            func stop(id: UUID) throws { stopped.insert(id) }
        }

        let tempFolder = URL.temporaryDirectory.appending(path: "phone-alarms-" + UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: tempFolder) }
        let ledgerURL = tempFolder.appending(path: "alarms.json")
        let mockScheduler = MockAlarmScheduler()
        let alarms = PhoneAlarmsExecutor(ledgerURL: ledgerURL, scheduler: mockScheduler)

        let created = await alarms.execute(tool: "PHONE_CREATE_ALARM", arguments: [
            "hour": .int(7),
            "minute": .int(45),
            "title": .string("早会提醒"),
            "weekdays": .array([.string("FR"), .string("MO")]),
            "snoozeMinutes": .int(10),
        ])
        guard created.ok, case .object(let createdPayload)? = created.result,
              case .object(let createdAlarm)? = createdPayload["alarm"],
              let alarmID = createdAlarm.string("id") else {
            throw ContractError(description: "Alarm creation failed")
        }
        try require(createdAlarm.strings("weekdays") == ["MO", "FR"] && mockScheduler.live.count == 1,
                    "Alarm creation normalizes weekday order and schedules in AlarmKit")

        let toggledOff = await alarms.execute(tool: "PHONE_UPDATE_ALARM", arguments: [
            "id": .string(alarmID),
            "enabled": .bool(false),
        ])
        try require(toggledOff.ok && mockScheduler.live.isEmpty && alarms.alarms.first?.enabled == false &&
                    alarms.alarms.first?.title == "早会提醒",
                    "Disabling an alarm cancels scheduling while preserving its title and schedule in the ledger")

        let reloaded = PhoneAlarmsExecutor(ledgerURL: ledgerURL, scheduler: mockScheduler)
        try require(reloaded.alarms.count == 1 && reloaded.alarms.first?.title == "早会提醒" &&
                    reloaded.alarms.first?.enabled == false,
                    "Alarm ledger persists across reloads")

        let activeOnly = await reloaded.execute(tool: "PHONE_LIST_ALARMS", arguments: ["onlyEnabled": .bool(true)])
        if case .object(let body)? = activeOnly.result, case .array(let list)? = body["alarms"] {
            try require(list.isEmpty, "onlyEnabled=true filters out disabled alarms")
        } else {
            throw ContractError(description: "Unexpected PHONE_LIST_ALARMS payload")
        }

        let toggledOn = await reloaded.execute(tool: "PHONE_UPDATE_ALARM", arguments: [
            "id": .string(alarmID),
            "enabled": .bool(true),
            "hour": .int(8),
            "minute": .int(15),
            "title": .string("站会提醒"),
            "stopAlerting": .bool(true),
        ])
        try require(toggledOn.ok && mockScheduler.live.count == 1 &&
                    reloaded.alarms.first?.timeLabel == "08:15" &&
                    reloaded.alarms.first?.title == "站会提醒" &&
                    mockScheduler.stopped.count == 1,
                    "Re-enabling, stopping alerting and updating fields apply in one call")

        mockScheduler.live.removeAll()
        reloaded.refresh()
        try require(reloaded.alarms.first?.enabled == false && reloaded.alarms.first?.state == "inactive",
                    "Reconciliation marks disappeared system alarms inactive")

        let deleted = await reloaded.execute(tool: "PHONE_DELETE_ALARM", arguments: ["id": .string(alarmID)])
        try require(deleted.ok && reloaded.alarms.isEmpty, "Deleting an alarm removes it from the ledger")

        let legacyState = try JSONDecoder().decode(LocalState.self, from: Data("{}".utf8))
        try require(legacyState.phoneApps.isEmpty && legacyState.phoneInstallId == nil && !legacyState.phoneRegistered,
                    "Legacy LocalState decodes phone fields cleanly")
        var state = LocalState()
        state.phoneApps = ["calendar", "location"]
        state.phoneInstallId = "install-12345678"
        state.phoneRegistered = true
        let roundTripped = try JSONDecoder().decode(LocalState.self, from: try JSONEncoder().encode(state))
        try require(roundTripped.phoneApps == ["calendar", "location"] &&
                    roundTripped.phoneInstallId == "install-12345678" &&
                    roundTripped.phoneRegistered,
                    "LocalState round-trips phone settings")

        let workspace = Workspace(server: Server(connection: example), file: nil, alarmScheduler: mockScheduler)
        workspace.local.phoneApps = ["calendar", "messages"]
        workspace.phoneBridge.setPermissionOverride(.denied, for: .calendar)
        workspace.phoneBridge.setPermissionOverride(.authorized(grant: "send"), for: .messages)
        try require(workspace.phoneBridge.activeCapabilities(in: workspace) == ["messages": "send"],
                    "PhoneBridge only advertises capabilities that are both user-enabled and OS-authorized")

        var sentMessage: ([String], String)?
        workspace.phoneBridge.messageSender = { recipients, text in
            sentMessage = (recipients, text)
            return .success(.object(["status": .string("sent")]))
        }
        let backgroundReply = await workspace.phoneBridge.execute(
            PhoneJobDelivery(id: "j1", tool: "PHONE_SEND_MESSAGE", arguments: ["to": .string("+8613800138000"), "text": .string("你好")], expiresAt: .nowMS + 30_000),
            in: workspace
        )
        try require(!backgroundReply.ok && backgroundReply.code == "foreground_required",
                    "PHONE_SEND_MESSAGE requires MausBot to be active in the foreground")
        workspace.foreground = true
        let foregroundReply = await workspace.phoneBridge.execute(
            PhoneJobDelivery(id: "j2", tool: "PHONE_SEND_MESSAGE", arguments: ["to": .string("+8613800138000"), "text": .string("你好")], expiresAt: .nowMS + 30_000),
            in: workspace
        )
        try require(foregroundReply.ok && sentMessage?.0 == ["+8613800138000"] && sentMessage?.1 == "你好",
                    "PHONE_SEND_MESSAGE delegates to the foreground message sheet")

        let samplePNG: Data = try {
            guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                  let ctx = CGContext(
                      data: nil, width: 400, height: 300, bitsPerComponent: 8, bytesPerRow: 0,
                      space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                  ),
                  let cgImage = ctx.makeImage() else {
                throw ContractError(description: "Failed to build test CGImage")
            }
            let out = NSMutableData()
            guard let dest = CGImageDestinationCreateWithData(out as CFMutableData, "public.png" as CFString, 1, nil) else {
                throw ContractError(description: "Failed to build PNG destination")
            }
            CGImageDestinationAddImage(dest, cgImage, nil)
            guard CGImageDestinationFinalize(dest) else {
                throw ContractError(description: "Failed to finalize PNG")
            }
            return out as Data
        }()
        try require(PhonePhotosExecutor.isValidImageData(samplePNG) && !PhonePhotosExecutor.isValidImageData(Data("bad".utf8)),
                    "Image validator sniffs real image containers")
        guard let thumbJPEG = PhonePhotosExecutor.downsampleJPEG(data: samplePNG, maxDimension: 256),
              let thumbSrc = CGImageSourceCreateWithData(thumbJPEG as CFData, nil),
              let thumbImg = CGImageSourceCreateImageAtIndex(thumbSrc, 0, nil) else {
            throw ContractError(description: "downsampleJPEG failed")
        }
        try require(thumbImg.width == 256 && thumbImg.height == 192,
                    "downsampleJPEG scales preserving aspect ratio to maxDimension")

        @MainActor final class MockPhotoBackend: PhonePhotoBackend {
            var state: PhonePermissionState = .authorized(grant: "full")
            var jpegToExport: Data
            var savedAlbum: String?
            var deletedIDs: [String] = []
            var cancelDelete = false

            init(jpeg: Data) { self.jpegToExport = jpeg }
            func permissionState() -> PhonePermissionState { state }
            func requestAccess() async -> Bool { true }
            func listAlbums() throws -> [PhonePhotoAlbumSnapshot] {
                [PhonePhotoAlbumSnapshot(id: "alb-1", title: "Screenshots", kind: "smart", writable: false, count: 3)]
            }
            func listPhotos(_ query: PhonePhotoListQuery) throws -> (items: [PhonePhotoItemSnapshot], totalMatched: Int) {
                let item = PhonePhotoItemSnapshot(
                    id: "asset-001", mediaType: "photo", subtypes: ["screenshot"],
                    createdAt: Date(timeIntervalSince1970: 1_760_000_000),
                    width: 1179, height: 2556, durationSeconds: nil,
                    isFavorite: false, latitude: nil, longitude: nil
                )
                return ([item], 1)
            }
            func exportPhotoJPEG(id: String, maxDimension: Int) async throws -> (item: PhonePhotoItemSnapshot, jpeg: Data) {
                let item = PhonePhotoItemSnapshot(
                    id: id, mediaType: "photo", subtypes: [], createdAt: nil,
                    width: 256, height: 192, durationSeconds: nil, isFavorite: false, latitude: nil, longitude: nil
                )
                return (item, jpegToExport)
            }
            func savePhoto(data: Data, albumTitle: String?) async throws -> (id: String, album: String?) {
                savedAlbum = albumTitle
                return ("saved-001", albumTitle)
            }
            func updatePhoto(id: String, favorite: Bool?, addToAlbum: String?) async throws -> PhonePhotoItemSnapshot {
                PhonePhotoItemSnapshot(
                    id: id, mediaType: "photo", subtypes: [], createdAt: nil,
                    width: 256, height: 192, durationSeconds: nil,
                    isFavorite: favorite ?? false, latitude: nil, longitude: nil
                )
            }
            func deletePhotos(ids: [String]) async throws -> [String] {
                if cancelDelete { throw PhonePhotoError.denied("User cancelled") }
                deletedIDs = ids
                return ids
            }
        }

        let mockPhotos = MockPhotoBackend(jpeg: thumbJPEG)
        let photosExec = PhonePhotosExecutor(backend: mockPhotos)
        var uploadedBytes: Data?
        let gotPhoto = await photosExec.execute(
            tool: "PHONE_GET_PHOTO",
            arguments: ["id": .string("asset-001"), "maxDimension": .int(512), "uploadPath": .string("phones/self/media/tok1")],
            foreground: false,
            uploadMedia: { _, bytes, _ in uploadedBytes = bytes }
        )
        try require(gotPhoto.ok && uploadedBytes == thumbJPEG, "PHONE_GET_PHOTO exports and uploads downsampled JPEG")

        let savedPhoto = await photosExec.execute(
            tool: "PHONE_SAVE_PHOTO",
            arguments: ["assetPath": .string("phones/self/media/tok2"), "album": .string("MausBot")],
            foreground: false,
            downloadMedia: { _ in samplePNG }
        )
        try require(savedPhoto.ok && mockPhotos.savedAlbum == "MausBot", "PHONE_SAVE_PHOTO downloads and saves into target album")

        let bgDelete = await photosExec.execute(
            tool: "PHONE_DELETE_PHOTOS",
            arguments: ["ids": .array([.string("asset-001")])],
            foreground: false
        )
        try require(!bgDelete.ok && bgDelete.code == "foreground_required",
                    "PHONE_DELETE_PHOTOS requires foreground confirmation")
        mockPhotos.cancelDelete = true
        let cancelledDelete = await photosExec.execute(
            tool: "PHONE_DELETE_PHOTOS",
            arguments: ["ids": .array([.string("asset-001")])],
            foreground: true
        )
        try require(!cancelledDelete.ok && cancelledDelete.code == "denied",
                    "PHONE_DELETE_PHOTOS reports denied when user cancels the iOS confirmation alert")
        mockPhotos.cancelDelete = false
        let fgDelete = await photosExec.execute(
            tool: "PHONE_DELETE_PHOTOS",
            arguments: ["ids": .array([.string("asset-001")])],
            foreground: true
        )
        try require(fgDelete.ok && mockPhotos.deletedIDs == ["asset-001"],
                    "PHONE_DELETE_PHOTOS succeeds in foreground when confirmed")

        let shortcutsURL = tempFolder.appending(path: "shortcuts.json")
        let shortcutsExec = PhoneShortcutsExecutor(ledgerURL: shortcutsURL)
        shortcutsExec.canOpenShortcutsApp = { true }
        try shortcutsExec.saveShortcut(
            name: "Morning Brief",
            summary: "Read morning summary",
            inputHint: "date",
            returnsOutput: true,
            confirmBeforeRun: true
        )
        try shortcutsExec.saveShortcut(
            name: "Open Home Nav",
            summary: "Start navigation",
            inputHint: "",
            returnsOutput: false,
            confirmBeforeRun: false
        )
        var duplicateRejected = false
        do {
            try shortcutsExec.saveShortcut(name: "morning brief", summary: "", inputHint: "", returnsOutput: false, confirmBeforeRun: false)
        } catch { duplicateRejected = true }
        try require(duplicateRejected, "Shortcut ledger rejects duplicate case-insensitive names")

        let reloadedShortcuts = PhoneShortcutsExecutor(ledgerURL: shortcutsURL)
        reloadedShortcuts.canOpenShortcutsApp = { true }
        try require(reloadedShortcuts.shortcuts.count == 2, "Shortcut allowlist persists across reloads")

        let unlistedReply = await reloadedShortcuts.execute(
            tool: "PHONE_RUN_SHORTCUT",
            arguments: ["name": .string("Delete Everything")],
            foreground: true
        )
        try require(!unlistedReply.ok && unlistedReply.code == "denied",
                    "Unlisted shortcuts are refused by the allowlist")

        let bgShortcut = await reloadedShortcuts.execute(
            tool: "PHONE_RUN_SHORTCUT",
            arguments: ["name": .string("Morning Brief")],
            foreground: false
        )
        try require(!bgShortcut.ok && bgShortcut.code == "foreground_required",
                    "Shortcuts require MausBot to be active in the foreground")

        var openedURLs: [URL] = []
        reloadedShortcuts.urlOpener = { url in
            openedURLs.append(url)
            if let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
               let successRaw = comps.queryItems?.first(where: { $0.name == "x-success" })?.value,
               var successComps = URLComponents(string: successRaw) {
                var forged = successComps
                forged.queryItems = (forged.queryItems ?? []).map {
                    $0.name == "nonce" ? URLQueryItem(name: "nonce", value: "forged") : $0
                }
                if let forgedURL = forged.url {
                    _ = reloadedShortcuts.handleCallbackURL(forgedURL)
                }
                successComps.queryItems = (successComps.queryItems ?? []) + [URLQueryItem(name: "result", value: "Sunny 24C")]
                if let validURL = successComps.url {
                    Task { @MainActor in
                        _ = reloadedShortcuts.handleCallbackURL(validURL)
                    }
                }
            }
            return true
        }

        let expiredShortcut = await reloadedShortcuts.execute(
            tool: "PHONE_RUN_SHORTCUT",
            arguments: ["name": .string("Morning Brief")],
            foreground: true,
            expiresAt: .nowMS - 100
        )
        try require(!expiredShortcut.ok && expiredShortcut.code == "timeout",
                    "Expired shortcut jobs fail before prompting or opening Shortcuts")

        reloadedShortcuts.confirmationHandler = { _, _, _ in false }
        let declinedShortcut = await reloadedShortcuts.execute(
            tool: "PHONE_RUN_SHORTCUT",
            arguments: ["name": .string("Morning Brief"), "input": .string("today")],
            foreground: true
        )
        try require(!declinedShortcut.ok && declinedShortcut.code == "denied" && openedURLs.isEmpty,
                    "Declining shortcut confirmation aborts execution without opening Shortcuts")

        var confirmedName: String?
        var confirmedInput: String?
        var confirmedBudget: TimeInterval = 0
        reloadedShortcuts.confirmationHandler = { name, input, budget in
            confirmedName = name
            confirmedInput = input
            confirmedBudget = budget
            return true
        }
        let callbackReply = await reloadedShortcuts.execute(
            tool: "PHONE_RUN_SHORTCUT",
            arguments: ["name": .string("Morning Brief"), "input": .string("today")],
            foreground: true
        )
        try require(confirmedName == "Morning Brief" && confirmedInput == "today" && confirmedBudget > 0,
                    "Shortcuts with confirmBeforeRun pass name, input and timeout budget to confirmation")
        if case .object(let payload)? = callbackReply.result {
            try require(callbackReply.ok && payload.string("status") == "completed" && payload.string("output") == "Sunny 24C",
                        "Shortcut x-callback-url verifies cryptographic nonce and returns output")
        } else {
            throw ContractError(description: "Expected completed shortcut payload")
        }

        let launchOnlyReply = await reloadedShortcuts.execute(
            tool: "PHONE_RUN_SHORTCUT",
            arguments: ["name": .string("Open Home Nav")],
            foreground: true
        )
        try require(launchOnlyReply.ok && openedURLs.last?.host == "run-shortcut",
                    "Fire-and-forget shortcuts use shortcuts://run-shortcut and return immediately")
    }

    @MainActor static func phoneFixture(at path: String) async throws {
        struct Fixture: Decodable {
            struct ToolSpec: Decodable { let name: String }
            struct ToolsList: Decodable { let tools: [ToolSpec] }
            struct Registration: Decodable { let capabilities: [String: String] }
            let registration: Registration
            let frames: [Event]
            let jobs: [PhoneJobDelivery]
            let toolsList: ToolsList
        }
        let data = try Data(contentsOf: URL(filePath: path))
        let fixture = try WireJSON.decode(Fixture.self, from: data)
        try require(!fixture.frames.isEmpty && fixture.frames.allSatisfy { $0.deviceJob != nil },
                    "Shared phone-jobs.json frames decode as device.job events")
        try require(fixture.registration.capabilities.keys.allSatisfy { PhoneCapabilityKind(rawValue: $0) != nil },
                    "Shared phone-jobs.json capabilities match PhoneCapabilityKind")
        try require(fixture.toolsList.tools.count == 21 && fixture.jobs.count == 21,
                    "Shared phone-jobs.json covers all 21 MCP phone tools")

        @MainActor final class FixtureAlarmScheduler: PhoneAlarmScheduler {
            var live: [UUID: SystemAlarmSnapshot] = [:]
            func permissionState() -> PhonePermissionState { .authorized(grant: "full") }
            func requestAccess() async -> Bool { true }
            func liveAlarms() throws -> [SystemAlarmSnapshot] { Array(live.values) }
            func schedule(_ record: PhoneAlarmRecord) async throws {
                live[record.id] = SystemAlarmSnapshot(
                    id: record.id, hour: record.hour, minute: record.minute,
                    weekdays: record.weekdays, state: "scheduled"
                )
            }
            func cancel(id: UUID) throws { live.removeValue(forKey: id) }
            func stop(id: UUID) throws {}
        }

        @MainActor final class FixturePhotoBackend: PhonePhotoBackend {
            func permissionState() -> PhonePermissionState { .authorized(grant: "full") }
            func requestAccess() async -> Bool { true }
            func listAlbums() throws -> [PhonePhotoAlbumSnapshot] { [] }
            func listPhotos(_ query: PhonePhotoListQuery) throws -> (items: [PhonePhotoItemSnapshot], totalMatched: Int) { ([], 0) }
            func exportPhotoJPEG(id: String, maxDimension: Int) async throws -> (item: PhonePhotoItemSnapshot, jpeg: Data) {
                throw PhonePhotoError.notFound("Fixture asset")
            }
            func savePhoto(data: Data, albumTitle: String?) async throws -> (id: String, album: String?) { ("saved-1", albumTitle) }
            func updatePhoto(id: String, favorite: Bool?, addToAlbum: String?) async throws -> PhonePhotoItemSnapshot {
                PhonePhotoItemSnapshot(id: id, mediaType: "photo", subtypes: [], createdAt: nil, width: 100, height: 100, durationSeconds: nil, isFavorite: favorite ?? false, latitude: nil, longitude: nil)
            }
            func deletePhotos(ids: [String]) async throws -> [String] { ids }
        }

        let fixtureScheduler = FixtureAlarmScheduler()
        let workspace = Workspace(
            server: Server(connection: example),
            file: nil,
            alarmScheduler: fixtureScheduler,
            photoBackend: FixturePhotoBackend()
        )
        for spec in fixture.toolsList.tools {
            let gated = await workspace.phoneBridge.execute(
                PhoneJobDelivery(id: "gate-" + spec.name, tool: spec.name, arguments: [:], expiresAt: .nowMS + 30_000),
                in: workspace
            )
            try require(gated.code == "denied", "PhoneBridge recognizes MCP tool \(spec.name)")
        }

        for kind in PhoneCapabilityKind.allCases {
            workspace.local.phoneApps.insert(kind.rawValue)
            workspace.phoneBridge.setPermissionOverride(.authorized(grant: "full"), for: kind)
        }
        workspace.foreground = true
        workspace.phoneBridge.messageSender = { recipients, text in
            .success(.object(["status": .string("sent"), "recipients": .array(recipients.map(PhoneJSON.string)), "text": .string(text)]))
        }
        workspace.phoneBridge.shortcuts.canOpenShortcutsApp = { true }
        workspace.phoneBridge.shortcuts.urlOpener = { url in
            if let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
               let successRaw = comps.queryItems?.first(where: { $0.name == "x-success" })?.value,
               let cb = URL(string: successRaw) {
                Task { @MainActor in _ = workspace.phoneBridge.shortcuts.handleCallbackURL(cb) }
            }
            return true
        }
        try workspace.phoneBridge.shortcuts.saveShortcut(
            name: "Morning Brief",
            summary: "Fixture shortcut",
            inputHint: "",
            returnsOutput: true,
            confirmBeforeRun: false
        )
        if let seedID = UUID(uuidString: "00000000-0000-0000-0000-000000000730") {
            let seeded = PhoneAlarmRecord(
                id: seedID, title: "Seed", hour: 7, minute: 30,
                weekdays: [], snoozeMinutes: 9, enabled: true, state: "scheduled", updatedAt: .nowMS
            )
            fixtureScheduler.live[seedID] = SystemAlarmSnapshot(id: seedID, hour: 7, minute: 30, weekdays: [], state: "scheduled")
            workspace.phoneBridge.alarms.seedPreview([seeded])
        }
        for job in fixture.jobs {
            let reply = await workspace.phoneBridge.execute(job, in: workspace)
            if job.tool.contains("ALARM") || job.tool == "PHONE_SEND_MESSAGE" || job.tool.contains("SHORTCUT") ||
               job.tool == "PHONE_LIST_ALBUMS" || job.tool == "PHONE_LIST_PHOTOS" ||
               job.tool == "PHONE_UPDATE_PHOTO" || job.tool == "PHONE_DELETE_PHOTOS" {
                try require(reply.ok, "Fixture job \(job.tool) executes cleanly")
            } else if job.tool == "PHONE_GET_PHOTO" || job.tool == "PHONE_SAVE_PHOTO" {
                let err = reply.error ?? ""
                try require(err.contains("media") && reply.code != "unsupported",
                            "Fixture media job \(job.tool) passes argument validation and awaits server media token")
            } else {
                try require(reply.ok || reply.code == "denied" || reply.code == "not_found",
                            "Fixture calendar job \(job.tool) passes argument schema validation")
            }
        }
    }

    @MainActor static func engineRemainingQuota() throws {
        let service = EngineService()
        service.limits = EngineLimits(checkedAt: 1, engines: [
            .init(engine: "claude", name: "Claude", usedPercent: 32),
            .init(engine: "antigravity", name: "Antigravity", window: "5-hour", usedPercent: 11, windows: [
                .init(window: "5-hour", usedPercent: 11, meter: "Gemini Models"),
                .init(window: "weekly", usedPercent: 8, meter: "Gemini Models"),
                .init(window: "5-hour", usedPercent: 100, meter: "Claude and GPT models"),
                .init(window: "weekly", usedPercent: 100, meter: "Claude and GPT models")
            ], driver: "antigravity", meter: "Gemini Models"),
            .init(engine: "agy-work", name: "Work AGY", window: "weekly", usedPercent: 100, windows: [
                .init(window: "5-hour", usedPercent: 30, meter: "Gemini Models"),
                .init(window: "weekly", usedPercent: 25, meter: "Gemini Models"),
                .init(window: "weekly", usedPercent: 95, meter: "Gemini Argon models")
            ], driver: "antigravity"),
            .init(engine: "agy-blocked", name: "Blocked AGY", window: "weekly", usedPercent: 100, blocked: true, windows: [
                .init(window: "weekly", usedPercent: 8, meter: "Gemini Models")
            ], driver: "antigravity")
        ])
        service.plan = ProviderPlan(providers: [
            .init(id: "claude", name: "Claude", plan: "Pro", ok: true,
                  fiveHour: .init(available: true, remainingPercent: 10)),
            .init(id: "antigravity-plan", name: "Gemini", plan: "Pro", ok: true,
                  fiveHour: .init(available: true, remainingPercent: 50, meter: "Gemini Models"),
                  weekly: .init(available: true, remainingPercent: 0, meter: "Claude and GPT models"),
                  models: [
                    .init(name: "Gemini Models", windows: [.init(label: "5-hour", remainingPercent: 50), .init(label: "Weekly", remainingPercent: 91.6)]),
                    .init(name: "Claude and GPT models", windows: [.init(label: "5-hour", remainingPercent: 100), .init(label: "Weekly", remainingPercent: 0)])
                  ], driver: "antigravity"),
            .init(id: "antigravity-single", name: "Gemini", plan: "Pro", ok: true,
                  fiveHour: .init(available: true, remainingPercent: 50),
                  weekly: .init(available: true, remainingPercent: 61.6), driver: "antigravity"),
            .init(id: "failed", name: "Failed", plan: "Pro", ok: false,
                  fiveHour: .init(available: true, remainingPercent: 40)),
            .init(id: "extra-only", name: "Spend", plan: "Max", ok: true,
                  fiveHour: .init(available: false, remainingPercent: 5),
                  extra: [.init(label: "Monthly", remainingPercent: 47.2)]),
            .init(id: "models-only", name: "Models", plan: "Pro", ok: true,
                  models: [.init(name: "Pro", windows: [.init(label: "Daily", remainingPercent: 28.4), .init(label: "Weekly", remainingPercent: 55)])]),
            .init(id: "unavailable", name: "Other", plan: nil, ok: true,
                  fiveHour: .init(available: false, remainingPercent: 5))
        ])
        try require(service.remaining(for: "claude") == 68, "Claude remaining")
        try require(service.remaining(for: "antigravity") == 92, "Antigravity uses Gemini Models weekly from limits")
        try require(service.remaining(for: "agy-work") == 75, "Custom Antigravity instance uses exact Gemini Models weekly")
        try require(service.remaining(for: "agy-blocked") == 0, "Blocked Antigravity stays 0")
        try require(service.remaining(for: "antigravity-plan") == 92, "Multi-group Antigravity plan uses Gemini Models weekly")
        try require(service.remaining(for: "antigravity-single") == 62, "Single-group Antigravity plan uses weekly over tighter 5-hour")
        try require(service.remaining(for: "failed") == nil, "Failed plan returns nil")
        try require(service.remaining(for: "extra-only") == 47, "Extra-only remaining")
        try require(service.remaining(for: "models-only") == 28, "Models-only remaining")
        try require(service.remaining(for: "unavailable") == nil, "Unavailable returns nil")
        try require(service.remaining(for: "missing") == nil, "Missing returns nil")

        let wire = """
        {"checkedAt":10,"engines":[{"engine":"antigravity","name":"Antigravity","driver":"antigravity","meter":"Gemini Models","window":"weekly","usedPercent":8,"resetsAt":20,"blocked":false,"windows":[{"window":"5-hour","usedPercent":11,"resetsAt":15,"meter":"Gemini Models"},{"window":"weekly","usedPercent":8,"resetsAt":20,"meter":"Gemini Models"},{"window":"5-hour","usedPercent":100,"resetsAt":15,"meter":"Claude and GPT models"},{"window":"weekly","usedPercent":100,"resetsAt":20,"meter":"Claude and GPT models"}]}]}
        """
        let decoded = try JSONDecoder().decode(EngineLimits.self, from: Data(wire.utf8))
        try require(decoded.engines.first?.remaining == 92, "Decoded wire EngineLimits uses Gemini Models weekly")
    }

    @MainActor static func browser() throws {
        try require(BrowserAddress.resolve("   ") == nil, "Empty browser address is ignored")
        try require(BrowserAddress.resolve("secure.ctrip.com") == "https://secure.ctrip.com/", "Bare domain resolves to HTTPS")
        try require(BrowserAddress.resolve("https://example.com/docs?q=1") == "https://example.com/docs?q=1", "Explicit HTTPS URL kept")
        try require(BrowserAddress.resolve("localhost:3000/app") == "http://localhost:3000/app", "Loopback resolves to HTTP")
        try require(BrowserAddress.resolve("127.0.0.1:8080") == "http://127.0.0.1:8080/", "IPv4 loopback resolves to HTTP")
        for blocked in ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "chrome://settings", "https://user:pass@example.com"] {
            try require(BrowserAddress.resolve(blocked) == nil, "Unsafe browser address rejected: \(blocked)")
        }
        let search = BrowserAddress.resolve("C++ & Swift 浏览器")
        try require(search?.hasPrefix("https://duckduckgo.com/?q=") == true && search?.contains("C%2B%2B") == true && search?.contains("%26") == true,
                    "Search phrase encodes reserved query characters")
        try require(BrowserAddress.hostLabel("https://www.secure.ctrip.com:8443/login") == "secure.ctrip.com:8443", "Host label strips www and keeps port")
        try require(BrowserAddress.displayAddress("about:blank") == "", "Blank page hides about:blank in address field")
        try require(BrowserAddress.resolve(String(repeating: "测", count: 1200)) == nil,
                    "Oversized search queries exceeding 8192 encoded bytes reject locally")

        let depicted = BrowserGeometry.frameViewport(imageWidth: 1280, imageHeight: 577, deviceWidth: 1280, deviceHeight: 720)
        try require(depicted == CGSize(width: 1280, height: 577), "Frame viewport uses depicted height when window differs")
        let retina = BrowserGeometry.frameViewport(imageWidth: 2560, imageHeight: 1600, deviceWidth: 1280, deviceHeight: 800)
        try require(retina == CGSize(width: 1280, height: 800), "Retina frame preserves logical CSS viewport")

        let fitted = CGSize(width: 400, height: 200)
        let vp = CGSize(width: 1280, height: 640)
        try require(BrowserGeometry.mapFromFittedImage(point: CGPoint(x: 200, y: -10), fittedSize: fitted, viewport: vp, clamp: false) == nil,
                    "Taps outside the fitted image bounds never click the remote page")
        let clamped = BrowserGeometry.mapFromFittedImage(point: CGPoint(x: 200, y: -10), fittedSize: fitted, viewport: vp, clamp: true)
        try require(clamped?.x == 640 && clamped?.y == 0, "Drag continuation clamps to page edge")
        let center = BrowserGeometry.mapFromFittedImage(point: CGPoint(x: 200, y: 100), fittedSize: fitted, viewport: vp, clamp: false)
        try require(center?.x == 640 && center?.y == 320 && center?.scale == 3.2, "Center tap maps to exact CSS pixel and scale")

        var sse = SSEFrameParser()
        try require(try sse.receive("event: ready") == nil, "Incomplete SSE frame waits for blank line")
        try require(try sse.receive(#"data: {"viewerId":"v1","inputBatch":16}"#) == nil, "SSE data buffered until terminator")
        let frame = try sse.receive("")
        try require(frame?.event == "ready", "Named SSE event preserved")
        let ready = frame.flatMap { BrowserLiveEvent.parse(name: $0.event, data: $0.data) }
        try require(ready == .ready(viewerId: "v1", inputBatch: 16), "Parsed ready viewer ID and batch limit")
        let controlEvent = BrowserLiveEvent.parse(
            name: "control",
            data: Data(#"{"held":true,"owned":true,"controlling":true,"dialog":{"type":"confirm","message":"Continue?","defaultValue":""}}"#.utf8)
        )
        try require(controlEvent == .control(BrowserControlState(
            held: true,
            owned: true,
            controlling: true,
            dialog: BrowserDialog(type: "confirm", message: "Continue?", defaultValue: "")
        )), "Parsed control state and remote JS dialog")

        var queue = BrowserActionQueue()
        _ = queue.enqueue(BrowserActionPayload(fields: [
            "type": .string("input_mouse"), "eventType": .string("mouseWheel"),
            "x": .double(100), "y": .double(100), "button": .string("none"),
            "deltaX": .double(10), "deltaY": .double(25), "modifiers": .int(0)
        ]))
        _ = queue.enqueue(BrowserActionPayload(fields: [
            "type": .string("input_mouse"), "eventType": .string("mouseWheel"),
            "x": .double(100), "y": .double(100), "button": .string("none"),
            "deltaX": .double(5), "deltaY": .double(35), "modifiers": .int(0)
        ]))
        try require(queue.count == 1, "Consecutive wheel gestures coalesce in queue")
        let singleWheel = queue.dequeueBatch(maxBatch: 1)
        try require(singleWheel?.payload.fields.double("deltaX") == 15 && singleWheel?.payload.fields.double("deltaY") == 60,
                    "Coalesced wheel sums deltas")

        _ = queue.enqueue(BrowserActionPayload(fields: ["type": .string("input_keyboard"), "eventType": .string("char"), "text": .string("a")]))
        _ = queue.enqueue(BrowserActionPayload(fields: ["type": .string("input_keyboard"), "eventType": .string("char"), "text": .string("b")]))
        let unbatched = queue.dequeueBatch(maxBatch: 1)
        try require(unbatched?.payload.type == "input_keyboard" && queue.count == 1, "maxBatch=1 never emits input_batch")
        _ = queue.enqueue(BrowserActionPayload(fields: ["type": .string("input_keyboard"), "eventType": .string("char"), "text": .string("c")]))
        let batched = queue.dequeueBatch(maxBatch: 8)
        try require(batched?.payload.type == "input_batch" && queue.isEmpty, "maxBatch>1 emits input_batch for batchable inputs")

        _ = queue.enqueue(BrowserActionPayload(fields: ["type": .string("input_mouse"), "eventType": .string("mousePressed"), "button": .string("left")]))
        _ = queue.enqueue(BrowserActionPayload(fields: ["type": .string("input_mouse"), "eventType": .string("mouseReleased"), "button": .string("left")]))
        let pressBatch = queue.dequeueBatch(maxBatch: 8)
        queue.halt(failedBatch: pressBatch?.raw ?? [])
        try require(queue.count == 1 && queue.dequeueBatch(maxBatch: 8)?.payload.eventType == "mouseReleased",
                    "Failed input_batch salvages unsent mouseReleased/keyUp events")
        queue.resetHaltIfDrained()

        _ = queue.enqueue(BrowserActionPayload(fields: ["type": .string("back")]))
        _ = queue.enqueue(BrowserActionPayload(fields: ["type": .string("navigate"), "url": .string("https://example.com/")]))
        try require(queue.dropStaleAfterWait() && queue.count == 1 && queue.dequeueBatch(maxBatch: 1)?.payload.type == "navigate",
                    "Wait during takeover drops relative actions and keeps absolute navigation")
        try require(!queue.dropStaleAfterWait(), "Empty queue after takeover wait does not trigger stale banner")

        try require(BrowserUnavailable.classify(ClientError.server(403, "browser control is off for this device"), companion: true) == .companionPermissionOff,
                    "Companion 403 maps to browser permission prompt")
        try require(BrowserUnavailable.classify(ClientError.server(409, "Enable this bot's browser in its profile first."), companion: false) == .disabledOnBot,
                    "409 disabled browser maps to disabledOnBot")
        try require(BrowserUnavailable.classify(ClientError.server(503, "Install the browser first."), companion: false) == .engineMissing,
                    "503 missing engine maps to engineMissing")

        #if DEBUG || VERIFICATION
        let session = BrowserSession(botID: "maus", botName: "MausBot", server: Server(connection: example), preview: true)
        session.start()
        try require(session.phase == .live && !session.isControlling && session.pill == .watching,
                    "Browser starts in in-page watch state")
        let initialURL = session.currentURL
        session.tapPage(at: BrowserPagePoint(x: 120, y: 120, scale: 1))
        try require(!session.isControlling && session.currentURL == initialURL,
                    "Canvas taps while watching stay read-only")
        try require(!session.sendText("未接管"), "sendText returns false while watching")
        try require(!session.navigate(to: "htp://bad") && session.banner != nil,
                    "Invalid URL rejected locally with banner and false return")
        session.takeControl()
        try require(session.isControlling && session.pill == .yours,
                    "Takeover completes directly in-page without full-screen state")
        try require(session.navigate(to: "airjelly-team.com") && session.banner == nil,
                    "Valid navigation clears banner and returns true")
        try require(session.currentURL == "https://airjelly-team.com/", "In-page navigation updates active tab URL")
        session.newTab(url: "localhost:8080/health")
        try require(session.tabs.count == 3 && session.currentURL == "http://localhost:8080/health",
                    "Opening a new tab selects it")
        session.toggleKeyboardBar(secret: true)
        try require(session.showingKeyboardBar && session.secretInputMode, "Secret typing bar opens in-page")
        try require(session.sendText("你好世界X"), "sendText returns true while controlling")
        session.sendKey(.backspace)
        session.sendKey(.enter)
        session.tapPage(at: BrowserPagePoint(x: 240, y: 180, scale: 1))
        try require(session.frame != nil, "Showcase browser renders updated CGImage frame")
        session.handBack()
        try require(!session.isControlling && !session.showingKeyboardBar && !session.secretInputMode && session.pill == .watching,
                    "Handing back returns to watch mode in-page and closes secret input")
        session.stop()
        #endif
    }

    private actor LoopbackStub {
        enum Mode: Sendable {
            case stall
            case busy
            case handshake(P256.KeyAgreement.PrivateKey, String)
        }

        private let listener: NWListener
        private let queue = DispatchQueue(label: "app.mausbot.test.stub")
        private var sockets: [NWConnection] = []
        private let mode: Mode
        var acceptedCount: Int { sockets.count }

        init(mode: Mode) throws {
            self.mode = mode
            let params = NWParameters.tcp
            params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
            listener = try NWListener(using: params)
        }

        func start() async throws -> UInt16 {
            try await withCheckedThrowingContinuation { (ready: CheckedContinuation<UInt16, Error>) in
                final class Once: @unchecked Sendable { var done = false }
                let once = Once()
                listener.stateUpdateHandler = { [listener] state in
                    guard !once.done else { return }
                    switch state {
                    case .ready:
                        if let port = listener.port?.rawValue {
                            once.done = true
                            ready.resume(returning: port)
                        }
                    case .failed(let err):
                        once.done = true
                        ready.resume(throwing: err)
                    default: break
                    }
                }
                listener.newConnectionHandler = { [weak self] conn in
                    Task { await self?.accept(conn) }
                }
                listener.start(queue: queue)
            }
        }

        private func accept(_ conn: NWConnection) {
            sockets.append(conn)
            conn.start(queue: queue)
            if case .stall = mode { return }
            readUpgrade(conn, buffer: Data())
        }

        private func readUpgrade(_ conn: NWConnection, buffer: Data) {
            conn.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] chunk, _, _, error in
                guard error == nil, let chunk, !chunk.isEmpty else { return }
                let next = buffer + chunk
                if let end = next.range(of: Data("\r\n\r\n".utf8)) {
                    let head = String(decoding: next[..<end.lowerBound], as: UTF8.self)
                    let key = head.components(separatedBy: "\r\n").compactMap { line -> String? in
                        let parts = line.split(separator: ":", maxSplits: 1)
                        guard parts.count == 2, parts[0].lowercased() == "sec-websocket-key" else { return nil }
                        return String(parts[1]).trimmed
                    }.first ?? ""
                    let magic = key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
                    let digest = Data(Insecure.SHA1.hash(data: Data(magic.utf8))).base64EncodedString()
                    let reply = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
                        "Sec-WebSocket-Protocol: omb-e2e.v1\r\nSec-WebSocket-Accept: \(digest)\r\n\r\n"
                    let rest = Data(next[end.upperBound...])
                    Task { await self?.upgraded(conn, head: Data(reply.utf8), trailing: rest) }
                } else if next.count < 8192 {
                    Task { await self?.readUpgrade(conn, buffer: next) }
                }
            }
        }

        private func upgraded(_ conn: NWConnection, head: Data, trailing: Data) {
            switch mode {
            case .stall:
                break
            case .busy:
                var payload = head
                payload.append(contentsOf: [0x88, 0x02, 0x11, 0x4D])
                conn.send(content: payload, completion: .contentProcessed { _ in })
            case let .handshake(hostKey, token):
                conn.send(content: head, completion: .contentProcessed { [weak self] error in
                    guard error == nil else { return }
                    Task { await self?.readClientHello(conn, buffer: trailing, hostKey: hostKey, token: token) }
                })
            }
        }

        private func readClientHello(_ conn: NWConnection, buffer: Data, hostKey: P256.KeyAgreement.PrivateKey, token: String) {
            if let opening = Self.decodeMaskedFrame(buffer),
               let frame = try? Self.respondHandshake(opening: opening, hostKey: hostKey, token: token) {
                conn.send(content: frame, completion: .contentProcessed { _ in })
                return
            }
            conn.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] chunk, _, _, error in
                guard error == nil, let chunk, !chunk.isEmpty else { return }
                let next = buffer + chunk
                guard next.count <= 8192 else { return }
                Task { await self?.readClientHello(conn, buffer: next, hostKey: hostKey, token: token) }
            }
        }

        private static func decodeMaskedFrame(_ buffer: Data) -> Data? {
            guard buffer.count >= 6 else { return nil }
            let rawLen = Int(buffer[1] & 0x7F)
            let headerLen: Int
            let payloadLen: Int
            if rawLen < 126 {
                headerLen = 6
                payloadLen = rawLen
            } else if rawLen == 126 {
                guard buffer.count >= 8 else { return nil }
                headerLen = 8
                payloadLen = (Int(buffer[2]) << 8) | Int(buffer[3])
            } else {
                return nil
            }
            guard buffer.count >= headerLen + payloadLen else { return nil }
            let mask = Array(buffer[(headerLen - 4)..<headerLen])
            let masked = buffer[headerLen..<(headerLen + payloadLen)]
            return Data(masked.enumerated().map { $0.element ^ mask[$0.offset % 4] })
        }

        private static func respondHandshake(opening: Data, hostKey: P256.KeyAgreement.PrivateKey, token: String) throws -> Data {
            func mac(_ k: Data, _ m: Data) -> Data {
                Data(HMAC<SHA256>.authenticationCode(for: m, using: SymmetricKey(data: k)))
            }
            func derive(_ chain: Data, _ input: Data, count: Int = 2) -> [Data] {
                let temp = mac(chain, input)
                var last = Data()
                return (1...count).map { last = mac(temp, last + [UInt8($0)]); return last }
            }
            let peer = hostKey.publicKey.x963Representation
            let psk = PhoneSecrets(token: token, key: peer, host: nil).psk
            let initial = Data("Noise_NKpsk0_P256_AESGCM_SHA256".utf8) + [0]
            let prologue = Data("omb-e2e/1".utf8) + [0, PhoneHandshake.Route.direct.rawValue]
            var digest = Data(SHA256.hash(data: initial + prologue))
            digest = Data(SHA256.hash(data: digest + peer))
            let mixed = derive(initial, psk, count: 3)
            digest = Data(SHA256.hash(data: digest + mixed[1]))
            let clientPoint = Data(opening.prefix(65))
            let cipher1 = Data(opening.dropFirst(65))
            digest = Data(SHA256.hash(data: digest + clientPoint))
            let clientKey = try P256.KeyAgreement.PublicKey(x963Representation: clientPoint)
            let secret1 = try hostKey.sharedSecretFromKeyAgreement(with: clientKey).withUnsafeBytes { Data($0) }
            let keys1 = derive(derive(mixed[0], clientPoint)[0], secret1)
            let zeroNonce = try AES.GCM.Nonce(data: Data(repeating: 0, count: 12))
            let box1 = try AES.GCM.SealedBox(nonce: zeroNonce, ciphertext: cipher1.dropLast(16), tag: cipher1.suffix(16))
            let plain1 = try AES.GCM.open(box1, using: SymmetricKey(data: keys1[1]), authenticating: digest)
            let fields = try JSONSerialization.jsonObject(with: plain1) as? [String: Any]
            let connID = fields?["conn"] as? String ?? ""
            let hash1 = Data(SHA256.hash(data: digest + cipher1))
            let serverEph = P256.KeyAgreement.PrivateKey()
            let serverPoint = serverEph.publicKey.x963Representation
            let digest2 = Data(SHA256.hash(data: hash1 + serverPoint))
            let secret2 = try serverEph.sharedSecretFromKeyAgreement(with: clientKey).withUnsafeBytes { Data($0) }
            let keys2 = derive(derive(keys1[0], serverPoint)[0], secret2)
            let ack = try JSONSerialization.data(withJSONObject: ["v": 1, "conn": connID])
            let box2 = try AES.GCM.seal(ack, using: SymmetricKey(data: keys2[1]), nonce: zeroNonce, authenticating: digest2)
            let reply = serverPoint + box2.ciphertext + box2.tag
            var frame = Data([0x82])
            if reply.count < 126 {
                frame.append(UInt8(reply.count))
            } else {
                frame.append(contentsOf: [126, UInt8(reply.count >> 8), UInt8(reply.count & 0xFF)])
            }
            frame.append(reply)
            return frame
        }

        func stop() {
            listener.cancel()
            for socket in sockets { socket.cancel() }
            sockets.removeAll()
        }
    }

    @MainActor static func multiCacheAndTunnelRace() async throws {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = LocalFile(connection: example, directory: folder)
        let server = Server(connection: example)
        let botA = Peer(id: "bot-a", threadId: "thread-a", name: "小满")
        let botB = Peer(id: "bot-b", threadId: "thread-b", name: "小绘")
        let workspace = Workspace(server: server, file: file)
        workspace.peers = [botA, botB]

        let msgA1 = Message(id: "a1", role: "user", kind: "text", text: "小满计划表", at: 10)
        var msgA2 = Message(id: "a2", role: "bot", kind: "text", text: "计划已确认", at: 11, png: "inline-strip")
        let msgB1 = Message(id: "b1", role: "user", kind: "text", text: "小绘配色稿", at: 20)
        let msgB2 = Message(id: "b2", role: "bot", kind: "text", text: "配色已完成", at: 21)

        workspace.open(botA)
        workspace.history.replace(Page(messages: [msgA1, msgA2], hasMore: false))
        workspace.open(botB)
        try require(workspace.local.cached("thread-a")?.messages.count == 2 &&
                    workspace.local.cached("thread-a")?.messages.last?.png == nil &&
                    workspace.local.cached("thread-a")?.hasMore == false,
                    "Switching bots caches the departing conversation immediately without inline PNG data")

        workspace.history.replace(Page(messages: [msgB1, msgB2], hasMore: false))
        let revisionBeforeSame = workspace.history.revision
        workspace.history.replace(Page(messages: [msgB1, msgB2], hasMore: false))
        try require(workspace.history.revision == revisionBeforeSame,
                    "Identical silent refresh page does not bump transcript revision")
        let msgB3 = Message(id: "b3", role: "bot", kind: "text", text: "补充细节", at: 22)
        workspace.history.replace(Page(messages: [msgB1, msgB2, msgB3], hasMore: false))
        try require(workspace.history.revision != revisionBeforeSame && workspace.history.messages.count == 3,
                    "Updated silent refresh page updates messages and bumps revision")

        msgA2.png = nil
        var patchedA2 = msgA2
        patchedA2.text = "计划已更新"
        workspace.accept(patchedA2, in: "thread-a", patch: true)
        try require(workspace.save() && workspace.local.cachedThreads.map(\.thread) == ["thread-b", "thread-a"],
                    "Saving persists multi-conversation cache in MRU order")

        let cold = Workspace(server: server, file: file)
        cold.listVisible = true
        cold.open(botA)
        try require(cold.history.messages == [msgA1, patchedA2] && !cold.history.hasMore && !cold.loading,
                    "Previously visited Bot A renders patched cache immediately offline")

        let unsyncedArrival = Message(id: "a-gap", role: "bot", kind: "text", text: "未同步前到达", at: 99)
        cold.accept(unsyncedArrival, in: "thread-a", patch: false)
        cold.accept(Message(id: "b-gap", role: "bot", kind: "text", text: "后台未同步消息", at: 100), in: "thread-b", patch: false)
        try require(cold.history.messages.last?.id == "a-gap",
                    "Open chat displays incoming SSE message immediately while awaiting resync")
        cold.open(botB)
        try require(cold.local.cached("thread-a")?.messages == [msgA1, patchedA2] &&
                    cold.local.cached("thread-b")?.messages == [msgB1, msgB2, msgB3],
                    "Unsynced pre-page arrivals never write missing-message gaps into offline cache")
        try require(cold.history.messages == [msgB1, msgB2, msgB3] && !cold.history.hasMore && !cold.loading,
                    "Previously visited Bot B also renders its own cache immediately offline")

        let hitsA = cold.localHits(for: SearchScope(query: "计划已更新", thread: nil, online: false))
        let hitsB = cold.localHits(for: SearchScope(query: "配色已完成", thread: nil, online: false))
        try require(hitsA.first?.threadId == "thread-a" && hitsB.first?.threadId == "thread-b",
                    "Offline search spans all cached Bot conversations")

        let olderFlood = (1...65).map { idx in
            Message(id: "old-\(idx)", role: "bot", kind: "text", text: "周报关键字 \(idx)", at: Double(idx))
        }
        cold.local.cache(olderFlood, hasMore: false, in: "thread-a")
        cold.local.cache([Message(id: "newest-hit", role: "bot", kind: "text", text: "周报关键字最新", at: 10_000)],
                         hasMore: false, in: "thread-b", promote: false)
        cold.listVisible = true
        cold.thread = ""
        cold.selectedID = nil
        let orderedHits = cold.localHits(for: SearchScope(query: "周报关键字", thread: nil, online: false))
        try require(orderedHits.count == 60 && orderedHits.first?.messageId == "newest-hit",
                    "Offline search sorts newest-first across all cached Bots without cutting off at 60 in LRU order")

        cold.local.pruneCache { $0 == "thread-a" }
        try require(cold.local.cached("thread-b") == nil && cold.local.cached("thread-a") != nil,
                    "Pruning a deleted conversation preserves surviving Bot caches")

        var bounded = LocalState()
        for idx in 0..<(LocalState.maxCachedThreads + 6) {
            bounded.cache([Message(id: "m-\(idx)", role: "bot", kind: "text", text: "缓存 \(idx)", at: Double(idx))],
                          hasMore: false, in: "t-\(idx)")
        }
        try require(bounded.cachedThreads.count == LocalState.maxCachedThreads &&
                    bounded.cached("t-0") == nil &&
                    bounded.cached("t-\(LocalState.maxCachedThreads + 5)") != nil,
                    "LRU eviction bounds total cached conversations")

        var byteBounded = LocalState()
        let bigSpoken = String(repeating: "语音记录", count: 55_000)
        for idx in 0..<3 {
            let call = CallRecord(callId: "c-\(idx)", startedAt: 1, endedAt: 2, seconds: 1,
                                  spoken: [.init(at: 1, text: bigSpoken)])
            byteBounded.cache([Message(id: "call-\(idx)", role: "bot", kind: "call", at: Double(idx), call: call)],
                              hasMore: false, in: "heavy-\(idx)")
        }
        try require(byteBounded.cachedThreads.count == 2 && byteBounded.cached("heavy-0") == nil,
                    "Byte budget evicts oldest heavy transcripts including voice call spoken records")

        let legacyJSON = Data(#"{"recentThread":"legacy-t","recentMessages":[{"id":"lm1","role":"bot","kind":"text","text":"旧版记录","at":5,"png":"legacy-inline"}]}"#.utf8)
        let migrated = try JSONDecoder().decode(LocalState.self, from: legacyJSON)
        try require(migrated.cached("legacy-t")?.messages.first?.id == "lm1" &&
                    migrated.cached("legacy-t")?.messages.first?.png == nil,
                    "Legacy single-thread cache migrates seamlessly and strips inline PNG blobs")

        let hostKey = P256.KeyAgreement.PrivateKey()
        let token = "omb_tok_race_test"
        let stalled = try LoopbackStub(mode: .stall)
        let busyStub = try LoopbackStub(mode: .busy)
        let working = try LoopbackStub(mode: .handshake(hostKey, token))
        defer {
            Task {
                await stalled.stop()
                await busyStub.stop()
                await working.stop()
            }
        }
        let stalledPort = try await stalled.start()
        let busyPort = try await busyStub.start()
        let workingPort = try await working.start()
        let pubKey = hostKey.publicKey.x963Representation.base64URL
        let descriptor = try JSONSerialization.data(withJSONObject: ["v": 1, "k": pubKey, "routes": "local"])
        let identity = try TransportIdentity.scan(descriptor.base64URL)
        let session = Server.makeTransport(local: true)
        defer { session.invalidateAndCancel() }

        let raceRoutes = try PhoneRoutes(
            identity: identity,
            origin: URL(string: "http://127.0.0.1:\(stalledPort)")!,
            hosts: [],
            endpoints: [PhoneEndpoint(url: "http://127.0.0.1:\(workingPort)", kind: "lan", priority: 1)]
        )
        let tunnel = PhoneTunnel(routes: raceRoutes, token: token, outer: session)
        let probe = URLRequest(url: URL(string: "http://127.0.0.1:\(stalledPort)/api/bots")!)
        let clock = ContinuousClock()
        let firstStart = clock.now
        let firstAccess = try await tunnel.access(probe)
        let firstElapsed = firstStart.duration(to: clock.now)
        try require(firstAccess.request.url?.host == "127.0.0.1" && firstElapsed < .seconds(2.0),
                    "PhoneTunnel staggered race connects via healthy route past a 5s stalled LAN route in \(firstElapsed)")

        await tunnel.disconnect()
        let secondStart = clock.now
        let secondAccess = try await tunnel.access(probe)
        let secondElapsed = secondStart.duration(to: clock.now)
        let stalledHits = await stalled.acceptedCount
        await tunnel.disconnect()
        try require(secondAccess.request.url?.host == "127.0.0.1" && stalledHits == 1 && secondElapsed < .seconds(2.0),
                    "Promoted preferred route dials first without touching the stalled LAN route again (\(secondElapsed))")

        let busyRoutes = try PhoneRoutes(
            identity: identity,
            origin: URL(string: "http://127.0.0.1:\(busyPort)")!,
            hosts: [],
            endpoints: [PhoneEndpoint(url: "http://127.0.0.1:\(workingPort)", kind: "lan", priority: 1)]
        )
        let busyTunnel = PhoneTunnel(routes: busyRoutes, token: token, outer: session)
        let recoveredAccess = try await busyTunnel.access(probe)
        await busyTunnel.disconnect()
        try require(recoveredAccess.request.url?.host == "127.0.0.1",
                    "A rate-limited 4429 route falls back to a healthy direct route without locking out the tunnel")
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
            try Contracts.providerMarks()
            try Contracts.composing()
            try await Contracts.chatLinks()
            try Contracts.turnCompletion()
            try Contracts.contextUsage()
            try Contracts.alertsAndModels()
            try Contracts.engineRemainingQuota()
            try Contracts.streaming()
            try await Contracts.citationsAndCache()
            try await Contracts.qrPhoto()
            try Contracts.routines()
            try Contracts.limits()
            try Contracts.storage()
            try Contracts.motion()
            try await Contracts.phoneCapabilities()
            try Contracts.browser()
            try await Contracts.multiCacheAndTunnelRace()
            if CommandLine.arguments.count > 1 {
                try await Contracts.phoneFixture(at: CommandLine.arguments[1])
            }
        } catch { print("FAILED:", error); exit(1) }
    }
}
#else
final class MausBotTests: XCTestCase {
    #if DEBUG && os(iOS)
    func testRailwayOnlyFromDebugRunScheme() {
        XCTAssertNil(RailwayDebug(environment: [:]))
        XCTAssertNil(RailwayDebug(environment: ["OMB_RAILWAY_ORIGIN": "https://example.com"]))
        for value in ["http://example.com", "https://other@example.com", "https://example.com/pair#code=test"] {
            XCTAssertNil(RailwayDebug(environment: ["MAUSBOT_XCODE_RAILWAY": value]))
        }
        XCTAssertEqual(RailwayDebug(environment: ["MAUSBOT_XCODE_RAILWAY": "https://example.com/"])?.origin.host, "example.com")
    }
    #endif

    func testInvitationAndOrigin() throws { try Contracts.pairing() }
    func testEventsAndSnapshots() throws { try Contracts.messages() }
    func testChatContentAndRequests() throws { try Contracts.formatting() }
    func testProviderMarks() throws { try Contracts.providerMarks() }
    func testContextReading() throws { try Contracts.contextUsage() }
    @MainActor func testTurnCompletionOrdering() throws { try Contracts.turnCompletion() }
    @MainActor func testChatLinksAndReply() async throws { try await Contracts.chatLinks() }
    func testEditingLongDrafts() throws { try Contracts.composing() }
    func testStreamingText() throws { try Contracts.streaming() }
    func testCitationAndImageStorage() async throws { try await Contracts.citationsAndCache() }
    @MainActor func testAlertsAndModels() async throws { try Contracts.alertsAndModels() }
    func testQRImage() async throws { try await Contracts.qrPhoto() }
    func testRoutineValidation() throws { try Contracts.routines() }
    func testMediaAndAttention() throws { try Contracts.limits() }
    @MainActor func testLocalStorage() async throws { try Contracts.storage() }
    @MainActor func testVectorMotion() async throws { try Contracts.motion() }
    @MainActor func testPhoneCapabilities() async throws { try await Contracts.phoneCapabilities() }

    @MainActor func testEngineRemainingQuota() throws {
        try Contracts.engineRemainingQuota()
    }

    @MainActor func testBrowserProtocolAndSession() throws {
        try Contracts.browser()
    }

    @MainActor func testMultiCacheAndTunnelRace() async throws {
        try await Contracts.multiCacheAndTunnelRace()
    }

    func testCompactionDecodingAndDisplay() throws {
        let json = """
        [
            {"id":"c1","role":"bot","kind":"compaction","at":1,"compaction":{"summary":"第一段摘要","by":"harness"}},
            {"id":"c2","role":"bot","kind":"compaction","at":2,"compaction":{"summary":"\(Message.Compaction.excerptHeader)\\n用户：测试摘录","by":"harness"}},
            {"id":"c3","role":"bot","kind":"compaction","at":3,"compaction":{"fresh":true}},
            {"id":"c4","role":"bot","kind":"compaction","at":4,"engineCompaction":true}
        ]
        """
        let decoded = try JSONDecoder().decode([Message].self, from: Data(json.utf8))
        XCTAssertEqual(decoded[0].compaction?.isExcerpt, false)
        XCTAssertEqual(decoded[0].compaction?.displaySummary, "第一段摘要")
        XCTAssertEqual(decoded[1].compaction?.isExcerpt, true)
        XCTAssertEqual(decoded[1].compaction?.displaySummary, "用户：测试摘录")
        XCTAssertEqual(decoded[2].compaction?.fresh, true)
        XCTAssertNil(decoded[2].compaction?.displaySummary)
        XCTAssertEqual(decoded[3].engineCompaction, true)
    }

    func testWorkRunMergesUntaggedApprovalSteps() throws {
        let request = Message(id: "req", role: "user", kind: "text", text: "排查上传", at: 1_000)
        let approve1 = Message(id: "a1", role: "bot", kind: "activity", at: 28_000,
                               tool: .init(name: "approved shell (full access): git status", ok: true))
        let step1 = Message(id: "s1", role: "bot", kind: "activity", at: 30_000, turnId: "t1",
                            tool: .init(name: "shell", ok: true))
        let approve2 = Message(id: "a2", role: "bot", kind: "activity", at: 40_000,
                               tool: .init(name: "approved shell (full access): python3 -c ...", ok: true))
        let step2 = Message(id: "s2", role: "bot", kind: "activity", at: 42_000, turnId: "t1",
                            tool: .init(name: "shell", ok: true))
        let answer = Message(id: "ans", role: "bot", kind: "text", text: "完成", at: 253_000, turnId: "t1", turnTerminal: true)
        let digest = Message(id: "dig", role: "bot", kind: "digest", at: 253_100, digest: TurnDigest(turnId: "t1", durationMs: 252_000))

        let settled = TimelineRow.group([request, approve1, step1, approve2, step2, answer, digest], busy: false)
        XCTAssertEqual(settled.count, 3)
        guard case .work(let run) = settled[1] else {
            return XCTFail("Expected a single folded work run")
        }
        XCTAssertEqual(run.turn, "t1")
        XCTAssertEqual(run.steps.map(\.id), ["a1", "s1", "a2", "s2"])
        XCTAssertEqual(run.duration, 252_000)
        XCTAssertEqual(run.state, .finished)

        let active = TimelineRow.group([request, approve1, step1], busy: true)
        XCTAssertEqual(active.count, 2)
        guard case .work(let liveRun) = active[1] else {
            return XCTFail("Expected a single active work run")
        }
        XCTAssertEqual(liveRun.turn, "t1")
        XCTAssertEqual(liveRun.state, .active)
        XCTAssertEqual(liveRun.steps.map(\.id), ["a1", "s1"])
    }

    @MainActor func testUploadQueuePersistenceOrderAndBudget() async throws {
        let tempDir = URL.temporaryDirectory.appending(path: "mausbot-upload-test-\(UUID().uuidString)", directoryHint: .isDirectory)
        defer { try? FileManager.default.removeItem(at: tempDir) }
        let conn = Connection(origin: URL(string: "https://example.test")!, token: "tok", deviceID: "dev-upload", serverName: "Test")
        let store = LocalFile(connection: conn, directory: tempDir)
        let workspace = Workspace(server: Server(connection: conn), file: store)
        workspace.peers = [Peer(id: "b1", threadId: "t1", name: "Dev")]
        workspace.open(workspace.peers[0])

        // Offline enqueue stages all 4 items in selection order without dropping them.
        await workspace.enqueueUploads(in: "t1", items: (1...4).map { idx in
            { Upload(data: Data("file-\(idx)".utf8), name: "p\(idx).txt", mime: "text/plain", image: false) }
        })
        let queued = workspace.pendingUploads(in: "t1")
        XCTAssertEqual(queued.map(\.name), ["p1.txt", "p2.txt", "p3.txt", "p4.txt"])
        XCTAssertEqual(workspace.uploading["t1"], 4)
        XCTAssertFalse(workspace.canSend)

        // Suspend keeps staged files intact and survives cold restart.
        workspace.suspend()
        XCTAssertTrue(workspace.save())
        try store.writeUpload(Data("orphan".utf8), id: "orphan-id")

        let restored = Workspace(server: Server(connection: conn), file: store)
        let restoredQueued = restored.pendingUploads(in: "t1")
        XCTAssertEqual(restoredQueued.map(\.id), queued.map(\.id))
        XCTAssertEqual(restoredQueued.map(\.name), ["p1.txt", "p2.txt", "p3.txt", "p4.txt"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: store.uploadURL(for: "orphan-id").path))

        // Cancel removes item and deletes its staged payload.
        let cancelID = restoredQueued[1].id
        restored.cancelUpload(cancelID)
        XCTAssertEqual(restored.pendingUploads(in: "t1").map(\.name), ["p1.txt", "p3.txt", "p4.txt"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: store.uploadURL(for: cancelID).path))

        // ImageBudget accounts for both uploaded and queued images.
        var budget = ImageBudget()
        let existingImages = (0..<6).map { i in Attachment(kind: "image", path: "/a/\(i).jpg", name: "\(i).jpg", mime: "image/jpeg", size: 1024) }
        let queuedImages = (0..<4).map { i in PendingUpload(id: "q\(i)", thread: "t1", name: "q\(i).jpg", mime: "image/jpeg", image: true, size: 1024, order: i) }
        XCTAssertFalse(budget.reserve(1024, existing: existingImages, queued: queuedImages))
        XCTAssertTrue(budget.reserve(1024, existing: existingImages, queued: Array(queuedImages.prefix(3))))
    }

    #if DEBUG || VERIFICATION
    @MainActor func testMarkdownSlices() {
        XCTAssertEqual(MarkdownCache.slices("短文本\n\n第二段"), [])
        let blocks = MarkdownCache.blocks(Showcase.longMarkdown)
        let ranges = MarkdownCache.slices(Showcase.longMarkdown)
        XCTAssertGreaterThan(ranges.count, 10)
        XCTAssertEqual(ranges.first?.lowerBound, 0)
        XCTAssertEqual(ranges.last?.upperBound, blocks.count)
        for i in ranges.indices {
            XCTAssertFalse(ranges[i].isEmpty)
            if i > 0 { XCTAssertEqual(ranges[i].lowerBound, ranges[i - 1].upperBound) }
            let sliceBlocks = blocks[ranges[i]]
            let hasStandalone = sliceBlocks.contains {
                switch $0 {
                case .table, .code: true
                default: false
                }
            }
            if hasStandalone { XCTAssertEqual(ranges[i].count, 1) }
        }
    }
    #endif
}
#endif
