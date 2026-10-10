UI.activeSession = Journal.newSession({ topic: 'Breathing vipassana', duration: 10, guidance: 'medium', mode: 'guided' });
UI.openReflect();
document.getElementById('reflectionText').value = 'Settled fairly quickly, then a long stretch of planning. Came back maybe a dozen times.';
await UI.saveReflection();
document.getElementById('reflectChatInput').value = 'I noticed a tightness in the chest just before.';
UI.resizeInterviewComposer();
