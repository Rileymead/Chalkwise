import SwiftUI

/// A tiny repeatable random-number generator (SplitMix64). The same seed
/// always gives the same wobble, so hand-drawn shapes don't jitter on redraw.
struct SeededRandom: RandomNumberGenerator {
    private var state: UInt64
    init(seed: Int) { state = UInt64(bitPattern: Int64(seed)) &+ 0x9E37_79B9_7F4A_7C15 }

    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }

    mutating func jitter(_ amount: CGFloat) -> CGFloat {
        CGFloat.random(in: -amount...amount, using: &self)
    }
}

extension String {
    /// A seed that is stable across launches (unlike `hashValue`).
    var stableSeed: Int {
        unicodeScalars.reduce(5381) { ($0 &* 33) &+ Int($1.value) }
    }
}

/// A rounded rectangle drawn twice by a slightly unsteady hand, like a marker outline.
struct SketchyRect: Shape {
    var seed: Int
    var wobble: CGFloat = 2.2
    var cornerRadius: CGFloat = 12

    func path(in rect: CGRect) -> Path {
        var rng = SeededRandom(seed: seed)
        var path = Path()
        for pass in 0..<2 {
            let inset = CGFloat(pass) * 1.5
            let r = rect.insetBy(dx: inset, dy: inset)
            let c = min(cornerRadius, r.width / 2, r.height / 2)
            func j() -> CGFloat { rng.jitter(wobble) }

            // Start a little past the top-left corner and overshoot the end, as a hand would.
            path.move(to: CGPoint(x: r.minX + c + j(), y: r.minY + j()))
            path.addLine(to: CGPoint(x: r.maxX - c + j(), y: r.minY + j()))
            path.addQuadCurve(to: CGPoint(x: r.maxX + j(), y: r.minY + c + j()),
                              control: CGPoint(x: r.maxX, y: r.minY))
            path.addLine(to: CGPoint(x: r.maxX + j(), y: r.maxY - c + j()))
            path.addQuadCurve(to: CGPoint(x: r.maxX - c + j(), y: r.maxY + j()),
                              control: CGPoint(x: r.maxX, y: r.maxY))
            path.addLine(to: CGPoint(x: r.minX + c + j(), y: r.maxY + j()))
            path.addQuadCurve(to: CGPoint(x: r.minX + j(), y: r.maxY - c + j()),
                              control: CGPoint(x: r.minX, y: r.maxY))
            path.addLine(to: CGPoint(x: r.minX + j(), y: r.minY + c + j()))
            path.addQuadCurve(to: CGPoint(x: r.minX + c + 6 + j(), y: r.minY + j()),
                              control: CGPoint(x: r.minX, y: r.minY))
        }
        return path
    }
}

/// A gently wavy underline across the bottom of its frame.
struct SketchyUnderline: Shape {
    var seed: Int
    var wave: CGFloat = 2

    func path(in rect: CGRect) -> Path {
        var rng = SeededRandom(seed: seed)
        var path = Path()
        let y = rect.maxY
        path.move(to: CGPoint(x: rect.minX, y: y + rng.jitter(wave)))
        let segments = max(2, Int(rect.width / 60))
        for i in 1...segments {
            let x = rect.minX + rect.width * CGFloat(i) / CGFloat(segments)
            let midX = x - rect.width / CGFloat(segments) / 2
            path.addQuadCurve(to: CGPoint(x: x, y: y + rng.jitter(wave)),
                              control: CGPoint(x: midX, y: y + rng.jitter(wave * 1.6)))
        }
        return path
    }
}

extension View {
    /// Strokes a shape like a marker (round ends) or chalk (a little rough and soft).
    func handStroke<S: Shape>(_ shape: S, color: Color, width: CGFloat = 2.2,
                              dashed: Bool = false, theme: BoardTheme) -> some View {
        overlay(
            shape.stroke(color.opacity(theme.isChalk ? 0.85 : 1),
                         style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round,
                                            dash: dashed ? [6, 7] : []))
        )
    }
}
