/* kb.js — loads the Goldstein knowledge base and picks readings/techniques */

const KB = {
    principles: null,   // { principles: [], style_guide: {}, evening_talk_themes: [] }
    techniques: null,   // { techniques: [] }
    path: null,         // { stages: [] }
    readings: null,     // { passages: [], pith_quotes: [] } — local file or imported

    async load() {
        const fetchJson = async (url) => {
            try {
                const res = await fetch(url, { cache: 'no-cache' });
                if (!res.ok) return null;
                return await res.json();
            } catch (e) {
                return null;
            }
        };
        const [principles, techniques, path, readings] = await Promise.all([
            fetchJson('./kb/principles.json'),
            fetchJson('./kb/techniques.json'),
            fetchJson('./kb/path.json'),
            fetchJson('./kb/readings.json'),
        ]);
        this.principles = principles;
        this.techniques = techniques;
        this.path = path;
        // readings.json is not in the public repo; fall back to an imported copy.
        this.readings = readings || Storage.getImportedReadings();
        return this;
    },

    hasReadings() {
        return !!(this.readings && this.readings.passages && this.readings.passages.length);
    },

    // Pick a reading passage: prefer ones matching the topic's themes, avoid recently shown.
    pickReading(topic) {
        if (!this.hasReadings()) return null;
        const journal = Storage.getJournal();
        const recent = new Set(journal.shownReadings.slice(-20));
        const pool = this.readings.passages;
        const fresh = pool.filter(p => !recent.has(p.id));
        const candidates = fresh.length ? fresh : pool;

        const topicWords = (topic || '').toLowerCase().split(/\W+/).filter(Boolean);
        const scored = candidates.map(p => {
            let score = Math.random(); // gentle shuffle
            const themes = (p.themes || []).map(t => t.toLowerCase());
            for (const w of topicWords) {
                if (themes.some(t => t.includes(w) || w.includes(t))) score += 2;
            }
            return { p, score };
        });
        scored.sort((a, b) => b.score - a.score);
        const chosen = scored[0].p;

        journal.shownReadings.push(chosen.id);
        if (journal.shownReadings.length > 60) {
            journal.shownReadings = journal.shownReadings.slice(-40);
        }
        Storage.saveJournal(journal);
        return chosen;
    },

    pickPithQuote() {
        if (!this.readings || !this.readings.pith_quotes || !this.readings.pith_quotes.length) return null;
        const q = this.readings.pith_quotes;
        return q[Math.floor(Math.random() * q.length)];
    },

    // Match a technique module to the requested topic.
    matchTechnique(topic, preferredKey) {
        if (!this.techniques || !this.techniques.techniques) return null;
        const list = this.techniques.techniques;
        if (preferredKey) {
            const exact = list.find(t => t.key === preferredKey);
            if (exact) return exact;
        }
        const words = (topic || '').toLowerCase().split(/\W+/).filter(w => w.length > 2);
        let best = null;
        let bestScore = 0;
        for (const t of list) {
            let score = 0;
            const haystack = [t.key, t.name, ...(t.when_to_use || [])].join(' ').toLowerCase();
            for (const w of words) {
                if (haystack.includes(w)) score += 1;
            }
            if (score > bestScore) { best = t; bestScore = score; }
        }
        // Sensible default for vague topics: breath/noting.
        if (!best) {
            best = list.find(t => t.key === 'breath') || list.find(t => t.key === 'noting') || list[0];
        }
        return best;
    },

    currentPathStage() {
        if (!this.path || !this.path.stages || !this.path.stages.length) return null;
        const journal = Storage.getJournal();
        const stageNum = Math.min(journal.path.stage, this.path.stages.length);
        return this.path.stages.find(s => s.stage === stageNum) || this.path.stages[0];
    },

    pickTalkTheme() {
        if (!this.principles || !this.principles.evening_talk_themes) return null;
        const journal = Storage.getJournal();
        const recent = new Set(journal.shownTalkThemes.slice(-6));
        const pool = this.principles.evening_talk_themes;
        const fresh = pool.filter(t => !recent.has(t.theme));
        const candidates = fresh.length ? fresh : pool;
        const chosen = candidates[Math.floor(Math.random() * candidates.length)];
        journal.shownTalkThemes.push(chosen.theme);
        if (journal.shownTalkThemes.length > 20) {
            journal.shownTalkThemes = journal.shownTalkThemes.slice(-10);
        }
        Storage.saveJournal(journal);
        return chosen;
    },
};
