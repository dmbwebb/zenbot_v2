/* tts.js — text-to-speech. ElevenLabs primary (verified 2026-06), OpenAI fallback.
   ElevenLabs: POST /v1/text-to-speech/{voice_id}?output_format=mp3_44100_128
   headers: xi-api-key. Body: text, model_id, voice_settings{stability, similarity_boost,
   style, use_speaker_boost, speed}, previous_text, next_text.
   Pauses: <break time="1.0s" /> (max 3s; too many per request causes instability). */

const TTS = {
    effectiveProvider() {
        const s = Storage.getSettings();
        if (s.ttsProvider === 'elevenlabs') return 'elevenlabs';
        if (s.ttsProvider === 'openai') return 'openai';
        return s.elevenlabsKey ? 'elevenlabs' : 'openai';
    },

    available() {
        const s = Storage.getSettings();
        const provider = this.effectiveProvider();
        return provider === 'elevenlabs' ? !!s.elevenlabsKey : !!s.openaiKey;
    },

    splitSentences(text) {
        return text.split(/(?<=[.!?…])\s+/).map(t => t.trim()).filter(Boolean);
    },

    // Render one instruction block. Returns an array of AudioBuffers
    // (ElevenLabs: one buffer per block; OpenAI: one per sentence).
    async synthesizeBlock(text, { previousText, nextText, audioContext }) {
        if (this.effectiveProvider() === 'elevenlabs') {
            const buffer = await this._elevenLabs(text, { previousText, nextText, audioContext });
            return [buffer];
        }
        const buffers = [];
        for (const sentence of this.splitSentences(text)) {
            buffers.push(await this._openai(sentence, audioContext));
        }
        return buffers;
    },

    async _elevenLabs(text, { previousText, nextText, audioContext }) {
        const s = Storage.getSettings();
        // Gentle pause between sentences within the block — kept sparse: ElevenLabs
        // warns too many break tags per request causes instability, so long blocks
        // (talk paragraphs) go through unmodified and natural prosody paces them.
        const sentences = this.splitSentences(text);
        const spoken = sentences.length <= 4
            ? sentences.join(' <break time="1.0s" /> ')
            : text;

        const body = {
            text: spoken,
            model_id: CONFIG.elevenlabs.defaultModelId,
            voice_settings: Object.assign({}, CONFIG.elevenlabs.voiceSettings, {
                speed: s.elevenSpeed || CONFIG.elevenlabs.voiceSettings.speed,
            }),
        };
        if (previousText) body.previous_text = previousText;
        if (nextText) body.next_text = nextText;

        const url = `${CONFIG.elevenlabs.baseUrl}/text-to-speech/${s.elevenVoiceId}` +
                    `?output_format=${CONFIG.elevenlabs.outputFormat}`;
        const resp = await fetch(url, {
            method: 'POST',
            headers: {
                'xi-api-key': s.elevenlabsKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        });
        if (!resp.ok) {
            throw new Error(await this._elevenError(resp));
        }
        const arrayBuffer = await resp.arrayBuffer();
        return audioContext.decodeAudioData(arrayBuffer);
    },

    async _elevenError(resp) {
        // 401 covers BOTH bad key and exhausted quota — branch on detail.status.
        let msg = `ElevenLabs error ${resp.status}`;
        let status = '';
        try {
            const data = await resp.json();
            const detail = data.detail;
            if (typeof detail === 'string') msg = detail;
            else if (detail?.message) { msg = detail.message; status = detail.status || ''; }
        } catch (e) {}
        if (status === 'invalid_api_key') msg = 'Invalid ElevenLabs API key.';
        else if (status === 'quota_exceeded') msg = 'ElevenLabs credits exhausted for this month.';
        else if (resp.status === 422) msg = 'ElevenLabs rejected the request (check voice).';
        else if (resp.status === 429) msg = 'ElevenLabs rate limit reached — try again shortly.';
        return msg;
    },

    async _openai(text, audioContext) {
        const s = Storage.getSettings();
        const resp = await fetch(CONFIG.openai.ttsUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${s.openaiKey}`,
            },
            body: JSON.stringify({
                model: 'tts-1-hd',
                voice: s.openaiVoice || 'onyx',
                input: text.trim(),
            }),
        });
        if (!resp.ok) {
            let msg = `OpenAI TTS error ${resp.status}`;
            try {
                const data = await resp.json();
                if (data.error?.message) msg = data.error.message;
            } catch (e) {}
            throw new Error(msg);
        }
        const arrayBuffer = await resp.arrayBuffer();
        return audioContext.decodeAudioData(arrayBuffer);
    },

    // List the user's ElevenLabs voices for the picker.
    async listVoices() {
        const s = Storage.getSettings();
        if (!s.elevenlabsKey) throw new Error('Add an ElevenLabs API key first.');
        const resp = await fetch(`${CONFIG.elevenlabs.baseUrl}/voices`, {
            headers: { 'xi-api-key': s.elevenlabsKey },
        });
        if (!resp.ok) {
            throw new Error(await this._elevenError(resp));
        }
        const data = await resp.json();
        return (data.voices || []).map(v => ({ id: v.voice_id, name: v.name }));
    },
};
