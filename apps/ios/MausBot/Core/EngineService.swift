import Foundation
import Observation

struct ProviderPlan: Decodable {
    struct Detail: Decodable {
        let id: String
        let name: String
        let plan: String?
        let ok: Bool
        var error: String?
        struct Window: Decodable {
            let available: Bool
            var remainingPercent: Double?
            var resetsAt: String?
            var meter: String?
        }
        var fiveHour: Window?
        var weekly: Window?
        struct Extra: Decodable {
            let label: String
            let remainingPercent: Double
            var resetsAt: String?
        }
        var extra: [Extra]?
        struct Model: Decodable { let name: String; let windows: [Extra] }
        var models: [Model]?
        var driver: String?

        var isAntigravity: Bool { driver == "antigravity" || (driver == nil && id == "antigravity") }

        var antigravityWeeklyRemaining: Int? {
            if let models, !models.isEmpty {
                let weeklyGroups = models.compactMap { group -> (name: String, left: Int)? in
                    guard let entry = group.windows.first(where: { $0.label.trimmed.lowercased() == "weekly" }) else { return nil }
                    return (group.name, Int(max(0, min(100, entry.remainingPercent)).rounded()))
                }
                if let exact = weeklyGroups.first(where: { $0.name.trimmed.lowercased() == "gemini models" }) { return exact.left }
                let prefixed = weeklyGroups.filter { EngineLimits.Limit.isGeminiMeter($0.name) }
                return prefixed.count == 1 ? prefixed[0].left : nil
            }
            if let weekly, weekly.available, let percent = weekly.remainingPercent,
               weekly.meter == nil || weekly.meter.map(EngineLimits.Limit.isGeminiMeter) == true {
                return Int(max(0, min(100, percent)).rounded())
            }
            return nil
        }
    }
    var fetchedAt: String?
    let providers: [Detail]
}

struct EngineCredential: Identifiable {
    let id: String
    let label: String
    static let providers = [
        Self(id: "openai", label: "OpenAI"), Self(id: "anthropic", label: "Anthropic"),
        Self(id: "xai", label: "xAI"), Self(id: "openrouter", label: "OpenRouter"),
        Self(id: "mistral", label: "Mistral"), Self(id: "cerebras", label: "Cerebras"),
        Self(id: "groq", label: "Groq"), Self(id: "greenference", label: "Greenference"),
        Self(id: "modelgo", label: "ModelGo"), Self(id: "meta", label: "Meta")
    ]
    static func forInstance(_ instance: Engines.Instance) -> Self? {
        let key = ["claudeApi": "anthropic", "xaiApi": "xai", "grok": "xai"][instance.id] ?? instance.id
        return providers.first { $0.id == key }
    }
}

struct EngineEndpoint {
    enum Kind: String, CaseIterable, Identifiable {
        case compatible = "OpenAI 兼容", responses = "Responses", claude = "Anthropic 兼容", ollama = "Ollama", studio = "LM Studio"
        var id: String { rawValue }
        var path: String {
            switch self {
            case .responses: "codex-endpoint"
            case .claude: "claude-endpoint"
            default: "openai-compat"
            }
        }
        var local: Bool { self == .ollama || self == .studio }
        var overridesModel: Bool { self == .claude || self == .responses }
    }
    var kind = Kind.compatible
    var name = ""
    var address = ""
    var key = ""
    var model = ""
    var valid: Bool {
        guard (1...80).contains(name.trimmed.count), let address = URLComponents(string: address.trimmed),
              address.host?.nonempty != nil, address.user == nil && address.password == nil, address.fragment == nil,
              address.query == nil, let scheme = address.scheme?.lowercased(), ["http", "https"].contains(scheme),
              key.trimmed.utf8.count <= 4096 else { return false }
        return kind.local || (key.nonempty != nil && (scheme == "https" || ["localhost", "127.0.0.1", "::1", "[::1]"].contains(address.host!)))
    }

    var payload: [String: String] {
        var fields = ["displayName": name.trimmed]
        if kind.overridesModel {
            fields["baseUrl"] = address.trimmed
            fields["token"] = key.trimmed
            fields["model"] = model.nonempty
        } else {
            fields["url"] = address.trimmed
            fields["key"] = key.nonempty ?? (kind == .ollama ? "ollama" : "lm-studio")
            if kind.local { fields["catalog"] = kind == .ollama ? "ollama" : "lmstudio" }
        }
        return fields
    }
}

@MainActor @Observable
final class EngineService {
    struct Flow: Decodable { let auth: ProviderAccess }
    struct Added: Decodable { let instanceId: String }
    struct Check: Decodable { let ok: Bool; var error: String? }
    var limits: EngineLimits?
    var plan: ProviderPlan?
    private(set) var loading = false
    private(set) var failed: String?
    @ObservationIgnored private var generation = 0

