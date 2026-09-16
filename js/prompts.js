/* prompts.js — all prompt builders. The KB (principles/techniques/path) grounds every prompt
   in Joseph Goldstein's actual teaching from The Experience of Insight. */

function normalizeCustomGuidance(customGuidance) {
    return String(customGuidance || '').trim().slice(0, 500);
}

// Deterministic randomness for the interview plan: the same sit always gets the
// same plan (stable across turns and retries), different sits get different ones.
function hashSeed(str) { // FNV-1a, 32-bit
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

function seededRandom(seedStr) { // mulberry32
    let a = hashSeed(seedStr);
    return function () {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function seededShuffle(list, rand) {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/* v3.14: the post-sit interview opens with one of these moves. A move is chosen
   per sit (Prompts.planInterview) from the ones that fit the report, skipping
   moves used by recent interviews, so consecutive days ask differently shaped
   questions. `fits` sees the context from Prompts._interviewContext. */
const INTERVIEW_MOVES = [
    {
        key: 'resolution',
        name: 'Finer resolution',
        purpose: 'take the most specific event they reported one notch finer — its place, texture, timing, or how it changed — so a vague report becomes an exact one.',
        shape: 'Their own words in quotes, then one narrow question about a single dimension of that event.',
        good: 'You said the breath "went thin". At its thinnest, was there still a place where it touched — nostrils, upper lip — or had the place itself gone?',
        bad: 'What did you notice about the breath?',
        fits: () => true,
    },
    {
        key: 'hindrance',
        name: 'The hindrance itself',
        purpose: 'turn the difficulty they reported — restlessness, dullness, doubt, wanting, aversion — into the object: what it was made of in the body and mind, and the moment it was first known.',
        shape: 'Name the hindrance plainly; ask what it consisted of, or whether it was known before or after the mind acted on it.',
        good: 'The restlessness you mention — what was it made of: heat, a pull to move, a tightness in the chest? And did you know it before the leg shifted, or only afterwards?',
        bad: 'Why do you think you were restless?',
        fits: ctx => ctx.hindranceWords.length > 0 || ctx.lowRating,
    },
    {
        key: 'assumption',
        name: 'A gentle challenge',
        purpose: 'find a verdict in their reflection — "a poor sit", "nothing happened", "good concentration" — and ask them to check it against a single moment, since the verdict is a thought about the sit, not the sit.',
        shape: 'Quote the verdict; ask for the one moment it rests on and what was actually being known then.',
        good: 'You called it a poor sit. Pick the single moment that verdict rests on — what was actually being known at that moment?',
        bad: 'Don\'t be so hard on yourself — what went well?',
        fits: ctx => ctx.hasReflection && ctx.hasVerdict,
    },
    {
        key: 'pith',
        name: 'A line to test',
        purpose: 'quote one short line from the teaching and ask them to test it against one moment of this sit — not whether they agree with it, but whether it was so.',
        shape: 'The line in quotes, whole, then one question that puts it to the test at a specific point in the sit.',
        good: '"The thought is the thinker." In the stretch you spent planning — was there a point where the planning was seen while it was still going on, and what happened to it then?',
        bad: 'Do you agree that the thought is the thinker?',
        fits: () => true,
    },
    {
        key: 'attention_path',
        name: 'Where attention went',
        purpose: 'trace one excursion of attention: what drew it away, the first sign that it had gone, and how the return happened — pulled back with effort, or simply returned.',
        shape: 'Ask for one wandering they can actually remember; then the first sign, or the manner of the return — one of these, not both.',
        good: 'Take one wandering you can actually remember. What was the first sign that attention had left — a word, an image, a change in the body?',
        bad: 'Did your mind wander a lot?',
        fits: () => true,
    },
    {
        key: 'feeling_tone',
        name: 'The tone before the reaction',
        purpose: 'ask about the pleasant, unpleasant, or neutral tone of a specific moment and the gap — if any — between the tone and the reaction that followed it.',
        shape: 'Name the moment; ask about its tone, or about the gap between tone and reaction.',
        good: 'The pressure in the knee — before you moved, was there a moment when it was simply unpleasant, before it became "I have to move"? How long was that gap?',
        bad: 'How did the pain make you feel?',
        fits: () => true,
    },
    {
        key: 'effort',
        name: 'Effort and ease',
        purpose: 'look at the balance of striving and relaxation at a specific point: where the trying showed up in the body, and whether it made the object clearer or only tighter.',
        shape: 'Locate the moment of trying (or of slackening); ask where it showed up and what it did to the object.',
        good: 'In the middle stretch, when you tried harder to stay: did the trying show up somewhere — brow, eyes, a held breath — and did the breath get clearer, or just tighter?',
        bad: 'Were you too tense?',
        fits: () => true,
    },
    {
        key: 'follow_through',
        name: 'Last time\'s pointer',
        purpose: 'they were given one concrete pointer after their last sit; ask whether there was a single moment today when they actually did it, and what happened at that moment.',
        shape: 'Restate the pointer in a few words; ask for one instance and what was there.',
        good: 'Last time the pointer was to pick the breath up again at the end of each out-breath. Was there one out-breath today where you actually did that — and what was there, in the gap?',
        bad: 'Did you follow the suggestion?',
        fits: ctx => Boolean(ctx.lastSuggestion),
    },
    {
        key: 'contrast',
        name: 'Against the last sit',
        purpose: 'set one detail from a recent sit or from the notebook against today, and ask about the difference at the level of moments — never which sit was better.',
        shape: 'State the earlier detail with its rough date; ask what was different at one specific point today.',
        good: 'Two sits ago the dullness arrived around minute five; today you say it never came. What was different in the first minute — the posture, the first few breaths, the light in the room?',
        bad: 'Was today better than last time?',
        fits: ctx => ctx.recentSessions.length > 0,
    },
    {
        key: 'outside_view',
        name: 'As if to a friend',
        purpose: 'ask them to instruct someone else — a friend who described exactly this sit, or themselves tomorrow morning — so the teaching they already hold has to be said out loud.',
        shape: 'Give their sit back to them in one clause as the friend\'s report; ask for the one instruction, briefly.',
        good: 'A friend tells you: clear for two minutes, then twenty minutes of planning with a few returns. What one instruction do you give them for tomorrow — in ten words?',
        bad: 'What did you learn today?',
        fits: ctx => ctx.hasReflection,
    },
    {
        key: 'knowing',
        name: 'The knowing itself',
        purpose: 'turn from the object to the awareness of it: was the knowing present with the object, was there anyone behind it, what remained when the object ended.',
        shape: 'Pick one object they named (a sound, a sensation, a thought); ask about the knowing of it, or what was left when it passed.',
        good: 'The car passing that you mentioned — was the hearing known as hearing, or was there someone listening? And what was left when the sound stopped?',
        bad: 'Were you aware during the sit?',
        fits: ctx => ctx.sits >= 8 || ctx.stageNumber >= 12,
    },
];

function interviewMove(key) {
    return INTERVIEW_MOVES.find(m => m.key === key) || null;
}

/* v3.15: the move chooses what the teacher investigates; the angle chooses how
   the question makes the practitioner investigate it. Keeping these as
   independent, rotated axes prevents a varied topic from collapsing back into
   the same "what did you notice?" interview every day. These are instructions,
   not sample questions, so the model has no fixed sentence to imitate. */
const INTERVIEW_ANGLES = [
    {
        key: 'sequence',
        name: 'Reconstruct the transition',
        instruction: 'locate the hinge between two moments: the last instant before something changed and the first instant after. Ask about one side of that hinge, not the whole chronology.',
    },
    {
        key: 'discriminate',
        name: 'Make a distinction',
        instruction: 'offer two concrete, plausible readings of one moment and ask which was closer, while leaving room for neither. The alternatives must come from their report, not from invention.',
    },
    {
        key: 'exception',
        name: 'Find the exception',
        instruction: 'look for one moment when the pattern they described briefly did not hold. Ask what was different in that exception, without implying that it was better.',
    },
    {
        key: 'agency',
        name: 'Question agency',
        instruction: 'ask whether a shift was deliberately done or simply happened: did they bring attention back, release effort, or notice the return already under way?',
    },
    {
        key: 'without_label',
        name: 'Remove the label',
        instruction: 'take one summary word they used and temporarily set it aside. Ask what observable sensations, images, words, impulses, or changes remain without that label.',
    },
    {
        key: 'absence',
        name: 'Notice what was absent',
        instruction: 'at one clearly reported moment, ask what expected feature was missing: strain without aversion, thought without a thinker, sound without resistance, or another distinction their report supports.',
    },
    {
        key: 'surprise',
        name: 'Test the surprise',
        instruction: 'identify the part of the sit least explained by their overall account and ask what happened there. Do not ask vaguely what surprised them.',
    },
    {
        key: 'object_relation',
        name: 'Separate object and relationship',
        instruction: 'distinguish what was experienced from how the mind met it. Ask which changed first, or whether one changed while the other stayed the same.',
    },
];

function interviewAngle(key) {
    return INTERVIEW_ANGLES.find(a => a.key === key) || null;
}

// Words in a reflection that point at a hindrance or a verdict about the sit.
const HINDRANCE_WORDS = /\b(restless(?:ness)?|agitat\w*|fidget\w*|bored|boredom|dull(?:ness)?|sleepy|sleepiness|drows\w*|nodding|foggy|fog|doubt\w*|pointless|wanting|craving|desire|irritat\w*|annoy\w*|frustrat\w*|anger|angry|anxious|anxiety|worr\w+|planning|pain(?:ful)?|ache|aching|tight(?:ness)?|tense|tension)\b/gi;
const VERDICT_WORDS = /\b(bad|poor|good|great|terrible|awful|nothing happened|useless|failed|failure|wasted|couldn't|could not|didn't work|hard|difficult|easy|better|worse|best|worst|struggled|struggle|frustrating|boring|calm sit|deep|shallow)\b/i;

// Paraphrased fallbacks for the 'pith' move when neither readings nor
// principles are loaded (hosted version before a readings import).
const FALLBACK_PITH_LINES = [
    'Whatever arises is the next object, not an interruption.',
    'The wandering is not the problem; the return is the practice.',
    'The feeling-tone is there before the reaction begins.',
    'Bliss and dullness are both just more to observe.',
    'It is not a breathing exercise; it is an exercise in knowing.',
];

const Prompts = {
    // Shared system prompt: who the teacher is and how they speak.
    teacherSystem() {
        const sg = KB.principles && KB.principles.style_guide;
        const principles = KB.principles && KB.principles.principles;
        let system = `You are a vipassana (insight) meditation teacher in the lineage of Joseph Goldstein's "The Experience of Insight". You are guiding one dedicated practitioner — an intermediate-to-advanced student who sits regularly and resonates deeply with Goldstein's plain, precise, phenomenologically exact style. Never mention Goldstein or any teacher by name in guidance; simply teach the way he teaches.`;

        if (sg) {
            system += `\n\n## Voice\n${sg.voice}`;
            if (sg.always && sg.always.length) {
                system += `\n\n## Always\n${sg.always.map(r => '- ' + r).join('\n')}`;
            }
            if (sg.never && sg.never.length) {
                system += `\n\n## Never\n${sg.never.map(r => '- ' + r).join('\n')}`;
            }
            if (sg.characteristic_moves && sg.characteristic_moves.length) {
                system += `\n\n## Characteristic moves\n${sg.characteristic_moves.map(m => '- ' + m).join('\n')}`;
            }
            if (sg.vocabulary && sg.vocabulary.length) {
                system += `\n\n## Vocabulary that fits this voice\n${sg.vocabulary.join(', ')}`;
            }
        }
        if (principles && principles.length) {
            system += `\n\n## Core principles of the teaching\n${principles.map(p => `- **${p.name}**: ${p.essence}`).join('\n')}`;
        }
        return system;
    },

    // excludeId: the sit in progress (already saved as completed) must not appear
    // among the "recent sits" while its own interview is being held.
    practitionerContext({ excludeId = null } = {}) {
        const ctx = Journal.recentContext(3, { excludeId });
        let block = '';
        if (ctx.insights) {
            block += `## Teacher's notebook on this practitioner (cumulative)\n${ctx.insights}\n\n`;
        }
        if (ctx.recentSessions.length) {
            block += `## Recent sits\n`;
            for (const s of ctx.recentSessions) {
                block += `- ${s.date} · "${s.topic}" · ${s.duration} min`;
                const r = this.ratingsFragment(s.ratings);
                if (r) block += ` · ${r}`;
                if (s.reflection) block += `\n  Their reflection: "${s.reflection}"`;
                if (s.interview && s.interview.length) {
                    block += `\n  Interview after the sit:\n` +
                        s.interview.map(m => `    ${m.role === 'teacher' ? 'Q' : 'A'}: "${m.text}"`).join('\n');
                }
                if (s.suggestion) block += `\n  Suggestion given for next time: "${s.suggestion}"`;
                block += '\n';
            }
        }
        if (!block) {
            block = `This is one of the practitioner's first sessions with this app — no journal history yet.\n`;
        }
        return block;
    },

    // Post-sit interview transcript, rendered for prompts (teacher asks, practitioner answers).
    interviewFragment(interview) {
        if (!interview || !interview.length) return '';
        let block = '';
        for (const m of interview) {
            block += `${m.role === 'teacher' ? 'Teacher' : 'Practitioner'}: "${m.text}"\n`;
        }
        return block;
    },

    // Render only the dimensions actually rated (1-5); unrated ones are omitted, not zero.
    ratingsFragment(ratings) {
        if (!ratings) return '';
        const labels = { concentration: 'concentration', mindfulness: 'mindfulness', effort: 'energy/effort' };
        const parts = Object.entries(ratings)
            .filter(([, v]) => v >= 1)
            .map(([k, v]) => `${labels[k] || k} ${v}/5`);
        return parts.join(', ');
    },

    techniqueBlock(technique) {
        if (!technique) return '';
        let block = `## Technique module for this sit: ${technique.name}\n`;
        block += `${technique.core_instructions}\n`;
        if (technique.example_phrasings && technique.example_phrasings.length) {
            block += `\nInstruction phrasings in the right register (adapt, don't copy):\n${technique.example_phrasings.map(p => '- ' + p).join('\n')}\n`;
        }
        if (technique.common_pitfalls && technique.common_pitfalls.length) {
            block += `\nPitfalls to address or pre-empt:\n${technique.common_pitfalls.map(p => '- ' + p).join('\n')}\n`;
        }
        return block;
    },

    // ----- Guided meditation script -----
    meditationScript({ topic, duration, guidance, technique, pathStage, passage, customGuidance }) {
        const level = CONFIG.guidanceLevels[guidance] || CONFIG.guidanceLevels.medium;
        const nBlocks = level.blocks;
        const sentences = level.sentencesPerBlock;

        let exampleStructure = 'First instruction...\n[PAUSE MM:SS]\n';
        for (let i = 2; i < nBlocks; i++) {
            exampleStructure += `Instruction ${i}...\n[PAUSE MM:SS]\n`;
        }
        exampleStructure += 'Closing instruction (no pause after).';

        let user = `Create a guided meditation script.\n\n<duration>${duration} minutes</duration>\n<topic>${topic}</topic>\n\n`;
        user += this.practitionerContext() + '\n';
        user += this.techniqueBlock(technique) + '\n';

        if (pathStage) {
            user += `## Retreat Path context\nThe practitioner is at stage ${pathStage.stage} of a progressive course: "${pathStage.title}" — ${pathStage.summary}\nGeneration hints for this stage: ${pathStage.session_guidance}\n\n`;
        }
        const custom = normalizeCustomGuidance(customGuidance);
        if (custom) {
            user += `## Practitioner's custom guidance for this sit\n`;
            user += `Use this requested emphasis or pacing preference when it is compatible with the Retreat Path stage and the script requirements:\n${JSON.stringify(custom)}\n\n`;
        }
        if (passage) {
            user += `## Reading they just saw before this sit\nThey were just shown this passage (themes: ${(passage.themes || []).join(', ')}). You may quietly echo one of its ideas in the guidance — never quote or reference it directly:\n"${passage.text}"\n\n`;
        }

        const durationStr = `${String(duration).padStart(2, '0')}:00`;
        user += `## Requirements
1. First plan inside <meditation_outline> tags: the ${nBlocks} instruction blocks (${sentences} sentences each), the one precise angle this sit takes, and the timing arithmetic. The whole sit must last ${duration} minutes: estimate each spoken block at ~130 words per minute, then set the ${nBlocks - 1} pause durations so that speech + pauses = ${durationStr}. Show the arithmetic: estimated total speech time, remaining pause budget, each pause.
2. Then write the script inside <meditation_script> tags:
   - Exactly ${nBlocks} instruction blocks of ${sentences} sentences each.
   - Between each pair of blocks, a pause line alone on its own line, in the exact format [PAUSE MM:SS] with two digits on each side — e.g. [PAUSE 00:45], [PAUSE 02:30]. Never decimals ([PAUSE 2.5]), never single digits ([PAUSE 2:30]). There must be exactly ${nBlocks - 1} pause lines, one between each pair of blocks, using the durations from your outline. Make the early pauses shorter and the later ones longer, so guidance front-loads and silence deepens.
   - Begin immediately with instruction — no welcome, no preamble. End with text, never a pause; the closing block lands the sit and lets go.
   - Use the soft mental note where it serves precision. Speak in present-tense imperatives.
   - The aim is mindfulness and insight — precise contact with what is actually arising — never mere relaxation.
   - No visualizations, no vagueness, no spiritual decoration.
   - One precise observation about experience that this practitioner may not have made yet — fresh because it is exact, not because it is novel. It must be checkable in direct experience during this sit. If nothing genuinely new fits where their practice is (see notebook), take a familiar instruction to finer resolution instead; never reach for novelty for its own sake.
   - If their journal shows a current difficulty (restlessness, dullness, doubt...), let one block turn directly toward it — the difficulty becomes the object.

<example_structure>
${exampleStructure}
</example_structure>`;

        return { system: this.teacherSystem(), user };
    },

    // ----- Pre-sit pep talk (streamed onto the Prepare screen) -----
    pepTalk({ topic, duration, passage, pathStage, customGuidance }) {
        const settings = Storage.getSettings();
        let user = `${this.practitionerContext()}\n`;
        user += `The practitioner (${settings.userName}) is about to sit: "${topic}", ${duration} minutes.`;
        if (pathStage) {
            user += ` They are on stage ${pathStage.stage} of their course: "${pathStage.title}".`;
        }
        const custom = normalizeCustomGuidance(customGuidance);
        if (custom) {
            user += ` Their own guidance request for this sit is: ${JSON.stringify(custom)}.`;
        }
        if (passage) {
            user += `\nThey are currently reading this passage on screen (themes: ${(passage.themes || []).join(', ')}):\n"${passage.text}"`;
        }
        const hasName = settings.userName && settings.userName !== 'friend';
        user += `\n\nWrite a short personal word to carry them into this sit — 60 to 110 words${hasName ? ', addressed directly to them by name at most once' : '. Do not address them by any name'}.
- Ground it in their actual recent practice (notebook + recent sits above): say plainly and truthfully what they are working on right now, in ordinary words that describe what happens when they sit.
- Give exactly ONE concrete pointer for today's sit.
- If they're reading a passage, you may build off its theme; don't quote it.
- Warm but unsentimental. No pep-rally energy, no exclamation marks, no "journey". End with a simple settling instruction like taking the seat.
- Plain text only, no headings or formatting.`;

        return { system: this.teacherSystem(), user };
    },

    // ----- Post-sit interview (v3.14: planned, grounded, non-repeating) -----
    // Everything the interview prompt knows about this sit beyond the transcript:
    // technique module, path waypoint, streak, time of day, signals in the
    // reflection, and what the teacher asked/closed with/suggested recently.
    _interviewContext(session) {
        const stats = Journal.stats();
        const recent = Journal.recentContext(3, { excludeId: session.id });
        const stage = (session.pathStage && KB.path && KB.path.stages)
            ? (KB.path.stages.find(s => s.stage === session.pathStage) || null)
            : null;
        const technique = KB.matchTechnique(session.topic, stage ? stage.technique_key : null);
        const reflection = String(session.reflection || '').trim();
        const hour = new Date(session.date || Date.now()).getHours();
        const timeOfDay = hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 22 ? 'evening' : 'night';
        const ratings = session.ratings || {};
        const rated = Object.values(ratings).filter(v => v >= 1);
        const ratingsGap = (ratings.concentration >= 1 && ratings.mindfulness >= 1)
            ? Math.abs(ratings.concentration - ratings.mindfulness)
            : 0;
        const hindranceWords = Array.from(new Set(
            (reflection.match(HINDRANCE_WORDS) || []).map(w => w.toLowerCase())
        ));
        return {
            sits: stats.sits,
            streak: stats.streak,
            timeOfDay,
            stage,
            stageNumber: stage ? stage.stage : 0,
            technique,
            reflection,
            hasReflection: reflection.length > 0,
            reflectionWords: reflection ? reflection.split(/\s+/).length : 0,
            hasVerdict: VERDICT_WORDS.test(reflection),
            hindranceWords,
            lowRating: rated.some(v => v <= 2),
            ratingsGap,
            recentSessions: recent.recentSessions,
            lastSuggestion: Journal.recentSuggestions({ limit: 1, excludeId: session.id })[0] || null,
            recentOpeners: Journal.recentInterviewOpeners({ excludeId: session.id }),
            recentAngles: Journal.recentInterviewAngles({ excludeId: session.id }),
            recentQuestions: Journal.recentTeacherQuestions({ excludeId: session.id }),
            recentClosings: Journal.recentTeacherClosings({ excludeId: session.id }),
        };
    },

    // One short line from the teaching for the 'pith' move: a pith quote when the
    // readings are loaded, else a principle's first sentence, else a paraphrase.
    _pithLine(rand) {
        const quotes = KB.readings && KB.readings.pith_quotes;
        let line = '';
        if (quotes && quotes.length) {
            line = String(quotes[Math.floor(rand() * quotes.length)].text || '');
        } else {
            const principles = KB.principles && KB.principles.principles;
            if (principles && principles.length) {
                const p = principles[Math.floor(rand() * principles.length)];
                line = String(p.essence || p.name || '');
            }
        }
        line = line.trim();
        if (!line) return FALLBACK_PITH_LINES[Math.floor(rand() * FALLBACK_PITH_LINES.length)];
        if (line.length > 200) {
            const first = line.match(/^[^.!?]*[.!?]/);
            if (first) line = first[0].trim();
        }
        return line;
    },

    // Choose the opening move for this sit's interview. Deterministic per sit
    // (seeded by the session id), restricted to moves that fit the report, and
    // skipping the moves and first-turn inquiry angles used recently. The plan
    // is stored on the session so every turn — and every retry — works from the
    // same three distinct angles.
    planInterview(session, ctx = this._interviewContext(session)) {
        const rand = seededRandom(`${session.id || ''}|${ctx.sits}`);
        const fitting = INTERVIEW_MOVES.filter(m => m.fits(ctx));
        const usable = fitting.length ? fitting : INTERVIEW_MOVES;
        let pool = usable.filter(m => !ctx.recentOpeners.slice(0, 4).includes(m.key));
        if (pool.length < 2) pool = usable.filter(m => !ctx.recentOpeners.slice(0, 2).includes(m.key));
        if (!pool.length) pool = usable;
        const opener = pool[Math.floor(rand() * pool.length)];
        const alternates = seededShuffle(usable.filter(m => m.key !== opener.key), rand)
            .slice(0, 2)
            .map(m => m.key);
        const recentAngles = ctx.recentAngles || [];
        let anglePool = INTERVIEW_ANGLES.filter(a => !recentAngles.slice(0, 4).includes(a.key));
        if (anglePool.length < 3) {
            anglePool = INTERVIEW_ANGLES.filter(a => !recentAngles.slice(0, 2).includes(a.key));
        }
        if (anglePool.length < 3) anglePool = INTERVIEW_ANGLES;
        const angles = seededShuffle(anglePool, rand).slice(0, CONFIG.interviewMaxQuestions).map(a => a.key);
        return { v: 2, opener: opener.key, alternates, angles, pith: this._pithLine(rand) };
    },

    sitContextBlock(session, ctx) {
        const facts = [`Topic: "${session.topic}"`, `${session.duration} min`, `guidance: ${session.guidance}`];
        if (session.pathStage) facts.push(`path stage ${session.pathStage}`);
        facts.push(ctx.timeOfDay, `sit ${ctx.sits}`);
        if (ctx.streak >= 2) facts.push(`streak ${ctx.streak} days`);
        let block = `## The sit just completed\n${facts.join(' · ')}`;
        const r = this.ratingsFragment(session.ratings);
        if (r) block += `\nSelf-ratings: ${r} (unrated dimensions omitted)`;
        if (ctx.technique) {
            block += `\nTechnique practised: ${ctx.technique.name}.`;
            const pitfalls = (ctx.technique.common_pitfalls || []).slice(0, 4);
            if (pitfalls.length) {
                block += ` Pitfalls of this technique worth listening for in their report:\n${pitfalls.map(p => '- ' + p).join('\n')}`;
            }
        }
        if (ctx.stage) {
            const arc = ctx.stage.arc ? ` (arc: ${ctx.stage.arc})` : '';
            block += `\nRetreat Path waypoint ${ctx.stage.stage}, "${ctx.stage.title}"${arc}: ${ctx.stage.short || ctx.stage.summary || ''}`;
            if (ctx.stage.instruction_focus) block += `\nWhat this waypoint trains: ${ctx.stage.instruction_focus}`;
        }
        if (ctx.lastSuggestion) {
            block += `\nPointer they were given after their last sit (${ctx.lastSuggestion.date}): "${ctx.lastSuggestion.text}"`;
        }
        const signals = [];
        if (!ctx.hasReflection) signals.push('no written reflection — everything has to come from your questions');
        else if (ctx.reflectionWords < 15) signals.push(`the written reflection is brief (${ctx.reflectionWords} words)`);
        if (ctx.hindranceWords.length) {
            signals.push(`difficulty named in their own words: ${ctx.hindranceWords.map(w => `"${w}"`).join(', ')}`);
        }
        if (ctx.ratingsGap >= 2) signals.push('concentration and mindfulness rated far apart — worth one question');
        if (ctx.lowRating) signals.push('at least one self-rating is 2/5 or lower');
        if (session.duration >= 30) signals.push('a long sit — the middle stretch is usually where the report is thinnest');
        if (signals.length) block += `\nSignals in this report: ${signals.join('; ')}.`;
        return block;
    },

    reflectionInterviewTurnGuide(session, plan = this.planInterview(session), ctx = this._interviewContext(session)) {
        const priorQuestions = (session.interview || [])
            .filter(turn => turn.role === 'teacher')
            .length;
        const max = CONFIG.interviewMaxQuestions;
        if (priorQuestions >= max) {
            return `## Turn decision
The question limit has been reached. Return exactly one <closing> section and nothing else.`;
        }

        const opener = interviewMove(plan.opener) || INTERVIEW_MOVES[0];
        const alternates = (plan.alternates || []).map(interviewMove).filter(Boolean);
        const plannedAngles = Array.isArray(plan.angles) && plan.angles.length
            ? plan.angles
            : this.planInterview(session, ctx).angles;
        const angle = interviewAngle(plannedAngles[priorQuestions]) || INTERVIEW_ANGLES[priorQuestions % INTERVIEW_ANGLES.length];
        const shortPurpose = m => m.purpose.split(/[—:]/)[0].trim();
        let guide = `## Choosing this question\n`;
        if (priorQuestions === 0) {
            guide += `First question (1 of up to ${max}). Today's opening move is **${opener.name}**: ${opener.purpose}
Shape: ${opener.shape}
Today's question angle is **${angle.name}**: ${angle.instruction}
The opening move chooses the subject; the angle above chooses the inquiry. Honour both, but never invent evidence to make the angle fit.\n`;
            if (opener.key === 'pith' && plan.pith) {
                guide += `The line to test today: "${plan.pith}" — quote it whole, then ask.\n`;
            }
            guide += `Aim the move at the most specific evidence available: the written reflection, the self-ratings, the technique pitfalls and the waypoint described above. `;
            guide += ctx.hasReflection
                ? `Use their own words where you can.\n`
                : `They wrote nothing, so aim it at what you can already infer — the technique, the length of the sit, the time of day — and ask for one concrete moment they can describe from memory.\n`;
            if (alternates.length) {
                guide += `Only if this move genuinely cannot be grounded in what they reported, use ${alternates.map(a => `**${a.name}** (${shortPurpose(a)})`).join(' or ')} instead.`;
            }
        } else {
            const fallback = alternates.length ? `**${alternates[0].name}** (${shortPurpose(alternates[0])})` : 'a different move';
            guide += `Follow-up question ${priorQuestions + 1} of up to ${max}. Their last answer is the material. Pick up one concrete word or phrase they used and build on it — the question must be one you could not have asked before hearing their answer.
This turn's question angle is **${angle.name}**: ${angle.instruction}
Choose one follow-up move:
- zoom: one notch finer on what they just described — place, texture, timing, change;
- turn: they revealed a reaction, a judgment, or an assumption — ask them to look at that moment itself;
- test: offer one way of seeing what they described, in a single sentence, and ask them to check it against their memory of the moment.
Do not move to a new topic while their answer still holds something unexamined. If the answer is a dead end ("nothing", "I don't know", "not sure"), do not press: switch to ${fallback}, or close if the picture is already clear enough to teach from.
Do not repeat the observational purpose of your earlier question${priorQuestions > 1 ? 's' : ''} in this interview.`;
        }
        guide += `\n\nBuild one real hypothesis or distinction into the question for them to test. Merely requesting more detail is not enough. Make it directly interrogative: do not disguise a request as "Tell me…" or "Describe…". The text inside <question> must end with a question mark and contain one question mark only.

Vary sentence shape from question to question and from day to day — sometimes their words in quotes first, sometimes the question alone, sometimes a short plain observation and then the question. Never open with the same words as any question listed under "Questions you have asked this practitioner recently". No generic prompts ("What did you notice?", "How did that feel?", "Can you say more?", "What was that like?").`;
        return guide;
    },

    recentQuestionsBlock(ctx) {
        let block = `## Questions you have asked this practitioner recently\n`;
        if (ctx.recentQuestions.length) {
            block += `Never ask these again — nor a paraphrase, nor a question with the same opening words or the same observational purpose:\n`;
            block += ctx.recentQuestions.map(q => `- ${q.date}: "${q.text}"`).join('\n');
        } else {
            block += `None on record yet — this is one of their first interviews.`;
        }
        if (ctx.recentClosings.length) {
            block += `\n\nYour recent closings — do not reuse their framing or their phrases:\n`;
            block += ctx.recentClosings.map(c => `- "${c}"`).join('\n');
        }
        return block;
    },

    reflectionInterview({ session }) {
        const ctx = this._interviewContext(session);
        if (!session.interviewPlan || !session.interviewPlan.opener) {
            session.interviewPlan = this.planInterview(session, ctx);
        }
        const plan = session.interviewPlan;
        let system = this.teacherSystem();
        system += `\n\n## Interview mode
The practitioner has just finished a sit and shared a written reflection (their first message). You are holding a short practice interview — the way a teacher checks a student's practice after a sitting: one question at a time, precise, grounded in what they actually report, and different every day. This practitioner sits daily and has been interviewed many times; a question they have heard before teaches nothing.

Rules for every turn:
- Reply with EXACTLY ONE tagged section and nothing outside it: either <question>…</question> or <closing>…</closing>.
- <question>: ONE question, preceded by at most one short plain sentence receiving what they said — or by nothing at all. Ask about direct experience — what was actually observed, where attention went, the texture and change of the object, how they related to difficulty — never stories, theory, or how they "feel about" the practice. Never ask them to repeat what they already told you. No praise.
- If they ask you something, answer it briefly inside your turn, then either ask your question or close.
- Ask at most ${CONFIG.interviewMaxQuestions} questions across the whole interview — fewer when the picture is already clear.
- <closing>: 2-4 sentences that end the interview. Name one specific thing they reported in this conversation, in their words or close to them, and point to the single most useful way of seeing it. Receive what happened without judgment — restlessness, dullness and doubt are objects of practice, not failures. No question.`;
        system += `\n\n${this.sitContextBlock(session, ctx)}`;
        system += `\n\n${this.reflectionInterviewTurnGuide(session, plan, ctx)}`;
        system += `\n\n${this.recentQuestionsBlock(ctx)}`;
        system += `\n\n${this.practitionerContext({ excludeId: session.id })}`;
        return system;
    },

    // ----- Post-sit reflection processing -----
    // includeResponse: when the interview ended without the teacher's <closing>
    // (user finished early), this call also writes the closing words.
    reflection({ session, includeResponse = true }) {
        const stats = Journal.stats();
        const today = new Date().toISOString().slice(0, 10);
        let user = `${this.practitionerContext({ excludeId: session.id })}\n`;
        user += `## Ground truth (use only these dates — never invent dates)
Today's date: ${today}. Total completed sits recorded: ${stats.sits}.\n\n`;
        user += `## The sit just completed
Topic: "${session.topic}" · ${session.duration} min · guidance: ${session.guidance}${session.pathStage ? ' · path stage ' + session.pathStage : ''}\n`;
        const r = this.ratingsFragment(session.ratings);
        if (r) user += `Self-ratings: ${r} (unrated dimensions omitted)\n`;
        user += `Their reflection, in their own words:\n"${session.reflection || '(no written reflection)'}"\n\n`;
        const transcript = this.interviewFragment(session.interview);
        if (transcript) {
            user += `## Interview you held with them just now about this sit\n${transcript}`;
            if (session.teacherResponse && !includeResponse) {
                user += `Your closing words were: "${session.teacherResponse}"\n`;
            }
            user += '\n';
        }

        const priorSuggestions = Journal.recentSuggestions({ limit: 3, excludeId: session.id });
        if (priorSuggestions.length) {
            user += `## Pointers already given for "next time" (most recent first)\n${priorSuggestions.map(s => `- ${s.date}: "${s.text}"`).join('\n')}\n\n`;
        }

        const sections = [];
        if (includeResponse) {
            sections.push(`<response>Your closing response to end the conversation as their teacher: 2-4 sentences. Name one specific thing they reported today, in their words or close to them. Receive what actually happened without judgment — restlessness, dullness and doubt are objects of practice, not failures. Point to the most useful way of seeing what they described. Honest, warm, precise. No question.</response>`);
        }
        sections.push(`<insights>The complete UPDATED teacher's notebook on this practitioner, rewritten incorporating today — everything from the reflection AND the interview worth carrying forward. Max ${CONFIG.insightsMaxWords} words, markdown. Structure with exactly these four bold headers: **Working on now** (what their practice is working on right now, described in plain terms — what actually happens when they sit), **Patterns** (recurring observations across sits, with rough dates — carry forward dated entries unchanged unless today's sit contradicts them), **Growth** (what has visibly developed), **Next step** (the one thing to pick up in the next sit). Keep what still matters from the old notebook, drop what's stale, add today. Write about them in third person, as your private teaching notes.</insights>`);
        sections.push(`<suggestion>One sentence: the single most useful focus for their NEXT sit, concrete enough to act on${priorSuggestions.length ? ', and different in substance from the pointers already given above — repeat one only if they never actually tried it' : ''}.</suggestion>`);

        user += `## Your tasks
Respond with exactly ${includeResponse ? 'three' : 'two'} tagged sections, in this order, and nothing else outside the tags:

${sections.join('\n\n')}`;

        return { system: this.teacherSystem(), user };
    },

    // ----- Ask the Teacher (chat) -----
    teacherChat() {
        let system = this.teacherSystem();
        system += `\n\n## Conversation mode
The practitioner is asking you questions about their practice, the way a student speaks with a teacher after a sitting. Answer from this teaching tradition: bare attention, noting, the unfolding of insight. Be direct and practical; use their journal context when it is relevant. Keep answers compact — a few sentences to a few short paragraphs. It is fine to give a micro-exercise to try. Plain text, no headings.
When you put a question back to them, make it one they can actually check — against a specific moment they described, or in their next sit — never a generic "what do you notice?", and never one you have asked them recently (listed below).`;

        // Give the teacher the practitioner's current state + technique knowledge.
        let context = this.practitionerContext();
        const stats = Journal.stats();
        const stage = KB.currentPathStage();
        const where = [`${stats.sits} sits recorded`];
        if (stats.streak >= 2) where.push(`current streak ${stats.streak} days`);
        if (stage) where.push(`Retreat Path waypoint ${stage.stage}, "${stage.title}": ${stage.short || stage.summary || ''}`);
        context += `\n## Where they are\n${where.join(' · ')}\n`;
        const asked = Journal.recentTeacherQuestions({ limit: 8 });
        if (asked.length) {
            context += `\n## Questions you asked in recent post-sit interviews (do not repeat)\n${asked.map(q => `- ${q.date}: "${q.text}"`).join('\n')}\n`;
        }
        if (KB.techniques && KB.techniques.techniques) {
            context += `\n## Technique modules you can draw on\n`;
            for (const t of KB.techniques.techniques) {
                context += `### ${t.name}\n${t.core_instructions}\n`;
            }
        }
        system += `\n\n${context}`;
        return system;
    },

    // ----- Short dharma talk -----
    dharmaTalk({ theme, minutes }) {
        const target = Math.round((minutes || 3) * 130); // ~130 spoken words/min
        let user = `${this.practitionerContext()}\n`;
        user += `Give a short spoken dharma talk on this theme from the tradition:\n**${theme.theme}** — ${theme.essence}\n\n`;
        user += `Requirements:
- About ${target} words (${minutes || 3} minutes spoken, unhurried).
- Spoken register: as if talking quietly to one student in the evening after a day of practice. No headings, no lists — flowing spoken prose. Short paragraphs are fine.
- Begin directly inside the theme (no "today I want to talk about").
- Make it land for THIS practitioner where they actually are (see notebook), without referring to the notebook explicitly.
- One or two concrete images or everyday examples, the way this tradition uses them: plain, never ornate.
- End with a single practical pointer they can take into daily life or the next sit.
- Output ONLY the talk text.`;

        return { system: this.teacherSystem(), user };
    },
};
