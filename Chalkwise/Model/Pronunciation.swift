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
        s = replace(#"(\d)√"#, in: s, with: "$1 times √")
        s = replace(#"√\(([^()]*)\)"#, in: s, with: "√$1")
        s = s.replacingOccurrences(of: "√", with: "the square root of ")

        // Functions: "f(3)" → "f of 3". From the inside out, so "f(g(2))" → "f of g of 2".
        var before = ""
        while before != s {
            before = s
            s = replace(#"\b([fg])\(([^()]*)\)"#, in: s, with: "$1 of $2")
        }

        let words: [(String, String)] = [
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

    private static func replace(_ pattern: String, in s: String, with template: String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return s }
        let range = NSRange(s.startIndex..., in: s)
        return regex.stringByReplacingMatches(in: s, range: range, withTemplate: template)
    }
}
