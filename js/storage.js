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
            elevenVoiceName: 'Brian (deep, resonant, comforting)',
            elevenSpeed: CONFIG.elevenlabs.voiceSettings.speed,
            openaiVoice: 'onyx',
            userName: 'Duncan',
            pathEnabled: true,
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
        return settings;
    },

    saveSettings(patch) {
        const settings = Object.assign(this.getSettings(), patch);
        this._set(CONFIG.settingsKey, settings);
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
        if (!Array.isArray(journal.shownReadings)) journal.shownReadings = [];
        if (!Array.isArray(journal.shownTalkThemes)) journal.shownTalkThemes = [];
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
