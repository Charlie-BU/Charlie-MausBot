import SwiftUI

enum MausMotion {
    private static func settle(_ duration: Double) -> Animation {
        .timingCurve(0.22, 1, 0.36, 1, duration: duration)
    }

    static let press = Animation.easeOut(duration: 0.12)
    static let message = settle(0.18)
    static let streamLine = Animation.timingCurve(0.24, 0.54, 0.28, 1, duration: 0.20)
    static let menu = settle(0.20)
    static let panel = settle(0.24)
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
}

struct TouchStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduced

    func makeBody(configuration: Configuration) -> some View {
        let down = enabled && configuration.isPressed
        configuration.label
            .opacity(enabled ? (down ? 0.70 : 1) : 0.45)
            .animation(reduced ? nil : MausMotion.press, value: down)
    }
}

struct SheetOrigin {
    let space: Namespace.ID
    var index = 0
}

extension View {
    @ViewBuilder func zoomSource(_ origin: SheetOrigin) -> some View {
        #if os(iOS)
        matchedTransitionSource(id: origin.index, in: origin.space)
        #else
        self
        #endif
    }

    @ViewBuilder func zoomSheet(from origin: SheetOrigin?) -> some View {
        #if os(iOS)
        if let origin {
            navigationTransition(.zoom(sourceID: origin.index, in: origin.space))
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
