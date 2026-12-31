import Foundation

/// Splits board text into plain runs and stacked fractions.
///
/// The only markup is `{top}/{bottom}`, which draws a stacked fraction:
///
///     "m = {6 − 2}/{3 − 1}"  →  [.text("m = "), .fraction("6 − 2", "3 − 1")]
///
/// A root is written `√{x + 1}` in the lessons. The browser version draws a bar over
/// all of it. Here it becomes `√(x + 1)`, which means the same and needs no drawing.
///
/// Everything else (Unicode like ², ⁻³, −, ·, y₂) is just written as-is.
enum MathPiece: Hashable, Sendable {
    case text(String)
    case fraction(numerator: String, denominator: String)
}

enum MathMarkup {
    static func parse(_ source: String) -> [MathPiece] {
        let chars = Array(withPlainRoots(source))
        var pieces: [MathPiece] = []
        var plain = ""
        var i = 0

        func flushPlain() {
            if !plain.isEmpty { pieces.append(.text(plain)); plain = "" }
        }

        while i < chars.count {
            // Try to read "{…}/{…}" starting here.
            if chars[i] == "{",
               let (top, afterTop) = group(in: chars, from: i),
               afterTop + 1 < chars.count, chars[afterTop] == "/", chars[afterTop + 1] == "{",
               let (bottom, afterBottom) = group(in: chars, from: afterTop + 1) {
                flushPlain()
                pieces.append(.fraction(numerator: top, denominator: bottom))
                i = afterBottom
            } else {
                plain.append(chars[i])
                i += 1
            }
        }
        flushPlain()
        return pieces
    }

    /// `√{x + 1}` → `√(x + 1)`
    private static func withPlainRoots(_ source: String) -> String {
        var chars = Array(source)
        var i = 0
        while i + 1 < chars.count {
            if chars[i] == "√" || chars[i] == "∛", let (inside, end) = group(in: chars, from: i + 1) {
                chars.replaceSubrange((i + 1)..<end, with: Array("(\(inside))"))
            }
            i += 1
        }
        return String(chars)
    }

    /// The same text with fractions flattened to "(top)/(bottom)", for accessibility and logs.
    static func linearized(_ source: String) -> String {
        parse(source).map { piece in
            switch piece {
            case .text(let t): t
            case .fraction(let n, let d): "(\(n))/(\(d))"
            }
        }.joined()
    }

    /// Reads a balanced `{…}` group starting at `start`. Returns its inside and the index after `}`.
    private static func group(in chars: [Character], from start: Int) -> (String, Int)? {
        guard chars[start] == "{" else { return nil }
        var depth = 0
        var inside = ""
        var i = start
        while i < chars.count {
            let c = chars[i]
            if c == "{" {
                depth += 1
                if depth > 1 { inside.append(c) }
            } else if c == "}" {
                depth -= 1
                if depth == 0 { return (inside, i + 1) }
                inside.append(c)
            } else {
                inside.append(c)
            }
            i += 1
        }
        return nil
    }
}
