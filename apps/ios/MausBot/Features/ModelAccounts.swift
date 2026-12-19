import SwiftUI

struct ModelAccounts: View {
    let service: EngineService
    @Binding var selection: String?
    let all: [Engines.Instance]
    @Environment(Workspace.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduced
    @ScaledMetric(relativeTo: .subheadline) private var cardTextMax: CGFloat = 190
    @State private var detail = false

    private var available: [Engines.Instance] {
        all.filter { instance in
            instance.id == selection || instance.snapshot?.state == "available" || instance.account != nil
        }
    }
    private func usage(_ id: String) -> EngineLimits.Limit? {
        service.limits?.engines.first { $0.engine == id }
    }
    private func remaining(_ instance: Engines.Instance) -> Int? {
        service.remaining(for: instance.id)
    }
    private var plan: ProviderPlan.Detail? { service.plan?.providers.first { $0.id == selection } }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if available.count > 1 || available.contains(where: { remaining($0) != nil }) {
                ScrollViewReader { proxy in
                    ScrollView(.horizontal) {
                        HStack(spacing: 10) {
                            ForEach(available) { instance in
                                Button { selection = instance.id } label: {
                                    account(instance).contentShape(Rectangle())
                                }
                                .accessibilityAddTraits(instance.id == selection ? .isSelected : [])
                                .accessibilityIdentifier("account-" + instance.id)
                                .id(instance.id)
                            }
                        }
                    }.scrollIndicators(.hidden)
                        .onChange(of: selection, initial: true) {
                            if let selection { withAnimation(reduced ? nil : MausMotion.panel) { proxy.scrollTo(selection, anchor: .center) } }
                        }
                }
            }
            let report = selection.flatMap { usage($0) }
            HStack(spacing: 12) {
                Button {
                    withAnimation(reduced ? nil : MausMotion.panel) { detail.toggle() }
                } label: {
                    HStack(spacing: 6) {
                        Text(plan?.plan ?? "账号额度").font(.subheadline.weight(.medium))
                            .fixedSize(horizontal: false, vertical: true).padding(.trailing, 2)
                        if let time = service.limits?.checkedAt, time > 0 {
                            Text("检查于 " + stamp(time)).font(.caption).foregroundStyle(Palette.inkSecondary)
                                .fixedSize(horizontal: false, vertical: true).padding(.trailing, 2)
                        } else if !service.loading && report == nil {
                            Text(model.companion ? "请在电脑查看" : "暂不可用").font(.caption).foregroundStyle(Palette.inkSecondary)
                        }
                        if report != nil || plan != nil {
                            Image(systemName: "chevron.right").font(.caption2.bold()).rotationEffect(.degrees(detail ? 90 : 0))
                        }
                        Spacer(minLength: 0)
                    }.multilineTextAlignment(.leading).frame(minHeight: 44).contentShape(Rectangle())
                }.accessibilityIdentifier("account-quota").disabled(report == nil && plan == nil)
                Button { Task { await service.load(model, refresh: true) } } label: {
                    Group {
                        if service.loading { ProgressView().controlSize(.small) }
                        else { Image(systemName: "arrow.clockwise") }
                    }.frame(width: 44, height: 44).contentShape(Rectangle())
                }.disabled(service.loading || !model.online)
                    .accessibilityLabel("刷新账号额度和模型").accessibilityIdentifier("refresh-quota")
            }.padding(.leading, 4)
            if detail && (report != nil || plan != nil) {
                quota(report).transition(reduced ? .identity : .unfold)
            }
        }
    }

    private func stamp(_ ms: Double) -> String { MessageStamp.string(Date(timeIntervalSince1970: ms / 1000)) }

    private func account(_ instance: Engines.Instance) -> some View {
        let remaining = remaining(instance)
        let checked = instance.id == selection
        return HStack(spacing: 10) {
            ZStack {
                Circle().stroke(Palette.inkSecondary.opacity(0.16), lineWidth: 3)
                if let remaining {
                    Circle().trim(from: 0, to: CGFloat(remaining) / 100)
                        .stroke(remaining < 10 ? Palette.warning : Palette.accent, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                }
                EngineMark(instance: instance, size: 17)
            }.frame(width: 35, height: 35)
            VStack(alignment: .leading, spacing: 4) {
                Text(verbatim: instance.label).font(.subheadline.weight(.medium))
                    .lineLimit(1).truncationMode(.tail)
                Text(remaining.map { "剩余 \($0)%" } ?? "暂无额度数据")
                    .font(.caption).monospacedDigit().foregroundStyle(Palette.inkSecondary)
                    .lineLimit(1).truncationMode(.tail)
            }.frame(minWidth: 80, maxWidth: cardTextMax, alignment: .leading)
        }
        .padding(.horizontal, 12).padding(.vertical, 10)
        .background(checked ? Palette.accent.opacity(0.07) : Palette.panel, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).strokeBorder(checked ? Palette.accentText : Palette.hairline, lineWidth: checked ? 1.3 : 0.6))
    }

    private func quota(_ report: EngineLimits.Limit?) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            let rows = report?.readings ?? []
            ForEach(rows.indices, id: \.self) { i in
                let window = rows[i]
                windowRow(window.label, left: window.left, reset: window.resetsAt.map(stamp))
            }
            if let plan {
                if rows.isEmpty {
                    if let window = plan.fiveHour, window.available, let percent = window.remainingPercent {
                        windowRow("5 小时", left: safePercent(percent), reset: parsed(window.resetsAt))
                    }
                    if let window = plan.weekly, window.available, let percent = window.remainingPercent {
                        windowRow("每周", left: safePercent(percent), reset: parsed(window.resetsAt))
                    }
                }
                ForEach(plan.extra ?? [], id: \.label) { extra in
                    windowRow(extra.label, left: safePercent(extra.remainingPercent), reset: parsed(extra.resetsAt))
                }
                ForEach(plan.models ?? [], id: \.name) { item in
                    ForEach(item.windows, id: \.label) { extra in
                        windowRow(item.name + " · " + extra.label, left: safePercent(extra.remainingPercent), reset: parsed(extra.resetsAt))
                    }
                }
                if !plan.ok { Text("套餐用量暂不可用，请刷新或检查登录状态。").font(.footnote) }
            } else if rows.isEmpty {
                Text("服务商未报告额度。").font(.footnote).foregroundStyle(Palette.inkSecondary)
            }
            if report?.blocked == true {
                Text("额度已用尽，恢复后可以继续。").font(.footnote).foregroundStyle(Palette.warning)
            }
        }.toolCard()
    }

    private func safePercent(_ p: Double) -> Int { Int(max(0, min(100, p)).rounded()) }

    private func parsed(_ value: String?) -> String? {
        guard let value else { return nil }
        let date = try? Date(value, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))
        return (date ?? ISO8601DateFormatter().date(from: value)).map { MessageStamp.string($0) }
    }

    private func windowRow(_ label: String, left: Int, reset: String?) -> some View {
        VStack(spacing: 7) {
            HStack(alignment: .firstTextBaseline) {
                Text(label)
                Spacer()
                Text("剩余 \(left)%" + (reset.map { " · " + $0 + " 重置" } ?? ""))
                    .multilineTextAlignment(.trailing).monospacedDigit()
            }.font(.footnote)
            ProgressView(value: Double(left), total: 100).tint(left <= 10 ? Palette.warning : Palette.accent)
        }
    }
}
