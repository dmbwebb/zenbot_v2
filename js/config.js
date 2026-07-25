/* config.js — constants, defaults, model & voice registries */

const VERSION = '3.4';
const DEBUG = false;

const CONFIG = {
    // LLM providers. Anthropic preferred; OpenAI is the fallback if only an OpenAI key is set.
    models: {
        anthropic: [
            { id: 'claude-fable-5', label: 'Fable 5 (best)' },
            { id: 'claude-opus-4-8', label: 'Opus 4.8' },
            { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6 (faster)' },
        ],
        openai: [
            { id: 'gpt-5.5', label: 'GPT-5.5' },
        ],
    },
    defaultModel: 'claude-fable-5',
    // Cheaper/faster model for small calls (pep talk, reflection processing).
    quickModel: 'claude-sonnet-4-6',

    anthropic: {
        url: 'https://api.anthropic.com/v1/messages',
        version: '2023-06-01',
    },
    openai: {
        chatUrl: 'https://api.openai.com/v1/chat/completions',
        ttsUrl: 'https://api.openai.com/v1/audio/speech',
    },
    elevenlabs: {
        baseUrl: 'https://api.elevenlabs.io/v1',
        defaultVoiceId: 'JBFqnCBsd6RMkjVDRZzb', // George — warm British storyteller (Brian judged annoying in practice)
        defaultModelId: 'eleven_multilingual_v2',
        outputFormat: 'mp3_44100_128',
        voiceSettings: {
            stability: 0.65,
            similarity_boost: 0.8,
            style: 0.0,
            use_speaker_boost: true,
            speed: 0.85,
        },
        // Premade voices that suit meditation (IDs verified against GET /v1/voices, Jun 2026).
        suggestedVoices: [
            { id: 'JBFqnCBsd6RMkjVDRZzb', name: 'George (warm storyteller)' },
            { id: 'nPczCjzI2devNBz1zQrb', name: 'Brian (deep, resonant)' },
            { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel (steady)' },
            { id: 'pqHfZKP75CvOlQylNhV4', name: 'Bill (wise, mature)' },
            { id: 'pFZP5JQG7iQjIQuC4Bku', name: 'Lily (velvety)' },
        ],
    },
    openaiVoices: ['alloy', 'ash', 'coral', 'echo', 'onyx', 'nova', 'sage', 'shimmer'],

    guidanceLevels: {
        less: { blocks: 4, sentencesPerBlock: '1 or 2' },
        medium: { blocks: 5, sentencesPerBlock: '2 or 3' },
        more: { blocks: 7, sentencesPerBlock: '2 or 3' },
    },

    bellPath: './assets/meditation-bell.mp3',

    // Cap for the cumulative teacher's notebook, in words.
    insightsMaxWords: 500,

    // Max follow-up questions in the post-sit reflection interview.
    interviewMaxQuestions: 3,

    journalKey: 'zenbot_journal_v1',
    settingsKey: 'zenbot_settings_v1',
    readingsImportKey: 'zenbot_readings_import_v1',
};
