import SwiftUI

/// What the card says, without Apple's Live Activity parts, so a picture of it can be made on a Mac as it's checked
/// (app/ios/scripts/card-picture.swift).
struct CallCardWords {
    var state: String
    var head: String
    var was: String
    var job: String
    var part: String
    var venue: String
    var note: String
    var next: String
    var at: String
    var stale: Bool
    /// Opens the map at the venue, through the app.
    var directions: URL?
}

/// The card on the Lock Screen: which job, then the one big line, then where and what's after. The phone's own type and
/// greys, which it keeps readable over any wallpaper; the time is what's read from a bag strap away.
struct CallCardView: View {
    var words: CallCardWords
    /// Off for the picture: a Mac draws a link as a sign that it can't.
    var pressable = true

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(words.part.isEmpty ? words.job : "\(words.job) · \(words.part)")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(words.head)
                            .font(.title.weight(.semibold))
                            .monospacedDigit()
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                            // Smaller only when the line is too long, never to save height: the time is what's read first.
                            .fixedSize(horizontal: false, vertical: true)
                        if !words.was.isEmpty {
                            Text("was \(words.was)")
                                .font(.subheadline)
                                .monospacedDigit()
                                .foregroundStyle(.secondary)
                        }
                    }
                    if !words.venue.isEmpty {
                        Text(words.venue).font(.subheadline).lineLimit(1)
                    }
                    if !words.note.isEmpty {
                        Text(words.note).font(.subheadline).lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
                if let directions = words.directions {
                    if pressable {
                        Link(destination: directions) { directionsLabel }.foregroundStyle(.primary)
                    } else {
                        directionsLabel
                    }
                }
            }
            if words.stale {
                Text("Last updated \(words.at). Open the app to check.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            } else if !words.next.isEmpty {
                Text(words.next)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
    }

    private var directionsLabel: some View {
        Text("Directions")
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .background(.quaternary, in: Capsule())
    }
}
