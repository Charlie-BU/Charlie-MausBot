import SwiftUI

typealias Palette = WebDesign

extension Color {
    init(rgba value: UInt32) {
        self.init(.sRGB, red: Double(value >> 24) / 255,
                  green: Double((value >> 16) & 255) / 255,
                  blue: Double((value >> 8) & 255) / 255,
                  opacity: Double(value & 255) / 255)
    }

    static func themed(_ light: UInt32, _ dark: UInt32) -> Color {
        #if os(iOS)
        return Color(uiColor: UIColor { traits in
            let value = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat(value >> 24) / 255, green: CGFloat((value >> 16) & 255) / 255,
                           blue: CGFloat((value >> 8) & 255) / 255, alpha: CGFloat(value & 255) / 255)
        })
        #else
        return Color(nsColor: NSColor(name: nil) { appearance in
            let value = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? dark : light
            return NSColor(srgbRed: CGFloat(value >> 24) / 255, green: CGFloat((value >> 16) & 255) / 255,
                           blue: CGFloat((value >> 8) & 255) / 255, alpha: CGFloat(value & 255) / 255)
        })
        #endif
    }
}

extension View {
    func mausStyle() -> some View {
        font(.body).foregroundStyle(Palette.ink).tint(Palette.accentText).buttonStyle(TouchStyle())
    }

    func fieldSurface() -> some View {
        padding(.horizontal, 14).frame(minHeight: 48)
            .background(Palette.panel, in: RoundedRectangle(cornerRadius: 14))
    }
}

struct InkButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduced
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).padding(.horizontal, 18)
            .frame(minHeight: 46).foregroundStyle(enabled ? Palette.app : Palette.inkSecondary)
            .background(enabled ? Palette.ink : Palette.inset, in: Capsule())
            .opacity(enabled && configuration.isPressed ? 0.85 : 1)
            .animation(reduced ? nil : MausMotion.press, value: configuration.isPressed)
    }
}

struct IconButton: View {
    var symbol: String
    var label: String
    var size: CGFloat = 17
    var action: () -> Void
    init(_ symbol: String, _ label: String, size: CGFloat = 17, action: @escaping () -> Void) {
        self.symbol = symbol
        self.label = label
        self.size = size
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol).font(.system(size: size, weight: .medium))
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel(label)
    }
}

struct SheetTitle: View {
    let text: String
    @Environment(\.dismiss) private var dismiss
    var busy: Bool
    init(_ text: String, busy: Bool = false) { self.text = text; self.busy = busy }
    var body: some View {
        HStack {
            Text(text).font(.title3.bold()).accessibilityAddTraits(.isHeader)
            Spacer()
            IconButton("xmark", "关闭", size: 15) { dismiss() }
                .plate(interactive: true).accessibilityIdentifier("close-panel").disabled(busy)
        }
        .padding(.leading, 20).padding(.trailing, 14).padding(.top, 14)
    }
}

struct BlankSlate: View {
    let symbol: String
    let title: String
    var hint: String?
    var body: some View {
        VStack(spacing: 9) {
            Image(systemName: symbol).font(.system(size: 26)).foregroundStyle(Palette.inkTertiary)
            Text(title).font(.headline)
            if let hint { Text(hint).font(.footnote).foregroundStyle(Palette.inkSecondary) }
        }
        .multilineTextAlignment(.center).padding(26).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

extension Glyph {
    var outgoingColors: (UInt32, UInt32) {
        Palette.glyphBubbles[ink] ?? Palette.glyphBubbles["purple"]!
    }
}

extension Peer {
    var outgoingColors: (UInt32, UInt32) {
        if !isGroup { return glyph.outgoingColors }
        return Palette.bubbles[color ?? ""] ?? Palette.bubbles["chrome"]!
    }
    var glyph: Glyph {
        mascotBody.flatMap(Glyph.init(value:)) ?? (defaultBot == nil ? .placeholder : .maus)
    }
}

func copyText(_ value: String) {
    #if os(iOS)
    UIPasteboard.general.string = value
    #else
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(value, forType: .string)
    #endif
}

struct IconMenu<Content: View>: View {
    let symbol: String
    let label: String
    @ViewBuilder let items: () -> Content

    var body: some View {
        Menu(content: items) {
            Image(systemName: symbol).font(.system(size: 18, weight: .medium))
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden)
        .frame(width: 44, height: 44).accessibilityLabel(label)
    }
}
