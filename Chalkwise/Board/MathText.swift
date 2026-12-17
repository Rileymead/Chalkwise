import SwiftUI

/// Writes a line of board text in handwriting, drawing any `{top}/{bottom}`
/// as a stacked fraction. Math stays on one line and shrinks to fit narrow
/// screens instead of wrapping mid-equation.
struct MathText: View {
    let source: String
    let size: CGFloat
    let color: Color

    @Environment(\.boardTheme) private var theme

    var body: some View {
        // Try full size first, then smaller, so long lines still fit an iPhone.
        ViewThatFits(in: .horizontal) {
            line(scale: 1)
            line(scale: 0.82)
            line(scale: 0.68)
            line(scale: 0.55)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Pronunciation.spoken(source))
    }

    private func line(scale: CGFloat) -> some View {
        let s = size * scale
        return HStack(alignment: .center, spacing: 0) {
            ForEach(Array(MathMarkup.parse(source).enumerated()), id: \.offset) { item in
                switch item.element {
                case .text(let t):
                    Text(t).font(theme.writing(s))
                case .fraction(let top, let bottom):
                    FractionView(top: top, bottom: bottom, size: s, color: color)
                }
            }
        }
        .foregroundStyle(color)
        .lineLimit(1)
        .fixedSize()
    }
}

/// A stacked fraction with a hand-drawn bar.
struct FractionView: View {
    let top: String
    let bottom: String
    let size: CGFloat
    let color: Color

    @Environment(\.boardTheme) private var theme

    var body: some View {
        VStack(spacing: size * 0.04) {
            Text(top)
            SketchyUnderline(seed: (top + bottom).stableSeed, wave: 0.8)
                .stroke(color, style: StrokeStyle(lineWidth: max(1.5, size * 0.055), lineCap: .round))
                .frame(height: 1)
                .padding(.horizontal, -size * 0.06)
            Text(bottom)
        }
        .font(theme.writing(size * 0.72))
        .fixedSize()
        .padding(.horizontal, size * 0.12)
    }
}

/// Prose on the board (notes, statements). Wraps normally, unless it contains a
/// fraction, in which case it is laid out like math.
struct BoardProse: View {
    let source: String
    let size: CGFloat
    let color: Color
    var bold = false

    @Environment(\.boardTheme) private var theme

    var body: some View {
        if MathMarkup.parse(source).contains(where: { if case .fraction = $0 { true } else { false } }) {
            MathText(source: source, size: size, color: color)
        } else {
            Text(source)
                .font(theme.hand(size, bold: bold || !theme.isChalk, relativeTo: .body))
                .foregroundStyle(color)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(Pronunciation.spoken(source))
        }
    }
}
