/* main.js — boot and event wiring */

window.addEventListener('DOMContentLoaded', async () => {
    document.getElementById('versionDisplay').textContent = `v${VERSION}`;

    await KB.load();
    UI.showScreen('home');

    // ----- navigation -----
    // A sit keeps playing if the user navigates away; the sit screen is only ever
    // shown by UI.startSit, so the "Sit" tab doubles as the route back to it.
    const sitResumable = () =>
        UI.activeSession && audioManager.player.src && !audioManager.player.ended &&
        (audioManager.isPlaying || audioManager.player.currentTime > 0);
    document.querySelectorAll('.nav-link').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.dataset.nav === 'home' && sitResumable()) {
                UI.showScreen('sit');
                btn.classList.add('active'); // no nav-link maps to 'sit'
                return;
            }
            UI.showScreen(btn.dataset.nav);
        });
    });

    // ----- home -----
    const promptInput = document.getElementById('prompt');
    const durationInput = document.getElementById('duration');
    const guidanceSelect = document.getElementById('guidance');

    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            promptInput.value = btn.dataset.topic;
            durationInput.value = btn.dataset.duration;
            if (guidanceSelect.value === 'bells-only') guidanceSelect.value = 'medium';
            document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        });
    });
    [promptInput, durationInput].forEach(input => {
        input.addEventListener('input', () => {
            document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
        });
    });

    document.getElementById('savedMeditationList').addEventListener('click', (event) => {
        const button = event.target.closest('[data-saved-meditation]');
        if (button) UI.beginSavedMeditation(button.dataset.savedMeditation);
    });

    guidanceSelect.addEventListener('change', () => {
        document.getElementById('intervalBellGroup').style.display =
            guidanceSelect.value === 'bells-only' ? 'block' : 'none';
    });

    document.getElementById('meditationForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const topic = promptInput.value.trim();
        const duration = parseInt(durationInput.value, 10);
        const guidance = guidanceSelect.value;
        if (guidance !== 'bells-only' && !topic) {
            UI.showError('Choose a topic for the sit.');
            return;
        }
        if (!duration || duration < 1) {
            UI.showError('Choose a duration.');
            return;
        }
        UI.beginSession({ topic: topic || 'Silent sitting', duration, guidance });
    });

    // ----- Retreat Path screen -----
    // The home card is only an entry point; the path lives on its own screen.
    document.getElementById('pathCard').addEventListener('click', () => UI.showScreen('path'));

    // Tap a waypoint to open its description; the action inside selects it for
    // practice (earlier stages can be revisited; later ones stay locked).
    document.getElementById('pathWaypoints').addEventListener('click', (e) => {
        const practice = e.target.closest('.wp-practice');
        if (practice) {
            UI.selectPathStage(Number(practice.closest('.wp').dataset.stage));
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
    });
    document.getElementById('pathDurationIncrease').addEventListener('click', () => {
        UI.adjustPathDuration(1);
    });
    document.getElementById('pathCustomGuidanceToggle').addEventListener('click', () => {
        const panel = document.getElementById('pathCustomGuidancePanel');
        UI.setPathGuidanceOpen(panel.hidden);
    });

    document.getElementById('continuePathBtn').addEventListener('click', () => {
        const stage = KB.currentPathStage();
        if (!stage) return;
        const duration = UI.setPathDuration(pathDurationInput.value);
        UI.beginSession({
            topic: stage.instruction_focus,
            duration,
            guidance: 'medium',
            pathStage: stage,
            customGuidance: document.getElementById('pathCustomGuidance').value.trim(),
        });
    });

    document.getElementById('talkBtn').addEventListener('click', () => UI.beginTalk());
    document.getElementById('readBtn').addEventListener('click', () => UI.showHomeReading());

    // ----- prepare -----
    document.getElementById('startSitBtn').addEventListener('click', () => UI.startSit());
    document.getElementById('stillReadingBtn').addEventListener('click', () => UI._clearAutoStart());
    document.getElementById('cancelPrepareBtn').addEventListener('click', () => {
        UI._genToken++;
        audioManager.stopPlayback();
        UI.activeSession = null;
        UI.showScreen('home');
    });

    // ----- sit -----
    document.getElementById('playPauseBtn').addEventListener('click', () => audioManager.togglePlayPause());
    document.getElementById('skipBackBtn').addEventListener('click', () => audioManager.skip(-15));
    document.getElementById('skipForwardBtn').addEventListener('click', () => audioManager.skip(15));
    document.getElementById('finishSitBtn').addEventListener('click', () => UI.finishSit());
    document.getElementById('backToReadingBtn').addEventListener('click', () => UI.backToReading());
    document.getElementById('toggleScriptBtn').addEventListener('click', () => {
        const display = document.getElementById('scriptDisplay');
        const hidden = display.style.display === 'none';
        display.style.display = hidden ? 'block' : 'none';
        document.getElementById('toggleScriptBtn').textContent = hidden ? 'Hide script' : 'Show script';
    });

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
        document.getElementById('breathCircle').classList.toggle('breathing', isPlaying);
    };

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
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            document.getElementById('reflectChatForm').requestSubmit();
        }
    });
    document.getElementById('endInterviewBtn').addEventListener('click', () => UI.endInterview());

    // ----- journal -----
    document.getElementById('exportJournalBtn').addEventListener('click', () => Storage.exportJournal());
    document.getElementById('importJournalInput').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            Storage.importJournal(await file.text());
            UI.showError('');
            UI.renderJournal();
        } catch (error) {
            UI.showError('Import failed: ' + error.message);
        }
        e.target.value = '';
    });
    UI.prepareOfflinePracticeForm();
    document.getElementById('offlinePracticeToggle').addEventListener('click', () => {
        const open = document.getElementById('offlinePracticeForm').hidden;
        UI.setOfflinePracticeFormOpen(open);
    });
    document.getElementById('offlinePracticeCancel').addEventListener('click', () => {
        UI.setOfflinePracticeFormOpen(false);
    });
    document.getElementById('offlinePracticeForm').addEventListener('submit', (event) => {
        event.preventDefault();
        UI.logOfflinePractice();
    });

    // ----- teacher -----
    document.getElementById('chatForm').addEventListener('submit', (e) => {
        e.preventDefault();
        UI.sendChat();
    });

    // ----- settings -----
    document.getElementById('saveSettingsBtn').addEventListener('click', () => UI.saveSettingsFromForm());
    document.getElementById('refreshVoicesBtn').addEventListener('click', () => UI.refreshVoices());
    document.getElementById('ttsProviderSelect').addEventListener('change', (e) => {
        Storage.saveSettings({ ttsProvider: e.target.value });
        UI.populateVoiceSelect();
    });
    document.getElementById('speedRange').addEventListener('input', (e) => {
        document.getElementById('speedValue').textContent = `${e.target.value}×`;
    });
    // Two-tap confirm — native confirm() is a silent no-op in the iOS WKWebView
    // (no WKUIDelegate), so the button itself asks for confirmation.
    const resetPathBtn = document.getElementById('resetPathBtn');
    let resetPathTimer = null;
    resetPathBtn.addEventListener('click', () => {
        if (resetPathTimer) {
            clearTimeout(resetPathTimer);
            resetPathTimer = null;
            resetPathBtn.textContent = 'Reset path to stage 1';
            Journal.resetPath();
            UI.renderHome();
        } else {
            resetPathBtn.textContent = 'Tap again to confirm';
            resetPathTimer = setTimeout(() => {
                resetPathTimer = null;
                resetPathBtn.textContent = 'Reset path to stage 1';
            }, 4000);
        }
    });
    document.getElementById('importReadingsInput').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const n = Storage.importReadings(await file.text());
            KB.readings = Storage.getImportedReadings();
            document.getElementById('readingsStatus').textContent = `${n} readings imported.`;
        } catch (error) {
            UI.showError('Import failed: ' + error.message);
        }
        e.target.value = '';
    });

    // ----- keyboard shortcuts during a sit -----
    document.addEventListener('keydown', (e) => {
        const sitVisible = document.querySelector('[data-screen="sit"]').style.display !== 'none';
        if (!sitVisible || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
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
