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
        webView = WebView.makeWebView(
            frame: CGRect(x: 0, y: 0, width: 390, height: 844),
            configuration: config)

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

    /// Page zoom stays locked in both the bundled web policy and native wrapper,
    /// without disabling the scroll view or its one-finger pan gesture.
    func testPageZoomDisabledWhileScrollingRemainsEnabled() async throws {
        XCTAssertFalse(webView.configuration.ignoresViewportScaleLimits)
        XCTAssertFalse(webView.scrollView.pinchGestureRecognizer?.isEnabled ?? false)
        XCTAssertTrue(webView.scrollView.isScrollEnabled)
        XCTAssertTrue(webView.scrollView.panGestureRecognizer.isEnabled)

        let policy = try await webView.evaluateJavaScript(
            """
            (() => {
                const viewport = document.querySelector('meta[name="viewport"]')?.content || '';
                return {
                    viewport,
                    touchAction: getComputedStyle(document.documentElement).touchAction,
                };
            })()
            """) as! [String: String]

        let viewport = policy["viewport"] ?? ""
        XCTAssertTrue(viewport.contains("maximum-scale=1.0"))
        XCTAssertTrue(viewport.contains("user-scalable=no"))
        XCTAssertEqual(policy["touchAction"], "pan-x pan-y")
    }

    /// Saved meditations must load from the private app bundle, not the network,
    /// and use the same lock-screen-safe audio element as generated sessions.
    func testBundledSavedMeditationPlaysOffline() async throws {
        let result = try await webView.callAsyncJavaScript(
            """
            localStorage.clear();
            UI.beginSavedMeditation('arriving-in-the-body');
            await new Promise(r => setTimeout(r, 2000));
            const playback = {
                t: audioManager.player.currentTime,
                duration: audioManager.player.duration,
                paused: audioManager.player.paused,
                mediaError: audioManager.player.error ? audioManager.player.error.code : 0,
                sourceScheme: audioManager.player.currentSrc.split(':')[0],
                mode: UI.activeSession?.mode,
            };
            audioManager.stopPlayback();
            return playback;
            """,
            contentWorld: .page) as! [String: Any]

        XCTAssertEqual((result["mediaError"] as? NSNumber)?.intValue, 0)
        XCTAssertEqual(result["sourceScheme"] as? String, "zenbot")
        XCTAssertEqual(result["mode"] as? String, "saved")
        XCTAssertGreaterThan((result["duration"] as? NSNumber)?.doubleValue ?? 0, 500)
        XCTAssertGreaterThan((result["t"] as? NSNumber)?.doubleValue ?? 0, 0.5,
                             "bundled meditation did not begin playing")
        XCTAssertEqual(result["paused"] as? Bool, false)
    }

    /// The bundled web app must send the approved GPT Audio 1.5 contract, accept
    /// non-spoken [pause] transcript annotations, repair streaming WAV headers,
    /// and decode the result inside the real WKWebView used by the iPhone app.
    func testOpenAIMeditationVoiceContractAndDecode() async throws {
        let result = try await webView.callAsyncJavaScript(
            """
            localStorage.clear();
            Storage.saveSettings({
                ttsProvider: 'openai',
                openaiKey: 'openai-test',
                elevenlabsKey: 'eleven-test',
                openaiVoice: 'onyx',
            });

            const script = 'Let the breath arrive on its own. Notice the quiet pause before the next breath.';
            const makeStreamingWav = () => {
                const samples = 2400;
                const bytes = new Uint8Array(44 + samples * 2);
                const view = new DataView(bytes.buffer);
                const write = (offset, value) => {
                    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
                };
                write(0, 'RIFF'); view.setUint32(4, 0xFFFFFFFF, true);
                write(8, 'WAVE'); write(12, 'fmt '); view.setUint32(16, 16, true);
                view.setUint16(20, 1, true); view.setUint16(22, 1, true);
                view.setUint32(24, 24000, true); view.setUint32(28, 48000, true);
                view.setUint16(32, 2, true); view.setUint16(34, 16, true);
                write(36, 'data'); view.setUint32(40, 0xFFFFFFFF, true);
                let binary = '';
                for (let i = 0; i < bytes.length; i += 0x8000) {
                    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
                }
                return btoa(binary);
            };

            let captured = null;
            let requests = 0;
            const originalFetch = window.fetch;
            window.fetch = async (_url, init) => {
                requests++;
                captured = JSON.parse(init.body);
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ choices: [{ message: { audio: {
                        data: makeStreamingWav(),
                        transcript: 'Let the breath arrive on its own. [pause] Notice the quiet pause before the next breath.',
                    } } }] }),
                };
            };
            try {
                const ctx = new (window.AudioContext || window.webkitAudioContext)();
                const buffers = await TTS.synthesizeBlock(script, {
                    previousText: '', nextText: '', audioContext: ctx,
                });
                return {
                    provider: TTS.effectiveProvider(),
                    requests,
                    buffers: buffers.length,
                    duration: buffers[0].duration,
                    model: captured.model,
                    modalities: captured.modalities.join(','),
                    voice: captured.audio.voice,
                    format: captured.audio.format,
                    instructionRole: captured.messages[0].role,
                    system: captured.messages[0].content,
                    user: captured.messages[1].content,
                };
            } finally {
                window.fetch = originalFetch;
            }
            """,
            contentWorld: .page) as! [String: Any]

        XCTAssertEqual(result["provider"] as? String, "openai")
        XCTAssertEqual((result["requests"] as? NSNumber)?.intValue, 1,
                       "one meditation block should make one paid audio request")
        XCTAssertEqual((result["buffers"] as? NSNumber)?.intValue, 1)
        XCTAssertGreaterThan((result["duration"] as? NSNumber)?.doubleValue ?? 0, 0.05)
        XCTAssertEqual(result["model"] as? String, "gpt-audio-1.5")
        XCTAssertEqual(result["modalities"] as? String, "text,audio")
        XCTAssertEqual(result["voice"] as? String, "onyx")
        XCTAssertEqual(result["format"] as? String, "wav")
        XCTAssertEqual(result["instructionRole"] as? String, "developer")
        XCTAssertTrue((result["user"] as? String)?.contains(
            "<meditation_script>\nLet the breath arrive on its own. Notice the quiet pause before the next breath.\n</meditation_script>") == true)
        XCTAssertTrue((result["system"] as? String)?.contains(
            "seasoned vipassana teacher speaking during an evening sit on silent retreat") == true)
        XCTAssertTrue((result["system"] as? String)?.contains(
            "Pause for two to three full seconds after every sentence") == true)
    }
}
