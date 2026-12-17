import Foundation

/// The narrator used when the voice is muted.
///
/// It says nothing, but it keeps time as if it were speaking (about 2.6 words a
/// second at 1×), so the board is still written line by line at a readable
/// pace while the learner follows the subtitles.
@MainActor
final class SilentNarrator: Narrator {
    var onEvent: (@MainActor (NarrationEvent) -> Void)?

    private var timer: Timer?
    private var token = 0
    private var duration: TimeInterval = 1
    private var elapsed: TimeInterval = 0
    private var isPaused = false
    private static let tick: TimeInterval = 1.0 / 30.0

    /// How long `text` would take to say aloud at `speed`.
    nonisolated static func duration(for text: String, speed: PlaybackSpeed) -> TimeInterval {
        let words = text.split(whereSeparator: \.isWhitespace).count
        let wordsPerSecond = 2.6 * speed.rawValue
        return max(1.2, Double(words) / wordsPerSecond + 0.4)
    }

    func speak(_ text: String, speed: PlaybackSpeed, token: Int) {
        stop()
        self.token = token
        duration = Self.duration(for: text, speed: speed)
        elapsed = 0
        isPaused = false
        let timer = Timer(timeInterval: Self.tick, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.advance() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    func pause() { isPaused = true }
    func resume() { isPaused = false }

    func stop() {
        timer?.invalidate()
        timer = nil
    }

    private func advance() {
        guard !isPaused else { return }
        elapsed += Self.tick
        if elapsed >= duration {
            let finishedToken = token
            stop()
            onEvent?(.progress(token: finishedToken, fraction: 1))
            onEvent?(.finished(token: finishedToken))
        } else {
            onEvent?(.progress(token: token, fraction: elapsed / duration))
        }
    }
}
