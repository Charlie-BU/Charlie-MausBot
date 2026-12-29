import SwiftUI

private func contextColor(_ percent: Int?) -> Color {
    guard let percent else { return Palette.inkSecondary }
    return percent >= 80 ? Palette.danger : percent >= 50 ? Palette.warning : Palette.ink
}

struct UsageMeter: View {
    let peer: Peer
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Namespace private var meterSpace
    @State private var detail = false

    var body: some View {
        let usage = model.reading
        let origin = SheetOrigin(space: meterSpace, id: "context-meter")
        Button { detail = true } label: {
            Group {
                if let progress = usage?.fraction {
                    ZStack {
                        Circle().stroke(Palette.inkSecondary.opacity(0.28), lineWidth: 1.8)
                        Circle().trim(from: 0, to: max(0.025, progress))
                            .stroke(contextColor(usage?.percent), style: StrokeStyle(lineWidth: 1.9, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                    }
                } else {
                    Image(systemName: "speedometer").font(.system(size: 16)).foregroundStyle(Palette.inkSecondary)
                }
            }.frame(width: 16, height: 16).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .zoomSource(origin)
        .accessibilityLabel(usage?.percent.map { "上下文已用 \($0)%" } ?? "上下文用量")
        .accessibilityIdentifier("context-usage")
        .sheet(isPresented: $detail) {
            ContextView(peer: peer, thread: model.thread)
                .environment(model)
                .zoomSheet(from: reduced ? nil : origin)
        }
    }
}

private struct ContextView: View {
    let peer: Peer
    let thread: String
    @Environment(Workspace.self) private var model
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var breakdown: ContextReport.Breakdown?
    @State private var pending: Workspace.ContextAction?
    @State private var loading = false
    @State private var expanded = false
    @State private var confirmFresh = false
    @State private var message: String?
    @State private var detent: PresentationDetent = .medium

    private var moment: ContextMoment { model.contextMoment }

    var body: some View {
        VStack(spacing: 12) {
            SheetTitle("上下文", busy: pending != nil)
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if peer.isGroup { group }
                    else { summary }
                    if let message {
                        Text(message).foregroundStyle(Palette.danger).font(.footnote)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }.padding(.horizontal, 20).padding(.bottom, 10)
            }.scrollBounceBehavior(.basedOnSize)
            if !peer.isGroup { controls }
        }
        .sheetSurface()
        .presentationDetents([.medium, .large], selection: $detent)
        .interactiveDismissDisabled(pending != nil)
        .task(id: moment) { await load(moment) }
        .onChange(of: model.thread) { if model.thread != thread { dismiss() } }
    }

    @ViewBuilder private var summary: some View {
        let reading = breakdown?.reading ?? model.reading
        if moment.withheld {
            Label(moment.fresh ? "已重置上下文" : "已整理上下文", systemImage: "checkmark.circle")
                .font(.headline)
            Text("下一轮回复完成后更新用量。").font(.subheadline).foregroundStyle(Palette.inkSecondary)
        } else {
            meter(reading, report: breakdown)
            if let breakdown, !breakdown.rows.isEmpty {
                Button {
                    withAnimation(MausMotion.state(MausMotion.panel, reduced: reduced)) {
                        expanded.toggle()
                        detent = expanded ? .large : .medium
                    }
                } label: {
                    HStack {
                        Text("用量明细").font(.body.weight(.medium))
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption.bold()).rotationEffect(.degrees(expanded ? 90 : 0))
                    }.frame(minHeight: 44).contentShape(Rectangle())
                }.accessibilityIdentifier("context-breakdown")
                WorkDisclosure(expanded: expanded) {
                    VStack(spacing: 0) {
                        ForEach(breakdown.rows, id: \.part) { row in
                            let share = Double(row.tokens) * 100 / Double(breakdown.window)
                            HStack {
                                Text(row.part.rawValue).foregroundStyle(Palette.inkSecondary)
                                Spacer()
                                Text(row.tokens.formatted()).monospacedDigit()
                                Text(share.formatted(.number.precision(.fractionLength(1))) + "%")
                                    .monospacedDigit().frame(minWidth: 64, alignment: .trailing)
                            }.font(.subheadline).padding(.vertical, 10)
                            if row.part != breakdown.rows.last?.part { Divider() }
                        }
                    }.padding(.horizontal, 14).padding(.vertical, 3)
                        .background(Palette.panel, in: RoundedRectangle(cornerRadius: 17))
                }
            }
            if breakdown?.autoCompact == true {
                Label(breakdown?.autoCompactAt.map { "引擎会在 \($0.formatted()) tokens 时自动压缩。" } ?? "引擎会在接近上限时自动压缩。",
                      systemImage: "arrow.triangle.2.circlepath")
                    .font(.footnote).foregroundStyle(Palette.inkSecondary)
            }
            if moment.busy { Text("回复结束后可以整理上下文。").font(.footnote).foregroundStyle(Palette.inkSecondary) }
        }
    }

    private func meter(_ reading: Usage.Context?, report: ContextReport.Breakdown? = nil) -> some View {
        let used = reading?.fraction ?? 0
        let reserved = report?.rows.first(where: { $0.part == .reserved })?.tokens ?? 0
        let held = min(1 - used, Double(reserved) / Double(max(1, reading?.window ?? 1)))
        return VStack(alignment: .leading, spacing: 9) {
            HStack(alignment: .lastTextBaseline, spacing: 8) {
                Text(reading?.percent.map { "\($0)%" } ?? "—").monospacedDigit()
                    .font(.system(size: 34, weight: .semibold, design: .rounded))
                    .foregroundStyle(contextColor(reading?.percent)).contentTransition(.numericText())
                    .accessibilityIdentifier("context-percent")
                Spacer(minLength: 4)
                if loading { ProgressView().controlSize(.small) }
                if let reading {
                    Text(reading.tokens.formatted() + (reading.window.map { " / " + $0.formatted() } ?? "") + " tokens")
                        .font(.subheadline).foregroundStyle(Palette.inkSecondary).monospacedDigit()
                } else if !loading {
                    Text("用量暂不可用").font(.subheadline).foregroundStyle(Palette.inkSecondary)
                }
            }
            if reading?.percent != nil {
                GeometryReader { geometry in
                    HStack(spacing: 0) {
                        contextColor(reading?.percent).frame(width: geometry.size.width * used)
                        Palette.inkSecondary.opacity(0.42).frame(width: geometry.size.width * held)
                        Palette.inkSecondary.opacity(0.12)
                    }
                    .clipShape(Capsule())
                    .animation(MausMotion.state(MausMotion.panel, reduced: reduced), value: used)
                    .animation(MausMotion.state(MausMotion.panel, reduced: reduced), value: held)
                }.frame(height: 9)
                if let reading, let window = reading.window {
                    let remaining = max(0, window - reading.tokens)
                    let free = report?.rows.first { $0.part == .free }?.tokens ?? max(0, remaining - reserved)
                    HStack(alignment: .top, spacing: 10) {
                        key("已用", contextColor(reading.percent), reading.tokens)
                        if held > 0 { key("压缩预留", Palette.inkSecondary.opacity(0.5), reserved) }
                        key("空余", Palette.inkSecondary.opacity(0.19), free)
                    }.padding(.top, 5)
                }
            }
        }
    }

    private func key(_ label: String, _ color: Color, _ count: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 5) {
                Circle().fill(color).frame(width: 8, height: 8)
                Text(label).font(.footnote).foregroundStyle(Palette.inkSecondary)
            }
            Text(count.formatted()).font(.subheadline.weight(.medium)).monospacedDigit()
                .lineLimit(1).minimumScaleFactor(0.75)
                .contentTransition(.numericText())
        }.frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var group: some View {
        let members = model.peers.filter {
            peer.memberIds?.contains($0.id) == true && (model.selected?.memberContext?[$0.id]?.tokens ?? 0) > 0
        }
        if members.isEmpty { Text("成员用量暂不可用。").foregroundStyle(Palette.inkSecondary) }
        ForEach(members) { member in
            let context = model.selected?.memberContext?[member.id]
            VStack(spacing: 10) {
                HStack {
                    Avatar(glyph: member.glyph, size: 30, animates: false)
                    Text(member.name).font(.headline)
                    Spacer()
                    if context?.compactRequested == true {
                        Text("已请求压缩").font(.footnote).foregroundStyle(Palette.inkSecondary)
                    } else {
                        Button("Compact") { run(.member(member.id)) }
                            .font(.subheadline.weight(.medium)).foregroundStyle(Palette.accentText)
                            .textButton().disabled(pending != nil || !model.online)
                    }
                }
                meter(context)
            }
            Divider()
        }
    }

