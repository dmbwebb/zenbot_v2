import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../js/prompts.js', import.meta.url), 'utf8');
const context = {
    CONFIG: { interviewMaxQuestions: 3 },
    KB: { principles: null },
    Journal: {
        recentContext() {
            return { insights: '', recentSessions: [] };
        },
    },
    Storage: { getSettings: () => ({ userName: 'friend' }) },
};
vm.createContext(context);
vm.runInContext(`${source}\nglobalThis.Prompts = Prompts;`, context);

const baseSession = {
    topic: 'Breathing vipassana',
    duration: 20,
    guidance: 'medium',
    ratings: { concentration: 2, mindfulness: 4 },
    reflection: 'The breath became subtle, then impatience tightened in the chest.',
    interview: [],
};

const firstTurn = context.Prompts.reflectionInterview({ session: baseSession });
assert.match(firstTurn, /First question \(1 of up to 3\)/);
assert.match(firstTurn, /anchor it to the most specific practice event/i);
assert.match(firstTurn, /supported by what the practitioner actually reported/i);
assert.match(firstTurn, /menu, not a checklist/i);
assert.match(firstTurn, /not synonym swaps/i);
assert.match(firstTurn, /Do not use a generic prompt such as/i);

const emptyReflection = context.Prompts.reflectionInterview({
    session: { ...baseSession, reflection: '', interview: [] },
});
assert.match(emptyReflection, /No written reflection was provided/);
assert.match(emptyReflection, /ask for one concrete moment from the sit/i);
assert.doesNotMatch(emptyReflection, /anchor it to the most specific practice event in the written reflection/i);

const followUp = context.Prompts.reflectionInterview({
    session: {
        ...baseSession,
        interview: [
            { role: 'teacher', text: 'When the breath became subtle, what happened to the boundary of the body?' },
            { role: 'user', text: 'The face disappeared, but pressure at the nostrils stayed.' },
        ],
    },
});
assert.match(followUp, /Follow-up question 2 of up to 3/);
assert.match(followUp, /begin from the practitioner's latest answer/i);
assert.match(followUp, /deepen the current thread/i);
assert.match(followUp, /different supported lens only when/i);
assert.notEqual(firstTurn, followUp, 'turn-aware guidance should vary as the interview develops');

const finalTurn = context.Prompts.reflectionInterview({
    session: {
        ...baseSession,
        interview: [
            { role: 'teacher', text: 'Question one?' },
            { role: 'user', text: 'Answer one.' },
            { role: 'teacher', text: 'Question two?' },
            { role: 'user', text: 'Answer two.' },
            { role: 'teacher', text: 'Question three?' },
            { role: 'user', text: 'Answer three.' },
        ],
    },
});
assert.match(finalTurn, /The question limit has been reached/);
assert.match(finalTurn, /Return exactly one <closing>/);

for (const prompt of [firstTurn, followUp, finalTurn]) {
    assert.match(prompt, /EXACTLY ONE tagged section and nothing outside it/);
    assert.match(prompt, /either <question>…<\/question> or <closing>…<\/closing>/);
}

console.log('PASS reflection interview prompt is turn-aware, grounded, and purposefully diverse');
