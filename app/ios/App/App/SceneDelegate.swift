import UIKit
import Capacitor
import AuthenticationServices

/// The app's one screen. A swipe in from the left edge goes back a screen, as it does in every other app on the
/// phone and in Safari; a web view leaves that off unless asked.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        webView?.allowsBackForwardNavigationGestures = true
        bridge?.registerPluginInstance(SignInSheetPlugin())
        bridge?.registerPluginInstance(PagePrintPlugin())
        bridge?.registerPluginInstance(PhoneFilePlugin())
        bridge?.registerPluginInstance(PhoneBodyPlugin())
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
