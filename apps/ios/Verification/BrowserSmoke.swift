import Foundation

private struct BrowserSmokeError: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

private func check(_ passed: Bool, _ label: String) throws {
    guard passed else { throw BrowserSmokeError(label) }
    print("✓", label)
}

@main
struct BrowserSmoke {
    @MainActor static func wait(_ label: String, session: BrowserSession? = nil, seconds: Int = 25, until done: () -> Bool) async throws {
        let clock = ContinuousClock()
        let end = clock.now.advanced(by: .seconds(seconds))
        while !done(), clock.now < end {
            try await Task.sleep(for: .milliseconds(60))
        }
        if !done(), let session {
            fputs("State on timeout [\(label)]: phase=\(session.phase), pill=\(session.pill), url=\(session.currentURL), tabs=\(session.tabs), viewport=\(session.viewport), banner=\(session.banner ?? "nil")\n", stderr)
        }
        try check(done(), label)
    }

    @MainActor static func main() async {
        do { try await run() }
        catch {
            fputs("FAILED: \(error)\n", stderr)
            exit(1)
        }
    }

    @MainActor static func run() async throws {
        guard let qr = readLine()?.trimmed, !qr.isEmpty,
              let testPageURL = readLine()?.trimmed, !testPageURL.isEmpty,
              let controlURL = readLine()?.trimmed, !controlURL.isEmpty else {
            throw BrowserSmokeError("Expected Companion QR, testPageURL, and controlURL on stdin")
        }

        let invitation = try Invitation(address: qr, code: "")
        try check(invitation.routes != nil, "Companion QR carries encrypted Noise routes")
        let connection = try await Server.pair(invitation, attempt: UUID())
        let server = Server(connection: connection)
        defer { Task { await server.disconnect() } }

        let fleet = try await server.fleet()
        guard let peer = fleet.bots.first else { throw BrowserSmokeError("No bot in isolated fixture") }

        let deniedSession = BrowserSession(
            botID: peer.id,
            botName: peer.name,
            threadID: peer.threadId,
            server: server,
            companion: true
        )
        deniedSession.start()
        try await wait("Companion blocks browser live stream before device grant", session: deniedSession) {
            deniedSession.phase == .unavailable(.companionPermissionOff)
        }
        deniedSession.stop()

        guard let grantEndpoint = URL(string: "\(controlURL)/grant?device=\(connection.deviceID)") else {
            throw BrowserSmokeError("Invalid grant endpoint")
        }
        let (_, grantResp) = try await URLSession.shared.data(from: grantEndpoint)
        try check((grantResp as? HTTPURLResponse)?.statusCode == 200, "Host computer enabled browserControlAccess for paired iPhone")

        let session = BrowserSession(
            botID: peer.id,
            botName: peer.name,
            threadID: peer.threadId,
            server: server,
            companion: true
        )
        defer { session.stop() }
        session.updateViewportContainer(CGSize(width: 402, height: 640))
        session.start()

        try await wait("Live browser SSE connects and delivers real Chrome JPEG frame in watch mode", session: session, seconds: 30) {
            session.phase == .live && session.frame != nil && session.pill == .watching && !session.isControlling
        }

        session.tapPage(at: BrowserPagePoint(x: 180, y: 150, scale: 1))
        try await Task.sleep(for: .milliseconds(200))
        try check(!session.isControlling, "Canvas taps stay read-only while watching")

        session.takeControl()
        try await wait("In-page takeover grants control to iPhone without full-screen", session: session, seconds: 20) {
            session.isControlling && session.pill == .yours
        }

        session.navigate(to: testPageURL)
        try await wait("Remote Chrome navigates to isolated local test page", session: session, seconds: 25) {
            session.currentURL == testPageURL
        }
        try await Task.sleep(for: .milliseconds(350))

        session.tapPage(at: BrowserPagePoint(x: 180, y: 150, scale: 1))
        session.sendText("你好世界X")
        session.sendKey(.backspace)
        session.sendKey(.enter)

        guard let resultEndpoint = URL(string: "\(controlURL)/result") else {
            throw BrowserSmokeError("Invalid result endpoint")
        }
        var submitted = ""
        let deadline = ContinuousClock.now.advanced(by: .seconds(20))
        while submitted != "Hello, 你好世界", ContinuousClock.now < deadline {
            if let (bytes, _) = try? await URLSession.shared.data(from: resultEndpoint) {
                submitted = String(decoding: bytes, as: UTF8.self)
            }
            if submitted != "Hello, 你好世界" {
                try await Task.sleep(for: .milliseconds(120))
            }
        }
        try check(submitted == "Hello, 你好世界", "Remote page received click, Chinese text, Backspace, and Enter (\(submitted))")

        session.newTab()
        try await wait("Opening a new tab updates live tab list to 2 tabs", session: session, seconds: 20) {
            session.tabs.count == 2
        }
        if let secondTab = session.activeTab?.tabId {
            session.closeTab(secondTab)
            try await wait("Closing second tab restores single tab", session: session, seconds: 20) {
                session.tabs.count == 1
            }
        }

        session.handBack()
        try await wait("In-page hand-back returns control to the bot", session: session, seconds: 20) {
            !session.isControlling && session.pill == .watching
        }
    }
}
