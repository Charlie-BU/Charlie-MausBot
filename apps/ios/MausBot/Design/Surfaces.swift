import SwiftUI

struct OutgoingSurface: View {
    let colors: (UInt32, UInt32)
    var tail: HorizontalEdge = .trailing
    @Environment(\.accessibilityReduceTransparency) private var opaque
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.colorScheme) private var scheme

    private var shape: UnevenRoundedRectangle {
        UnevenRoundedRectangle(
            topLeadingRadius: 20,
            bottomLeadingRadius: tail == .leading ? 8 : 20,
            bottomTrailingRadius: tail == .trailing ? 8 : 20,
            topTrailingRadius: 20
        )
    }
    private var light: Color { Color(rgba: colors.0) }
    private var deep: Color { Color(rgba: colors.1) }

    private var shade: Double {
        let rgb = [colors.0 >> 24, (colors.0 >> 16) & 255, (colors.0 >> 8) & 255]
        return (rgb.max()! - rgb.min()!) < 32 ? 0.13 : 0.03
    }

    var body: some View {
        let tint = LinearGradient(colors: [light, deep], startPoint: .topTrailing, endPoint: .bottomLeading)
        if opaque || contrast == .increased {
            shape.fill(tint).overlay(shape.fill(.black.opacity(contrast == .increased ? 0.21 : 0)))
        } else {
            glass
                .overlay(shape.fill(tint.opacity(0.68)))
                .overlay {
                    GeometryReader { geometry in
                        let rim = min(0.45, 9 / max(1, geometry.size.height))
                        let body = Color.black.opacity(shade)
                        shape.fill(LinearGradient(stops: [
                            .init(color: .white.opacity(0.22), location: 0),
                            .init(color: body, location: rim),
                            .init(color: body, location: 1 - rim),
                            .init(color: .white.opacity(0.1), location: 1)
                        ], startPoint: .top, endPoint: .bottom))
                    }
                }
                .overlay {
                    let edge = LinearGradient(colors: [.white.opacity(0.61), .white.opacity(0.06),
                                                       .white.opacity(0.04), .white.opacity(0.42)],
                                              startPoint: .topLeading, endPoint: .bottomTrailing)
                    shape.strokeBorder(edge, lineWidth: 0.75)
                }
        }
    }

    @ViewBuilder private var glass: some View {
        if #available(iOS 26, macOS 26, *) {
            Color.clear.glassEffect(.regular.tint(deep.opacity(0.84)), in: shape)
        } else {
            frosted
        }
    }

    private var frosted: some View {
        shape.fill(.thinMaterial)
            .overlay(shape.fill(deep.opacity(scheme == .dark ? 0.56 : 0.8)))
    }
}

private struct FloatingSurface: ViewModifier {
    let radius: CGFloat
    let interactive: Bool
    let morph: Namespace.ID?
    @Environment(\.accessibilityReduceTransparency) private var opaque
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.colorScheme) private var scheme
    @Environment(\.displayScale) private var scale

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: radius, style: .continuous) }

    @ViewBuilder func body(content: Content) -> some View {
        if opaque || contrast == .increased {
            content.background(Palette.composer, in: shape)
                .overlay(shape.strokeBorder(Palette.ink.opacity(contrast == .increased ? 0.52 : 0.19),
                                            lineWidth: contrast == .increased ? 1 : 1 / scale).allowsHitTesting(false))
        } else {
            if #available(iOS 26, macOS 26, *) {
                let panel = content
                    .background(Palette.composer.opacity(interactive ? 0 : 0.61), in: shape)
                    .glassEffect(.regular.interactive(interactive && !reduced), in: shape)
                if let morph, !reduced {
                    panel.glassEffectID("surface", in: morph).glassEffectTransition(.matchedGeometry)
                } else if reduced {
                    panel
                } else {
                    panel.glassEffectTransition(.materialize)
                }
            } else {
                frosted(content)
            }
        }
    }

    private func frosted(_ content: Content) -> some View {
        let dark = scheme == .dark
        let rim = LinearGradient(colors: [.white.opacity(dark ? 0.27 : 0.94), .white.opacity(dark ? 0.07 : 0.2),
                                          .white.opacity(dark ? 0.14 : 0.66)], startPoint: .topLeading, endPoint: .bottomTrailing)
        return content.background {
            shape.fill(.regularMaterial)
                .shadow(color: .black.opacity(dark ? 0.16 : 0.075), radius: 7, y: 2)
                .overlay(shape.fill(Palette.composer.opacity(dark ? 0.34 : 0.58)))
                .overlay(shape.strokeBorder(rim, lineWidth: 1))
                .overlay(shape.stroke(.black.opacity(dark ? 0.28 : 0.12), lineWidth: 1 / scale))
                .allowsHitTesting(false)
        }
    }
}

private struct EdgeFade: ViewModifier {
    let edge: VerticalEdge
    @Environment(\.accessibilityReduceTransparency) private var opaque
    @Environment(\.colorSchemeContrast) private var contrast
    func body(content: Content) -> some View {
        let top = edge == .top
        let solid = opaque || contrast == .increased
        content.background {
            LinearGradient(stops: [
                .init(color: Palette.app, location: 0),
                .init(color: Palette.app.opacity(solid ? 1 : 0.78), location: 0.59),
                .init(color: Palette.app.opacity(0), location: 1)
            ], startPoint: top ? .top : .bottom, endPoint: top ? .bottom : .top)
            .padding(top ? .bottom : .top, -18)
            .ignoresSafeArea(edges: top ? .top : .bottom)
            .allowsHitTesting(false)
        }
    }
}

private struct SheetSurface: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var opaque
    @Environment(\.colorSchemeContrast) private var contrast
    func body(content: Content) -> some View {
        let solid = opaque || contrast == .increased
        content.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(Palette.app.opacity(solid ? 1 : 0.82).ignoresSafeArea())
            .mausStyle()
            .presentationBackground(solid ? AnyShapeStyle(Palette.app) : AnyShapeStyle(.regularMaterial))
            .presentationDragIndicator(.visible)
    }
}

extension View {
    func plate(_ radius: CGFloat = 22, interactive: Bool = false, morph: Namespace.ID? = nil) -> some View {
        modifier(FloatingSurface(radius: radius, interactive: interactive, morph: morph))
    }

    @ViewBuilder func glassGroup() -> some View {
        if #available(iOS 26, macOS 26, *) {
            GlassEffectContainer(spacing: 2) { self }
        } else { self }
    }

    @ViewBuilder func floatingBar<Bar: View>(_ edge: VerticalEdge, @ViewBuilder content: () -> Bar) -> some View {
        if #available(iOS 26, macOS 26, *) {
            safeAreaBar(edge: edge, spacing: 0, content: content)
                .scrollEdgeEffectStyle(.soft, for: edge == .top ? .top : .bottom)
        } else {
            safeAreaInset(edge: edge, spacing: 0) { content().modifier(EdgeFade(edge: edge)) }
        }
    }

    func sheetSurface() -> some View { modifier(SheetSurface()) }
}
