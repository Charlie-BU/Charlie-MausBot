import SwiftUI

struct BubbleActionKey: PreferenceKey {
    struct Menu {
        let anchor: Anchor<CGRect>
        let trailing: Bool
        let content: AnyView
    }
    static var defaultValue: Menu? { nil }
    static func reduce(value: inout Menu?, nextValue: () -> Menu?) {
        value = nextValue() ?? value
    }
}

struct FloatingBubbleActions: View {
    let menu: BubbleActionKey.Menu
    let bottom: CGFloat
    let top: CGFloat
    let dismiss: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var height: CGFloat = 0

    var body: some View {
        GeometryReader { proxy in
            let rect = proxy[menu.anchor]
            let lower = (bottom > 0 ? min(bottom, proxy.size.height) : proxy.size.height) - 8
            let upper = max(4, top)
            let width = min(274, max(1, proxy.size.width - 24))
            let h = height == 0 ? (menu.trailing ? 176 : 132) : height
            let fitsBelow = rect.maxY + 8 + h <= lower
            let y = max(upper, min(lower - h, fitsBelow ? rect.maxY + 8 : rect.minY - h - 8))
            ZStack(alignment: .topLeading) {
                Color.clear.contentShape(Rectangle()).onTapGesture(perform: dismiss)
                menu.content
                    .frame(width: width)
                    .fixedSize(horizontal: false, vertical: true)
                    .onGeometryChange(for: CGFloat.self) { ceil($0.size.height) } action: { height = $0 }
                    .offset(x: menu.trailing ? proxy.size.width - width - 12 : 12, y: y)
                    .accessibilityAction(.escape, dismiss)
            }
        }
        .transition(reduced ? .identity : .opacity.combined(with: .offset(y: 5)))
    }
}
