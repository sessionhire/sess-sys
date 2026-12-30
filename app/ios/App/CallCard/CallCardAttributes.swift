import ActivityKit

/// Today's job on the Lock Screen (ADR 0346), as the server sends it (server/src/push/apns.ts). The words are worked out
/// there once for every phone (shared/src/day-card.ts, DayCardFace), so these names are the ones it writes. In the app and
/// in the part that draws the card alike. The phone finds it by its name, CallCardAttributes: renamed, no card would start.
@available(iOS 16.1, *)
struct CallCardAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        /// "call" before they're there, "here" after, "off" when it isn't going ahead for them.
        var state: String
        var head: String
        var short: String
        var was: String
        var job: String
        var part: String
        var venue: String
        var note: String
        var next: String
        /// The venue's pin, "53.3283,-6.2297"; empty for no Directions.
        var to: String
        /// When it was last right, "05:30".
        var at: String
        /// Where tapping it goes in the app.
        var open: String
        /// When it's over, in seconds since 1970.
        var until: Double
    }

    var id: String
    /// What lets the app say which token changes this card, and nothing else.
    var key: String
}
