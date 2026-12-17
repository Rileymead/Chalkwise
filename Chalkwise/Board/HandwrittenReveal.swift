import SwiftUI

/// Reveals a view from left to right, as if it were being written, by masking
/// it with a soft-edged band that grows with `progress` (0…1).
///
/// `LessonPlayer` feeds `progress` from the voice, so a line is written at the
/// same pace as the sentence about it. Speech progress arrives a word at a time,
/// so the change is animated to make the "pen" glide instead of jump.
/// With Reduce Motion on, the line fades in instead.
struct HandwrittenReveal: ViewModifier {
    let progress: Double
    var animation: Animation? = .linear(duration: 0.35)
    /// Width of the soft "wet ink" edge, in points.
    var edge: CGFloat = 28

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @ViewBuilder
    func body(content: Content) -> some View {
        if reduceMotion {
            content
                .opacity(progress > 0 ? 1 : 0)
                .animation(.easeIn(duration: 0.3), value: progress > 0)
        } else {
            content
                .mask(alignment: .leading) {
                    GeometryReader { geo in
                        let full = geo.size.width + edge
                        let shown = full * min(max(progress, 0), 1)
                        LinearGradient(
                            stops: [
                                .init(color: .black, location: 0),
                                .init(color: .black, location: shown > 0 ? max(0, 1 - edge / shown) : 0),
                                .init(color: .clear, location: 1),
                            ],
                            startPoint: .leading, endPoint: .trailing)
                        .frame(width: shown, height: geo.size.height)
                    }
                }
                .animation(animation, value: progress)
        }
    }
}

extension View {
    func handwritten(progress: Double, animation: Animation? = .linear(duration: 0.35)) -> some View {
        modifier(HandwrittenReveal(progress: progress, animation: animation))
    }
}
