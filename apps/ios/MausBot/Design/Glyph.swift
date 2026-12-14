import SwiftUI

struct Glyph: Equatable, Hashable {
    var shape: String
    var ink: String

    init(_ shape: String, _ ink: String) {
        self.shape = shape
        self.ink = ink
    }

    init(body: String?, color: String?, original: Bool = false) {
        let parts = (body ?? "").split(separator: "-").map(String.init)
        if parts.count == 3, parts[0] == "glyph", Palette.shapes.contains(parts[1]), Palette.inks.contains(parts[2]) {
            self.init(parts[1], parts[2])
        } else if original {
            self = .maus
        } else {
            let legacy = ["cursor": "wedge", "blob": "cloud", "circle": "blob", "squircle": "square",
                          "capsule": "tablet", "drop": "teardrop", "shield": "house", "hexagon": "hex",
                          "diamond": "sparkle", "star": "star"]
            self.init(legacy[body ?? ""] ?? "blob", Palette.legacy[color ?? ""] ?? "purple")
        }
    }
    static let maus = Glyph("wedge", "orange")
    var value: String { "glyph-\(shape)-\(ink)" }
    var color: Color { Color(rgba: Palette.inkValues[ink] ?? Palette.inkValues["purple"]!) }
    var botColor: String {
        switch ink {
        case "black", "gray": return "silver"
        case "brown", "amber": return "orange"
        default: return ink
        }
    }
}

enum Expression: String, CaseIterable {
    case idle, thinking, searching, working, speaking, waiting, happy, error

    var label: String {
        switch self {
        case .idle: "空闲"
        case .thinking: "思考中"
        case .searching: "搜索中"
        case .working: "处理中"
        case .speaking: "回复中"
        case .waiting: "等你确认"
        case .happy: "已完成"
        case .error: "需要关注"
        }
    }

    var showsEyes: Bool { self == .idle || self == .working || self == .speaking }

    static func status(of peer: Peer) -> Expression {
        peer.waiting ? .waiting : peer.active ? .working : .idle
    }
}

struct TypingGlance {
    private var began: Date?
    private var last: Date?

    mutating func note(at time: Date = .now) {
        let progress = Self.strength(age(at: time))
        began = time.addingTimeInterval(-0.16 * progress)
        last = time
    }

    func age(at time: Date) -> Double {
        guard let began, let last else { return 2 }
        let rise = max(0, time.timeIntervalSince(began))
        return rise < 0.16 ? rise : max(0.16, time.timeIntervalSince(last))
    }

    static func strength(_ age: Double) -> Double {
        min(1, max(0, age / 0.16), max(0, (1.2 - age) / 0.28))
    }
}

struct Pose {
    var rotation = 0.0
    var y = 0.0
    var scaleX = 1.0
    var scaleY = 1.0
    var eyes = 1.0
    var gaze = 0.0

    static func sample(_ state: Expression, elapsed t: Double, typing: Double, seed: Double) -> Pose {
        var p = Pose()
        func wave(_ seconds: Double) -> Double { sin(2 * .pi * t / seconds) }
        func bump(_ value: Double) -> Double { pow(sin(.pi * min(1, max(0, value))), 2) }
        let clock = (t + seed).truncatingRemainder(dividingBy: 18.4)
        for onset in [2.68, 8.32, 11.51, 15.78] where (onset...onset + 0.26).contains(clock) {
            let blink = clock - onset
            let progress = min(blink / 0.095, 1, (0.26 - blink) / 0.132)
            p.eyes = 1 - 0.91 * smooth(progress)
        }
        p.gaze = 5 * smooth(TypingGlance.strength(typing))
        switch state {
        case .idle:
            let phase = (t + seed).truncatingRemainder(dividingBy: 6)
            p.rotation = 4 * bump((phase - 3.3) / 1.2) - 3 * bump((phase - 4.2) / 1.45)
            p.y = -2 * bump((phase - 3.3) / 1.4)
        case .working:
            p.rotation = 5 * wave(1.45)
            p.y = -3 * bump(t.truncatingRemainder(dividingBy: 1.45) / 1.2)
            p.scaleY = 1 + 0.035 * wave(1.45)
            p.scaleX = 1 / p.scaleY
        case .speaking:
            p.rotation = 3 * wave(1.1)
            p.scaleX = 1 + 0.045 * wave(1.1)
            p.scaleY = 1 / p.scaleX
            p.y = -3 * bump((t.truncatingRemainder(dividingBy: 1.1) - 0.38) / 0.64)
        case .happy:
            let squash = bump(t / 0.25) + 0.5 * bump((t - 0.46) / 0.21)
            let hop = bump((t - 0.14) / 0.41)
            p.y = 3 * squash - 9 * hop
            p.scaleX = 1 + 0.09 * squash - 0.05 * hop
            p.scaleY = 1 / p.scaleX
            p.rotation = -7 * hop
        case .error: p.rotation = 7 * wave(0.22) * bump(t / 0.5)
        default: break
        }
        return p
    }

