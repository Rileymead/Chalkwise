import Foundation
import Observation

/// One thing currently on the board, with how much of it has been written so far.
struct BoardEntry: Identifiable, Equatable, Sendable {
    /// Stable per segment/step/beat, so SwiftUI animates entries correctly.
    let id: String
    let item: BoardItem
    /// 0 = not yet written, 1 = fully written.
    let progress: Double
}

/// Plays a lesson: walks through its beats, drives the narrator, stops at
/// pause points, and works out what is on the board at every moment.
///
/// ## How it works
/// The player only ever holds a *position*: which segment, which step, which
/// beat, and how far through that beat the voice is. The board is *derived*
/// from that position (see `board`): everything before the current beat is
/// fully written, the current beat is partly written. So "replay step" is just
/// "move the position back", and the board can never drift out of sync.
///
/// ```
///  start ──► narrating ──(beat finished)──► next beat ──► narrating …
///                │                          │
///                │                 next step pauses first?
///                │                          ▼
///                │                   waitingForTap ──(tap)──► narrating
///                ▼
///      (no steps left) ──► segmentFinished
/// ```
@MainActor
@Observable
final class LessonPlayer {
    enum Phase: Equatable, Sendable {
        /// Nothing has started yet (or `stop()` was called).
        case idle
        /// Speaking a beat and writing its board item.
        case narrating
        /// Stopped before a major step, asking the learner to think. Waits for `continueAfterPause()`.
        case waitingForTap
        /// Every step of the current segment is done.
        case segmentFinished
    }

    let lesson: Lesson

    // MARK: Position (read-only from outside)
    private(set) var segmentIndex = 0
    /// The step being played, or the step about to start when `waitingForTap`.
    /// Equals `steps.count` once the segment has finished.
    private(set) var stepIndex = 0
    private(set) var beatIndex = 0
    /// How far the voice is through the current beat, 0…1.
    private(set) var beatProgress = 0.0
    private(set) var phase: Phase = .idle
    private(set) var isPaused = false
    /// Indices of segments played to the end at least once.
    private(set) var completedSegments: Set<Int> = []

    // MARK: Subtitles
    /// The words currently being said (a beat's narration, or the pause question).
    private(set) var subtitle: String?
    /// How far through `subtitle` the voice is, 0…1.
    private(set) var subtitleProgress = 0.0

    // MARK: Settings
    var showsSubtitles = true
    private(set) var isMuted = false
    private(set) var speed: PlaybackSpeed = .normal

    // MARK: Narration
    private let voice: any Narrator
    private let silent: any Narrator
    /// Increases with every `speak`, so stale narrator events can be ignored.
    @ObservationIgnored private var token = 0
    /// Set when the narrator changed while paused: on resume, the beat restarts
    /// with the new narrator instead of resuming the old one.
    @ObservationIgnored private var restartBeatOnResume = false

    private var narrator: any Narrator { isMuted ? silent : voice }

    init(lesson: Lesson, voice: any Narrator, silent: any Narrator,
         muted: Bool = false, speed: PlaybackSpeed = .normal) {
        self.lesson = lesson
        self.voice = voice
        self.silent = silent
        self.isMuted = muted
        self.speed = speed
        let handler: @MainActor (NarrationEvent) -> Void = { [weak self] event in
            self?.handle(event)
        }
        voice.onEvent = handler
        silent.onEvent = handler
    }

    // MARK: - Derived state

    var segment: Segment { lesson.segments[segmentIndex] }
    var steps: [Step] { segment.steps }

    /// The step the controls refer to: the one playing, or the one just finished.
    var displayedStepIndex: Int {
        switch phase {
        case .waitingForTap, .segmentFinished: max(0, stepIndex - 1)
        case .idle, .narrating: min(stepIndex, steps.count - 1)
        }
    }

    /// The prompt being asked, when waiting for a tap.
    var pausePrompt: String? {
        phase == .waitingForTap && stepIndex < steps.count ? steps[stepIndex].resolvedPrompt : nil
    }

    /// The next segment after the current one, if any (rule after basic, challenges after the rule).
    var nextSegmentIndex: Int? {
        segmentIndex + 1 < lesson.segments.count ? segmentIndex + 1 : nil
    }

    /// Everything on the board right now, in writing order.
    var board: [BoardEntry] {
        var entries: [BoardEntry] = []
        for (s, step) in steps.enumerated() where s <= stepIndex {
            for (b, beat) in step.beats.enumerated() {
                guard let item = beat.write else { continue }
                let progress: Double
                if s < stepIndex || b < beatIndex {
                    progress = 1                    // already written
                } else if s == stepIndex && b == beatIndex && phase == .narrating {
                    progress = beatProgress         // being written now
                } else {
                    continue                        // not reached yet
                }
                entries.append(BoardEntry(id: "\(segment.id)-\(s)-\(b)", item: item, progress: progress))
            }
        }
        return entries
    }

