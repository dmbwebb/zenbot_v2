UI.activeSession = Journal.newSession({ topic: 'Breathing vipassana', duration: 10, guidance: 'medium', mode: 'guided' });
UI.openReflect();
document.getElementById('reflectionText').value = 'Settled fairly quickly, then a long stretch of planning. Came back maybe a dozen times.';
document.querySelectorAll('.rating-row')[0].querySelectorAll('.rating-dot')[2].click();
document.querySelectorAll('.rating-row')[1].querySelectorAll('.rating-dot')[3].click();
