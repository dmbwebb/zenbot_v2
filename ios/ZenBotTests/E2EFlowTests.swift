import XCTest
import WebKit
@testable import ZenBot

/* End-to-end flows for v3.3 — retreat-path duration, auto-start + back-to-reading,
   and the post-sit reflection interview — driven through the REAL web app loaded
   over zenbot:// in a real WKWebView on the simulator. LLM and TTS are stubbed
   in-page (no network), so the whole pipeline runs: prepare → audio build →
   playback → reflect → interview → journal/path state. */
@MainActor
final class E2EFlowTests: XCTestCase {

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
        try await installStubs()
    }

    private func waitForBoot() async throws {
        for _ in 0..<60 {
            let ready = try? await webView.evaluateJavaScript(
                "typeof audioManager !== 'undefined' && typeof UI !== 'undefined' && !!KB.principles")
            if ready as? Bool == true { return }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        XCTFail("web app did not boot inside the scheme-handler webview")
    }

    /// Clean state + deterministic LLM/TTS stubs, routed by prompt content.
    private func installStubs() async throws {
        try await js("""
            localStorage.clear();
            Storage.saveSettings({ anthropicKey: 'sk-test' });
            TTS.available = () => true;
            TTS.synthesizeBlock = async () => {
                const ctx = audioManager.audioContext || new (window.AudioContext || window.webkitAudioContext)();
                return [ctx.createBuffer(1, 2205, 22050)]; // 0.1s of silence per block
            };
            LLM.stream = async ({ system, user, messages, onDelta }) => {
                const sys = system || '';
                const usr = user || '';
                if (sys.includes('Interview mode')) {
                    const n = (messages || []).filter(m => m.role === 'assistant').length;
                    return n === 0
                        ? '<question>Where did the attention actually rest?</question>'
                        : '<closing>Good. Stay simple with it.</closing>';
                }
                if (usr.includes('Your tasks')) {
                    return '<response>Rest well tonight.</response>'
                        + '<insights>**Working on now** settling into shorter blocks. ' + 'x'.repeat(200) + '</insights>'
                        + '<suggestion>Shorter blocks tomorrow.</suggestion>';
                }
                if (usr.includes('Create a guided meditation script')) {
                    return '<meditation_outline>stub</meditation_outline>'
                        + '<meditation_script>Settle into the posture.\\n[PAUSE 00:02]\\nReturn to the breath.</meditation_script>';
                }
                return 'A short word before the sit.';
            };
            UI.showScreen('home');
            return true;
        """)
    }

    @discardableResult
    private func js(_ body: String) async throws -> Any? {
        try await webView.callAsyncJavaScript(body, contentWorld: .page)
    }

    private func jsBool(_ expr: String) async throws -> Bool {
        (try await js("return !!(\(expr));")) as? Bool ?? false
    }

    private func waitUntil(_ expr: String, timeout: Double = 15,
                           file: StaticString = #filePath, line: UInt = #line) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if try await jsBool(expr) { return }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTFail("condition not met within \(Int(timeout))s: \(expr)", file: file, line: line)
    }

    private func visible(_ screen: String) -> String {
        "document.querySelector('[data-screen=\"\(screen)\"]').style.display !== 'none'"
    }

    // MARK: - Retreat Path: own duration, auto-start, back-to-reading, interview, path progress

    func testRetreatPathAcceptsExactMinuteDurations() async throws {
        let values = try await js("""
            const input = document.getElementById('pathDurationInput');
            const setDuration = value => {
                input.value = String(value);
                input.dispatchEvent(new Event('change', { bubbles: true }));
                return Storage.getSettings().pathDuration;
            };
            const twelve = setDuration(12);
            document.getElementById('pathDurationIncrease').click();
            const thirteen = Storage.getSettings().pathDuration;
            document.getElementById('pathDurationDecrease').click();
            const twelveAgain = Storage.getSettings().pathDuration;
            const sixteen = setDuration(16);
            UI.renderHome();
            return {
                twelve, thirteen, twelveAgain, sixteen,
                rendered: Number(document.getElementById('pathDurationInput').value),
            };
        """) as! [String: Any]

        XCTAssertEqual(values["twelve"] as? Int, 12)
        XCTAssertEqual(values["thirteen"] as? Int, 13)
        XCTAssertEqual(values["twelveAgain"] as? Int, 12)
        XCTAssertEqual(values["sixteen"] as? Int, 16)
        XCTAssertEqual(values["rendered"] as? Int, 16,
                       "the exact Retreat Path duration must survive a home rerender")
    }

    func testRetreatPathFullFlow() async throws {
        // Path duration chosen on the path card; quick-start Minutes deliberately different.
        try await js("""
            const input = document.getElementById('pathDurationInput');
            input.value = '5';
            input.dispatchEvent(new Event('change', { bubbles: true }));
            document.getElementById('duration').value = '7';
            document.getElementById('continuePathBtn').click();
            return true;
        """)
        try await waitUntil("!document.getElementById('startSitBtn').disabled")

        let prep = try await js("""
            return {
                duration: UI.activeSession.duration,
                mode: UI.activeSession.mode,
                reading: document.getElementById('prepareReadingCard').style.display !== 'none',
                counting: document.getElementById('startSitBtn').textContent.includes('·'),
                stillBtn: document.getElementById('stillReadingBtn').style.display === 'block',
            };
        """) as! [String: Any]
        XCTAssertEqual(prep["duration"] as? Int, 5, "path sit must use the path card's duration, not the form's 7")
        XCTAssertEqual(prep["mode"] as? String, "path")
        XCTAssertEqual(prep["reading"] as? Bool, true, "bundled readings should show before a path sit")
        XCTAssertEqual(prep["counting"] as? Bool, true, "auto-start countdown should be running")
        XCTAssertEqual(prep["stillBtn"] as? Bool, true, "'still reading' cancel should be offered")

        // Fast-forward the countdown instead of waiting out the reading time.
        try await js("UI._autoStartRemaining = 0; return true;")
        try await waitUntil(visible("sit"), timeout: 5)
        try await waitUntil("audioManager.isPlaying && audioManager.player.currentTime > 0.3")
        let backShown = try await jsBool("document.getElementById('backToReadingBtn').style.display === 'block'")
        XCTAssertTrue(backShown, "path sits should offer a way back to the reading")

        // Back to the reading: playback pauses, prepare shows, button flips to Resume.
        try await js("document.getElementById('backToReadingBtn').click(); return true;")
        try await waitUntil(visible("prepare"), timeout: 5)
        let paused = try await js("""
            return {
                paused: audioManager.player.paused,
                label: document.getElementById('startSitBtn').textContent,
                t: audioManager.player.currentTime,
            };
        """) as! [String: Any]
        XCTAssertEqual(paused["paused"] as? Bool, true)
        XCTAssertEqual(paused["label"] as? String, "Resume sitting")
        XCTAssertGreaterThan((paused["t"] as? NSNumber)?.doubleValue ?? 0, 0, "position must be kept for resume")

        // Resume, then finish into the reflection.
        try await js("document.getElementById('startSitBtn').click(); return true;")
        try await waitUntil(visible("sit"), timeout: 5)
        try await waitUntil("audioManager.isPlaying")
        try await js("document.getElementById('finishSitBtn').click(); return true;")
        try await waitUntil(visible("reflect"), timeout: 5)

        // Interview: reflection → question → answer → closing → notebook + path progress.
        try await js("""
            document.getElementById('reflectionText').value = 'Restless start, settled late.';
            document.getElementById('saveReflectionBtn').click();
            return true;
        """)
        try await waitUntil("document.getElementById('reflectChatLog').innerText.includes('attention actually rest')")
        try await js("""
            document.getElementById('reflectChatInput').value = 'Mostly at the nostrils.';
            document.getElementById('reflectChatSendBtn').click();
            return true;
        """)
        try await waitUntil("document.getElementById('reflectChatLog').innerText.includes('Stay simple with it')")
        try await waitUntil("document.getElementById('teacherClosing').style.display !== 'none'")
        try await waitUntil("UI.activeSession === null")

        let final = try await js("""
            const j = Storage.getJournal();
            const s = j.sessions[j.sessions.length - 1];
            return {
                completed: s.completed, pathStage: s.pathStage, interviewLen: (s.interview || []).length,
                response: s.teacherResponse, suggestion: s.suggestion,
                sitsAtStage: j.path.sitsAtStage, insightsOk: j.insights.includes('Working on now'),
            };
        """) as! [String: Any]
        XCTAssertEqual(final["completed"] as? Bool, true)
        XCTAssertEqual(final["pathStage"] as? Int, 1)
        XCTAssertEqual(final["interviewLen"] as? Int, 2, "question + answer should be stored")
        XCTAssertEqual(final["response"] as? String, "Good. Stay simple with it.")
        XCTAssertEqual(final["suggestion"] as? String, "Shorter blocks tomorrow.")
        XCTAssertEqual(final["sitsAtStage"] as? Int, 1, "the path sit must count")
        XCTAssertEqual(final["insightsOk"] as? Bool, true, "notebook must update from the interview")
    }

    // MARK: - Quick start: no auto-start, no back-to-reading

    func testQuickStartDoesNotAutoStart() async throws {
        try await js("""
            document.getElementById('prompt').value = 'the breath';
            document.getElementById('duration').value = '5';
            document.getElementById('beginBtn').click();
            return true;
        """)
        try await waitUntil("!document.getElementById('startSitBtn').disabled")
        // Give a would-be countdown a moment to (wrongly) appear.
        try await Task.sleep(nanoseconds: 1_500_000_000)
        let state = try await js("""
            return {
                label: document.getElementById('startSitBtn').textContent,
                timer: UI._autoStartTimer !== null,
                stillBtn: document.getElementById('stillReadingBtn').style.display,
                onPrepare: document.querySelector('[data-screen="prepare"]').style.display !== 'none',
            };
        """) as! [String: Any]
        XCTAssertEqual(state["onPrepare"] as? Bool, true, "quick-start sit must wait for a manual begin")
        XCTAssertEqual(state["label"] as? String, "Begin sitting")
        XCTAssertEqual(state["timer"] as? Bool, false)
        XCTAssertEqual(state["stillBtn"] as? String, "none")

        try await js("document.getElementById('startSitBtn').click(); return true;")
        try await waitUntil(visible("sit"), timeout: 5)
        let backHidden = try await jsBool("document.getElementById('backToReadingBtn').style.display === 'none'")
        XCTAssertTrue(backHidden, "back-to-reading is a path-sit affordance")
    }

    // MARK: - Interview ended early by the user

    func testInterviewFinishAndSaveEarly() async throws {
        try await js("""
            UI.activeSession = Journal.newSession({ topic: 'Early end', duration: 10, guidance: 'less', mode: 'guided' });
            UI.openReflect();
            document.getElementById('reflectionText').value = 'Sleepy throughout.';
            document.getElementById('saveReflectionBtn').click();
            return true;
        """)
        try await waitUntil("document.getElementById('reflectChatLog').innerText.includes('attention actually rest')")
        try await js("document.getElementById('endInterviewBtn').click(); return true;")
        // The wrap-up call also writes the closing words when the user ends early.
        try await waitUntil("document.getElementById('reflectChatLog').innerText.includes('Rest well tonight')")
        try await waitUntil("UI.activeSession === null")

        let saved = try await js("""
            const s = Storage.getJournal().sessions.find(x => x.topic === 'Early end');
            return { response: s.teacherResponse, suggestion: s.suggestion, completed: s.completed };
        """) as! [String: Any]
        XCTAssertEqual(saved["response"] as? String, "Rest well tonight.")
        XCTAssertEqual(saved["suggestion"] as? String, "Shorter blocks tomorrow.")
        XCTAssertEqual(saved["completed"] as? Bool, true)
    }

    // MARK: - Interview survives an LLM failure without losing the session

    func testInterviewLLMFailureStillSaves() async throws {
        try await js("""
            LLM.stream = async () => { throw new Error('network down'); };
            UI.activeSession = Journal.newSession({ topic: 'Offline sit', duration: 10, guidance: 'less', mode: 'guided' });
            UI.openReflect();
            document.getElementById('reflectionText').value = 'Fine.';
            document.getElementById('saveReflectionBtn').click();
            return true;
        """)
        try await waitUntil("document.getElementById('reflectChatLog').innerText.includes('could not respond')")
        // The session is already saved; ending must not lose it even though wrap-up fails too.
        try await js("document.getElementById('endInterviewBtn').click(); return true;")
        try await waitUntil("document.getElementById('teacherClosing').style.display !== 'none'")
        let saved = try await js("""
            const s = Storage.getJournal().sessions.find(x => x.topic === 'Offline sit');
            return { completed: !!s && s.completed, note: document.getElementById('teacherClosingText').textContent };
        """) as! [String: Any]
        XCTAssertEqual(saved["completed"] as? Bool, true, "a failed interview must never lose the sit")
        XCTAssertTrue((saved["note"] as? String ?? "").contains("Saved"), "user must see the save confirmation")
    }
}