    static func smooth(_ fraction: Double) -> Double {
        let t = min(1, max(0, fraction))
        return t * t * (3 - 2 * t)
    }

    func transition(from old: Pose, elapsed: Double) -> Pose {
        let k = Self.smooth(elapsed / 0.28)
        func blend(_ a: Double, _ b: Double) -> Double { a * (1 - k) + b * k }
        return Pose(rotation: blend(old.rotation, rotation), y: blend(old.y, y),
                    scaleX: blend(old.scaleX, scaleX), scaleY: blend(old.scaleY, scaleY),
                    eyes: blend(old.eyes, eyes), gaze: blend(old.gaze, gaze))
    }
}

struct Avatar: View {
    var glyph: Glyph
    var size: CGFloat
    var state: Expression = .idle
    var animates: Bool = true
    var typed: TypingGlance? = nil
    var seed: String = ""
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var phase
    @State private var since = Date()
    @State private var visible = false
    @State private var previous: Expression = .idle
    @State private var previousPose = Pose()
    @State private var previousTime = 0.0
    @State private var pop = false

    private var offset: Double {
        Double(seed.utf8.reduce(0) { ($0 * 31 + Int($1)) % 2000 }) / 1000
    }

    var body: some View {
        let active = animates && !reduced && visible && phase == .active
        TimelineView(.animation(minimumInterval: size > 48 ? 1.0/60 : 1.0/30, paused: !active)) { tick in
            let t = max(0, tick.date.timeIntervalSince(since))
            let inputTime = typed?.age(at: tick.date) ?? 2
            let pose = active ? Pose.sample(state, elapsed: t, typing: inputTime, seed: offset) : Pose()
            GlyphFrame(glyph: glyph, size: size, state: state, elapsed: active ? t : 0,
                       pose: active ? pose.transition(from: previousPose, elapsed: t) : Pose(),
                       previous: active ? previous : state, previousTime: previousTime, previousPose: previousPose)
        }
        .frame(width: size, height: size)
        .scaleEffect(active && !pop ? 0.96 : 1)
        .onAppear {
            visible = true
            previous = state
            since = .now
            withAnimation(!reduced && animates ? .spring(duration: 0.30, bounce: 0.25) : nil) { pop = true }
        }
        .onDisappear { visible = false }
        .onChange(of: state) { old, _ in
            previous = old
            let now = Date()
            previousTime = max(0, now.timeIntervalSince(since))
            let current = Pose.sample(old, elapsed: previousTime, typing: typed?.age(at: now) ?? 2, seed: offset)
            previousPose = current.transition(from: previousPose, elapsed: previousTime)
            since = now
        }
        .accessibilityHidden(true)
    }
}

struct GlyphFrame: View {
    let glyph: Glyph
    let size: CGFloat
    let state: Expression
    let elapsed: Double
    let pose: Pose
    let previous: Expression
    let previousTime: Double
    let previousPose: Pose

    var body: some View {
        Canvas { context, bounds in
            context.translateBy(x: bounds.width / 2, y: bounds.height / 2)
            context.scaleBy(x: size / 100, y: size / 100)
            context.translateBy(x: 0, y: pose.y)
            context.rotate(by: .degrees((size < 80 ? -19 : 0) + pose.rotation))
            context.scaleBy(x: pose.scaleX, y: pose.scaleY)
            context.translateBy(x: -50, y: -50)
            let outline = Palette.path(glyph.shape)
            context.fill(outline, with: .color(glyph.color))
            if glyph.ink == "black" { context.stroke(outline, with: .color(.white.opacity(0.3)), lineWidth: 1) }
            if size < 80 {
                context.translateBy(x: 9, y: -4)
                context.concatenate(CGAffineTransform(a: 1, b: 0, c: 0.087, d: 1, tx: 0, ty: 0))
            }
            context.translateBy(x: 0, y: pose.gaze)
            if previous == state || elapsed >= 0.35 || (previous.showsEyes && state.showsEyes) {
                drawFace(&context, state, elapsed, pose.eyes)
            } else if (previous.showsEyes && state == .happy) || (previous == .happy && state.showsEyes) {
                let ratio = elapsed / 0.35
                drawSmile(&context, amount: state == .happy ? ratio : 1 - ratio, eyes: pose.eyes)
            } else {
                let incoming = elapsed >= 0.14
                let openness = incoming ? (elapsed - 0.14) / 0.21 : 1 - elapsed / 0.14
                context.translateBy(x: 50, y: 50)
                context.scaleBy(x: 0.8 + 0.2 * Pose.smooth(openness), y: max(0.04, Pose.smooth(openness)))
                context.translateBy(x: -50, y: -50)
                if incoming { drawFace(&context, state, elapsed, pose.eyes) }
                else { drawFace(&context, previous, previousTime + elapsed, previousPose.eyes) }
            }
        }
        .frame(width: size * 1.32, height: size * 1.32)
        .frame(width: size, height: size)
    }

