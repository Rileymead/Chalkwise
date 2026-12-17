import SwiftUI

/// Playback controls: subtitles, mute, play/pause, replay step, speed.
/// Every button just sends a command to the `LessonPlayer`.
struct ControlBar: View {
    let player: LessonPlayer
    @Binding var showsSubtitles: Bool
    @Binding var isMuted: Bool
    @Binding var speed: PlaybackSpeed

    @Environment(\.boardTheme) private var theme

    private var canPause: Bool { player.phase == .narrating || player.phase == .waitingForTap }

    var body: some View {
        HStack(spacing: 6) {
            iconButton(showsSubtitles ? "captions.bubble.fill" : "captions.bubble",
                       label: showsSubtitles ? "Hide subtitles" : "Show subtitles") {
                showsSubtitles.toggle()
            }
            iconButton(isMuted ? "speaker.slash.fill" : "speaker.wave.2.fill",
                       label: isMuted ? "Unmute voice" : "Mute voice") {
                isMuted.toggle()
            }

            Button {
                player.togglePause()
            } label: {
                Image(systemName: player.isPaused ? "play.fill" : "pause.fill")
                    .font(.system(size: 22, weight: .bold))
                    .frame(width: 56, height: 56)
                    .foregroundStyle(theme.isChalk ? Color.black.opacity(0.85) : .white)
                    .background(theme.ink, in: Circle())
                    .contentTransition(.symbolEffect(.replace))
            }
            .disabled(!canPause)
            .opacity(canPause ? 1 : 0.4)
            .accessibilityLabel(player.isPaused ? "Resume" : "Pause")
            .padding(.horizontal, 6)

            iconButton("arrow.counterclockwise", label: "Replay this step") {
                player.replayStep()
            }
            .disabled(player.phase == .idle)

            Menu {
                Picker("Speed", selection: $speed) {
                    ForEach(PlaybackSpeed.allCases) { s in
                        Text(s.label).tag(s)
                    }
                }
            } label: {
                Text(speed.label)
                    .font(.system(size: 16, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .frame(minWidth: 44, minHeight: 44)
            }
            .accessibilityLabel("Speed, \(speed.label)")
        }
        .foregroundStyle(theme.ink)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(.ultraThinMaterial, in: Capsule())
        .overlay(Capsule().strokeBorder(theme.faint, lineWidth: 1))
    }

    private func iconButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 19, weight: .semibold))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
                .contentTransition(.symbolEffect(.replace))
        }
        .accessibilityLabel(label)
    }
}
