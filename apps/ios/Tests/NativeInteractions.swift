#if os(iOS) && DEBUG
import SwiftUI
import AVFoundation
#if canImport(LiveKitWebRTC)
@preconcurrency import LiveKitWebRTC
#endif
import XCTest
@testable import MausBot

@MainActor
final class NativeInteractions: XCTestCase {
    private struct Subject: View {
        let model: Workspace
        let session: EditorSession
        @State var focused = true

        var body: some View {
            MessageEditor(thread: model.thread, session: session, members: model.peers, prompt: "写消息", lines: 4, focused: $focused)
                .frame(width: 260).environment(model)
        }
    }

    private func findInput(_ root: UIView) -> UITextView? {
        if let text = root as? UITextView { return text }
        for view in root.subviews { if let text = findInput(view) { return text } }
        return nil
    }

    private func withEditor(draft: Draft, body: (UITextView, EditorSession, Workspace) async throws -> Void) async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let old = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        let session = EditorSession()
        let model = Showcase.make()
        model.open(try XCTUnwrap(model.peers.first))
        model.draft = draft
        let host = UIHostingController(rootView: Subject(model: model, session: session))
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.windowScene = nil
            old?.makeKey()
        }
        window.layoutIfNeeded()
        let text = try XCTUnwrap(findInput(host.view))
        for _ in 0..<150 {
            if text.isFirstResponder && text.bounds.height > 1 { break }
            try await Task.sleep(for: .milliseconds(16))
        }
        XCTAssertTrue(text.isFirstResponder)
        XCTAssertNotNil(text.textLayoutManager)
        XCTAssertTrue(text.undoManager?.canUndo == session.undo.canUndo)
        try await body(text, session, model)
    }

    func testTokenBackspaceUndoAndCopy() async throws {
        let draft = Draft(text: "@小绘 ", nodes: [.init(id: "art", name: "小绘", start: 0)])
        try await withEditor(draft: draft) { field, session, workspace in
            XCTAssertEqual(field.text, "\u{fffc} ")
            XCTAssertEqual(field.selectedRange, NSRange(location: 2, length: 0))
            XCTAssertNotNil(field.textStorage.attribute(.attachment, at: 0, effectiveRange: nil))
            field.selectedRange = NSRange(location: 0, length: 1)
            field.copy(nil)
            XCTAssertEqual(UIPasteboard.general.string, "@小绘")
            field.selectedRange = NSRange(location: 2, length: 0)
            field.deleteBackward()
            XCTAssertEqual(workspace.draft.text, "@小绘")
            XCTAssertEqual(workspace.draft.pickedIDs, ["art"])
            field.deleteBackward()
            XCTAssertEqual(workspace.draft.text, "")
            XCTAssertEqual(workspace.draft.pickedIDs, [])
            try await Task.sleep(for: .milliseconds(120))
            session.undo.undo()
            try await Task.sleep(for: .milliseconds(80))
            XCTAssertEqual(workspace.draft.pickedIDs, ["art"])
            XCTAssertEqual(field.text.first, "\u{fffc}")
            session.undo.redo()
            XCTAssertEqual(workspace.draft.text, "")
        }
    }

    func testSendingClearsUndoHistoryOnlyForThisDraft() async throws {
        try await withEditor(draft: Draft()) { field, session, workspace in
            for index in 1...5 {
                field.insertText("新草稿 \(index)")
                XCTAssertEqual(workspace.draft.text, "新草稿 \(index)")
                workspace.draft = Draft()
                session.reset()
                for _ in 0..<30 where !field.text.isEmpty { try await Task.sleep(for: .milliseconds(16)) }
                XCTAssertFalse(session.undo.canUndo)
                XCTAssertEqual(field.text, "")
            }
        }
    }

    func testChatScrollThresholds() {
        func band(_ offset: CGFloat, content: CGFloat = 2_000, height: CGFloat = 800, more: Bool = true) -> ScrollBand {
            let geometry = ScrollGeometry(contentOffset: CGPoint(x: 0, y: offset),
                                          contentSize: CGSize(width: 402, height: content),
                                          contentInsets: EdgeInsets(top: 60, leading: 0, bottom: 90, trailing: 0),
                                          containerSize: CGSize(width: 402, height: height))
            return ScrollBand(geometry, canPage: more)
        }
        XCTAssertFalse(ScrollBand.needsOffsets(following: true, phase: .idle))
        XCTAssertFalse(ScrollBand.needsOffsets(following: true, phase: .animating))
        XCTAssertTrue(ScrollBand.needsOffsets(following: true, phase: .interacting))
        XCTAssertTrue(ScrollBand.needsOffsets(following: true, phase: .decelerating))
        XCTAssertTrue(ScrollBand.needsOffsets(following: false, phase: .idle))
        XCTAssertFalse(band(-60, more: false).nearTop)
        XCTAssertTrue(band(50).nearTop)
        XCTAssertFalse(band(51).nearTop)
        XCTAssertTrue(band(1_282).bottom)
        XCTAssertFalse(band(1_281).bottom)
        XCTAssertFalse(band(1_202).away)
        XCTAssertTrue(band(1_201).away)
        XCTAssertTrue(band(-60, content: 230).bottom)
        XCTAssertEqual(band(600), band(600, content: 2_025, height: 430))
        XCTAssertEqual(band(1_290), band(1_660, height: 430))

        let tall = TimelineScrollBounds(contentHeight: 5_000, viewportHeight: 800, topInset: 114, bottomInset: 90)
        XCTAssertEqual(tall.lower, -114)
        XCTAssertEqual(tall.upper, 4_290)
        XCTAssertTrue(tall.isAtBottom(4_290))
        XCTAssertFalse(tall.isAtBottom(4_200))
        XCTAssertTrue(tall.isOutOfBounds(6_000))
        XCTAssertTrue(tall.isOutOfBounds(-200))
        XCTAssertEqual(tall.clamped(6_000), 4_290)
        XCTAssertEqual(tall.clamped(-200), -114)

        let short = TimelineScrollBounds(contentHeight: 200, viewportHeight: 800, topInset: 114, bottomInset: 90)
        XCTAssertEqual(short.lower, -114)
        XCTAssertEqual(short.upper, -114)
        XCTAssertTrue(short.isAtBottom(-114))
        XCTAssertTrue(short.isOutOfBounds(400))
        XCTAssertEqual(short.clamped(400), -114)

        XCTAssertTrue(TailVisibility.isVisible(tailMaxY: 740, topEdge: 100, bottomEdge: 740))
        XCTAssertTrue(TailVisibility.isVisible(tailMaxY: 180, topEdge: 100, bottomEdge: 740))
        XCTAssertFalse(TailVisibility.isVisible(tailMaxY: 50, topEdge: 100, bottomEdge: 740))
        XCTAssertFalse(TailVisibility.isVisible(tailMaxY: -20, topEdge: 100, bottomEdge: 740))
        XCTAssertFalse(TailVisibility.isVisible(tailMaxY: 760, topEdge: 100, bottomEdge: 740))
        XCTAssertFalse(TailVisibility.isVisible(tailMaxY: 180, topEdge: 100, bottomEdge: 0))

        let position = TimelinePosition()
        XCTAssertFalse(position.hasVisibleItem)
        position.itemAppeared("m1#0")
        position.itemAppeared("m1#0")
        position.itemDisappeared("m1#0")
        XCTAssertTrue(position.hasVisibleItem)
        position.itemDisappeared("m1#0")
        XCTAssertFalse(position.hasVisibleItem)
    }

    func testTimelinePositionRecoversOvershotViewport() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let old = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 390, height: 800)
        let scroll = UIScrollView(frame: window.bounds)
        scroll.contentInset = UIEdgeInsets(top: 114, left: 0, bottom: 90, right: 0)
        scroll.contentSize = CGSize(width: 390, height: 2_000)
        scroll.contentOffset = CGPoint(x: 0, y: 4_500)
        let host = UIViewController()
        host.view.addSubview(scroll)
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.windowScene = nil
            old?.makeKey()
        }

        let position = TimelinePosition()
        position.scroll = scroll
        position.recoverViewport(force: true, ifIdle: { true }, hasVisibleItems: { false })
        for _ in 0..<20 where scroll.contentOffset.y > 1_300 {
            try await Task.sleep(for: .milliseconds(16))
        }
        let expectedUpper = scroll.contentSize.height + scroll.adjustedContentInset.bottom - scroll.bounds.height
        XCTAssertEqual(scroll.contentOffset.y, expectedUpper, accuracy: 2)
    }

    func testIMEListsLongTailAndCaret() async throws {
        try await withEditor(draft: Draft()) { field, session, model in
            field.insertText("写下 ")
            field.setMarkedText("zhong wen", selectedRange: NSRange(location: 9, length: 0))
            try await Task.sleep(for: .milliseconds(80))
            XCTAssertNotNil(field.markedTextRange)
            field.setMarkedText("中文", selectedRange: NSRange(location: 2, length: 0))
            field.unmarkText()
            try await Task.sleep(for: .milliseconds(80))
            XCTAssertFalse(session.composing)
            XCTAssertEqual(model.draft.text, "写下 中文")
            field.insertText("\n- **第一行**")
            field.insertText("\n")
            field.insertText("第二行")
            XCTAssertEqual(field.text, "写下 中文\n• 第一行\n• 第二行")
            XCTAssertEqual(model.draft.text, "写下 中文\n- **第一行**\n- 第二行")
            field.insertText("\n")
            field.insertText("\n")
            XCTAssertTrue(model.draft.text.hasSuffix("第二行\n"))
            field.insertText(String(repeating: "很长的中文内容需要支持滑动，", count: 150) + "\nEND")
            try await Task.sleep(for: .milliseconds(300))
            let tail = field.caretRect(for: field.endOfDocument)
            XCTAssertGreaterThan(field.contentSize.height, field.bounds.height * 3)
            XCTAssertLessThanOrEqual(tail.maxY, field.bounds.maxY + 2)
            field.contentOffset.y = 80
            model.notice = "测试"
            try await Task.sleep(for: .milliseconds(160))
            XCTAssertEqual(field.contentOffset.y, 80, accuracy: 2)
            field.selectedRange = NSRange(location: 0, length: 0)
            field.scrollRangeToVisible(field.selectedRange)
            field.selectedRange = NSRange(location: field.text.utf16.count, length: 0)
            field.insertText("\n最后一字")
            for _ in 0..<45 where field.caretRect(for: field.endOfDocument).maxY > field.bounds.maxY {
                try await Task.sleep(for: .milliseconds(16))
            }
            XCTAssertTrue(model.draft.text.hasSuffix("END\n最后一字"))
            XCTAssertLessThanOrEqual(field.caretRect(for: field.endOfDocument).maxY, field.bounds.maxY + 2)
        }
    }

    func testNativeSelectiveCitation() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let old = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        let workspace = Showcase.make()
        let peer = try XCTUnwrap(workspace.peers.first)
        workspace.open(peer)
        let body = "**第一条** 表格与滚动体验。\n\n🐭  第二条 表格与滚动体验。".selectableBody
        let selected = (body as NSString).range(of: "滚动体验", options: .backwards)
        var selection = NSRange(body.startIndex..., in: body)
        let value = Binding(get: { selection }, set: { selection = $0 })
        let passage = SelectablePassage(text: body, mine: false, selection: value) { range, commenting in
            guard let item = Citation(peer: peer, thread: workspace.thread, message: "reference", text: body, selected: range) else {
                XCTFail("Invalid selection")
                return
            }
            workspace.addCitation(commenting ? item.annotated("检查翻页")! : item)
        }
        let host = UIHostingController(rootView: passage)
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.windowScene = nil
            old?.makeKey()
        }
        try await Task.sleep(for: .milliseconds(300))
        let field = try XCTUnwrap(findInput(host.view))
        XCTAssertTrue(field.isSelectable)
        XCTAssertFalse(field.isEditable)
        field.selectedRange = selected
        XCTAssertEqual(selection, selected)
        let menu = try XCTUnwrap(field.delegate?.textView?(field, editMenuForTextIn: field.selectedRange, suggestedActions: []))
        XCTAssertEqual(menu.children.map(\.title), ["引用", "添加评论"])
        for entry in menu.children {
            let button = UIButton(type: .system)
            button.addAction(try XCTUnwrap(entry as? UIAction), for: .touchUpInside)
            button.sendActions(for: .touchUpInside)
        }
        let items = Citation.split(workspace.draft.composed).citations
        XCTAssertEqual(items.count, 2)
        XCTAssertEqual(items.first?.quote, "滚动体验")
        XCTAssertNil(items.first?.comment)
        XCTAssertEqual(items.last?.comment, "检查翻页")
        XCTAssertEqual(items.last?.range(in: body), selected)
    }

    func testVoicePCM() async throws {
        for rate in [16_000, 44_100, 48_000] {
            let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: Double(rate), channels: 1))
            let sample = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(rate / 10)))
            sample.frameLength = sample.frameCapacity
            let buffer = try XCTUnwrap(sample.floatChannelData?[0])
            for i in 0..<Int(sample.frameLength) { buffer[i] = Float(sin(Double(i) * 880 * .pi / Double(rate))) * 0.5 }
            let converter = try VoiceCapture(input: format)
            let data = try XCTUnwrap(converter.encode(sample))
            XCTAssertTrue((3_180...3_200).contains(data.count), "Unexpected 16 kHz frame size \(data.count)")
            for _ in 0..<10 {
                XCTAssertEqual(converter.encode(sample)?.count, 3200, "100 ms packets must retain all 1600 samples")
            }
            let playback = try XCTUnwrap(VoiceAudio.decoded(data, rate: 16_000))
            let floats = try XCTUnwrap(playback.floatChannelData?[0])
            let amplitude = (0..<Int(playback.frameLength)).map { abs(floats[$0]) }.max() ?? 0
            XCTAssertEqual(amplitude, 0.5, accuracy: 0.03)
        }
        XCTAssertNil(VoiceAudio.decoded(Data([0, 1, 2]), rate: 24_000))
        XCTAssertNil(VoiceAudio.decoded(Data([1, 0]), rate: 0))
    }

    func testRapidHangupAndAudioInterruption() async throws {
        let model = Showcase.make()
        let peer = try XCTUnwrap(model.peers.first)
        model.open(peer)
        for _ in 0..<8 {
            let call = LiveCall()
            call.start(model, peer: peer, thread: model.thread)
            call.finish()
            call.finish()
            XCTAssertEqual(call.phase, .ended)
        }
        let call = LiveCall()
        call.start(model, peer: peer, thread: model.thread)
        try await Task.sleep(for: .milliseconds(650))
        XCTAssertEqual(call.phase, .live)
        call.fail(.interrupted)
        XCTAssertEqual(call.phase, .failed)
        call.toggleMute()
        call.finish()
        XCTAssertFalse(call.muted)
        XCTAssertEqual(call.issue, VoiceError.interrupted.localizedDescription)
    }

    #if canImport(LiveKitWebRTC)
    func testLocalWebRTCNegotiation() async throws {
        let device = LKRTCAudioSession.sharedInstance()
        let oldMode = device.useManualAudio
        let oldEnabled = device.isAudioEnabled
        device.useManualAudio = true
        device.isAudioEnabled = false
        var connected = false
        var caption = ""
        let media = RTCVoice { event in
            switch event {
            case .connected: connected = true
            case .subtitle(let text, false, _): caption += text
            default: break
            }
        }
        // Negotiation uses a data-channel echo. Keep hardware audio off until both
        // peers have closed, including when a thrown assertion ends the test early.
        addTeardownBlock {
            let shutdown = await media.stop()
            await shutdown?.value
            await MainActor.run {
                let session = LKRTCAudioSession.sharedInstance()
                session.isAudioEnabled = oldEnabled
                session.useManualAudio = oldMode
            }
        }
        let offer = try await media.offer()
        let sdp = try XCTUnwrap(offer)
        XCTAssertTrue(sdp.contains("m=audio") && sdp.contains("m=application"))
        let factory = LKRTCPeerConnectionFactory()
        let options = LKRTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        let config = LKRTCConfiguration()
        config.sdpSemantics = .unifiedPlan
        let endpoint = EchoPeer()
        let remote = try XCTUnwrap(factory.peerConnection(with: config, constraints: options, delegate: endpoint))
        defer { remote.close() }
        try await remote.setRemoteDescription(LKRTCSessionDescription(type: .offer, sdp: sdp))
        let answer = try await remote.answer(for: options)
        try await remote.setLocalDescription(answer)
        for _ in 0..<200 {
            if remote.iceGatheringState == .complete { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        try await media.join(LiveTransport(type: "webrtc", sdp: try XCTUnwrap(remote.localDescription?.sdp)))
        for _ in 0..<160 {
            if connected && caption == "已接通" { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertTrue(connected)
        XCTAssertEqual(caption, "已接通")
        try await media.mute(true)
        try await media.mute(false)
        XCTAssertTrue(device.useManualAudio)
        XCTAssertFalse(device.isAudioEnabled)
        withExtendedLifetime(endpoint) {}
    }
    #endif

    private func findScrollView(_ root: UIView) -> UIScrollView? {
        if let scroll = root as? UIScrollView { return scroll }
        for view in root.subviews { if let scroll = findScrollView(view) { return scroll } }
        return nil
    }

    func testLongMarkdownLayoutCost() {
        let text = Showcase.longMarkdown
        XCTAssertGreaterThan(text.count, 18_000)
        measure {
            let host = UIHostingController(rootView: MarkdownView(text: text).environment(Navigation()).frame(width: 340))
            let size = host.sizeThatFits(in: CGSize(width: 340, height: CGFloat.greatestFiniteMagnitude))
            host.view.frame = CGRect(origin: .zero, size: size)
            host.view.layoutIfNeeded()
            XCTAssertGreaterThan(size.height, 2000)
        }
    }

    func testLongMarkdownViewportCost() throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let old = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 340, height: 760)
        window.makeKeyAndVisible()
        defer {
            window.isHidden = true
            window.windowScene = nil
            old?.makeKey()
        }
        let text = Showcase.longMarkdown
        let slices = MarkdownCache.slices(text)
        XCTAssertFalse(slices.isEmpty)
        measure {
            let root = ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(slices.indices, id: \.self) { index in
                        MarkdownView(text: text, range: slices[index])
                    }
                }
            }
            .environment(Navigation())
            .environment(\.tableWidth, 340)
            .frame(width: 340, height: 760)
            let host = UIHostingController(rootView: root)
            window.rootViewController = host
            host.view.frame = CGRect(x: 0, y: 0, width: 340, height: 760)
            host.view.layoutIfNeeded()
            guard let scroll = findScrollView(host.view) else {
                XCTFail("Missing UIScrollView")
                return
            }
            for step in 1...6 {
                scroll.contentOffset = CGPoint(x: 0, y: CGFloat(step * 1500))
                scroll.layoutIfNeeded()
                host.view.layoutIfNeeded()
            }
        }
    }

    func testBrowserInPageTakeoverAndCompactInputs() async throws {
        func findTextField(in root: UIView, id: String) -> UITextField? {
            if let field = root as? UITextField, field.accessibilityIdentifier == id { return field }
            for sub in root.subviews {
                if let hit = findTextField(in: sub, id: id) { return hit }
            }
            return nil
        }

        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let old = scene.keyWindow
        let window = UIWindow(windowScene: scene)
        let model = Showcase.make()
        let peer = try XCTUnwrap(model.peers.first)
        model.open(peer)
        let session = BrowserSession(peer: peer, threadID: model.thread, workspace: model)
        session.start()
        let host = UIHostingController(
            rootView: BrowserPageContent(
                peer: peer,
                session: session,
                close: { session.stop() }
            )
            .environment(model)
        )
        window.rootViewController = host
        window.frame = CGRect(x: 0, y: 0, width: 402, height: 874)
        window.makeKeyAndVisible()
        defer {
            session.stop()
            window.isHidden = true
            window.windowScene = nil
            old?.makeKey()
        }
        host.view.layoutIfNeeded()
        try await Task.sleep(for: .milliseconds(220))

        XCTAssertNotNil(session.frame)
        XCTAssertFalse(session.isControlling)
        session.takeControl()
        XCTAssertTrue(session.isControlling)

        session.toggleKeyboardBar(secret: false)
        host.view.layoutIfNeeded()
        try await Task.sleep(for: .milliseconds(120))
        host.view.layoutIfNeeded()

        func findAccessible(in root: UIView, id: String) -> UIView? {
            if root.accessibilityIdentifier == id { return root }
            for sub in root.subviews {
                if let hit = findAccessible(in: sub, id: id) { return hit }
            }
            return nil
        }

        let field = try XCTUnwrap(findTextField(in: host.view, id: "browser-type-input"))
        XCTAssertEqual(field.bounds.height, 44, accuracy: 2, "Remote typing field must stay compact at 44pt height")

        XCTAssertTrue(session.sendText("原字"))
        field.text = "你好"
        field.sendActions(for: .editingChanged)
        host.view.layoutIfNeeded()
        try await Task.sleep(for: .milliseconds(80))
        host.view.layoutIfNeeded()
        field.selectedTextRange = field.textRange(from: field.endOfDocument, to: field.endOfDocument)
        field.setMarkedText("shijie", selectedRange: NSRange(location: 6, length: 0))
        XCTAssertNotNil(field.markedTextRange)
        _ = field.delegate?.textFieldShouldReturn?(field)
        XCTAssertEqual(field.text, "你好shijie")

        if let sendButton = findAccessible(in: host.view, id: "browser-type-send"), sendButton.accessibilityActivate() {
            host.view.layoutIfNeeded()
            try await Task.sleep(for: .milliseconds(80))
            host.view.layoutIfNeeded()
            XCTAssertNil(field.markedTextRange)
            XCTAssertEqual(field.text, "")
        } else {
            field.unmarkText()
            field.text = "你好世界"
            field.sendActions(for: .editingChanged)
            _ = field.delegate?.textFieldShouldReturn?(field)
            XCTAssertEqual(field.text, "")
        }

        field.setMarkedText("mima", selectedRange: NSRange(location: 4, length: 0))
        XCTAssertNotNil(field.markedTextRange)
        session.toggleKeyboardBar(secret: true)
        host.view.layoutIfNeeded()
        try await Task.sleep(for: .milliseconds(80))
        host.view.layoutIfNeeded()
        XCTAssertTrue(field.isSecureTextEntry)
        XCTAssertNil(field.markedTextRange)
        XCTAssertEqual(field.text, "")

        session.toggleKeyboardBar(secret: false)
        host.view.layoutIfNeeded()
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertFalse(field.isSecureTextEntry)

        field.deleteBackward()
        _ = field.delegate?.textFieldShouldReturn?(field)

        session.handBack()
        XCTAssertFalse(session.isControlling)
        XCTAssertFalse(session.showingKeyboardBar)
    }
}

