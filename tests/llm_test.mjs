/* LLM client tests (v3.18): the real config.js, storage.js and llm.js run over an
   in-memory localStorage and a stubbed fetch, so the model registry, the saved-model
   migration, and the Anthropic request contract (fallbacks, effort, no sampling or
   thinking params) and stop-reason handling are checked end to end. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

const store = new Map();
const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
};
const sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };

let requests = [];
let nextEvents = [];
function sseResponse(events) {
    const body = events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
    const bytes = new TextEncoder().encode(body);
    let sent = false;
    return {
        ok: true,
        status: 200,
        body: {
            getReader: () => ({
                read: async () => (sent ? { done: true } : (sent = true, { done: false, value: bytes })),
            }),
        },
    };
}

const context = vm.createContext({
    console,
    localStorage,
    sessionStorage,
    window: {},
    TextDecoder,
    fetch: async (url, init) => {
        requests.push({ url, init, body: JSON.parse(init.body) });
        return sseResponse(nextEvents);
    },
});
vm.runInContext(`${read('../js/config.js')}\n${read('../js/storage.js')}\n${read('../js/llm.js')}\n` +
    'globalThis.CONFIG = CONFIG; globalThis.Storage = Storage; globalThis.LLM = LLM;', context);
const { CONFIG, Storage, LLM } = context;

function textTurn(text, stopReason = 'end_turn') {
    return [
        { type: 'message_start', message: { model: 'x' } },
        { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
        { type: 'content_block_stop', index: 0 },
        { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } },
        { type: 'content_block_stop', index: 1 },
        { type: 'message_delta', delta: { stop_reason: stopReason } },
        { type: 'message_stop' },
    ];
}

// Registry: current models only, and every retired ID maps onto one that exists.
const anthropicIds = CONFIG.models.anthropic.map(m => m.id);
const openaiIds = CONFIG.models.openai.map(m => m.id);
assert.deepEqual([...anthropicIds], ['claude-opus-5-5', 'claude-fable-5-1', 'claude-sonnet-5-5']);
assert.equal(CONFIG.defaultModel, 'claude-opus-5-5');
assert.equal(CONFIG.quickModel, 'claude-opus-5-5');
assert.deepEqual([...openaiIds], ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-luna']);
assert.ok(anthropicIds.includes(CONFIG.defaultModel));
assert.ok(anthropicIds.includes(CONFIG.quickModel));
for (const [oldId, newId] of Object.entries(CONFIG.modelUpgrades)) {
    assert.ok(!anthropicIds.includes(oldId) && !openaiIds.includes(oldId), `${oldId} is retired`);
    assert.ok(anthropicIds.includes(newId) || openaiIds.includes(newId), `${oldId} → ${newId} exists`);
}

// Fresh install defaults to Opus 5.5.
assert.equal(Storage.getSettings().model, 'claude-opus-5-5');

// v3.19: a saved Claude model moves to Opus 5.5 once and the move is persisted;
// a later re-pick in Settings sticks, and an OpenAI choice is left alone.
store.set(CONFIG.settingsKey, JSON.stringify({ model: 'claude-fable-5-1', anthropicKey: 'sk-test' }));
assert.equal(Storage.getSettings().model, 'claude-opus-5-5');
const moved = JSON.parse(store.get(CONFIG.settingsKey));
assert.equal(moved.model, 'claude-opus-5-5');
assert.equal(moved.opus55DefaultApplied, true);
store.set(CONFIG.settingsKey, JSON.stringify({ ...moved, model: 'claude-sonnet-5-5' }));
assert.equal(Storage.getSettings().model, 'claude-sonnet-5-5');
store.set(CONFIG.settingsKey, JSON.stringify({ model: 'gpt-6-luna', anthropicKey: 'sk-test' }));
assert.equal(Storage.getSettings().model, 'gpt-6-luna');

// After that move, a saved retired model follows its upgrade, and the upgrade is persisted.
for (const [oldId, newId] of [['claude-fable-5', 'claude-fable-5-1'], ['claude-opus-4-8', 'claude-opus-5-5'],
    ['claude-sonnet-4-6', 'claude-sonnet-5-5'], ['gpt-5.5', 'gpt-6.1-sol']]) {
    store.set(CONFIG.settingsKey, JSON.stringify({ model: oldId, anthropicKey: 'sk-test', opus55DefaultApplied: true }));
    assert.equal(Storage.getSettings().model, newId);
    assert.equal(JSON.parse(store.get(CONFIG.settingsKey)).model, newId);
}
// A current choice is left alone.
store.set(CONFIG.settingsKey, JSON.stringify({ model: 'claude-opus-5-5', anthropicKey: 'sk-test' }));
assert.equal(Storage.getSettings().model, 'claude-opus-5-5');

// Anthropic request contract for a main generation (saved model, default effort).
nextEvents = textTurn('Breathe in.');
assert.equal(await LLM.complete({ system: 'S', user: 'U', model: 'claude-opus-5-5', maxTokens: 8000 }), 'Breathe in.');
let req = requests.at(-1);
assert.equal(req.url, 'https://api.anthropic.com/v1/messages');
assert.equal(req.body.model, 'claude-opus-5-5');
assert.equal(req.body.max_tokens, 8000);
assert.equal(req.body.stream, true);
assert.equal(req.body.fallbacks, 'default');
assert.equal(req.body.system, 'S');
for (const banned of ['temperature', 'top_p', 'top_k', 'thinking', 'output_config']) {
    assert.ok(!(banned in req.body), `${banned} must not be sent`);
}
assert.equal(req.init.headers['anthropic-beta'], 'server-side-fallback-2026-07-01');
assert.equal(req.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
assert.equal(req.init.headers['x-api-key'], 'sk-test');

// Quick calls (pep talk) send the quick model at low effort, streaming deltas.
nextEvents = textTurn('Settle.');
const deltas = [];
await LLM.stream({ system: 'S', user: 'U', model: LLM.quickModel(), effort: CONFIG.quickEffort,
    maxTokens: 600, onDelta: (t) => deltas.push(t) });
req = requests.at(-1);
assert.equal(req.body.model, 'claude-opus-5-5');
assert.equal(req.body.output_config.effort, 'low');
assert.deepEqual(deltas, ['Settle.']);

// An unknown saved model falls back to the default.
nextEvents = textTurn('ok');
await LLM.complete({ user: 'U', model: 'claude-opus-4-1' });
assert.equal(requests.at(-1).body.model, 'claude-opus-5-5');

// A refusal (whole fallback chain declined) and a length cut-off both fail loudly.
nextEvents = textTurn('Partial', 'refusal');
await assert.rejects(LLM.complete({ user: 'U' }), /declined/);
nextEvents = textTurn('Partial', 'max_tokens');
await assert.rejects(LLM.complete({ user: 'U' }), /length limit/);

// A mid-stream fallback keeps the partial and continues on the fallback model.
nextEvents = [
    { type: 'message_start', message: { model: 'claude-opus-5-5' } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Rest the ' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'fallback' } },
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'attention.' } },
    { type: 'content_block_stop', index: 2 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    { type: 'message_stop' },
];
assert.equal(await LLM.complete({ user: 'U' }), 'Rest the attention.');

// OpenAI-only installs use GPT-6.1 Sol and never send Anthropic-only fields.
store.set(CONFIG.settingsKey, JSON.stringify({ model: 'gpt-5.5', openaiKey: 'sk-oa' }));
let openaiBody = null;
context.fetch = async (url, init) => {
    openaiBody = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: 'Hi' } }] }) };
};
assert.equal(await LLM.complete({ user: 'U', model: Storage.getSettings().model, effort: 'low' }), 'Hi');
assert.equal(openaiBody.model, 'gpt-6.1-sol');
assert.ok(!('output_config' in openaiBody) && !('fallbacks' in openaiBody));
assert.equal(LLM.quickModel(), 'gpt-6.1-sol');

// With both keys saved, picking a GPT model in Settings routes every call (main and
// quick) to OpenAI; Anthropic is never contacted (v3.20 fix: it used to swap in Opus).
store.set(CONFIG.settingsKey, JSON.stringify({ model: 'gpt-6-luna', anthropicKey: 'sk-test', openaiKey: 'sk-oa',
    opus55DefaultApplied: true }));
const urls = [];
context.fetch = async (url, init) => {
    urls.push(url);
    openaiBody = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: 'Hi' } }] }) };
};
assert.equal(await LLM.complete({ user: 'U', model: Storage.getSettings().model }), 'Hi');
assert.equal(openaiBody.model, 'gpt-6-luna');
assert.equal(LLM.quickModel(), 'gpt-6-luna');
await LLM.complete({ user: 'U', model: LLM.quickModel(), effort: CONFIG.quickEffort });
assert.equal(await LLM.complete({ user: 'U' }), 'Hi');
assert.ok(urls.length === 3 && urls.every(u => u === CONFIG.openai.chatUrl), `all calls go to OpenAI: ${urls}`);

// A GPT model saved without an OpenAI key still falls back to Anthropic.
store.set(CONFIG.settingsKey, JSON.stringify({ model: 'gpt-6.1-sol', anthropicKey: 'sk-test', opus55DefaultApplied: true }));
assert.deepEqual({ ...LLM.resolveModel('gpt-6.1-sol') }, { provider: 'anthropic', model: 'claude-opus-5-5' });
assert.equal(LLM.quickModel(), 'claude-opus-5-5');

console.log('PASS tests/llm_test.mjs');
