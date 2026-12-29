import Foundation

struct ModelSession {
    let instance: String
    let model: String
    let turn: String
    let started: String
    var accepting = true
    var variants: ReportedVariants?

    static func reduce(_ prior: ModelSession?, event: RuntimeChange, choice: ModelChoice) -> ModelSession? {
        guard event.providerInstanceId == choice.instanceId, let turn = event.turnId else { return prior }
        if event.type == "turn.started" {
            let stamp = event.createdAt ?? ""
            if let prior, prior.turn == turn || prior.started > stamp { return prior }
            return ModelSession(instance: choice.instanceId, model: choice.model, turn: turn, started: stamp)
        }
        guard var next = prior, next.accepting, next.turn == turn, next.instance == choice.instanceId, next.model == choice.model else { return prior }
        if event.type == "session.model-variants", event.model == choice.model { next.variants = event.variants }
        if event.type == "turn.completed" || event.terminal == true { next.accepting = false }
        return next
    }
}

struct ModelItem: Identifiable {
    typealias Option = Engines.Instance.Menu.Option
    let option: Option
    var variant: Option.Variant?
    var id: String { variant.map { "\(option.id.utf8.count):\(option.id)\($0.id)" } ?? option.id }
    var title: String { option.label + (variant.map { " · " + $0.label } ?? "") }
    func matches(_ choice: ModelChoice?) -> Bool {
        choice?.model == option.id && (variant == nil || choice?.variant == variant?.id)
    }
}

extension Engines.Instance {
    typealias Option = Menu.Option
    var label: String { displayName?.nonempty ?? id }
    var section: String { access == "custom" ? "本地与兼容服务" : access == "api" ? "API 密钥" : "云服务" }
    var account: String? { snapshot?.account?.email?.nonempty ?? snapshot?.account?.organization?.nonempty }
    var disabledReason: String? {
        if let policy { return policy.reason?.nonempty ?? "组织限制了此服务" }
        if snapshot?.state == "unavailable" { return snapshot?.reason?.nonempty ?? "暂不可用" }
        if snapshot?.authenticated == false && access != "custom" {
            return snapshot?.authenticationUnavailableReason ?? (access == "api" ? "请先设置 API 密钥" : "请先登录")
        }
        return nil
    }