    private var controls: some View {
        HStack(spacing: 10) {
            Button { run(.compact) } label: {
                Label(pending == .compact ? "压缩中…" : "Compact", systemImage: "arrow.down.right.and.arrow.up.left")
                    .frame(maxWidth: .infinity).lineLimit(1).minimumScaleFactor(0.8)
            }.buttonStyle(InkButton()).disabled(!moment.canCompact).accessibilityIdentifier("compact-context")
            Button { confirmFresh = true } label: {
                Label("Start fresh", systemImage: "arrow.counterclockwise")
                    .frame(maxWidth: .infinity, minHeight: 46).lineLimit(1).minimumScaleFactor(0.8)
            }.plate(23, interactive: true).disabled(!moment.canReset).accessibilityIdentifier("fresh-context")
                .confirmAction("从空白上下文开始？", isPresented: $confirmFresh,
                               message: "只重置 \(peer.name) 当前对话的上下文。原消息仍可查看，新一轮不会带上此前的对话。",
                               confirm: "Start fresh", destructive: true) { run(.fresh) }
        }.disabled(pending != nil || !model.online)
            .padding(.horizontal, 18).padding(.bottom, 12)
    }

    private func load(_ expected: ContextMoment) async {
        guard !peer.isGroup, thread == expected.thread else { return }
        if expected.withheld { breakdown = nil; loading = false; return }
        loading = true
        let result = try? await model.inspectContext(peer, moment: expected)
        guard !Task.isCancelled, moment == expected else { return }
        withAnimation(reduced ? nil : MausMotion.panel) { breakdown = result; loading = false }
    }

    private func run(_ action: Workspace.ContextAction) {
        guard pending == nil else { return }
        pending = action
        message = nil
        Task {
            defer { pending = nil }
            do {
                try await model.applyContext(action, peer: peer, in: thread)
                dismiss()
            } catch {
                message = error.localizedDescription
                model.report(error)
            }
        }
    }
}
