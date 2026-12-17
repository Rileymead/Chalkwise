import Testing
@testable import Chalkwise

// SETT: Setup · Execute · Test · Teardown.
//
// These tests check the math itself, exactly as it is written on the board.
// For every problem segment, each `math`/`answer` line is evaluated using the
// segment's `verify` values:
//   • a line with "=" must balance (every side of a chain equal) in every case;
//   • a line without "=" must equal the segment's `reference` expression.
// A typo such as "2x = 9" or "(x + 2)(x + 4)" fails here, before a learner sees it.

@Suite("Math correctness")
struct MathCheckTests {

    /// Every checkable line in every problem segment, labelled for readable failures.
    static func allCheckableLines() throws -> [(where: String, line: String, verify: Verification)] {
        let library = try Fixtures.library()
        var lines: [(String, String, Verification)] = []
        for lesson in library.lessons.values.sorted(by: { $0.id < $1.id }) {
            for segment in lesson.segments {
                guard let verify = segment.verify else { continue }
                for (s, step) in segment.steps.enumerated() {
                    for beat in step.beats {
                        if let math = beat.write?.checkableMath {
                            lines.append(("\(lesson.id)/\(segment.id)/step \(s)", math, verify))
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

        for (place, line, verify) in lines {
            for values in verify.cases {
                // Execute
                let correct: Bool
                if line.contains("=") {
                    correct = try MathEvaluator.holds(line, values, tolerance: 1e-6)
                } else {
                    let reference = try #require(verify.reference, "\(place): '\(line)' needs a reference")
                    let lhs = try MathEvaluator.evaluate(line, values)
                    let rhs = try MathEvaluator.evaluate(reference, values)
                    correct = abs(lhs - rhs) < 1e-9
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

    // MARK: The checker checks itself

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
