#if targetEnvironment(macCatalyst)
import SwiftUI
import UIKit

@MainActor
enum Walkthrough {
    static func record() async throws {
        let model = Showcase.make()
        let bounds = CGRect(x: 0, y: 0, width: 390, height: 764)
        let root = WorkspaceView(workspace: model, disconnect: {})
            .frame(width: bounds.width, height: bounds.height)
            .background(Palette.app)
            .environment(\.displayScale, 2)
            .environment(\.colorScheme, .light)
            .environment(\.scenePhase, .active)
            .environment(\.locale, Locale(identifier: "zh-Hans"))
        let host = try CaptureHost(root, bounds: bounds, dark: false)
        defer { host.detach() }
        let scale: CGFloat = 2
        let width = Int(bounds.width * scale)
        let height = Int(bounds.height * scale)
        let color = CGColorSpaceCreateDeviceRGB()
        var bytes = Data(count: width * height * 4)
        let start = Date.now
        for frame in 0..<480 {
            let finish = start.addingTimeInterval(Double(frame + 1) / 30)
            update(model, frame: frame)
            try await Task.sleep(for: .seconds(max(finish.timeIntervalSinceNow - 0.011, 0.001)))
            try autoreleasepool {
                host.view.layoutIfNeeded()
                try bytes.withUnsafeMutableBytes { raw in
                    let info = CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
                    guard let context = CGContext(data: raw.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                                  bytesPerRow: width * 4, space: color, bitmapInfo: info)
                    else { throw ClientError.invalidFile }
                    context.translateBy(x: 0, y: CGFloat(height))
                    context.scaleBy(x: scale, y: -scale)
                    UIGraphicsPushContext(context)
                    defer { UIGraphicsPopContext() }
                    guard host.view.drawHierarchy(in: bounds, afterScreenUpdates: true) else { throw ClientError.invalidFile }
                }
                try FileHandle.standardOutput.write(contentsOf: bytes)
            }
        }
    }

    private static func update(_ model: Workspace, frame: Int) {
        let page = Showcase.page("plan")
        let question = page.messages[4].text!
        var answer = page.messages[5]
        answer.turnId = "turn"
        answer.itemId = "answer"
        switch frame {
        case 45:
            model.open(model.peers[0])
            model.history.replace(Page(messages: Array(page.messages.prefix(4))))
        case 78...119:
            let count = ((frame - 77) * question.count + 41) / 42
            model.draft.text = String(question.prefix(count))
        case 132:
            var line = page.messages[4]
            line.sendId = "client"
            model.arrivedAt = .now
            model.lastSendID = line.sendId
            model.draft = Draft()
            model.accept(line, in: "plan")
            model.history.apply(.init(type: "turn.started", turnId: "turn"), sender: nil)
        case 161...248:
            let text = answer.text!
            let from = text.index(text.startIndex, offsetBy: (frame - 161) * text.count / 88)
            let until = text.index(text.startIndex, offsetBy: (frame - 160) * text.count / 88)
            model.history.apply(RuntimeChange(type: "content.delta", eventId: "part-\(frame)", itemId: answer.itemId,
                                              turnId: answer.turnId, streamKind: "assistant_text",
                                              delta: String(text[from..<until])), sender: nil)
        case 249:
            model.accept(answer, in: "plan")
            model.history.apply(.init(type: "turn.completed", turnId: "turn"), sender: nil)
        case 297: model.reply(to: answer)
        case 315: model.draft.text = "先发我一份简版吧。"
        case 345: model.listVisible = true
        case 375: model.open(model.peers[5])
        case 406: model.draft.text = "@"
        case 430:
            model.draft = Draft(text: "@小绘 把新版封面也带上吧。", mentions: ["art": "小绘"])
        case 465: model.listVisible = true
        default: break
        }
    }
}
#endif
