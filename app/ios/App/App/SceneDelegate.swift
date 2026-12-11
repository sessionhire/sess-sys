import UIKit
import Capacitor
import AuthenticationServices
import ExternalAccessory

/// The app's one screen. A swipe in from the left edge goes back a screen, as it does in every other app on the
/// phone and in Safari; a web view leaves that off unless asked.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        webView?.allowsBackForwardNavigationGestures = true
        bridge?.registerPluginInstance(SignInSheetPlugin())
        bridge?.registerPluginInstance(PagePrintPlugin())
        bridge?.registerPluginInstance(PhoneFilePlugin())
        bridge?.registerPluginInstance(PhoneBodyPlugin())
        bridge?.registerPluginInstance(PtouchPlugin())
    }
}

/// Signing in with Google through the phone's own sign-in sheet (ASWebAuthenticationSession) rather than a Safari
/// sheet: Google's page with Cancel and nothing else round it, closed by the phone itself the moment the server sends
/// the person back to the app's address. The page asks for it as `SignInSheet.open({ url })` (web/src/native.ts) and is
/// answered with the address it came back to, or `cancelled`. Google's cookies are kept between sign-ins, so the
/// account is offered next time; the price is the phone's one question before the sheet opens.
/// It lives in this file because the project lists its source files one by one.
@objc(SignInSheetPlugin)
class SignInSheetPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    let identifier = "SignInSheetPlugin"
    let jsName = "SignInSheet"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]
    private var session: ASWebAuthenticationSession?

    @objc func open(_ call: CAPPluginCall) {
        guard let text = call.getString("url"), let url = URL(string: text), url.scheme == "https" else {
            call.reject("No address to sign in at")
            return
        }
        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "com.sessionhire.app") { [weak self] back, _ in
                self?.session = nil
                if let back = back {
                    call.resolve(["url": back.absoluteString])
                } else {
                    call.resolve(["cancelled": true])
                }
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() {
                self.session = nil
                call.reject("The sign-in sheet could not open")
            }
        }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}

/// Printing the page, which a web view on the iPhone won't do from `window.print()`: the press did nothing and the quote's
/// Print or save PDF spun for good (Colly, 9 December 2026). The page asks for it as `PagePrint.print({ name })`
/// (web/src/printing.ts) once the sheet to print is drawn, and is answered when the phone's print sheet is put away. The
/// web view prints with its print styles, so the paper is what a browser prints; the sheet's Share saves it as a PDF.
@objc(PagePrintPlugin)
class PagePrintPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PagePrintPlugin"
    let jsName = "PagePrint"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)
    ]

    @objc func print(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else {
                call.reject("No page to print")
                return
            }
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = call.getString("name") ?? "Session Hire"
            let printer = UIPrintInteractionController.shared
            printer.printInfo = info
            printer.printFormatter = webView.viewPrintFormatter()
            let done: UIPrintInteractionController.CompletionHandler = { _, _, _ in call.resolve() }
            if UIDevice.current.userInterfaceIdiom == .pad {
                printer.present(from: CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 0, height: 0), in: webView, animated: true, completionHandler: done)
            } else {
                printer.present(animated: true, completionHandler: done)
            }
        }
    }
}

/// A file the page has in hand (a quote's PDF, a job's document, a certificate, a sheet), given to the phone, which a web
/// view can't do: it has no downloads, so a document's Open did nothing (the review of web, iPhone and Android,
/// 10 December 2026). The page asks for it as `PhoneFile.give({ name, type, data })` (web/src/files.ts), the file in
/// base64. It is written to the app's own temporary folder, the last one cleared first, and the phone's share sheet is
/// shown for it: Save to Files, Print, Save Image for a photo, or on to a message or mail. Answered when the sheet is put away.
@objc(PhoneFilePlugin)
class PhoneFilePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PhoneFilePlugin"
    let jsName = "PhoneFile"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "give", returnType: CAPPluginReturnPromise)
    ]

    @objc func give(_ call: CAPPluginCall) {
        guard let name = call.getString("name"), let text = call.getString("data"), let data = Data(base64Encoded: text, options: .ignoreUnknownCharacters) else {
            call.reject("No file to give")
            return
        }
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("handed", isDirectory: true)
        // Only the name's last part: a name is never a path out of the folder.
        let last = (name as NSString).lastPathComponent
        let file = folder.appendingPathComponent(last.isEmpty ? "file" : last)
        do {
            try? FileManager.default.removeItem(at: folder)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file, options: .atomic)
        } catch {
            call.reject("The phone couldn't take the file")
            return
        }
        DispatchQueue.main.async {
            guard let screen = self.bridge?.viewController else {
                call.reject("No screen to show it on")
                return
            }
            let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, _, _, _ in call.resolve() }
            if let pop = sheet.popoverPresentationController {
                pop.sourceView = screen.view
                pop.sourceRect = CGRect(x: screen.view.bounds.midX, y: screen.view.bounds.midY, width: 0, height: 0)
                pop.permittedArrowDirections = []
            }
            screen.present(sheet, animated: true)
        }
    }
}

