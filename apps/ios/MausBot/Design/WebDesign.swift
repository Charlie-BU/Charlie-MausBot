import SwiftUI

// Generated from Web design tokens, provider icons and GlyphAvatar by Verification/web-design.mjs.
enum WebDesign {
    static let providerMarks: [String: String] = [
        "aihubmix": "AiHubMix",
        "anthropic": "Claude",
        "antigravity": "Antigravity",
        "antigravityagent": "Antigravity",
        "aws": "Aws",
        "azure": "Azure",
        "cerebras": "Cerebras",
        "claude": "Claude",
        "claudeagent": "Claude",
        "cline": "Cline",
        "codex": "Codex",
        "cohere": "Cohere",
        "commandcode": "CommandCode",
        "commandcodeagent": "CommandCode",
        "copilot": "Copilot",
        "copilotagent": "Copilot",
        "cursor": "Cursor",
        "cursoragent": "Cursor",
        "deepseek": "Deepseek",
        "deepseekagent": "Deepseek",
        "devin": "Devin",
        "devinagent": "Devin",
        "doubao": "Doubao",
        "droid": "Droid",
        "droidagent": "Droid",
        "fireworks": "Fireworks",
        "gemma": "Gemma",
        "google": "Google",
        "greenference": "Greenference",
        "grok": "Grok",
        "grokagent": "Grok",
        "groq": "Groq",
        "hermes": "Hermes",
        "hermesagent": "Hermes",
        "huggingface": "HuggingFace",
        "hunyuan": "Hunyuan",
        "kimi": "Kimi",
        "kimiagent": "Kimi",
        "kiro": "Kiro",
        "kiroagent": "Kiro",
        "lmstudio": "LMStudio",
        "meta": "Meta",
        "minimax": "MiniMax",
        "mistral": "Mistral",
        "mistralvibe": "Mistral",
        "mistralvibeagent": "Mistral",
        "modelgo": "Modelgo",
        "moonshot": "Kimi",
        "musecode": "Meta",
        "newapi": "NewAPI",
        "nvidia": "NVIDIA",
        "ollama": "Ollama",
        "omp": "Omp",
        "openai": "Codex",
        "opencodego": "OpencodeGo",
        "openrouter": "Openrouter",
        "perplexity": "Perplexity",
        "pi": "Pi",
        "piagent": "Pi",
        "qwen": "Qwen",
        "qwenagent": "Qwen",
        "sambanova": "SambaNova",
        "siliconcloud": "SiliconCloud",
        "spark": "Spark",
        "stepfun": "StepFun",
        "together": "Together",
        "vllm": "Vllm",
        "volcengine": "Volcengine",
        "wenxin": "Wenxin",
        "xai": "Grok",
        "xiaomimimo": "XiaomiMimo",
        "zai": "Zai",
        "zhipu": "Zhipu",
    ]
    static let originalMarks: Set<String> = ["AiHubMix","Aws","Azure","Cerebras","Claude","Cohere","CommandCode","Deepseek","Doubao","Fireworks","Gemma","Google","Greenference","HuggingFace","Hunyuan","Kimi","Kiro","Meta","MiniMax","Mistral","Modelgo","NVIDIA","NewAPI","Omp","Openrouter","Perplexity","Qwen","SambaNova","SiliconCloud","Spark","StepFun","Together","Vllm","Volcengine","Wenxin","Zhipu"]

