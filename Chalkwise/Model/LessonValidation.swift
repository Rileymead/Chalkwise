import Foundation

/// Structural rules every lesson must follow. The tests run these on every lesson
/// file, and the app logs them in Debug builds, so a malformed lesson is caught
/// before a learner sees it.
extension Lesson {
    func validationProblems() -> [String] {
        var problems: [String] = []
        func report(_ message: String) { problems.append("\(id): \(message)") }

        // Order: exactly one basic problem first, then exactly one rule, then challenges.
        let kinds = segments.map(\.kind)
        if kinds.first != .basic { report("first segment must be the basic problem") }
        if kinds.count < 2 || kinds[1] != .rule { report("second segment must be the rule") }
        if kinds.filter({ $0 == .basic }).count != 1 { report("needs exactly one basic segment") }
        if kinds.filter({ $0 == .rule }).count != 1 { report("needs exactly one rule segment") }
        if kinds.dropFirst(2).contains(where: { $0 != .challenge }) {
            report("everything after the rule must be a challenge")
        }

        let ids = segments.map(\.id)
        if Set(ids).count != ids.count { report("segment ids must be unique") }

        for segment in segments {
            let place = "segment '\(segment.id)'"
            if segment.steps.isEmpty { report("\(place) has no steps") }
            // Nothing has been shown yet, so there is nothing to think about.
            if segment.steps.first?.pauseBefore == true {
                report("\(place): the first step can't pause before it")
            }
            // Problems are worked step by step, so they must stop and ask at least once.
            if segment.kind != .rule && !segment.steps.contains(where: \.pauseBefore) {
                report("\(place) never pauses to ask what comes next")
            }
            if segment.kind != .rule && segment.verify == nil {
                report("\(place) has no verification values for its math")
            }
            for (s, step) in segment.steps.enumerated() {
                if step.beats.isEmpty { report("\(place) step \(s) has no beats") }
                if step.prompt?.trimmingCharacters(in: .whitespaces).isEmpty == true {
                    report("\(place) step \(s) has an empty prompt")
                }
                for (b, beat) in step.beats.enumerated()
                where beat.say.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    report("\(place) step \(s) beat \(b) has no narration")
                }
            }
            // Every problem ends by writing its answer.
            if segment.kind != .rule {
                let items = segment.steps.flatMap(\.beats).compactMap(\.write)
                if !items.contains(where: { if case .answer = $0 { true } else { false } }) {
                    report("\(place) never writes an answer")
                }
            }
        }
        return problems
    }
}
