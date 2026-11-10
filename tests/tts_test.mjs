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
            defaultModelId: 'eleven_v3',
            outputFormat: 'mp3_44100_128',
            voiceSettings: { stability: 0.5, similarity_boost: 0.8, style: 0.0, use_speaker_boost: true, speed: 0.85 },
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

// Auto prefers ElevenLabs (Theo Silk) whenever its key exists, falls back to
// OpenAI when it is the only key, and explicit choices are preserved.
settings = { ttsProvider: 'auto', openaiKey: 'openai-test', elevenlabsKey: 'eleven-test' };
assert.equal(TTS.effectiveProvider(), 'elevenlabs');
settings = { ttsProvider: 'auto', openaiKey: 'openai-test', elevenlabsKey: '' };
assert.equal(TTS.effectiveProvider(), 'openai');
settings = { ttsProvider: 'auto', openaiKey: '', elevenlabsKey: '' };
assert.equal(TTS.effectiveProvider(), 'openai');
settings = { ttsProvider: 'openai', openaiKey: 'openai-test', elevenlabsKey: 'eleven-test' };
assert.equal(TTS.effectiveProvider(), 'openai');

// Eleven v3 rejects previous_text/next_text (400) and ignores speed and <break>
// tags, so it gets plain text, no context fields, and no speed setting.
{
    const elevenRequests = [];
    context.fetch = async (url, init) => {
        elevenRequests.push({ url, init });
        return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) };
    };
    settings = { ttsProvider: 'auto', elevenlabsKey: 'eleven-test', elevenVoiceId: 'UmQN7jS1Ee8B1czsUtQh', elevenSpeed: 0.85 };
    const v3Text = 'Breathe in. Breathe out. Rest here.';
    const v3Buffers = await TTS.synthesizeBlock(` ${v3Text} `, {
        previousText: 'Sit comfortably.', nextText: 'Notice sounds.', audioContext: makeAudioContext(),
    });
    assert.equal(v3Buffers.length, 1);
    assert.equal(elevenRequests.length, 1);
    assert.equal(elevenRequests[0].url,
        'https://api.elevenlabs.io/v1/text-to-speech/UmQN7jS1Ee8B1czsUtQh?output_format=mp3_44100_128');
    assert.equal(elevenRequests[0].init.headers['xi-api-key'], 'eleven-test');
    const v3Body = JSON.parse(elevenRequests[0].init.body);
    assert.deepEqual(v3Body, {
        model_id: 'eleven_v3',
        text: v3Text,
        voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0, use_speaker_boost: true },
    });

    // Older models keep their break tags, pace and prosody context.
    context.CONFIG.elevenlabs.defaultModelId = 'eleven_multilingual_v2';
    elevenRequests.length = 0;
    await TTS.synthesizeBlock(v3Text, {
        previousText: 'Sit comfortably.', nextText: 'Notice sounds.', audioContext: makeAudioContext(),
    });
    const v2Body = JSON.parse(elevenRequests[0].init.body);
    assert.equal(v2Body.text, 'Breathe in. <break time="1.0s" /> Breathe out. <break time="1.0s" /> Rest here.');
    assert.equal(v2Body.voice_settings.speed, 0.85);
    assert.equal(v2Body.previous_text, 'Sit comfortably.');
    assert.equal(v2Body.next_text, 'Notice sounds.');
    context.CONFIG.elevenlabs.defaultModelId = 'eleven_v3';
}

// A rotation setting resolves to one of its voices; a voiceId passed by the
// caller (one pick per sit) wins over the setting for every block.
{
    const urls = [];
    context.fetch = async (url) => {
        urls.push(url);
        return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) };
    };
    context.CONFIG.elevenlabs.voiceRotations = { 'alternate:theo-artaius': ['THEO', 'ARTAIUS'] };
    settings = { ttsProvider: 'auto', elevenlabsKey: 'eleven-test', elevenVoiceId: 'alternate:theo-artaius' };
    const picks = new Set(Array.from({ length: 60 }, () => TTS.pickElevenVoice()));
    assert.deepEqual([...picks].sort(), ['ARTAIUS', 'THEO']);
    for (let i = 0; i < 5; i++) {
        await TTS.synthesizeBlock('Rest here.', { audioContext: makeAudioContext(), voiceId: 'ARTAIUS' });
    }
    assert.ok(urls.every(u => u.includes('/text-to-speech/ARTAIUS?')));
    settings = { elevenVoiceId: 'UmQN7jS1Ee8B1czsUtQh' };
    assert.equal(TTS.pickElevenVoice(), 'UmQN7jS1Ee8B1czsUtQh');
}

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
