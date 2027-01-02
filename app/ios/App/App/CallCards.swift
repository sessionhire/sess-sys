import ActivityKit
import Capacitor
import UIKit

/// Today's job on the Lock Screen (ADR 0346). The server puts the card up, changes it and takes it down, through Apple,
/// with the app closed. The app's own part is small: it says which token a card may be started by (the page passes that on
/// with the phone's, web/src/native.ts), and when one goes up the phone wakes it for a moment to say which token changes
/// that card. That goes straight to the server from here, since no page is open then.
@available(iOS 17.2, *)
@MainActor
enum CallCards {
    private(set) static var startToken: String?
    private static var listening = false
    private static var followed = Set<String>()

    /// From the app's start, which is also what the phone wakes it with when a card goes up.
    static func listen() {
        guard !listening else { return }
        listening = true
        Task {
            for await token in Activity<CallCardAttributes>.pushToStartTokenUpdates { startToken = hex(token) }
        }
        Task {
            for await card in Activity<CallCardAttributes>.activityUpdates { follow(card) }
        }
        for card in Activity<CallCardAttributes>.activities { follow(card) }
    }

    private static func follow(_ card: Activity<CallCardAttributes>) {
        // Out of signal as it was taken down: nothing else would clear it for hours.
        if card.content.state.until < Date().timeIntervalSince1970 {
            Task { await card.end(nil, dismissalPolicy: .immediate) }
            return
        }
        guard followed.insert(card.id).inserted else { return }
        Task {
            for await token in card.pushTokenUpdates { await say(hex(token), for: card) }
        }
    }

    private static func say(_ token: String, for card: Activity<CallCardAttributes>) async {
        guard let url = AppLinks.server?.appendingPathComponent("api/push/card") else { return }
        // Woken for a moment only: this asks the phone to wait for the answer.
        let wait = UIApplication.shared.beginBackgroundTask()
        defer { UIApplication.shared.endBackgroundTask(wait) }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONEncoder().encode(["key": card.attributes.key, "token": token])
        for pause in [0, 3, 8] as [UInt64] {
            try? await Task.sleep(nanoseconds: pause * 1_000_000_000)
            guard let (_, answer) = try? await URLSession.shared.data(for: request), let status = (answer as? HTTPURLResponse)?.statusCode else { continue }
            // Taken down before the phone could say: it's over.
            if status == 404 { await card.end(nil, dismissalPolicy: .immediate) }
            if status < 500 { return }
        }
    }

    private static func hex(_ token: Data) -> String {
        token.map { String(format: "%02x", $0) }.joined()
    }
}

/// The page asks `CallCard.ready()`: the token a card may be started by, or none, on an older iPhone or where the person has
/// Live Activities turned off for the app, and an ordinary notification comes instead.
@objc(CallCardPlugin)
class CallCardPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CallCardPlugin"
    let jsName = "CallCard"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "ready", returnType: CAPPluginReturnPromise)
    ]

    @objc func ready(_ call: CAPPluginCall) {
        guard #available(iOS 17.2, *), ActivityAuthorizationInfo().areActivitiesEnabled else {
            call.resolve(["live": ""])
            return
        }
        Task { @MainActor in
            CallCards.listen()
            // Apple gives it within a moment of the app's first asking.
            for _ in 0..<15 where CallCards.startToken == nil { try? await Task.sleep(nanoseconds: 200_000_000) }
            call.resolve(["live": CallCards.startToken ?? ""])
        }
    }
}

/// The card's own links, which the phone always hands to the app: Directions, and the screen tapping it opens. Read here
/// rather than by the page, since a freelancer's page has no ear for them.
enum AppLinks {
    /// The address the app opens (capacitor.config.ts).
    static let server: URL? = {
        guard let file = Bundle.main.url(forResource: "capacitor.config", withExtension: "json"), let data = try? Data(contentsOf: file),
              let config = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let url = (config["server"] as? [String: Any])?["url"] as? String
        else { return nil }
        return URL(string: url)
    }()

    /// Whether the link was one of these, and so has been followed.
    @MainActor
    static func follow(_ url: URL, on screen: CAPBridgeViewController?) -> Bool {
        guard url.scheme == "com.sessionhire.app", let host = url.host, host == "directions" || host == "open" else { return false }
        let asked = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first?.value ?? ""
        if host == "directions" {
            // Any app can open one of these links, so it only ever opens a map, at a place on it.
            if asked.range(of: #"^-?\d{1,3}(\.\d+)?,-?\d{1,3}(\.\d+)?$"#, options: .regularExpression) != nil,
               let map = URL(string: "https://www.google.com/maps/dir/?api=1&destination=\(asked)") {
                UIApplication.shared.open(map)
            }
        } else if let server, let page = ownPage(asked, on: server) {
            screen?.loadViewIfNeeded()
            screen?.webView?.load(URLRequest(url: page))
        }
        return true
    }

    /// The page a link asks for, when it is one the app opens: the person's own page, or one of the app's screens.
    /// Any app can send one of these links, so it is read twice (ADR 0388): as it is written, where a step back up
    /// (".."), a doubled slash, or a dot, a slash, a backslash or a percent sign written as a code is never one of
    /// ours; and as the address it makes, which must still be the person's own page on the app's own server.
    static func ownPage(_ asked: String, on server: URL) -> URL? {
        guard asked.range(of: #"^(/f/me(/[A-Za-z0-9_/%.-]*)?|#[A-Za-z0-9_/%.-]+)$"#, options: .regularExpression) != nil else { return nil }
        let written = asked.lowercased()
        for never in ["..", "//", "%2e", "%2f", "%5c", "%25"] where written.contains(never) { return nil }
        guard let page = URL(string: asked.hasPrefix("#") ? "/\(asked)" : asked, relativeTo: server)?.absoluteURL,
              page.scheme == server.scheme, page.host == server.host, page.port == server.port
        else { return nil }
        let path = page.standardized.path
        let own = asked.hasPrefix("#") ? (path.isEmpty || path == "/") : (path == "/f/me" || path.hasPrefix("/f/me/"))
        return own ? page : nil
    }
}
