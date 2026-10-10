audioManager.ensureAudioContext = async () => {};
audioManager.processScript = async (s, m, c) => { audioManager.onProgress(45, 'Voicing the instructions…'); await new Promise(() => {}); };
UI.beginSession({ topic: 'Opening the Sense Doors', duration: 15, guidance: 'medium', pathStage: KB.currentPathStage(), customGuidance: '' });
