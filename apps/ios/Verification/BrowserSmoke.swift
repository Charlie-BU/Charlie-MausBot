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
        session.updateViewportContainer(CGSize(width: 393, height: 300))
        session.start()

        try await wait("Live browser SSE connects and delivers real Chrome JPEG frame in watch mode", session: session, seconds: 30) {
            session.phase == .live && session.frame != nil && session.pill == .watching && !session.isControlling
        }
        try check(!session.isFullScreen, "Watching starts in non-fullscreen mode")

        session.navigate(to: testPageURL)
        try await Task.sleep(for: .milliseconds(300))
        try check(!session.isControlling && session.currentURL != testPageURL,
                  "Operating action is blocked while not in full-screen")

        session.enterFullScreen(landscape: true, takeControlAfter: false)
        session.updateViewportContainer(CGSize(width: 852, height: 393))
        try await wait("Landscape full-screen watch resizes remote Chrome viewport wider than tall", session: session, seconds: 20) {
            session.viewport.width >= 1280 && session.viewport.height < 760
        }
        try check(!session.isControlling, "Landscape full-screen watch stays watch-only until takeover")

        session.takeControl()
        try await wait("Full-screen takeover grants control to iPhone", session: session, seconds: 20) {
            session.isControlling && session.pill == .yours
        }

        session.navigate(to: testPageURL)
        try await wait("Remote Chrome navigates to isolated local test page", session: session, seconds: 25) {
            session.currentURL == testPageURL
        }
        try await Task.sleep(for: .milliseconds(350))

        session.tapPage(at: BrowserPagePoint(x: 180, y: 150, scale: 1))
        session.sendText("AdaX")
        session.sendKey(.backspace)
        session.tapPage(at: BrowserPagePoint(x: 180, y: 260, scale: 1))

        guard let resultEndpoint = URL(string: "\(controlURL)/result") else {
            throw BrowserSmokeError("Invalid result endpoint")
        }
        var submitted = ""
        let deadline = ContinuousClock.now.advanced(by: .seconds(20))
        while submitted != "Hello, Ada", ContinuousClock.now < deadline {
            if let (bytes, _) = try? await URLSession.shared.data(from: resultEndpoint) {
                submitted = String(decoding: bytes, as: UTF8.self)
            }
            if submitted != "Hello, Ada" {
                try await Task.sleep(for: .milliseconds(120))
            }
        }
        try check(submitted == "Hello, Ada", "Remote page received click, typed text, Backspace, and button click (\(submitted))")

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

        session.exitFullScreen()
        try await wait("Exiting full-screen automatically hands control back to the bot", session: session, seconds: 20) {
            !session.isFullScreen && !session.isControlling && session.pill == .watching
        }
    }
}
