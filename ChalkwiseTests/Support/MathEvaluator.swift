import Foundation

/// A tiny evaluator for the math exactly as it is written on the board,
/// so the tests check what learners actually see.
///
/// Understands: numbers, square roots (√49, √{x + 1}), functions of x if the lesson says what they
/// do ("f(4)", "f(g(2))"), "±" (true if it holds for one of the two signs), " or " (one side is enough), single-letter variables (with optional subscripts, y₂),
/// + − - · × * / ^, superscript powers (x², x³), parentheses, `{…}` groups
/// (used for stacked fractions), implied multiplication (2x, 3(x − 4), (x + 2)(x + 3)),
/// chains with "=", "<", ">", "≤" and "≥" ("a = b = c", "−1 ≤ 2x + 3 < 9"),
/// and several statements separated by commas ("x = 2, y = 3").
enum MathEvaluator {
    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    /// Evaluates one expression (no "=") with the given variable values.
    static func evaluate(_ expression: String, _ variables: [String: Double] = [:], functions: [String: String] = [:]) throws -> Double {
        var parser = Parser(tokens: try tokenize(expression), variables: variables, source: expression, functions: functions)
        let value = try parser.parseExpression()
        guard parser.isAtEnd else { throw Failure(description: "Unexpected text in '\(expression)'") }
        return value
    }

    static let inequalitySigns: Set<Character> = ["<", ">", "≤", "≥"]

    /// True if everything the line says is true: each "=", "<", ">", "≤" or "≥" in it,
    /// for all statements separated by commas. "Equal" means within `tolerance`.
    static func holds(_ line: String, _ variables: [String: Double] = [:], functions: [String: String] = [:],
                      tolerance: Double = 1e-9) throws -> Bool {
        // "x = 1 or x = 4": read both sides, so a typo in either one is found, then one true side is enough.
        let options = try line.components(separatedBy: " or ").map { option in
            try option.split(separator: ",", omittingEmptySubsequences: false).map {
                try statementHolds(String($0), variables, functions, tolerance)
            }.allSatisfy { $0 }
        }
        return options.contains(true)
    }

    private static func statementHolds(_ line: String, _ variables: [String: Double], _ functions: [String: String],
                                       _ tolerance: Double) throws -> Bool {
        if line.contains("±") {
            return try ["+", "−"].map {
                try statementHolds(line.replacingOccurrences(of: "±", with: $0), variables, functions, tolerance)
            }.contains(true)
        }
        let isSign = { (c: Character) in c == "=" || inequalitySigns.contains(c) }
        let signs = line.filter(isSign)
        let values = try line.split(omittingEmptySubsequences: false, whereSeparator: isSign).map {
            try evaluate(String($0), variables, functions: functions)
        }
        guard !signs.isEmpty else { throw Failure(description: "'\(line)' is not an equation or inequality") }

        for (i, sign) in signs.enumerated() {
            let (left, right) = (values[i], values[i + 1])
            let equal = abs(left - right) <= tolerance * max(1, abs(left))
            let holds = switch sign {
            case "<": left < right && !equal
            case ">": left > right && !equal
            case "≤": left < right || equal
            case "≥": left > right || equal
            default: equal
            }
            if !holds { return false }
        }
        return true
    }

    // MARK: - Tokens

    enum Token: Equatable {
        case number(Double)
        case variable(String)
        case plus, minus, times, divide, power, root
        case superscript(Int)
        case open, close
    }

