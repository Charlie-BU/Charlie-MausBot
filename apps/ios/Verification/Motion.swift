#if os(macOS)
import AppKit
import CoreText
import SwiftUI

private struct MotionBoard: View {
    let time: Double
    private static let sequence: [(at: Double, mode: Expression)] = [
        (0, .idle), (5.6, .thinking), (7.5, .searching), (9.4, .working), (11.6, .speaking),
        (13.9, .waiting), (15.8, .error), (17, .working), (18.6, .happy), (19.5, .idle)
    ]
    private var index: Int { Self.sequence.lastIndex { $0.at <= time } ?? 0 }
    private var current: Expression { Self.sequence[index].mode }
    private var title: String { (0.42...1.94).contains(time) ? "输入中" : current.label }

    var body: some View {
        VStack(spacing: 0) {
            Spacer()
            character(.maus, size: 162, offset: 0)
            Text("MausBot").font(.maus(26, .semibold)).padding(.top, 20)
            Text(title).font(.maus(15, .medium)).foregroundStyle(Palette.inkSecondary)
                .padding(.top, 6).frame(height: 30)
            Spacer()
            HStack(spacing: 22) {
                character(Glyph("clover", "green"), size: 38, offset: 0.61)
                character(Glyph("cloud", "purple"), size: 38, offset: 1.22)
                character(Glyph("hex", "blue"), size: 38, offset: 1.85)
                character(Glyph("flower", "pink"), size: 38, offset: 0.08)
            }.padding(.bottom, 32)
        }
        .frame(width: 360, height: 450)
        .background(Palette.app)
        .mausStyle()
        .environment(\.colorScheme, .light)
    }

    private func character(_ glyph: Glyph, size: CGFloat, offset: Double) -> some View {
        let entry = Self.sequence[index]
        let previous = Self.sequence[max(0, index - 1)]
        let lastAge = entry.at - previous.at
        let elapsed = time - entry.at
        let old = Pose.sample(previous.mode, elapsed: lastAge, typing: 2, seed: offset)
        let keyboard = index == 0 && time > 0.42 ? max(0, time - 0.47) : 2
        let pose = Pose.sample(current, elapsed: elapsed, typing: keyboard, seed: offset)
        return GlyphFrame(glyph: glyph, size: size, state: current, elapsed: elapsed,
                          pose: pose.transition(from: old, elapsed: elapsed), previous: previous.mode,
                          previousTime: lastAge, previousPose: old)
    }
}

@main @MainActor
struct Motion {
    static func main() throws {
        let app = NSApplication.shared
        app.setActivationPolicy(.prohibited)
        app.appearance = NSAppearance(named: .aqua)
        CTFontManagerRegisterFontsForURL(URL(filePath: "MausBot/Resources/geist.ttf") as CFURL, .process, nil)
        let width = 720, height = 900, fps = 60
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
        let length = width * height * 4
        guard let buffer = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                     bytesPerRow: width * 4, space: colorSpace,
                                     bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let address = buffer.data else { throw ClientError.invalidFile }
        let bounds = CGRect(x: 0, y: 0, width: width, height: height)
        for i in 0..<(21 * fps) {
            try autoreleasepool {
                let renderer = ImageRenderer(content: MotionBoard(time: Double(i) / Double(fps)))
                renderer.scale = 2
                guard let frame = renderer.cgImage else { throw ClientError.invalidFile }
                buffer.draw(frame, in: bounds)
                try FileHandle.standardOutput.write(contentsOf: Data(bytesNoCopy: address, count: length, deallocator: .none))
            }
        }
    }
}
#endif
