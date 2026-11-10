/* tts.js — text-to-speech. ElevenLabs (Theo Silk on Eleven v3) is the automatic
   first choice; GPT Audio 1.5 is used when it is the only key or explicitly chosen.
   ElevenLabs: POST /v1/text-to-speech/{voice_id}?output_format=mp3_44100_128
   headers: xi-api-key. Body: text, model_id, voice_settings{stability, similarity_boost,
   style, use_speaker_boost, speed}, previous_text, next_text.
   Eleven v3 rejects previous_text/next_text with a 400 and ignores speed and
   <break> tags (verified Oct 2026), so v3 gets plain text and no pacing controls.
   Older models: <break time="1.0s" /> pauses (max 3s; too many causes instability).
   OpenAI: POST /v1/chat/completions with one whole block, audio output, and a strict
   verbatim meditation-style system prompt. */

const TTS = {
    effectiveProvider() {
        const s = Storage.getSettings();
        if (s.ttsProvider === 'elevenlabs') return 'elevenlabs';
        if (s.ttsProvider === 'openai') return 'openai';
        // Keep the no-key state on OpenAI so the settings screen can show its
        // built-in voices, but prefer ElevenLabs whenever its key is set.
        return s.elevenlabsKey ? 'elevenlabs' : 'openai';
    },

    // Eleven v3 has no pace control, previous/next_text or <break> support.
    elevenIsV3() {
        return CONFIG.elevenlabs.defaultModelId.startsWith('eleven_v3');
    },

    available() {
        const s = Storage.getSettings();
        const provider = this.effectiveProvider();
        return provider === 'elevenlabs' ? !!s.elevenlabsKey : !!s.openaiKey;
    },

    splitSentences(text) {
        return text.split(/(?<=[.!?…])\s+/).map(t => t.trim()).filter(Boolean);
    },

    // The ElevenLabs voice for one sit. A rotation entry (Theo Silk or Artaius)
    // resolves at random here; callers pick once per sit so the voice never
    // changes mid-meditation.
    pickElevenVoice() {
        const id = Storage.getSettings().elevenVoiceId;
        const pool = CONFIG.elevenlabs.voiceRotations?.[id];
        return pool ? pool[Math.floor(Math.random() * pool.length)] : id;
    },

    // Render one instruction block. Both providers return one AudioBuffer per block.
    async synthesizeBlock(text, { previousText, nextText, audioContext, voiceId }) {
        if (this.effectiveProvider() === 'elevenlabs') {
            const buffer = await this._elevenLabs(text, { previousText, nextText, audioContext, voiceId });
            return [buffer];
        }
        return [await this._openai(text, audioContext)];
    },

    async _elevenLabs(text, { previousText, nextText, audioContext, voiceId }) {
        const s = Storage.getSettings();
        const body = { model_id: CONFIG.elevenlabs.defaultModelId };
        if (this.elevenIsV3()) {
            const { speed, ...voiceSettings } = CONFIG.elevenlabs.voiceSettings;
            body.text = text.trim();
            body.voice_settings = voiceSettings;
        } else {
            // Gentle pause between sentences within the block — kept sparse: ElevenLabs
            // warns too many break tags per request causes instability, so long blocks
            // (talk paragraphs) go through unmodified and natural prosody paces them.
            const sentences = this.splitSentences(text);
            body.text = sentences.length <= 4
                ? sentences.join(' <break time="1.0s" /> ')
                : text;
            body.voice_settings = Object.assign({}, CONFIG.elevenlabs.voiceSettings, {
                speed: s.elevenSpeed || CONFIG.elevenlabs.voiceSettings.speed,
            });
            if (previousText) body.previous_text = previousText;
            if (nextText) body.next_text = nextText;
        }

        const url = `${CONFIG.elevenlabs.baseUrl}/text-to-speech/${voiceId || this.pickElevenVoice()}` +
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
        const script = text.trim();
        const userMessage = 'Voice the original ZenBot meditation between the tags. Speak only the text inside the tags.\n' +
            `<meditation_script>\n${script}\n</meditation_script>`;
        const body = {
            model: CONFIG.openai.audioModel,
            modalities: ['text', 'audio'],
            audio: {
                voice: s.openaiVoice || 'onyx',
                format: CONFIG.openai.audioFormat,
            },
            messages: [
                { role: 'developer', content: CONFIG.openai.audioInstructions },
                { role: 'user', content: userMessage },
            ],
        };

        for (let attempt = 1; attempt <= CONFIG.openai.audioMaxAttempts; attempt++) {
            const resp = await fetch(CONFIG.openai.chatUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${s.openaiKey}`,
                },
                body: JSON.stringify(body),
            });
            if (!resp.ok) throw new Error(await this._openaiError(resp));

            const data = await resp.json();
            const audio = data.choices?.[0]?.message?.audio;
            if (!audio?.data || typeof audio.transcript !== 'string') {
                throw new Error('OpenAI returned no usable audio. Please try again.');
            }
            if (!this.transcriptMatches(script, audio.transcript)) {
                if (attempt < CONFIG.openai.audioMaxAttempts) continue;
                throw new Error('OpenAI changed the meditation wording repeatedly. Please try again.');
            }

            const wav = this._normalizeStreamingWav(this._base64ToArrayBuffer(audio.data));
            return audioContext.decodeAudioData(wav);
        }
        throw new Error('OpenAI could not render the meditation. Please try again.');
    },

    async _openaiError(resp) {
        let msg = `OpenAI voice error ${resp.status}`;
        try {
            const data = await resp.json();
            if (data.error?.message) msg = data.error.message;
        } catch (e) {}
        return msg;
    },

    transcriptMatches(script, transcript) {
        if (typeof transcript !== 'string') return false;
        // GPT Audio uses [pause] as a transcript annotation for real silence. It is
        // not spoken in the approved sample and is the only permitted addition.
        const withoutPauseAnnotations = transcript.replace(/\[\s*pause(?:\s+[^\]]*)?\s*\]/gi, ' ');
        return this._normalizedWords(script) === this._normalizedWords(withoutPauseAnnotations);
    },

    _normalizedWords(text) {
        return text.normalize('NFKC')
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    },

    _base64ToArrayBuffer(base64) {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes.buffer;
    },

    _normalizeStreamingWav(arrayBuffer) {
        if (arrayBuffer.byteLength < 44) return arrayBuffer;
        const view = new DataView(arrayBuffer);
        const tag = (offset) => String.fromCharCode(
            view.getUint8(offset), view.getUint8(offset + 1),
            view.getUint8(offset + 2), view.getUint8(offset + 3)
        );
        if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return arrayBuffer;

        if (view.getUint32(4, true) === 0xFFFFFFFF) {
            view.setUint32(4, arrayBuffer.byteLength - 8, true);
        }
        let offset = 12;
        while (offset + 8 <= arrayBuffer.byteLength) {
            const size = view.getUint32(offset + 4, true);
            if (tag(offset) === 'data') {
                const available = arrayBuffer.byteLength - offset - 8;
                if (size === 0xFFFFFFFF || size > available) {
                    view.setUint32(offset + 4, available, true);
                }
                break;
            }
            if (size === 0xFFFFFFFF) break;
            offset += 8 + size + (size % 2);
        }
        return arrayBuffer;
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
