UI.activeSession = Journal.newSession({ topic: 'Breathing vipassana', duration: 10, guidance: 'medium', mode: 'guided' });
UI.openReflect();
document.getElementById('reflectionText').value = 'Settled fairly quickly, then a long stretch of planning.';
let n = 0;
LLM.complete = async ({ system }) => {
  if (system && system.includes('Interview mode')) return n++ === 0 ? '<question>How did you know the mind had gone?</question>' : '<closing>Good. That small tightness is the doorway. Stay with it tomorrow.</closing>';
  return '<response>x</response><insights></insights><suggestion>Note the tightness first.</suggestion>';
};
await UI.saveReflection();
document.getElementById('reflectChatInput').value = 'A tightness in the chest, just before.';
await UI.sendInterviewReply();
