/* main.js — boot and event wiring */

window.addEventListener('DOMContentLoaded', async () => {
    document.getElementById('versionDisplay').textContent = `v${VERSION}`;
    Sheets.init();
    Keyboard.init();

    await KB.load();
    UI.showScreen('home');

    // ----- scrolling: bars respond like native navigation bars -----
    let scrollQueued = false;
    window.addEventListener('scroll', () => {
        if (scrollQueued) return;
        scrollQueued = true;
        requestAnimationFrame(() => { scrollQueued = false; UI.onScroll(); });
    }, { passive: true });

    // When the keyboard rises in a chat, keep the latest message in view.
    window.addEventListener('resize', () => {
        if (document.body.classList.contains('keyboard-open') &&
            (UI._currentScreen === 'teacher' || UI._currentScreen === 'reflect')) {
            window.scrollTo(0, document.documentElement.scrollHeight);
        }
    });

    // ----- tabs -----
    // A sit keeps playing if the user leaves it (minimise, or a tab); the mini
    // player above the tab bar is the route back to it.
    document.querySelectorAll('.tab').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.nav;
            if (UI._currentScreen === target) {
                // Re-tapping the current tab pops a pushed page, then scrolls to the top.
                const pushed = ['sessionDetail', 'notebookPage'].find(id => PushPage.isOpen(id));
                if (pushed) PushPage.close(pushed);
                else window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
                return;
            }
            Haptics.selection();
            UI.showScreen(target);
        });
    });
    document.getElementById('miniPlayerOpen').addEventListener('click', () => {
        if (UI.sitResumable()) UI.showScreen('sit');
    });
    document.getElementById('miniPlayerToggle').addEventListener('click', () => {
        audioManager.togglePlayPause();
        Haptics.light();
    });

    // ----- toast -----
    document.getElementById('errorMessage').addEventListener('click', () => UI.dismissError());

    // ----- home -----
    const promptInput = document.getElementById('prompt');
    const durationInput = document.getElementById('duration');

    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            UI.openComposer({ topic: btn.dataset.topic, duration: btn.dataset.duration });
        });
    });
    document.getElementById('customSitBtn').addEventListener('click', () => UI.openComposer());
    document.getElementById('walkingBtn').addEventListener('click', () => {
        UI.openComposer({ topic: 'Walking meditation', duration: 15, walking: true });
    });
    document.getElementById('walkingWhere').addEventListener('change', () => Haptics.selection());

    document.getElementById('savedMeditationList').addEventListener('click', (event) => {
        const button = event.target.closest('[data-saved-meditation]');
        if (button) UI.beginSavedMeditation(button.dataset.savedMeditation);
    });

    document.getElementById('guidance').addEventListener('change', () => Haptics.selection());
    document.getElementById('voiceGuidance').addEventListener('change', () => {
        UI.syncGuidance();
        Haptics.selection();
    });
    document.getElementById('intervalBell').addEventListener('change', () => Haptics.selection());
    durationInput.addEventListener('input', () => UI.syncIntervalOptions());

    // Steppers (− n min +) clamp to their input's min/max.
    document.addEventListener('click', (e) => {
        const step = e.target.closest('[data-step-target]');
        if (!step) return;
        const input = document.getElementById(step.dataset.stepTarget);
        const min = Number(input.min) || 1;
        const max = Number(input.max) || 90;
        const next = Math.min(max, Math.max(min, (parseInt(input.value, 10) || min) + Number(step.dataset.step)));
        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        Haptics.selection();
    });

    document.getElementById('meditationForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const topic = promptInput.value.trim();
        const duration = parseInt(durationInput.value, 10);
        const guidance = UI.getGuidance();
        if (guidance !== 'bells-only' && !topic) {
            UI.showError('Choose a topic for the sit.');
            promptInput.focus();
            return;
        }
        if (!duration || duration < 1) {
            UI.showError('Choose a duration.');
            return;
        }
        UI.beginSession({ topic: topic || 'Silent sitting', duration, guidance, walking: UI.getWalking() });
    });

    // ----- Retreat Path -----
    document.getElementById('pathCardOpen').addEventListener('click', () => UI.showScreen('path'));
    document.getElementById('pathBeginBtn').addEventListener('click', () => {
        if (UI.sitResumable()) UI.showScreen('sit');
        else UI.beginPathSit();
    });

    // Tap a waypoint to open its description; the action inside selects it for
    // practice (earlier stages can be revisited; later ones stay locked).
    document.getElementById('pathWaypoints').addEventListener('click', (e) => {
        const practice = e.target.closest('.wp-practice');
        if (practice) {
            UI.selectPathStage(Number(practice.closest('.wp').dataset.stage));
            Haptics.selection();
            return;
        }
        const head = e.target.closest('.wp-head');
        if (head) UI.toggleWaypoint(Number(head.closest('.wp').dataset.stage));
    });

    // The Retreat Path has its own exact-minute duration, independent of the
    // quick-start form. Commit typed values on change; the step buttons commit
    // each one-minute adjustment immediately.
    const pathDurationInput = document.getElementById('pathDurationInput');
    pathDurationInput.addEventListener('change', (e) => UI.setPathDuration(e.target.value));
    document.getElementById('pathDurationDecrease').addEventListener('click', () => {
        UI.adjustPathDuration(-1);
        Haptics.selection();
    });
    document.getElementById('pathDurationIncrease').addEventListener('click', () => {
        UI.adjustPathDuration(1);
        Haptics.selection();
    });
    document.getElementById('pathCustomGuidanceToggle').addEventListener('click', () => {
        UI.setPathGuidanceOpen(!Sheets.isOpen('pathOptionsSheet'));
    });
    document.getElementById('continuePathBtn').addEventListener('click', () => UI.beginPathSit());

    document.getElementById('talkBtn').addEventListener('click', () => UI.beginTalk());
    document.getElementById('readBtn').addEventListener('click', () => UI.showHomeReading());
    document.getElementById('anotherReadingBtn').addEventListener('click', () => UI.showHomeReading());

    // ----- prepare -----
    document.getElementById('startSitBtn').addEventListener('click', () => UI.startSit());
    document.getElementById('stillReadingBtn').addEventListener('click', () => UI._clearAutoStart());
    document.getElementById('cancelPrepareBtn').addEventListener('click', () => UI.cancelPrepare());

    // ----- sit -----
    document.getElementById('playPauseBtn').addEventListener('click', () => {
        audioManager.togglePlayPause();
        Haptics.light();
    });
    document.getElementById('skipBackBtn').addEventListener('click', () => audioManager.skip(-15));
    document.getElementById('skipForwardBtn').addEventListener('click', () => audioManager.skip(15));
    document.getElementById('finishSitBtn').addEventListener('click', () => UI.finishSit());
    document.getElementById('minimizeSitBtn').addEventListener('click', () => UI.minimizeSit());
    document.getElementById('backToReadingBtn').addEventListener('click', () => UI.backToReading());
    document.getElementById('toggleScriptBtn').addEventListener('click', () => Sheets.open('scriptSheet'));

    audioManager.onComplete = () => {
        // Let the final bell ring out, then move to reflection. Fires only at the
        // natural end of the timeline (stopPlayback pauses, so manual Finish and
        // new sessions never reach here) — finalize even if the user navigated
        // away mid-sit, or the session would never be saved to the journal. Skip
        // only if reflect is already open (user hit Finish during the 1.5s wait).
        setTimeout(() => {
            const reflectVisible = document.querySelector('[data-screen="reflect"]').style.display !== 'none';
            if (UI.activeSession && !reflectVisible) UI.finishSit();
        }, 1500);
    };
    audioManager.onPlayState = (isPlaying) => {
        const btn = document.getElementById('playPauseBtn');
        btn.querySelector('.play-icon').style.display = isPlaying ? 'none' : 'block';
        btn.querySelector('.pause-icon').style.display = isPlaying ? 'block' : 'none';
        btn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
        document.getElementById('breathCircle').classList.toggle('breathing', isPlaying);
        UI.updateAccessories();
    };
    audioManager.onTick = () => UI.updateMiniPlayer();

    // ----- reflect -----
    document.getElementById('saveReflectionBtn').addEventListener('click', () => UI.saveReflection());
    document.getElementById('skipReflectionBtn').addEventListener('click', () => UI.skipReflection());
    document.getElementById('reflectDoneBtn').addEventListener('click', () => UI.showScreen('home'));
    document.getElementById('reflectChatForm').addEventListener('submit', (e) => {
        e.preventDefault();
        UI.sendInterviewReply();
    });
    const reflectChatInput = document.getElementById('reflectChatInput');
    reflectChatInput.addEventListener('input', () => UI.resizeInterviewComposer());
    reflectChatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            document.getElementById('reflectChatForm').requestSubmit();
        }
    });
    document.getElementById('endInterviewBtn').addEventListener('click', () => UI.endInterview());

    // ----- journal -----
    document.getElementById('sessionList').addEventListener('click', (e) => {
        const row = e.target.closest('[data-session-id]');
        if (row) UI.openSessionDetail(row.dataset.sessionId);
    });
    document.getElementById('sessionDetailBack').addEventListener('click', () => PushPage.close('sessionDetail'));
    document.getElementById('notebookOpen').addEventListener('click', () => PushPage.open('notebookPage'));
    document.querySelectorAll('[data-push-back]').forEach(btn => {
        btn.addEventListener('click', () => PushPage.close(btn.dataset.pushBack));
    });
    document.querySelectorAll('.push-page').forEach(page => {
        page.addEventListener('scroll', () => {
            page.querySelector('.flow-bar').classList.toggle('is-scrolled', page.scrollTop > 40);
        }, { passive: true });
    });

    UI.prepareOfflinePracticeForm();
    document.getElementById('offlinePracticeToggle').addEventListener('click', () => {
        UI.setOfflinePracticeFormOpen(!Sheets.isOpen('offlineSheet'));
    });
    document.getElementById('offlinePracticeCancel').addEventListener('click', () => {
        UI.setOfflinePracticeFormOpen(false);
    });
    document.getElementById('offlinePracticeForm').addEventListener('submit', (event) => {
        event.preventDefault();
        UI.logOfflinePractice();
    });

    // ----- teacher -----
    const chatInput = document.getElementById('chatInput');
    const chatSendBtn = document.getElementById('chatSendBtn');
    UI._syncSendButton(chatInput, chatSendBtn);
    document.getElementById('chatForm').addEventListener('submit', (e) => {
        e.preventDefault();
        UI.sendChat();
    });
    chatInput.addEventListener('input', () => {
        autoGrow(chatInput);
        if (!UI._chatBusy) UI._syncSendButton(chatInput, chatSendBtn);
    });
    chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            document.getElementById('chatForm').requestSubmit();
        }
    });
    document.getElementById('newChatBtn').addEventListener('click', () => UI.newChat());
    document.getElementById('chatLog').addEventListener('click', (e) => {
        const suggestion = e.target.closest('[data-question]');
        if (!suggestion) return;
        chatInput.value = suggestion.dataset.question;
        UI.sendChat();
    });

    // ----- settings (saved as they change) -----
    let settingsTimer = null;
    const settingsForm = document.getElementById('settingsForm');
    settingsForm.addEventListener('input', (e) => {
        if (e.target.type === 'file') return;
        if (e.target.id === 'speedRange') {
            document.getElementById('speedValue').textContent = `${e.target.value}×`;
        }
        clearTimeout(settingsTimer);
        settingsTimer = setTimeout(() => UI.saveSettingsFromForm(), 350);
    });
    settingsForm.addEventListener('change', (e) => {
        if (e.target.type === 'file') return;
        clearTimeout(settingsTimer);
        if (e.target.id === 'ttsProviderSelect') {
            Storage.saveSettings({ ttsProvider: e.target.value });
            UI.populateVoiceSelect();
        }
        UI.saveSettingsFromForm();
        UI.syncSelectValues();
        if (e.target.id === 'pathEnabled') {
            Haptics.selection();
            UI.renderHome();
        }
    });
    document.getElementById('refreshVoicesBtn').addEventListener('click', () => UI.refreshVoices());
    document.getElementById('resetPathBtn').addEventListener('click', () => UI.confirmResetPath());
    document.getElementById('importReadingsInput').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const n = Storage.importReadings(await file.text());
            KB.readings = Storage.getImportedReadings();
            document.getElementById('readingsStatus').textContent = `${n} readings imported`;
        } catch (error) {
            UI.showError('Import failed: ' + error.message);
        }
        e.target.value = '';
    });
    document.getElementById('exportJournalBtn').addEventListener('click', () => Storage.exportJournal());
    document.getElementById('importJournalInput').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            Storage.importJournal(await file.text());
            UI.showError('');
            UI.renderJournal();
            UI.renderPracticeWeek();
        } catch (error) {
            UI.showError('Import failed: ' + error.message);
        }
        e.target.value = '';
    });

    // ----- keyboard shortcuts during a sit -----
    document.addEventListener('keydown', (e) => {
        const sitVisible = document.querySelector('[data-screen="sit"]').style.display !== 'none';
        if (!sitVisible || Sheets._stack.length || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        switch (e.key.toLowerCase()) {
            case ' ':
                e.preventDefault();
                audioManager.togglePlayPause();
                break;
            case 'escape':
                UI.finishSit();
                break;
            case 'arrowleft':
                e.preventDefault();
                audioManager.skip(-15);
                break;
            case 'arrowright':
                e.preventDefault();
                audioManager.skip(15);
                break;
        }
    });
});

window.addEventListener('beforeunload', () => audioManager.dispose());

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        const basePath = new URL('.', window.location.href).pathname;
        navigator.serviceWorker.register('./sw.js', { scope: basePath }).catch(err => {
            console.log('ServiceWorker registration failed:', err);
        });
    });
}
