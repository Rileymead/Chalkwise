import Foundation

// MARK: - How a lesson is shaped
//
//  Lesson            one concept, e.g. "Linear equations"
//   └─ Segment       basic problem → rule → optional harder problems
//       └─ Step      a chunk of reasoning; may pause first to ask "What comes next?"
//           └─ Beat  one sentence of narration + (optionally) one thing written on the board
//
// Lessons live as JSON files in Content/Lessons. Everything here is plain
// Codable data, so adding a lesson never needs new screen code.

/// One concept's complete lesson.
struct Lesson: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let summary: String
    let segments: [Segment]

    /// The segment the player starts with.
    var basic: Segment? { segments.first { $0.kind == .basic } }
    var rule: Segment? { segments.first { $0.kind == .rule } }
    var challenges: [Segment] { segments.filter { $0.kind == .challenge } }
}

/// A section of a lesson. Each segment starts on a clean board.
struct Segment: Codable, Identifiable, Hashable, Sendable {
    enum Kind: String, Codable, Sendable {
        /// The simplest version of the problem.
        case basic
        /// The general rule that the basic problem demonstrated.
        case rule
        /// An optional, harder problem.
        case challenge
    }

    let id: String
    let kind: Kind
    let title: String
    /// Known values used by the tests to machine-check every math line.
    /// `nil` for segments with no specific numbers (like the rule).
    let verify: Verification?
    let steps: [Step]
}

/// A chunk of reasoning. Major steps pause first and ask the learner to think.
struct Step: Codable, Hashable, Sendable {
    static let defaultPrompt = "What do you think comes next?"

    /// When `true`, playback stops before this step, asks `prompt`, and waits for a tap.
    let pauseBefore: Bool
    /// The question asked at the pause. Falls back to `defaultPrompt`.
    let prompt: String?
    let beats: [Beat]

    var resolvedPrompt: String { prompt ?? Self.defaultPrompt }

    init(pauseBefore: Bool = false, prompt: String? = nil, beats: [Beat]) {
        self.pauseBefore = pauseBefore
        self.prompt = prompt
        self.beats = beats
    }

    // `pauseBefore` is optional in JSON and defaults to false.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        pauseBefore = try c.decodeIfPresent(Bool.self, forKey: .pauseBefore) ?? false
        prompt = try c.decodeIfPresent(String.self, forKey: .prompt)
        beats = try c.decode([Beat].self, forKey: .beats)
    }
}

/// One sentence of narration, and what gets written on the board while it is spoken.
struct Beat: Codable, Hashable, Sendable {
    /// Shown as the subtitle, and spoken aloud.
    let say: String
    /// Optional override for the voice when the subtitle would be misread
    /// (the app already turns "2x" into "2 x", "x²" into "x squared", and so on).
    let speech: String?
    /// Written on the board in sync with `say`. `nil` means talk only.
    let write: BoardItem?

    init(say: String, speech: String? = nil, write: BoardItem? = nil) {
        self.say = say
        self.speech = speech
        self.write = write
    }

    /// The exact text handed to the speech synthesizer.
    var spokenText: String { speech ?? Pronunciation.spoken(say) }
}

/// Values that make every math line of a problem true. Used only by tests.
///
/// - `cases`: variable assignments. Every equation line (with "=") must hold in every case.
/// - `reference`: for "rewrite this expression" problems (factoring), every bare
///   expression line must equal `reference` in every case.
/// - `functions`: what each function on the board does to x, such as `"f": "2x + 3"`,
///   so that lines like "f(4) = 11" can be worked out.
struct Verification: Codable, Hashable, Sendable {
    let cases: [[String: Double]]
    let reference: String?
    var functions: [String: String]? = nil
    /// More values of x, written as on the board: "3i". For numbers that a decimal can't hold.
    var solutions: [String]? = nil
}
