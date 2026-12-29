import SwiftUI

enum MausMotion {
    private static func settle(_ duration: Double) -> Animation {
        .timingCurve(0.22, 1, 0.36, 1, duration: duration)
    }

    static let press = Animation.easeOut(duration: 0.12)
    static let reducedFade = Animation.easeInOut(duration: 0.15)
    static let message = settle(0.18)
    static let fade = Animation.easeInOut(duration: 0.24)
    static let streamLine = Animation.timingCurve(0.24, 0.54, 0.28, 1, duration: 0.20)
    static let menu = settle(0.20)
    static let panel = settle(0.24)

    static func state(_ regular: Animation = panel, reduced: Bool) -> Animation {
        reduced ? reducedFade : regular
    }
}

private struct DisclosureMask: ViewModifier {
    let amount: CGFloat

    func body(content: Content) -> some View {
        content.clipShape(Rectangle().scale(x: 1, y: amount, anchor: .top)).opacity(amount)
    }
}

extension AnyTransition {
    static var revealRows: AnyTransition {
        .modifier(active: DisclosureMask(amount: 0), identity: DisclosureMask(amount: 1))
    }

    static func appear(from anchor: UnitPoint) -> AnyTransition {
        .asymmetric(
            insertion: .scale(scale: 0.95, anchor: anchor).combined(with: .opacity),
            removal: .scale(scale: 0.975, anchor: anchor).combined(with: .opacity)
        )
    }

    static var lift: AnyTransition { .offset(y: 8).combined(with: .opacity) }
    static var unfold: AnyTransition { .offset(y: -7).combined(with: .opacity) }

    static func directionalSlide(forward: Bool, reduced: Bool) -> AnyTransition {
        if reduced { return .opacity }
        let delta: CGFloat = forward ? 18 : -18
        return .asymmetric(
            insertion: .offset(x: delta).combined(with: .opacity),
            removal: .offset(x: -delta * 0.6).combined(with: .opacity)
        )
    }
}

private struct WorkingShimmer: ViewModifier {
    let active: Bool
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        if active && phase == .active && !reduced && contrast != .increased {
            let base = Palette.inkSecondary
            let highlight = scheme == .dark ? Palette.ink : base.opacity(0.37)
            content.keyframeAnimator(initialValue: CGFloat(-0.55)) { text, center in
                text.foregroundStyle(LinearGradient(
                    colors: [base, highlight, base],
                    startPoint: UnitPoint(x: center - 0.48, y: 0.5),
                    endPoint: UnitPoint(x: center + 0.48, y: 0.5)
                ))
            } keyframes: { _ in
                LinearKeyframe(1.55, duration: 1.85)
                MoveKeyframe(-0.55)
            }
        } else {
            content
        }
    }
}

extension View {
    func workingShimmer(_ active: Bool = true) -> some View {
        modifier(WorkingShimmer(active: active))
    }

    func textButton(minWidth: CGFloat = 44, maxWidth: CGFloat? = nil, minHeight: CGFloat = 44) -> some View {
        buttonStyle(TouchStyle(minWidth: minWidth, maxWidth: maxWidth, minHeight: minHeight))
    }
}

struct TouchStyle: ButtonStyle {
    var minWidth: CGFloat?
    var maxWidth: CGFloat?
    var minHeight: CGFloat?
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduced

    func makeBody(configuration: Configuration) -> some View {
        let down = enabled && configuration.isPressed
        Group {
            if let minHeight {
                configuration.label.frame(minWidth: minWidth, maxWidth: maxWidth, minHeight: minHeight)
                    .contentShape(Rectangle())
            } else {
                configuration.label
            }
        }
        .opacity(enabled ? (down ? 0.70 : 1) : 0.45)
        .animation(reduced ? nil : MausMotion.press, value: down)
    }
}

struct SheetOrigin {
    let space: Namespace.ID
    var id: String

    init(space: Namespace.ID, id: String = "0") {
        self.space = space
        self.id = id
    }

    init(space: Namespace.ID, index: Int) {
        self.space = space
        self.id = String(index)
    }
}

extension View {
    @ViewBuilder func zoomSource(_ origin: SheetOrigin) -> some View {
        #if os(iOS)
        matchedTransitionSource(id: origin.id, in: origin.space)
        #else
        self
        #endif
    }

    @ViewBuilder func zoomSheet(from origin: SheetOrigin?) -> some View {
        #if os(iOS)
        if let origin {
            navigationTransition(.zoom(sourceID: origin.id, in: origin.space))
        } else { self }
        #else
        self
        #endif
    }
}

struct SelectionMark: View {
    let selected: Bool
    var inactive = Palette.inkSecondary
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        Image(systemName: selected ? "checkmark.circle.fill" : "circle")
            .foregroundStyle(selected ? Palette.accentText : inactive)
            .contentTransition(reduced ? .identity : .symbolEffect(.replace))
            .animation(reduced ? nil : MausMotion.message, value: selected)
            .accessibilityHidden(true)
    }
}
