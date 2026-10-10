// Screenshot-tour fixture: a realistic few weeks of practice, with LLM/TTS stubbed
// so no scene ever reaches the network. Prepended to every scene by shoot.sh.
localStorage.clear();
Storage.saveSettings({
    anthropicKey: 'sk-ant-fixture', elevenlabsKey: 'el-fixture', openaiKey: '',
    userName: 'Duncan', pathEnabled: true, pathDuration: 15,
});
(() => {
    const day = (ago, hour = 7) => {
        const d = new Date();
        d.setDate(d.getDate() - ago);
        d.setHours(hour, 20, 0, 0);
        return d.toISOString();
    };
    const sits = [
        [0, 'Opening the Sense Doors', 15, 'path', { concentration: 3, mindfulness: 4, effort: 3 },
            'Sounds kept pulling me out at first: the neighbours, a scooter. Noting "hearing" helped; after ten minutes it felt lighter, almost spacious.',
            [{ role: 'teacher', text: 'When the scooter passed, what did you notice first: the sound itself, or the story about it?' },
             { role: 'user', text: 'The irritation, honestly. Then the sound.' }],
            'Good. That order is worth knowing. Tomorrow, let the irritation be noted as cleanly as the sound.',
            'Note the reaction before the object.'],
        [1, 'Breathing vipassana', 10, 'guided', { concentration: 4, mindfulness: 3, effort: 4 },
            'Settled quickly. Some sleepiness in the middle.', [], '', 'Sit upright, eyes slightly open if dullness returns.'],
        [2, 'Silent sitting', 20, 'offline', null, '', [], '', ''],
        [4, 'Opening the Sense Doors', 15, 'path', { concentration: 2, mindfulness: 3 },
            'Restless. Planning the week the whole time.', [], 'Planning is just thinking. Note it lightly and return.', ''],
        [5, 'Arriving in the Body', 10, 'saved', null, '', [], '', ''],
        [7, 'Feeling tone', 15, 'path', { concentration: 3, mindfulness: 4, effort: 3 }, 'Pleasant and unpleasant were clearer today.', [], '', ''],
        [9, 'Open awareness meditation', 15, 'guided', null, '', [], '', ''],
        [12, 'Feeling tone', 15, 'path', null, '', [], '', ''],
    ];
    const journal = Storage.getJournal();
    journal.sessions = sits.reverse().map(([ago, topic, duration, mode, ratings, reflection, interview, response, suggestion], i) => ({
        id: 'fixture' + i, date: day(ago), topic, duration, guidance: 'medium', mode,
        pathStage: mode === 'path' ? 9 : null, customGuidance: '', ratings, reflection,
        interview, interviewPlan: null, teacherResponse: response, suggestion, completed: true,
    }));
    journal.insights = [
        '**Working on now**',
        '- Noting reactions (irritation, wanting) before the sense object itself.',
        '- Shorter, lighter notes when restless; less effort, more frequency.',
        '',
        '**Patterns**',
        '- Mornings settle faster than evenings.',
        '- Planning mind is strongest on Mondays.',
        '',
        '**Recent growth**',
        'Sounds are starting to feel like events rather than interruptions.',
    ].join('\n');
    journal.path = { v: 2, stage: 9, frontier: 9, sitsAtStage: 1 };
    Storage.saveJournal(journal);
})();
LLM.stream = async ({ onDelta }) => {
    const text = 'Today, let each sound arrive and leave on its own. You do not need to follow it anywhere. Just know: hearing, hearing — and come home to the breath.';
    if (onDelta) onDelta(text);
    return text;
};
LLM.complete = async () => '<question>When the mind went to planning, how did you know it had gone?</question>';
TTS.available = () => true;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
audioManager.player.muted = true;
