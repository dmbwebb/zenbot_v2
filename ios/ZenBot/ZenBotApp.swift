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

// Activates the audio session when JS reports playback, and re-activates after
// interruptions (calls, Siri) end. .playback + UIBackgroundModes audio keeps the
// meditation playing with the screen locked.
final class AudioSessionBridge: NSObject, WKScriptMessageHandler {
    override init() {
        super.init()
        NotificationCenter.default.addObserver(
            self, selector: #selector(handleInterruption),
            name: AVAudioSession.interruptionNotification, object: nil)
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        if message.body as? String == "play" {
            try? AVAudioSession.sharedInstance().setActive(true)
        }
    }

    @objc private func handleInterruption(_ notification: Notification) {
        guard let info = notification.userInfo,
              let typeValue = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue),
              type == .ended else { return }
        try? AVAudioSession.sharedInstance().setActive(true)
    }
}

struct WebView: UIViewRepresentable {
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: "zenbot")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(context.coordinator, name: "zenbotAudio")

        let webView = WKWebView(frame: .zero, configuration: config)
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
