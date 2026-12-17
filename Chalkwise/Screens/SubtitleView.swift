import SwiftUI

/// The words being spoken, karaoke-style: the part already said is bright,
/// the rest is dimmed. Uses the system font, which is easier to read at a
/// glance than handwriting.
struct SubtitleView: View {
    let text: String
    let progress: Double
    let isRegularWidth: Bool

    @Environment(\.boardTheme) private var theme

    var body: some View {
        Text(attributed)
            .font(.system(size: isRegularWidth ? 20 : 16, weight: .medium, design: .rounded))
            .multilineTextAlignment(.center)
            .lineSpacing(2)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .frame(maxWidth: 720)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .animation(.easeOut(duration: 0.2), value: progress)
            .accessibilityHidden(true)   // VoiceOver reads the board itself
    }

    /// Splits the subtitle at the word the voice has reached.
    private var attributed: AttributedString {
        let chars = Array(text)
        var split = Int((Double(chars.count) * min(max(progress, 0), 1)).rounded())
        while split < chars.count && split > 0 && !chars[split - 1].isWhitespace { split += 1 }
        var said = AttributedString(String(chars[..<split]))
        said.foregroundColor = theme.ink
        var rest = AttributedString(String(chars[split...]))
        rest.foregroundColor = theme.ink.opacity(0.42)
        return said + rest
    }
}
