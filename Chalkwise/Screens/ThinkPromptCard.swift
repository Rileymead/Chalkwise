import SwiftUI

/// The pause before a major step: "What do you think comes next?"
///
/// It appears where the next line would be written, like a sticky note on a
/// whiteboard (or a chalk-outlined box on a chalkboard). Tapping the card, or
/// anywhere on the board, continues.
struct ThinkPromptCard: View {
    let prompt: String
    let metrics: BoardMetrics
    let onContinue: () -> Void

    @Environment(\.boardTheme) private var theme
    @State private var appeared = false

    var body: some View {
        Button(action: onContinue) {
            VStack(alignment: .leading, spacing: metrics.note * 0.5) {
                Text(prompt)
                    .font(theme.hand(metrics.text, bold: true, relativeTo: .title2))
                    .fixedSize(horizontal: false, vertical: true)
                Label("Think it over, then tap to see", systemImage: "hand.tap")
                    .font(.system(size: max(14, metrics.note * 0.6), weight: .medium, design: .rounded))
                    .opacity(0.75)
            }
            .foregroundStyle(theme.noteInk)
            .multilineTextAlignment(.leading)
            .padding(metrics.math * 0.55)
            .frame(maxWidth: 460, alignment: .leading)
            .background {
                if theme.isChalk {
                    RoundedRectangle(cornerRadius: 10).fill(theme.note.opacity(0.6))
                        .handStroke(SketchyRect(seed: prompt.stableSeed), color: theme.accent,
                                    width: 2, dashed: true, theme: theme)
                } else {
                    Rectangle().fill(theme.note)
                        .shadow(color: .black.opacity(0.18), radius: 6, x: 2, y: 4)
                }
            }
            .rotationEffect(.degrees(theme.isChalk ? 0 : -1.2))
        }
        .buttonStyle(.plain)
        .scaleEffect(appeared ? 1 : 0.92)
        .opacity(appeared ? 1 : 0)
        .onAppear {
            withAnimation(.spring(response: 0.4, dampingFraction: 0.75)) { appeared = true }
        }
        .accessibilityLabel(prompt)
        .accessibilityHint("Double-tap when you're ready to see the next step.")
        .accessibilityAddTraits(.isButton)
    }
}
