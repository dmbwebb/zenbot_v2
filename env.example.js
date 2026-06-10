/* Copy to env.local.js (gitignored) to pre-seed API keys so you don't have to
   paste them into Settings on every device. Keys entered in Settings take
   precedence; the overlay happens at read time and is never persisted. */
window.ZENBOT_ENV = {
    // ANTHROPIC_API_KEY: 'sk-ant-...',
    // ELEVENLABS_API_KEY: '...',
    // OPENAI_API_KEY: 'sk-...',
};
