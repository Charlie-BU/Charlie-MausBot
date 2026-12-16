import Foundation

struct ClientConfig: Decodable {
    struct Features: Decodable { var skillAuthoring: Bool? }
    struct Membership: Decodable { var pairingCodes: Bool? }
    var live: LiveSettings?
    var features: Features?
    var membership: Membership?
}

struct SkillMenu: Decodable {
    struct Skill: Decodable, Identifiable {
        let name: String
        var description: String?
        var enabled: Bool?
        var origin: String?
        var source: String?
        var warnings: [String]?
        var compatibility: String?
        var everyBot: Bool?
        var id: String { name }

        var offered: Bool {
            enabled == true && !["goal", "learn", "setup", "burst"].contains(name) &&
                (1...64).contains(name.utf8.count) &&
                name.range(of: #"^[a-z0-9]+(?:-[a-z0-9]+)*$"#, options: .regularExpression) != nil
        }
    }

    let skills: [Skill]
    var library: [Skill]?
    var assignedSkills: [String]?
    var enabled: [Skill] {
        var seen = Set<String>()
        return skills.filter { $0.offered && seen.insert($0.name).inserted }.sorted { $0.name < $1.name }
    }
}

struct SlashQuery {
    let range: Range<String.Index>
    let query: String

    init?(_ text: String, caret: String.Index) {
        guard caret <= text.endIndex, let caret = caret.samePosition(in: text),
              let start = text[..<caret].lastIndex(of: "/"),
              start == text.startIndex || text[text.index(before: start)].isWhitespace else { return nil }
        let query = text[text.index(after: start)..<caret]
        guard query.utf16.count <= 64,
              query.unicodeScalars.allSatisfy({ $0 == "-" || CharacterSet.alphanumerics.contains($0) || CharacterSet.nonBaseCharacters.contains($0) }),
              !MentionQuery.inCode(text[..<start]) else { return nil }
        range = start..<caret
        self.query = String(query).lowercased()
    }

    func matches(_ skills: [SkillMenu.Skill], goal: Bool, learn: Bool = false) -> [SkillMenu.Skill] {
        var options = skills
        if learn { options.insert(.init(name: "learn", description: "让 Bot 将本次经验整理成技能"), at: 0) }
        if goal {
            options.insert(.init(name: "goal", description: "设定需要持续推进的目标"), at: 0)
        }
        return options.filter {
            query.isEmpty || $0.name.hasPrefix(query) || $0.description?.localizedCaseInsensitiveContains(query) == true
        }
    }
}

extension Draft {
    mutating func pick(command: String, for token: SlashQuery) -> NSRange? {
        guard let match = SlashQuery(text, caret: token.range.upperBound),
              match.range == token.range, match.query == token.query else { return nil }
        let space = text[match.range.upperBound...].first?.isWhitespace == true ? "" : " "
        return replace(NSRange(match.range, in: text), with: "/" + command + space)
    }

    func goal(for peer: Peer) -> String? {
        guard peer.dm != true, editID == nil, replyID == nil, text.prefix(5).lowercased() == "/goal" else { return nil }
        let rest = text.dropFirst(5)
        guard rest.isEmpty || rest.first?.isWhitespace == true else { return nil }
        return String(rest).trimmed
    }
}

struct GoalRun: Codable, Equatable {
    var runId: String
    var goal: String
    var status: String
    var coordinatorName: String
    var turnCount: Int
    var maxTurns: Int
    var detail: String?

    var running: Bool { status == "working" }
    var label: String {
        switch status {
        case "working": "进行中"
        case "completed": "已完成"
        case "needs-input": "等你补充"
        case "blocked": "遇到阻碍"
        case "limit-reached": "达到轮次上限"
        case "paused": "已暂停"
        case "stopped": "已停止"
        case "failed": "未完成"
        default: "目标进展"
        }
    }

    var progress: String {
        let count = max(turnCount, 0)
        let limit = max(maxTurns, 1)
        return running ? "第 \(min(count, limit - 1) + 1) / \(limit) 轮" : "共 \(count) 轮"
    }
}
