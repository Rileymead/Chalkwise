import SwiftUI

/// The board surface: a soft gradient, faint smudges left by old erasing,
/// a sheen (whiteboard) or chalk dust (chalkboard), and a thin frame.
struct BoardBackground: View {
    @Environment(\.boardTheme) private var theme

    var body: some View {
        ZStack {
            LinearGradient(colors: [theme.surfaceTop, theme.surfaceBottom],
                           startPoint: .top, endPoint: .bottom)

            Canvas { context, size in
                var rng = SeededRandom(seed: 7)

                // Ghosts of earlier lessons that were never quite erased.
                context.addFilter(.blur(radius: 28))
                for _ in 0..<7 {
                    let w = size.width * CGFloat.random(in: 0.15...0.4, using: &rng)
                    let h = w * CGFloat.random(in: 0.18...0.35, using: &rng)
                    let rect = CGRect(x: CGFloat.random(in: 0...size.width, using: &rng) - w / 2,
                                      y: CGFloat.random(in: 0...size.height, using: &rng) - h / 2,
                                      width: w, height: h)
                    context.fill(Path(ellipseIn: rect), with: .color(theme.faint.opacity(0.55)))
                }
            }

            if theme.isChalk {
                ChalkDust()
            } else {
                // Light catching the glossy surface.
                LinearGradient(colors: [.white.opacity(0.7), .white.opacity(0)],
                               startPoint: .topLeading, endPoint: UnitPoint(x: 0.55, y: 0.45))
                    .blendMode(.softLight)
            }
        }
        .overlay {
            Rectangle()
                .strokeBorder(theme.frame, lineWidth: 5)
                .overlay(Rectangle().strokeBorder(.black.opacity(0.08), lineWidth: 1).padding(5))
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
}

/// Faint specks of chalk dust. Drawn once with a fixed seed so it never flickers.
private struct ChalkDust: View {
    var body: some View {
        Canvas { context, size in
            var rng = SeededRandom(seed: 42)
            let count = Int(size.width * size.height / 900)
            for _ in 0..<count {
                let d = CGFloat.random(in: 0.6...1.8, using: &rng)
                let rect = CGRect(x: CGFloat.random(in: 0...size.width, using: &rng),
                                  y: CGFloat.random(in: 0...size.height, using: &rng),
                                  width: d, height: d)
                context.fill(Path(ellipseIn: rect),
                             with: .color(.white.opacity(Double.random(in: 0.02...0.09, using: &rng))))
            }
        }
        .drawingGroup()
    }
}
