/* prompts.js — all prompt builders. The KB (principles/techniques/path) grounds every prompt
   in Joseph Goldstein's actual teaching from The Experience of Insight. */

function normalizeCustomGuidance(customGuidance) {
    return String(customGuidance || '').trim().slice(0, 500);
}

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

    practitionerContext() {
        const ctx = Journal.recentContext(3);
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

    reflectionInterviewTurnGuide(session) {
        const priorQuestions = (session.interview || [])
            .filter(turn => turn.role === 'teacher')
            .length;
        if (priorQuestions >= CONFIG.interviewMaxQuestions) {
            return `## Turn decision
The question limit has been reached. Return exactly one <closing> section and nothing else.`;
        }

        const questionNumber = priorQuestions + 1;
        const hasWrittenReflection = Boolean(String(session.reflection || '').trim());
        let turnDirection;
        if (priorQuestions > 0) {
            turnDirection = `Follow-up question ${questionNumber} of up to ${CONFIG.interviewMaxQuestions}: begin from the practitioner's latest answer. Deepen the current thread when it contains an unresolved observation. Shift to a different supported lens only when that thread is clear, exhausted, or unproductive.`;
        } else if (hasWrittenReflection) {
            turnDirection = `First question (${questionNumber} of up to ${CONFIG.interviewMaxQuestions}): anchor it to the most specific practice event in the written reflection. Choose the detail whose clarification would matter most for practice.`;
        } else {
            turnDirection = `First question (${questionNumber} of up to ${CONFIG.interviewMaxQuestions}): No written reflection was provided. Ask for one concrete moment from the sit that the practitioner can describe from direct experience.`;
        }

        return `## Choosing this question
${turnDirection}

Before writing, silently identify the concrete practice evidence in the practitioner's latest message and review the observational purpose of every earlier question in the conversation. The next question must be supported by what the practitioner actually reported.

Possible inquiry lenses include the object's sensory qualities or boundaries; movements of attention; arising, passing, or changing; reactivity to pleasant or unpleasant experience; the effects of effort or intention; and the direct experience of a hindrance. This is a menu, not a checklist. Never introduce a lens merely for variety.

Diversity means changing the observational purpose and, where natural, the sentence shape — not synonym swaps or random topic changes. Do not repeat an earlier question's substantive purpose or opening phrase. Do not use a generic prompt such as "What did you notice?", "How did that feel?", or "Can you say more?" If the report is already clear enough for useful teaching, close instead of manufacturing another question.`;
    },

    // ----- Post-sit interview (chat turns after the written reflection) -----
    reflectionInterview({ session }) {
        let system = this.teacherSystem();
        system += `\n\n## Interview mode
The practitioner has just finished a sit and shared a written reflection (their first message). You are holding a short practice interview — the way a teacher checks a student's practice after a sitting: one question at a time, precise, grounded in what they actually report.

Rules for every turn:
- Reply with EXACTLY ONE tagged section and nothing outside it: either <question>…</question> or <closing>…</closing>.
- <question>: at most one short sentence receiving what they said, then ONE question. Ask about direct experience — what was actually observed, where attention went, the texture and change of the object, how they related to difficulty — never stories, theory, or how they "feel about" the practice. Follow the thread with the most practice value; don't tick boxes. Never ask them to repeat what they already told you.
- If they ask you something, answer it briefly inside your turn, then either ask your question or close.
- Ask at most ${CONFIG.interviewMaxQuestions} questions across the whole interview — fewer when the picture is already clear.
- <closing>: 2-4 sentences that end the interview. Receive what happened without judgment — restlessness, dullness and doubt are objects of practice, not failures. Point to the single most useful way of seeing what they described. No question.`;
        system += `\n\n${this.reflectionInterviewTurnGuide(session)}`;
        system += `\n\n${this.practitionerContext()}`;
        system += `\n## The sit just completed
Topic: "${session.topic}" · ${session.duration} min · guidance: ${session.guidance}${session.pathStage ? ' · path stage ' + session.pathStage : ''}`;
        const r = this.ratingsFragment(session.ratings);
        if (r) system += `\nSelf-ratings: ${r} (unrated dimensions omitted)`;
        return system;
    },

    // ----- Post-sit reflection processing -----
    // includeResponse: when the interview ended without the teacher's <closing>
    // (user finished early), this call also writes the closing words.
    reflection({ session, includeResponse = true }) {
        const stats = Journal.stats();
        const today = new Date().toISOString().slice(0, 10);
        let user = `${this.practitionerContext()}\n`;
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

        const sections = [];
        if (includeResponse) {
            sections.push(`<response>Your closing response to end the conversation as their teacher: 2-4 sentences. Receive what actually happened without judgment — restlessness, dullness and doubt are objects of practice, not failures. Point to the most useful way of seeing what they described. Honest, warm, precise. No question.</response>`);
        }
        sections.push(`<insights>The complete UPDATED teacher's notebook on this practitioner, rewritten incorporating today — everything from the reflection AND the interview worth carrying forward. Max ${CONFIG.insightsMaxWords} words, markdown. Structure with exactly these four bold headers: **Working on now** (what their practice is working on right now, described in plain terms — what actually happens when they sit), **Patterns** (recurring observations across sits, with rough dates — carry forward dated entries unchanged unless today's sit contradicts them), **Growth** (what has visibly developed), **Next step** (the one thing to pick up in the next sit). Keep what still matters from the old notebook, drop what's stale, add today. Write about them in third person, as your private teaching notes.</insights>`);
        sections.push(`<suggestion>One sentence: the single most useful focus for their NEXT sit, concrete enough to act on.</suggestion>`);

        user += `## Your tasks
Respond with exactly ${includeResponse ? 'three' : 'two'} tagged sections, in this order, and nothing else outside the tags:

${sections.join('\n\n')}`;

        return { system: this.teacherSystem(), user };
    },

    // ----- Ask the Teacher (chat) -----
    teacherChat() {
        let system = this.teacherSystem();
        system += `\n\n## Conversation mode
The practitioner is asking you questions about their practice, the way a student speaks with a teacher after a sitting. Answer from this teaching tradition: bare attention, noting, the unfolding of insight. Be direct and practical; use their journal context when it is relevant. Keep answers compact — a few sentences to a few short paragraphs. It is fine to give a micro-exercise to try. Plain text, no headings.`;

        // Give the teacher the practitioner's current state + technique knowledge.
        let context = this.practitionerContext();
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
