#if targetEnvironment(macCatalyst)
import SwiftUI
import UIKit

@MainActor
enum Walkthrough {
    static func record(take: String) async throws {
        let effects = take == "--effects"
        let closeUp = take == "--stream"
        let model = Showcase.make()
        let navigation = Navigation()
        if closeUp { StreamingExchange.prepare(model) }
        let bounds = CGRect(x: 0, y: 0, width: 390, height: closeUp ? 344 : 764)
        let root = Group {
            if closeUp { StreamingExchange(model: model).environment(navigation) }
            else { WorkspaceView(workspace: model, disconnect: {}) }
        }
            .frame(width: bounds.width, height: bounds.height)
            .background(Palette.app)
            .environment(\.displayScale, 2)
            .environment(\.colorScheme, effects ? .dark : .light)
            .environment(\.scenePhase, .active)
            .environment(\.locale, Locale(identifier: "zh-Hans"))
        let host = try CaptureHost(root, bounds: bounds, dark: effects)
        defer { host.detach() }
        let scale: CGFloat = 2
        let width = Int(bounds.width * scale)
        let height = Int(bounds.height * scale)
        let color = CGColorSpaceCreateDeviceRGB()
        var bytes = Data(count: width * height * 4)
        let frames = closeUp ? 192 : 480
        var samples: [Double] = []
        let start = CACurrentMediaTime()
        for frame in 0..<frames {
            let finish = start + Double(frame + 1) / 30
            if closeUp { StreamingExchange.update(model, frame: frame) }
            else if effects { try Effects.update(model, view: host.view, frame: frame) }
            else { update(model, frame: frame) }
            try await Task.sleep(for: .seconds(max(finish - CACurrentMediaTime() - 0.011, 0.001)))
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
                samples.append(CACurrentMediaTime() - start)
                try FileHandle.standardOutput.write(contentsOf: bytes)
            }
        }
        let times = samples.enumerated().map { index, elapsed in "\(index),\(Int(elapsed * 1_000))" }
        let path = URL(filePath: CommandLine.arguments[1]).appending(path: String(take.dropFirst(2)) + ".csv")
        try (["frame,elapsed_ms"] + times).joined(separator: "\n").write(to: path, atomically: true, encoding: .utf8)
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
            model.draft = Draft(text: "@小绘 把新版封面也带上吧。", nodes: [.init(id: "art", name: "小绘", start: 0)])
        case 465: model.listVisible = true
        default: break
        }
    }
}

@Observable @MainActor
private final class RevealSample {
    var text = "下午三点"
    var reference: String?
    var start: Double? = Double.nowMS - 10_000
}

private struct RevealLines: View {
    let sample: RevealSample
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            MarkdownView(text: sample.text, streamBegan: sample.start).equatable()
                .frame(height: 48)
            MarkdownView(text: sample.reference ?? sample.text)
                .frame(height: 48)
        }
        .foregroundStyle(.black)
        .padding(.leading, 12)
        .frame(width: 360, height: 96, alignment: .leading)
        .background(.white)
    }
}

