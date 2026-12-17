import SwiftUI

/// Shown at the end of a segment: offers what to do next.
///   after the basic problem → the rule
///   after the rule          → the optional harder problems
///   after a harder problem  → the other harder problem, or finish
struct SegmentFinishedCard: View {
    let player: LessonPlayer
    let metrics: BoardMetrics
    let onDone: () -> Void

    @Environment(\.boardTheme) private var theme

    private struct Option: Identifiable {
        let id: Int
        let title: String
    }

    private var message: String {
        switch player.segment.kind {
        case .basic: "Nice work! Now let's name the rule behind what we just did."
        case .rule: "That's the core idea. Want to try something a little harder?"
        case .challenge:
            options.isEmpty ? "You've worked through every problem in this lesson. Well done!"
                            : "Great job on a harder one!"
        }
    }

    private var options: [Option] {
        let segments = Array(player.lesson.segments.enumerated())
        switch player.segment.kind {
        case .basic:
            return segments.filter { $0.element.kind == .rule }
                .map { Option(id: $0.offset, title: "Show me the rule") }
        case .rule, .challenge:
            return segments.filter {
                $0.element.kind == .challenge && $0.offset != player.segmentIndex
                    && !player.completedSegments.contains($0.offset)
            }
            .map { Option(id: $0.offset, title: "Harder: \($0.element.title)") }
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: metrics.note * 0.7) {
            Text(message)
                .font(theme.hand(metrics.text, bold: true, relativeTo: .title2))
                .foregroundStyle(theme.correct)
                .fixedSize(horizontal: false, vertical: true)

            ForEach(options) { option in
                HandButton(title: option.title, systemImage: "arrow.right", size: metrics.note,
                           color: theme.ink) {
                    player.start(segment: option.id)
                }
            }

            HStack(spacing: 18) {
                HandButton(title: "Replay this problem", systemImage: "arrow.counterclockwise",
                           size: metrics.note * 0.85, color: theme.ink.opacity(0.75), outlined: false) {
                    player.start(segment: player.segmentIndex)
                }
                HandButton(title: "Back to concepts", systemImage: "list.bullet",
                           size: metrics.note * 0.85, color: theme.ink.opacity(0.75), outlined: false,
                           action: onDone)
            }
        }
        .padding(.top, metrics.lineSpacing)
        .transition(.opacity.combined(with: .move(edge: .bottom)))
    }
}

/// A button written on the board in handwriting, with an optional marker outline.
struct HandButton: View {
    let title: String
    let systemImage: String
    let size: CGFloat
    let color: Color
    var outlined = true
    let action: () -> Void

    @Environment(\.boardTheme) private var theme

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Text(title)
                    .font(theme.hand(size, bold: true))
                    .multilineTextAlignment(.leading)
                Image(systemName: systemImage)
                    .font(.system(size: size * 0.7, weight: .semibold))
            }
            .foregroundStyle(color)
            .padding(.horizontal, outlined ? size * 0.7 : 0)
            .padding(.vertical, outlined ? size * 0.35 : 4)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
            .handStroke(SketchyRect(seed: title.stableSeed), color: outlined ? color : .clear,
                        width: 2, theme: theme)
        }
        .buttonStyle(.plain)
    }
}
