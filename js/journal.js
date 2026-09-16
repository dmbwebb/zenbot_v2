/* journal.js — practice journal domain logic: sessions, stats, streaks, path progress */

const Journal = {
    newSession({ topic, duration, guidance, mode, pathStage, customGuidance }) {
        return {
            id: 's' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            date: new Date().toISOString(),
            topic,
            duration,
            guidance,
            mode: mode || 'guided',     // 'guided' | 'bells' | 'talk' | 'path' | 'saved' | 'offline'
            pathStage: pathStage || null,
            customGuidance: customGuidance || '',
            ratings: null,              // { concentration, mindfulness, effort } 1-5
            reflection: '',
            interview: [],              // post-sit interview: [{role: 'teacher'|'user', text}]
            interviewPlan: null,        // v3.15: {v, opener, alternates, angles, pith} — see Prompts.planInterview
            teacherResponse: '',
            suggestion: '',
            completed: false,
        };
    },

    saveSession(session) {
        const journal = Storage.getJournal();
        const idx = journal.sessions.findIndex(s => s.id === session.id);
        if (idx >= 0) {
            journal.sessions[idx] = session;
        } else {
            journal.sessions.push(session);
        }
        Storage.saveJournal(journal);
        return journal;
    },

    updateInsights(insights) {
        const journal = Storage.getJournal();
        journal.insights = insights || journal.insights;
        journal.insightsUpdated = new Date().toISOString();
        Storage.saveJournal(journal);
        return journal;
    },

    // Recent context for prompts: last few completed sessions with reflections.
    // excludeId: leave out the sit in progress (it is saved as completed before its
    // interview starts, and would otherwise show up as a "past" sit).
    recentContext(n = 3, { excludeId = null } = {}) {
        const journal = Storage.getJournal();
        const recent = journal.sessions
            .filter(s => s.completed && (s.reflection || s.ratings) && s.id !== excludeId)
            .slice(-n);
        return {
            insights: journal.insights,
            recentSessions: recent.map(s => ({
                date: s.date.slice(0, 10),
                topic: s.topic,
                duration: s.duration,
                ratings: s.ratings,
                reflection: s.reflection,
                interview: s.interview || [],
                suggestion: s.suggestion,
            })),
            totalSits: journal.sessions.filter(s => s.completed).length,
        };
    },

    // ----- Interview history (v3.14) -----
    // The post-sit interview must not repeat itself across days, so the prompt is
    // fed what the teacher actually asked, closed with, and suggested recently.
    // All lists are newest first and skip the sit in progress (excludeId).
    _pastSessions(excludeId) {
        return Storage.getJournal().sessions
            .filter(s => s.id !== excludeId)
            .slice()
            .reverse();
    },

    recentTeacherQuestions({ limit = 12, excludeId = null } = {}) {
        const out = [];
        for (const s of this._pastSessions(excludeId)) {
            if (out.length >= limit) break;
            const asked = (s.interview || []).filter(m => m && m.role === 'teacher' && m.text);
            for (let i = asked.length - 1; i >= 0 && out.length < limit; i--) {
                out.push({ date: String(s.date || '').slice(0, 10), text: String(asked[i].text).trim() });
            }
        }
        return out;
    },

    // Opening moves (Prompts.INTERVIEW_MOVES keys) used by recent interviews.
    recentInterviewOpeners({ limit = 6, excludeId = null } = {}) {
        return this._pastSessions(excludeId)
            .filter(s => s.interviewPlan && s.interviewPlan.opener)
            .slice(0, limit)
            .map(s => s.interviewPlan.opener);
    },

    // First-turn inquiry angles used by recent v3.15 interviews. Older plans
    // have no angles and are simply absent from the rotation history.
    recentInterviewAngles({ limit = 6, excludeId = null } = {}) {
        return this._pastSessions(excludeId)
            .filter(s => s.interviewPlan && Array.isArray(s.interviewPlan.angles) && s.interviewPlan.angles[0])
            .slice(0, limit)
            .map(s => s.interviewPlan.angles[0]);
    },

    recentTeacherClosings({ limit = 3, excludeId = null } = {}) {
        return this._pastSessions(excludeId)
            .filter(s => s.teacherResponse)
            .slice(0, limit)
            .map(s => String(s.teacherResponse).trim());
    },

    recentSuggestions({ limit = 3, excludeId = null } = {}) {
        return this._pastSessions(excludeId)
            .filter(s => s.completed && s.suggestion)
            .slice(0, limit)
            .map(s => ({ date: String(s.date || '').slice(0, 10), text: String(s.suggestion).trim() }));
    },

    _localDay(d) {
        const x = new Date(d);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    },

    completedMeditations() {
        return Storage.getJournal().sessions.filter(s => s.completed && s.mode !== 'talk');
    },

    hasMeditatedToday() {
        const today = this._localDay(new Date());
        return this.completedMeditations().some(s => this._localDay(s.date) === today);
    },

    practiceWeek(reference = new Date()) {
        const practiced = new Set(this.completedMeditations().map(s => this._localDay(s.date)));
        const anchor = new Date(reference);
        anchor.setHours(12, 0, 0, 0);
        const todayKey = this._localDay(anchor);
        const shortDay = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
        const fullDay = new Intl.DateTimeFormat(undefined, {
            weekday: 'long', month: 'long', day: 'numeric',
        });
        return Array.from({ length: 7 }, (_, index) => {
            const date = new Date(anchor);
            date.setDate(anchor.getDate() - (6 - index));
            const key = this._localDay(date);
            return {
                key,
                label: shortDay.format(date),
                fullLabel: fullDay.format(date),
                practiced: practiced.has(key),
                today: key === todayKey,
            };
        });
    },

    stats() {
        const journal = Storage.getJournal();
        const done = journal.sessions.filter(s => s.completed);
        const totalMinutes = done.reduce((a, s) => a + (s.duration || 0), 0);

        // Streak: consecutive local days ending today or yesterday.
        const days = new Set(done.filter(s => s.mode !== 'talk').map(s => this._localDay(s.date)));
        let streak = 0;
        const day = new Date();
        if (!days.has(this._localDay(day))) {
            day.setDate(day.getDate() - 1); // streak alive if practiced yesterday
        }
        while (days.has(this._localDay(day))) {
            streak++;
            day.setDate(day.getDate() - 1);
        }
        return { sits: done.length, totalMinutes, streak };
    },

    logOfflinePractice({ date, duration, topic }) {
        const parts = String(date || '').split('-').map(Number);
        if (parts.length !== 3 || parts.some(n => !Number.isInteger(n))) {
            throw new Error('Choose the date you practiced.');
        }
        const practicedAt = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
        if (practicedAt.getFullYear() !== parts[0] || practicedAt.getMonth() !== parts[1] - 1 ||
            practicedAt.getDate() !== parts[2]) {
            throw new Error('Choose a valid practice date.');
        }
        const today = new Date();
        today.setHours(12, 0, 0, 0);
        if (practicedAt > today) throw new Error('Practice dates cannot be in the future.');

        const minutes = Math.round(Number(duration));
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 90) {
            throw new Error('Enter a duration from 1 to 90 minutes.');
        }

        const session = this.newSession({
            topic: String(topic || '').trim() || 'Offline practice',
            duration: minutes,
            guidance: 'offline',
            mode: 'offline',
        });
        session.date = practicedAt.toISOString();
        session.completed = true;
        this.saveSession(session);
        return session;
    },

    // ----- Retreat Path -----
    // path = { v: 2, stage, frontier, sitsAtStage }. `frontier` is the furthest
    // waypoint unlocked; `stage` is the one currently selected for practice
    // (any waypoint up to the frontier — earlier ones can be revisited).
    // `sitsAtStage` counts sits at the frontier only; revisits never advance.
    pathState() {
        return Storage.getJournal().path;
    },

    recordPathSit() {
        const journal = Storage.getJournal();
        if (journal.path.stage === journal.path.frontier) {
            journal.path.sitsAtStage = (journal.path.sitsAtStage || 0) + 1;
            Storage.saveJournal(journal);
        }
        return journal.path;
    },

    pathReadyToAdvance() {
        const state = this.pathState();
        if (state.stage !== state.frontier) return false;
        const stage = KB.currentPathStage();
        if (!stage) return false;
        return state.sitsAtStage >= (stage.suggested_sits || 3);
    },

    advancePath() {
        const journal = Storage.getJournal();
        const maxStage = KB.path && KB.path.stages ? KB.path.stages.length : 1;
        if (journal.path.frontier < maxStage) {
            journal.path.frontier += 1;
            journal.path.stage = journal.path.frontier;
            journal.path.sitsAtStage = 0;
            Storage.saveJournal(journal);
        }
        return journal.path;
    },

    // Choose a waypoint to practice — clamped to what has been unlocked.
    selectPathStage(n) {
        const journal = Storage.getJournal();
        const target = Math.round(Number(n));
        if (!Number.isFinite(target)) return journal.path;
        journal.path.stage = Math.min(Math.max(1, target), journal.path.frontier);
        Storage.saveJournal(journal);
        return journal.path;
    },

    resetPath() {
        const journal = Storage.getJournal();
        journal.path = { v: 2, stage: 1, frontier: 1, sitsAtStage: 0 };
        Storage.saveJournal(journal);
        return journal.path;
    },
};
