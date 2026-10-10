UI.showScreen('path');
await wait(500);
UI.toggleWaypoint(7);
await wait(400);
document.querySelector('.wp[data-stage="7"]').scrollIntoView({ block: 'center' });