/// The phone's own body, for what a web view can't reach (web/src/native.ts): the screen kept on while kit is picked, so
/// it isn't unlocked again between scans, and a short buzz in the hand when a label is read, which Apple's web view has
/// no way to ask for. The screen is let sleep again when the page says so, and whenever the page is loaded afresh.
@objc(PhoneBodyPlugin)
class PhoneBodyPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PhoneBodyPlugin"
    let jsName = "PhoneBody"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "stayAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buzz", returnType: CAPPluginReturnPromise)
    ]

    override func load() {
        // A page loaded afresh has forgotten it asked: the screen sleeps as the phone is set to.
        DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
    }

    @objc func stayAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    @objc func buzz(_ call: CAPPluginCall) {
        let ms = call.getInt("ms") ?? 60
        DispatchQueue.main.async {
            UIImpactFeedbackGenerator(style: ms < 30 ? .light : .medium).impactOccurred()
            call.resolve()
        }
    }
}

/// A Brother P-touch (ADR 0277): the PT-P900W over Wi-Fi, a plain socket to its raw port (9100); the PT-E560BT over
/// Bluetooth, an accessory made for the iPhone that speaks Brother's own protocol (com.brother.ptcbp, listed in
/// Info.plist). The page builds the bytes itself (shared/src/ptouch.ts) and this only carries them: printers() lists the
/// P-touches the phone is connected to by Bluetooth, open({ id }) opens one (an id of net:host:port opens a socket),
/// write({ data }) sends base64 bytes, read({ bytes, timeoutMs }) answers what came back in that time, and close() ends
/// it. find() shows the phone's own picker to pair a Bluetooth one. The streams live on a thread of their own with its
/// own run loop, so a long run of labels never holds up the screen.
@objc(PtouchPlugin)
class PtouchPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PtouchPlugin"
    let jsName = "Ptouch"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "printers", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "find", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise)
    ]
    static let proto = "com.brother.ptcbp"
    private let line = PtouchLine()
    private var session: EASession?
    private var input: InputStream?
    private var output: OutputStream?

    override func load() {
        line.start()
    }

    private func paired() -> [EAAccessory] {
        EAAccessoryManager.shared().connectedAccessories.filter { $0.protocolStrings.contains(PtouchPlugin.proto) }
    }

    @objc func printers(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let list = self.paired().map { a -> [String: Any] in
                ["id": String(a.connectionID), "name": a.name.isEmpty ? a.modelNumber : a.name]
            }
            call.resolve(["printers": list])
        }
    }

    @objc func find(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            EAAccessoryManager.shared().showBluetoothAccessoryPicker(withNameFilter: nil) { _ in call.resolve() }
        }
    }

    @objc func open(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        if id.hasPrefix("net:") {
            // net:host:port, the host perhaps an IPv6 address with colons of its own.
            let rest = id.dropFirst(4)
            guard let colon = rest.lastIndex(of: ":"), let port = Int(rest[rest.index(after: colon)...]) else {
                call.reject("No such printer")
                return
            }
            let host = String(rest[..<colon]).trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
            line.enqueue {
                self.shut()
                var i: InputStream?
                var o: OutputStream?
                Stream.getStreamsToHost(withName: host, port: port, inputStream: &i, outputStream: &o)
                guard let i = i, let o = o else {
                    call.reject("Couldn't reach the printer")
                    return
                }
                self.start(i, o, call)
            }
            return
        }
        DispatchQueue.main.async {
            guard let accessory = self.paired().first(where: { String($0.connectionID) == id }) else {
                call.reject("Printer not connected")
                return
            }
            self.line.enqueue {
                self.shut()
                guard let s = EASession(accessory: accessory, forProtocol: PtouchPlugin.proto),
                      let i = s.inputStream, let o = s.outputStream else {
                    call.reject("Couldn't open a session")
                    return
                }
                self.session = s
                self.start(i, o, call)
            }
        }
    }

    /// Run on the line's thread: opens both streams on its run loop and waits up to five seconds for them.
    private func start(_ i: InputStream, _ o: OutputStream, _ call: CAPPluginCall) {
        for stream in [i, o] as [Stream] {
            stream.schedule(in: .current, forMode: .default)
            stream.open()
        }
        input = i
        output = o
        let until = Date(timeIntervalSinceNow: 5)
        while o.streamStatus == .opening || i.streamStatus == .opening, Date() < until { line.spin() }
        guard o.streamStatus == .open else {
            shut()
            call.reject("Couldn't open the printer")
            return
        }
        call.resolve()
    }

    @objc func write(_ call: CAPPluginCall) {
        let bytes = [UInt8](Data(base64Encoded: call.getString("data") ?? "") ?? Data())
        line.enqueue {
            guard let output = self.output else {
                call.reject("Not open")
                return
            }
            var sent = 0
            let until = Date(timeIntervalSinceNow: 60)
            while sent < bytes.count {
                if Date() > until || output.streamStatus == .error || output.streamStatus == .closed {
                    call.reject("Couldn't send")
                    return
                }
                if output.hasSpaceAvailable {
                    let n = bytes[sent...].withUnsafeBufferPointer { output.write($0.baseAddress!, maxLength: min($0.count, 1024)) }
                    if n < 0 {
                        call.reject("Couldn't send")
                        return
                    }
                    sent += n
                } else {
                    self.line.spin()
                }
            }
            call.resolve()
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        let want = max(1, min(call.getInt("bytes") ?? 32, 4096))
        let wait = Double(max(0, min(call.getInt("timeoutMs") ?? 1000, 120000))) / 1000
        line.enqueue {
            guard let input = self.input else {
                call.reject("Not open")
                return
            }
            var got = [UInt8]()
            var buf = [UInt8](repeating: 0, count: want)
            let until = Date(timeIntervalSinceNow: wait)
            while got.count < want, Date() < until {
                if input.hasBytesAvailable {
                    let n = input.read(&buf, maxLength: want - got.count)
                    if n < 0 { break }
                    got.append(contentsOf: buf[0..<n])
                } else {
                    self.line.spin()
                }
            }
            call.resolve(["data": Data(got).base64EncodedString()])
        }
    }

    @objc func close(_ call: CAPPluginCall) {
        line.enqueue {
            self.shut()
            call.resolve()
        }
    }

    /// Run on the line's thread: closes both streams and lets the session go.
    private func shut() {
        for stream in [input, output].compactMap({ $0 }) as [Stream] {
            stream.close()
            stream.remove(from: .current, forMode: .default)
        }
        input = nil
        output = nil
        session = nil
    }
}

