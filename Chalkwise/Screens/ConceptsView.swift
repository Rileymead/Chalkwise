import SwiftUI

/// A class broken into its concepts, written as a numbered list on the board.
struct ConceptsView: View {
    let course: Course

    @Environment(\.boardTheme) private var theme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var appeared = false

    private var isRegular: Bool { horizontalSizeClass == .regular }

    var body: some View {
        ZStack {
            BoardBackground()
            ScrollView {
                VStack(alignment: .leading, spacing: isRegular ? 26 : 18) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(course.title)
                            .font(theme.writing(isRegular ? 54 : 40, relativeTo: .largeTitle))
                            .foregroundStyle(theme.ink)
                            .accessibilityAddTraits(.isHeader)
                        Text(course.tagline)
                            .font(theme.hand(isRegular ? 20 : 17, relativeTo: .title3))
                            .foregroundStyle(theme.accent)
                    }
                    .handwritten(progress: appeared ? 1 : 0, animation: .easeOut(duration: 0.5))
                    .padding(.bottom, 6)

                    ForEach(Array(course.concepts.enumerated()), id: \.element.id) { item in
                        ConceptRow(number: item.offset + 1, concept: item.element, isRegular: isRegular)
                            .handwritten(progress: appeared ? 1 : 0,
                                         animation: .easeOut(duration: 0.5).delay(0.15 + Double(item.offset) * 0.1))
                    }
                }
                .padding(.horizontal, isRegular ? 56 : 24)
                .padding(.vertical, isRegular ? 32 : 16)
                .frame(maxWidth: 820, alignment: .leading)
                .frame(maxWidth: .infinity, alignment: isRegular ? .center : .leading)
            }
            .scrollIndicators(.hidden)
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .onAppear { appeared = true }
    }
}

private struct ConceptRow: View {
    let number: Int
    let concept: Concept
    let isRegular: Bool

    @Environment(\.boardTheme) private var theme

    var body: some View {
        if let lesson = concept.lesson {
            NavigationLink(value: Route.lesson(lesson)) { row }
                .buttonStyle(.plain)
                .accessibilityHint("Starts the lesson")
        } else {
            row
                .accessibilityElement(children: .combine)
                .accessibilityLabel("\(concept.title), coming soon")
        }
    }

    private var row: some View {
        HStack(alignment: .firstTextBaseline, spacing: 14) {
            Text("\(number).")
                .font(theme.writing(isRegular ? 30 : 24))
                .foregroundStyle(theme.accent.opacity(concept.isAvailable ? 1 : 0.4))
            VStack(alignment: .leading, spacing: 4) {
                Text(concept.title)
                    .font(theme.writing(isRegular ? 30 : 24, relativeTo: .title2))
                    .foregroundStyle(theme.ink.opacity(concept.isAvailable ? 1 : 0.38))
                    .overlay(alignment: .bottom) {
                        if concept.isAvailable {
                            SketchyUnderline(seed: concept.id.stableSeed)
                                .stroke(theme.ink.opacity(0.4), lineWidth: 1.6)
                                .frame(height: 1)
                                .offset(y: 2)
                        }
                    }
                Text(concept.isAvailable ? concept.blurb : "Coming soon")
                    .font(theme.hand(isRegular ? 18 : 15, relativeTo: .body))
                    .foregroundStyle(theme.ink.opacity(concept.isAvailable ? 0.7 : 0.35))
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            if concept.isAvailable {
                Image(systemName: "arrow.right")
                    .font(.system(size: isRegular ? 22 : 18, weight: .semibold))
                    .foregroundStyle(theme.ink)
            }
        }
        .padding(.vertical, 8)
        .contentShape(Rectangle())
    }
}
