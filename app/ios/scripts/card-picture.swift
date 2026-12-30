import AppKit
import SwiftUI

/// Draws the Lock Screen's card (ADR 0346) into one picture, in both of the phone's looks, so a change to it can be seen
/// without a phone: swiftc -parse-as-library CallCardView.swift card-picture.swift -o card-picture && ./card-picture out.png
private func card(_ state: String, _ head: String, was: String = "", venue: String = "", note: String = "", next: String = "Next: Thu, call 14:00, same place", stale: Bool = false) -> CallCardWords {
    CallCardWords(
        state: state, head: head, was: was, job: "Harbour Lights", part: "Load in · Audio tech", venue: venue, note: note, next: next, at: "05:30", stale: stale,
        directions: venue.isEmpty ? nil : URL(string: "https://example.com"))
}

private let cards = [
    card("call", "Call 07:30", venue: "RDS Main Hall"),
    card("call", "Call 09:00", was: "07:30", venue: "Now at Leopardstown Racecourse Pavilion"),
    card("here", "On site since 08:52", note: "Finish about 18:00"),
    card("off", "Not going ahead", note: "The 07:30 call is off. Ring the office if you're already on your way.", next: ""),
    card("call", "Call 07:30", venue: "RDS Main Hall", stale: true),
]

private struct Sheet: View {
    var scheme: ColorScheme
    var body: some View {
        VStack(spacing: 16) {
            ForEach(0..<cards.count, id: \.self) { i in
                CallCardView(words: cards[i], pressable: false)
                    .frame(width: 370)
                    .background(scheme == .dark ? Color(white: 0.13) : Color(white: 0.96), in: RoundedRectangle(cornerRadius: 24))
            }
        }
        .padding(24)
        .background(scheme == .dark ? Color(red: 0.05, green: 0.08, blue: 0.16) : Color(red: 0.55, green: 0.66, blue: 0.78))
        .environment(\.colorScheme, scheme)
    }
}

@main
struct Picture {
    @MainActor
    static func main() throws {
        let renderer = ImageRenderer(content: HStack(spacing: 0) { Sheet(scheme: .light); Sheet(scheme: .dark) })
        renderer.scale = 2
        guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else { fatalError("Nothing was drawn") }
        try png.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
    }
}
