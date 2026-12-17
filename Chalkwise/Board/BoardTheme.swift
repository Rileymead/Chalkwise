import SwiftUI

/// Colours and handwriting for the board.
///
/// Light Mode is a whiteboard with marker colours. Dark Mode is a slate
/// chalkboard with chalk colours. Every board view reads the theme from the
/// environment, so no view hard-codes a colour.
struct BoardTheme: Sendable {
    /// Top and bottom of the board surface gradient.
    let surfaceTop: Color
    let surfaceBottom: Color
    /// The board's frame (aluminium on a whiteboard, wood on a chalkboard).
    let frame: Color
    /// Main writing colour.
    let ink: Color
    /// Margin notes and highlights.
    let accent: Color
    /// Answers and "correct" ticks.
    let correct: Color
    /// Grid lines, smudges and other quiet marks.
    let faint: Color
    /// The think-prompt sticky note.
    let note: Color
    let noteInk: Color
    /// Handwriting fonts that ship with iOS (no bundled or downloaded fonts).
    let fontName: String
    let boldFontName: String
    let isChalk: Bool

    func hand(_ size: CGFloat, bold: Bool = false, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom(bold ? boldFontName : fontName, size: size, relativeTo: style)
    }

    /// The main writing on the board: a bold marker stroke on a whiteboard,
    /// regular chalk on a chalkboard (bold chalk looks heavy).
    func writing(_ size: CGFloat, relativeTo style: Font.TextStyle = .title) -> Font {
        hand(size, bold: !isChalk, relativeTo: style)
    }

    static let whiteboard = BoardTheme(
        surfaceTop: Color(hex: 0xFBFBF8),
        surfaceBottom: Color(hex: 0xEDEEEA),
        frame: Color(hex: 0xC3C8CE),
        ink: Color(hex: 0x1F3A8A),          // blue marker
        accent: Color(hex: 0xC2362F),       // red marker
        correct: Color(hex: 0x23794A),      // green marker
        faint: Color(hex: 0x1F3A8A).opacity(0.13),
        note: Color(hex: 0xFFF1A8),
        noteInk: Color(hex: 0x3B3520),
        fontName: "Noteworthy-Light",
        boldFontName: "Noteworthy-Bold",
        isChalk: false)

    static let chalkboard = BoardTheme(
        surfaceTop: Color(hex: 0x26332E),
        surfaceBottom: Color(hex: 0x1B2521),
        frame: Color(hex: 0x5B4431),
        ink: Color(hex: 0xF2F0E6),          // white chalk
        accent: Color(hex: 0xF5D27A),       // yellow chalk
        correct: Color(hex: 0xA6E4C0),      // mint chalk
        faint: Color.white.opacity(0.10),
        note: Color(hex: 0x2F3D37),
        noteInk: Color(hex: 0xF5D27A),
        fontName: "ChalkboardSE-Regular",
        boldFontName: "ChalkboardSE-Bold",
        isChalk: true)

    static func forScheme(_ scheme: ColorScheme) -> BoardTheme {
        scheme == .dark ? .chalkboard : .whiteboard
    }
}

extension EnvironmentValues {
    @Entry var boardTheme: BoardTheme = .whiteboard
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255,
                  opacity: 1)
    }
}

/// Text sizes for the board, scaled for iPad and for the user's Dynamic Type setting.
struct BoardMetrics {
    let math: CGFloat
    var note: CGFloat { math * 0.62 }
    var text: CGFloat { math * 0.72 }
    var lineSpacing: CGFloat { math * 0.55 }
    var graphHeight: CGFloat { math * 8 }

    init(base: CGFloat, isRegularWidth: Bool) {
        math = isRegularWidth ? base * 1.3 : base
    }
}
