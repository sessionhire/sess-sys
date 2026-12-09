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

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
