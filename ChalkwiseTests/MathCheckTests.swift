import Testing
@testable import Chalkwise

// SETT: Setup · Execute · Test · Teardown.
//
// These tests check the math itself, exactly as it is written on the board.
// For every problem segment, each `math`/`answer` line is evaluated using the
// segment's `verify` values:
//   • a line with "=" must balance (every side of a chain equal) in every case;
//   • an inequality with x must be true for exactly the same cases as the answer;
//   • a line with only numbers, such as "5 < 7", must simply be true;
//   • a line without "=" must equal the segment's `reference` expression.
// A typo such as "2x = 9" or "(x + 2)(x + 4)" fails here, before a learner sees it.

@Suite("Math correctness")
struct MathCheckTests {

    /// Every checkable line in every problem segment, labelled for readable failures.
    static func allCheckableLines() throws -> [(where: String, line: String, verify: Verification, answer: String?)] {
        let library = try Fixtures.library()
        var lines: [(String, String, Verification, String?)] = []
        for lesson in library.lessons.values.sorted(by: { $0.id < $1.id }) {
            for segment in lesson.segments {
                // A rule has no values to put in, so only its lines without letters can be checked.
                let verify = segment.verify ?? Verification(cases: [[:]], reference: nil)
                for (s, step) in segment.steps.enumerated() {
                    for beat in step.beats {
                        if let math = beat.write?.checkableMath,
                           segment.verify != nil || !math.contains(where: \.isLetter) {
                            lines.append(("\(lesson.id)/\(segment.id)/step \(s)", math, verify, segment.answer))
                        }
                    }
                }
            }
        }
        return lines
    }

    @Test("Every math line on every board is correct")
    func everyLineIsCorrect() throws {
        // Setup
        let lines = try Self.allCheckableLines()
        #expect(lines.count > 40, "expected to check every line; found only \(lines.count)")

        for (place, line, verify, answer) in lines {
            let solutions = try (verify.solutions ?? []).map { ["x": try MathEvaluator.evaluateComplex($0)] }
            for values in solutions {
                // Execute
                let correct = try MathEvaluator.holds(line, complex: values, tolerance: 1e-6)

                // Test
                #expect(correct, "\(place): '\(line)' is wrong for \(values)")
            }
            for values in verify.cases {
                // Execute
                let correct: Bool
                let functions = verify.functions ?? [:]
                if line.contains(where: MathEvaluator.inequalitySigns.subtracting(["≈"]).contains) {
                    let expected = try !line.contains(where: \.isLetter)
                        || MathEvaluator.holds(#require(answer, "\(place) has no answer"), values)
                    correct = try MathEvaluator.holds(line, values) == expected
                } else if line.contains(where: { "=≈".contains($0) }) {
                    correct = try MathEvaluator.holds(line, values, functions: functions, tolerance: 1e-6)
                } else {
                    let reference = try #require(verify.reference, "\(place): '\(line)' needs a reference")
                    let numbers = values.mapValues { MathEvaluator.Complex($0) }
                    let lhs = try MathEvaluator.evaluateComplex(line, numbers)
                    let rhs = try MathEvaluator.evaluateComplex(reference, numbers)
                    correct = (lhs - rhs).size < 1e-9
                }

                // Test
                #expect(correct, "\(place): '\(line)' is wrong for \(values)")
            }
        }

        // Teardown: nothing to clean up
    }

    @Test("Equation answers are the only solution")
    func answersAreUnique() throws {
        // Setup: linear-equation problems state x = n; the original equation must
        // fail for nearby wrong values (so a mistake can't pass by coincidence).
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["linear-equations"])

        for segment in lesson.segments where segment.kind != .rule {
            let first = try #require(segment.steps.first?.beats.first?.write?.checkableMath)
            let x = try #require(segment.verify?.cases.first?["x"])

            // Execute
            let rightHolds = try MathEvaluator.holds(first, ["x": x])
            let wrongHolds = try [x - 1, x + 1, x + 0.5].map { try MathEvaluator.holds(first, ["x": $0]) }

            // Test
            #expect(rightHolds, "\(segment.id)")
            #expect(!wrongHolds.contains(true), "\(segment.id)")
        }

        // Teardown: nothing to clean up
    }

    @Test("Factoring answers multiply back to the original")
    func factorsExpandCorrectly() throws {
        // Setup
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["factoring-quadratics"])