    static let shapes = ["blob","cloud","square","sparkle","clover","heart","flower","teardrop","tablet","wedge","house","star","hex"]
    static let inks = ["black","brown","red","orange","amber","yellow","green","teal","blue","purple","pink","gray"]
    static let inkValues: [String: UInt32] = [
        "black": 0x000000FF,
        "brown": 0xA46B36FF,
        "red": 0xFF2D40FF,
        "orange": 0xFF690FFF,
        "amber": 0xFF930EFF,
        "yellow": 0xFFD400FF,
        "green": 0x0BC074FF,
        "teal": 0x10B9A6FF,
        "blue": 0x208BFFFF,
        "purple": 0x905AFFFF,
        "pink": 0xFF3399FF,
        "gray": 0x959595FF,
    ]
    static let bubbles: [String: (UInt32, UInt32)] = [
        "green": (0x008739FF, 0x00674BFF),
        "blue": (0x0076D4FF, 0x3344D1FF),
        "red": (0xD43E3EFF, 0xB50640FF),
        "orange": (0xAF6100FF, 0x964200FF),
        "purple": (0x8057C8FF, 0x5735C7FF),
        "cyan": (0x008094FF, 0x006183FF),
        "pink": (0xD03B73FF, 0xAC007EFF),
        "yellow": (0x907100FF, 0x7A5300FF),
        "teal": (0x00846EFF, 0x006564FF),
        "coral": (0xCD4826FF, 0xB11B2AFF),
        "silver": (0x70757CFF, 0x575B63FF),
        "chrome": (0x6E767FFF, 0x575B67FF),
    ]
    static let darkTextGlyphs: Set<String> = ["brown","red","orange","amber","yellow","green","teal","blue","purple","pink","gray"]
    static let glyphBubbles: [String: (UInt32, UInt32)] = [
        "black": (0x000000FF, 0x000000FF),
        "brown": (0xAD7A4AFF, 0xA46B36FF),
        "red": (0xFF4253FF, 0xFF2D40FF),
        "orange": (0xFF7827FF, 0xFF690FFF),
        "amber": (0xFF9E26FF, 0xFF930EFF),
        "yellow": (0xFFD81AFF, 0xFFD400FF),
        "green": (0x23C682FF, 0x0BC074FF),
        "teal": (0x28C0AFFF, 0x10B9A6FF),
        "blue": (0x3697FFFF, 0x208BFFFF),
        "purple": (0x9B6BFFFF, 0x905AFFFF),
        "pink": (0xFF47A3FF, 0xFF3399FF),
        "gray": (0xA0A0A0FF, 0x959595FF),
    ]
    static let app = Color.themed(0xFCFCFCFF, 0x141414FF)
    static let panel = Color.themed(0xF5F5F5FF, 0x1C1C1EFF)
    static let card = Color.themed(0xEFEFEFFF, 0x242426FF)
    static let raised = Color.themed(0xE4E4E4FF, 0x2C2C2EFF)
    static let composer = Color.themed(0xFFFFFFFF, 0x2C2C2EFF)
    static let inset = Color.themed(0xE9E9E9FF, 0x1C1C1EFF)
    static let control = Color.themed(0xE3E3E3FF, 0x2C2C2EFF)
    static let ink = Color.themed(0x1C1C1CFF, 0xF5F5F5FF)
    static let inkSecondary = Color.themed(0x1C1C1CAD, 0xF5F5F5A8)
    static let inkTertiary = Color.themed(0x1C1C1CA6, 0xF5F5F591)
    static let hairline = Color.themed(0x1C1C1C3D, 0x3A3A3CFF)
    static let accent = Color.themed(0x126FD4FF, 0x1084FEFF)
    static let accentText = Color.themed(0x0B69CCFF, 0x7FC0FFFF)
    static let success = Color.themed(0x007A44FF, 0x38D591FF)
    static let danger = Color.themed(0xCD2834FF, 0xFF5667FF)
    static let warning = Color.themed(0x9C5B00FF, 0xFF9800FF)

