import SwiftUI

/// The lesson's parts (Problem · Rule · Harder 1 · Harder 2), showing where the
/// learner is and what they've finished. Tap a part to jump to it.
///
/// On iPad (regular width) it is a sidebar; on iPhone it is a compact strip.
struct LessonOutline: View {
    enum Style { case sidebar, strip }

    let player: LessonPlayer
    let style: Style

    @Environment(\.boardTheme) private var theme

    private func label(for index: Int) -> String {
        let segment = player.lesson.segments[index]
        switch segment.kind {
        case .basic: return "Problem"
        case .rule: return "Rule"
        case .challenge:
            let n = player.lesson.segments[...index].filter { $0.kind == .challenge }.count
            return "Harder \(n)"
        }
    }

    var body: some View {
        switch style {
        case .sidebar: sidebar
        case .strip: strip
        }
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(player.lesson.title)
                .font(theme.writing(30, relativeTo: .largeTitle))
                .foregroundStyle(theme.ink)
            Text(player.lesson.summary)
                .font(theme.hand(17, relativeTo: .body))
                .foregroundStyle(theme.ink.opacity(0.7))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.bottom, 8)

            ForEach(player.lesson.segments.indices, id: \.self) { index in
                let segment = player.lesson.segments[index]
                Button {
                    player.start(segment: index)
                } label: {
                    HStack(alignment: .top, spacing: 10) {
                        statusIcon(index)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(label(for: index))
                                .font(theme.hand(19, bold: true))
                            Text(segment.title)
                                .font(theme.hand(15))
                                .opacity(0.75)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .foregroundStyle(theme.ink.opacity(index == player.segmentIndex ? 1 : 0.6))
                    .padding(.vertical, 8)
                    .padding(.horizontal, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background {
                        if index == player.segmentIndex {
                            SketchyRect(seed: index &+ 11).stroke(theme.ink.opacity(0.5), lineWidth: 1.6)
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("\(label(for: index)): \(segment.title)")
                .accessibilityAddTraits(index == player.segmentIndex ? .isSelected : [])
            }
            Spacer()
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
    }

    private var strip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(player.lesson.segments.indices, id: \.self) { index in
                    let current = index == player.segmentIndex
                    Button {
                        player.start(segment: index)
                    } label: {
                        HStack(spacing: 5) {
                            if player.completedSegments.contains(index) {
                                Image(systemName: "checkmark").font(.system(size: 11, weight: .bold))
                            }
                            Text(label(for: index)).font(theme.hand(16, bold: current))
                        }
                        .foregroundStyle(theme.ink.opacity(current ? 1 : 0.6))
                        .padding(.horizontal, 12)
                        .frame(minHeight: 36)
                        .background {
                            if current {
                                SketchyRect(seed: index &+ 11, cornerRadius: 16)
                                    .stroke(theme.ink.opacity(0.55), lineWidth: 1.6)
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(label(for: index)): \(player.lesson.segments[index].title)")
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 4)
        }
    }

    @ViewBuilder
    private func statusIcon(_ index: Int) -> some View {
        if player.completedSegments.contains(index) {
            Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.correct)
        } else if index == player.segmentIndex {
            Image(systemName: "pencil.circle.fill")
        } else {
            Image(systemName: "circle")
        }
    }
}