        for segment in lesson.segments where segment.kind != .rule {
            let reference = try #require(segment.verify?.reference)
            let answer = try #require(segment.steps.flatMap(\.beats).compactMap { beat -> String? in
                if case .answer(let a) = beat.write { a } else { nil }
            }.last)

            // Execute: a quadratic is fixed by 3 points, so agreeing at 5 points proves equality.
            let differences = try [-2.0, -1, 0, 1, 3].map {
                try MathEvaluator.evaluate(answer, ["x": $0]) - MathEvaluator.evaluate(reference, ["x": $0])
            }

            // Test
            #expect(differences.allSatisfy { abs($0) < 1e-9 }, "\(segment.id): \(answer) ≠ \(reference)")
        }

        // Teardown: nothing to clean up
    }

    @Test("Slope answers match rise over run of the plotted points")
    func slopeAnswersMatchPoints() throws {
        // Setup
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["slope"])

        for segment in lesson.segments where segment.kind != .rule {
            let beats = segment.steps.flatMap(\.beats)
            let graph = try #require(beats.compactMap { beat -> GraphSpec? in
                if case .graph(let g) = beat.write { g } else { nil }
            }.first)
            let answer = try #require(beats.compactMap { beat -> String? in
                if case .answer(let a) = beat.write { a } else { nil }
            }.last)

            // Execute
            let stated = try MathEvaluator.evaluate(String(answer.split(separator: "=")[1]))
            let computed = try #require(graph.slope)

            // Test
            #expect(abs(stated - computed) < 1e-9, "\(segment.id): says \(stated), points give \(computed)")
        }

        // Teardown: nothing to clean up
    }

    @Test("Inequality answers contain exactly the numbers that work")
    func inequalityAnswersAreExact() throws {
        // Setup
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["inequalities"])
        let numbers = stride(from: -20.0, through: 20, by: 0.5)

        for segment in lesson.segments where segment.kind != .rule {
            let problem = try #require(segment.beatMath.first)
            let answer = try #require(segment.answer)

            // Execute
            let works = try numbers.filter { try MathEvaluator.holds(problem, ["x": $0]) }
            let promised = try numbers.filter { try MathEvaluator.holds(answer, ["x": $0]) }
            let tried = try #require(segment.verify).cases.compactMap { $0["x"] }

            // Test
            #expect(works == promised, "\(segment.id): \(problem) and \(answer) disagree")
            #expect(tried.contains(where: works.contains) && !tried.allSatisfy(works.contains),
                    "\(segment.id): verify needs numbers that work and numbers that don't")
        }

        // Teardown: nothing to clean up
    }

    @Test("Each system has its answer as the only solution")
    func systemAnswersAreUnique() throws {
        // Setup
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["systems"])

        for segment in lesson.segments where segment.kind != .rule {
            let system = segment.beatMath.filter { $0.contains("x") && $0.contains("y") }.prefix(2)
            let answer = try #require(segment.answer)

            // Execute: two straight lines cross once, so any other pair must fail
            var solutions: [[String: Double]] = []
            for x in -12...12 {
                for y in -12...12 {
                    let pair = ["x": Double(x), "y": Double(y)]
                    if try system.allSatisfy({ try MathEvaluator.holds($0, pair) }) { solutions.append(pair) }
                }
            }

            // Test
            #expect(system.count == 2, "\(segment.id)")
            #expect(solutions == segment.verify?.cases, "\(segment.id)")
            #expect(try solutions.allSatisfy { try MathEvaluator.holds(answer, $0) }, "\(segment.id)")
        }

        // Teardown: nothing to clean up
    }

    @Test("The quadratic formula lesson finds both solutions, and only those")
    func quadraticAnswersAreExact() throws {
        // Setup
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["quadratic-formula"])

        for segment in lesson.segments where segment.kind != .rule {
            let problem = try #require(segment.beatMath.first)
            let answer = try #require(segment.answer)
            let solutions = try #require(segment.verify).cases.compactMap { $0["x"] }

            // Execute: a quadratic has at most two solutions, so two that fit are all of them
            let fits = try solutions.map { try MathEvaluator.holds(problem, ["x": $0]) }
            let promised = try solutions.map { try MathEvaluator.holds(answer, ["x": $0]) }
            let others = try [-7.5, -3, 0, 0.5, 2, 3, 9].map { try MathEvaluator.holds(answer, ["x": $0]) }

            // Test
            #expect(Set(solutions).count == 2, "\(segment.id)")
            #expect(fits == [true, true], "\(segment.id): \(problem)")
            #expect(promised == [true, true], "\(segment.id): \(answer)")
            #expect(!others.contains(true), "\(segment.id): \(answer)")
        }

        // Teardown: nothing to clean up
    }

    @Test("The complex numbers lesson finds both solutions, and only those")
    func complexAnswersAreExact() throws {
        // Setup
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["complex-numbers"])
        let equations = lesson.segments.filter { $0.verify?.solutions != nil }

        for segment in equations {
            let problem = try #require(segment.beatMath.first)
            let answer = try #require(segment.answer)
            let solutions = try #require(segment.verify?.solutions).map { try MathEvaluator.evaluateComplex($0) }

            // Execute
            let fits = try solutions.map { try MathEvaluator.holds(problem, complex: ["x": $0]) }
            let promised = try solutions.map { try MathEvaluator.holds(answer, complex: ["x": $0]) }
            let others = try ["0", "3", "−3", "i", "2", "3 + 2i", "−2 + 3i"].map {
                try MathEvaluator.holds(answer, complex: ["x": MathEvaluator.evaluateComplex($0)])
            }

            // Test
            #expect(solutions.count == 2 && solutions[0] != solutions[1], "\(segment.id)")
            #expect(fits == [true, true], "\(segment.id): \(problem)")
            #expect(promised == [true, true], "\(segment.id): \(answer)")
            #expect(!others.contains(true), "\(segment.id): \(answer)")
        }
        #expect(equations.count == 2)

        // Teardown: nothing to clean up
    }

    @Test("The log equation has its answer as the only solution")
    func logAnswerIsUnique() throws {
        // Setup
        let library = try Fixtures.library()
        let lesson = try #require(library.lessons["logarithms"])
        let segment = try #require(lesson.segments.last)
        let problem = try #require(segment.beatMath.first)

        // Execute: a number that a log can't take doesn't count as a solution
        let solutions = stride(from: -12.0, through: 40, by: 0.5).filter {
            (try? MathEvaluator.holds(problem, ["x": $0])) == true
        }

        // Test
        #expect(solutions == segment.verify?.cases.compactMap { $0["x"] })
        #expect(try solutions.allSatisfy { try MathEvaluator.holds(#require(segment.answer), ["x": $0]) })

        // Teardown: nothing to clean up
    }

    // MARK: The checker checks itself

    @Test("The checker reads powers, logs and complex numbers", arguments: [
        ("2⁻³ = {1}/{8}", true), ("2⁻³ = −8", false), ("2⁰ = 1", true), ("2⁰ = 0", false),
        ("27²ᐟ³ = (∛27)² = 9", true), ("27⁻²ᐟ³ = {1}/{9}", true), ("27²ᐟ³ = 18", false), ("5² · 5³ = 5⁵", true), ("5² · 5³ = 5⁶", false),
        ("log₂ 32 = 5", true), ("log₂ 32 = 16", false), ("log 1000 = 3", true), ("log₂(4 · 8) = log₂ 4 + log₂ 8", true),
        ("log 2⁵ = 5 · log 2", true), ("log₂ 50 = {log 50}/{log 2}", true), ("log₂ 50 = log 25", false),
        ("i² = −1", true), ("i² = 1", false), ("√(−9) = 3i", true), ("√{−9} = −3", false),
        ("(2 + 3i)(4 − i) = 11 + 10i", true), ("(2 + 3i)(4 − i) = 8 − 3i", false), ("−2² = −4", true),
    ])
    func evaluatorReadsRestOfAlgebra2(line: String, expected: Bool) throws {
        // Setup: arguments above

        // Execute
        let holds = try MathEvaluator.holds(line)

        // Test
        #expect(holds == expected)
        #expect(throws: MathEvaluator.Failure.self) { try MathEvaluator.holds("log₃(3 − 6) = 1") }
        #expect(throws: MathEvaluator.Failure.self) { try MathEvaluator.holds("2i < 3") }

        // Teardown: nothing to clean up
    }

    @Test("The checker reads angles, sides and π", arguments: [
        ("∠A + ∠B + ∠C = 180°", true), ("∠A = ∠B", false), ("∠ABC = 60°", true), ("∠1 = 70°", true), ("AB² + BC² = AC²", true), ("AB + BC = AC", false),
        ("2π · 5 = 10π", true), ("π · 5² = 10π", false), ("10π ≈ 31.4", true), ("10π ≈ 31", true), ("10π ≈ 31.5", false), ("10π ≈ 32", false),
        ("{60°}/{360°} = {1}/{6}", true), ("x + 110° = 180°", true), ("2AB = 6", true),
    ])
    func evaluatorReadsGeometry(line: String, expected: Bool) throws {
        // Setup
        let values: [String: Double] = ["∠A": 50, "∠B": 60, "∠C": 70, "∠ABC": 60, "∠1": 70, "AB": 3, "BC": 4, "AC": 5, "x": 70]

        // Execute
        let holds = try MathEvaluator.holds(line, values)

        // Test
        #expect(holds == expected)

        // Teardown: nothing to clean up
    }

    @Test("The checker reads roots, ±, \"or\" and functions", arguments: [
        ("√49 = 7", 0.0, true), ("√8 = √{4 · 2} = 2√2", 0, true), ("√8 = 4", 0, false),
        ("x = {−3 ± √49}/{4}", 1, true), ("x = {−3 ± √49}/{4}", -2.5, true), ("x = {−3 ± √49}/{4}", 2, false),
        ("x + 3 = ±2", -5, true), ("x + 3 = ±2", 0, false),
        ("x = 1 or x = −{5}/{2}", 1, true), ("x = 1 or x = −{5}/{2}", 3, false),
        ("f(4) = 2(4) + 3 = 11", 0, true), ("f(4) = 12", 0, false),
        ("f(g(2)) = f(5) = 13", 0, true), ("g(f(2)) = 13", 0, false), ("f(x) = 2x + 3", 6, true),
    ])
    func evaluatorReadsAlgebra2(line: String, x: Double, expected: Bool) throws {
        // Setup
        let functions = ["f": "2x + 3", "g": "x² + 1"]

        // Execute
        let holds = try MathEvaluator.holds(line, ["x": x], functions: functions)

        // Test
        #expect(holds == expected)
        #expect(throws: MathEvaluator.Failure.self) { try MathEvaluator.evaluate("√(1 − 5)") }

        // Teardown: nothing to clean up
    }

    @Test("The checker reads inequalities and pairs of answers", arguments: [
        ("x < 3", 3.0, false), ("x ≤ 3", 3, true), ("x > 3", 4, true), ("x ≥ 3", 2, false),
        ("−1 ≤ 2x + 3 < 9", -2, true), ("−1 ≤ 2x + 3 < 9", 3, false),
        ("x = 2, 2x = 4", 2, true), ("x = 2, 2x = 5", 2, false),
    ])
    func evaluatorReadsInequalities(line: String, x: Double, expected: Bool) throws {
        // Setup: arguments above

        // Execute
        let holds = try MathEvaluator.holds(line, ["x": x])

        // Test
        #expect(holds == expected)

        // Teardown: nothing to clean up
    }

    @Test("The evaluator reads board notation correctly", arguments: [
        ("2x + 3", ["x": 4.0], 11.0),
        ("{2x}/{2}", ["x": 4.0], 4.0),
        ("3(x − 4)", ["x": 9.0], 15.0),
        ("(x + 2)(x + 3)", ["x": 1.0], 12.0),
        ("2x² + 7x + 3", ["x": 2.0], 25.0),
        ("−x²", ["x": 3.0], -9.0),
        ("−{2}/{3}x + 4", ["x": 6.0], 0.0),
        ("4 − (−2)", [:], 6.0),
        ("−4 · 3", [:], -12.0),
        ("2x(x + 3) + 1(x + 3)", ["x": 1.0], 12.0),
    ])
    func evaluatorReadsNotation(expression: String, values: [String: Double], expected: Double) throws {
        // Setup: arguments above

        // Execute
        let value = try MathEvaluator.evaluate(expression, values)

        // Test
        #expect(abs(value - expected) < 1e-12)

        // Teardown: nothing to clean up
    }

    @Test("The checker catches a wrong step")
    func checkerCatchesMistakes() throws {
        // Setup
        let wrongStep = "2x = 9"          // should be 2x = 8 when x = 4
        let wrongFactor = "(x + 2)(x + 4)" // should be (x + 2)(x + 3)

        // Execute
        let stepHolds = try MathEvaluator.holds(wrongStep, ["x": 4])
        let factorMatches = try MathEvaluator.evaluate(wrongFactor, ["x": 1]) == MathEvaluator.evaluate("x² + 5x + 6", ["x": 1])

        // Test
        #expect(!stepHolds)
        #expect(!factorMatches)
        #expect(throws: MathEvaluator.Failure.self) { try MathEvaluator.evaluate("rise = 4") }

        // Teardown: nothing to clean up
    }
}

private extension Segment {
    /// Every `math` and `answer` line, in the order they are written.
    var beatMath: [String] { steps.flatMap(\.beats).compactMap { $0.write?.checkableMath } }

    /// The final answer, as written on the board.
    var answer: String? {
        steps.flatMap(\.beats).compactMap { if case .answer(let a) = $0.write { a } else { nil } }.last
    }
}
