/* Post-sit interview prompt tests (v3.15): the real journal.js, kb.js and
   prompts.js run over an in-memory Storage, so the two-axis interview plan,
   rotation, do-not-repeat list, and context grounding are exercised end to end. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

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
    CONFIG: { interviewMaxQuestions: 3, insightsMaxWords: 500 },
    Storage: {
        getJournal: () => JSON.parse(JSON.stringify(journal)),
        saveJournal: (j) => { journal = JSON.parse(JSON.stringify(j)); return true; },
        getSettings: () => ({ userName: 'friend' }),
        getImportedReadings: () => null,
    },
};
vm.createContext(context);
vm.runInContext(`${read('../js/journal.js')}\n${read('../js/kb.js')}\n${read('../js/prompts.js')}\n` +
    'globalThis.Journal = Journal; globalThis.KB = KB; globalThis.Prompts = Prompts; ' +
    'globalThis.INTERVIEW_MOVES = INTERVIEW_MOVES; globalThis.INTERVIEW_ANGLES = INTERVIEW_ANGLES;', context);
const { Journal, KB, Prompts, INTERVIEW_MOVES, INTERVIEW_ANGLES } = context;
const MOVE_KEYS = INTERVIEW_MOVES.map(m => m.key);
const ANGLE_KEYS = INTERVIEW_ANGLES.map(a => a.key);
// Arrays built inside the vm realm have a foreign Array.prototype, which strict
// deep equality rejects; rebuild them in this realm before comparing.
const arr = (a) => Array.from(a);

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
        pathStage: null,
        ratings: { concentration: 2, mindfulness: 4 },
        reflection: 'The breath became subtle, then impatience tightened in the chest.',
        interview: [],
        interviewPlan: null,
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

const CONTRACT = [
    /## Interview mode/,                          // smoke/iOS stubs route on this header
    /EXACTLY ONE tagged section and nothing outside it/,
    /either <question>…<\/question> or <closing>…<\/closing>/,
];

// ---------- 1. First turn, no KB, no history ----------
resetKB();
journal = emptyJournal();
{
    const session = makeSession();
    const first = Prompts.reflectionInterview({ session });
    for (const re of CONTRACT) assert.match(first, re);
    assert.match(first, /First question \(1 of up to 3\)/);
    assert.match(first, /Today's opening move is \*\*/);
    assert.match(first, /Today's question angle is \*\*/);
    assert.match(first, /Build one real hypothesis or distinction into the question/);
    assert.match(first, /must end with a question mark/);
    assert.doesNotMatch(first, /In the right register: "/,
        'fixed exemplar wording gives the model a phrase to imitate across sits');
    assert.doesNotMatch(first, /Not this: "/,
        'anti-examples should be expressed as constraints, not reusable sentences');
    assert.match(first, /## The sit just completed/);
    assert.match(first, /"Breathing vipassana" · 20 min · guidance: medium/);
    assert.match(first, /## Questions you have asked this practitioner recently\nNone on record yet/);
    assert.doesNotMatch(first, /Technique practised/, 'no technique line without the KB');
    assert.doesNotMatch(first, /Retreat Path waypoint/, 'no waypoint line without the KB');
    assert.match(first, /Self-ratings: concentration 2\/5, mindfulness 4\/5/);
    assert.match(first, /concentration and mindfulness rated far apart/);
    assert.equal(session.interviewPlan.v, 2);
    assert.ok(session.interviewPlan && MOVE_KEYS.includes(session.interviewPlan.opener),
        'the builder fixes a plan on the session');
    assert.equal(session.interviewPlan.alternates.length, 2);
    assert.ok(session.interviewPlan.alternates.every(k => MOVE_KEYS.includes(k) && k !== session.interviewPlan.opener));
    assert.equal(session.interviewPlan.angles.length, 3, 'each possible question gets a planned inquiry angle');
    assert.equal(new Set(session.interviewPlan.angles).size, 3, 'angles do not repeat within one interview');
    assert.ok(session.interviewPlan.angles.every(k => ANGLE_KEYS.includes(k)));
    assert.ok(typeof session.interviewPlan.pith === 'string' && session.interviewPlan.pith.length > 10,
        'a pith line is always available (paraphrased fallback without KB)');
    assert.equal(Prompts.reflectionInterview({ session }), first, 'same session → identical prompt across turns');
}
console.log('PASS first turn is planned, grounded in the sit, and stable across calls');

// A sit begun before v3.15 may already carry a v1 plan. Give it a stable angle
// without discarding the move that was already shown to the practitioner.
{
    const legacy = makeSession({ interviewPlan: {
        v: 1, opener: 'effort', alternates: ['resolution', 'attention_path'], pith: 'x',
    } });
    const prompt = Prompts.reflectionInterview({ session: legacy });
    assert.match(prompt, /Today's opening move is \*\*Effort and ease\*\*/);
    assert.match(prompt, /Today's question angle is \*\*/);
    assert.equal(Prompts.reflectionInterview({ session: legacy }), prompt);
}
console.log('PASS an in-progress v1 plan keeps its move and gains a stable inquiry angle');

// ---------- 2. Determinism per sit, diversity across both planning axes ----------
{
    const openers = new Set();
    const firstAngles = new Set();
    for (let i = 0; i < 40; i++) {
        const s = makeSession();
        const plan = Prompts.planInterview(s);
        const again = Prompts.planInterview({ ...s, interviewPlan: null });
        assert.equal(plan.opener, again.opener, 'the plan is a pure function of the sit');
        assert.deepEqual(plan.alternates, again.alternates);
        assert.deepEqual(plan.angles, again.angles);
        openers.add(plan.opener);
        firstAngles.add(plan.angles[0]);
    }
    assert.ok(openers.size >= 4, `different sits open with different moves (saw ${[...openers].join(', ')})`);
    assert.ok(firstAngles.size >= 6,
        `different sits use substantially different inquiry angles (saw ${[...firstAngles].join(', ')})`);
    assert.doesNotThrow(() => Prompts.planInterview(makeSession({ id: undefined })), 'id-less sessions still plan');
}
console.log('PASS two-axis plan is deterministic per sit and varies across sits');

// ---------- 3. Rotation: recent openers and inquiry angles are skipped ----------
{
    journal = emptyJournal();
    const recentOpeners = ['resolution', 'pith', 'attention_path', 'effort'];
    const recentAngles = ['sequence', 'discriminate', 'exception', 'agency'];
    recentOpeners.forEach((opener, i) => {
        journal.sessions.push(makeSession({
            date: daysAgo(recentOpeners.length - i),
            interviewPlan: { v: 2, opener, alternates: [], angles: [recentAngles[i]], pith: 'x' },
            interview: [{ role: 'teacher', text: `Older question ${i}?` }, { role: 'user', text: 'Answer.' }],
            suggestion: 'Pick the breath up at the end of each out-breath.',
        }));
    });
    const seen = new Set();
    for (let i = 0; i < 25; i++) {
        const s = makeSession({ reflection: 'Restless and sleepy — a poor sit, mostly planning.' });
        const plan = Prompts.planInterview(s);
        assert.ok(!recentOpeners.slice(0, 4).includes(plan.opener),
            `opener ${plan.opener} must not repeat the last four interviews' openers`);
        assert.ok(!recentAngles.includes(plan.angles[0]),
            `first angle ${plan.angles[0]} must not repeat the last four interviews' first angles`);
        seen.add(plan.opener);
    }
    assert.ok(seen.size >= 3, `rotation still varies among the remaining moves (saw ${[...seen].join(', ')})`);
    assert.deepEqual(arr(Journal.recentInterviewOpeners()), ['effort', 'attention_path', 'pith', 'resolution'], 'newest first');
    assert.deepEqual(arr(Journal.recentInterviewAngles()), ['agency', 'exception', 'discriminate', 'sequence'], 'newest first');
}
console.log('PASS recently used opening moves and inquiry angles are rotated out');

// ---------- 4. Do-not-repeat list and current-sit exclusion ----------
{
    journal = emptyJournal();
    journal.sessions.push(makeSession({
        date: daysAgo(2),
        reflection: 'Dull throughout.',
        interview: [
            { role: 'teacher', text: 'Where in the body did the dullness sit first?' },
            { role: 'user', text: 'Behind the eyes.' },
            { role: 'teacher', text: 'Did the eyes stay heavy when the breath got clearer?' },
            { role: 'user', text: 'No.' },
        ],
        teacherResponse: 'Dullness known is not dullness. Let it be the object.',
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

    const asked = arr(Journal.recentTeacherQuestions({ excludeId: current.id }));
    assert.deepEqual(asked.map(q => q.text), [
        'What was the first word of the planning?',
        'Did the eyes stay heavy when the breath got clearer?',
        'Where in the body did the dullness sit first?',
    ], 'newest first, current sit excluded');
    assert.deepEqual(arr(Journal.recentTeacherClosings({ excludeId: current.id })), [
        'The first word is the whole thought.',
        'Dullness known is not dullness. Let it be the object.',
    ]);
    assert.deepEqual(arr(Journal.recentSuggestions({ limit: 1, excludeId: current.id })).map(s => s.text), ['Catch the first word.']);

    const prompt = Prompts.reflectionInterview({ session: current });
    assert.match(prompt, /Never ask these again — nor a paraphrase/);
    assert.match(prompt, /- \d{4}-\d{2}-\d{2}: "What was the first word of the planning\?"/);
    assert.match(prompt, /"Where in the body did the dullness sit first\?"/);
    assert.match(prompt, /Your recent closings — do not reuse their framing/);
    assert.match(prompt, /"The first word is the whole thought\."/);
    assert.match(prompt, /Pointer they were given after their last sit \(\d{4}-\d{2}-\d{2}\): "Catch the first word\."/);
    assert.doesNotMatch(prompt, /CURRENT-SIT-QUESTION/, 'the sit in progress is not listed as a past interview');
    assert.doesNotMatch(prompt, /UNIQUE-REFLECTION-TOKEN/, 'the sit in progress is not listed under recent sits');
    assert.match(prompt, /Recent sits/);
    assert.match(prompt, /Their reflection: "Calm, then planning\."/);
    assert.match(prompt, /streak 3 days/);

    const noHistory = Prompts.teacherChat();
    assert.match(noHistory, /## Where they are\n3 sits recorded · current streak 3 days/);
    assert.match(noHistory, /Questions you asked in recent post-sit interviews \(do not repeat\)/);
    assert.match(noHistory, /never a generic "what do you notice\?"/);
}
console.log('PASS recently asked questions, closings and pointers reach the prompt; the current sit is excluded');

// ---------- 5. Grounding in technique module, path waypoint, time of day, signals ----------
{
    journal = emptyJournal();
    KB.techniques = { techniques: [
        { key: 'breath', name: 'Mindfulness of Breathing', when_to_use: ['breath'], core_instructions: 'Know the breath.',
          common_pitfalls: ['Controlling the breath instead of knowing it.', 'Switching anchors when the object fades.'] },
        { key: 'thoughts', name: 'Mindfulness of Thoughts', when_to_use: ['thinking'], core_instructions: 'Note thinking.',
          common_pitfalls: ['Following the content of the thought.', 'Treating thoughts as enemies.', 'Noting so hard the note becomes the object.', 'Analysing origins.', 'A fifth pitfall that is not shown.'] },
    ] };
    KB.path = { stages: [
        { stage: 1, arc: 'Setting Out', title: 'Arriving', short: 'Take your seat.', instruction_focus: 'Settling.', technique_key: 'breath', summary: 's1' },
        { stage: 7, arc: 'The Field of Experience', title: 'Noting the Thinking Mind', short: 'Catch each thought at its birth.',
          instruction_focus: 'Taking thoughts themselves as objects of mindfulness.', technique_key: 'thoughts', summary: 's7' },
    ] };
    const evening = new Date();
    evening.setHours(20, 30, 0, 0);
    const session = makeSession({
        topic: 'Retreat Path: Noting the Thinking Mind', pathStage: 7, duration: 35,
        date: evening.toISOString(), ratings: { concentration: 1, mindfulness: 4 },
        reflection: 'Restless and sleepy, a poor sit.',
    });
    const prompt = Prompts.reflectionInterview({ session });
    assert.match(prompt, /path stage 7 · evening · sit \d+/);
    assert.match(prompt, /Technique practised: Mindfulness of Thoughts\. Pitfalls of this technique worth listening for/);
    assert.match(prompt, /- Following the content of the thought\./);
    assert.doesNotMatch(prompt, /fifth pitfall/, 'pitfalls are capped at four');
    assert.match(prompt, /Retreat Path waypoint 7, "Noting the Thinking Mind" \(arc: The Field of Experience\): Catch each thought at its birth\./);
    assert.match(prompt, /What this waypoint trains: Taking thoughts themselves as objects of mindfulness\./);
    assert.match(prompt, /difficulty named in their own words: "restless", "sleepy"/);
    assert.match(prompt, /at least one self-rating is 2\/5 or lower/);
    assert.match(prompt, /a long sit — the middle stretch/);

    const ctx = Prompts._interviewContext(session);
    assert.equal(ctx.timeOfDay, 'evening');
    assert.equal(ctx.technique.key, 'thoughts', 'path waypoint decides the technique module');
    const move = key => INTERVIEW_MOVES.find(m => m.key === key);
    assert.equal(move('hindrance').fits(ctx), true);
    assert.equal(move('assumption').fits(ctx), true, '"a poor sit" is a verdict to challenge');
    assert.equal(move('follow_through').fits(ctx), false, 'no earlier pointer on record');
    assert.equal(move('contrast').fits(ctx), false, 'no earlier sit on record');
    assert.equal(move('knowing').fits(ctx), false, 'too early on the path for the knowing move');

    const calm = Prompts._interviewContext(makeSession({ reflection: 'Steady at the nostrils throughout.', ratings: null }));
    assert.equal(move('hindrance').fits(calm), false);
    assert.equal(move('assumption').fits(calm), false);
    assert.equal(move('outside_view').fits(calm), true);
    const blank = Prompts._interviewContext(makeSession({ reflection: '', ratings: null }));
    assert.equal(move('outside_view').fits(blank), false, 'nothing to hand back to a friend yet');
    const blankPrompt = Prompts.reflectionInterview({ session: makeSession({ reflection: '', ratings: null }) });
    assert.match(blankPrompt, /no written reflection — everything has to come from your questions/);
    assert.match(blankPrompt, /They wrote nothing, so aim it at what you can already infer/);
    assert.equal(move('knowing').fits(Prompts._interviewContext(makeSession({ pathStage: 7 }))), false);
    KB.path.stages.push({ stage: 12, arc: 'x', title: 'Later', short: 'l', technique_key: 'breath' });
    assert.equal(move('knowing').fits(Prompts._interviewContext(makeSession({ pathStage: 12 }))), true);
}
console.log('PASS questions are grounded in the technique module, path waypoint, time of day and report signals');

// ---------- 6. Pith line sourcing ----------
{
    resetKB();
    const fallback = Prompts._pithLine(() => 0);
    assert.equal(fallback, 'Whatever arises is the next object, not an interruption.');
    KB.principles = { principles: [{ name: 'Bare attention', essence: 'Observe what is actually happening, exactly as it is. ' + 'More words. '.repeat(40) }], style_guide: null };
    assert.equal(Prompts._pithLine(() => 0), 'Observe what is actually happening, exactly as it is.', 'long essences shrink to their first sentence');
    KB.readings = { passages: [], pith_quotes: [{ id: 'q1', text: 'Quote text here.' }] };
    assert.equal(Prompts._pithLine(() => 0), 'Quote text here.', 'pith quotes win when the readings are loaded');
    resetKB();
    const session = makeSession({ interviewPlan: {
        v: 2, opener: 'pith', alternates: ['effort', 'feeling_tone'],
        angles: ['surprise', 'sequence', 'agency'], pith: 'Test line.',
    } });
    const prompt = Prompts.reflectionInterview({ session });
    assert.match(prompt, /Today's opening move is \*\*A line to test\*\*/);
    assert.match(prompt, /The line to test today: "Test line\." — quote it whole, then ask\./);
    assert.match(prompt, /use \*\*Effort and ease\*\* \(look at the balance of striving and relaxation at a specific point\) or \*\*The tone before the reaction\*\*/);
}
console.log('PASS the pith move quotes a line from readings, principles, or the paraphrased fallback');

// ---------- 7. Follow-up turns react to the answer; the limit closes ----------
{
    resetKB();
    journal = emptyJournal();
    const base = makeSession({ interviewPlan: {
        v: 2, opener: 'resolution', alternates: ['attention_path', 'effort'],
        angles: ['discriminate', 'sequence', 'exception'], pith: 'x',
    } });
    const first = Prompts.reflectionInterview({ session: base });
    assert.match(first, /Today's question angle is \*\*Make a distinction\*\*/);
    const followUp = Prompts.reflectionInterview({ session: { ...base, interview: [
        { role: 'teacher', text: 'When the breath became subtle, what happened to the boundary of the body?' },
        { role: 'user', text: 'The face disappeared, but pressure at the nostrils stayed.' },
    ] } });
    assert.match(followUp, /Follow-up question 2 of up to 3/);
    assert.match(followUp, /This turn's question angle is \*\*Reconstruct the transition\*\*/);
    assert.match(followUp, /Pick up one concrete word or phrase they used and build on it/);
    assert.match(followUp, /- zoom: /);
    assert.match(followUp, /- turn: /);
    assert.match(followUp, /- test: /);
    assert.match(followUp, /If the answer is a dead end .*switch to \*\*Where attention went\*\*/);
    assert.match(followUp, /Do not repeat the observational purpose of your earlier question in this interview/);
    assert.doesNotMatch(followUp, /Today's opening move/);
    assert.notEqual(first, followUp);
    const third = Prompts.reflectionInterview({ session: { ...base, interview: [
        { role: 'teacher', text: 'Q1?' }, { role: 'user', text: 'A1.' },
        { role: 'teacher', text: 'Q2?' }, { role: 'user', text: 'A2.' },
    ] } });
    assert.match(third, /Follow-up question 3 of up to 3/);
    assert.match(third, /This turn's question angle is \*\*Find the exception\*\*/);
    assert.match(third, /your earlier questions in this interview/);
    const finalTurn = Prompts.reflectionInterview({ session: { ...base, interview: [
        { role: 'teacher', text: 'Q1?' }, { role: 'user', text: 'A1.' },
        { role: 'teacher', text: 'Q2?' }, { role: 'user', text: 'A2.' },
        { role: 'teacher', text: 'Q3?' }, { role: 'user', text: 'A3.' },
    ] } });
    assert.match(finalTurn, /The question limit has been reached/);
    assert.match(finalTurn, /Return exactly one <closing>/);
    for (const prompt of [first, followUp, third, finalTurn]) {
        for (const re of CONTRACT) assert.match(prompt, re);
        assert.match(prompt, /Name one specific thing they reported in this conversation/);
    }
    for (const prompt of [first, followUp, third]) {
        assert.match(prompt, /No generic prompts \("What did you notice\?"/);
        assert.match(prompt, /Never open with the same words as any question listed under/);
    }
    assert.doesNotMatch(finalTurn, /Sentence shape/, 'the closing turn gets no question-shape guidance');
}
console.log('PASS follow-ups build on the answer, the third question is the last, then the interview closes');

// ---------- 8. Wrap-up call: earlier pointers are listed so the suggestion moves on ----------
{
    journal = emptyJournal();
    journal.sessions.push(makeSession({ date: daysAgo(2), suggestion: 'Note heaviness the moment it arrives.' }));
    journal.sessions.push(makeSession({ date: daysAgo(1), suggestion: 'Catch the first word.' }));
    const current = makeSession({ reflection: 'UNIQUE-WRAPUP-TOKEN calm.', interview: [{ role: 'teacher', text: 'Q?' }, { role: 'user', text: 'A.' }] });
    journal.sessions.push(JSON.parse(JSON.stringify(current)));
    const { user } = Prompts.reflection({ session: current, includeResponse: true });
    assert.match(user, /## Pointers already given for "next time" \(most recent first\)\n- \d{4}-\d{2}-\d{2}: "Catch the first word\."\n- \d{4}-\d{2}-\d{2}: "Note heaviness the moment it arrives\."/);
    assert.match(user, /different in substance from the pointers already given above/);
    assert.match(user, /<response>.*Name one specific thing they reported today/);
    assert.equal((user.match(/UNIQUE-WRAPUP-TOKEN/g) || []).length, 1, 'the sit in progress appears once, not again under recent sits');
    journal = emptyJournal();
    const fresh = Prompts.reflection({ session: makeSession(), includeResponse: false }).user;
    assert.doesNotMatch(fresh, /Pointers already given/);
    assert.doesNotMatch(fresh, /different in substance/);
    assert.match(fresh, /exactly two tagged sections/);
}
console.log('PASS wrap-up lists earlier pointers and asks for a new one');

// ---------- 9. Teacher chat without KB or history ----------
{
    resetKB();
    journal = emptyJournal();
    const chat = Prompts.teacherChat();
    assert.match(chat, /## Conversation mode/);
    assert.match(chat, /## Where they are\n0 sits recorded\n/);
    assert.doesNotMatch(chat, /Questions you asked in recent post-sit interviews/);
    assert.doesNotMatch(chat, /Retreat Path waypoint/);
    KB.path = { stages: [{ stage: 1, arc: 'Setting Out', title: 'Arriving', short: 'Take your seat.', technique_key: 'breath' }] };
    assert.match(Prompts.teacherChat(), /Retreat Path waypoint 1, "Arriving": Take your seat\./);
}
console.log('PASS teacher chat carries the practitioner\'s place on the path and works without the KB');

console.log('PASS reflection interview prompt is planned, grounded, non-repeating, and answer-driven');
