import Foundation
import Testing
@testable import Chalkwise

// SETT: Setup · Execute · Test · Teardown.
// These tests read nothing but bundled data, so Teardown has nothing to undo.

@Suite("Lesson data")
struct LessonDataTests {

    @Test("The curriculum lists the nine classes in order")
    func curriculumOrder() throws {
        // Setup
        let expected = ["Algebra", "Algebra 2", "Geometry", "Precalculus", "Calculus 1",
                        "Calculus 2", "Linear Algebra", "Calculus 3", "Differential Equations"]

        // Execute
        let library = try Fixtures.library()

        // Test
        #expect(library.curriculum.courses.map(\.title) == expected)

        // Teardown: nothing to clean up
    }

    @Test("Algebra, Algebra 2 and Geometry are available; every other class is coming soon")
    func availableCourses() throws {
        // Setup
        let library = try Fixtures.library()

        // Execute
        let available = library.curriculum.courses.filter(\.isAvailable).map(\.id)

        // Test
        #expect(available == ["algebra", "algebra-2", "geometry"])

        // Teardown: nothing to clean up
    }

    @Test("Every Algebra concept has a lesson")
    func algebraLessonsExist() throws {
        // Setup
        let library = try Fixtures.library()
        let algebra = try #require(library.curriculum.course(id: "algebra"))

        // Execute
        let built = algebra.concepts.filter(\.isAvailable)
        let lessons = built.compactMap { library.lesson(for: $0) }

        // Test
        #expect(built.map(\.id) == ["linear-equations", "slope", "factoring-quadratics", "inequalities", "systems"])
        #expect(built.count == algebra.concepts.count, "nothing in Algebra is coming soon")
        #expect(lessons.count == built.count)

        // Teardown: nothing to clean up
    }

    @Test("Every Algebra 2 concept has a lesson")
    func algebra2LessonsExist() throws {
        // Setup
        let library = try Fixtures.library()
        let course = try #require(library.curriculum.course(id: "algebra-2"))

        // Execute
        let built = course.concepts.filter(\.isAvailable)

        // Test
        #expect(built.map(\.id) == ["functions", "quadratic-formula", "complex-numbers", "exponents", "logarithms"])
        #expect(built.compactMap { library.lesson(for: $0) }.count == built.count)
        #expect(built.count == course.concepts.count, "nothing in Algebra 2 is coming soon")

        // Teardown: nothing to clean up
    }

    @Test("Every Geometry concept has a lesson")
    func geometryLessonsExist() throws {
        // Setup
        let library = try Fixtures.library()
        let course = try #require(library.curriculum.course(id: "geometry"))

        // Execute
        let built = course.concepts.filter(\.isAvailable)

        // Test
        #expect(built.map(\.id) == ["angles", "congruent-triangles", "similar-triangles", "pythagorean-theorem", "circles"])
        #expect(built.compactMap { library.lesson(for: $0) }.count == built.count)
        #expect(built.count == course.concepts.count, "nothing in Geometry is coming soon")

        // Teardown: nothing to clean up
    }

    @Test("Every lesson file is used by the curriculum")
    func noOrphanLessons() throws {
        // Setup
        let library = try Fixtures.library()

        // Execute
        let referenced = Set(library.curriculum.courses.flatMap(\.concepts).compactMap(\.lesson))

        // Test
        #expect(referenced == Set(library.lessons.keys))

        // Teardown: nothing to clean up
    }

    @Test("Every lesson passes the structural rules")
    func lessonsAreValid() throws {
        // Setup
        let library = try Fixtures.library()

        // Execute
        let problems = library.lessons.values.flatMap { $0.validationProblems() }

        // Test
        #expect(problems.isEmpty, "\(problems.joined(separator: "\n"))")

        // Teardown: nothing to clean up
    }

    @Test("Each lesson has one basic problem, the rule, then two harder problems")
    func lessonShape() throws {
        // Setup
        let library = try Fixtures.library()

        for lesson in library.lessons.values {
            // Execute
            let kinds = lesson.segments.map(\.kind)

            // Test
            #expect(kinds == [.basic, .rule, .challenge, .challenge], "\(lesson.id)")
        }

        // Teardown: nothing to clean up
    }

    @Test("Validation catches a lesson that pauses before anything is shown")
    func validationCatchesEarlyPause() {
        // Setup
        let bad = Lesson(id: "bad", title: "Bad", summary: "", segments: [
            Segment(id: "basic", kind: .basic, title: "B", verify: Verification(cases: [], reference: nil),
                    steps: [Step(pauseBefore: true, beats: [Beat(say: "Hi", write: .answer("1 = 1"))])]),
            Segment(id: "rule", kind: .rule, title: "R", verify: nil,
                    steps: [Step(beats: [Beat(say: "Rule")])]),
        ])

        // Execute
        let problems = bad.validationProblems()

        // Test
        #expect(problems.contains { $0.contains("first step can't pause") })

        // Teardown: nothing to clean up
    }

