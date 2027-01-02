import Foundation

/// Turns subtitle text into text the speech synthesizer reads naturally.
///
/// Lesson authors write narration the way it should *look* ("2x + 3", "x²").
/// Speech engines can misread that ("2x" can come out as "two times"), so we
/// rewrite it just before speaking. Subtitles always show the original.
enum Pronunciation {
    static func spoken(_ text: String) -> String {
        var s = text

        // Stacked fractions: "{a}/{b}" → "a over b".
        s = MathMarkup.parse(s).map { piece in
            switch piece {
            case .text(let t): t
            case .fraction(let n, let d): "\(n) over \(d)"
            }
        }.joined()

        // Roots: "√(x + 1)" → "the square root of x + 1", and "2√3" → "2 times the square root of 3".
        s = replace(#"(\d)([√∛])"#, in: s, with: "$1 times $2")
        s = replace(#"([√∛])\(([^()]*)\)"#, in: s, with: "$1$2")
        s = s.replacingOccurrences(of: "√", with: "the square root of ")
        s = s.replacingOccurrences(of: "∛", with: "the cube root of ")

        // Logs: "log₂ 8" → "log base 2 of 8", "log₃(x − 6)" → "log base 3 of x − 6", "log 50" → "log of 50".
        s = replace(#"\blog([₀-₉]+)"#, in: s, with: "log base $1")
        s = replace(#"\b(log|log base [₀-₉]+)\(([^()]*)\)"#, in: s, with: "$1 of $2")
        s = replace(#"\b(log base [₀-₉]+|log)(?: (?=\d|[a-z]\b)|(?=\())"#, in: s, with: "$1 of ")
        s = replace(#"base ([₀-₉]+)"#, in: s) { small($0) }

        // Exponents: "2⁻³" → "2 to the power of negative 3". Only ² and ³ have their own words, see below.
        s = replace(#"[⁰¹²³⁴-⁹⁻⁺ᐟⁿᵐˣʸᵗ]+"#, in: s) { ["²", "³"].contains($0) ? $0 : " to the power of " + small($0) }

        // Functions: "f(3)" → "f of 3". From the inside out, so "f(g(2))" → "f of g of 2".
        var before = ""
        while before != s {
            before = s
            s = replace(#"\b([fg])\(([^()]*)\)"#, in: s, with: "$1 of $2")
        }

        // Geometry: "∠A = 60°" → "angle A equals 60 degrees". The side AB is read letter by letter.
        s = replace(#"\b[A-Z]{2,4}\b"#, in: s) { $0.map(String.init).joined(separator: " ") }
        s = replace(#"(\d)π"#, in: s, with: "$1 π")
        s = replace(#"π(?=[a-z])"#, in: s, with: "π ")

        let words: [(String, String)] = [
            ("°", " degrees"),
            ("π", "pi"),
            ("∠", "angle "),
            ("△", "triangle "),
            (" ≅ ", " is congruent to "),
            (" ∥ ", " is parallel to "),
            (" ⊥ ", " is perpendicular to "),
            (" ≈ ", " is about "),
            (" ± ", " plus or minus "),
            ("±", "plus or minus "),
            ("²", " squared"),
            ("³", " cubed"),
            (" − ", " minus "),
            ("−", "negative "),      // a leftover minus is a negative sign: "−3"
            (" = ", " equals "),
            (" < ", " is less than "),
            (" > ", " is greater than "),
            (" ≤ ", " is less than or equal to "),
            (" ≥ ", " is greater than or equal to "),
            (" · ", " times "),
            (" × ", " times "),
            ("₁", " 1"),
            ("₂", " 2"),
        ]
        for (symbol, word) in words {
            s = s.replacingOccurrences(of: symbol, with: word)
        }

        // "2x" → "2 x", so the voice says "two x". Only a single trailing letter,
        // so ordinals like "2nd" are left alone.
        s = replace(#"(\d)ac\b"#, in: s, with: "$1 a c")      // the 4ac of the quadratic formula
        s = replace(#"(\d)([a-z])(?![a-z])"#, in: s, with: "$1 $2")

        // Tidy any doubled spaces we introduced.
        s = replace(#" {2,}"#, in: s, with: " ")
        return s.trimmingCharacters(in: .whitespaces)
    }

    /// The small characters of exponents and bases in normal size, with signs in words: "⁻³" → "negative 3".
    private static func small(_ text: String) -> String {
        let normal: [Character: String] = [
            "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
            "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
            "ⁿ": "n", "ᵐ": "m", "ˣ": "x", "ʸ": "y", "ᵗ": "t", "⁺": " plus ", "ᐟ": " over ",
        ]
        return text.enumerated().map { i, c in c == "⁻" ? (i == 0 ? "negative " : " minus ") : normal[c] ?? String(c) }.joined()
    }

    /// Like `replace` below, but `change` decides what each match becomes.
    private static func replace(_ pattern: String, in s: String, change: (String) -> String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return s }
        var out = s
        for match in regex.matches(in: s, range: NSRange(s.startIndex..., in: s)).reversed() {
            if let range = Range(match.range, in: out) { out.replaceSubrange(range, with: change(String(out[range]))) }
        }
        return out
    }

    private static func replace(_ pattern: String, in s: String, with template: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return s }
        let range = NSRange(s.startIndex..., in: s)
        return regex.stringByReplacingMatches(in: s, range: range, withTemplate: template)
    }
}