    var configurableID: String? {
        guard !id.isEmpty, id.contains(where: { $0 != "." }), id.range(of: #"^[a-zA-Z0-9._-]+$"#, options: .regularExpression) != nil else { return nil }
        return id
    }

    func typed(_ raw: String) -> Option? {
        let typed = raw.trimmed
        guard driverKind == "opencodeGo", typed.utf8.count <= 265,
              typed.range(of: #"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}/[A-Za-z0-9][A-Za-z0-9_.:@+/-]{0,199}$"#, options: .regularExpression) != nil,
              !typed.hasSuffix("/"), !typed.contains("\\"),
              let slash = typed.firstIndex(of: "/"),
              let options = models?.options, !options.contains(where: { $0.id == typed }),
              options.contains(where: { $0.id.hasPrefix(typed[...slash]) }) else { return nil }
        return Option(id: "typed::" + typed, label: typed)
    }

    func items(current: ModelChoice?, query: String, all: Bool) -> [ModelItem] {
        var official: [ModelItem] = []
        var custom: [ModelItem] = []
        var seen = Set<String>()
        let filter = query.trimmed
        let selected = current?.instanceId == id ? current : nil
        var options = models?.options ?? []
        if let model = selected?.model, model.hasPrefix("typed::"), let extra = typed(String(model.dropFirst(7))) { options.append(extra) }
        if let typed = typed(filter) { options.append(typed) }
        for option in options where seen.insert(option.id).inserted {
            if option.custom == true { custom.append(.init(option: option)) }
            else if driverKind == "antigravityAgent", let variants = option.variants, !variants.isEmpty {
                official.append(contentsOf: variants.map { .init(option: option, variant: $0) })
            } else { official.append(.init(option: option)) }
        }
        if !filter.isEmpty {
            return (official + custom).filter {
                [$0.title, $0.option.id, $0.option.provider ?? ""].contains { $0.localizedCaseInsensitiveContains(filter) }
            }
        }
        if all { return official + custom }
        var recommended: [ModelItem] = []
        let current = official.first { $0.matches(selected) }
        let primary = official.first { $0.option.id == models?.default }
        var ids = Set<String>()
        for item in [current, primary].compactMap({ $0 }) + official where ids.insert(item.id).inserted {
            recommended.append(item)
            if recommended.count == 5 { break }
        }
        return recommended + custom
    }

    func pick(_ item: ModelItem, current: ModelChoice?) -> ModelChoice {
        var selection = ModelChoice(instanceId: id, model: item.option.id)
        if capabilities?.modelVariants == true {
            selection.variant = item.variant?.id
            if selection.variant == nil, current?.instanceId == id, current?.model == item.option.id {
                selection.variant = current?.variant
            }
        } else if current?.instanceId == id, let effort = current?.effort, capabilities?.effortLevels?.contains(effort) == true {
            selection.effort = effort
        }
        return selection
    }

    func variants(for selection: ModelChoice, reported: ModelSession?) -> ReportedVariants? {
        guard capabilities?.modelVariants == true, selection.instanceId == id else { return nil }
        if let reported, reported.instance == id, reported.model == selection.model, let variants = reported.variants { return variants }
        guard let options = models?.options.first(where: { $0.id == selection.model })?.variants else { return nil }
        return ReportedVariants(options: options)
    }
}

extension Engines {
    func needsAsk(_ peer: Peer, movingTo provider: Instance) -> Bool {
        let tasks = (peer.tasks ?? []).map { ($0.approvalMode ?? peer.approvalMode, $0.modelSelection ?? peer.modelSelection) }
        return ([(peer.approvalMode, peer.modelSelection)] + tasks).contains { mode, selection in
            switch mode {
            case "custom":
                let source = instances.first { $0.id == selection?.instanceId }?.driverKind
                return provider.driverKind != "codex" || source != provider.driverKind
            case "edits":
                return !["claudeAgent", "grokAgent", "antigravityAgent", "qwenAgent", "geminiAgent"].contains(provider.driverKind ?? "")
            default: return false
            }
        }
    }
}

struct EngineLimits: Decodable {
    struct Limit: Decodable, Identifiable {
        struct Window: Decodable {
            let window: String
            let usedPercent: Double
            var resetsAt: Double?
            var meter: String?
            var label: String { window == "5-hour" ? "5 小时" : window == "weekly" ? "每周" : "其他窗口" }
            var left: Int { Int(max(0, min(100, 100 - usedPercent)).rounded()) }
        }
        let engine: String
        let name: String
        var window: String?
        var usedPercent: Double?
        var resetsAt: Double?
        var blocked: Bool?
        var held: Bool?
        var windows: [Window]?
        var driver: String?
        var meter: String?
        var id: String { engine }
        var readings: [Window] {
            if let windows, !windows.isEmpty { return windows }
            guard let usedPercent else { return [] }
            return [.init(window: window ?? "other", usedPercent: usedPercent, resetsAt: resetsAt, meter: meter)]
        }
        var isAntigravity: Bool { driver == "antigravity" || (driver == nil && engine == "antigravity") }
        var remaining: Int? {
            if blocked == true { return 0 }
            if isAntigravity, let weekly = antigravityWeekly { return weekly.left }
            return readings.map(\.left).min()
        }
        private var antigravityWeekly: Window? {
            let weekly = readings.filter { $0.window == "weekly" }
            guard !weekly.isEmpty else { return nil }
            if let exact = weekly.first(where: { $0.meter?.trimmed.lowercased() == "gemini models" }) { return exact }
            let prefixed = weekly.filter { $0.meter.map(Self.isGeminiMeter) == true }
            if prefixed.count == 1 { return prefixed[0] }
            return weekly.count == 1 && weekly[0].meter == nil ? weekly[0] : nil
        }
        static func isGeminiMeter(_ meter: String) -> Bool {
            meter.trimmed.range(of: #"^gemini\b"#, options: [.regularExpression, .caseInsensitive]) != nil
        }
    }
    let checkedAt: Double
    let engines: [Limit]
}

struct ProviderAccess: Decodable {
    var phase: String
    var flowId: String?
    var authorizationUrl: String?
    var userCode: String?
    var expiresAt: String?
    var message: String?
    var pending: Bool { phase == "waiting" || phase == "verifying" }

    func address(for driver: String?) -> URL? {
        guard let address = authorizationUrl, let url = URL(string: address),
              url.scheme == "https", let host = url.host?.lowercased(), url.port == nil, url.user == nil, url.password == nil, url.fragment == nil else { return nil }
        let domains: [String]
        switch driver {
        case "codex":
            guard host == "auth.openai.com" else { return nil }
            return (url.path == "/codex/device" && url.query == nil) || url.path == "/api/accounts/authorize" ? url : nil
        case "claudeAgent": domains = ["claude.com", "claude.ai", "console.anthropic.com"]
        case "grokAgent": domains = ["x.ai", "grok.com"]
        case "kimiAgent": domains = ["kimi.com", "kimi.ai"]
        case "cursorAgent":
            return (host == "cursor.com" || host == "www.cursor.com") && url.path == "/loginDeepControl" ? url : nil
        case "geminiAgent", "antigravityAgent": domains = ["accounts.google.com"]
        case "qwenAgent": domains = ["qwen.ai"]
        default: return nil
        }
        return domains.contains { host == $0 || host.hasSuffix("." + $0) } ? url : nil
    }
}
