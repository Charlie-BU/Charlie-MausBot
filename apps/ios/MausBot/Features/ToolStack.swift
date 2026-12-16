import SwiftUI

@MainActor @Observable
final class ToolData<Value: Sendable> {
    private(set) var value: Value?
    private(set) var failure: String?
    private(set) var loading = false
    private var version = 0

    func load(_ model: Workspace, _ fetch: () async throws -> Value) async {
        version += 1
        let ticket = version
        loading = true
        defer { if version == ticket { loading = false } }
        do {
            let loaded = try await fetch()
            guard version == ticket, !Task.isCancelled else { return }
            value = loaded
            failure = nil
        } catch {
            guard version == ticket, !Task.isCancelled else { return }
            if case ClientError.server(401, _) = error { model.report(error) }
            failure = error.localizedDescription
        }
    }
}

struct ToolStack<Content: View>: View {
    let title: String
    let peer: Peer
    @ViewBuilder let content: () -> Content
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            content()
                .navigationTitle(title)
                #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
                #endif
                .toolbar {
                    ToolbarItem(placement: .principal) {
                        HStack(spacing: 7) {
                            Avatar(glyph: peer.glyph, size: 28, animates: false)
                            VStack(alignment: .leading, spacing: 0) {
                                Text(title).font(.headline)
                                Text(verbatim: peer.name).font(.caption).foregroundStyle(Palette.inkSecondary)
                            }
                        }.lineLimit(1).accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button { dismiss() } label: {
                            Image(systemName: "xmark").frame(width: 44, height: 44).contentShape(Rectangle())
                        }.accessibilityLabel("关闭").accessibilityIdentifier("close-panel")
                    }
                }
        }.sheetSurface()
    }
}

struct ToolList<Value: Sendable, Content: View>: View {
    let data: ToolData<Value>
    let load: @MainActor @Sendable () async -> Void
    @ViewBuilder let content: (Value) -> Content
    @Environment(\.accessibilityReduceMotion) private var reduced

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) {
                if let failure = data.failure {
                    VStack(alignment: .leading, spacing: 6) {
                        Label(failure, systemImage: "exclamationmark.circle").font(.subheadline).foregroundStyle(Palette.warning)
                        Button("重新加载") { Task { await load() } }.textButton().foregroundStyle(Palette.accentText)
                            .disabled(data.loading)
                    }.toolCard()
                }
                if let value = data.value { content(value) }
                else if data.failure == nil {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 52)
                }
            }.padding(16).animation(reduced ? nil : MausMotion.menu, value: data.value != nil)
        }
        .background(Palette.app)
        .refreshable { await load() }
        .task { await load() }
    }
}

extension View {
    func toolCard() -> some View {
        multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
            .padding(15).background(Palette.panel, in: RoundedRectangle(cornerRadius: 19, style: .continuous))
    }

}

struct ToolNote: View {
    let title: String
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.footnote).foregroundStyle(Palette.inkSecondary)
            MarkdownView(text: text, style: .callout).textSelection(.enabled)
        }.toolCard()
    }
}

struct ToolRow: View {
    let symbol: String
    let title: String
    var subtitle: String?
    var detail: String?
    var color: Color = Palette.accentText
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol).font(.body.weight(.medium)).foregroundStyle(color)
                .frame(width: 36, height: 36).background(color.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
            VStack(alignment: .leading, spacing: 5) {
                Text(verbatim: title).font(.body.weight(.medium)).lineLimit(2)
                if let subtitle = subtitle?.nonempty {
                    Text(verbatim: subtitle).font(.footnote).foregroundStyle(Palette.inkSecondary).lineLimit(2)
                }
            }.frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
            if let detail {
                Text(verbatim: detail).font(.caption).foregroundStyle(color).lineLimit(1)
            }
            Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(Palette.inkTertiary)
        }.frame(minHeight: 44).contentShape(Rectangle())
    }
}
