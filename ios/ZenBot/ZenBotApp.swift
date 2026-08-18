import SwiftUI
import WebKit
import AVFoundation

@main
struct ZenBotApp: App {
    init() {
        // Category set up-front; activation is deferred until the web app actually
        // starts playback (so opening ZenBot doesn't kill the user's music).
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
    }

    var body: some Scene {
        WindowGroup {
            WebView()
                .ignoresSafeArea()
                .preferredColorScheme(.light)
        }
    }
}

protocol AudioSessionControlling {
    func activate()
}

struct SystemAudioSession: AudioSessionControlling {
    func activate() { try? AVAudioSession.sharedInstance().setActive(true) }
}

/* Owns audio-session lifecycle around WKWebView media. CRITICAL (real-device bug,
   2026-06-10): the JS 'play' message must NOT activate the audio session. WebKit's
   media process activates the app session itself when the <audio> element starts;
   a second setActive(true) arriving ~0.2s later (the JS->native message latency)
   interrupts the just-started playback — the sit freezes at 0:00.2 on device. The
   simulator's audio session is a stub, so it never reproduces there. Category at
   app init + UIBackgroundModes audio is all lock-screen playback needs; the only
   legitimate re-activation is after a system interruption ENDS. */
final class AudioSessionBridge: NSObject, WKScriptMessageHandler {
    private let session: AudioSessionControlling

    init(session: AudioSessionControlling = SystemAudioSession()) {
        self.session = session
        super.init()
        NotificationCenter.default.addObserver(
            self, selector: #selector(handleInterruption),
            name: AVAudioSession.interruptionNotification, object: nil)
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        // 'play' intentionally does nothing — see the class comment.
    }

    @objc private func handleInterruption(_ notification: Notification) {
        guard let info = notification.userInfo,
              let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue),
              type == .ended else { return }
        session.activate()
    }
}

struct WebView: UIViewRepresentable {
    static func makeWebView(frame: CGRect = .zero,
                            configuration: WKWebViewConfiguration) -> WKWebView {
        // The bundled viewport already fixes its scale at 1. Keep that policy in
        // force inside WKWebView and block its native pinch recognizer as a second
        // boundary. Panning remains enabled for normal page scrolling.
        configuration.ignoresViewportScaleLimits = false
        let webView = WKWebView(frame: frame, configuration: configuration)
        webView.scrollView.pinchGestureRecognizer?.isEnabled = false
        return webView
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: "zenbot")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(context.coordinator, name: "zenbotAudio")

        let webView = Self.makeWebView(configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.965, green: 0.957, blue: 0.941, alpha: 1) // #F6F4F0
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.load(URLRequest(url: URL(string: "zenbot://app/index.html")!))
        return webView
    }

    func makeCoordinator() -> AudioSessionBridge { AudioSessionBridge() }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

// Serves the bundled web app from Resources/WebApp under the zenbot:// scheme.
// (Custom scheme instead of file:// so fetch(), localStorage, and relative URLs
// behave like a normal origin — fetch() silently fails on file:// in WKWebView.)
final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let mimeTypes: [String: String] = [
        "html": "text/html", "js": "application/javascript", "css": "text/css",
        "json": "application/json", "png": "image/png", "mp3": "audio/mpeg",
        "webmanifest": "application/manifest+json", "svg": "image/svg+xml",
        "txt": "text/plain", "ico": "image/x-icon",
    ]

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }

        guard let base = Bundle.main.resourceURL?.appendingPathComponent("WebApp"),
              case let fileURL = base.appendingPathComponent(String(path.dropFirst())),
              let data = try? Data(contentsOf: fileURL) else {
            urlSchemeTask.didFailWithError(NSError(
                domain: "ZenBot", code: 404,
                userInfo: [NSLocalizedDescriptionKey: "Not found: \(url.path)"]))
            return
        }

        let ext = (path as NSString).pathExtension.lowercased()
        let headers = [
            "Content-Type": mimeTypes[ext] ?? "application/octet-stream",
            "Content-Length": String(data.count),
            "Access-Control-Allow-Origin": "*",
        ]
        if let response = HTTPURLResponse(url: url, statusCode: 200,
                                          httpVersion: "HTTP/1.1", headerFields: headers) {
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}