#if canImport(LiveKitWebRTC)
private final class EchoPeer: NSObject, LKRTCPeerConnectionDelegate, LKRTCDataChannelDelegate {
    private var opened: LKRTCDataChannel?
    func peerConnection(_: LKRTCPeerConnection, didOpen channel: LKRTCDataChannel) {
        opened = channel
        channel.delegate = self
        if channel.readyState == .open { answer(channel) }
    }
    func peerConnection(_: LKRTCPeerConnection, didGenerate _: LKRTCIceCandidate) {}
    func peerConnectionShouldNegotiate(_: LKRTCPeerConnection) {}
    func peerConnection(_: LKRTCPeerConnection, didChange _: LKRTCIceConnectionState) {}
    func peerConnection(_: LKRTCPeerConnection, didRemove _: LKRTCMediaStream) {}
    func peerConnection(_: LKRTCPeerConnection, didChange _: LKRTCSignalingState) {}
    func peerConnection(_: LKRTCPeerConnection, didAdd _: LKRTCMediaStream) {}
    func peerConnection(_: LKRTCPeerConnection, didChange _: LKRTCIceGatheringState) {}
    func peerConnection(_: LKRTCPeerConnection, didRemove _: [LKRTCIceCandidate]) {}
    func dataChannel(_: LKRTCDataChannel, didReceiveMessageWith _: LKRTCDataBuffer) {}
    func dataChannelDidChangeState(_ channel: LKRTCDataChannel) {
        if channel.readyState == .open { answer(channel) }
    }
    private var responded = false
    private func answer(_ channel: LKRTCDataChannel) {
        guard !responded else { return }
        responded = channel.sendData(LKRTCDataBuffer(data: Data(#"{"type":"session.output_transcript.delta","delta":"已接通"}"#.utf8), isBinary: false))
    }
}
#endif
#endif
