import SwiftUI

/// Shown at the end of a segment: offers what to do next.
///   after the basic problem → the rule
///   after the rule          → the optional harder problems
///   after a harder problem  → the other harder problem, what was skipped, or finish
struct SegmentFinishedCard: View {
    let player: LessonPlayer
    let metrics: BoardMetrics
    let onDone: () -> Void

    @Environment(\.boardTheme) private var theme

    private struct Option: Identifiable {
        let id: Int
        let title: String
    }

    /// The parts that haven't been finished yet, as (position, part).
    private var open: [(offset: Int, element: Segment)] {
        player.lesson.segments.enumerated().filter { !player.completedSegments.contains($0.offset) }
    }

    private var message: String {
        if player.segment.kind == .basic { return "Nice work! Now let's name the rule behind what we just did." }
        if open.isEmpty { return "You've worked through every problem in this lesson. Well done!" }
        if !open.contains(where: { $0.element.kind == .challenge }) { return "Nice work! There's a bit more in this lesson." }
        return player.segment.kind == .rule ? "That's the core idea. Want to try something a little harder?"
                                            : "Great job on a harder one!"
    }

    /// After the first problem the rule, after that what is still open, harder problems first.
    private var options: [Option] {
        if player.segment.kind == .basic {
            return player.lesson.segments.enumerated().filter { $0.element.kind == .rule }
                .map { Option(id: $0.offset, title: "Show me the rule") }
        }
        let harder = open.filter { $0.element.kind == .challenge }
        return (harder.isEmpty ? open : harder).map { offset, segment in
            switch segment.kind {
            case .basic: Option(id: offset, title: "Try the first problem")
            case .rule: Option(id: offset, title: "Show me the rule")
            case .challenge: Option(id: offset, title: "Harder: \(segment.title)")
            }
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
