import Foundation

/// Loads the curriculum and every lesson from JSON files bundled with the app.
/// Nothing is fetched from the network.
///
/// To add a lesson: drop a `lesson-<id>.json` file into Content/Lessons and point
/// a concept's `"lesson"` at `<id>` in curriculum.json. No Swift changes needed.
struct LessonLibrary: Sendable {
    enum LoadError: Error, CustomStringConvertible {
        case missingCurriculum
        case duplicateLesson(String)

        var description: String {
            switch self {
            case .missingCurriculum: "curriculum.json was not found in the app bundle"
            case .duplicateLesson(let id): "two lesson files use the id '\(id)'"
            }
        }
    }

    let curriculum: Curriculum
    let lessons: [String: Lesson]

    func lesson(for concept: Concept) -> Lesson? {
        concept.lesson.flatMap { lessons[$0] }
    }

    /// Decodes a library from raw JSON. Used by `bundled()` and by tests.
    init(curriculumJSON: Data, lessonJSON: [Data]) throws {
        let decoder = JSONDecoder()
        curriculum = try decoder.decode(Curriculum.self, from: curriculumJSON)
        var byID: [String: Lesson] = [:]
        for data in lessonJSON {
            let lesson = try decoder.decode(Lesson.self, from: data)
            guard byID[lesson.id] == nil else { throw LoadError.duplicateLesson(lesson.id) }
            byID[lesson.id] = lesson
        }
        lessons = byID
    }

    /// Loads `curriculum.json` and every `lesson-*.json` from the bundle.
    static func bundled(in bundle: Bundle = .chalkwiseResources) throws -> LessonLibrary {
        // Xcode normally copies resources to the bundle's top level; a Swift package
        // may keep the "Lessons" folder. Look in both places.
        let folder = [nil, "Lessons"].first { bundle.url(forResource: "curriculum", withExtension: "json", subdirectory: $0) != nil }
        guard let folder,
              let curriculumURL = bundle.url(forResource: "curriculum", withExtension: "json", subdirectory: folder) else {
            throw LoadError.missingCurriculum
        }
        // Lessons sit next to curriculum.json.
        let lessonURLs = try FileManager.default
            .contentsOfDirectory(at: curriculumURL.deletingLastPathComponent(), includingPropertiesForKeys: nil)
            .filter { $0.lastPathComponent.hasPrefix("lesson-") && $0.pathExtension == "json" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
        return try LessonLibrary(
            curriculumJSON: try Data(contentsOf: curriculumURL),
            lessonJSON: try lessonURLs.map { try Data(contentsOf: $0) })
    }
}

extension Bundle {
    /// Where the lesson files live. In the app that is the main bundle; when this
    /// code is built as a Swift package (for running the tests on Linux), it is
    /// the package's resource bundle.
    static var chalkwiseResources: Bundle {
        #if SWIFT_PACKAGE
        return .module
        #else
        return .main
        #endif
    }
}
