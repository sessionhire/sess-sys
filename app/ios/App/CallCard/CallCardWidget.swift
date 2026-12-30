import ActivityKit
import SwiftUI
import WidgetKit

@main
struct CallCardBundle: WidgetBundle {
    var body: some Widget {
        CallCardWidget()
    }
}

/// The card on the Lock Screen, and the few characters of it round the camera on an iPhone with a Dynamic Island. Links in
/// it always open the app, by its own address, and the app does the rest (AppLinks in CallCards.swift).
struct CallCardWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CallCardAttributes.self) { context in
            CallCardView(words: words(context))
                .widgetURL(opens(context))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) {
                    CallCardView(words: words(context))
                }
            } compactLeading: {
                Text(leading(context))
                    .font(.caption.weight(.semibold))
            } compactTrailing: {
                Text(context.state.short)
                    .font(.caption.weight(.semibold))
                    .monospacedDigit()
            } minimal: {
                Text(context.state.short)
                    .font(.caption2.weight(.semibold))
                    .monospacedDigit()
                    .minimumScaleFactor(0.6)
            }
            .widgetURL(opens(context))
        }
    }

    private func leading(_ context: ActivityViewContext<CallCardAttributes>) -> String {
        switch context.state.state {
        case "here": return "On site"
        case "off": return "Job"
        default: return "Call"
        }
    }

    private func words(_ context: ActivityViewContext<CallCardAttributes>) -> CallCardWords {
        let s = context.state
        return CallCardWords(
            state: s.state, head: s.head, was: s.was, job: s.job, part: s.part, venue: s.venue, note: s.note, next: s.next, at: s.at,
            stale: context.isStale, directions: s.to.isEmpty ? nil : link("directions", "to", s.to))
    }

    private func opens(_ context: ActivityViewContext<CallCardAttributes>) -> URL? {
        link("open", "at", context.state.open)
    }

    private func link(_ host: String, _ name: String, _ value: String) -> URL? {
        var c = URLComponents()
        c.scheme = "com.sessionhire.app"
        c.host = host
        c.queryItems = [URLQueryItem(name: name, value: value)]
        return c.url
    }
}
