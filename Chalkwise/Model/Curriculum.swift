import Foundation

/// The list of classes and their concepts, loaded from `curriculum.json`.
///
/// A concept with a `lesson` id is playable. A concept without one, or a
/// course with no playable concepts, shows as "Coming soon".
struct Curriculum: Codable, Hashable, Sendable {
    let courses: [Course]

    func course(id: String) -> Course? { courses.first { $0.id == id } }
}

struct Course: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    /// One short line shown under the class name.
    let tagline: String
    let concepts: [Concept]

    var isAvailable: Bool { concepts.contains { $0.isAvailable } }
}

struct Concept: Codable, Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let blurb: String
    /// The id of the lesson file that teaches this concept, or `nil` if coming soon.
    let lesson: String?

    var isAvailable: Bool { lesson != nil }
}
