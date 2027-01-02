import Foundation

/// A tiny evaluator for the math exactly as it is written on the board,
/// so the tests check what learners actually see.
///
/// Understands: numbers, the imaginary unit i, square and cube roots (√49, √{x + 1}, ∛27), logs (log₂ 8, and
/// log 50 with base 10), functions of x if the lesson says what they do ("f(4)", "f(g(2))"), "±" (true if it
/// holds for one of the two signs), " or " (one side is enough), single-letter variables (with optional subscripts, y₂),
/// + − - · × * / ^, small exponents (x², 2⁻³, 2ᵗ, 27²ᐟ³), parentheses, `{…}` groups
/// (used for stacked fractions), implied multiplication (2x, 3(x − 4), (x + 2)(x + 3)),
/// chains with "=", "<", ">", "≤" and "≥" ("a = b = c", "−1 ≤ 2x + 3 < 9"),
/// angles in degrees and π (∠A = 60°, 2πr), names of points, sides and angles as variables (AB, ∠A, ∠ABC),
/// "≈" (right if the number after it is correctly rounded),
/// and several statements separated by commas ("x = 2, y = 3").
enum MathEvaluator {
    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    /// Evaluates one expression (no "=") with the given variable values. The result must be a real number.
    static func evaluate(_ expression: String, _ variables: [String: Double] = [:], functions: [String: String] = [:]) throws -> Double {
        let value = try evaluateComplex(expression, variables.mapValues { Complex($0) }, functions: functions)
        guard value.isReal else { throw Failure(description: "'\(expression)' is not a real number") }
        return value.re
    }

    /// The same for numbers such as 3 + 2i, in the variables and in the result.
    static func evaluateComplex(_ expression: String, _ variables: [String: Complex] = [:], functions: [String: String] = [:]) throws -> Complex {
        var parser = Parser(tokens: try tokenize(expression), variables: variables, source: expression, functions: functions)
        let value = try parser.parseExpression()
        guard parser.isAtEnd else { throw Failure(description: "Unexpected text in '\(expression)'") }
        return value
    }

    static let inequalitySigns: Set<Character> = ["<", ">", "≤", "≥", "≈"]

    /// True if everything the line says is true: each "=", "<", ">", "≤" or "≥" in it,
    /// for all statements separated by commas. "Equal" means within `tolerance`.
    static func holds(_ line: String, _ variables: [String: Double] = [:], functions: [String: String] = [:],
                      tolerance: Double = 1e-9) throws -> Bool {
        try holds(line, complex: variables.mapValues { Complex($0) }, functions: functions, tolerance: tolerance)
    }

    static func holds(_ line: String, complex variables: [String: Complex], functions: [String: String] = [:],
                      tolerance: Double = 1e-9) throws -> Bool {
        // "x = 1 or x = 4": read both sides, so a typo in either one is found, then one true side is enough.
        let options = try line.components(separatedBy: " or ").map { option in
            try option.split(separator: ",", omittingEmptySubsequences: false).map {
                try statementHolds(String($0), variables, functions, tolerance)
            }.allSatisfy { $0 }
        }
        return options.contains(true)
    }

    private static func statementHolds(_ line: String, _ variables: [String: Complex], _ functions: [String: String],
                                       _ tolerance: Double) throws -> Bool {
        if line.contains("±") {
            return try ["+", "−"].map {
                try statementHolds(line.replacingOccurrences(of: "±", with: $0), variables, functions, tolerance)
            }.contains(true)
        }
        let isSign = { (c: Character) in c == "=" || inequalitySigns.contains(c) }
        let signs = line.filter(isSign)
        let values = try line.split(omittingEmptySubsequences: false, whereSeparator: isSign).map {
            try evaluateComplex(String($0), variables, functions: functions)
        }
        guard !signs.isEmpty else { throw Failure(description: "'\(line)' is not an equation or inequality") }

        for (i, sign) in signs.enumerated() {
            let (left, right) = (values[i], values[i + 1])
            if sign == "≈" {
                // "10π ≈ 31.4": at most half of the last digit away.
                let number = line.split(whereSeparator: isSign)[i + 1].filter { $0.isNumber || $0 == "." }
                let digits = number.split(separator: ".").dropFirst().first?.count ?? 0
                if (left - right).size > 0.5 * pow(10, -Double(digits)) + 1e-9 { return false }
                continue
            }
            let equal = (left - right).size <= tolerance * max(1, left.size)
            guard sign == "=" || (left.isReal && right.isReal) else {
                throw Failure(description: "'\(line)' compares numbers that have no order")
            }
            let holds = switch sign {
            case "<": left.re < right.re && !equal
            case ">": left.re > right.re && !equal
            case "≤": left.re < right.re || equal
            case "≥": left.re > right.re || equal
            default: equal
            }
            if !holds { return false }
        }
        return true
    }