    @Test("Board items decode from each JSON shape")
    func boardItemDecoding() throws {
        // Setup
        let json = """
        [ {"math": "2x = 8"}, {"math": "6 − 2 = 4", "label": "rise"}, {"answer": "x = 4"},
          {"note": "n"}, {"text": "t"}, {"rule": "r"},
          {"graph": {"xRange": [0, 4], "yRange": [0, 4], "points": [{"x": 1, "y": 1}, {"x": 3, "y": 2}],
                     "drawLine": true, "showRiseRun": false}} ]
        """

        // Execute
        let items = try JSONDecoder().decode([BoardItem].self, from: Data(json.utf8))

        // Test
        #expect(items[0] == .math("2x = 8", label: nil))
        #expect(items[1] == .math("6 − 2 = 4", label: "rise"))
        #expect(items[2] == .answer("x = 4"))
        #expect(items[3] == .note("n"))
        #expect(items[4] == .text("t"))
        #expect(items[5] == .rule("r"))
        if case .graph(let g) = items[6] { #expect(g.slope == 0.5) } else { Issue.record("not a graph") }

        // Teardown: nothing to clean up
    }

    @Test("Fraction markup splits into text and stacked fractions")
    func fractionMarkup() {
        // Setup
        let source = "m = −{2}/{3}x + 4"

        // Execute
        let pieces = MathMarkup.parse(source)

        // Test
        #expect(pieces == [.text("m = −"), .fraction(numerator: "2", denominator: "3"), .text("x + 4")])
        #expect(MathMarkup.parse("{a}") == [.text("{a}")])   // a lone group is not a fraction

        // Teardown: nothing to clean up
    }

    @Test("Roots are shown and spoken, also inside a fraction")
    func rootMarkup() {
        // Setup
        let formula = "x = {−b ± √{b² − 4ac}}/{2a}"

        // Execute
        let pieces = MathMarkup.parse(formula)
        let spoken = Pronunciation.spoken(formula)

        // Test
        #expect(pieces == [.text("x = "), .fraction(numerator: "−b ± √(b² − 4ac)", denominator: "2a")])
        #expect(spoken == "x equals negative b plus or minus the square root of b squared minus 4 a c over 2 a")
        #expect(Pronunciation.spoken("√8 = 2√2") == "the square root of 8 equals 2 times the square root of 2")

        // Teardown: nothing to clean up
    }

    @Test("Functions are spoken from the inside out")
    func functionPronunciation() {
        // Setup
        let line = "f(g(2)) = f(5)"

        // Execute
        let spoken = Pronunciation.spoken(line)

        // Test
        #expect(spoken == "f of g of 2 equals f of 5")

        // Teardown: nothing to clean up
    }

    @Test("Exponents, logs, cube roots and geometry are spoken in words", arguments: [
        ("log₂ 32 = 5", "log base 2 of 32 equals 5"), ("log₃(x − 6)", "log base 3 of x minus 6"),
        ("{log 50}/{log 2}", "log of 50 over log of 2"), ("the log of 50", "the log of 50"),
        ("2⁻³", "2 to the power of negative 3"), ("x² · x⁵", "x squared times x to the power of 5"),
        ("∛27 = 3", "the cube root of 27 equals 3"), ("xᵐ⁺ⁿ", "x to the power of m plus n"),
        ("27²ᐟ³", "27 to the power of 2 over 3"),
        ("∠A = 60°", "angle A equals 60 degrees"), ("2πr", "2 pi r"), ("πr² = 25π", "pi r squared equals 25 pi"),
        ("△ABC ≅ △DEF", "triangle A B C is congruent to triangle D E F"), ("AB ∥ CD", "A B is parallel to C D"), ("10π ≈ 31.4", "10 pi is about 31.4"),
    ])
    func smallCharacterPronunciation(line: String, words: String) {
        // Setup: arguments above

        // Execute
        let spoken = Pronunciation.spoken(line)

        // Test
        #expect(spoken == words)

        // Teardown: nothing to clean up
    }

    @Test("Narration is rewritten so the voice reads math naturally")
    func pronunciation() {
        // Setup
        let subtitle = "So 2x² − 3 = {4}/{2}, and −5 is 2nd. Now x < 3 and x ≥ −2."

        // Execute
        let spoken = Pronunciation.spoken(subtitle)

        // Test
        #expect(spoken == "So 2 x squared minus 3 equals 4 over 2, and negative 5 is 2nd. Now x is less than 3 and x is greater than or equal to negative 2.")

        // Teardown: nothing to clean up
    }

    @Test("Graph slopes on the board match the lesson answers")
    func graphSlopes() throws {
        // Setup
        let library = try Fixtures.library()
        let slope = try #require(library.lessons["slope"])

        // Execute
        let graphs = slope.segments.flatMap { $0.steps.flatMap(\.beats) }.compactMap { beat -> GraphSpec? in
            if case .graph(let g) = beat.write { g } else { nil }
        }

        // Test
        #expect(graphs.compactMap(\.slope) == [2, -0.5, -2.0 / 3.0])

        // Teardown: nothing to clean up
    }
}
