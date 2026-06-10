import XCTest
import WebKit
@testable import ZenBot

/* Red/green test for the iPhone bug "meditation plays for only ~0.2s then stops".
   Loads the REAL web app over the real zenbot:// scheme handler in a real WKWebView
   on the simulator, builds a 4-second tone through audioManager's own _commit path,
   starts playback through audioManager.startPlayback(), and asserts the playhead
   actually advances. Whatever transport audio.js uses (blob URL today) is what gets
   tested — so this fails exactly when the phone fails. */
@MainActor
final class PlaybackTests: XCTestCase {

    var webView: WKWebView!

    override func setUp() async throws {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: "zenbot")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 844), configuration: config)

        // The webview must be in a window for media playback to run normally.
        let window = UIWindow(frame: webView.frame)
        window.rootViewController = UIViewController()
        window.rootViewController!.view.addSubview(webView)
        window.makeKeyAndVisible()

        webView.load(URLRequest(url: URL(string: "zenbot://app/index.html")!))
        try await waitForBoot()
    }

    private func waitForBoot() async throws {
        for _ in 0..<60 {
            let ready = try? await webView.evaluateJavaScript(
                "typeof audioManager !== 'undefined' && typeof UI !== 'undefined'")
            if ready as? Bool == true { return }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        XCTFail("web app did not boot inside the scheme-handler webview")
    }

    /// The app's real playback path must advance past 1.5s within 3s of play.
    func testMeditationPlaybackAdvances() async throws {
        let result = try await webView.callAsyncJavaScript(
            """
            await audioManager.initialize();
            const ctx = audioManager.audioContext;
            const rate = 22050, secs = 4;
            const buf = ctx.createBuffer(1, rate * secs, rate);
            const ch = buf.getChannelData(0);
            for (let i = 0; i < ch.length; i++) ch[i] = 0.05 * Math.sin(2 * Math.PI * 440 * i / rate);
            audioManager._commit([{ buffer: buf, offset: 0 }], rate * secs, { title: 'test tone' });
            audioManager.startPlayback();
            await new Promise(r => setTimeout(r, 3000));
            return {
                t: audioManager.player.currentTime,
                paused: audioManager.player.paused,
                mediaError: audioManager.player.error ? audioManager.player.error.code : 0,
                src: audioManager.player.currentSrc.split(':')[0],
            };
            """,
            contentWorld: .page) as! [String: Any]

        let t = (result["t"] as? NSNumber)?.doubleValue ?? 0
        let mediaError = (result["mediaError"] as? NSNumber)?.intValue ?? -1
        let transport = result["src"] as? String ?? "?"
        XCTAssertEqual(mediaError, 0, "media element error (transport: \(transport))")
        XCTAssertGreaterThan(t, 1.5,
            "playhead stalled at \(t)s after 3s of playback (transport: \(transport)) — the iPhone 0.2s bug")
    }
}
