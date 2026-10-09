/* ui.js — screens, flows, and rendering. One UI object orchestrates everything. */

const UI = {
    activeSession: null,
    activeScript: null,
    chatMessages: [],
    _genToken: 0,
    _lastBeginAt: 0,

    // ---------- utilities ----------
    showScreen(name) {
        // Leaving the prepare screen by any route kills a pending auto-start —
        // startSit() must never fire under a different screen.
        if (name !== 'prepare') this._clearAutoStart();
        document.querySelectorAll('.screen').forEach(s => {
            s.style.display = s.dataset.screen === name ? 'block' : 'none';
        });
        document.querySelectorAll('.nav-link').forEach(b => {
            b.classList.toggle('active', b.dataset.nav === name);
        });
        this.renderPracticeWeek();
        if (name === 'home') this.renderHome();
        if (name === 'path') this.renderPath({ scrollToCurrent: true });
        if (name === 'journal') this.renderJournal();
        if (name === 'settings') this.renderSettings();
        window.scrollTo(0, 0);
    },

    _errorTimer: null,
    showError(message) {
        const el = document.getElementById('errorMessage');
        if (this._errorTimer) clearTimeout(this._errorTimer);
        if (!message) { el.style.display = 'none'; return; }
        el.textContent = message;
        el.style.display = 'block';
        this._errorTimer = setTimeout(() => { el.style.display = 'none'; }, 8000);
    },

    escapeHtml(s) {
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },

    renderPracticeWeek({ celebrateToday = false } = {}) {
        const daysEl = document.getElementById('practiceDays');
        if (!daysEl) return;
        const week = Journal.practiceWeek();
        const stats = Journal.stats();
        const completed = week.filter(day => day.practiced).length;
        daysEl.innerHTML = '';

        for (const day of week) {
            const item = document.createElement('div');
            item.className = 'practice-day';
            item.setAttribute('role', 'listitem');
            item.setAttribute('aria-label', `${day.fullLabel}: ${day.practiced ? 'meditation complete' : 'not yet practiced'}`);
            if (day.practiced) item.classList.add('is-complete');
            if (day.today) {
                item.classList.add('is-today');
                item.setAttribute('aria-current', 'date');
                if (celebrateToday && day.practiced) item.classList.add('is-celebrating');
            }

            const label = document.createElement('span');
            label.className = 'practice-day-label';
            label.textContent = day.label;
            const tick = document.createElement('span');
            tick.className = 'practice-day-tick';
            tick.setAttribute('aria-hidden', 'true');
            tick.innerHTML = '<svg viewBox="0 0 16 16" focusable="false"><path d="M3.2 8.3 6.4 11.2 12.8 4.8"/></svg>';
            item.append(label, tick);
            daysEl.appendChild(item);
        }

        let summary;
        if (stats.streak > 0) {
            summary = `${stats.streak}-day streak · ${completed} of 7`;
        } else if (completed > 0) {
            summary = `${completed} of the last 7 days`;
        } else {
            summary = 'Begin with one sit today';
        }
        document.getElementById('practiceWeekSummary').textContent = summary;
        const announcement = document.getElementById('practiceWeekAnnouncement');
        announcement.textContent = celebrateToday
            ? `Today's meditation added. ${stats.streak}-day streak.`
            : '';
    },

    // Minimal markdown: headings, bold, italics, lists, paragraphs.
    mdToHtml(md) {
        const lines = this.escapeHtml(md).split('\n');
        let html = '';
        let inList = false;
        for (const line of lines) {
            const t = line.trim();
            if (/^#{1,4}\s/.test(t)) {
                if (inList) { html += '</ul>'; inList = false; }
                html += `<h4>${t.replace(/^#{1,4}\s*/, '')}</h4>`;
            } else if (/^[-*]\s/.test(t)) {
                if (!inList) { html += '<ul>'; inList = true; }
                html += `<li>${t.replace(/^[-*]\s*/, '')}</li>`;
            } else if (t === '') {
                if (inList) { html += '</ul>'; inList = false; }
            } else {
                if (inList) { html += '</ul>'; inList = false; }
                html += `<p>${t}</p>`;
            }
        }
        if (inList) html += '</ul>';
        return html
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.+?)\*/g, '<em>$1</em>');
    },

    keysReady() {
        const s = Storage.getSettings();
        if (!s.anthropicKey && !s.openaiKey) {
            this.showError('Add an Anthropic (or OpenAI) API key in Settings first.');
            this.showScreen('settings');
            return false;
        }
        return true;
    },

    // ---------- home ----------
    renderHome() {
        const stats = Journal.stats();
        const line = stats.sits === 0
            ? 'Your practice begins here.'
            : `${stats.sits} sits · ${Math.floor(stats.totalMinutes / 60)}h ${stats.totalMinutes % 60}m` +
              (stats.streak > 1 ? ` · ${stats.streak}-day streak` : '');
        document.getElementById('statsLine').textContent = line;

        const settings = Storage.getSettings();
        const card = document.getElementById('pathCard');
        const stage = KB.currentPathStage();
        const navPath = document.querySelector('.nav-link[data-nav="path"]');
        if (navPath) navPath.style.display = settings.pathEnabled && stage ? '' : 'none';
        if (settings.pathEnabled && stage) {
            card.style.display = 'flex';
            const state = Journal.pathState();
            const total = KB.path.stages.length;
            document.getElementById('pathStageTitle').textContent =
                `Stage ${stage.stage} of ${total} · ${stage.title}`;
            const revisit = state.stage < state.frontier;
            document.getElementById('pathProgress').textContent = revisit
                ? 'revisiting'
                : `sit ${Math.min(state.sitsAtStage + 1, stage.suggested_sits)} of ${stage.suggested_sits}`;
        } else {
            card.style.display = 'none';
        }
        this.renderSavedMeditations();
        document.getElementById('homeReadingCard').style.display = 'none';
    },

    renderSavedMeditations() {
        const list = document.getElementById('savedMeditationList');
        if (!list || list.childElementCount) return;
        for (const meditation of SAVED_MEDITATIONS) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'saved-meditation';
            button.dataset.savedMeditation = meditation.id;
            button.setAttribute('aria-label', `${meditation.title}, ${meditation.duration} minutes, available offline`);

            const text = document.createElement('span');
            text.className = 'saved-meditation-text';
            const title = document.createElement('span');
            title.className = 'saved-meditation-title';
            title.textContent = meditation.title;
            const focus = document.createElement('span');
            focus.className = 'saved-meditation-focus';
            focus.textContent = meditation.focus;
            text.append(title, focus);

            const duration = document.createElement('span');
            duration.className = 'saved-meditation-duration';
            duration.textContent = `${meditation.duration} min`;
            const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            chevron.classList.add('saved-meditation-chevron');
            chevron.setAttribute('viewBox', '0 0 24 24');
            chevron.setAttribute('aria-hidden', 'true');
            chevron.innerHTML = '<path d="m9 5.5 6.5 6.5L9 18.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
            button.append(text, duration, chevron);
            list.appendChild(button);
        }
    },

    beginSavedMeditation(id) {
        const meditation = SAVED_MEDITATIONS.find(item => item.id === id);
        if (!meditation) return;
        ++this._genToken;
        audioManager.stopPlayback();
        this.activeSession = Journal.newSession({
            topic: meditation.title,
            duration: meditation.duration,
            guidance: 'saved',
            mode: 'saved',
        });
        this.activeScript = meditation.script;
        this.resetScriptPanel();
        document.getElementById('meditationScript').textContent = meditation.script;
        audioManager.loadBundledMeditation(
            meditation.audio,
            { title: meditation.title },
            meditation.duration * 60,
        );
        this.startSit();
    },

    setPathDuration(value, { save = true } = {}) {
        const parsed = Number(value);
        const duration = Number.isFinite(parsed)
            ? Math.min(90, Math.max(1, Math.round(parsed)))
            : 10;
        const input = document.getElementById('pathDurationInput');
        input.value = String(duration);
        if (save) Storage.saveSettings({ pathDuration: duration });
        return duration;
    },

    adjustPathDuration(delta) {
        const input = document.getElementById('pathDurationInput');
        const current = Number(input.value) || Storage.getSettings().pathDuration || 10;
        return this.setPathDuration(current + delta);
    },

    setPathGuidanceOpen(open) {
        const panel = document.getElementById('pathCustomGuidancePanel');
        const toggle = document.getElementById('pathCustomGuidanceToggle');
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? 'Hide guidance' : 'Add guidance';
        if (open) document.getElementById('pathCustomGuidance').focus();
    },

    showHomeReading() {
        const passage = KB.pickReading(null);
        if (!passage) {
            this.showError('No readings available — import kb/readings.json in Settings.');
            return;
        }
        document.getElementById('homeReadingIntro').textContent = passage.intro_line || '';
        document.getElementById('homeReadingText').textContent = passage.text;
        const card = document.getElementById('homeReadingCard');
        card.style.display = 'block';
        // The card sits below the fold — without this, clicking the button looks like a no-op.
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },

    // ---------- Retreat Path screen ----------
    _expandedStage: null,
    _spineObserver: null,

    renderPath({ scrollToCurrent = false } = {}) {
        const wrap = document.getElementById('pathWaypoints');
        const summary = document.getElementById('pathSummaryLine');
        const bar = document.getElementById('pathPracticeBar');
        if (!wrap) return;
        const settings = Storage.getSettings();
        const stages = (KB.path && KB.path.stages) || [];
        if (!settings.pathEnabled || !stages.length) {
            wrap.innerHTML = '';
            const empty = document.createElement('p');
            empty.className = 'path-empty';
            empty.textContent = stages.length
                ? 'The Retreat Path is switched off in Settings.'
                : 'The path could not be loaded.';
            wrap.appendChild(empty);
            summary.textContent = '';
            bar.style.display = 'none';
            this._drawSpine();
            return;
        }

        const state = Journal.pathState();
        const pathSits = Journal.completedMeditations().filter(s => s.mode === 'path').length;
        summary.textContent = `Stage ${state.frontier} of ${stages.length}` +
            (pathSits ? ` · ${pathSits} sits walked` : '');

        wrap.innerHTML = '';
        let lastArc = null;
        stages.forEach((st, i) => {
            if (st.arc && st.arc !== lastArc) {
                lastArc = st.arc;
                const arcEl = document.createElement('div');
                arcEl.className = 'path-arc';
                const name = document.createElement('span');
                name.className = 'path-arc-name';
                name.textContent = st.arc;
                arcEl.appendChild(name);
                wrap.appendChild(arcEl);
            }
            wrap.appendChild(this._buildWaypoint(st, i, state));
        });

        this._syncPracticeBar();
        this._ensureSpineObserver();
        this._drawSpine();
        if (scrollToCurrent) {
            requestAnimationFrame(() => {
                const cur = wrap.querySelector('.wp.is-current');
                if (!cur) return;
                const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                cur.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
            });
        }
    },

    _buildWaypoint(st, index, state) {
        const done = st.stage < state.frontier;
        const current = st.stage === state.frontier;
        const el = document.createElement('div');
        el.className = 'wp' + (done ? ' is-done' : '') + (current ? ' is-current' : '') +
            (st.stage > state.frontier ? ' is-locked' : '') +
            (st.stage === state.stage ? ' is-selected' : '') +
            (st.stage === this._expandedStage ? ' is-expanded' : '');
        el.dataset.stage = String(st.stage);
        // A gentle left-right meander for the trail — the spine follows the dots.
        el.style.setProperty('--wander', `${Math.round(20 * Math.sin(index * 0.85))}px`);

        const marker = document.createElement('div');
        marker.className = 'wp-marker';
        if (current) {
            const pct = Math.min(100, Math.round(
                100 * (state.sitsAtStage || 0) / (st.suggested_sits || 3)));
            marker.innerHTML =
                '<svg class="wp-ring" viewBox="0 0 36 36" aria-hidden="true" focusable="false">' +
                '<circle class="wp-ring-track" cx="18" cy="18" r="15.5" pathLength="100"/>' +
                `<circle class="wp-ring-fill" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${pct} ${100 - pct}"/>` +
                '</svg><span class="wp-dot"></span>';
        } else {
            marker.innerHTML = '<span class="wp-dot"></span>';
        }
        el.appendChild(marker);

        const head = document.createElement('button');
        head.type = 'button';
        head.className = 'wp-head';
        head.id = `wp-head-${st.stage}`;
        head.setAttribute('aria-expanded', st.stage === this._expandedStage ? 'true' : 'false');
        const title = document.createElement('span');
        title.className = 'wp-title';
        title.textContent = `${st.stage} · ${st.title}`;
        const short = document.createElement('span');
        short.className = 'wp-short';
        short.textContent = st.short || st.instruction_focus || '';
        head.append(title, short);
        el.appendChild(head);

        const detail = document.createElement('div');
        detail.className = 'wp-detail';
        detail.setAttribute('role', 'region');
        detail.setAttribute('aria-labelledby', head.id);
        const inner = document.createElement('div');
        inner.className = 'wp-detail-inner';
        const focus = document.createElement('p');
        focus.className = 'wp-focus';
        focus.textContent = st.instruction_focus || '';
        const meta = document.createElement('p');
        meta.className = 'wp-meta';
        if (current) {
            meta.textContent = `sit ${Math.min((state.sitsAtStage || 0) + 1, st.suggested_sits)} of ${st.suggested_sits}`;
        } else if (done) {
            meta.textContent = `${st.suggested_sits} sits · walked`;
        } else {
            meta.textContent = `${st.suggested_sits} sits · further along the path`;
        }
        inner.append(focus, meta);
        if (!(st.stage > state.frontier)) {
            const action = document.createElement('button');
            action.type = 'button';
            action.className = 'wp-practice';
            if (st.stage === state.stage) {
                action.textContent = 'Selected for your next sit';
                action.disabled = true;
            } else {
                action.textContent = done ? 'Revisit this stage' : 'Continue here';
            }
            inner.appendChild(action);
        }
        detail.appendChild(inner);
        el.appendChild(detail);
        return el;
    },

    toggleWaypoint(stageNum) {
        this._expandedStage = this._expandedStage === stageNum ? null : stageNum;
        const wrap = document.getElementById('pathWaypoints');
        wrap.querySelectorAll('.wp').forEach(el => {
            const open = Number(el.dataset.stage) === this._expandedStage;
            el.classList.toggle('is-expanded', open);
            el.querySelector('.wp-head').setAttribute('aria-expanded', open ? 'true' : 'false');
        });
    },

    selectPathStage(stageNum) {
        Journal.selectPathStage(stageNum);
        this.renderPath(); // keeps the tapped waypoint expanded via _expandedStage
    },

    _syncPracticeBar() {
        const bar = document.getElementById('pathPracticeBar');
        const stage = KB.currentPathStage();
        if (!stage) { bar.style.display = 'none'; return; }
        const state = Journal.pathState();
        bar.style.display = '';
        document.getElementById('pathPracticeStage').textContent =
            state.stage < state.frontier
                ? `Stage ${stage.stage} · revisit`
                : `Stage ${stage.stage} · sit ${Math.min((state.sitsAtStage || 0) + 1, stage.suggested_sits)} of ${stage.suggested_sits}`;
        document.getElementById('pathPracticeTitle').textContent = stage.title;
        this.setPathDuration(Storage.getSettings().pathDuration, { save: false });
    },

    // The spine redraws whenever the waypoint list changes height (expansion,
    // resize, font load) — one observer covers every case.
    _ensureSpineObserver() {
        if (this._spineObserver || typeof ResizeObserver === 'undefined') return;
        this._spineObserver = new ResizeObserver(() => this._drawSpine());
        this._spineObserver.observe(document.getElementById('pathWaypoints'));
    },

    _drawSpine() {
        const svg = document.getElementById('pathSpine');
        const map = document.getElementById('pathMap');
        if (!svg || !map) return;
        const dots = [...map.querySelectorAll('.wp-dot')];
        if (dots.length < 2 || map.clientWidth === 0) { svg.innerHTML = ''; return; }
        const mapRect = map.getBoundingClientRect();
        const pts = dots.map(d => {
            const r = d.getBoundingClientRect();
            return { x: r.left + r.width / 2 - mapRect.left, y: r.top + r.height / 2 - mapRect.top };
        });
        svg.setAttribute('viewBox', `0 0 ${Math.round(mapRect.width)} ${Math.round(mapRect.height)}`);
        svg.setAttribute('width', Math.round(mapRect.width));
        svg.setAttribute('height', Math.round(mapRect.height));
        const walkedNodes = Math.min(Journal.pathState().frontier, pts.length);
        const route = this._splinePath(pts);
        const walked = walkedNodes >= 2 ? this._splinePath(pts, walkedNodes - 1) : '';
        svg.innerHTML = `<path class="path-spine-route" d="${route}"/>` +
            (walked ? `<path class="path-spine-walked" d="${walked}"/>` : '');
    },

    // Catmull-Rom spline through the dot centres, emitted as cubic beziers.
    // `segments` caps how many segments are drawn so the walked overlay follows
    // exactly the same curve as the full route.
    _splinePath(pts, segments) {
        if (pts.length < 2) return '';
        const n = segments == null ? pts.length - 1 : Math.min(segments, pts.length - 1);
        let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
        for (let i = 0; i < n; i++) {
            const p0 = pts[i - 1] || pts[i];
            const p1 = pts[i];
            const p2 = pts[i + 1];
            const p3 = pts[i + 2] || p2;
            d += ` C ${(p1.x + (p2.x - p0.x) / 6).toFixed(1)} ${(p1.y + (p2.y - p0.y) / 6).toFixed(1)}` +
                `, ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)} ${(p2.y - (p3.y - p1.y) / 6).toFixed(1)}` +
                `, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
        }
        return d;
    },

    // ---------- prepare & generate ----------
    async beginSession({ topic, duration, guidance, mode, pathStage, customGuidance }) {
        // Debounce accidental double-clicks — each call kicks off paid LLM work
        // (the _genToken guard discards the first result but not its cost).
        if (Date.now() - this._lastBeginAt < 1000) return;
        this._lastBeginAt = Date.now();
        const token = ++this._genToken;
        const isCancelled = () => token !== this._genToken;
        const isBells = guidance === 'bells-only';
        if (!isBells && !this.keysReady()) return;
        if (!isBells && !TTS.available()) {
            this.showError('Add an ElevenLabs (or OpenAI) key in Settings for the voice.');
            this.showScreen('settings');
            return;
        }

        // A previous sit may still be playing or mid-build.
        audioManager.stopPlayback();

        this.activeSession = Journal.newSession({
            topic, duration, guidance,
            mode: isBells ? 'bells' : (pathStage ? 'path' : 'guided'),
            pathStage: pathStage ? pathStage.stage : null,
            customGuidance,
        });

        // Prepare screen
        this.showScreen('prepare');
        document.getElementById('prepareHeading').textContent = 'Before you sit';
        const readingCard = document.getElementById('prepareReadingCard');
        const pepEl = document.getElementById('pepTalk');
        const startBtn = document.getElementById('startSitBtn');
        const statusText = document.getElementById('buildStatusText');
        const progressFill = document.getElementById('buildProgressFill');
        pepEl.style.display = 'none';
        pepEl.textContent = '';
        startBtn.disabled = true;
        startBtn.textContent = 'Preparing…';
        progressFill.style.width = '0%';
        this.resetScriptPanel();

        try {
            // 1. Reading — instant, local.
            const passage = KB.pickReading(topic);
            if (passage) {
                document.getElementById('readingIntro').textContent = passage.intro_line || '';
                document.getElementById('readingText').textContent = passage.text;
                readingCard.style.display = 'block';
            } else {
                readingCard.style.display = 'none';
            }
            this._readingShownAt = Date.now();
            this._passageWords = passage ? passage.text.split(/\s+/).length : 0;

            // 2. Pep talk — streams in (best effort; failures are non-fatal).
            const settings = Storage.getSettings();
            if (settings.anthropicKey || settings.openaiKey) {
                const pep = Prompts.pepTalk({ topic, duration, passage, pathStage, customGuidance });
                LLM.stream({
                    system: pep.system,
                    user: pep.user,
                    model: LLM.quickModel(),
                    maxTokens: 600,
                    onDelta: (text) => {
                        if (isCancelled()) return;
                        pepEl.style.display = 'block';
                        pepEl.textContent += text;
                    },
                }).catch(err => console.warn('Pep talk failed:', err));
            }

            // 3. Build the audio.
            await audioManager.ensureAudioContext();
            const meta = { title: topic || 'Meditation' };
            if (isBells) {
                const interval = parseInt(document.getElementById('intervalBell').value || '0', 10);
                statusText.textContent = 'Preparing bells…';
                await audioManager.createBellsOnlyMeditation(duration, interval, meta, isCancelled);
                progressFill.style.width = '100%';
            } else {
                statusText.textContent = 'Composing your sit…';
                progressFill.style.width = '8%';
                const technique = KB.matchTechnique(topic, pathStage ? pathStage.technique_key : null);
                const promptParts = Prompts.meditationScript({
                    topic, duration, guidance, technique, pathStage, passage, customGuidance,
                });
                const raw = await LLM.complete({
                    system: promptParts.system,
                    user: promptParts.user,
                    model: settings.model,
                    maxTokens: 8000,
                });
                if (isCancelled()) return;
                this.activeScript = this.extractScript(raw);
                document.getElementById('meditationScript').textContent = this.activeScript;

                audioManager.onProgress = (pct, msg) => {
                    if (isCancelled()) return;
                    progressFill.style.width = `${pct}%`;
                    if (msg) statusText.textContent = msg;
                };
                await audioManager.processScript(this.activeScript, meta, isCancelled);
            }
            if (isCancelled()) return;
            statusText.textContent = 'Ready when you are.';
            startBtn.disabled = false;
            startBtn.textContent = 'Begin sitting';
            // Retreat Path sits start themselves once the reading has had time
            // to be read — the countdown is visible and cancellable.
            if (pathStage) this._scheduleAutoStart();
        } catch (error) {
            if (error.cancelled || isCancelled()) return;
            console.error('Generation failed:', error);
            this.showError(`Could not prepare the sit: ${error.message}`);
            this.showScreen('home');
        }
    },

    resetScriptPanel() {
        const display = document.getElementById('scriptDisplay');
        display.style.display = 'none';
        document.getElementById('toggleScriptBtn').textContent = 'Show script';
        document.getElementById('meditationScript').textContent = '';
    },

    extractScript(raw) {
        let script = raw;
        const outlineMatch = script.match(/<meditation_outline>([\s\S]*?)<\/meditation_outline>/);
        if (outlineMatch) console.log('Outline:', outlineMatch[1].trim());
        const scriptMatch = script.match(/<meditation_script>([\s\S]*?)<\/meditation_script>/);
        if (scriptMatch) script = scriptMatch[1].trim();
        // Normalize pause variants the model might emit — anything that escapes the strict
        // [PAUSE MM:SS] format would be read aloud by the TTS voice.
        script = script.replace(/\[PAUSE\s*(\d+(?:\.\d+)?)\s*\]/gi, (match, time) => {
            const minutes = Math.floor(parseFloat(time));
            const seconds = Math.round((parseFloat(time) - minutes) * 60);
            return `[PAUSE ${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}]`;
        });
        script = script.replace(/\[PAUSE\s+(\d{1,2}):(\d{1,2})\s*\]/gi, (match, mm, ss) =>
            `[PAUSE ${mm.padStart(2, '0')}:${ss.padStart(2, '0')}]`);
        return script.replace(/\[PAUSE [0-9:]+\]\s*$/i, '').trim();
    },

    // ---------- auto-start (Retreat Path) ----------
    _autoStartTimer: null,
    _autoStartRemaining: 0,
    _readingShownAt: 0,
    _passageWords: 0,

    // Give the passage time to be read (~180 wpm), less time already spent on the
    // prepare screen while the audio built. No passage → just a short beat.
    _autoStartDelay() {
        if (!this._passageWords) return 3;
        const readSeconds = Math.min(90, Math.max(10, Math.round(this._passageWords / 3)));
        const elapsed = (Date.now() - this._readingShownAt) / 1000;
        return Math.max(3, Math.round(readSeconds - elapsed));
    },

    _scheduleAutoStart() {
        this._clearAutoStart();
        this._autoStartRemaining = this._autoStartDelay();
        document.getElementById('stillReadingBtn').style.display = 'block';
        const startBtn = document.getElementById('startSitBtn');
        const tick = () => {
            if (this._autoStartRemaining <= 0) { this.startSit(); return; }
            startBtn.textContent = `Begin sitting · ${this._autoStartRemaining}s`;
            this._autoStartRemaining--;
        };
        tick();
        this._autoStartTimer = setInterval(tick, 1000);
    },

    _clearAutoStart() {
        if (this._autoStartTimer) {
            clearInterval(this._autoStartTimer);
            this._autoStartTimer = null;
        }
        const stillBtn = document.getElementById('stillReadingBtn');
        if (stillBtn) stillBtn.style.display = 'none';
        const startBtn = document.getElementById('startSitBtn');
        // Only undo the countdown label — never touch 'Preparing…'/'Resume sitting'.
        if (startBtn && startBtn.textContent.includes('·')) startBtn.textContent = 'Begin sitting';
    },

    startSit() {
        this._clearAutoStart();
        this.showScreen('sit');
        document.getElementById('toggleScriptBtn').style.display =
            this.activeSession && this.activeSession.mode !== 'bells' ? 'block' : 'none';
        // Path sits opened from a reading can step back to it mid-sit.
        document.getElementById('backToReadingBtn').style.display =
            this.activeSession && this.activeSession.mode === 'path' &&
            document.getElementById('prepareReadingCard').style.display !== 'none'
                ? 'block' : 'none';
        audioManager.startPlayback();
    },

    backToReading() {
        audioManager.pausePlayback();
        this.showScreen('prepare');
        const startBtn = document.getElementById('startSitBtn');
        startBtn.disabled = false;
        startBtn.textContent = 'Resume sitting';
    },

    finishSit() {
        audioManager.stopPlayback();
        if (!this.activeSession) { this.showScreen('home'); return; }
        if (this.activeSession.mode === 'talk') {
            this.activeSession.completed = true;
            Journal.saveSession(this.activeSession);
            this.activeSession = null;
            this.showScreen('home');
            return;
        }
        this.openReflect();
    },

    // ---------- reflect ----------
    openReflect() {
        this.showScreen('reflect');
        document.getElementById('reflectForm').style.display = 'block';
        document.getElementById('teacherClosing').style.display = 'none';
        document.getElementById('reflectInterview').style.display = 'none';
        document.getElementById('reflectChatLog').innerHTML = '';
        document.getElementById('reflectChatForm').style.display = '';
        document.getElementById('endInterviewBtn').style.display = 'block';
        const chatInput = document.getElementById('reflectChatInput');
        chatInput.value = '';
        chatInput.style.height = '';
        document.getElementById('reflectChatPanel').setAttribute('aria-busy', 'false');
        document.getElementById('reflectChatStatus').textContent = 'Listening to your reflection';
        document.getElementById('reflectionText').value = '';
        this._interview = null;
        document.querySelectorAll('.rating-row').forEach(row => {
            row.dataset.value = '';
            this.buildRatingDots(row);
        });
    },

    buildRatingDots(row) {
        const dots = row.querySelector('.rating-dots');
        dots.innerHTML = '';
        for (let i = 1; i <= 5; i++) {
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'rating-dot';
            dot.dataset.v = i;
            dot.addEventListener('click', () => {
                row.dataset.value = i;
                dots.querySelectorAll('.rating-dot').forEach(d => {
                    d.classList.toggle('filled', Number(d.dataset.v) <= i);
                });
            });
            dots.appendChild(dot);
        }
    },

    readRatings() {
        const vals = {};
        let any = false;
        document.querySelectorAll('.rating-row').forEach(row => {
            const v = parseInt(row.dataset.value, 10);
            if (!isNaN(v)) { vals[row.dataset.rating] = v; any = true; }
        });
        return any ? vals : null; // only the dimensions actually rated
    },

    /* The reflection is a short interview, the way a teacher checks a student's
       practice: the written reflection opens it, the teacher asks one question at
       a time (<question> turns), then closes (<closing>) and the notebook +
       suggestion update from the whole conversation. */
    _interview: null,
    // Stage-advance note, carried from saveReflection to the closing screen.
    _pathNote: '',

    async saveReflection() {
        if (!this.activeSession) { this.showScreen('home'); return; }
        const session = this.activeSession;
        session.reflection = document.getElementById('reflectionText').value.trim();
        session.ratings = this.readRatings();
        session.completed = true;
        session.interview = [];
        // Fix the interview's opening move now, so every turn and retry works
        // from the same plan and it persists with the first save below.
        session.interviewPlan = Prompts.planInterview(session);
        const celebrateToday = session.mode !== 'talk' && !Journal.hasMeditatedToday();

        // The sit counts NOW — an abandoned interview must not lose the session
        // or stall the path.
        Journal.saveSession(session);
        this.renderPracticeWeek({ celebrateToday });
        this._pathNote = '';
        if (session.mode === 'path') {
            const next = this._recordPathSit();
            if (next) this._pathNote = `You've completed this stage of the path — next sit begins stage ${next}.`;
        }

        document.getElementById('reflectForm').style.display = 'none';

        // No LLM key (possible on bells-only installs): save and close out quietly.
        const keys = Storage.getSettings();
        if (!keys.anthropicKey && !keys.openaiKey) {
            const closingEl = document.getElementById('teacherClosing');
            document.getElementById('teacherClosingText').textContent =
                [this._pathNote, 'Reflection saved.'].filter(Boolean).join('\n\n');
            closingEl.style.display = 'block';
            this.activeSession = null;
            return;
        }

        document.getElementById('reflectInterview').style.display = 'block';
        this._interview = { session, messages: [], questions: 0, busy: false, done: false };
        if (session.reflection) this._appendInterviewMsg('user', session.reflection);
        this._interview.messages.push({
            role: 'user',
            content: session.reflection ||
                '(The practitioner left the written reflection empty — open with one gentle question about the sit.)',
        });
        await this._interviewTurn();
    },

    _appendInterviewMsg(role, text, { typing = false } = {}) {
        const log = document.getElementById('reflectChatLog');
        const turn = document.createElement('div');
        turn.className = 'chat-turn ' + (role === 'user' ? 'chat-user' : 'chat-teacher');
        const author = document.createElement('span');
        author.className = 'chat-author';
        author.textContent = role === 'user' ? 'You' : 'Teacher';
        const bubble = document.createElement('div');
        bubble.className = 'chat-bubble';
        if (typing) {
            bubble.classList.add('chat-typing');
            bubble.setAttribute('aria-label', 'Teacher is typing');
            bubble.innerHTML = '<span class="typing-dot"></span><span class="typing-dot"></span>' +
                '<span class="typing-dot"></span><span class="visually-hidden">Teacher is typing</span>';
        } else {
            bubble.textContent = text;
        }
        turn.append(author, bubble);
        log.appendChild(turn);
        log.scrollTop = log.scrollHeight;
        return bubble;
    },

    _resolveInterviewBubble(bubble, text) {
        bubble.classList.remove('chat-typing');
        bubble.removeAttribute('aria-label');
        bubble.textContent = text;
        bubble.classList.add('chat-resolved');
    },

    _setInterviewStatus(text, { busy = false } = {}) {
        document.getElementById('reflectChatStatus').textContent = text;
        document.getElementById('reflectChatPanel').setAttribute('aria-busy', String(busy));
    },

    _setInterviewInput(enabled) {
        document.getElementById('reflectChatInput').disabled = !enabled;
        document.getElementById('reflectChatSendBtn').disabled = !enabled;
        document.getElementById('endInterviewBtn').disabled = !enabled;
    },

    resizeInterviewComposer() {
        const input = document.getElementById('reflectChatInput');
        input.style.height = 'auto';
        input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    },

    async _interviewTurn() {
        const iv = this._interview;
        iv.busy = true;
        this._setInterviewInput(false);
        this._setInterviewStatus('Teacher is considering your reflection', { busy: true });
        const bubble = this._appendInterviewMsg('teacher', '', { typing: true });
        try {
            const msgs = iv.messages.map(m => ({ ...m }));
            if (iv.questions >= CONFIG.interviewMaxQuestions) {
                msgs[msgs.length - 1].content +=
                    '\n\n(This must be your final turn — respond with <closing> now, no further questions.)';
            }
            const raw = await LLM.complete({
                system: Prompts.reflectionInterview({ session: iv.session }),
                messages: msgs,
                model: Storage.getSettings().model,
                maxTokens: 1000,
            });
            iv.messages.push({ role: 'assistant', content: raw });
            const parsed = this.parseTagged(raw, ['question', 'closing']);
            if (parsed.closing || (!parsed.question && iv.questions >= CONFIG.interviewMaxQuestions)) {
                const closing = parsed.closing || raw.trim();
                this._resolveInterviewBubble(bubble, closing);
                iv.session.teacherResponse = closing;
                Journal.saveSession(iv.session);
                await this._finishInterview({ needClosing: false });
                return;
            }
            const q = parsed.question || raw.trim();
            this._resolveInterviewBubble(bubble, q);
            iv.session.interview.push({ role: 'teacher', text: q });
            Journal.saveSession(iv.session);
            iv.questions++;
            this._setInterviewInput(true);
            iv.busy = false;
            this._setInterviewStatus('Your turn');
            document.getElementById('reflectChatInput').focus();
        } catch (error) {
            console.error('Interview turn failed:', error);
            bubble.classList.remove('chat-typing');
            bubble.classList.add('chat-error-bubble');
            bubble.removeAttribute('aria-label');
            bubble.textContent = 'The teacher could not respond. Check your connection, then try again.';
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'chat-retry';
            retry.textContent = 'Try again';
            retry.addEventListener('click', () => {
                bubble.closest('.chat-turn').remove();
                this._interviewTurn();
            }, { once: true });
            bubble.appendChild(retry);
            this._setInterviewInput(true);
            iv.busy = false;
            this._setInterviewStatus('Reply paused');
        }
    },

    async sendInterviewReply() {
        const iv = this._interview;
        if (!iv || iv.busy || iv.done) return;
        const input = document.getElementById('reflectChatInput');
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        input.style.height = '';
        this._appendInterviewMsg('user', text);
        iv.session.interview.push({ role: 'user', text });
        // Anthropic requires alternating roles — after a failed teacher turn the
        // last message is still the user's, so extend it instead of stacking.
        const last = iv.messages[iv.messages.length - 1];
        if (last.role === 'user') last.content += '\n' + text;
        else iv.messages.push({ role: 'user', content: text });
        Journal.saveSession(iv.session);
        await this._interviewTurn();
    },

    async endInterview() {
        const iv = this._interview;
        if (!iv || iv.busy || iv.done) return;
        await this._finishInterview({ needClosing: true });
    },

    /* Wrap up: one call updates the notebook + next-sit suggestion from the full
       transcript; when the user ended the interview early it also writes the
       closing words (needClosing). */
    async _finishInterview({ needClosing }) {
        const iv = this._interview;
        iv.busy = true;
        iv.done = true;
        this._setInterviewInput(false);
        this._setInterviewStatus('Saving your conversation…', { busy: true });
        document.getElementById('reflectChatForm').style.display = 'none';
        document.getElementById('endInterviewBtn').style.display = 'none';
        const closingEl = document.getElementById('teacherClosing');
        const closingText = document.getElementById('teacherClosingText');
        closingText.textContent = 'The teacher is writing up their notes…';
        closingEl.style.display = 'block';

        let note = 'Saved to your journal.';
        try {
            const p = Prompts.reflection({ session: iv.session, includeResponse: needClosing });
            const raw = await LLM.complete({
                system: p.system,
                user: p.user,
                model: Storage.getSettings().model,
                maxTokens: 4000,
            });
            const parsed = this.parseTagged(raw, ['response', 'insights', 'suggestion']);
            if (needClosing && parsed.response) {
                iv.session.teacherResponse = parsed.response;
                this._appendInterviewMsg('teacher', parsed.response);
            }
            if (parsed.suggestion) iv.session.suggestion = parsed.suggestion;
            // Guard the notebook: never overwrite with something that isn't a notebook.
            if (parsed.insights && parsed.insights.length > 200 && parsed.insights.includes('**Working on now**')) {
                Journal.updateInsights(parsed.insights);
            } else if (parsed.insights) {
                console.warn('Insights rejected (malformed) — keeping previous notebook');
            }
        } catch (error) {
            console.error('Reflection processing failed:', error);
            note = 'Saved. (The teacher\'s notes could not update: ' + error.message + ')';
        }

        Journal.saveSession(iv.session);
        closingText.textContent = [this._pathNote, note].filter(Boolean).join('\n\n');
        this._setInterviewStatus('Saved to your journal');
        this.activeSession = null;
    },

    skipReflection() {
        let celebrateToday = false;
        if (this.activeSession) {
            celebrateToday = this.activeSession.mode !== 'talk' && !Journal.hasMeditatedToday();
            this.activeSession.completed = true;
            Journal.saveSession(this.activeSession);
            if (this.activeSession.mode === 'path') this._recordPathSit();
            this.activeSession = null;
        }
        this.showScreen('home');
        if (celebrateToday) this.renderPracticeWeek({ celebrateToday: true });
    },

    // Count a path sit and advance the stage when the suggested sits are done —
    // skipped reflections must progress the path too. Returns the new stage
    // number when it advances, else null.
    _recordPathSit() {
        Journal.recordPathSit();
        if (Journal.pathReadyToAdvance()) {
            const next = Journal.pathState().frontier + 1;
            if (KB.path && KB.path.stages.some(s => s.stage === next)) {
                Journal.advancePath();
                return next;
            }
        }
        return null;
    },

    // Extract <tag>…</tag> sections from a model response.
    parseTagged(raw, tags) {
        const out = {};
        for (const tag of tags) {
            const m = raw.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
            out[tag] = m ? m[1].trim() : '';
        }
        return out;
    },

    // ---------- evening talk ----------
    async beginTalk() {
        if (Date.now() - this._lastBeginAt < 1000) return; // same double-tap debounce as beginSession
        this._lastBeginAt = Date.now();
        if (!this.keysReady()) return;
        if (!TTS.available()) {
            this.showError('Add an ElevenLabs (or OpenAI) key in Settings for the voice.');
            this.showScreen('settings');
            return;
        }
        const theme = KB.pickTalkTheme();
        if (!theme) {
            this.showError('Talk themes not loaded yet.');
            return;
        }
        const token = ++this._genToken;
        const isCancelled = () => token !== this._genToken;
        audioManager.stopPlayback();
        this.activeSession = Journal.newSession({
            topic: `Evening talk: ${theme.theme}`, duration: 3, guidance: 'talk', mode: 'talk',
        });

        this.showScreen('prepare');
        document.getElementById('prepareHeading').textContent = theme.theme;
        document.getElementById('prepareReadingCard').style.display = 'none';
        const pepEl = document.getElementById('pepTalk');
        pepEl.style.display = 'none';
        pepEl.textContent = '';
        const startBtn = document.getElementById('startSitBtn');
        startBtn.disabled = true;
        startBtn.textContent = 'Preparing…';
        const statusText = document.getElementById('buildStatusText');
        statusText.textContent = 'Preparing a short talk…';
        document.getElementById('buildProgressFill').style.width = '10%';
        this.resetScriptPanel();

        try {
            await audioManager.ensureAudioContext();
            const p = Prompts.dharmaTalk({ theme, minutes: 3 });
            const talk = await LLM.complete({
                system: p.system, user: p.user,
                model: Storage.getSettings().model, maxTokens: 3000,
            });
            if (isCancelled()) return;
            this.activeScript = talk;
            document.getElementById('meditationScript').textContent = talk;
            audioManager.onProgress = (pct, msg) => {
                if (isCancelled()) return;
                document.getElementById('buildProgressFill').style.width = `${pct}%`;
                if (msg) statusText.textContent = msg;
            };
            await audioManager.processTalk(talk, { title: theme.theme }, isCancelled);
            if (isCancelled()) return;
            statusText.textContent = 'Ready.';
            startBtn.disabled = false;
            startBtn.textContent = 'Listen';
        } catch (error) {
            if (error.cancelled || isCancelled()) return;
            this.showError(`Could not prepare the talk: ${error.message}`);
            this.showScreen('home');
        }
    },

    // ---------- journal ----------
    renderJournal() {
        const stats = Journal.stats();
        document.getElementById('journalStatsLine').textContent =
            stats.sits === 0 ? 'No sits recorded yet.' :
            `${stats.sits} sits · ${Math.floor(stats.totalMinutes / 60)}h ${stats.totalMinutes % 60}m total` +
            (stats.streak > 1 ? ` · ${stats.streak}-day streak` : '');

        const journal = Storage.getJournal();
        const box = document.getElementById('insightsBox');
        // Unconditional: an import can clear insights, and the box must reset too.
        box.innerHTML = journal.insights
            ? this.mdToHtml(journal.insights)
            : '<em>No notes yet — your teacher\'s notebook builds as you reflect after each sit.</em>';

        const list = document.getElementById('sessionList');
        list.innerHTML = '';
        const sessions = journal.sessions.filter(s => s.completed).slice().reverse();
        if (!sessions.length) {
            list.innerHTML = '<p class="settings-note">Completed sits will appear here.</p>';
            return;
        }
        for (const s of sessions.slice(0, 60)) {
            const item = document.createElement('div');
            item.className = 'session-item';
            const date = new Date(s.date);
            const dateStr = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
            // Only the dimensions actually rated (readRatings omits the rest); initials
            // match the reflect-screen labels Concentration/Mindfulness/Energy.
            let ratings = '';
            if (s.ratings) {
                const parts = ['concentration', 'mindfulness', 'effort']
                    .filter(k => s.ratings[k] >= 1)
                    .map(k => k[0].toUpperCase() + s.ratings[k]);
                if (parts.length) ratings = ' · ' + parts.join(' ');
            }
            const offline = s.mode === 'offline' ? '<span class="session-offline"> · offline</span>' : '';
            item.innerHTML = `
                <div class="session-head">
                    <span class="session-date">${dateStr}</span>
                    <span class="session-topic">${this.escapeHtml(s.topic || '')}</span>
                    <span class="session-meta">${s.duration} min${ratings}${offline}</span>
                </div>
                <div class="session-body" style="display:none;"></div>`;
            const body = item.querySelector('.session-body');
            let detail = '';
            if (s.reflection) detail += `<p class="session-reflection">${this.escapeHtml(s.reflection)}</p>`;
            for (const m of s.interview || []) {
                detail += m.role === 'teacher'
                    ? `<p class="session-response">${this.escapeHtml(m.text)}</p>`
                    : `<p class="session-reflection">${this.escapeHtml(m.text)}</p>`;
            }
            if (s.teacherResponse) detail += `<p class="session-response">${this.escapeHtml(s.teacherResponse)}</p>`;
            if (s.suggestion) detail += `<p class="session-suggestion">Next: ${this.escapeHtml(s.suggestion)}</p>`;
            body.innerHTML = detail || '<p class="settings-note">No reflection recorded.</p>';
            item.querySelector('.session-head').addEventListener('click', () => {
                body.style.display = body.style.display === 'none' ? 'block' : 'none';
            });
            list.appendChild(item);
        }
    },

    prepareOfflinePracticeForm() {
        const date = document.getElementById('offlinePracticeDate');
        if (!date) return;
        const today = Journal._localDay(new Date());
        date.max = today;
        if (!date.value) date.value = today;
    },

    setOfflinePracticeFormOpen(open) {
        const form = document.getElementById('offlinePracticeForm');
        const toggle = document.getElementById('offlinePracticeToggle');
        form.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? 'Close' : 'Log offline sit';
        document.getElementById('offlinePracticeStatus').textContent = '';
        if (open) {
            this.prepareOfflinePracticeForm();
            document.getElementById('offlinePracticeDate').focus();
        }
    },

    logOfflinePractice() {
        const date = document.getElementById('offlinePracticeDate').value;
        const today = Journal._localDay(new Date());
        const hadPracticeToday = Journal.hasMeditatedToday();
        try {
            const session = Journal.logOfflinePractice({
                date,
                duration: document.getElementById('offlinePracticeDuration').value,
                topic: document.getElementById('offlinePracticeTopic').value,
            });
            this.setOfflinePracticeFormOpen(false);
            document.getElementById('offlinePracticeDuration').value = '10';
            document.getElementById('offlinePracticeTopic').value = '';
            this.renderJournal();
            this.renderPracticeWeek({
                celebrateToday: !hadPracticeToday && Journal._localDay(session.date) === today,
            });
            document.getElementById('offlinePracticeStatus').textContent = 'Added to your practice history.';
        } catch (error) {
            document.getElementById('offlinePracticeStatus').textContent = error.message;
        }
    },

    // ---------- teacher chat ----------
    _chatBusy: false,
    async sendChat() {
        // One turn in flight at a time — a second send mid-stream would interleave
        // user/assistant roles in chatMessages and break every later request.
        if (this._chatBusy) return;
        const input = document.getElementById('chatInput');
        const question = input.value.trim();
        if (!question || !this.keysReady()) return;
        this._chatBusy = true;
        const sendBtn = document.getElementById('chatSendBtn');
        sendBtn.disabled = true;
        input.value = '';
        document.getElementById('chatEmpty')?.remove();

        const logEl = document.getElementById('chatLog');
        const userMsg = document.createElement('div');
        userMsg.className = 'chat-msg chat-user';
        userMsg.textContent = question;
        logEl.appendChild(userMsg);

        const replyMsg = document.createElement('div');
        replyMsg.className = 'chat-msg chat-teacher';
        logEl.appendChild(replyMsg);
        logEl.scrollTop = logEl.scrollHeight;

        this.chatMessages.push({ role: 'user', content: question });
        try {
            const reply = await LLM.stream({
                system: Prompts.teacherChat(),
                messages: this.chatMessages,
                model: Storage.getSettings().model,
                maxTokens: 2000,
                onDelta: (text) => {
                    replyMsg.textContent += text;
                    logEl.scrollTop = logEl.scrollHeight;
                },
            });
            this.chatMessages.push({ role: 'assistant', content: reply });
            // Trim history pairwise so it always starts with a user turn.
            if (this.chatMessages.length > 20) this.chatMessages = this.chatMessages.slice(-12);
            while (this.chatMessages.length && this.chatMessages[0].role !== 'user') {
                this.chatMessages.shift();
            }
        } catch (error) {
            this.chatMessages.pop(); // don't silently re-ask the failed turn next time
            replyMsg.textContent = 'Could not reach the teacher: ' + error.message;
        } finally {
            this._chatBusy = false;
            sendBtn.disabled = false;
        }
    },

    // ---------- settings ----------
    renderSettings() {
        const s = Storage.getSettings();
        document.getElementById('anthropicKey').value = s.anthropicKey;
        document.getElementById('elevenlabsKey').value = s.elevenlabsKey;
        document.getElementById('openaiKey').value = s.openaiKey;
        document.getElementById('ttsProviderSelect').value = s.ttsProvider;
        document.getElementById('userName').value = s.userName;
        document.getElementById('pathEnabled').checked = s.pathEnabled;
        document.getElementById('speedRange').value = s.elevenSpeed;
        document.getElementById('speedValue').textContent = `${s.elevenSpeed}×`;

        const modelSelect = document.getElementById('modelSelect');
        modelSelect.innerHTML = '';
        for (const provider of ['anthropic', 'openai']) {
            for (const m of CONFIG.models[provider]) {
                const opt = document.createElement('option');
                opt.value = m.id;
                opt.textContent = m.label;
                modelSelect.appendChild(opt);
            }
        }
        modelSelect.value = s.model;

        this.populateVoiceSelect();

        document.getElementById('readingsStatus').textContent = KB.hasReadings()
            ? `${KB.readings.passages.length} readings loaded.`
            : 'No readings loaded. On the hosted version, import the local kb/readings.json file here.';
    },

    populateVoiceSelect() {
        const s = Storage.getSettings();
        const select = document.getElementById('voiceSelect');
        select.innerHTML = '';
        const provider = TTS.effectiveProvider();
        document.getElementById('refreshVoicesBtn').style.display = provider === 'elevenlabs' ? '' : 'none';
        document.getElementById('elevenPaceGroup').style.display =
            provider === 'elevenlabs' && !TTS.elevenIsV3() ? '' : 'none';
        if (provider === 'elevenlabs') {
            const seen = new Set();
            const voices = [...CONFIG.elevenlabs.suggestedVoices, ...(s.cachedVoices || [])];
            for (const v of voices) {
                if (seen.has(v.id)) continue;
                seen.add(v.id);
                const opt = document.createElement('option');
                opt.value = v.id;
                opt.textContent = v.name;
                select.appendChild(opt);
            }
            select.value = s.elevenVoiceId;
            if (!select.value && voices.length) select.value = voices[0].id;
        } else {
            for (const v of CONFIG.openaiVoices) {
                const opt = document.createElement('option');
                opt.value = v;
                opt.textContent = v === 'onyx'
                    ? 'Onyx (calm and spacious)'
                    : v.charAt(0).toUpperCase() + v.slice(1);
                select.appendChild(opt);
            }
            select.value = s.openaiVoice;
        }
    },

    saveSettingsFromForm() {
        const select = document.getElementById('voiceSelect');
        const provider = TTS.effectiveProvider();
        const patch = {
            anthropicKey: document.getElementById('anthropicKey').value.trim(),
            elevenlabsKey: document.getElementById('elevenlabsKey').value.trim(),
            openaiKey: document.getElementById('openaiKey').value.trim(),
            model: document.getElementById('modelSelect').value,
            ttsProvider: document.getElementById('ttsProviderSelect').value,
            userName: document.getElementById('userName').value.trim() || 'friend',
            pathEnabled: document.getElementById('pathEnabled').checked,
            elevenSpeed: parseFloat(document.getElementById('speedRange').value),
        };
        if (provider === 'elevenlabs') {
            patch.elevenVoiceId = select.value;
            patch.elevenVoiceName = select.options[select.selectedIndex]?.textContent || '';
        } else {
            patch.openaiVoice = select.value;
        }
        Storage.saveSettings(patch);
        this.showError('');
        const btn = document.getElementById('saveSettingsBtn');
        btn.textContent = 'Saved ✓';
        setTimeout(() => { btn.textContent = 'Save settings'; }, 1500);
    },

    async refreshVoices() {
        // Save the key field first so the fetch can use it.
        Storage.saveSettings({ elevenlabsKey: document.getElementById('elevenlabsKey').value.trim() });
        try {
            const voices = await TTS.listVoices();
            Storage.saveSettings({ cachedVoices: voices });
            this.populateVoiceSelect();
            this.showError('');
        } catch (error) {
            this.showError('Could not fetch voices: ' + error.message);
        }
    },
};
