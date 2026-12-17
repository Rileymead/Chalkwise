import SwiftUI

/// Draws one board entry in its style, revealed up to its `progress`.
/// This is the only place that knows how each kind of `BoardItem` looks.
struct BoardItemView: View {
    let entry: BoardEntry
    let metrics: BoardMetrics

    @Environment(\.boardTheme) private var theme

    var body: some View {
        content
            // Real handwriting never sits perfectly straight: a tiny tilt and
            // shift per line, fixed per line so it doesn't wobble on redraw.
            .rotationEffect(.degrees(tilt), anchor: .leading)
            .offset(x: nudge)
    }

    @ViewBuilder
    private var content: some View {
        switch entry.item {
        case .math(let math, let label):
            MathText(source: label.map { "\($0) = \(math)" } ?? math, size: metrics.math, color: theme.ink)
                .handwritten(progress: entry.progress)

        case .answer(let math):
            MathText(source: math, size: metrics.math, color: theme.correct)
                .padding(.horizontal, metrics.math * 0.45)
                .padding(.vertical, metrics.math * 0.18)
                .handStroke(SketchyRect(seed: entry.id.stableSeed, cornerRadius: metrics.math * 0.6),
                            color: theme.correct, width: 2.4, theme: theme)
                .handwritten(progress: entry.progress)

        case .note(let note):
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("→").font(theme.hand(metrics.note, bold: true))
                BoardProse(source: note, size: metrics.note, color: theme.accent)
            }
            .foregroundStyle(theme.accent)
            .padding(.leading, metrics.math * 0.6)
            .handwritten(progress: entry.progress)

        case .text(let text):
            BoardProse(source: text, size: metrics.text, color: theme.ink)
                .handwritten(progress: entry.progress)

        case .rule(let rule):
            VStack(alignment: .leading, spacing: metrics.note * 0.3) {
                Text("THE RULE")
                    .font(theme.hand(metrics.note * 0.8, bold: true))
                    .tracking(2)
                    .foregroundStyle(theme.accent)
                BoardProse(source: rule, size: metrics.math * 0.85, color: theme.ink, bold: true)
            }
            .padding(metrics.math * 0.55)
            .handStroke(SketchyRect(seed: entry.id.stableSeed, wobble: 2.6, cornerRadius: 14),
                        color: theme.accent, width: 2.6, theme: theme)
            .handwritten(progress: entry.progress)

        case .graph(let spec):
            GraphView(spec: spec, progress: entry.progress, labelSize: metrics.note)
                .frame(maxWidth: metrics.graphHeight * 1.3, maxHeight: metrics.graphHeight)
                .animation(.linear(duration: 0.35), value: entry.progress)
        }
    }

    private var tilt: Double {
        var rng = SeededRandom(seed: entry.id.stableSeed)
        return Double(rng.jitter(0.6))
    }

    private var nudge: CGFloat {
        var rng = SeededRandom(seed: entry.id.stableSeed &+ 1)
        return rng.jitter(5)
    }
}