/// A thread with its own run loop, for the printer's streams: jobs run one after another, and a job waiting on the
/// printer spins the run loop a moment at a time so the streams keep moving.
final class PtouchLine: Thread {
    private var jobs: [() -> Void] = []
    private let lock = NSLock()

    func enqueue(_ job: @escaping () -> Void) {
        lock.lock()
        jobs.append(job)
        lock.unlock()
    }

    func spin() {
        RunLoop.current.run(mode: .default, before: Date(timeIntervalSinceNow: 0.01))
    }

    override func main() {
        // A port keeps the run loop from returning at once when no stream is scheduled.
        RunLoop.current.add(Port(), forMode: .default)
        while !isCancelled {
            lock.lock()
            let next = jobs.isEmpty ? nil : jobs.removeFirst()
            lock.unlock()
            if let next = next { next() } else { RunLoop.current.run(mode: .default, before: Date(timeIntervalSinceNow: 0.02)) }
        }
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = AppViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    /// A link to the app tapped somewhere else on the phone (ADR 0271). The app's own page hears of it and goes there
    /// (web/src/native.ts). A freelancer's page, which the server draws, has no such ear: when one of those is showing,
    /// the app's own page is loaded again first, and hears of the link as it starts.
    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        if userActivity.activityType == NSUserActivityTypeBrowsingWeb,
           let screen = window?.rootViewController as? CAPBridgeViewController,
           let home = screen.bridge?.config.serverURL,
           let path = screen.webView?.url?.path, !path.isEmpty, path != "/" {
            screen.webView?.load(URLRequest(url: home))
        }
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
