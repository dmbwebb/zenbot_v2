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
                    window.__lastMeditationPrompt = usr;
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
            document.getElementById('pathCustomGuidanceToggle').click();
            document.getElementById('pathCustomGuidance').value =
                'Emphasize body sensations and leave more silence between instructions.';
            document.getElementById('continuePathBtn').click();
            return true;
        """)
        try await waitUntil("!document.getElementById('startSitBtn').disabled")

        let prep = try await js("""
            return {
                duration: UI.activeSession.duration,
                mode: UI.activeSession.mode,
                customGuidance: UI.activeSession.customGuidance,
                customGuidanceInPrompt: window.__lastMeditationPrompt.includes(
                    'Emphasize body sensations and leave more silence between instructions.'),
                reading: document.getElementById('prepareReadingCard').style.display !== 'none',
                counting: document.getElementById('startSitBtn').textContent.includes('·'),
                stillBtn: document.getElementById('stillReadingBtn').style.display === 'block',
            };
        """) as! [String: Any]
        XCTAssertEqual(prep["duration"] as? Int, 5, "path sit must use the path card's duration, not the form's 7")
        XCTAssertEqual(prep["mode"] as? String, "path")
        XCTAssertEqual(prep["customGuidance"] as? String,
                       "Emphasize body sensations and leave more silence between instructions.")
        XCTAssertEqual(prep["customGuidanceInPrompt"] as? Bool, true,
                       "custom Path guidance must reach meditation generation")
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

    func testSevenDayPracticeTicksCompleteTodayWithCelebration() async throws {
        let before = try await js("""
            const makeSession = (daysAgo, mode = 'guided') => {
                const s = Journal.newSession({ topic: 'Practice', duration: 12, guidance: 'less', mode });
                const d = new Date();
                d.setDate(d.getDate() - daysAgo);
                s.date = d.toISOString();
                s.completed = true;
                Journal.saveSession(s);
            };
            makeSession(2);
            makeSession(1);
            makeSession(3, 'talk');
            UI.renderPracticeWeek();
            const days = [...document.querySelectorAll('#practiceDays .practice-day')];
            return {
                count: days.length,
                complete: days.filter(d => d.classList.contains('is-complete')).length,
                todayComplete: days.at(-1).classList.contains('is-complete'),
                talkDayComplete: days.at(-4).classList.contains('is-complete'),
                current: days.at(-1).getAttribute('aria-current'),
                summary: document.getElementById('practiceWeekSummary').textContent,
            };
        """) as! [String: Any]
        XCTAssertEqual(before["count"] as? Int, 7)
        XCTAssertEqual(before["complete"] as? Int, 2)
        XCTAssertEqual(before["todayComplete"] as? Bool, false)
        XCTAssertEqual(before["talkDayComplete"] as? Bool, false,
                       "an evening talk is not a meditation day")
        XCTAssertEqual(before["current"] as? String, "date")
        XCTAssertTrue((before["summary"] as? String ?? "").contains("2-day streak"))

        let completed = try await js("""
            UI.activeSession = Journal.newSession({ topic: 'Today', duration: 16, guidance: 'less', mode: 'guided' });
            UI.skipReflection();
            const today = document.querySelector('#practiceDays .practice-day:last-child');
            return {
                complete: today.classList.contains('is-complete'),
                celebrating: today.classList.contains('is-celebrating'),
                tick: !!today.querySelector('.practice-day-tick path'),
                label: today.getAttribute('aria-label'),
                announcement: document.getElementById('practiceWeekAnnouncement').textContent,
                summary: document.getElementById('practiceWeekSummary').textContent,
            };
        """) as! [String: Any]
        XCTAssertEqual(completed["complete"] as? Bool, true)
        XCTAssertEqual(completed["celebrating"] as? Bool, true)
        XCTAssertEqual(completed["tick"] as? Bool, true)
        XCTAssertTrue((completed["label"] as? String ?? "").contains("meditation complete"))
        XCTAssertTrue((completed["announcement"] as? String ?? "").contains("Today's meditation added"))
        XCTAssertTrue((completed["summary"] as? String ?? "").contains("3-day streak"))

        for screen in ["home", "journal", "teacher", "settings"] {
            try await js("UI.showScreen('\(screen)'); return true;")
            let weekVisible = try await jsBool("document.getElementById('practiceWeek').offsetParent !== null")
            XCTAssertTrue(weekVisible,
                          "practice ticks must remain visible on the \(screen) screen")
        }
    }

    func testOfflinePracticeFormUpdatesHistoryAndStreak() async throws {
        let result = try await js("""
            localStorage.clear();
            UI.showScreen('journal');
            const yesterdayDate = new Date();
            yesterdayDate.setDate(yesterdayDate.getDate() - 1);
            const yesterday = Journal._localDay(yesterdayDate);
            document.getElementById('offlinePracticeToggle').click();
            document.getElementById('offlinePracticeDate').value = yesterday;
            document.getElementById('offlinePracticeDuration').value = '22';
            document.getElementById('offlinePracticeTopic').value = 'Airport sitting';
            document.getElementById('offlinePracticeForm').requestSubmit();

            const first = Storage.getJournal().sessions.at(-1);
            Journal.logOfflinePractice({
                date: Journal._localDay(new Date()), duration: 14, topic: ''
            });
            UI.renderJournal();
            UI.renderPracticeWeek();
            const lastTwoDays = [...document.querySelectorAll('#practiceDays .practice-day')].slice(-2);
            return {
                mode: first.mode,
                topic: first.topic,
                duration: first.duration,
                day: Journal._localDay(first.date),
                yesterday,
                formClosed: document.getElementById('offlinePracticeForm').hidden,
                historyMarked: document.querySelector('#sessionList .session-offline') !== null,
                streak: Journal.stats().streak,
                lastTwoComplete: lastTwoDays.every(day => day.classList.contains('is-complete')),
                fallbackTopic: Storage.getJournal().sessions.at(-1).topic,
            };
        """) as! [String: Any]

        XCTAssertEqual(result["mode"] as? String, "offline")
        XCTAssertEqual(result["topic"] as? String, "Airport sitting")
        XCTAssertEqual(result["duration"] as? Int, 22)
        XCTAssertEqual(result["day"] as? String, result["yesterday"] as? String)
        XCTAssertEqual(result["formClosed"] as? Bool, true)
        XCTAssertEqual(result["historyMarked"] as? Bool, true)
        XCTAssertEqual(result["streak"] as? Int, 2)
        XCTAssertEqual(result["lastTwoComplete"] as? Bool, true)
        XCTAssertEqual(result["fallbackTopic"] as? String, "Offline practice")
    }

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

    func testInterviewChatInteractionStatesAndKeyboardComposer() async throws {
        try await js("""
            window.__releaseTeacherReply = null;
            let interviewTurns = 0;
            LLM.stream = async ({ system, user }) => {
                if ((system || '').includes('Interview mode')) {
                    interviewTurns++;
                    if (interviewTurns === 1) {
                        return await new Promise(resolve => {
                            window.__releaseTeacherReply = () =>
                                resolve('<question>What changed when you stopped resisting?</question>');
                        });
                    }
                    return '<closing>That recognition is enough for today.</closing>';
                }
                if ((user || '').includes('Your tasks')) {
                    return '<insights>**Working on now** allowing experience to unfold. '
                        + 'x'.repeat(200) + '</insights><suggestion>Notice the first impulse to resist.</suggestion>';
                }
                return 'A short word.';
            };
            UI.activeSession = Journal.newSession({ topic: 'Polished chat', duration: 12, guidance: 'less', mode: 'guided' });
            UI.openReflect();
            document.getElementById('reflectionText').value = 'I kept fighting the restlessness.';
            document.getElementById('saveReflectionBtn').click();
            return true;
        """)
        try await waitUntil("document.querySelector('#reflectChatLog .chat-typing') !== null")

        let loading = try await js("""
            const log = document.getElementById('reflectChatLog');
            const input = document.getElementById('reflectChatInput');
            return {
                logRole: log.getAttribute('role'),
                live: log.getAttribute('aria-live'),
                status: document.getElementById('reflectChatStatus').textContent,
                busy: document.getElementById('reflectChatPanel').getAttribute('aria-busy'),
                inputTag: input.tagName,
                inputDisabled: input.disabled,
                typingDots: document.querySelectorAll('#reflectChatLog .typing-dot').length,
            };
        """) as! [String: Any]
        XCTAssertEqual(loading["logRole"] as? String, "log")
        XCTAssertEqual(loading["live"] as? String, "polite")
        XCTAssertEqual(loading["status"] as? String, "Teacher is considering your reflection")
        XCTAssertEqual(loading["busy"] as? String, "true")
        XCTAssertEqual(loading["inputTag"] as? String, "TEXTAREA")
        XCTAssertEqual(loading["inputDisabled"] as? Bool, true)
        XCTAssertEqual(loading["typingDots"] as? Int, 3)

        try await js("window.__releaseTeacherReply(); return true;")
        try await waitUntil("document.getElementById('reflectChatStatus').textContent === 'Your turn'")
        let keyboard = try await js("""
            const input = document.getElementById('reflectChatInput');
            input.value = 'The sensations became workable.';
            const shift = new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true });
            const plain = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
            input.dispatchEvent(shift);
            const shiftPrevented = shift.defaultPrevented;
            input.dispatchEvent(plain);
            return { shiftPrevented, enterPrevented: plain.defaultPrevented };
        """) as! [String: Any]
        XCTAssertEqual(keyboard["shiftPrevented"] as? Bool, false,
                       "Shift+Enter must remain available for a new line")
        XCTAssertEqual(keyboard["enterPrevented"] as? Bool, true,
                       "Enter should send without inserting another line")
        try await waitUntil("document.getElementById('reflectChatLog').innerText.includes('recognition is enough')")
        try await waitUntil("document.getElementById('reflectChatStatus').textContent === 'Saved to your journal'")

        let finished = try await js("""
            return {
                userTurns: document.querySelectorAll('#reflectChatLog .chat-turn.chat-user').length,
                teacherTurns: document.querySelectorAll('#reflectChatLog .chat-turn.chat-teacher').length,
                composerHidden: document.getElementById('reflectChatForm').style.display === 'none',
                activeCleared: UI.activeSession === null,
            };
        """) as! [String: Any]
        XCTAssertEqual(finished["userTurns"] as? Int, 2)
        XCTAssertEqual(finished["teacherTurns"] as? Int, 2)
        XCTAssertEqual(finished["composerHidden"] as? Bool, true)
        XCTAssertEqual(finished["activeCleared"] as? Bool, true)
    }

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
            let attempts = 0;
            LLM.stream = async ({ system, user }) => {
                if ((system || '').includes('Interview mode')) {
                    attempts++;
                    if (attempts === 1) throw new Error('network down');
                    return '<question>What was clearest despite the interruption?</question>';
                }
                if ((user || '').includes('Your tasks')) {
                    return '<response>Saved after reconnecting.</response>'
                        + '<insights>**Working on now** returning after interruption. '
                        + 'x'.repeat(200) + '</insights><suggestion>Begin again gently.</suggestion>';
                }
                return 'A short word.';
            };
            UI.activeSession = Journal.newSession({ topic: 'Offline sit', duration: 10, guidance: 'less', mode: 'guided' });
            UI.openReflect();
            document.getElementById('reflectionText').value = 'Fine.';
            document.getElementById('saveReflectionBtn').click();
            return true;
        """)
        try await waitUntil("document.querySelector('#reflectChatLog .chat-retry') !== null")
        let failure = try await js("""
            return {
                text: document.getElementById('reflectChatLog').innerText,
                status: document.getElementById('reflectChatStatus').textContent,
                inputEnabled: !document.getElementById('reflectChatInput').disabled,
            };
        """) as! [String: Any]
        XCTAssertTrue((failure["text"] as? String ?? "").contains("could not respond"))
        XCTAssertEqual(failure["status"] as? String, "Reply paused")
        XCTAssertEqual(failure["inputEnabled"] as? Bool, true)

        try await js("document.querySelector('#reflectChatLog .chat-retry').click(); return true;")
        try await waitUntil("document.getElementById('reflectChatLog').innerText.includes('clearest despite')")
        // The session is already saved; ending after a successful retry must not lose it.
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
