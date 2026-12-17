import SwiftUI

@main
struct ChalkwiseApp: App {
    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

/// Loads the lessons once, picks the board theme for Light/Dark Mode, and
/// owns navigation: Home → a class's concepts → a lesson.
struct RootView: View {
    @State private var library: Result<LessonLibrary, Error> = Result { try LessonLibrary.bundled() }
    @State private var path: [Route] = []
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let theme = BoardTheme.forScheme(colorScheme)
        Group {
            switch library {
            case .success(let library):
                NavigationStack(path: $path) {
                    HomeBoardView(curriculum: library.curriculum)
                        .navigationDestination(for: Route.self) { route in
                            destination(route, in: library)
                        }
                }
                .task { Self.reportProblems(in: library) }
            case .failure(let error):
                ZStack {
                    BoardBackground()
                    Text("Couldn't open the lessons.\n\(String(describing: error))")
                        .font(theme.hand(20))
                        .foregroundStyle(theme.accent)
                        .multilineTextAlignment(.center)
                        .padding()
                }
            }
        }
        .environment(\.boardTheme, theme)
        .tint(theme.ink)
    }

    @ViewBuilder
    private func destination(_ route: Route, in library: LessonLibrary) -> some View {
        switch route {
        case .course(let id):
            if let course = library.curriculum.course(id: id) {
                ConceptsView(course: course)
            }
        case .lesson(let id):
            if let lesson = library.lessons[id] {
                LessonView(lesson: lesson)
            }
        }
    }

    /// In Debug builds, print any lesson that breaks the structural rules.
    private static func reportProblems(in library: LessonLibrary) {
        #if DEBUG
        for lesson in library.lessons.values {
            for problem in lesson.validationProblems() {
                print("⚠️ Lesson problem:", problem)
            }
        }
        #endif
    }
}
