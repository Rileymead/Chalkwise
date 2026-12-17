import Foundation
@testable import Chalkwise

/// A narrator the test drives by hand: it records what it was asked to say,
/// and the test decides when speech progresses or finishes.
@MainActor
final class FakeNarrator: Narrator {
    var onEvent: (@MainActor (NarrationEvent) -> Void)?

    private(set) var spoken: [(text: String, speed: PlaybackSpeed, token: Int)] = []
    private(set) var pauseCount = 0
    private(set) var resumeCount = 0
    private(set) var stopCount = 0

    var lastText: String? { spoken.last?.text }
    var lastToken: Int? { spoken.last?.token }

    func speak(_ text: String, speed: PlaybackSpeed, token: Int) { spoken.append((text, speed, token)) }
    func pause() { pauseCount += 1 }
    func resume() { resumeCount += 1 }
    func stop() { stopCount += 1 }

    /// Pretends the voice got `fraction` of the way through the last sentence.
    func progress(_ fraction: Double) {
        guard let token = lastToken else { return }
        onEvent?(.progress(token: token, fraction: fraction))
    }

    /// Pretends the voice finished the last sentence.
    func finish() {
        guard let token = lastToken else { return }
        onEvent?(.finished(token: token))
    }
}

/// Small, hand-built lessons, so playback tests don't depend on real lesson content.
enum Fixtures {
    static func beat(_ say: String, _ write: BoardItem? = nil) -> Beat {
        Beat(say: say, write: write)
    }

    /// basic: 2 steps (the second pauses first). rule: 1 step. challenge: 1 step.
    static let tinyLesson = Lesson(
        id: "tiny",
        title: "Tiny",
        summary: "A lesson for tests",
        segments: [
            Segment(id: "basic", kind: .basic, title: "Basic",
                    verify: Verification(cases: [["x": 1]], reference: nil),
                    steps: [
                        Step(beats: [beat("Intro one", .math("x + 1 = 2", label: nil)),
                                     beat("Intro two (talk only)")]),
                        Step(pauseBefore: true, beats: [beat("Solve it", .answer("x = 1"))]),
                    ]),
            Segment(id: "rule", kind: .rule, title: "Rule", verify: nil,
                    steps: [Step(beats: [beat("The rule", .rule("Balance"))])]),
            Segment(id: "hard", kind: .challenge, title: "Hard",
                    verify: Verification(cases: [["x": 2]], reference: nil),
                    steps: [
                        Step(beats: [beat("Hard intro", .math("x + 1 = 3", label: nil))]),
                        Step(pauseBefore: true, prompt: "Custom question?",
                             beats: [beat("Hard answer", .answer("x = 2"))]),
                    ]),
        ])

    @MainActor
    static func makePlayer(lesson: Lesson = tinyLesson, muted: Bool = false)
        -> (player: LessonPlayer, voice: FakeNarrator, silent: FakeNarrator) {
        let voice = FakeNarrator()
        let silent = FakeNarrator()
        let player = LessonPlayer(lesson: lesson, voice: voice, silent: silent, muted: muted)
        return (player, voice, silent)
    }

    static func library() throws -> LessonLibrary {
        try LessonLibrary.bundled()
    }
}