    static func tokenize(_ s: String) throws -> [Token] {
        let superscripts: [Character: Int] = ["⁰": 0, "¹": 1, "²": 2, "³": 3, "⁴": 4, "⁵": 5, "⁶": 6, "⁷": 7, "⁸": 8, "⁹": 9]
        let subscripts: Set<Character> = ["₀", "₁", "₂", "₃", "₄", "₅", "₆", "₇", "₈", "₉"]
        var tokens: [Token] = []
        let chars = Array(s)
        var i = 0
        while i < chars.count {
            let c = chars[i]
            if c.isWhitespace {
                i += 1
            } else if c.isNumber && c.isASCII || c == "." {
                var text = ""
                while i < chars.count, (chars[i].isNumber && chars[i].isASCII) || chars[i] == "." {
                    text.append(chars[i]); i += 1
                }
                guard let value = Double(text) else { throw Failure(description: "Bad number '\(text)' in '\(s)'") }
                tokens.append(.number(value))
            } else if c.isLetter && c.isASCII {
                var name = String(c)
                i += 1
                while i < chars.count, subscripts.contains(chars[i]) { name.append(chars[i]); i += 1 }
                tokens.append(.variable(name))
            } else if let power = superscripts[c] {
                tokens.append(.superscript(power)); i += 1
            } else {
                switch c {
                case "+": tokens.append(.plus)
                case "−", "-": tokens.append(.minus)
                case "·", "×", "*": tokens.append(.times)
                case "/", "÷": tokens.append(.divide)
                case "^": tokens.append(.power)
                case "√": tokens.append(.root)
                case "(", "{": tokens.append(.open)
                case ")", "}": tokens.append(.close)
                default: throw Failure(description: "Can't read '\(c)' in '\(s)' (use a text item for words)")
                }
                i += 1
            }
        }
        return tokens
    }

    // MARK: - Parser (recursive descent)
    //
    //  expression := term (('+' | '−') term)*
    //  term       := unary (('·' | '/' | implied) unary)*
    //  unary      := ('−' | '+') unary | power
    //  power      := primary ('^' unary | superscript)?
    //  primary    := number | variable | function '(' expression ')' | '√' primary | '(' expression ')'

    struct Parser {
        let tokens: [Token]
        let variables: [String: Double]
        let source: String
        let functions: [String: String]
        var index = 0

        init(tokens: [Token], variables: [String: Double], source: String, functions: [String: String] = [:]) {
            self.tokens = tokens
            self.variables = variables
            self.source = source
            self.functions = functions
        }

        var isAtEnd: Bool { index >= tokens.count }
        var current: Token? { isAtEnd ? nil : tokens[index] }

        mutating func parseExpression() throws -> Double {
            var value = try parseTerm()
            while let t = current, t == .plus || t == .minus {
                index += 1
                let rhs = try parseTerm()
                value = t == .plus ? value + rhs : value - rhs
            }
            return value
        }

        mutating func parseTerm() throws -> Double {
            var value = try parseUnary()
            while let t = current {
                switch t {
                case .times:
                    index += 1; value *= try parseUnary()
                case .divide:
                    index += 1
                    let d = try parseUnary()
                    guard d != 0 else { throw Failure(description: "Division by zero in '\(source)'") }
                    value /= d
                case .number, .variable, .open, .root:
                    value *= try parseUnary()     // implied multiplication: 2x, 3(x − 4)
                default:
                    return value
                }
            }
            return value
        }

        mutating func parseUnary() throws -> Double {
            if current == .minus { index += 1; return -(try parseUnary()) }
            if current == .plus { index += 1; return try parseUnary() }     // "±2" is checked as +2 and as −2
            return try parsePower()
        }

        mutating func parsePower() throws -> Double {
            let base = try parsePrimary()
            if case .superscript(let p)? = current { index += 1; return pow(base, Double(p)) }
            if current == .power { index += 1; return pow(base, try parseUnary()) }
            return base
        }

        mutating func parsePrimary() throws -> Double {
            guard let t = current else { throw Failure(description: "Expression ends too early: '\(source)'") }
            index += 1
            switch t {
            case .number(let v):
                return v
            case .root:
                let inside = try parsePrimary()
                guard inside >= 0 else { throw Failure(description: "Root of a negative number in '\(source)'") }
                return inside.squareRoot()
            case .variable(let name) where functions[name] != nil && current == .open:
                // f(4): work out what is in the brackets, then put it in for x in what f does.
                let input = try parsePrimary()
                return try MathEvaluator.evaluate(functions[name]!, ["x": input], functions: functions.filter { $0.key != name })
            case .variable(let name):
                guard let v = variables[name] else {
                    throw Failure(description: "No value for '\(name)' in '\(source)'")
                }
                return v
            case .open:
                let v = try parseExpression()
                guard current == .close else { throw Failure(description: "Missing ')' in '\(source)'") }
                index += 1
                return v
            default:
                throw Failure(description: "Unexpected symbol in '\(source)'")
            }
        }
    }
}
