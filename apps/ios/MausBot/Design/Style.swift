import SwiftUI

typealias Palette = WebDesign

extension WebDesign {
    static func providerMark(instance: Engines.Instance?, selection: ModelChoice? = nil) -> String? {
        if case let .preset(key) = instance?.icon, let mark = providerMarks[key.lowercased()] { return mark }
        for key in [instance?.serverKind, instance?.driverKind, instance?.id ?? selection?.instanceId, instance?.displayName] {
            if let key, let mark = brand(key) { return mark }
        }
        guard let choice = selection, !choice.model.isEmpty else { return nil }
        let advertised = instance?.models?.options.first { $0.id == choice.model }?.provider
        if let advertised, let mark = brand(advertised) { return mark }
        let parts = choice.model.split(separator: "/")
        if parts.count > 1, let mark = brand(String(parts[0])) { return mark }
        guard let family = parts.last?.prefix(while: { $0.isLetter }), !family.isEmpty else { return nil }
        return brand(String(family))
    }

    private static func brand(_ value: String) -> String? {
        let name = value.lowercased().filter { $0.isLetter || $0.isNumber }
        if let mark = providerMarks[name] { return mark }
        let key: String
        switch name {
        case "chatgpt", "gpt", "chatgptplan": key = "openai"
        case "claudeapi": key = "claude"
        case "xaiapi": key = "xai"
        case "gemini", "geminiagent", "googlegemini": key = "google"
        case "githubcopilot": key = "copilot"
        case "opencode": key = "opencodego"
        case "clineagent": key = "cline"
        case "ompagent", "ohmypi": key = "omp"
        case "factory": key = "droid"
        case "bedrock", "amazonbedrock": key = "aws"
        case "azureopenai", "microsoftazure": key = "azure"
        case "llama", "metallama": key = "meta"
        case "mistralai", "mixtral", "codestral": key = "mistral"
        case "moonshotai", "月之暗面": key = "moonshot"
        case "通义千问", "千问", "dashscope", "qwq": key = "qwen"
        case "glm", "chatglm", "智谱", "智谱清言", "zhipuai": key = "zhipu"
        case "豆包": key = "doubao"
        case "火山引擎": key = "volcengine"
        case "硅基流动", "siliconflow": key = "siliconcloud"
        case "混元", "腾讯混元": key = "hunyuan"
        case "文心一言", "ernie": key = "wenxin"
        case "mimo": key = "xiaomimimo"
        case "sonar": key = "perplexity"
        case "togetherai": key = "together"
        case "fireworksai": key = "fireworks"
        case "step", "阶跃星辰": key = "stepfun"
        default: return nil
        }
        return providerMarks[key]
    }
}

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

    func segmentedControl() -> some View {
        pickerStyle(.segmented).frame(maxWidth: .infinity)
    }

    func fieldSurface() -> some View {
        padding(.horizontal, 14).frame(minHeight: 48)
            .background(Palette.panel, in: RoundedRectangle(cornerRadius: 14))
    }
}

struct PagedTabs<Tab: Hashable, Content: View>: View {
    let tabs: [Tab]
    @Binding var selection: Tab
    @ViewBuilder let content: (Tab) -> Content

    var body: some View {
        #if os(iOS)
        TabView(selection: $selection) {
            ForEach(tabs, id: \.self) { tab in
                content(tab)
                    .tag(tab)
                    .accessibilityHidden(tab != selection)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        #else
        content(selection)
        #endif
    }
}

extension Binding {
    @MainActor func presenting<Choice: Equatable>(_ choice: Choice) -> Binding<Bool> where Value == Choice? {
        Binding<Bool>(get: { wrappedValue == choice }, set: { show in
            if show { wrappedValue = choice }
            else if wrappedValue == choice { wrappedValue = nil }
        })
    }
}

extension View {
    func confirmAction(_ title: String, isPresented: Binding<Bool>, message: String? = nil,
                       confirm: String, destructive: Bool = false, cancel: String = "取消",
                       perform: @escaping () -> Void) -> some View {
        @ViewBuilder func buttons(stacked: Bool) -> some View {
            Button(role: .cancel) { isPresented.wrappedValue = false } label: {
                Text(cancel).foregroundStyle(Palette.ink).fixedSize(horizontal: !stacked, vertical: true)
                    .multilineTextAlignment(.center).padding(.horizontal, 12).frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered).tint(.secondary)
            Button(role: destructive ? .destructive : nil) {
                isPresented.wrappedValue = false
                perform()
            } label: {
                Text(confirm).fontWeight(.medium).foregroundStyle(Palette.app).fixedSize(horizontal: !stacked, vertical: true)
                    .multilineTextAlignment(.center).padding(.horizontal, 12).frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent).tint(destructive ? Palette.danger : Palette.accentText)
        }
        return popover(isPresented: isPresented) {
            VStack(alignment: .leading, spacing: 10) {
                Text(verbatim: title).font(.headline).foregroundStyle(Palette.ink).accessibilityAddTraits(.isHeader)
                if let message = message?.nonempty {
                    ScrollView {
                        Text(verbatim: message).font(.subheadline).foregroundStyle(Palette.inkSecondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .scrollBounceBehavior(.basedOnSize).frame(maxHeight: 154).fixedSize(horizontal: false, vertical: true)
                }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { buttons(stacked: false) }
                    VStack(spacing: 8) { buttons(stacked: true) }
                }
                .padding(.top, 4)
            }
            .multilineTextAlignment(.leading).padding(18).frame(width: 288)
            .presentationBackground(Palette.app.opacity(0.65))
            .presentationCompactAdaptation(.popover)
        }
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

struct SheetTitle<Trailing: View>: View {
    let text: String
    @Environment(\.dismiss) private var dismiss
    var busy: Bool
    @ViewBuilder let trailing: () -> Trailing

    init(_ text: String, busy: Bool = false, @ViewBuilder trailing: @escaping () -> Trailing = { EmptyView() }) {
        self.text = text
        self.busy = busy
        self.trailing = trailing
    }
    var body: some View {
        HStack {
            Text(text).font(.title3.bold()).accessibilityAddTraits(.isHeader)
            Spacer()
            trailing()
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
        #if os(iOS)
        .menuOrder(.fixed)
        #endif
        .frame(width: 44, height: 44).accessibilityLabel(label)
    }
}
