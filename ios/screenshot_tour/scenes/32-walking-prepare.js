audioManager.ensureAudioContext = async () => {};
audioManager.processScript = async (s, m, c) => { audioManager.onProgress(45, 'Voicing the instructions…'); await new Promise(() => {}); };
UI.beginSession({ topic: 'Walking meditation', duration: 15, guidance: 'medium', walking: 'path' });
