#if canImport(AVFoundation)
import AVFoundation

/// The tutor's voice, built on `AVSpeechSynthesizer`. Works fully offline.
///
/// The important part for syncing the board: AVSpeechSynthesizer tells its
/// delegate which range of the text it is about to say (`willSpeakRange…`).
/// We turn that into a 0…1 fraction and report it as `.progress`, and the
/// player uses it to reveal the board line at the same pace as the voice.
@MainActor
final class SpeechNarrator: NSObject, Narrator {
    var onEvent: (@MainActor (NarrationEvent) -> Void)?

    private let synthesizer = AVSpeechSynthesizer()
    /// Which player token each queued utterance belongs to.
    private var tokens: [ObjectIdentifier: Int] = [:]
    private let voice = SpeechNarrator.bestEnglishVoice()

    override init() {
        super.init()
        synthesizer.delegate = self
        Self.configureAudioSession()
    }

    func speak(_ text: String, speed: PlaybackSpeed, token: Int) {
        stop()
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice
        utterance.rate = Self.rate(for: speed)
        utterance.pitchMultiplier = 1.0
        // A short breath after each sentence makes the pacing feel patient.
        utterance.postUtteranceDelay = 0.25
        tokens[ObjectIdentifier(utterance)] = token
        synthesizer.speak(utterance)
    }

    func pause() { synthesizer.pauseSpeaking(at: .word) }
    func resume() { synthesizer.continueSpeaking() }

    func stop() {
        tokens.removeAll()
        if synthesizer.isSpeaking || synthesizer.isPaused {
            synthesizer.stopSpeaking(at: .immediate)
        }
    }

    // MARK: - Configuration

    /// Maps our speed setting to AVSpeechUtterance's rate scale (0…1, where 0.5 is
    /// the system default). The tutor's normal pace is slightly slower than the
    /// default, to sound patient.
    nonisolated static func rate(for speed: PlaybackSpeed) -> Float {
        let normal: Float = 0.47
        let rate = normal + Float(speed.rawValue - 1.0) * 0.2
        return min(max(rate, AVSpeechUtteranceMinimumSpeechRate), AVSpeechUtteranceMaximumSpeechRate)
    }

    /// Prefers the best-quality US English voice installed on the device
    /// (premium, then enhanced, then default). All of these work offline.
    nonisolated private static func bestEnglishVoice() -> AVSpeechSynthesisVoice? {
        let english = AVSpeechSynthesisVoice.speechVoices().filter {
            $0.language == "en-US" && !$0.voiceTraits.contains(.isNoveltyVoice)
        }
        let best = english.max { a, b in a.quality.rawValue < b.quality.rawValue }
        return best ?? AVSpeechSynthesisVoice(language: "en-US")
    }

    nonisolated private static func configureAudioSession() {
        #if os(iOS)
        // .playback so the tutor is heard even with the ring/silent switch on;
        // .spokenAudio lets other audio pause politely while the tutor speaks.
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try? session.setActive(true)
        #endif
    }

    // MARK: - Events (called back by AVSpeechSynthesizer)

    fileprivate func report(utterance id: ObjectIdentifier, fraction: Double?, finished: Bool) {
        guard let token = tokens[id] else { return }   // stale: stopped or replaced
        if let fraction { onEvent?(.progress(token: token, fraction: fraction)) }
        if finished {
            tokens[id] = nil
            onEvent?(.finished(token: token))
        }
    }
}

extension SpeechNarrator: AVSpeechSynthesizerDelegate {
    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer,
                                       willSpeakRangeOfSpeechString characterRange: NSRange,
                                       utterance: AVSpeechUtterance) {
        let id = ObjectIdentifier(utterance)
        let length = max(1, (utterance.speechString as NSString).length)
        // Count the word being spoken as "done", so the board stays just ahead of the voice.
        let fraction = Double(characterRange.location + characterRange.length) / Double(length)
        // DispatchQueue.main keeps events in the order AVFoundation sent them.
        DispatchQueue.main.async {
            MainActor.assumeIsolated { self.report(utterance: id, fraction: fraction, finished: false) }
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer,
                                       didFinish utterance: AVSpeechUtterance) {
        let id = ObjectIdentifier(utterance)
        DispatchQueue.main.async {
            MainActor.assumeIsolated { self.report(utterance: id, fraction: 1, finished: true) }
        }
    }
}
#endif
