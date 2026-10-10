UI.showScreen('teacher');
LLM.stream = async ({ onDelta }) => { const t = 'Restlessness is energy without a home. Rather than fighting it, make it the object: feel the buzzing, the urge to move, where it lives in the body. Note "restless, restless" lightly and often. It changes faster than you think.'; onDelta(t); return t; };
document.getElementById('chatInput').value = 'What do I do when the mind is really restless?';
await UI.sendChat();
