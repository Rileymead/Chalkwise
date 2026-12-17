import Foundation

/// A tiny evaluator for the math exactly as it is written on the board,
/// so the tests check what learners actually see.
///
/// Understands: numbers, single-letter variables (with optional subscripts, y₂),
/// + − - · × * / ^, superscript powers (x², x³), parentheses, `{…}` groups
/// (used for stacked fractions), implied multiplication (2x, 3(x − 4), (x + 2)(x + 3)),
/// and "=" chains ("a = b = c").
enum MathEvaluator {
    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    /// Evaluates one expression (no "=") with the given variable values.
    static func evaluate(_ expression: String, _ variables: [String: Double] = [:]) throws -> Double {
        var parser = Parser(tokens: try tokenize(expression), variables: variables, source: expression)
        let value = try parser.parseExpression()
        guard parser.isAtEnd else { throw Failure(description: "Unexpected text in '\(expression)'") }
        return value
    }

    /// Splits "a = b = c" into its sides and evaluates each one.
    static func sides(of line: String, _ variables: [String: Double] = [:]) throws -> [Double] {
        try line.split(separator: "=", omittingEmptySubsequences: false).map {
            try evaluate(String($0), variables)
        }
    }

    /// True if every side of an "=" chain has the same value (within `tolerance`).
    static func holds(_ line: String, _ variables: [String: Double] = [:], tolerance: Double = 1e-9) throws -> Bool {
        let values = try sides(of: line, variables)
        guard values.count >= 2, let first = values.first else {
            throw Failure(description: "'\(line)' is not an equation")
        }
        return values.allSatisfy { abs($0 - first) <= tolerance * max(1, abs(first)) }
    }

    // MARK: - Tokens

    enum Token: Equatable {
        case number(Double)
        case variable(String)
        case plus, minus, times, divide, power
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
    //  unary      := '−' unary | power
    //  power      := primary ('^' unary | superscript)?
    //  primary    := number | variable | '(' expression ')'

    struct Parser {
        let tokens: [Token]
        let variables: [String: Double]
        let source: String
        var index = 0

        init(tokens: [Token], variables: [String: Double], source: String) {
            self.tokens = tokens
            self.variables = variables
            self.source = source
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
                case .number, .variable, .open:
                    value *= try parseUnary()     // implied multiplication: 2x, 3(x − 4)
                default:
                    return value
                }
            }
            return value
        }

        mutating func parseUnary() throws -> Double {
            if current == .minus { index += 1; return -(try parseUnary()) }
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