extension Walkthrough {
    static func reveal() async throws {
        let sample = RevealSample()
        let root = RevealLines(sample: sample)
            .environment(Navigation())
            .environment(\.displayScale, 2)
            .environment(\.colorScheme, .light)
            .environment(\.scenePhase, .active)
            .environment(\.locale, Locale(identifier: "zh-Hans"))
        let bounds = CGRect(x: 0, y: 0, width: 360, height: 96)
        let host = try CaptureHost(root, bounds: bounds, dark: false)
        defer { host.detach() }
        let target = URL(filePath: CommandLine.arguments[1], directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: target, withIntermediateDirectories: true)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.opaque = true
        let canvas = UIGraphicsImageRenderer(bounds: bounds, format: format)

        func capture(_ index: Int) throws -> (ink: [Int], reference: [Int]) {
            host.view.layoutIfNeeded()
            let image = canvas.image { _ in
                host.view.drawHierarchy(in: bounds, afterScreenUpdates: true)
            }
            guard let cg = image.cgImage, let png = image.pngData(),
                  let context = CGContext(data: nil, width: cg.width, height: cg.height, bitsPerComponent: 8,
                                          bytesPerRow: cg.width, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0),
                  let bytes = context.data?.assumingMemoryBound(to: UInt8.self) else { throw ClientError.invalidFile }
            try png.write(to: target.appending(path: "line-\(index).png"))
            context.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
            let half = cg.width * cg.height / 2
            let ink = UnsafeBufferPointer(start: bytes, count: half * 2).map { 255 - Int($0) }
            return (Array(ink[..<half]), Array(ink[half...]))
        }

        try await Task.sleep(for: .milliseconds(160))
        let initial = try capture(0)
        let baseline = initial.reference.reduce(0, +)
        try check(initial.ink == initial.reference && baseline > 1_000, "A remounted live message is immediately visible")
        let prefix = initial.reference.indices.filter { initial.reference[$0] > 0 }
        var worst = 0
        var passes = true
        for batch in 0..<2 {
            let previous = try capture(batch * 20 + 1)
            let width = Int(bounds.width * format.scale)
            let lastColumn = previous.reference.indices.lazy.filter { previous.reference[$0] > 16 }.map { $0 % width }.max() ?? 0
            let retained = previous.reference.indices.filter { $0 % width <= lastColumn + 2 }
            func areas(_ pixels: [Int]) -> (old: Int, added: Int) {
                let old = retained.reduce(0) { $0 + pixels[$1] }
                return (old, pixels.reduce(0, +) - old)
            }
            let before = areas(previous.reference).old
            var stable = true
            sample.text += batch == 0 ? "  **确认** 文档  👋🏽 nova" : " 完成 [链接](https://example.org)"
            let start = CACurrentMediaTime()
            var ratios = [Double]()
            for step in 2...20 {
                if step == 4 && batch == 1 { sample.start = nil }
                try await Task.sleep(for: .milliseconds(17))
                let current = try capture(batch * 20 + step)
                if step == 3 {
                    let labels = AccessibilityCheck.labels(in: host.view)
                    try check(labels.count == 2 && labels.first == labels.last && labels.first?.contains("确认") == true,
                              "Batch \(batch + 1) exposes one continuous accessibility label like the static paragraph")
                }
                let elapsed = Int((CACurrentMediaTime() - start) * 1000)
                let difference = prefix.reduce(0) { $0 + abs(current.ink[$1] - current.reference[$1]) }
                worst = max(worst, difference)
                let live = areas(current.ink)
                let target = areas(current.reference)
                stable = stable && live.old * 100 >= min(before, target.old) * 99 &&
                    live.old * 100 <= max(before, target.old) * 101 && target.added > 1_000
                let ratio = Double(live.added) / Double(max(1, target.added))
                ratios.append(ratio)
                print("Batch \(batch + 1), frame \(batch * 20 + step), \(elapsed) ms, relative ink \(String(format: "%.4f", ratio))")
                if step == 20 { passes = passes && current.ink == current.reference }
            }
            try check(stable, "Batch \(batch + 1) keeps the entire preceding text visible")
            try check(ratios.contains { $0 > 0.05 && $0 < 0.97 } && zip(ratios, ratios.dropFirst()).allSatisfy { $0 <= $1 + 0.015 },
                      "Batch \(batch + 1) fades progressively without flashing")
        }
        try check(worst == 0, "Zero changed foreground pixels in the prefix across both updates")
        try check(passes, "Both batches settle to the exact static Markdown raster")
        sample.start = Double.nowMS - 10_000
        sample.text = "**会前准备"
        sample.reference = "**会前准备**"
        try await Task.sleep(for: .milliseconds(160))
        let opened = try capture(41)
        try check(opened.ink == opened.reference && opened.ink.reduce(0, +) > 1_000,
                  "A partial strong title matches the closed title without visible asterisks")
        for step in 42...43 {
            sample.text += "*"
            try await Task.sleep(for: .milliseconds(36))
            let next = try capture(step)
            try check(next.ink == opened.ink && next.ink == next.reference,
                      "Closing delimiter \(step - 41) changes no title pixels")
        }
        sample.text = "**原样"
        sample.reference = "**原样**"
        try await Task.sleep(for: .milliseconds(500))
        let pending = try capture(44)
        try check(pending.ink == pending.reference && pending.ink != opened.ink,
                  "A replacement remains provisional while the stream is active")
        sample.reference = nil
        sample.start = nil
        try await Task.sleep(for: .milliseconds(500))
        let raw = try capture(45)
        try check(raw.ink == raw.reference && raw.ink != pending.ink,
                  "An unfinished title settles to its literal saved text")
    }

    private static func check(_ ok: Bool, _ label: String) throws {
        guard ok else { throw NSError(domain: "StreamReveal", code: 1, userInfo: [NSLocalizedDescriptionKey: label]) }
        print("✓", label)
    }
}
#endif