    static func path(_ name: String) -> Path {
        var p = Path()
        switch name {
        case "blob":
            p.addEllipse(in: CGRect(x: 7, y: 7, width: 86, height: 86))
        case "cloud":
            p.move(to: .init(x: 16, y: 76))
            p.addCurve(to: .init(x: 11, y: 42), control1: .init(x: -4, y: 73), control2: .init(x: 4, y: 49))
            p.addCurve(to: .init(x: 53, y: 17), control1: .init(x: 9, y: 20), control2: .init(x: 35, y: 5))
            p.addCurve(to: .init(x: 90, y: 46), control1: .init(x: 75, y: 6), control2: .init(x: 95, y: 25))
            p.addCurve(to: .init(x: 62, y: 83), control1: .init(x: 106, y: 72), control2: .init(x: 80, y: 87))
            p.addCurve(to: .init(x: 16, y: 76), control1: .init(x: 47, y: 92), control2: .init(x: 25, y: 90))
            p.closeSubpath()
        case "square":
            p.move(to: .init(x: 21, y: 9))
            p.addLine(to: .init(x: 79, y: 9))
            p.addQuadCurve(to: .init(x: 91, y: 21), control: .init(x: 91, y: 9))
            p.addLine(to: .init(x: 91, y: 79))
            p.addQuadCurve(to: .init(x: 79, y: 91), control: .init(x: 91, y: 91))
            p.addLine(to: .init(x: 21, y: 91))
            p.addQuadCurve(to: .init(x: 9, y: 79), control: .init(x: 9, y: 91))
            p.addLine(to: .init(x: 9, y: 21))
            p.addQuadCurve(to: .init(x: 21, y: 9), control: .init(x: 9, y: 9))
        case "sparkle":
            p.move(to: .init(x: 50, y: 1))
            p.addQuadCurve(to: .init(x: 72, y: 28), control: .init(x: 65, y: 1))
            p.addQuadCurve(to: .init(x: 99, y: 50), control: .init(x: 99, y: 35))
            p.addQuadCurve(to: .init(x: 72, y: 72), control: .init(x: 99, y: 65))
            p.addQuadCurve(to: .init(x: 50, y: 99), control: .init(x: 65, y: 99))
            p.addQuadCurve(to: .init(x: 28, y: 72), control: .init(x: 35, y: 99))
            p.addQuadCurve(to: .init(x: 1, y: 50), control: .init(x: 1, y: 65))
            p.addQuadCurve(to: .init(x: 28, y: 28), control: .init(x: 1, y: 35))
            p.addQuadCurve(to: .init(x: 50, y: 1), control: .init(x: 35, y: 1))
        case "clover":
            p.move(to: .init(x: 50, y: 17))
            p.addCurve(to: .init(x: 83, y: 50), control1: .init(x: 76, y: -6), control2: .init(x: 106, y: 24))
            p.addCurve(to: .init(x: 50, y: 83), control1: .init(x: 106, y: 76), control2: .init(x: 76, y: 106))
            p.addCurve(to: .init(x: 17, y: 50), control1: .init(x: 24, y: 106), control2: .init(x: -6, y: 76))
            p.addCurve(to: .init(x: 50, y: 17), control1: .init(x: -6, y: 24), control2: .init(x: 24, y: -6))
        case "heart":
            p.move(to: .init(x: 50, y: 19))
            p.addCurve(to: .init(x: 86, y: 61), control1: .init(x: 80, y: -5), control2: .init(x: 112, y: 32))
            p.addLine(to: .init(x: 63, y: 86))
            p.addQuadCurve(to: .init(x: 37, y: 86), control: .init(x: 50, y: 99))
            p.addLine(to: .init(x: 14, y: 61))
            p.addCurve(to: .init(x: 50, y: 19), control1: .init(x: -12, y: 32), control2: .init(x: 20, y: -5))
        case "flower":
            p.move(to: .init(x: 50, y: 16))
            p.addQuadCurve(to: .init(x: 79, y: 24), control: .init(x: 73, y: -5))
            p.addQuadCurve(to: .init(x: 86, y: 51), control: .init(x: 108, y: 29))
            p.addQuadCurve(to: .init(x: 77, y: 78), control: .init(x: 106, y: 78))
            p.addQuadCurve(to: .init(x: 49, y: 85), control: .init(x: 69, y: 105))
            p.addQuadCurve(to: .init(x: 22, y: 76), control: .init(x: 22, y: 104))
            p.addQuadCurve(to: .init(x: 14, y: 48), control: .init(x: -6, y: 68))
            p.addQuadCurve(to: .init(x: 24, y: 22), control: .init(x: -4, y: 21))
            p.addQuadCurve(to: .init(x: 50, y: 16), control: .init(x: 33, y: -4))
        case "teardrop":
            p.move(to: .init(x: 38, y: 10))
            p.addQuadCurve(to: .init(x: 62, y: 10), control: .init(x: 50, y: -1))
            p.addCurve(to: .init(x: 91, y: 57), control1: .init(x: 76, y: 25), control2: .init(x: 91, y: 45))
            p.addArc(center: .zero, radius: 1, startAngle: .degrees(0), endAngle: .degrees(180), clockwise: false, transform: CGAffineTransform(translationX: 50, y: 57).scaledBy(x: 41, y: 39))
            p.addCurve(to: .init(x: 38, y: 10), control1: .init(x: 9, y: 45), control2: .init(x: 24, y: 25))
        case "tablet":
            p.move(to: .init(x: 35, y: 17))
            p.addLine(to: .init(x: 65, y: 17))
            p.addArc(center: .zero, radius: 1, startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: false, transform: CGAffineTransform(translationX: 65, y: 50).scaledBy(x: 31, y: 33))
            p.addLine(to: .init(x: 35, y: 83))
            p.addArc(center: .zero, radius: 1, startAngle: .degrees(90), endAngle: .degrees(270), clockwise: false, transform: CGAffineTransform(translationX: 35, y: 50).scaledBy(x: 31, y: 33))
        case "wedge":
            p.move(to: .init(x: 11, y: 18))
            p.addCurve(to: .init(x: 35, y: 8), control1: .init(x: 13, y: 5), control2: .init(x: 22, y: 3))
            p.addLine(to: .init(x: 84, y: 34))
            p.addQuadCurve(to: .init(x: 84, y: 64), control: .init(x: 107, y: 48))
            p.addLine(to: .init(x: 34, y: 91))
            p.addQuadCurve(to: .init(x: 8, y: 77), control: .init(x: 7, y: 103))
            p.closeSubpath()
        case "house":
            p.move(to: .init(x: 8, y: 47))
            p.addQuadCurve(to: .init(x: 14, y: 34), control: .init(x: 8, y: 40))
            p.addLine(to: .init(x: 41, y: 9))
            p.addQuadCurve(to: .init(x: 59, y: 9), control: .init(x: 50, y: 1))
            p.addLine(to: .init(x: 86, y: 34))
            p.addQuadCurve(to: .init(x: 92, y: 47), control: .init(x: 92, y: 40))
            p.addLine(to: .init(x: 92, y: 79))
            p.addQuadCurve(to: .init(x: 80, y: 91), control: .init(x: 92, y: 91))
            p.addLine(to: .init(x: 20, y: 91))
            p.addQuadCurve(to: .init(x: 8, y: 79), control: .init(x: 8, y: 91))
            p.closeSubpath()
        case "star":
            p.move(to: .init(x: 41, y: 10))
            p.addQuadCurve(to: .init(x: 59, y: 10), control: .init(x: 50, y: -6))
            p.addLine(to: .init(x: 68, y: 22))
            p.addLine(to: .init(x: 83, y: 21))
            p.addQuadCurve(to: .init(x: 92, y: 37), control: .init(x: 100, y: 20))
            p.addLine(to: .init(x: 86, y: 50))
            p.addLine(to: .init(x: 92, y: 63))
            p.addQuadCurve(to: .init(x: 83, y: 79), control: .init(x: 100, y: 80))
            p.addLine(to: .init(x: 68, y: 78))
            p.addLine(to: .init(x: 59, y: 90))
            p.addQuadCurve(to: .init(x: 41, y: 90), control: .init(x: 50, y: 106))
            p.addLine(to: .init(x: 32, y: 78))
            p.addLine(to: .init(x: 17, y: 79))
            p.addQuadCurve(to: .init(x: 8, y: 63), control: .init(x: 0, y: 80))
            p.addLine(to: .init(x: 14, y: 50))
            p.addLine(to: .init(x: 8, y: 37))
            p.addQuadCurve(to: .init(x: 17, y: 21), control: .init(x: 0, y: 20))
            p.addLine(to: .init(x: 32, y: 22))
            p.closeSubpath()
        case "hex":
            p.move(to: .init(x: 42, y: 5))
            p.addQuadCurve(to: .init(x: 58, y: 5), control: .init(x: 50, y: 1))
            p.addLine(to: .init(x: 84, y: 20))
            p.addQuadCurve(to: .init(x: 92, y: 34), control: .init(x: 92, y: 24))
            p.addLine(to: .init(x: 92, y: 66))
            p.addQuadCurve(to: .init(x: 84, y: 80), control: .init(x: 92, y: 76))
            p.addLine(to: .init(x: 58, y: 95))
            p.addQuadCurve(to: .init(x: 42, y: 95), control: .init(x: 50, y: 99))
            p.addLine(to: .init(x: 16, y: 80))
            p.addQuadCurve(to: .init(x: 8, y: 66), control: .init(x: 8, y: 76))
            p.addLine(to: .init(x: 8, y: 34))
            p.addQuadCurve(to: .init(x: 16, y: 20), control: .init(x: 8, y: 24))
            p.closeSubpath()
        default: return path("blob")
        }
        return p
    }
}
