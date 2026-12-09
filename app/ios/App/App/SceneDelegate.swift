import UIKit
import Capacitor
import AuthenticationServices

/// The app's one screen. A swipe in from the left edge goes back a screen, as it does in every other app on the
/// phone and in Safari; a web view leaves that off unless asked.
class AppViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        webView?.allowsBackForwardNavigationGestures = true
        bridge?.registerPluginInstance(SignInSheetPlugin())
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
