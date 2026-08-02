import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/tts.js', import.meta.url), 'utf8');

let settings = {};
const context = vm.createContext({
    console,
    atob,
    Uint8Array,
    DataView,
    ArrayBuffer,
    Storage: { getSettings: () => settings },
    CONFIG: {
        openai: {
            chatUrl: 'https://api.openai.com/v1/chat/completions',
            audioModel: 'gpt-audio-1.5',
            audioFormat: 'wav',
            audioInstructions: 'EXTRA_SPACIOUS_PROMPT',
            audioMaxAttempts: 3,
        },
        elevenlabs: {
            baseUrl: 'https://api.elevenlabs.io/v1',
            defaultModelId: 'eleven_multilingual_v2',
            outputFormat: 'mp3_44100_128',
            voiceSettings: { speed: 0.85 },
        },
    },
    fetch: async () => { throw new Error('unexpected fetch'); },
});
vm.runInContext(`${source}\n;globalThis.__TTS = TTS;`, context);
const TTS = context.__TTS;

function streamingWavBase64(samples = 32) {
    const bytes = new Uint8Array(44 + samples * 2);
    const view = new DataView(bytes.buffer);
    const write = (offset, value) => {
        for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
    };
    write(0, 'RIFF');
    view.setUint32(4, 0xFFFFFFFF, true);
    write(8, 'WAVE');
    write(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 24000, true);
    view.setUint32(28, 48000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, 'data');
    view.setUint32(40, 0xFFFFFFFF, true);
    return Buffer.from(bytes).toString('base64');
}

function audioResponse(transcript) {
    return {
        ok: true,
        status: 200,
        json: async () => ({
            choices: [{ message: { audio: { data: streamingWavBase64(), transcript } } }],
        }),
    };
}

function makeAudioContext() {
    const decoded = [];
    return {
        decoded,
        decodeAudioData: async (buffer) => {
            decoded.push(buffer);
            return { kind: 'decoded-audio' };
        },
    };
}

// Auto should activate the new bundled OpenAI voice when both keys exist,
// while preserving explicit choices and ElevenLabs-only installations.
settings = { ttsProvider: 'auto', openaiKey: 'openai-test', elevenlabsKey: 'eleven-test' };
assert.equal(TTS.effectiveProvider(), 'openai');
settings = { ttsProvider: 'auto', openaiKey: '', elevenlabsKey: 'eleven-test' };
assert.equal(TTS.effectiveProvider(), 'elevenlabs');
settings = { ttsProvider: 'auto', openaiKey: '', elevenlabsKey: '' };
assert.equal(TTS.effectiveProvider(), 'openai');
settings = { ttsProvider: 'elevenlabs', openaiKey: 'openai-test', elevenlabsKey: 'eleven-test' };
assert.equal(TTS.effectiveProvider(), 'elevenlabs');

// The selected sample's transcript may contain non-spoken [pause] annotations.
// Those are allowed, but any added or omitted spoken words are not.
assert.equal(
    TTS.transcriptMatches(
        'Settle into a posture that feels both upright and at ease. Feel the simple contact of the body with the chair or cushion.',
        'Settle into a posture that feels both upright and at ease.\n[pause]\nFeel the simple contact of the body with the chair or cushion.'
    ),
    true,
);
assert.equal(TTS.transcriptMatches('Return to the breath.', 'First, return to the breath.'), false);
assert.equal(TTS.transcriptMatches("Don't force the breath.", 'Don’t force the breath.'), true);

// GPT Audio receives a whole block in one request, using the exact model, voice,
// format, modalities, and extra-spacious developer prompt selected in the listening test.
settings = {
    ttsProvider: 'openai',
    openaiKey: 'openai-test',
    elevenlabsKey: 'eleven-test',
    openaiVoice: 'onyx',
};
const script = 'Let the breath arrive on its own. Notice the quiet pause before the next breath.';
const requests = [];
context.fetch = async (url, init) => {
    requests.push({ url, init });
    return audioResponse('Let the breath arrive on its own. [pause] Notice the quiet pause before the next breath.');
};
const audioContext = makeAudioContext();
const buffers = await TTS.synthesizeBlock(script, { previousText: '', nextText: '', audioContext });
assert.equal(buffers.length, 1);
assert.equal(buffers[0].kind, 'decoded-audio');
assert.equal(requests.length, 1, 'one whole meditation block should make one request');
assert.equal(requests[0].url, context.CONFIG.openai.chatUrl);
const body = JSON.parse(requests[0].init.body);
assert.equal(body.model, 'gpt-audio-1.5');
assert.deepEqual(body.modalities, ['text', 'audio']);
assert.deepEqual(body.audio, { voice: 'onyx', format: 'wav' });
assert.deepEqual(body.messages, [
    { role: 'developer', content: 'EXTRA_SPACIOUS_PROMPT' },
    { role: 'user', content: `Voice the original ZenBot meditation between the tags. Speak only the text inside the tags.\n<meditation_script>\n${script}\n</meditation_script>` },
]);

// OpenAI currently emits streaming WAV headers with 0xFFFFFFFF size sentinels.
// The app must repair both sizes before asking Web Audio to decode the file.
const decodedView = new DataView(audioContext.decoded[0]);
assert.equal(decodedView.getUint32(4, true), audioContext.decoded[0].byteLength - 8);
assert.equal(decodedView.getUint32(40, true), audioContext.decoded[0].byteLength - 44);

// A non-verbatim generation is discarded and retried; three non-verbatim
// results fail loudly instead of silently changing the meditation.
let attempts = 0;
context.fetch = async () => {
    attempts++;
    return attempts === 1
        ? audioResponse(`Here is your meditation. ${script}`)
        : audioResponse(script);
};
await TTS.synthesizeBlock(script, { previousText: '', nextText: '', audioContext: makeAudioContext() });
assert.equal(attempts, 2);

attempts = 0;
context.fetch = async () => {
    attempts++;
    return audioResponse(`Here is your meditation. ${script}`);
};
await assert.rejects(
    TTS.synthesizeBlock(script, { previousText: '', nextText: '', audioContext: makeAudioContext() }),
    /changed the meditation wording/i,
);
assert.equal(attempts, 3);

console.log('PASS tests/tts_test.mjs');
