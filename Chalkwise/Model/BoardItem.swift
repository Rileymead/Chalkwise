import Foundation

/// Something the tutor writes on the board.
///
/// In JSON, the key names the kind and the value is the content:
///
///     { "math": "2x + 3 = 11" }
///     { "math": "6 − 2 = 4", "label": "rise" }      → written as "rise = 6 − 2 = 4"
///     { "answer": "x = 4" }                           → circled, in the "correct" colour
///     { "note": "Subtract 3 from both sides" }        → small margin note, accent colour
///     { "text": "Points: (1, 2) and (3, 6)" }         → plain handwriting, never math-checked
///     { "rule": "m = {y₂ − y₁}/{x₂ − x₁}" }           → boxed rule
///     { "graph": { ... GraphSpec ... } }
///
/// Any text may use `{top}/{bottom}` to draw a stacked fraction.
/// `math` and `answer` lines must be valid math: the tests evaluate them.
enum BoardItem: Hashable, Sendable {
    case math(String, label: String?)
    case answer(String)
    case note(String)
    case text(String)
    case rule(String)
    case graph(GraphSpec)

    /// The math the tests check, or `nil` for items that aren't math.
    var checkableMath: String? {
        switch self {
        case .math(let m, _): m
        case .answer(let m): m
        default: nil
        }
    }
}

extension BoardItem: Codable {
    private enum CodingKeys: String, CodingKey {
        case math, label, answer, note, text, rule, graph
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if let m = try c.decodeIfPresent(String.self, forKey: .math) {
            self = .math(m, label: try c.decodeIfPresent(String.self, forKey: .label))
        } else if let a = try c.decodeIfPresent(String.self, forKey: .answer) {
            self = .answer(a)
        } else if let n = try c.decodeIfPresent(String.self, forKey: .note) {
            self = .note(n)
        } else if let t = try c.decodeIfPresent(String.self, forKey: .text) {
            self = .text(t)
        } else if let r = try c.decodeIfPresent(String.self, forKey: .rule) {
            self = .rule(r)
        } else if let g = try c.decodeIfPresent(GraphSpec.self, forKey: .graph) {
            self = .graph(g)
        } else {
            throw DecodingError.dataCorrupted(.init(
                codingPath: decoder.codingPath,
                debugDescription: "Board item needs one of: math, answer, note, text, rule, graph"))
        }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .math(let m, let label):
            try c.encode(m, forKey: .math)
            try c.encodeIfPresent(label, forKey: .label)
        case .answer(let a): try c.encode(a, forKey: .answer)
        case .note(let n): try c.encode(n, forKey: .note)
        case .text(let t): try c.encode(t, forKey: .text)
        case .rule(let r): try c.encode(r, forKey: .rule)
        case .graph(let g): try c.encode(g, forKey: .graph)
        }
    }
}

/// A small coordinate grid with points, an optional line through them,
/// and an optional rise/run triangle between the first two points.
struct GraphSpec: Codable, Hashable, Sendable {
    struct Point: Codable, Hashable, Sendable {
        let x: Double
        let y: Double
    }

    /// Visible x range, as [min, max].
    let xRange: [Double]
    /// Visible y range, as [min, max].
    let yRange: [Double]
    let points: [Point]
    /// Draw a line through the first two points, extended across the grid.
    let drawLine: Bool
    /// Draw the "run" (horizontal) and "rise" (vertical) legs between the first two points.
    let showRiseRun: Bool

    var xMin: Double { xRange.first ?? -5 }
    var xMax: Double { xRange.last ?? 5 }
    var yMin: Double { yRange.first ?? -5 }
    var yMax: Double { yRange.last ?? 5 }

    /// Slope through the first two points, if defined.
    var slope: Double? {
        guard points.count >= 2, points[1].x != points[0].x else { return nil }
        return (points[1].y - points[0].y) / (points[1].x - points[0].x)
    }
}
