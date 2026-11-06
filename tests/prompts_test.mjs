/* Prompt builder tests (v3.19): the real config.js, journal.js, kb.js and prompts.js
   run over an in-memory Storage. The prompts state purpose, audience, rough length
   and the format the app parses; these tests pin that contract and the context each
   prompt carries, not the wording around it. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));

function emptyJournal() {
    return {
        sessions: [],
        insights: '',
        insightsUpdated: null,
        path: { v: 2, stage: 1, frontier: 1, sitsAtStage: 0 },
        shownReadings: [],
        shownTalkThemes: [],
    };
}

let journal = emptyJournal();
const context = {
    console,
    Storage: {
        getJournal: () => JSON.parse(JSON.stringify(journal)),
        saveJournal: (j) => { journal = JSON.parse(JSON.stringify(j)); return true; },
        getSettings: () => ({ userName: 'Duncan' }),
        getImportedReadings: () => null,
    },
};
vm.createContext(context);
vm.runInContext(`${read('../js/config.js')}\n${read('../js/journal.js')}\n${read('../js/kb.js')}\n${read('../js/prompts.js')}\n` +
    'globalThis.CONFIG = CONFIG; globalThis.Journal = Journal; globalThis.KB = KB; globalThis.Prompts = Prompts;', context);
const { CONFIG, Journal, KB, Prompts } = context;

let counter = 0;
function makeSession(overrides = {}) {
    counter += 1;
    return {
        id: `s${counter}_test`,
        date: new Date().toISOString(),
        topic: 'Breathing vipassana',
        duration: 20,
        guidance: 'medium',
        mode: 'guided',
        walking: null,
        pathStage: null,
        ratings: { concentration: 2, mindfulness: 4 },
        reflection: 'The breath became subtle, then impatience tightened in the chest.',
        interview: [],
        teacherResponse: '',
        suggestion: '',
        completed: true,
        ...overrides,
    };
}

function daysAgo(n, hour = 8) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
}

function resetKB() {
    KB.principles = null;
    KB.techniques = null;
    KB.path = null;
    KB.readings = null;
}

function loadKB() {
    KB.principles = readJson('../kb/principles.json');
    KB.techniques = readJson('../kb/techniques.json');
    KB.path = readJson('../kb/path.json');
}

// ---------- 1. Shared teacher prompt: purpose first, the teaching as reference ----------
resetKB();
{
    const bare = Prompts.teacherSystem();
    assert.match(bare, /help them deepen their practice and understand it/);
    assert.match(bare, /guidance a good teacher offers beyond what they ask for/);
    assert.doesNotMatch(bare, /## The voice/, 'no KB, no voice section');
    loadKB();
    const full = Prompts.teacherSystem();
    assert.match(full, /## The voice\n/);
    assert.match(full, /## The teaching you draw on\n- \*\*Bare attention\*\*/);
    assert.doesNotMatch(full, /## Always|## Never|## Characteristic moves/, 'no rule lists');
}
console.log('PASS the shared teacher prompt states the purpose and carries the teaching as reference');