    func remaining(for id: String) -> Int? {
        if let left = limits?.engines.first(where: { $0.engine == id })?.remaining { return left }
        guard let detail = plan?.providers.first(where: { $0.id == id }), detail.ok else { return nil }
        if detail.isAntigravity, let left = detail.antigravityWeeklyRemaining { return left }
        let primary = [detail.fiveHour, detail.weekly].compactMap { window -> Int? in
            guard let window, window.available, let percent = window.remainingPercent else { return nil }
            return Int(max(0, min(100, percent)).rounded())
        }
        if let left = primary.min() { return left }
        let secondary = ((detail.extra ?? []) + (detail.models ?? []).flatMap(\.windows)).map {
            Int(max(0, min(100, $0.remainingPercent)).rounded())
        }
        return secondary.min()
    }

    func load(_ model: Workspace, refresh: Bool = false) async {
        guard model.admin || model.companion, model.online else { return }
        generation &+= 1
        let task = generation
        let ticket = model.engineOrder.begin()
        loading = true
        failed = nil
        defer { if generation == task { loading = false } }
        #if DEBUG || VERIFICATION
        if model.preview {
            let time = Double.nowMS
            limits = EngineLimits(checkedAt: time, engines: [.init(engine: "claude", name: "Claude", usedPercent: 32, windows: [
                .init(window: "5-hour", usedPercent: 32, resetsAt: time + 7200000),
                .init(window: "weekly", usedPercent: 23, resetsAt: time + 241000000)
            ])])
            plan = ProviderPlan(providers: [
                .init(id: "antigravity", name: "Google Gemini (Antigravity)", plan: "Google AI Pro", ok: true,
                      fiveHour: .init(available: true, remainingPercent: 84),
                      weekly: .init(available: true, remainingPercent: 62))
            ])
            return
        }
        #endif
        let direct = model.admin && !model.companion
        let server = model.server
        let query = refresh ? ["refresh": "1"] : [:]
        async let usage: EngineLimits? = direct ? try? server.get("limit-resets", query) : nil
        async let plans: ProviderPlan? = direct ? try? server.get("plan-usage", query) : nil
        do {
            let catalog: Engines = try await server.get("instances", refresh ? ["fresh": "1"] : [:])
            guard !Task.isCancelled, generation == task, model.online else { return }
            if model.engineOrder.commit(ticket) { model.engines = catalog }
        } catch {
            if !Task.isCancelled && generation == task { failed = error.localizedDescription }
        }
        let (report, details) = await (usage, plans)
        guard !Task.isCancelled, generation == task, model.online else { return }
        limits = report
        plan = details
    }

    func manage(_ instance: Engines.Instance, on model: Workspace, action: String) async throws {
        guard let id = instance.configurableID, model.online, instance.readOnly != true,
              model.admin && !model.companion || (model.companion && action == "claude-update") else { throw ClientError.server(403, "") }
        let route = "instances/" + id + "/" + action
        if action == "check" {
            let check: Check = try await model.server.post(route, [:])
            if !check.ok { throw ClientError.server(422, check.error ?? "没有收到模型回复。") }
        } else {
            try await model.server.change(route)
        }
        await load(model, refresh: true)
    }

    func startAuth(_ instance: Engines.Instance, on model: Workspace) async throws -> ProviderAccess {
        guard let id = instance.configurableID, model.admin && !model.companion, instance.readOnly != true else {
            throw ClientError.server(403, "")
        }
        let response: Flow = try await model.server.post("instances/" + id + "/auth/start", [:])
        return response.auth
    }

    func status(_ instance: Engines.Instance, flow: String, on model: Workspace) async throws -> ProviderAccess {
        guard let id = instance.configurableID, model.admin && !model.companion else { throw ClientError.server(403, "") }
        let response: Flow = try await model.server.get("instances/" + id + "/auth/status", ["flowId": flow])
        return response.auth
    }

    func finishAuth(_ instance: Engines.Instance, flow: String, code: String?, on model: Workspace) async throws {
        guard let id = instance.configurableID, model.admin && !model.companion else { throw ClientError.server(403, "") }
        var data = ["flowId": flow]
        data["code"] = code?.nonempty
        try await model.server.change("instances/" + id + "/auth/" + (code == nil ? "cancel" : "complete"), data)
    }

    func add(on model: Workspace, path: String, fields: [String: String]) async throws -> String {
        guard model.online && model.admin && !model.companion else { throw ClientError.server(403, "") }
        let added: Added = try await model.server.post("instances/" + path, fields)
        await load(model, refresh: true)
        return added.instanceId
    }

    func setKey(on model: Workspace, provider: EngineCredential, secret: String) async throws {
        guard model.admin && !model.companion, let value = secret.nonempty, value.utf8.count <= 4096 else {
            throw ClientError.server(403, "")
        }
        var data: [String: any Sendable] = ["key": value]
        if provider.id == "anthropic" {
            struct Config: Decodable {
                struct Flag: Decodable { var configured: Bool? }
                var anthropic: Flag?
            }
            let config: Config = try await model.server.get("config")
            if config.anthropic?.configured != true { data["everyClaudeBot"] = false }
        }
        try await model.server.change("config", [provider.id: data], method: "PUT")
        await load(model, refresh: true)
    }
}
