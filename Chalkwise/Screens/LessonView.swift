import SwiftUI

/// Plays any lesson. This one screen works for every lesson file: it only
/// draws what `LessonPlayer` says is on the board, and sends it commands.
///
/// Layout
///   iPad (regular width):  [ outline sidebar | board + subtitles + controls ]
///   iPhone (compact):      [ outline strip ] / [ board ] / [ subtitles ] / [ controls ]
struct LessonView: View {
    let lesson: Lesson

    @State private var player: LessonPlayer?

    // Settings persist between lessons and launches.
    @AppStorage("showsSubtitles") private var showsSubtitles = true
    @AppStorage("isMuted") private var isMuted = false
    @AppStorage("speed") private var speedValue: Double = PlaybackSpeed.normal.rawValue

    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.boardTheme) private var theme
    @Environment(\.dismiss) private var dismiss
    @ScaledMetric(relativeTo: .title) private var baseMathSize: CGFloat = 30

    /// @AppStorage can't store a Double-backed enum directly, so we store the
    /// number and convert.
    private var speed: PlaybackSpeed { PlaybackSpeed(rawValue: speedValue) ?? .normal }
    private var speedBinding: Binding<PlaybackSpeed> {
        Binding(get: { speed }, set: { speedValue = $0.rawValue })
    }

    private var isRegular: Bool { horizontalSizeClass == .regular }
    private var metrics: BoardMetrics { BoardMetrics(base: baseMathSize, isRegularWidth: isRegular) }

    var body: some View {
        ZStack {
            BoardBackground()
            if let player {
                if isRegular {
                    HStack(spacing: 0) {
                        LessonOutline(player: player, style: .sidebar)
                            .frame(width: 270)
                        Rectangle().fill(theme.faint).frame(width: 1.5).padding(.vertical, 24)
                        mainColumn(player)
                    }
                } else {
                    VStack(spacing: 4) {
                        LessonOutline(player: player, style: .strip)
                        mainColumn(player)
                    }
                }
            }
        }
        .navigationTitle(isRegular ? "" : lesson.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .task {
            // Create the player once, then give the board a moment to appear before talking.
            if player == nil {
                player = LessonPlayer(lesson: lesson, voice: SpeechNarrator(), silent: SilentNarrator(),
                                      muted: isMuted, speed: speed)
            }
            if player?.phase == .idle {
                try? await Task.sleep(for: .milliseconds(700))
                guard !Task.isCancelled else { return }
                player?.start()
            }
        }
        .onDisappear { player?.stop() }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active { player?.pause() }
        }
        .onChange(of: isMuted) { _, muted in player?.setMuted(muted) }
        .onChange(of: speedValue) { player?.setSpeed(speed) }
    }

    private func mainColumn(_ player: LessonPlayer) -> some View {
        VStack(spacing: 10) {
            board(player)
            if showsSubtitles, let subtitle = player.subtitle {
                SubtitleView(text: subtitle, progress: player.subtitleProgress, isRegularWidth: isRegular)
                    .padding(.horizontal, 16)
                    .transition(.opacity)
                    .id(subtitle)   // fade between sentences rather than morphing
            }
            ControlBar(player: player, showsSubtitles: $showsSubtitles, isMuted: $isMuted, speed: speedBinding)
                .padding(.bottom, 8)
        }
        .animation(.easeInOut(duration: 0.25), value: player.subtitle)
        .animation(.easeInOut(duration: 0.25), value: showsSubtitles)
    }

    private func board(_ player: LessonPlayer) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: metrics.lineSpacing) {
                    // The problem's title, written at the top of a fresh board.
                    Text(player.segment.title)
                        .font(theme.hand(metrics.note, bold: true, relativeTo: .headline))
                        .foregroundStyle(theme.ink.opacity(0.6))
                        .padding(.bottom, 2)
                        .overlay(alignment: .bottom) {
                            SketchyUnderline(seed: player.segment.id.stableSeed)
                                .stroke(theme.ink.opacity(0.35), lineWidth: 1.5)
                                .frame(height: 1)
                                .offset(y: 3)
                        }
                        .id("title-\(player.segment.id)")

                    ForEach(player.board) { entry in
                        BoardItemView(entry: entry, metrics: metrics)
                            .id(entry.id)
                            .transition(.opacity)
                    }

                    if let prompt = player.pausePrompt {
                        ThinkPromptCard(prompt: prompt, metrics: metrics) {
                            player.continueAfterPause()
                        }
                        .id("prompt")
                    }

                    if player.phase == .segmentFinished {
                        SegmentFinishedCard(player: player, metrics: metrics) { dismiss() }
                            .id("finished")
                    }

                    Color.clear.frame(height: 1).id("bottom")
                }
                .padding(.horizontal, isRegular ? 40 : 22)
                .padding(.vertical, 18)
                .frame(maxWidth: 900, alignment: .leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollIndicators(.hidden)
            // Tapping anywhere on the board also answers the "What comes next?" pause.
            .contentShape(Rectangle())
            .onTapGesture { player.continueAfterPause() }
            .onChange(of: player.board.count) { scrollToBottom(proxy) }
            .onChange(of: player.phase) { scrollToBottom(proxy) }
            .onChange(of: player.segmentIndex) {
                withAnimation { proxy.scrollTo("title-\(player.segment.id)", anchor: .top) }
            }
        }
        .animation(.easeInOut(duration: 0.3), value: player.board.count)
        .animation(.easeInOut(duration: 0.3), value: player.phase)
    }

    private func scrollToBottom(_ proxy: ScrollViewProxy) {
        withAnimation(.easeInOut(duration: 0.4)) { proxy.scrollTo("bottom", anchor: .bottom) }
    }
}
