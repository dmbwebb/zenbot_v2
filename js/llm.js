/* llm.js — LLM client. Anthropic (preferred, browser-direct) with OpenAI fallback.
   Anthropic notes (verified 2026-06):
   - CORS opt-in header: anthropic-dangerous-direct-browser-access: true
   - content is an ARRAY of blocks; a thinking block may precede text — filter type === "text"
   - fable-5-1 / opus-5-5 / sonnet-5-5 reject temperature/top_p and explicit thinking
     configs — never send them; they always think, and thinking counts toward max_tokens
   - stream long generations: idle connections drop on big non-streamed max_tokens
   - a safety decline is stop_reason "refusal"; `fallbacks: 'default'` retries it server-side */

const LLM = {
    provider() {
        const s = Storage.getSettings();
        if (s.anthropicKey) return 'anthropic';
        if (s.openaiKey) return 'openai';
        return null;
    },

    // Resolve a model for the active provider; fall back if the configured model
    // belongs to a provider whose key is missing.
    resolveModel(requested) {
        const provider = this.provider();
        if (!provider) throw new Error('No API key configured. Add one in Settings.');
        const ids = CONFIG.models[provider].map(m => m.id);
        if (requested && ids.includes(requested)) return { provider, model: requested };
        return { provider, model: provider === 'anthropic' ? CONFIG.defaultModel : CONFIG.models.openai[0].id };
    },

    quickModel() {
        return this.provider() === 'anthropic' ? CONFIG.quickModel : CONFIG.models.openai[0].id;
    },

    // One-shot completion. Streams under the hood for robustness; returns full text.
    async complete({ system, user, messages, model, maxTokens, effort }) {
        return this.stream({ system, user, messages, model, maxTokens, effort, onDelta: null });
    },

    // Streaming completion. onDelta(text) fires per chunk; resolves to the full text.
    // `effort` (Anthropic only) sets output_config.effort; omitted = the model's default.
    async stream({ system, user, messages, model, maxTokens, effort, onDelta }) {
        const { provider, model: resolved } = this.resolveModel(model);
        const msgs = messages || [{ role: 'user', content: user }];
        if (provider === 'anthropic') {
            return this._anthropicStream({ system, messages: msgs, model: resolved, maxTokens, effort, onDelta });
        }
        return this._openaiComplete({ system, messages: msgs, model: resolved, maxTokens, onDelta });
    },

    async _anthropicStream({ system, messages, model, maxTokens, effort, onDelta }) {
        const s = Storage.getSettings();
        const body = {
            model,
            max_tokens: maxTokens || 4096,
            messages,
            stream: true,
            fallbacks: 'default',
        };
        if (system) body.system = system;
        if (effort) body.output_config = { effort };

        const resp = await fetch(CONFIG.anthropic.url, {
            method: 'POST',
            headers: {
                'x-api-key': s.anthropicKey,
                'anthropic-version': CONFIG.anthropic.version,
                'anthropic-beta': CONFIG.anthropic.fallbackBeta,
                'content-type': 'application/json',
                'anthropic-dangerous-direct-browser-access': 'true',
            },
            body: JSON.stringify(body),
        });

        if (!resp.ok) {
            throw new Error(await this._anthropicError(resp));
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let full = '';
        let stopReason = null;
        const finish = () => {
            if (stopReason === 'max_tokens') {
                throw new Error('The response hit its length limit before finishing — try again.');
            }
            // The whole fallback chain declined; any partial text is not a usable answer.
            if (stopReason === 'refusal') {
                throw new Error('Claude declined this request — try again, or pick another model in Settings.');
            }
            return full;
        };
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const events = buf.split('\n\n');
            buf = events.pop();
            for (const e of events) {
                const dataStr = e.split('\n').filter(l => l.startsWith('data:'))
                    .map(l => l.slice(5).trim()).join('');
                if (!dataStr) continue;
                let data;
                try { data = JSON.parse(dataStr); } catch (err) { continue; }
                if (data.type === 'content_block_delta' && data.delta && data.delta.type === 'text_delta') {
                    full += data.delta.text;
                    if (onDelta) onDelta(data.delta.text);
                } else if (data.type === 'message_delta') {
                    stopReason = data.delta?.stop_reason || stopReason;
                } else if (data.type === 'error') {
                    throw new Error(data.error?.message || 'Stream error');
                } else if (data.type === 'message_stop') {
                    return finish();
                }
            }
        }
        return finish();
    },

    async _anthropicError(resp) {
        let msg = `Anthropic error ${resp.status}`;
        try {
            const data = await resp.json();
            if (data.error?.message) msg = `${data.error.type || 'error'}: ${data.error.message}`;
        } catch (e) {}
        if (resp.status === 401) msg = 'Invalid Anthropic API key.';
        if (resp.status === 429) msg = 'Anthropic rate limit hit — wait a moment and try again.';
        if (resp.status === 529) msg = 'Anthropic is overloaded — try again shortly.';
        return msg;
    },

    // OpenAI fallback (non-streaming; delivers text via onDelta once if provided).
    async _openaiComplete({ system, messages, model, maxTokens, onDelta }) {
        const s = Storage.getSettings();
        const msgs = system ? [{ role: 'system', content: system }, ...messages] : messages;
        const resp = await fetch(CONFIG.openai.chatUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${s.openaiKey}`,
            },
            body: JSON.stringify({ model, messages: msgs, max_completion_tokens: maxTokens || 4096 }),
        });
        if (!resp.ok) {
            let msg = `OpenAI error ${resp.status}`;
            try {
                const data = await resp.json();
                if (data.error?.message) msg = data.error.message;
            } catch (e) {}
            throw new Error(msg);
        }
        const data = await resp.json();
        const choice = data.choices?.[0];
        if (choice?.finish_reason === 'length') {
            throw new Error('The response hit its length limit before finishing — try again.');
        }
        const text = choice?.message?.content ?? '';
        if (onDelta && text) onDelta(text);
        return text;
    },
};