    // MARK: - Numbers

    /// re + im · i. Real numbers have im = 0.
    struct Complex: Equatable {
        var re: Double, im: Double
        init(_ re: Double, _ im: Double = 0) { self.re = re; self.im = im }

        var size: Double { (re * re + im * im).squareRoot() }
        var isReal: Bool { abs(im) <= 1e-9 * max(1, size) }

        static func + (a: Complex, b: Complex) -> Complex { Complex(a.re + b.re, a.im + b.im) }
        static func - (a: Complex, b: Complex) -> Complex { Complex(a.re - b.re, a.im - b.im) }
        static func * (a: Complex, b: Complex) -> Complex { Complex(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re) }
        static func / (a: Complex, b: Complex) -> Complex {
            let d = b.re * b.re + b.im * b.im
            return Complex((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d)
        }
        static prefix func - (a: Complex) -> Complex { Complex(-a.re, -a.im) }
    }

    /// base to the power of exponent, by multiplying if the exponent is a whole number.
    static func power(_ base: Complex, _ exponent: Complex, in source: String) throws -> Complex {
        guard exponent.isReal else { throw Failure(description: "A power that isn't real in '\(source)'") }
        let e = exponent.re
        if e == e.rounded(), abs(e) <= 64 {
            guard e >= 0 || base.size > 0 else { throw Failure(description: "Division by zero in '\(source)'") }
            let product = (0..<Int(abs(e))).reduce(Complex(1)) { value, _ in value * base }
            return e < 0 ? Complex(1) / product : product
        }
        guard base.isReal, base.re >= 0 else { throw Failure(description: "Can't take that power in '\(source)'") }
        return Complex(pow(base.re, e))
    }

    // MARK: - Tokens

    enum Token: Equatable {
        case number(Double)
        case variable(String)
        case plus, minus, times, divide, power, root
        case cubeRoot
        case log                          // followed by its base in brackets
        case open, close
    }

