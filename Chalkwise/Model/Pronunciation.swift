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

        let words: [(String, String)] = [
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
