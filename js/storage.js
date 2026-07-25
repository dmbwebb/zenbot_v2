/* storage.js — localStorage-backed settings, keys, and journal persistence */

const Storage = {
    _get(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            console.error('Storage read failed for', key, e);
            return fallback;
        }
    },

    _set(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            console.error('Storage write failed for', key, e);
            return false;
        }
    },

    // ----- Settings (API keys, model, voice, preferences) -----
    getSettings() {
        const defaults = {
            anthropicKey: '',
            elevenlabsKey: '',
            openaiKey: '',
            model: CONFIG.defaultModel,
            ttsProvider: 'auto',            // 'auto' | 'elevenlabs' | 'openai'
            elevenVoiceId: CONFIG.elevenlabs.defaultVoiceId,
            elevenVoiceName: 'George (warm storyteller)',
            elevenSpeed: CONFIG.elevenlabs.voiceSettings.speed,
            openaiVoice: 'onyx',
            userName: 'Duncan',
            pathEnabled: true,
            pathDuration: 10,               // minutes for Retreat Path sits
            cachedVoices: [],               // fetched ElevenLabs voices [{id, name}]
        };
        // Migrate the old sessionStorage OpenAI key if present.
        const settings = Object.assign(defaults, this._get(CONFIG.settingsKey, {}));
        if (!settings.openaiKey) {
            const legacy = sessionStorage.getItem('openai_api_key');
            if (legacy) {
                settings.openaiKey = legacy;
                this._set(CONFIG.settingsKey, settings);
            }
        }
        // v3.2 migration: Brian was the shipped default until Jun 2026, so installs
        // that ever saved Settings carry his ID in the persisted blob. Move them to
        // the new default. An explicit re-pick of Brian saves the current label
        // ('Brian (deep, resonant)'), which doesn't match, so it is left alone.
        if (settings.elevenVoiceId === 'nPczCjzI2devNBz1zQrb' &&
            settings.elevenVoiceName === 'Brian (deep, resonant, comforting)') {
            settings.elevenVoiceId = CONFIG.elevenlabs.defaultVoiceId;
            settings.elevenVoiceName = 'George (warm storyteller)';
            this._set(CONFIG.settingsKey, settings);
        }
        // env.local.js (gitignored, local/iOS-bundle only) seeds keys not set in the UI.
        // Overlay at read time — never persisted, so removing the file removes the keys.
        const env = window.ZENBOT_ENV || {};
        if (!settings.anthropicKey && env.ANTHROPIC_API_KEY) settings.anthropicKey = env.ANTHROPIC_API_KEY;
        if (!settings.elevenlabsKey && env.ELEVENLABS_API_KEY) settings.elevenlabsKey = env.ELEVENLABS_API_KEY;
        if (!settings.openaiKey && env.OPENAI_API_KEY) settings.openaiKey = env.OPENAI_API_KEY;
        return settings;
    },

    saveSettings(patch) {
        const settings = Object.assign(this.getSettings(), patch);
        // Env-seeded keys stay overlay-only (see getSettings): blank them before
        // persisting, otherwise rotating/removing env.local.js silently has no effect.
        const env = window.ZENBOT_ENV || {};
        const persisted = Object.assign({}, settings);
        if (env.ANTHROPIC_API_KEY && persisted.anthropicKey === env.ANTHROPIC_API_KEY) persisted.anthropicKey = '';
        if (env.ELEVENLABS_API_KEY && persisted.elevenlabsKey === env.ELEVENLABS_API_KEY) persisted.elevenlabsKey = '';
        if (env.OPENAI_API_KEY && persisted.openaiKey === env.OPENAI_API_KEY) persisted.openaiKey = '';
        this._set(CONFIG.settingsKey, persisted);
        return settings;
    },

    // ----- Journal -----
    _journalDefaults() {
        return {
            sessions: [],          // [{id, date, topic, duration, guidance, mode, ratings, reflection, teacherResponse, suggestion, pathStage}]
            insights: '',          // cumulative teacher's notebook (markdown)
            insightsUpdated: null,
            path: { stage: 1, sitsAtStage: 0 },
            shownReadings: [],     // recently shown reading ids (most recent last)
            shownTalkThemes: [],
        };
    },

    // Always merge with defaults: imported/hand-edited journals may be missing keys,
    // and every reader assumes the full shape.
    _normalizeJournal(stored) {
        const journal = Object.assign(this._journalDefaults(), stored || {});
        if (!journal.path || typeof journal.path.stage !== 'number') {
            journal.path = { stage: 1, sitsAtStage: 0 };
        }
        if (typeof journal.path.sitsAtStage !== 'number') journal.path.sitsAtStage = 0;
        if (!Array.isArray(journal.sessions)) journal.sessions = [];
        // Drop malformed entries (null, numbers, id-less objects): a single bad
        // session bricks boot (renderHome -> stats() throws), and filtering at
        // read time also heals already-corrupt persisted journals.
        journal.sessions = journal.sessions.filter(s => s && typeof s === 'object' && typeof s.id === 'string');
        if (!Array.isArray(journal.shownReadings)) journal.shownReadings = [];
        if (!Array.isArray(journal.shownTalkThemes)) journal.shownTalkThemes = [];
        // v3.4: the notebook's first two headers were '**Current edge**' and
        // '**Working with next**'. The notebook goes into every prompt, so those
        // words came back out in the spoken guidance ('the honest edge is the
        // breath'). Rename at read time, before any prompt sees them.
        if (typeof journal.insights === 'string') {
            journal.insights = journal.insights
                .replace(/\*\*Current edge\*\*/g, '**Working on now**')
                .replace(/\*\*Working with next\*\*/g, '**Next step**');
        }
        return journal;
    },

    getJournal() {
        return this._normalizeJournal(this._get(CONFIG.journalKey, null));
    },

    saveJournal(journal) {
        return this._set(CONFIG.journalKey, journal);
    },

    exportJournal() {
        const blob = new Blob([JSON.stringify(this.getJournal(), null, 2)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        const stamp = new Date().toISOString().slice(0, 10);
        a.download = `zenbot_journal_${stamp}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
    },

    importJournal(jsonText) {
        const data = JSON.parse(jsonText);
        if (!data || !Array.isArray(data.sessions)) {
            throw new Error('Not a valid ZenBot journal file');
        }
        const normalized = this._normalizeJournal(data);
        this.saveJournal(normalized);
        return normalized.sessions.length;
    },

    // ----- Imported readings (for the hosted version, where kb/readings.json is absent) -----
    getImportedReadings() {
        return this._get(CONFIG.readingsImportKey, null);
    },

    importReadings(jsonText) {
        const data = JSON.parse(jsonText);
        if (!data || !Array.isArray(data.passages)) {
            throw new Error('Not a valid readings file');
        }
        this._set(CONFIG.readingsImportKey, data);
        return data.passages.length;
    },
};