// ---------- 2. Interview: aim, rough length, tag contract, grounded context ----------
{
    resetKB();
    journal = emptyJournal();
    journal.sessions.push(makeSession({
        date: daysAgo(2),
        reflection: 'Dull throughout.',
        interview: [
            { role: 'teacher', text: 'Where in the body did the dullness sit first?' },
            { role: 'user', text: 'Behind the eyes.' },
        ],
        teacherResponse: 'Dullness known is not dullness.',
        suggestion: 'Note heaviness the moment it arrives.',
    }));
    journal.sessions.push(makeSession({
        date: daysAgo(1),
        reflection: 'Calm, then planning.',
        interview: [{ role: 'teacher', text: 'What was the first word of the planning?' }, { role: 'user', text: 'Tomorrow.' }],
        teacherResponse: 'The first word is the whole thought.',
        suggestion: 'Catch the first word.',
    }));
    const current = makeSession({
        reflection: 'UNIQUE-REFLECTION-TOKEN today the knee ached.',
        interview: [{ role: 'teacher', text: 'CURRENT-SIT-QUESTION about the knee?' }, { role: 'user', text: 'Sharp.' }],
    });
    journal.sessions.push(JSON.parse(JSON.stringify(current)));

    const prompt = Prompts.reflectionInterview({ session: current });
    assert.match(prompt, /## Interview mode/, 'iOS and smoke stubs route on this header');
    assert.match(prompt, /each reply is exactly one tagged section and nothing outside it/);
    assert.match(prompt, /<question>…<\/question>/);
    assert.match(prompt, /<closing>…<\/closing>/);
    assert.match(prompt, /usually two or three questions from you/);
    assert.match(prompt, /You can ask at most 3\./);
    assert.match(prompt, /They have just finished a sit/);
    assert.match(prompt, /## The sit just completed\nTopic: "Breathing vipassana" · 20 min · guidance: medium · (morning|afternoon|evening|night) · sit 3/);
    assert.match(prompt, /Self-ratings: concentration 2\/5, mindfulness 4\/5/);
    assert.match(prompt, /Pointer they were given after their last sit \(\d{4}-\d{2}-\d{2}\): "Catch the first word\."/);
    assert.match(prompt, /They have heard these already:\n- \d{4}-\d{2}-\d{2}: "What was the first word of the planning\?"/);
    assert.match(prompt, /"Where in the body did the dullness sit first\?"/);
    assert.match(prompt, /Your recent closings, which they have also heard:\n- "The first word is the whole thought\."/);
    assert.doesNotMatch(prompt, /CURRENT-SIT-QUESTION/, 'the sit in progress is not listed as a past interview');
    assert.doesNotMatch(prompt, /UNIQUE-REFLECTION-TOKEN/, 'the sit in progress is not listed under recent sits');
    assert.match(prompt, /streak 3 days/);
    assert.doesNotMatch(prompt, /Technique practised/, 'no technique line without the KB');
    // The system prompt does not change from turn to turn within one interview.
    const later = { ...current, interview: [...current.interview, { role: 'teacher', text: 'Q2?' }, { role: 'user', text: 'A2.' }] };
    assert.equal(Prompts.reflectionInterview({ session: later }), prompt);

    loadKB();
    const onPath = Prompts.reflectionInterview({ session: makeSession({ pathStage: 9, topic: 'Opening the Sense Doors' }) });
    assert.match(onPath, /Technique practised: [^.]+\./);
    assert.match(onPath, /Retreat Path waypoint 9, "Opening the Sense Doors" \(arc: [^)]+\): /);
}
console.log('PASS the interview prompt gives the aim, length and tag contract, grounded in this sit and recent ones');

// ---------- 3. Walking meditation ----------
{
    loadKB();
    journal = emptyJournal();
    const s = Journal.newSession({ topic: 'Walking meditation', duration: 15, guidance: 'medium', mode: 'walking', walking: 'outdoors' });
    assert.equal(s.mode, 'walking');
    assert.equal(s.walking, 'outdoors');
    assert.equal(Journal.newSession({ topic: 'x', duration: 5, guidance: 'less' }).walking, null);

    const technique = KB.matchTechnique('Walking meditation', 'intentions_walking');
    assert.equal(technique.key, 'intentions_walking');
    const script = Prompts.meditationScript({ topic: 'Walking meditation', duration: 15, guidance: 'medium',
        technique, pathStage: null, passage: null, customGuidance: '', walking: 'path' }).user;
    assert.match(script, /Create a guided meditation script\./, 'iOS stubs route on this phrase');
    assert.match(script, /A guided walking meditation of 15 minutes/);
    assert.match(script, /back and forth along a short path/);
    assert.match(script, /phone in a pocket and the screen off/);
    assert.match(script, /## Technique for this sit: Walking Meditation and Intentions/);
    const outdoors = Prompts.meditationScript({ topic: 'Walking meditation', duration: 15, guidance: 'medium',
        technique, walking: 'outdoors' }).user;
    assert.match(outdoors, /outside at an ordinary pace/);

    const pep = Prompts.pepTalk({ topic: 'Walking meditation', duration: 15, walking: 'path' }).user;
    assert.match(pep, /about to begin a walking meditation, walking back and forth/);
    const interview = Prompts.reflectionInterview({ session: makeSession({ mode: 'walking', walking: 'path', topic: 'Walking meditation' }) });
    assert.match(interview, /They have just finished a walking meditation/);
    assert.match(interview, /· walking back and forth along a short path/);
    const wrap = Prompts.reflection({ session: makeSession({ mode: 'walking', walking: 'outdoors' }), includeResponse: true }).user;
    assert.match(wrap, /· walking outside at an ordinary pace/);
}
console.log('PASS walking meditations carry where they walk through the script, pre-sit word, interview and wrap-up');

// ---------- 4. Script format contract by guidance level ----------
{
    resetKB();
    journal = emptyJournal();
    for (const [guidance, blocks] of [['less', 4], ['medium', 5], ['more', 7]]) {
        const user = Prompts.meditationScript({ topic: 'breath', duration: 9, guidance, technique: null, pathStage: null, passage: null }).user;
        assert.match(user, new RegExp(`exactly ${blocks} spoken parts`));
        assert.match(user, new RegExp(`${blocks - 1} pause lines in all`));
        assert.match(user, /\[PAUSE MM:SS\]/);
        assert.match(user, /together last 09:00/);
        assert.match(user, /A guided sit of 9 minutes/);
    }
}
console.log('PASS the script prompt pins the parsed format for each guidance level');

// ---------- 5. Wrap-up: notebook headers, pointers, dates and time of day ----------
{
    resetKB();
    journal = emptyJournal();
    journal.sessions.push(makeSession({ date: daysAgo(2), suggestion: 'Note heaviness the moment it arrives.' }));
    journal.sessions.push(makeSession({ date: daysAgo(1), suggestion: 'Catch the first word.' }));
    const current = makeSession({ reflection: 'UNIQUE-WRAPUP-TOKEN calm.', interview: [{ role: 'teacher', text: 'Q?' }, { role: 'user', text: 'A.' }] });
    journal.sessions.push(JSON.parse(JSON.stringify(current)));
    const { user } = Prompts.reflection({ session: current, includeResponse: true });
    assert.match(user, /## Your tasks/, 'iOS stubs route on this header');
    assert.match(user, /exactly three tagged sections/);
    assert.match(user, /<response>[^<]+<\/response>/);
    assert.match(user, /\*\*Working on now\*\*, \*\*Patterns\*\* \(with rough dates\), \*\*Growth\*\*, \*\*Next step\*\*/);
    assert.match(user, /Up to 500 words/);
    assert.match(user, /## Pointers already given for next time \(most recent first\)\n- \d{4}-\d{2}-\d{2}: "Catch the first word\."\n- \d{4}-\d{2}-\d{2}: "Note heaviness the moment it arrives\."/);
    assert.match(user, /different from the pointers above/);
    assert.match(user, /guidance: medium · (morning|afternoon|evening|night)\n/, 'the wrap-up knows the time of day');
    assert.match(user, /Today is \d{4}-\d{2}-\d{2}, and 3 completed sits are recorded/);
    assert.equal((user.match(/UNIQUE-WRAPUP-TOKEN/g) || []).length, 1, 'the sit in progress appears once, not again under recent sits');
    journal = emptyJournal();
    const fresh = Prompts.reflection({ session: makeSession(), includeResponse: false }).user;
    assert.doesNotMatch(fresh, /Pointers already given/);
    assert.doesNotMatch(fresh, /<response>/);
    assert.match(fresh, /exactly two tagged sections/);
}
console.log('PASS the wrap-up asks for the notebook the app parses and moves the pointer on');

// ---------- 6. Ask the Teacher ----------
{
    resetKB();
    journal = emptyJournal();
    const bare = Prompts.teacherChat();
    assert.match(bare, /## Conversation mode/);
    assert.match(bare, /## Where they are\n0 sits recorded\n/);
    assert.doesNotMatch(bare, /Questions you asked after recent sits/);
    journal.sessions.push(makeSession({ date: daysAgo(1), interview: [{ role: 'teacher', text: 'What did the knee do?' }] }));
    KB.path = { stages: [{ stage: 1, arc: 'Setting Out', title: 'Arriving', short: 'Take your seat.', technique_key: 'breath' }] };
    const chat = Prompts.teacherChat();
    assert.match(chat, /Retreat Path waypoint 1, "Arriving": Take your seat\./);
    assert.match(chat, /Questions you asked after recent sits, which they have heard\n- \d{4}-\d{2}-\d{2}: "What did the knee do\?"/);
}
console.log('PASS Ask the Teacher carries where they are and works without the KB');
