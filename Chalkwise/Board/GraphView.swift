import SwiftUI

/// A small hand-drawn coordinate grid. As `progress` goes from 0 to 1 it is
/// "drawn" in order: grid and axes, then each point, then the line, then the
/// rise/run legs, so it builds up while the tutor talks about it.
///
/// It conforms to `Animatable`, so SwiftUI redraws the Canvas at every frame
/// in between progress updates instead of jumping.
struct GraphView: View, Animatable {
    let spec: GraphSpec
    var progress: Double
    let labelSize: CGFloat

    @Environment(\.boardTheme) private var theme

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    private var xSpan: Double { spec.xMax - spec.xMin }
    private var ySpan: Double { spec.yMax - spec.yMin }

    var body: some View {
        Canvas { context, size in
            draw(in: &context, size: size)
        }
        .aspectRatio(CGFloat(xSpan / ySpan), contentMode: .fit)
        .accessibilityElement()
        .accessibilityLabel(accessibilityDescription)
    }

    /// 0…1 progress through one stage of the drawing.
    private func stage(_ start: Double, _ end: Double) -> Double {
        min(max((progress - start) / (end - start), 0), 1)
    }

    private func draw(in context: inout GraphicsContext, size: CGSize) {
        let pad: CGFloat = labelSize * 0.9
        let plot = CGRect(x: pad, y: pad * 0.4, width: size.width - pad * 1.4, height: size.height - pad * 1.4)
        func point(_ x: Double, _ y: Double) -> CGPoint {
            CGPoint(x: plot.minX + CGFloat((x - spec.xMin) / xSpan) * plot.width,
                    y: plot.maxY - CGFloat((y - spec.yMin) / ySpan) * plot.height)
        }
        let ink = theme.ink
        let roundStroke = { (w: CGFloat) in StrokeStyle(lineWidth: w, lineCap: .round, lineJoin: .round) }

        // 1. Grid and axes
        let gridAlpha = stage(0, 0.15)
        var grid = Path()
        for x in Int(spec.xMin.rounded(.up))...Int(spec.xMax.rounded(.down)) {
            grid.move(to: point(Double(x), spec.yMin)); grid.addLine(to: point(Double(x), spec.yMax))
        }
        for y in Int(spec.yMin.rounded(.up))...Int(spec.yMax.rounded(.down)) {
            grid.move(to: point(spec.xMin, Double(y))); grid.addLine(to: point(spec.xMax, Double(y)))
        }
        context.stroke(grid, with: .color(theme.faint.opacity(gridAlpha)), lineWidth: 1)

        var axes = Path()
        if spec.yMin <= 0 && spec.yMax >= 0 {
            axes.move(to: point(spec.xMin, 0)); axes.addLine(to: point(spec.xMax, 0))
        }
        if spec.xMin <= 0 && spec.xMax >= 0 {
            axes.move(to: point(0, spec.yMin)); axes.addLine(to: point(0, spec.yMax))
        }
        context.stroke(axes, with: .color(ink.opacity(0.55 * gridAlpha)), style: roundStroke(1.6))

        // Axis numbers (skip 0 and keep them sparse)
        let font = theme.hand(labelSize * 0.62)
        for x in Int(spec.xMin.rounded(.up))...Int(spec.xMax.rounded(.down)) where x != 0 && x % 2 == 0 {
            let y = (spec.yMin <= 0 && spec.yMax >= 0) ? 0 : spec.yMin
            context.draw(Text("\(x)").font(font).foregroundStyle(ink.opacity(0.5 * gridAlpha)),
                         at: point(Double(x), y) + CGPoint(x: 0, y: labelSize * 0.45))
        }
        for y in Int(spec.yMin.rounded(.up))...Int(spec.yMax.rounded(.down)) where y != 0 && y % 2 == 0 {
            let x = (spec.xMin <= 0 && spec.xMax >= 0) ? 0 : spec.xMin
            context.draw(Text("\(y)").font(font).foregroundStyle(ink.opacity(0.5 * gridAlpha)),
                         at: point(x, Double(y)) + CGPoint(x: -labelSize * 0.45, y: 0))
        }

        // 2. The line through the first two points, extended across the grid
        if spec.drawLine, spec.points.count >= 2 {
            let a = spec.points[0]
            let ends: (CGPoint, CGPoint)
            if let m = spec.slope {
                // Clip y = m(x − a.x) + a.y to the visible box.
                var xs = [spec.xMin, spec.xMax]
                if m != 0 {
                    xs[0] = max(xs[0], min((spec.yMin - a.y) / m + a.x, (spec.yMax - a.y) / m + a.x))
                    xs[1] = min(xs[1], max((spec.yMin - a.y) / m + a.x, (spec.yMax - a.y) / m + a.x))
                }
                ends = (point(xs[0], m * (xs[0] - a.x) + a.y), point(xs[1], m * (xs[1] - a.x) + a.y))
            } else {
                ends = (point(a.x, spec.yMin), point(a.x, spec.yMax))
            }
            let t = stage(0.45, 0.8)
            if t > 0 {
                var line = Path()
                line.move(to: ends.0)
                line.addLine(to: ends.0 + (ends.1 - ends.0) * t)
                context.stroke(line, with: .color(ink.opacity(0.9)), style: roundStroke(2.4))
            }
        }

        // 3. Rise and run between the first two points
        if spec.showRiseRun, spec.points.count >= 2 {
            let a = spec.points[0], b = spec.points[1]
            let corner = point(b.x, a.y)
            let runT = stage(0.8, 0.9), riseT = stage(0.9, 1.0)
            let dash = StrokeStyle(lineWidth: 2, lineCap: .round, dash: [5, 6])
            if runT > 0 {
                var run = Path()
                run.move(to: point(a.x, a.y))
                run.addLine(to: point(a.x, a.y) + (corner - point(a.x, a.y)) * runT)
                context.stroke(run, with: .color(theme.accent), style: dash)
                context.draw(Text("run \(Self.format(b.x - a.x))").font(font).foregroundStyle(theme.accent.opacity(runT)),
                             at: CGPoint(x: (point(a.x, a.y).x + corner.x) / 2,
                                         y: corner.y + (b.y > a.y ? labelSize * 0.5 : -labelSize * 0.5)))
            }
            if riseT > 0 {
                var rise = Path()
                rise.move(to: corner)
                rise.addLine(to: corner + (point(b.x, b.y) - corner) * riseT)
                context.stroke(rise, with: .color(theme.accent), style: dash)
                context.draw(Text("rise \(Self.format(b.y - a.y))").font(font).foregroundStyle(theme.accent.opacity(riseT)),
                             at: CGPoint(x: corner.x + labelSize * 1.5, y: (corner.y + point(b.x, b.y).y) / 2))
            }
        }

        // 4. Points (drawn last so they sit on top), each with its coordinates
        for (i, p) in spec.points.enumerated() {
            let t = stage(0.2 + Double(i) * 0.12, 0.3 + Double(i) * 0.12)
            guard t > 0 else { continue }
            let c = point(p.x, p.y)
            let r: CGFloat = 5.5
            context.fill(Path(ellipseIn: CGRect(x: c.x - r, y: c.y - r, width: 2 * r, height: 2 * r)),
                         with: .color(theme.correct.opacity(t)))
            context.draw(Text("(\(Self.format(p.x)), \(Self.format(p.y)))").font(font)
                            .foregroundStyle(ink.opacity(t)),
                         at: c + CGPoint(x: 0, y: -labelSize * 0.55))
        }
    }

    /// "2" rather than "2.0"; real minus sign for negatives.
    static func format(_ v: Double) -> String {
        let text = v == v.rounded() ? String(Int(v)) : String(format: "%.1f", v)
        return text.replacingOccurrences(of: "-", with: "−")
    }

    private var accessibilityDescription: String {
        let pts = spec.points.map { "(\(Self.format($0.x)), \(Self.format($0.y)))" }.joined(separator: " and ")
        var text = "Graph of points \(pts)"
        if spec.drawLine { text += ", with the line through them" }
        if let m = spec.slope, spec.showRiseRun {
            text += ". Rise \(Self.format(spec.points[1].y - spec.points[0].y)), run \(Self.format(spec.points[1].x - spec.points[0].x)), slope \(Self.format(m))"
        }
        return Pronunciation.spoken(text)
    }
}

private extension CGPoint {
    static func + (l: CGPoint, r: CGPoint) -> CGPoint { CGPoint(x: l.x + r.x, y: l.y + r.y) }
    static func - (l: CGPoint, r: CGPoint) -> CGPoint { CGPoint(x: l.x - r.x, y: l.y - r.y) }
    static func * (l: CGPoint, r: Double) -> CGPoint { CGPoint(x: l.x * r, y: l.y * r) }
}
