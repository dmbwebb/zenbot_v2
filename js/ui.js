/* ui.js — screens, flows, and rendering. One UI object orchestrates everything. */

const TAB_SCREENS = ['home', 'path', 'journal', 'teacher', 'settings'];
const FLOW_SCREENS = ['prepare', 'sit', 'reflect'];
const CHEVRON_SVG = '<svg class="row-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5.5 6.5 6.5L9 18.5"/></svg>';

const UI = {
    activeSession: null,
    activeScript: null,
    chatMessages: [],
    _genToken: 0,
    _lastBeginAt: 0,
    _currentScreen: null,
    _lastTab: 'home',
    _scrollPositions: {},
    _pathFrontierShown: null,
    _pendingCelebration: false,

    // ---------- utilities ----------
    showScreen(name) {
        // Leaving the prepare screen by any route kills a pending auto-start —
        // startSit() must never fire under a different screen.
        if (name !== 'prepare') this._clearAutoStart();
        const prev = this._currentScreen;
        if (prev && TAB_SCREENS.includes(prev)) this._scrollPositions[prev] = window.scrollY;
        if (TAB_SCREENS.includes(name)) this._lastTab = name;
        Sheets.closeAll({ instant: true });
        if (name !== 'journal') {
            PushPage.close('sessionDetail', { instant: true });
            PushPage.close('notebookPage', { instant: true });
        }

        document.querySelectorAll('.screen').forEach(s => {
            const show = s.dataset.screen === name;
            s.style.display = show ? '' : 'none';
            if (show && prev !== name && !reduceMotion()) {
                s.classList.remove('is-entering');
                void s.offsetWidth;
                s.classList.add('is-entering');
            }
        });
        document.querySelectorAll('.tab').forEach(b => {
            const active = b.dataset.nav === name;
            b.classList.toggle('active', active);
            if (active) b.setAttribute('aria-current', 'page');
            else b.removeAttribute('aria-current');
        });
        document.body.dataset.current = name; // not data-screen: that selects the sections
        document.body.classList.toggle('in-flow', FLOW_SCREENS.includes(name));
        const section = document.querySelector(`.screen[data-screen="${name}"]`);
        if (section && section.dataset.title) document.getElementById('topBarTitle').textContent = section.dataset.title;
        this._currentScreen = name;

        this.renderPracticeWeek();
        if (name === 'home') this.renderHome();
        if (name === 'journal') this.renderJournal();
        if (name === 'settings') this.renderSettings();

        let scrollY = 0;
        if (TAB_SCREENS.includes(name) && prev !== name) scrollY = this._scrollPositions[name] || 0;
        if (name === 'path') {
            const frontier = Journal.pathState().frontier;
            const firstLook = this._pathFrontierShown !== frontier;
            this._pathFrontierShown = frontier;
            this.renderPath({ scrollToCurrent: firstLook });
            if (firstLook) scrollY = null;
        }
        if (scrollY !== null) window.scrollTo(0, scrollY);
        this.updateAccessories();
        this.onScroll();

        // A sit finished inside a flow is celebrated once the rhythm is back in view.
        if (this._pendingCelebration && TAB_SCREENS.includes(name)) {
            this._pendingCelebration = false;
            setTimeout(() => {
                this.renderPracticeWeek({ celebrateToday: true });
                Haptics.success();
            }, 350);
        }
    },

    // Bars react to scrolling: the tab title shrinks under a blurred bar; flow bars
    // gain a hairline and their title.
    onScroll() {
        const y = Math.max(0, window.scrollY);
        const top = document.getElementById('topBar');
        top.classList.toggle('is-scrolled', y > 2);
        const t = Math.min(1, y / 44);
        top.style.setProperty('--title-scale', (1 - 0.4 * t).toFixed(3));
        const section = document.querySelector(`.screen[data-screen="${this._currentScreen}"]`);
        const bar = section && section.querySelector('.flow-bar');
        if (bar) bar.classList.toggle('is-scrolled', y > 24);
    },

    _errorTimer: null,
    // A banner from the top; `action` ({label, run}) adds a button such as "Try again".
    showError(message, { action = null } = {}) {
        const el = document.getElementById('errorMessage');
        if (this._errorTimer) clearTimeout(this._errorTimer);
        if (!message) {
            el.hidden = true;
            el.classList.remove('is-leaving');
            return;
        }
        el.textContent = '';
        const text = document.createElement('span');
        text.className = 'toast-text';
        text.textContent = message;
        el.appendChild(text);
        if (action) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'toast-action';
            btn.textContent = action.label;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.dismissError();
                action.run();
            }, { once: true });
            el.appendChild(btn);
        }
        el.classList.toggle('has-action', !!action);
        el.classList.remove('is-leaving');
        el.hidden = false;
        this._errorTimer = setTimeout(() => this.dismissError(), action ? 12000 : 7000);
    },

    dismissError() {
        const el = document.getElementById('errorMessage');
        if (el.hidden) return;
        clearTimeout(this._errorTimer);
        el.classList.add('is-leaving');
        this._errorTimer = setTimeout(() => {
            el.hidden = true;
            el.classList.remove('is-leaving');
        }, 260);
    },

    escapeHtml(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },

    renderPracticeWeek({ celebrateToday = false } = {}) {
        const daysEl = document.getElementById('practiceDays');
        if (!daysEl) return;
        const week = Journal.practiceWeek();
        const stats = Journal.stats();
        const completed = week.filter(day => day.practiced).length;
        this._renderWeekDays(daysEl, week, { celebrateToday });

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

    // The seven day ticks, into the top bar or the reflection's closing.
    _renderWeekDays(daysEl, week, { celebrateToday = false } = {}) {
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
            } else if (/^\*\*[^*]+\*\*:?$/.test(t)) {
                // A line that is only bold text works as a heading in the notebook.
                if (inList) { html += '</ul>'; inList = false; }
                html += `<h4>${t.replace(/^\*\*|\*\*:?$/g, '')}</h4>`;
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

    formatMinutes(total) {
        const h = Math.floor(total / 60);
        const m = total % 60;
        return h ? `${h}h ${m}m` : `${m} min`;
    },

    // ---------- home ----------
    renderHome() {
        const stats = Journal.stats();
        const parts = [`${stats.sits} ${stats.sits === 1 ? 'sit' : 'sits'}`, this.formatMinutes(stats.totalMinutes)];
        if (stats.streak > 1) parts.push(`${stats.streak} days in a row`);
        document.getElementById('statsLine').textContent =
            stats.sits === 0 ? 'Your practice begins here.' : parts.join(' · ');

        const settings = Storage.getSettings();
        const card = document.getElementById('pathCard');
        const stage = KB.currentPathStage();
        const pathOn = !!(settings.pathEnabled && stage);
        const navPath = document.querySelector('.tab[data-nav="path"]');
        if (navPath) navPath.style.display = pathOn ? '' : 'none';
        document.getElementById('tabBar').style.setProperty('--tab-count', pathOn ? 5 : 4);
        if (pathOn) {
            card.style.display = '';
            const state = Journal.pathState();
            const total = KB.path.stages.length;
            const revisit = state.stage < state.frontier;
            card.querySelector('.eyebrow').textContent = `Retreat Path · Stage ${stage.stage} of ${total}`;
            document.getElementById('pathStageTitle').textContent = stage.title;
            document.getElementById('pathStageShort').textContent = stage.short || '';
            const progress = document.getElementById('pathProgress');
            progress.innerHTML = '';
            if (revisit) {
                progress.textContent = 'Revisiting an earlier stage';
            } else {
                const sits = stage.suggested_sits || 3;
                const done = Math.min(state.sitsAtStage || 0, sits);
                const dots = document.createElement('span');
                dots.className = 'progress-dots';
                dots.setAttribute('aria-hidden', 'true');
                for (let i = 0; i < sits; i++) {
                    const dot = document.createElement('i');
                    if (i < done) dot.className = 'on';
                    dots.appendChild(dot);
                }
                const label = document.createElement('span');
                label.textContent = `Sit ${Math.min(done + 1, sits)} of ${sits}`;
                progress.append(dots, label);
            }
            // While a sit is under way, the one action is to go back to it.
            document.getElementById('pathBeginBtn').textContent = this.sitResumable()
                ? 'Return to your sit'
                : `Begin · ${settings.pathDuration || 10} min`;
        } else {
            card.style.display = 'none';
        }
        this.renderSavedMeditations();
    },

    renderSavedMeditations() {
        const list = document.getElementById('savedMeditationList');
        if (!list || list.childElementCount) return;
        for (const meditation of SAVED_MEDITATIONS) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'row saved-meditation';
            button.dataset.savedMeditation = meditation.id;
            button.setAttribute('aria-label', `${meditation.title}, ${meditation.duration} minutes, available offline`);

            const text = document.createElement('span');
            text.className = 'row-text';
            const title = document.createElement('span');
            title.className = 'row-title saved-meditation-title';
            title.textContent = meditation.title;
            const focus = document.createElement('span');
            focus.className = 'row-subtitle saved-meditation-focus';
            focus.textContent = meditation.focus;
            text.append(title, focus);

            const duration = document.createElement('span');
            duration.className = 'row-value saved-meditation-duration';
            duration.textContent = `${meditation.duration} min`;
            button.append(text, duration);
            button.insertAdjacentHTML('beforeend', CHEVRON_SVG);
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

    // The custom-sit sheet; presets open it pre-filled so length and guidance can still change.
    // A walking meditation is always spoken, so its sheet asks where instead.
    _composerWalking: false,
    openComposer({ topic = '', duration = null, walking = false } = {}) {
        this._composerWalking = walking;
        const prompt = document.getElementById('prompt');
        prompt.value = topic;
        if (duration) document.getElementById('duration').value = String(duration);
        if ((topic || walking) && this.getGuidance() === 'bells-only') this.setGuidance('medium');
        document.getElementById('walkingGroup').hidden = !walking;
        document.getElementById('voiceGuidanceGroup').hidden = walking;
        this.syncGuidance();
        let title = 'New sit';
        if (walking) title = 'Walking meditation';
        else if (topic) title = 'Ready to sit';
        document.getElementById('composerTitle').textContent = title;
        Sheets.open('composerSheet');
    },

    // 'path' | 'outdoors' when the composer is set up for a walk, else null.
    getWalking() {
        if (!this._composerWalking) return null;
        const checked = document.querySelector('input[name="walkingWhere"]:checked');
        return checked ? checked.value : 'path';
    },

    // Spoken guidance on → less/medium/more; off → a silent, bells-only sit.
    getGuidance() {
        if (!document.getElementById('voiceGuidance').checked) return 'bells-only';
        const checked = document.querySelector('input[name="guidance"]:checked');
        return checked ? checked.value : 'less';
    },

    setGuidance(value) {
        const voice = value !== 'bells-only';
        document.getElementById('voiceGuidance').checked = voice;
        const input = voice && document.querySelector(`input[name="guidance"][value="${value}"]`);
        if (input) input.checked = true;
        this.syncGuidance();
    },

    syncGuidance() {
        const bells = this.getGuidance() === 'bells-only';
        document.getElementById('guidanceGroup').style.display = bells ? 'none' : '';
        document.getElementById('intervalBellGroup').style.display = bells ? '' : 'none';
        this.syncIntervalOptions();
    },

    // An interval bell only makes sense if it rings at least once inside the sit.
    syncIntervalOptions() {
        const duration = parseInt(document.getElementById('duration').value, 10) || 0;
        const radios = [...document.querySelectorAll('input[name="intervalBell"]')];
        for (const radio of radios) {
            const minutes = Number(radio.value);
            radio.disabled = minutes > 0 && minutes >= duration;
            radio.closest('label').classList.toggle('is-disabled', radio.disabled);
        }
        const checked = radios.find(r => r.checked);
        if (!checked || checked.disabled) radios[0].checked = true;
    },

    getIntervalBell() {
        const checked = document.querySelector('input[name="intervalBell"]:checked');
        return parseInt(checked ? checked.value : '0', 10);
    },

    setPathDuration(value, { save = true } = {}) {
        const parsed = Number(value);
        const duration = Number.isFinite(parsed)
            ? Math.min(90, Math.max(1, Math.round(parsed)))
            : 10;
        const input = document.getElementById('pathDurationInput');
        input.value = String(duration);
        document.getElementById('pathDurationChip').textContent = `${duration} min`;
        if (save) Storage.saveSettings({ pathDuration: duration });
        return duration;
    },

    adjustPathDuration(delta) {
        const input = document.getElementById('pathDurationInput');
        const current = Number(input.value) || Storage.getSettings().pathDuration || 10;
        return this.setPathDuration(current + delta);
    },

    // Length and custom guidance for the next path sit live in a sheet.
    setPathGuidanceOpen(open) {
        const toggle = document.getElementById('pathCustomGuidanceToggle');
        toggle.setAttribute('aria-expanded', String(open));
        if (open) {
            Sheets.open('pathOptionsSheet', {
                onClose: () => {
                    toggle.setAttribute('aria-expanded', 'false');
                    this._syncGuidanceNote();
                },
            });
        } else {
            Sheets.close('pathOptionsSheet');
        }
    },

    _syncGuidanceNote() {
        const note = document.getElementById('pathCustomGuidance').value.trim();
        document.getElementById('pathCustomGuidanceToggle').classList.toggle('has-note', !!note);
    },

    // A reading's framing line, as a quiet sentence-case caption ("On …", no trailing colon).
    introLine(passage) {
        return String((passage && passage.intro_line) || '').trim().replace(/[:：]\s*$/, '');
    },

    showHomeReading() {
        const passage = KB.pickReading(null);
        if (!passage) {
            this.showError('No readings available — import kb/readings.json in Settings.');
            return;
        }
        document.getElementById('homeReadingIntro').textContent = this.introLine(passage);
        document.getElementById('homeReadingText').textContent = passage.text;
        if (Sheets.isOpen('readingSheet')) {
            document.querySelector('#readingSheet .sheet-body').scrollTop = 0;
        } else {
            Sheets.open('readingSheet');
        }
    },

    // ---------- floating accessories: path practice bar, mini player ----------
    sitResumable() {
        const p = audioManager.player;
        return !!(this.activeSession && p.src && !p.ended &&
            (audioManager.isPlaying || p.currentTime > 0));
    },

    updateAccessories() {
        const screen = this._currentScreen;
        const bar = document.getElementById('pathPracticeBar');
        const barOn = screen === 'path' && bar.classList.contains('is-available');
        const mini = document.getElementById('miniPlayer');
        const miniOn = TAB_SCREENS.includes(screen) && this.sitResumable();
        // One accessory slot above the tab bar: a sit in progress takes it over.
        const practiceOn = barOn && !miniOn;
        bar.classList.toggle('is-suppressed', !practiceOn);
        mini.hidden = !miniOn;
        if (miniOn) this.updateMiniPlayer();
        document.body.classList.toggle('has-practice-bar', practiceOn);
        document.body.classList.toggle('has-mini-player', miniOn);
        const teacherDock = screen === 'teacher' ? 62 : 0;
        const height = (practiceOn ? 72 : 0) + (miniOn ? 64 : 0) + teacherDock;
        document.documentElement.style.setProperty('--accessory-h', `${height}px`);
    },

    updateMiniPlayer() {
        const mini = document.getElementById('miniPlayer');
        if (mini.hidden) return;
        document.getElementById('miniPlayerTitle').textContent = this.sitTitle(this.activeSession);
        const left = Math.max(0, (audioManager.totalDuration || 0) - (audioManager.player.currentTime || 0));
        document.getElementById('miniPlayerTime').textContent =
            `${audioManager.formatTime(left)} left${audioManager.isPlaying ? '' : ' · paused'}`;
        mini.classList.toggle('is-playing', audioManager.isPlaying);
        document.getElementById('miniPlayerToggle').setAttribute('aria-label', audioManager.isPlaying ? 'Pause' : 'Play');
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
            bar.classList.remove('is-available');
            this._drawSpine();
            this.updateAccessories();
            return;
        }

        const state = Journal.pathState();
        const pathSits = Journal.completedMeditations().filter(s => s.mode === 'path').length;
        summary.textContent = `Stage ${state.frontier} of ${stages.length}` +
            (pathSits ? ` · ${pathSits} ${pathSits === 1 ? 'sit' : 'sits'} walked` : '');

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
        this.updateAccessories();
        if (scrollToCurrent) {
            requestAnimationFrame(() => {
                const cur = wrap.querySelector('.wp.is-current');
                if (!cur) return;
                cur.scrollIntoView({ block: 'center', behavior: 'auto' });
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
        el.style.setProperty('--wander', `${Math.round(18 * Math.sin(index * 0.85))}px`);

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
        const num = document.createElement('span');
        num.className = 'wp-num';
        num.textContent = String(st.stage);
        title.append(num, st.title);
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
            meta.textContent = `Sit ${Math.min((state.sitsAtStage || 0) + 1, st.suggested_sits)} of ${st.suggested_sits}`;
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
        const y = window.scrollY;
        this.renderPath(); // keeps the tapped waypoint expanded via _expandedStage
        window.scrollTo(0, y);
    },

    _syncPracticeBar() {
        const bar = document.getElementById('pathPracticeBar');
        const stage = KB.currentPathStage();
        if (!stage) { bar.classList.remove('is-available'); return; }
        const state = Journal.pathState();
        bar.classList.add('is-available');
        document.getElementById('pathPracticeStage').textContent =
            state.stage < state.frontier
                ? `Stage ${stage.stage} · revisit`
                : `Stage ${stage.stage} · sit ${Math.min((state.sitsAtStage || 0) + 1, stage.suggested_sits)} of ${stage.suggested_sits}`;
        document.getElementById('pathPracticeTitle').textContent = stage.title;
        this.setPathDuration(Storage.getSettings().pathDuration, { save: false });
        this._syncGuidanceNote();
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

    // Begin the selected Retreat Path stage with its own length and guidance.
    beginPathSit() {
        const stage = KB.currentPathStage();
        if (!stage) return;
        const duration = this.setPathDuration(document.getElementById('pathDurationInput').value);
        this.beginSession({
            topic: stage.instruction_focus,
            duration,
            guidance: 'medium',
            pathStage: stage,
            customGuidance: document.getElementById('pathCustomGuidance').value.trim(),
        });
    },

    // ---------- prepare & generate ----------
    // The Begin button waits, disabled, under the progress line (no second "Preparing" label).
    _resetPrepare({ eyebrow = '', heading = 'Before you sit', status = 'Composing your meditation…', action = 'Begin sitting' } = {}) {
        document.getElementById('prepareEyebrow').textContent = eyebrow;
        document.getElementById('prepareHeading').textContent = heading;
        document.querySelector('[data-screen="prepare"] .flow-bar-title').textContent = heading;
        const pepEl = document.getElementById('pepTalk');
        pepEl.style.display = 'none';
        pepEl.textContent = '';
        const startBtn = document.getElementById('startSitBtn');
        startBtn.disabled = true;
        startBtn.textContent = action;
        document.querySelector('[data-screen="prepare"] .build-status').classList.remove('is-ready');
        document.getElementById('buildStatusText').textContent = status;
        document.getElementById('buildProgressFill').style.width = '0%';
        this.resetScriptPanel();
    },

    _prepareReady(label) {
        document.querySelector('[data-screen="prepare"] .build-status').classList.add('is-ready');
        const startBtn = document.getElementById('startSitBtn');
        startBtn.disabled = false;
        startBtn.textContent = label;
        Haptics.light();
    },

    // walking: 'path' | 'outdoors' for a guided walking meditation, else null.
    async beginSession({ topic, duration, guidance, mode, pathStage, customGuidance, walking = null }) {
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
        Haptics.medium();

        let sessionMode = 'guided';
        if (isBells) sessionMode = 'bells';
        else if (pathStage) sessionMode = 'path';
        else if (walking) sessionMode = 'walking';
        this.activeSession = Journal.newSession({
            topic, duration, guidance,
            mode: sessionMode,
            pathStage: pathStage ? pathStage.stage : null,
            customGuidance,
            walking,
        });

        // Prepare screen
        this.showScreen('prepare');
        const eyebrow = pathStage
            ? `Retreat Path · Stage ${pathStage.stage} · ${duration} min`
            : `${isBells ? 'Bells only' : topic} · ${duration} min`;
        const beginLabel = walking ? 'Begin walking' : 'Begin sitting';
        this._resetPrepare(walking
            ? { eyebrow, heading: 'Before you walk', status: 'Composing your walk…', action: beginLabel }
            : { eyebrow });
        const readingCard = document.getElementById('prepareReadingCard');
        const pepEl = document.getElementById('pepTalk');
        const statusText = document.getElementById('buildStatusText');
        const progressFill = document.getElementById('buildProgressFill');

        try {
            // 1. Reading — instant, local.
            const passage = KB.pickReading(topic);
            if (passage) {
                document.getElementById('readingIntro').textContent = this.introLine(passage);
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
                const pep = Prompts.pepTalk({ topic, duration, passage, pathStage, customGuidance, walking });
                LLM.stream({
                    system: pep.system,
                    user: pep.user,
                    model: LLM.quickModel(),
                    effort: CONFIG.quickEffort,
                    // Thinking counts toward this cap on every current model; a cap is not a cost.
                    maxTokens: 2000,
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
                const interval = this.getIntervalBell();
                statusText.textContent = 'Preparing bells…';
                await audioManager.createBellsOnlyMeditation(duration, interval, meta, isCancelled);
                progressFill.style.width = '100%';
            } else {
                statusText.textContent = walking ? 'Composing your walk…' : 'Composing your sit…';
                progressFill.style.width = '8%';
                let techniqueKey = null;
                if (pathStage) techniqueKey = pathStage.technique_key;
                else if (walking) techniqueKey = 'intentions_walking';
                const technique = KB.matchTechnique(topic, techniqueKey);
                const promptParts = Prompts.meditationScript({
                    topic, duration, guidance, technique, pathStage, passage, customGuidance, walking,
                });
                const raw = await LLM.complete({
                    system: promptParts.system,
                    user: promptParts.user,
                    model: settings.model,
                    maxTokens: 16000,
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
            this._prepareReady(beginLabel);
            // Retreat Path sits start themselves once the reading has had time
            // to be read — the countdown is visible and cancellable.
            if (pathStage) this._scheduleAutoStart();
        } catch (error) {
            if (error.cancelled || isCancelled()) return;
            console.error('Generation failed:', error);
            const retryArgs = { topic, duration, guidance, mode, pathStage, customGuidance, walking };
            this.showScreen(this._lastTab);
            this.showError(`Could not prepare the ${walking ? 'walk' : 'sit'}: ${error.message}`, {
                action: { label: 'Try again', run: () => this.beginSession(retryArgs) },
            });
        }
    },

    cancelPrepare() {
        this._genToken++;
        audioManager.stopPlayback();
        this.activeSession = null;
        this.showScreen(this._lastTab);
    },

    resetScriptPanel() {
        Sheets.close('scriptSheet', { instant: true });
        document.getElementById('meditationScript').textContent = '';
    },

    extractScript(raw) {
        let script = raw;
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

    // The name a sit goes by on the sit screen, mini player and journal.
    sitTitle(session) {
        if (!session) return '';
        if (session.mode === 'path' && session.pathStage && KB.path) {
            const st = KB.path.stages.find(s => s.stage === session.pathStage);
            if (st) return st.title;
        }
        return session.topic || 'Meditation';
    },

    sitDescription(session) {
        if (!session) return '';
        const labels = {
            path: `Retreat Path · Stage ${session.pathStage}`,
            walking: `Walking · ${session.duration} min · ${session.guidance} guidance`,
            saved: 'Saved meditation',
            bells: 'Bells only',
            talk: 'Evening talk',
            offline: 'Offline sit',
        };
        return labels[session.mode] || `${session.duration} min · ${session.guidance} guidance`;
    },

    startSit() {
        this._clearAutoStart();
        this.showScreen('sit');
        const session = this.activeSession;
        document.getElementById('sitTitle').textContent = this.sitTitle(session);
        const saved = session && session.mode === 'saved' &&
            SAVED_MEDITATIONS.find(m => m.title === session.topic);
        document.getElementById('sitSubtitle').textContent = saved ? saved.focus : this.sitDescription(session);
        document.getElementById('toggleScriptBtn').style.display =
            session && session.mode !== 'bells' ? '' : 'none';
        // Path sits opened from a reading can step back to it mid-sit.
        document.getElementById('backToReadingBtn').style.display =
            session && session.mode === 'path' &&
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

    // Leave the sit screen while the sit keeps playing; the mini player brings it back.
    minimizeSit() {
        this.showScreen(this._lastTab);
    },

    finishSit() {
        audioManager.stopPlayback();
        if (!this.activeSession) { this.showScreen(this._lastTab); return; }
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
        document.getElementById('reflectForm').style.display = '';
        document.getElementById('reflectFormDock').style.display = '';
        document.getElementById('teacherClosing').style.display = 'none';
        document.getElementById('reflectInterview').style.display = 'none';
        document.getElementById('reflectChatPanel').style.display = '';
        document.getElementById('reflectChatLog').innerHTML = '';
        document.getElementById('reflectChatForm').style.display = '';
        document.getElementById('reflectDoneBtn').style.display = 'none';
        document.getElementById('skipReflectionBtn').style.display = '';
        const endBtn = document.getElementById('endInterviewBtn');
        endBtn.style.display = 'none';
        endBtn.disabled = false;
        document.getElementById('reflectBarTitle').textContent = 'Reflection';
        document.getElementById('reflectHeading').textContent =
            this.activeSession && this.activeSession.mode === 'walking' ? 'How was your walk?' : 'How was your sit?';
        const chatInput = document.getElementById('reflectChatInput');
        chatInput.value = '';
        chatInput.style.height = '';
        this._syncSendButton(chatInput, document.getElementById('reflectChatSendBtn'));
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
        const name = row.querySelector('.rating-label').textContent;
        dots.innerHTML = '';
        for (let i = 1; i <= 5; i++) {
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'rating-dot';
            dot.dataset.v = i;
            dot.setAttribute('role', 'radio');
            dot.setAttribute('aria-checked', 'false');
            dot.setAttribute('aria-label', `${name} ${i} of 5`);
            dot.addEventListener('click', () => {
                // Tapping the chosen value again clears the rating.
                const same = Number(row.dataset.value) === i;
                row.dataset.value = same ? '' : i;
                dots.querySelectorAll('.rating-dot').forEach(d => {
                    const filled = !same && Number(d.dataset.v) <= i;
                    d.classList.toggle('filled', filled);
                    d.setAttribute('aria-checked', String(!same && Number(d.dataset.v) === i));
                });
                Haptics.selection();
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

    _showInterview() {
        document.getElementById('reflectForm').style.display = 'none';
        document.getElementById('reflectFormDock').style.display = 'none';
        document.getElementById('reflectInterview').style.display = '';
        document.getElementById('skipReflectionBtn').style.display = 'none';
        document.getElementById('reflectBarTitle').textContent = 'Teacher';
        window.scrollTo(0, 0);
    },

    // The conversation's end: the week's ticks (today's fills in now, if this was
    // the day's first sit), any path news, and Done.
    _showClosing(note) {
        document.getElementById('teacherClosingText').textContent = note;
        const celebrate = this._pendingCelebration;
        this._pendingCelebration = false;
        this._renderWeekDays(document.getElementById('closingWeek'), Journal.practiceWeek(),
            { celebrateToday: celebrate });
        if (celebrate) {
            this.renderPracticeWeek({ celebrateToday: true }); // announces it; top bar is hidden here
            Haptics.success();
        }
        document.getElementById('teacherClosing').style.display = 'block';
        document.getElementById('reflectChatForm').style.display = 'none';
        document.getElementById('endInterviewBtn').style.display = 'none';
        document.getElementById('reflectDoneBtn').style.display = '';
        this._scrollChatToEnd();
    },

    async saveReflection() {
        if (!this.activeSession) { this.showScreen('home'); return; }
        const session = this.activeSession;
        session.reflection = document.getElementById('reflectionText').value.trim();
        session.ratings = this.readRatings();
        session.completed = true;
        session.interview = [];
        const celebrateToday = session.mode !== 'talk' && !Journal.hasMeditatedToday();

        // The sit counts NOW — an abandoned interview must not lose the session
        // or stall the path.
        Journal.saveSession(session);
        this.renderPracticeWeek();
        this._pendingCelebration = celebrateToday;
        this._pathNote = '';
        if (session.mode === 'path') {
            const next = this._recordPathSit();
            if (next) this._pathNote = `You've completed this stage of the path — next sit begins stage ${next}.`;
        }

        this._showInterview();

        // No LLM key (possible on bells-only installs): save and close out quietly.
        const keys = Storage.getSettings();
        if (!keys.anthropicKey && !keys.openaiKey) {
            document.getElementById('reflectChatPanel').style.display = 'none';
            this._showClosing([this._pathNote, 'Reflection saved.'].filter(Boolean).join('\n\n'));
            this.activeSession = null;
            return;
        }

        document.getElementById('endInterviewBtn').style.display = '';
        this._interview = { session, messages: [], questions: 0, busy: false, done: false };
        if (session.reflection) this._appendInterviewMsg('user', session.reflection);
        this._interview.messages.push({
            role: 'user',
            content: session.reflection ||
                '(The practitioner left the written reflection empty — open with one gentle question about the sit.)',
        });
        await this._interviewTurn();
    },

    // One chat turn (author for screen readers + bubble), shared by both chats.
    _chatTurn(role, text, { typing = false } = {}) {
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
        return { turn, bubble };
    },

    _scrollChatToEnd() {
        requestAnimationFrame(() => {
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reduceMotion() ? 'auto' : 'smooth' });
        });
    },

    _appendInterviewMsg(role, text, { typing = false } = {}) {
        const log = document.getElementById('reflectChatLog');
        const { turn, bubble } = this._chatTurn(role, text, { typing });
        log.appendChild(turn);
        this._scrollChatToEnd();
        return bubble;
    },

    _resolveInterviewBubble(bubble, text) {
        bubble.classList.remove('chat-typing');
        bubble.removeAttribute('aria-label');
        bubble.textContent = text;
        bubble.classList.add('chat-resolved');
        this._scrollChatToEnd();
    },

    _setInterviewStatus(text, { busy = false } = {}) {
        document.getElementById('reflectChatStatus').textContent = text;
        document.getElementById('reflectChatPanel').setAttribute('aria-busy', String(busy));
    },

    _setInterviewInput(enabled) {
        const input = document.getElementById('reflectChatInput');
        input.disabled = !enabled;
        document.getElementById('reflectChatSendBtn').disabled = !enabled;
        document.getElementById('endInterviewBtn').disabled = !enabled;
        if (enabled) this._syncSendButton(input, document.getElementById('reflectChatSendBtn'));
    },

    // Send buttons look inactive until there is something to send (empty sends are
    // ignored by the submit handlers; `disabled` is reserved for a turn in flight).
    _syncSendButton(input, button) {
        button.classList.toggle('is-empty', !input.value.trim());
    },

    resizeInterviewComposer() {
        const input = document.getElementById('reflectChatInput');
        autoGrow(input);
        this._syncSendButton(input, document.getElementById('reflectChatSendBtn'));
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
                // Thinking counts toward this cap on every current model; a cap is not a cost.
                maxTokens: 4000,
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
            Haptics.light();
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
        Haptics.light();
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
        document.activeElement?.blur();
        this._setInterviewInput(false);
        this._setInterviewStatus('Saving your conversation…', { busy: true });
        this._showClosing('The teacher is writing up their notes…');
        const doneBtn = document.getElementById('reflectDoneBtn');
        doneBtn.disabled = true;

        // The save confirmation sits by Done, where the eye ends up; the header just says Finished.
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
        document.getElementById('teacherClosingText').textContent =
            [this._pathNote, note].filter(Boolean).join('\n\n');
        doneBtn.disabled = false;
        this._setInterviewStatus('Finished');
        this._scrollChatToEnd();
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
        this._pendingCelebration = false;
        this.showScreen('home');
        if (celebrateToday) {
            this.renderPracticeWeek({ celebrateToday: true });
            Haptics.success();
        }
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
        Haptics.medium();
        this.activeSession = Journal.newSession({
            topic: `Evening talk: ${theme.theme}`, duration: 3, guidance: 'talk', mode: 'talk',
        });

        this.showScreen('prepare');
        this._resetPrepare({ eyebrow: 'Evening talk · 3 min', heading: theme.theme, status: 'Preparing a short talk…', action: 'Listen' });
        document.getElementById('prepareReadingCard').style.display = 'none';
        const startBtn = document.getElementById('startSitBtn');
        const statusText = document.getElementById('buildStatusText');
        document.getElementById('buildProgressFill').style.width = '10%';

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
            this._prepareReady('Listen');
            startBtn.focus({ preventScroll: true });
        } catch (error) {
            if (error.cancelled || isCancelled()) return;
            this.showScreen(this._lastTab);
            this.showError(`Could not prepare the talk: ${error.message}`, {
                action: { label: 'Try again', run: () => this.beginTalk() },
            });
        }
    },

    // ---------- journal ----------
    renderJournal() {
        const stats = Journal.stats();
        document.getElementById('journalStatsLine').textContent =
            stats.sits === 0 ? 'No sits recorded yet.' :
            `${stats.sits} sits · ${Math.floor(stats.totalMinutes / 60)}h ${stats.totalMinutes % 60}m total` +
            (stats.streak > 1 ? ` · ${stats.streak} days in a row` : '');

        const journal = Storage.getJournal();
        // Unconditional: an import can clear insights, and the notebook must reset too.
        this.renderNotebook(journal);

        const list = document.getElementById('sessionList');
        list.innerHTML = '';
        const sessions = journal.sessions.filter(s => s.completed).slice().reverse();
        if (!sessions.length) {
            list.innerHTML = '<p class="empty-note">Your sits will appear here, each with its reflection and the teacher\'s reply.</p>';
            return;
        }
        for (const s of sessions.slice(0, 60)) {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'row session-row session-head';
            row.dataset.sessionId = s.id;
            const date = new Date(s.date);
            const dateStr = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
            const firstLine = (s.reflection || '').split('\n')[0];
            const detail = s.mode === 'offline'
                ? '<span class="session-offline">Without the app</span>'
                : this.escapeHtml(firstLine || this.sitDescription(s).replace(/^\d+ min · /, ''));
            row.innerHTML = `
                <span class="row-text">
                    <span class="row-title session-topic">${this.escapeHtml(this.sitTitle(s))}</span>
                    <span class="row-subtitle">${s.duration} min · ${detail}</span>
                </span>
                <span class="session-date">${dateStr}</span>
                ${CHEVRON_SVG}`;
            list.appendChild(row);
        }
    },

    // The Journal shows the notebook's "Working on now"; the whole notebook is a page.
    renderNotebook(journal = Storage.getJournal()) {
        const section = document.getElementById('notebookSection');
        const box = document.getElementById('insightsBox');
        if (!journal.insights) {
            section.hidden = true;
            box.innerHTML = '';
            return;
        }
        section.hidden = false;
        box.innerHTML = this.mdToHtml(journal.insights);
        const firstHeading = box.querySelector('h4');
        const firstBody = firstHeading ? firstHeading.nextElementSibling : box.firstElementChild;
        document.getElementById('notebookPreviewLabel').textContent =
            firstHeading ? firstHeading.textContent : 'Notes';
        let preview = '';
        if (firstBody && firstBody.tagName === 'UL') {
            preview = [...firstBody.querySelectorAll('li')].map(li => li.textContent).join(' · ');
        } else if (firstBody) {
            preview = firstBody.textContent;
        }
        document.getElementById('notebookPreviewText').textContent = preview;
        document.getElementById('notebookUpdated').textContent = journal.insightsUpdated
            ? `Updated ${new Date(journal.insightsUpdated).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`
            : '';
    },

    openSessionDetail(id) {
        const s = Storage.getJournal().sessions.find(x => x.id === id);
        if (!s) return;
        const date = new Date(s.date);
        document.getElementById('sessionDetailDate').textContent = date.toLocaleDateString(undefined, {
            weekday: 'long', month: 'long', day: 'numeric',
        });
        const title = this.sitTitle(s);
        document.getElementById('sessionDetailTitle').textContent = title;
        document.getElementById('sessionDetailBarTitle').textContent = title;
        document.getElementById('sessionDetailMeta').textContent =
            `${s.duration} min · ${this.sitDescription(s).replace(/^\d+ min · /, '')}`;

        const body = document.getElementById('sessionDetailBody');
        body.innerHTML = '';
        const section = (heading, el) => {
            const wrap = document.createElement('section');
            wrap.className = 'detail-section';
            const h = document.createElement('h3');
            h.className = 'group-header';
            h.textContent = heading;
            wrap.append(h, el);
            body.appendChild(wrap);
        };

        if (s.ratings) {
            const group = document.createElement('div');
            group.className = 'group detail-ratings';
            for (const [key, label] of [['concentration', 'Concentration'], ['mindfulness', 'Mindfulness'], ['effort', 'Energy']]) {
                const v = s.ratings[key];
                if (!(v >= 1)) continue;
                const row = document.createElement('div');
                row.className = 'row';
                row.setAttribute('aria-label', `${label}: ${v} of 5`);
                row.innerHTML = `<span class="row-title">${label}</span><span class="detail-dots" aria-hidden="true">` +
                    [1, 2, 3, 4, 5].map(i => `<i class="${i <= v ? 'on' : ''}"></i>`).join('') + '</span>';
                group.appendChild(row);
            }
            if (group.childElementCount) section('How it felt', group);
        }

        const conversation = [];
        if (s.reflection) conversation.push({ role: 'user', text: s.reflection });
        for (const m of s.interview || []) conversation.push({ role: m.role === 'teacher' ? 'teacher' : 'user', text: m.text });
        if (s.teacherResponse) conversation.push({ role: 'teacher', text: s.teacherResponse });
        if (conversation.length) {
            const log = document.createElement('div');
            log.className = 'chat-log';
            for (const m of conversation) log.appendChild(this._chatTurn(m.role, m.text).turn);
            section(conversation.length > 1 ? 'Reflection and conversation' : 'Reflection', log);
        }
        if (s.suggestion) {
            const p = document.createElement('p');
            p.className = 'detail-suggestion';
            p.textContent = s.suggestion;
            section('Next time', p);
        }
        if (!body.childElementCount) {
            const p = document.createElement('p');
            p.className = 'empty-note';
            p.textContent = 'No reflection recorded.';
            body.appendChild(p);
        }
        PushPage.open('sessionDetail');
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
        toggle.setAttribute('aria-expanded', String(open));
        document.getElementById('offlinePracticeStatus').textContent = '';
        if (open) {
            this.prepareOfflinePracticeForm();
            form.hidden = false;
            Sheets.open('offlineSheet', {
                onClose: () => {
                    toggle.setAttribute('aria-expanded', 'false');
                    form.hidden = true;
                },
            });
        } else {
            Sheets.close('offlineSheet');
            form.hidden = true;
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
            const celebrate = !hadPracticeToday && Journal._localDay(session.date) === today;
            this.renderPracticeWeek({ celebrateToday: celebrate });
            Haptics.success();
            document.getElementById('offlinePracticeStatus').textContent = 'Added to your practice history.';
        } catch (error) {
            this.showError(error.message);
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
        input.style.height = '';
        Haptics.light();
        document.getElementById('chatEmpty').hidden = true;
        document.getElementById('newChatBtn').hidden = false;

        const logEl = document.getElementById('chatLog');
        logEl.appendChild(this._chatTurn('user', question).turn);
        const { turn, bubble: replyMsg } = this._chatTurn('teacher', '', { typing: true });
        logEl.appendChild(turn);
        this._scrollChatToEnd();

        this.chatMessages.push({ role: 'user', content: question });
        let started = false;
        try {
            const reply = await LLM.stream({
                system: Prompts.teacherChat(),
                messages: this.chatMessages,
                model: Storage.getSettings().model,
                maxTokens: 4000,
                onDelta: (text) => {
                    if (!started) {
                        started = true;
                        replyMsg.classList.remove('chat-typing');
                        replyMsg.removeAttribute('aria-label');
                        replyMsg.textContent = '';
                    }
                    replyMsg.textContent += text;
                    window.scrollTo(0, document.documentElement.scrollHeight);
                },
            });
            // Once complete, render the teacher's light markdown (lists, emphasis).
            replyMsg.classList.remove('chat-typing');
            replyMsg.classList.add('chat-md');
            replyMsg.innerHTML = this.mdToHtml(reply);
            this.chatMessages.push({ role: 'assistant', content: reply });
            // Trim history pairwise so it always starts with a user turn.
            if (this.chatMessages.length > 20) this.chatMessages = this.chatMessages.slice(-12);
            while (this.chatMessages.length && this.chatMessages[0].role !== 'user') {
                this.chatMessages.shift();
            }
        } catch (error) {
            this.chatMessages.pop(); // don't silently re-ask the failed turn next time
            replyMsg.classList.remove('chat-typing');
            replyMsg.classList.add('chat-error-bubble');
            replyMsg.textContent = 'Could not reach the teacher: ' + error.message;
        } finally {
            this._chatBusy = false;
            sendBtn.disabled = false;
            this._syncSendButton(input, sendBtn);
            this._scrollChatToEnd();
        }
    },

    // Clear the conversation back to the suggestions (the teacher forgets it too).
    newChat() {
        if (this._chatBusy) return;
        this.chatMessages = [];
        document.querySelectorAll('#chatLog .chat-turn').forEach(turn => turn.remove());
        document.getElementById('chatEmpty').hidden = false;
        document.getElementById('newChatBtn').hidden = true;
        window.scrollTo(0, 0);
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
            ? `${KB.readings.passages.length} readings loaded`
            : 'No readings loaded. On the hosted version, import the local kb/readings.json file.';
    },

    populateVoiceSelect() {
        const s = Storage.getSettings();
        const select = document.getElementById('voiceSelect');
        select.innerHTML = '';
        const provider = TTS.effectiveProvider();
        select.dataset.provider = provider;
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
        this.syncSelectValues();
    },

    // Picker rows show the chosen option's short name ("Theo Silk", not its description).
    syncSelectValues() {
        document.querySelectorAll('.select-row').forEach(row => {
            const select = row.querySelector('select');
            const option = select.options[select.selectedIndex];
            row.querySelector('.select-value').textContent =
                option ? option.textContent.replace(/\s*\(.*\)\s*$/, '') : '';
        });
    },

    // Settings save as they change, like iOS Settings — there is no Save button.
    saveSettingsFromForm() {
        const select = document.getElementById('voiceSelect');
        Storage.saveSettings({
            anthropicKey: document.getElementById('anthropicKey').value.trim(),
            elevenlabsKey: document.getElementById('elevenlabsKey').value.trim(),
            openaiKey: document.getElementById('openaiKey').value.trim(),
            model: document.getElementById('modelSelect').value,
            ttsProvider: document.getElementById('ttsProviderSelect').value,
            userName: document.getElementById('userName').value.trim() || 'friend',
            pathEnabled: document.getElementById('pathEnabled').checked,
            elevenSpeed: parseFloat(document.getElementById('speedRange').value),
        });
        // A key just typed can switch the engine while the picker still lists the
        // other engine's voices; saving then stored e.g. 'onyx' as the ElevenLabs
        // voice. Repopulate for the new engine instead of saving a stale pick.
        const provider = TTS.effectiveProvider();
        if (select.dataset.provider !== provider) {
            this.populateVoiceSelect();
        } else if (provider === 'elevenlabs') {
            Storage.saveSettings({
                elevenVoiceId: select.value,
                elevenVoiceName: select.options[select.selectedIndex]?.textContent || '',
            });
        } else {
            Storage.saveSettings({ openaiVoice: select.value });
        }
    },

    async refreshVoices() {
        // Save the key field first so the fetch can use it.
        Storage.saveSettings({ elevenlabsKey: document.getElementById('elevenlabsKey').value.trim() });
        const btn = document.getElementById('refreshVoicesBtn');
        btn.disabled = true;
        btn.textContent = 'Fetching voices…';
        try {
            const voices = await TTS.listVoices();
            Storage.saveSettings({ cachedVoices: voices });
            this.populateVoiceSelect();
            this.showError('');
            btn.textContent = `${voices.length} voices added`;
        } catch (error) {
            this.showError('Could not fetch voices: ' + error.message);
            btn.textContent = 'Fetch my ElevenLabs voices';
        } finally {
            btn.disabled = false;
            setTimeout(() => { btn.textContent = 'Fetch my ElevenLabs voices'; }, 2500);
        }
    },

    async confirmResetPath() {
        const ok = await confirmAction({
            title: 'Reset the Retreat Path?',
            message: 'You will start again at stage 1. Your journal and sit history are kept.',
            confirmLabel: 'Reset Path',
            destructive: true,
        });
        if (!ok) return;
        Journal.resetPath();
        this._pathFrontierShown = null;
        this.renderHome();
        Haptics.success();
    },
};