    static func tokenize(_ s: String) throws -> [Token] {
        let superscripts: [Character: Character] = [
            "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
            "⁻": "−", "⁺": "+", "ᐟ": "/", "ⁿ": "n", "ᵐ": "m", "ˣ": "x", "ʸ": "y", "ᵗ": "t",
        ]
        let subscripts: [Character: Character] = [
            "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
        ]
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
            } else if chars[i...].starts(with: "log") {
                i += 3
                var base = ""
                while i < chars.count, let digit = subscripts[chars[i]] { base.append(digit); i += 1 }
                tokens += [.log, .number(Double(base) ?? 10)]
            } else if c == "°" {
                i += 1                              // all angles are in degrees
            } else if c == "π" {
                tokens.append(.number(.pi)); i += 1
            } else if c == "∠" || c.isASCII && c.isUppercase {
                // AB, ∠A, ∠ABC or ∠1: one name for one length or angle
                var name = String(c)
                i += 1
                while i < chars.count, chars[i].isASCII, chars[i].isUppercase || (c == "∠" && chars[i].isNumber) { name.append(chars[i]); i += 1 }
                tokens.append(.variable(name))
            } else if c.isLetter && c.isASCII {
                var name = String(c)
                i += 1
                while i < chars.count, subscripts[chars[i]] != nil { name.append(chars[i]); i += 1 }
                tokens.append(.variable(name))
            } else if superscripts[c] != nil {
                // "⁻²ᐟ³" is the same as "^(−2/3)"
                var exponent = ""
                while i < chars.count, let normal = superscripts[chars[i]] { exponent.append(normal); i += 1 }
                tokens += [.power, .open] + (try tokenize(exponent)) + [.close]
            } else {
                switch c {
                case "+": tokens.append(.plus)
                case "−", "-": tokens.append(.minus)
                case "·", "×", "*": tokens.append(.times)
                case "/", "÷": tokens.append(.divide)
                case "^": tokens.append(.power)
                case "√": tokens.append(.root)
                case "∛": tokens.append(.cubeRoot)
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
    //  power      := primary ('^' unary)?
    //  primary    := number | variable | function '(' expression ')' | '√' primary | '∛' primary
    //              | 'log' base power | '(' expression ')'

    struct Parser {
        let tokens: [Token]
        let variables: [String: Complex]
        let source: String
        let functions: [String: String]
        var index = 0

        init(tokens: [Token], variables: [String: Complex], source: String, functions: [String: String] = [:]) {
            self.tokens = tokens
            self.variables = variables
            self.source = source
            self.functions = functions
        }

        var isAtEnd: Bool { index >= tokens.count }
        var current: Token? { isAtEnd ? nil : tokens[index] }

        mutating func parseExpression() throws -> Complex {
            var value = try parseTerm()
            while let t = current, t == .plus || t == .minus {
                index += 1
                let rhs = try parseTerm()
                value = t == .plus ? value + rhs : value - rhs
            }
            return value
        }

        mutating func parseTerm() throws -> Complex {
            var value = try parseUnary()
            while let t = current {
                switch t {
                case .times:
                    index += 1; value = value * (try parseUnary())
                case .divide:
                    index += 1
                    let d = try parseUnary()
                    guard d.size > 0 else { throw Failure(description: "Division by zero in '\(source)'") }
                    value = value / d
                case .number, .variable, .open, .root, .cubeRoot, .log:
                    value = value * (try parseUnary())     // implied multiplication: 2x, 3(x − 4)
                default:
                    return value
                }
            }
            return value
        }

        mutating func parseUnary() throws -> Complex {
            if current == .minus { index += 1; return -(try parseUnary()) }
            if current == .plus { index += 1; return try parseUnary() }     // "±2" is checked as +2 and as −2
            return try parsePower()
        }

        mutating func parsePower() throws -> Complex {
            let base = try parsePrimary()
            if current == .power { index += 1; return try MathEvaluator.power(base, try parseUnary(), in: source) }
            return base
        }

        mutating func parsePrimary() throws -> Complex {
            guard let t = current else { throw Failure(description: "Expression ends too early: '\(source)'") }
            index += 1
            switch t {
            case .number(let v):
                return Complex(v)
            case .root:
                let inside = try parsePrimary()
                guard inside.isReal else { throw Failure(description: "Root of '\(source)' is not one we teach") }
                return inside.re < 0 ? Complex(0, (-inside.re).squareRoot()) : Complex(inside.re.squareRoot())
            case .cubeRoot:
                let inside = try parsePrimary()
                guard inside.isReal else { throw Failure(description: "Root of '\(source)' is not one we teach") }
                return Complex(cbrt(inside.re))
            case .log:
                let base = try parsePrimary(), inside = try parsePower()
                guard base.re > 0, base.re != 1, inside.isReal, inside.re > 0 else {
                    throw Failure(description: "Log of a number that isn't above 0 in '\(source)'")
                }
                // Division by the log of the base turns the natural log into the one we want.
                return Complex(Foundation.log(inside.re) / Foundation.log(base.re))
            case .variable(let name) where functions[name] != nil && current == .open:
                // f(4): work out what is in the brackets, then put it in for x in what f does.
                let input = try parsePrimary()
                return try MathEvaluator.evaluateComplex(functions[name]!, ["x": input], functions: functions.filter { $0.key != name })
            case .variable("i") where variables["i"] == nil:
                return Complex(0, 1)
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
