import Testing
@testable import Chalkwise

// Every test follows SETT:
//   Setup    – build the player and get it into the starting state
//   Execute  – do the one thing being tested
//   Test     – check the outcome
//   Teardown – stop playback so nothing leaks into the next test

@MainActor
@Suite("Lesson playback")
struct LessonPlayerTests {

    @Test("Starting speaks the first beat and begins writing its line")
    func startSpeaksFirstBeat() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()

        // Execute
        player.start()
        voice.progress(0.5)

        // Test
        #expect(player.phase == .narrating)
        #expect(voice.lastText == "Intro one")
        #expect(player.subtitle == "Intro one")
        #expect(player.board.count == 1)
        #expect(player.board.first?.progress == 0.5)

        // Teardown
        player.stop()
    }

    @Test("A beat's line is fully written once its sentence finishes")
    func finishedBeatIsFullyWritten() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()

        // Execute
        voice.finish()

        // Test
        #expect(player.beatIndex == 1)
        #expect(voice.lastText == "Intro two (talk only)")
        #expect(player.board.map(\.progress) == [1])   // talk-only beats write nothing

        // Teardown
        player.stop()
    }

    @Test("Before a major step it asks what comes next and waits")
    func pausesBeforeMajorStep() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()

        // Execute
        voice.finish()   // "Intro one"
        voice.finish()   // "Intro two" → next step has pauseBefore

        // Test
        #expect(player.phase == .waitingForTap)
        #expect(player.pausePrompt == Step.defaultPrompt)
        #expect(voice.lastText == "What do you think comes next?")
        #expect(player.board.count == 1)   // nothing from the next step is written yet

        // Teardown
        player.stop()
    }

    @Test("Waiting for a tap does not move on by itself")
    func waitsForTapEvenAfterPromptIsSpoken() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()
        voice.finish(); voice.finish()

        // Execute
        voice.finish()   // the question itself finishes being spoken

        // Test
        #expect(player.phase == .waitingForTap)
        #expect(player.stepIndex == 1)

        // Teardown
        player.stop()
    }

    @Test("Tapping continues into the major step")
    func tapContinues() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()
        voice.finish(); voice.finish()

        // Execute
        player.continueAfterPause()

        // Test
        #expect(player.phase == .narrating)
        #expect(voice.lastText == "Solve it")
        #expect(player.board.count == 2)

        // Teardown
        player.stop()
    }

    @Test("A step's own prompt replaces the default question")
    func customPrompt() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()

        // Execute
        player.start(segment: 2)
        voice.finish()

        // Test
        #expect(player.pausePrompt == "Custom question?")
        #expect(voice.lastText == "Custom question?")

        // Teardown
        player.stop()
    }

    @Test("Finishing the last step finishes the segment and offers the next one")
    func segmentFinishes() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()
        voice.finish(); voice.finish()
        player.continueAfterPause()

        // Execute
        voice.finish()

        // Test
        #expect(player.phase == .segmentFinished)
        #expect(player.completedSegments == [0])
        #expect(player.nextSegmentIndex == 1)
        #expect(player.board.map(\.progress) == [1, 1])
        #expect(player.subtitle == nil)

        // Teardown
        player.stop()
    }

    @Test("Each segment starts on a clean board")
    func newSegmentClearsBoard() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()
        voice.finish(); voice.finish()
        player.continueAfterPause()
        voice.finish()

        // Execute
        player.start(segment: 1)

        // Test
        #expect(player.segment.kind == .rule)
        #expect(player.board.count == 1)
        #expect(player.board.first?.progress == 0)

        // Teardown
        player.stop()
    }

    @Test("Late events from cancelled speech are ignored")
    func staleEventsIgnored() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()
        let oldToken = voice.lastToken!
        player.replayStep()   // cancels the first utterance and speaks it again

        // Execute
        voice.onEvent?(.finished(token: oldToken))

        // Test
        #expect(player.beatIndex == 0)
        #expect(player.phase == .narrating)

        // Teardown
        player.stop()
    }

    @Test("Pause and resume are passed to the voice")
    func pauseAndResume() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()

        // Execute
        player.pause()
        let pausedState = player.isPaused
        player.resume()

        // Test
        #expect(pausedState)
        #expect(!player.isPaused)
        #expect(voice.pauseCount == 1)
        #expect(voice.resumeCount == 1)

        // Teardown
        player.stop()
    }

    @Test("Replay erases the current step's writing and starts it again")
    func replayCurrentStep() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()
        voice.finish(); voice.finish()
        player.continueAfterPause()
        voice.progress(0.8)

        // Execute
        player.replayStep()

        // Test
        #expect(player.stepIndex == 1)
        #expect(player.beatIndex == 0)
        #expect(voice.lastText == "Solve it")
        #expect(player.board.map(\.progress) == [1, 0])

        // Teardown
        player.stop()
    }

    @Test("Replay while waiting at a pause replays the step just finished")
    func replayWhileWaiting() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()
        voice.finish(); voice.finish()

        // Execute
        player.replayStep()

        // Test
        #expect(player.phase == .narrating)
        #expect(player.stepIndex == 0)
        #expect(voice.lastText == "Intro one")
        #expect(player.board.map(\.progress) == [0])

        // Teardown
        player.stop()
    }

    @Test("Replay also un-pauses")
    func replayUnpauses() {
        // Setup
        let (player, _, _) = Fixtures.makePlayer()
        player.start()
        player.pause()

        // Execute
        player.replayStep()

        // Test
        #expect(!player.isPaused)

        // Teardown
        player.stop()
    }

    @Test("Muting switches to the silent narrator and restarts the sentence")
    func muteSwitchesNarrator() {
        // Setup
        let (player, voice, silent) = Fixtures.makePlayer()
        player.start()
        voice.progress(0.6)

        // Execute
        player.setMuted(true)

        // Test
        #expect(player.isMuted)
        #expect(silent.lastText == "Intro one")
        #expect(player.board.first?.progress == 0)
        #expect(voice.stopCount >= 1)

        // Teardown
        player.stop()
    }

    @Test("Muted playback still moves through the lesson")
    func mutedPlaybackAdvances() {
        // Setup
        let (player, _, silent) = Fixtures.makePlayer(muted: true)
        player.start()

        // Execute
        silent.finish()

        // Test
        #expect(player.beatIndex == 1)
        #expect(silent.lastText == "Intro two (talk only)")

        // Teardown
        player.stop()
    }

    @Test("Muting while paused waits for resume before restarting")
    func muteWhilePaused() {
        // Setup
        let (player, _, silent) = Fixtures.makePlayer()
        player.start()
        player.pause()

        // Execute
        player.setMuted(true)
        let spokenWhilePaused = silent.spoken.count
        player.resume()

        // Test
        #expect(spokenWhilePaused == 0)
        #expect(silent.lastText == "Intro one")
        #expect(!player.isPaused)

        // Teardown
        player.stop()
    }

    @Test("A new speed applies from the next sentence")
    func speedAppliesNextSentence() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()

        // Execute
        player.setSpeed(.fast)
        voice.finish()

        // Test
        #expect(voice.spoken.first?.speed == .normal)
        #expect(voice.spoken.last?.speed == .fast)

        // Teardown
        player.stop()
    }

    @Test("Tapping is ignored unless the tutor is waiting")
    func tapIgnoredWhileNarrating() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()

        // Execute
        player.continueAfterPause()

        // Test
        #expect(voice.spoken.count == 1)
        #expect(player.beatIndex == 0)

        // Teardown
        player.stop()
    }

    @Test("Progress outside 0…1 is clamped")
    func progressClamped() {
        // Setup
        let (player, voice, _) = Fixtures.makePlayer()
        player.start()

        // Execute
        voice.progress(1.7)

        // Test
        #expect(player.beatProgress == 1)

        // Teardown
        player.stop()
    }

    @Test("Stop silences both narrators and returns to idle")
    func stopSilences() {
        // Setup
        let (player, voice, silent) = Fixtures.makePlayer()
        player.start()

        // Execute
        player.stop()

        // Test
        #expect(player.phase == .idle)
        #expect(player.subtitle == nil)
        #expect(voice.stopCount >= 1)
        #expect(silent.stopCount >= 1)

        // Teardown
        // Nothing left running: stop() was the action under test.
    }

    @Test("Every real lesson plays from start to finish with only taps")
    func realLessonsPlayThrough() throws {
        // Setup
        let library = try Fixtures.library()

        for lesson in library.lessons.values {
            for index in lesson.segments.indices {
                let (player, voice, _) = Fixtures.makePlayer(lesson: lesson)
                player.start(segment: index)
                let totalBeats = lesson.segments[index].steps.reduce(0) { $0 + $1.beats.count }
                var pauses = 0

                // Execute
                var guardCounter = 0
                while player.phase != .segmentFinished && guardCounter < 500 {
                    if player.phase == .waitingForTap {
                        pauses += 1
                        player.continueAfterPause()
                    } else {
                        voice.finish()
                    }
                    guardCounter += 1
                }

                // Test
                let expectedPauses = lesson.segments[index].steps.filter(\.pauseBefore).count
                #expect(player.phase == .segmentFinished, "\(lesson.id)/\(index) never finished")
                #expect(pauses == expectedPauses, "\(lesson.id)/\(index)")
                let written = lesson.segments[index].steps.flatMap(\.beats).filter { $0.write != nil }.count
                #expect(player.board.count == written)
                #expect(player.board.allSatisfy { $0.progress == 1 })
                #expect(voice.spoken.count == totalBeats + expectedPauses)

                // Teardown
                player.stop()
            }
        }
    }
}
