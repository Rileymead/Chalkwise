import SwiftUI

/// Where a tap on the board takes you.
enum Route: Hashable {
    case course(String)
    case lesson(String)
}

/// The home screen: a whiteboard with every class written on it.
/// Available classes are outlined in marker; the rest say "Coming soon".
struct HomeBoardView: View {
    let curriculum: Curriculum

    @Environment(\.boardTheme) private var theme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var appeared = false

    private var isRegular: Bool { horizontalSizeClass == .regular }

    var body: some View {
        ZStack {
            BoardBackground()
            ScrollView {
                VStack(alignment: .leading, spacing: isRegular ? 34 : 24) {
                    header
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: isRegular ? 220 : 150), spacing: isRegular ? 22 : 14)],
                              alignment: .leading, spacing: isRegular ? 22 : 14) {
                        ForEach(Array(curriculum.courses.enumerated()), id: \.element.id) { item in
                            CourseTopic(course: item.element, isRegular: isRegular)
                                .handwritten(progress: appeared ? 1 : 0,
                                             animation: .easeOut(duration: 0.55).delay(0.15 + Double(item.offset) * 0.07))
                        }
                    }
                    hint
                }
                .padding(.horizontal, isRegular ? 56 : 24)
                .padding(.vertical, isRegular ? 40 : 20)
                .frame(maxWidth: 1100, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
        }
        .toolbar(.hidden, for: .navigationBar)
        .onAppear { appeared = true }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Chalkwise")
                .font(theme.writing(isRegular ? 64 : 46, relativeTo: .largeTitle))
                .foregroundStyle(theme.ink)
                .overlay(alignment: .bottomLeading) {
                    SketchyUnderline(seed: 3, wave: 2.5)
                        .stroke(theme.accent, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                        .frame(height: 1)
                        .offset(y: 2)
                }
                .accessibilityAddTraits(.isHeader)
            Text("A patient math tutor who thinks out loud. Pick a class.")
                .font(theme.hand(isRegular ? 22 : 18, relativeTo: .title3))
                .foregroundStyle(theme.ink.opacity(0.7))
                .padding(.top, 8)
        }
        .handwritten(progress: appeared ? 1 : 0, animation: .easeOut(duration: 0.7))
    }

    private var hint: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text("→")
            Text("New here? Try Algebra, then Linear equations. The first problem takes about two minutes.")
                .fixedSize(horizontal: false, vertical: true)
        }
        .font(theme.hand(isRegular ? 18 : 15, relativeTo: .footnote))
        .foregroundStyle(theme.accent)
        .handwritten(progress: appeared ? 1 : 0, animation: .easeOut(duration: 0.6).delay(0.9))
    }
}

/// One class on the home board.
private struct CourseTopic: View {
    let course: Course
    let isRegular: Bool

    @Environment(\.boardTheme) private var theme

    var body: some View {
        if course.isAvailable {
            NavigationLink(value: Route.course(course.id)) { label }
                .buttonStyle(.plain)
                .accessibilityHint("Shows this class's concepts")
        } else {
            label
                .accessibilityElement(children: .combine)
                .accessibilityLabel("\(course.title), coming soon")
        }
    }

    private var label: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(course.title)
                .font(theme.writing(isRegular ? 28 : 22, relativeTo: .title2))
                .foregroundStyle(course.isAvailable ? theme.ink : theme.ink.opacity(0.38))
                .lineLimit(2)
                .minimumScaleFactor(0.8)
                .multilineTextAlignment(.leading)
            Text(course.isAvailable ? course.tagline : "Coming soon")
                .font(theme.hand(isRegular ? 16 : 14, relativeTo: .caption))
                .foregroundStyle(course.isAvailable ? theme.accent : theme.ink.opacity(0.35))
        }
        .frame(maxWidth: .infinity, minHeight: isRegular ? 104 : 86, alignment: .leading)
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
        .handStroke(SketchyRect(seed: course.id.stableSeed),
                    color: course.isAvailable ? theme.ink : theme.ink.opacity(0.22),
                    width: course.isAvailable ? 2.4 : 1.4,
                    dashed: !course.isAvailable, theme: theme)
    }
}