    // MARK: - Commands

    /// Starts (or restarts) a segment on a clean board.
    func start(segment index: Int = 0) {
        guard lesson.segments.indices.contains(index) else { return }
        silenceNarrators()
        segmentIndex = index
        stepIndex = 0
        beatIndex = 0
        isPaused = false
        if steps.isEmpty {
            finishSegment()
        } else {
            beginBeat()
        }
    }

    /// The learner tapped to continue after "What do you think comes next?".
    func continueAfterPause() {
        guard phase == .waitingForTap else { return }
        silenceNarrators()
        isPaused = false
        beginBeat()
    }

    func pause() {
        guard !isPaused, phase == .narrating || phase == .waitingForTap else { return }
        isPaused = true
        narrator.pause()
    }

    func resume() {
        guard isPaused else { return }
        isPaused = false
        if restartBeatOnResume {
            restartBeatOnResume = false
            if phase == .narrating { beginBeat() }
        } else {
            narrator.resume()
        }
    }

    func togglePause() {
        isPaused ? resume() : pause()
    }

    /// Erases the current step's writing and plays that step again from its first beat.
    /// While waiting at a pause (or after the segment ends), "current" means the step just finished.
    func replayStep() {
        guard phase != .idle else { return }
        silenceNarrators()
        if phase == .waitingForTap || phase == .segmentFinished {
            stepIndex = max(0, stepIndex - 1)
        }
        beatIndex = 0
        isPaused = false
        beginBeat()
    }

    func setMuted(_ muted: Bool) {
        guard muted != isMuted else { return }
        let wasNarrating = phase == .narrating
        silenceNarrators()          // stops the old narrator
        isMuted = muted
        guard wasNarrating else { return }
        // Restart the current beat with the other narrator, so voice and writing stay in sync.
        if isPaused {
            beatProgress = 0
            restartBeatOnResume = true
        } else {
            beginBeat()
        }
    }

    /// Takes effect from the next sentence (a sentence already being spoken keeps its pace).
    func setSpeed(_ newSpeed: PlaybackSpeed) {
        speed = newSpeed
    }

    /// Stops all narration and returns to idle. Call when leaving the lesson.
    func stop() {
        silenceNarrators()
        phase = .idle
        isPaused = false
        subtitle = nil
    }

    // MARK: - Internals

    private func beginBeat() {
        let beat = steps[stepIndex].beats[beatIndex]
        phase = .narrating
        beatProgress = 0
        restartBeatOnResume = false
        say(beat.say, spoken: beat.spokenText)
    }

    private func say(_ subtitleText: String, spoken: String) {
        token += 1
        subtitle = subtitleText
        subtitleProgress = 0
        narrator.speak(spoken, speed: speed, token: token)
    }

    /// Stops both narrators and invalidates any events still on their way.
    private func silenceNarrators() {
        token += 1
        voice.stop()
        silent.stop()
        restartBeatOnResume = false
    }

    private func handle(_ event: NarrationEvent) {
        switch event {
        case .progress(let t, let fraction):
            guard t == token else { return }
            let clamped = min(max(fraction, 0), 1)
            subtitleProgress = clamped
            if phase == .narrating { beatProgress = clamped }
        case .finished(let t):
            guard t == token else { return }
            subtitleProgress = 1
            // The pause question finishing doesn't move anything on: we wait for a tap.
            if phase == .narrating { beatDidFinish() }
        }
    }

    private func beatDidFinish() {
        beatProgress = 1
        if beatIndex + 1 < steps[stepIndex].beats.count {
            beatIndex += 1
            beginBeat()
            return
        }
        // That was the step's last beat.
        stepIndex += 1
        beatIndex = 0
        beatProgress = 0
        if stepIndex >= steps.count {
            finishSegment()
        } else if steps[stepIndex].pauseBefore {
            askWhatComesNext()
        } else {
            beginBeat()
        }
    }

    private func askWhatComesNext() {
        phase = .waitingForTap
        let prompt = steps[stepIndex].resolvedPrompt
        say(prompt, spoken: Pronunciation.spoken(prompt))
    }

    private func finishSegment() {
        stepIndex = steps.count
        beatIndex = 0
        phase = .segmentFinished
        subtitle = nil
        completedSegments.insert(segmentIndex)
    }
}
