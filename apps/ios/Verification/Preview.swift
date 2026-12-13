#if os(macOS)
import AppKit
import CoreText
import SwiftUI

@main
struct PreviewApp: App {
    @NSApplicationDelegateAdaptor(PreviewDelegate.self) private var delegate

    init() {
        for name in ["geist", "geist-mono"] {
            let path = URL(filePath: "MausBot/Resources/\(name).ttf")
            CTFontManagerRegisterFontsForURL(path as CFURL, .process, nil)
        }
    }

    var body: some Scene {
        Window("MausBot · iOS 界面预览 · 本地样例", id: "preview") {
            PreviewSession()
                .frame(minWidth: 320, minHeight: 510)
                .environment(\.locale, Locale(identifier: "zh-Hans"))
        }
        .defaultSize(width: 393, height: 765)
        .windowResizability(.contentMinSize)
    }
}

private final class PreviewDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApplication.shared.applicationIconImage = NSImage(contentsOfFile: "MausBot/Resources/Images.xcassets/AppIcon.appiconset/AppIcon.png")
        NSApplication.shared.setActivationPolicy(.regular)
        NSApplication.shared.activate()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

private struct PreviewSession: View {
    @State private var model: Workspace?
    @State private var error: String?

    var body: some View {
        Group {
            if let model {
                WorkspaceView(workspace: model, disconnect: { NSApplication.shared.terminate(nil) })
            } else if let error {
                BlankSlate(symbol: "exclamationmark.triangle", title: "预览启动失败", hint: error)
            } else {
                VStack(spacing: 18) {
                    Avatar(glyph: .maus, size: 92, state: .thinking)
                    Text("正在准备本地样例…").font(.maus(15)).foregroundStyle(Palette.inkSecondary)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.app.ignoresSafeArea()).mausStyle()
        .task {
            guard model == nil else { return }
            do {
                guard let endpoint = readLine(), let token = readLine(),
                      endpoint.range(of: #"^http://127\.0\.0\.1:[1-9]\d{0,4}$"#, options: .regularExpression) != nil
                else { throw ClientError.invalidAddress }
                let invitation = try Invitation(address: endpoint, code: token)
                let link = try await Server.pair(invitation, attempt: UUID())
                guard link.origin == invitation.origin, link.routes == nil else { throw ClientError.invalidResponse }
                let server = Server(connection: link)
                let workspace = Workspace(server: server, file: nil)
                try await PreviewSeed.prepare(server)
                try await workspace.refresh()
                workspace.connect()
                model = workspace
            } catch { self.error = error.localizedDescription }
        }
        .onDisappear { model?.suspend() }
    }
}
#endif
