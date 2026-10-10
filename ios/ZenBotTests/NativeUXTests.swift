import XCTest
import WebKit
@testable import ZenBot

/* v3.17 native-app shell: tab bar + per-tab scroll memory, sheets, the pushed
   journal detail, the mini player for a sit left running, Settings that save as
   they change, and the native bits of the wrapper (no web-form accessory bar).
   Driven through the real web app over zenbot:// in a real WKWebView. */
@MainActor
final class NativeUXTests: XCTestCase {

    var webView: WKWebView!

    override func setUp() async throws {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: "zenbot")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WebView.makeWebView(frame: CGRect(x: 0, y: 0, width: 393, height: 852), configuration: config)

        let window = UIWindow(frame: webView.frame)
        window.rootViewController = UIViewController()
        window.rootViewController!.view.addSubview(webView)
        window.makeKeyAndVisible()

        webView.load(URLRequest(url: URL(string: "zenbot://app/index.html")!))
        for _ in 0..<60 {
            let ready = try? await webView.evaluateJavaScript(
                "typeof UI !== 'undefined' && !!KB.principles && !!KB.path")
            if ready as? Bool == true { break }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        try await js("""
            localStorage.clear();
            Storage.saveSettings({ anthropicKey: 'sk-test' });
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

    private func waitUntil(_ expr: String, timeout: Double = 5,
                           file: StaticString = #filePath, line: UInt = #line) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if try await jsBool(expr) { return }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        XCTFail("condition not met within \(Int(timeout))s: \(expr)", file: file, line: line)
    }

    func testFormAccessoryBarIsRemoved() {
        let content = webView.scrollView.subviews.first {
            String(describing: type(of: $0)).hasPrefix("WKContent")
        }
        XCTAssertNotNil(content, "WKWebView content view not found")
        XCTAssertTrue(String(describing: object_getClass(content!)!).hasSuffix("_AwareNoAccessory"),
                      "content view must carry the no-accessory subclass")
        XCTAssertNil(content?.inputAccessoryView,
                     "the ‹ › ✓ web-form bar must not appear above the keyboard")
    }

    func testTabsSwitchAndRememberScroll() async throws {
        let result = try await js("""
            const tab = name => document.querySelector(`.tab[data-nav="${name}"]`);
            tab('journal').click();
            const onJournal = document.body.dataset.current === 'journal'
                && document.getElementById('topBarTitle').textContent === 'Journal'
                && tab('journal').getAttribute('aria-current') === 'page';
            tab('home').click();
            window.scrollTo(0, 300);
            const homeY = window.scrollY;
            tab('settings').click();
            const settingsTop = window.scrollY === 0;
            tab('home').click();
            return { onJournal, homeY, back: window.scrollY, settingsTop };
        """) as! [String: Any]
        XCTAssertEqual(result["onJournal"] as? Bool, true)
        XCTAssertGreaterThan(result["homeY"] as? Int ?? 0, 0, "home must be scrollable in the fixture")
        XCTAssertEqual(result["back"] as? Int, result["homeY"] as? Int,
                       "returning to a tab restores where it was scrolled")
        XCTAssertEqual(result["settingsTop"] as? Bool, true)
    }

    func testPresetOpensComposerSheetAndBeginStartsPrepare() async throws {
        try await js("document.querySelectorAll('.preset-btn')[2].click(); return true;")
        try await waitUntil("Sheets.isOpen('composerSheet') && !document.getElementById('composerSheet').hidden")
        let filled = try await js("""
            return {
                topic: document.getElementById('prompt').value,
                duration: document.getElementById('duration').value,
                guidance: UI.getGuidance(),
            };
        """) as! [String: Any]
        XCTAssertEqual(filled["topic"] as? String, "Open awareness meditation")
        XCTAssertEqual(filled["duration"] as? String, "15")

        // Spoken guidance off = bells only: reveals the interval control, which offers
        // only bells that ring inside the sit; the stepper clamps at its minimum.
        let bells = try await js("""
            const voice = document.getElementById('voiceGuidance');
            voice.checked = false;
            voice.dispatchEvent(new Event('change', { bubbles: true }));
            const shown = document.getElementById('intervalBellGroup').style.display !== 'none';
            const fifteenAllowed = !document.querySelector('input[name="intervalBell"][value="15"]').disabled;
            const minus = document.querySelector('[data-step-target="duration"][data-step="-1"]');
            document.getElementById('duration').value = '1';
            minus.click();
            return {
                shown, fifteenAllowed, guidance: UI.getGuidance(),
                clamped: document.getElementById('duration').value,
                fiveDisabledAtOne: document.querySelector('input[name="intervalBell"][value="5"]').disabled,
            };
        """) as! [String: Any]
        XCTAssertEqual(bells["shown"] as? Bool, true)
        XCTAssertEqual(bells["guidance"] as? String, "bells-only")
        XCTAssertEqual(bells["fifteenAllowed"] as? Bool, false, "a 15-min bell can't ring in a 15-min sit")
        XCTAssertEqual(bells["clamped"] as? String, "1")
        XCTAssertEqual(bells["fiveDisabledAtOne"] as? Bool, true)

        // Beginning closes the sheet and hides the tab bar for the full-screen flow.
        try await js("""
            audioManager.ensureAudioContext = async () => {};
            audioManager.createBellsOnlyMeditation = async () => {};
            LLM.stream = async () => '';
            document.getElementById('beginBtn').click();
            return true;
        """)
        try await waitUntil("document.body.dataset.current === 'prepare'")
        let flow = try await js("""
            return {
                sheetClosed: !Sheets.isOpen('composerSheet'),
                inFlow: document.body.classList.contains('in-flow'),
                tabBarHidden: getComputedStyle(document.getElementById('tabBar')).pointerEvents === 'none',
            };
        """) as! [String: Any]
        XCTAssertEqual(flow["sheetClosed"] as? Bool, true)
        XCTAssertEqual(flow["inFlow"] as? Bool, true)
        XCTAssertEqual(flow["tabBarHidden"] as? Bool, true)
        try await waitUntil("!document.getElementById('startSitBtn').disabled")
        try await js("document.getElementById('cancelPrepareBtn').click(); return true;")
        try await waitUntil("document.body.dataset.current === 'home' && !document.body.classList.contains('in-flow')")
    }

    func testMinimizedSitShowsMiniPlayerAndReturns() async throws {
        try await js("""
            UI.beginSavedMeditation('arriving-in-the-body');
            audioManager.player.muted = true;
            return true;
        """)
        try await waitUntil("audioManager.player.currentTime > 0", timeout: 10)
        try await js("document.getElementById('minimizeSitBtn').click(); return true;")
        try await waitUntil("document.body.dataset.current === 'home'")
        let mini = try await js("""
            const el = document.getElementById('miniPlayer');
            return {
                shown: !el.hidden,
                title: document.getElementById('miniPlayerTitle').textContent,
                time: document.getElementById('miniPlayerTime').textContent,
                stillPlaying: audioManager.isPlaying,
            };
        """) as! [String: Any]
        XCTAssertEqual(mini["shown"] as? Bool, true)
        XCTAssertEqual(mini["title"] as? String, "Arriving in the Body")
        XCTAssertTrue((mini["time"] as? String ?? "").contains("left"))
        XCTAssertEqual(mini["stillPlaying"] as? Bool, true, "minimising must not stop the sit")

        // One accessory slot: during a sit the home card and Path bar don't offer a new Begin.
        let slot = try await js("""
            const heroLabel = document.getElementById('pathBeginBtn').textContent;
            document.querySelector('.tab[data-nav="path"]').click();
            return {
                heroLabel,
                barHidden: getComputedStyle(document.getElementById('pathPracticeBar')).display === 'none',
                miniShown: !document.getElementById('miniPlayer').hidden,
            };
        """) as! [String: Any]
        XCTAssertEqual(slot["heroLabel"] as? String, "Return to your sit")
        XCTAssertEqual(slot["barHidden"] as? Bool, true)
        XCTAssertEqual(slot["miniShown"] as? Bool, true)

        // The mini player follows across tabs and leads back into the sit.
        try await js("document.querySelector('.tab[data-nav=\"journal\"]').click(); return true;")
        let followsTabs = try await jsBool("!document.getElementById('miniPlayer').hidden")
        XCTAssertTrue(followsTabs)
        try await js("document.getElementById('miniPlayerOpen').click(); return true;")
        try await waitUntil("document.body.dataset.current === 'sit'")
        let hiddenInSit = try await jsBool("document.getElementById('miniPlayer').hidden")
        XCTAssertTrue(hiddenInSit)
        try await js("document.getElementById('finishSitBtn').click(); return true;")
        try await waitUntil("document.body.dataset.current === 'reflect'")
        try await js("document.getElementById('skipReflectionBtn').click(); return true;")
        try await waitUntil("document.getElementById('miniPlayer').hidden && document.body.dataset.current === 'home'")
    }

    func testSettingsSaveAsTheyChange() async throws {
        try await js("""
            document.querySelector('.tab[data-nav="settings"]').click();
            const name = document.getElementById('userName');
            name.value = 'Ada';
            name.dispatchEvent(new Event('input', { bubbles: true }));
            const path = document.getElementById('pathEnabled');
            path.checked = false;
            path.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
        """)
        try await waitUntil("Storage.getSettings().userName === 'Ada'")
        let state = try await js("""
            return {
                pathEnabled: Storage.getSettings().pathEnabled,
                pathTabHidden: document.querySelector('.tab[data-nav="path"]').style.display === 'none',
                voiceLabel: document.querySelector('#voiceSelect').closest('.select-row')
                    .querySelector('.select-value').textContent,
                noSaveButton: !document.getElementById('saveSettingsBtn'),
            };
        """) as! [String: Any]
        XCTAssertEqual(state["pathEnabled"] as? Bool, false)
        XCTAssertEqual(state["pathTabHidden"] as? Bool, true)
        XCTAssertFalse((state["voiceLabel"] as? String ?? "").contains("("),
                       "picker rows show the short option name")
        XCTAssertEqual(state["noSaveButton"] as? Bool, true)
    }

    func testResetPathAsksThroughAnActionSheet() async throws {
        try await js("""
            const j = Storage.getJournal();
            j.path = { v: 2, stage: 4, frontier: 4, sitsAtStage: 1 };
            Storage.saveJournal(j);
            document.querySelector('.tab[data-nav="settings"]').click();
            document.getElementById('resetPathBtn').click();
            return true;
        """)
        try await waitUntil("Sheets.isOpen('confirmSheet')")
        try await js("document.querySelector('#confirmSheet .action-cancel').click(); return true;")
        try await waitUntil("!Sheets.isOpen('confirmSheet')")
        let kept = try await jsBool("Journal.pathState().frontier === 4")
        XCTAssertTrue(kept, "cancel keeps the path")

        try await js("document.getElementById('resetPathBtn').click(); return true;")
        try await waitUntil("Sheets.isOpen('confirmSheet')")
        try await js("document.getElementById('confirmOk').click(); return true;")
        try await waitUntil("Journal.pathState().frontier === 1")
    }

    func testJournalRowPushesDetailAndTabPopsIt() async throws {
        try await js("""
            const s = Journal.newSession({ topic: 'Body scan', duration: 12, guidance: 'less', mode: 'guided' });
            s.completed = true;
            s.reflection = 'Warmth in the hands.';
            s.ratings = { concentration: 4 };
            s.interview = [{ role: 'teacher', text: 'Where was the warmth?' }];
            s.suggestion = 'Begin with the hands.';
            Journal.saveSession(s);
            document.querySelector('.tab[data-nav="journal"]').click();
            document.querySelector('#sessionList .session-row').click();
            return true;
        """)
        try await waitUntil("PushPage.isOpen('sessionDetail')")
        let detail = try await js("return document.getElementById('sessionDetail').innerText;") as? String ?? ""
        for text in ["Body scan", "Warmth in the hands.", "Where was the warmth?", "Begin with the hands.", "Concentration"] {
            XCTAssertTrue(detail.contains(text), "detail is missing \(text)")
        }
        // Re-tapping the current tab pops back to the list, like UINavigationController.
        try await js("document.querySelector('.tab[data-nav=\"journal\"]').click(); return true;")
        try await waitUntil("!PushPage.isOpen('sessionDetail')")
    }

    func testClosingShowsTheWeekAndCelebratesTodaysFirstSit() async throws {
        try await js("""
            LLM.complete = async ({ system }) => (system || '').includes('Interview mode')
                ? '<closing>Rest there.</closing>'
                : '<insights></insights><suggestion>Again tomorrow.</suggestion>';
            UI.activeSession = Journal.newSession({ topic: 'Breath', duration: 10, guidance: 'less', mode: 'guided' });
            UI.openReflect();
            document.getElementById('reflectionText').value = 'Quiet.';
            document.getElementById('saveReflectionBtn').click();
            return true;
        """)
        try await waitUntil("document.getElementById('reflectDoneBtn').style.display !== 'none' && !document.getElementById('reflectDoneBtn').disabled")
        let closing = try await js("""
            const today = document.querySelector('#closingWeek .practice-day:last-child');
            return {
                days: document.querySelectorAll('#closingWeek .practice-day').length,
                celebrating: today.classList.contains('is-celebrating'),
                complete: today.classList.contains('is-complete'),
                note: document.getElementById('teacherClosingText').textContent,
                status: document.getElementById('reflectChatStatus').textContent,
            };
        """) as! [String: Any]
        XCTAssertEqual(closing["days"] as? Int, 7)
        XCTAssertEqual(closing["celebrating"] as? Bool, true, "today's tick fills in on the closing screen")
        XCTAssertEqual(closing["complete"] as? Bool, true)
        XCTAssertEqual(closing["note"] as? String, "Saved to your journal.", "confirmation sits by Done")
        XCTAssertEqual(closing["status"] as? String, "Finished", "the header doesn't repeat it")
        // Back home it is already counted, so it doesn't celebrate twice.
        try await js("document.getElementById('reflectDoneBtn').click(); return true;")
        try await Task.sleep(nanoseconds: 600_000_000)
        let again = try await jsBool("document.querySelector('#practiceDays .practice-day:last-child').classList.contains('is-celebrating')")
        XCTAssertFalse(again)
    }

    func testPracticeBarOnlyOnPathAndChipMirrorsDuration() async throws {
        let state = try await js("""
            const bar = document.getElementById('pathPracticeBar');
            const homeHidden = getComputedStyle(bar).display === 'none';
            document.querySelector('.tab[data-nav="path"]').click();
            const pathShown = getComputedStyle(bar).display !== 'none';
            document.getElementById('pathCustomGuidanceToggle').click();
            document.getElementById('pathDurationIncrease').click();
            return {
                homeHidden, pathShown,
                sheet: Sheets.isOpen('pathOptionsSheet'),
                chip: document.getElementById('pathDurationChip').textContent,
                saved: Storage.getSettings().pathDuration,
            };
        """) as! [String: Any]
        XCTAssertEqual(state["homeHidden"] as? Bool, true)
        XCTAssertEqual(state["pathShown"] as? Bool, true)
        XCTAssertEqual(state["sheet"] as? Bool, true)
        XCTAssertEqual(state["chip"] as? String, "11 min")
        XCTAssertEqual(state["saved"] as? Int, 11)
    }
}