    private func drawSmile(_ context: inout GraphicsContext, amount: Double, eyes: Double) {
        if amount < 0.4 {
            drawFace(&context, .idle, 0, eyes * (1 - Pose.smooth(amount / 0.4)) + 0.13 * Pose.smooth(amount / 0.4))
            return
        }
        let rise = Pose.smooth((amount - 0.4) / 0.6)
        let half = 3.5 + 2.5 * rise
        let y = 50 + 2 * rise
        var arcs = Path()
        for center in [41 - 2 * rise, 59 + 2 * rise] {
            arcs.move(to: CGPoint(x: center - half, y: y))
            arcs.addQuadCurve(to: CGPoint(x: center + half, y: y), control: CGPoint(x: center, y: 50 - 10 * rise))
        }
        context.stroke(arcs, with: .color(.white), style: StrokeStyle(lineWidth: 3 + 3 * rise, lineCap: .round))
    }

    private func drawFace(_ context: inout GraphicsContext, _ expression: Expression, _ t: Double, _ eyes: Double) {
        func dot(_ x: CGFloat, _ y: CGFloat, _ r: CGFloat) -> Path {
            Path(ellipseIn: CGRect(x: x-r, y: y-r, width: 2*r, height: 2*r))
        }
        let white = GraphicsContext.Shading.color(.white)
        switch expression {
        case .thinking:
            for i in 0..<3 {
                let phase = (t + 1 - Double(i) * 0.12).truncatingRemainder(dividingBy: 1)
                let up = t > 0 ? max(0, sin(.pi * min(1, phase / 0.55))) : 0
                context.fill(dot(36 + 14 * CGFloat(i), 50 - up * 9, 4.6), with: white)
            }
        case .searching, .waiting:
            context.stroke(dot(50, 50, 14), with: .color(.white.opacity(0.55)), lineWidth: 4)
            let angle = 2 * .pi * t / 1.6
            let end = CGPoint(x: 50 + 14 * sin(angle), y: 50 - 14 * cos(angle))
            if expression == .searching {
                var arm = Path()
                arm.move(to: CGPoint(x: 50, y: 50))
                arm.addLine(to: end)
                context.stroke(arm, with: white, lineWidth: 4)
            }
            context.fill(dot(end.x, end.y, 5), with: white)
        case .happy: drawSmile(&context, amount: 1, eyes: eyes)
        case .error:
            context.fill(Path(roundedRect: CGRect(x: 46, y: 32, width: 8, height: 23), cornerRadius: 4), with: white)
            context.fill(dot(50, 65, 4.5), with: white)
        default:
            for x: CGFloat in [36, 54] {
                context.fill(Path(roundedRect: CGRect(x: x, y: 50 - 11.5 * eyes, width: 10, height: 23 * eyes),
                                  cornerRadius: 5), with: white)
            }
        }
    }
}

struct Identity: View {
    var peer: Peer
    var size: CGFloat
    var state: Expression
    var peers: [Peer]
    var typed: TypingGlance?
    var animated = true
    var body: some View {
        if let members = peer.memberIds {
            let profiles = members.compactMap { id in peers.first { $0.id == id } }
            if peer.dm == true && !profiles.isEmpty {
                let side = profiles.count == 1 ? size : size * 0.62
                HStack(spacing: -size * 0.24) {
                    ForEach(profiles.prefix(2)) { profile in
                        Avatar(glyph: profile.glyph, size: side, animates: false)
                            .background(Palette.app, in: Circle())
                    }
                }.frame(width: size, height: size)
            } else {
                Image(systemName: "person.2")
                    .font(.system(size: min(size * 0.62, 18), weight: .medium))
                    .foregroundStyle(Palette.inkSecondary).frame(width: size, height: size)
            }
        } else {
            Avatar(glyph: peer.glyph, size: size, state: state, animates: animated,
                   typed: typed, seed: peer.id).id(peer.id)
        }
    }
}
