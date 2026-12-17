import Foundation

/// How fast the tutor talks and writes.
enum PlaybackSpeed: Double, CaseIterable, Identifiable, Codable, Sendable {
    case slow = 0.75
    case normal = 1.0
    case fast = 1.25
    case faster = 1.5

    var id: Double { rawValue }
    var label: String {
        switch self {
        case .slow: "0.75×"
        case .normal: "1×"
        case .fast: "1.25×"
        case .faster: "1.5×"
        }
    }
}

/// What a narrator reports back while it speaks.
///
/// Every `speak` call carries a `token`. Events echo it back, so the player can
/// ignore late events from speech it has already cancelled (after a replay, say).
enum NarrationEvent: Equatable, Sendable {
    /// `fraction` runs from 0 to 1 through the text being spoken.
    case progress(token: Int, fraction: Double)
    case finished(token: Int)
}

/// Something that "speaks" a line of narration and reports its progress.
///
/// The app has two: `SpeechNarrator` (a real voice) and `SilentNarrator` (used
/// when muted: it just keeps time). Tests use a fake one they control by hand.
/// This is what keeps `LessonPlayer` free of any audio code.
@MainActor
protocol Narrator: AnyObject {
    /// Set by the player. Narrators call it on the main actor.
    var onEvent: (@MainActor (NarrationEvent) -> Void)? { get set }

    /// Start speaking `text`, replacing anything already being spoken.
    func speak(_ text: String, speed: PlaybackSpeed, token: Int)
    func pause()
    func resume()
    /// Stop immediately. No `finished` event is sent for the stopped text.
    func stop()
}
