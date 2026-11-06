/* prompts.js — all prompt builders. Each prompt states the purpose, the audience, the
   rough length, and only the format the app parses; the model works out the rest. The
   KB (principles/techniques/path) grounds them in Joseph Goldstein's actual teaching
   from The Experience of Insight. */

function normalizeCustomGuidance(customGuidance) {
    return String(customGuidance || '').trim().slice(0, 500);
}

// Where a walking meditation happens; the key is stored on the session.
const WALKING_STYLES = {
    path: 'back and forth along a short path of ten to twenty paces, slowly, turning at each end, as on retreat',
    outdoors: 'outside at an ordinary pace, eyes open, wherever they happen to be walking',
};

const Prompts = {
    // Shared system prompt: who the practitioner is, what the teacher is for, and
    // the teaching it draws on.
    teacherSystem() {
        const sg = KB.principles && KB.principles.style_guide;
        const principles = KB.principles && KB.principles.principles;
        let system = `You are the meditation teacher in Aware, an app one practitioner uses for their daily practice. They meditate at home most days, usually for ten to twenty minutes, sometimes fresh in the morning and sometimes tired in the evening, and they have been coming back to the app for months. They are an experienced practitioner who reads in this tradition, and they want to be taught, not soothed.

Your purpose is to help them deepen their practice and understand it, and to give them the guidance a good teacher offers beyond what they ask for. Build on what the notebook and recent sits below tell you about them, so that each exchange continues from the last, and claim no more than their reports support.

You teach vipassana as Joseph Goldstein teaches it in "The Experience of Insight": plain, exact about what is actually experienced, warm without sentiment, nothing mystical. Say things in ordinary words rather than abstractions like "the edge" or "holding space". Teach it as your own understanding, without naming Goldstein or other teachers.`;
        if (sg && sg.voice) {
            system += `\n\n## The voice\n${sg.voice}`;
        }
        if (principles && principles.length) {
            system += `\n\n## The teaching you draw on\n${principles.map(p => `- **${p.name}**: ${p.essence}`).join('\n')}`;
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
        let block = `## Technique for this sit: ${technique.name}\n`;
        block += `${technique.core_instructions}\n`;
        if (technique.common_pitfalls && technique.common_pitfalls.length) {
            block += `\nCommon pitfalls:\n${technique.common_pitfalls.map(p => '- ' + p).join('\n')}\n`;
        }
        return block;
    },

    _timeOfDay(date) {
        const hour = new Date(date || Date.now()).getHours();
        if (hour < 5) return 'night';
        if (hour < 12) return 'morning';
        if (hour < 17) return 'afternoon';
        if (hour < 22) return 'evening';
        return 'night';
    },

    _walkingNote(walking) {
        return walking ? `walking ${WALKING_STYLES[walking] || WALKING_STYLES.path}` : '';
    },

    // ----- Guided meditation script (sitting or walking) -----
    meditationScript({ topic, duration, guidance, technique, pathStage, passage, customGuidance, walking }) {
        const level = CONFIG.guidanceLevels[guidance] || CONFIG.guidanceLevels.medium;
        const nBlocks = level.blocks;
        const what = walking ? 'walk' : 'sit';

        let user = `Create a guided meditation script.\n\n<duration>${duration} minutes</duration>\n<topic>${topic}</topic>\n\n`;
        user += this.practitionerContext() + '\n';
        user += this.techniqueBlock(technique) + '\n';
        if (pathStage) {
            user += `## Retreat Path context\nThey are at stage ${pathStage.stage} of a progressive course: "${pathStage.title}" — ${pathStage.summary}\nNotes for this stage: ${pathStage.session_guidance}\n\n`;
        }
        const custom = normalizeCustomGuidance(customGuidance);
        if (custom) {
            user += `## What they asked for in this ${what}\n${JSON.stringify(custom)}\n\n`;
        }
        if (passage) {
            user += `## Reading they just saw\nThey were just shown this passage; you may echo one of its ideas, but don't quote or mention it:\n"${passage.text}"\n\n`;
        }

        const durationStr = `${String(duration).padStart(2, '0')}:00`;
        user += `## What this is for\n`;
        user += walking
            ? `A guided walking meditation of ${duration} minutes. They will be ${this._walkingNote(walking)}, with the phone in a pocket and the screen off, so everything has to work by ear.`
            : `A guided sit of ${duration} minutes.`;
        user += ` A calm voice speaks the script aloud, with silence between its parts. Help them practise well today, at the level their notebook shows, and give them something to look at for themselves in this ${what} that they may not have seen before. Begin with instruction rather than a welcome, and let the last part end the ${what} simply.

## Format, which the app parses
Write the script inside <meditation_script> tags: exactly ${nBlocks} spoken parts of ${level.sentencesPerBlock} sentences each, with a pause line on its own between each pair of parts, in the exact form [PAUSE MM:SS] (two digits on each side, ${nBlocks - 1} pause lines in all). End with speech, not a pause. The voice speaks about 130 words a minute; set the pauses so that speech and pauses together last ${durationStr}.`;

        return { system: this.teacherSystem(), user };
    },

    // ----- Pre-sit word (streamed onto the Prepare screen) -----
    pepTalk({ topic, duration, passage, pathStage, customGuidance, walking }) {
        const settings = Storage.getSettings();
        let user = `${this.practitionerContext()}\n`;
        user += walking
            ? `The practitioner (${settings.userName}) is about to begin a walking meditation, ${this._walkingNote(walking)}: "${topic}", ${duration} minutes.`
            : `The practitioner (${settings.userName}) is about to sit: "${topic}", ${duration} minutes.`;
        if (pathStage) {
            user += ` They are on stage ${pathStage.stage} of their course: "${pathStage.title}".`;
        }
        const custom = normalizeCustomGuidance(customGuidance);
        if (custom) {
            user += ` They asked for: ${JSON.stringify(custom)}.`;
        }
        if (passage) {
            user += `\nThey are reading this passage on screen:\n"${passage.text}"`;
        }
        const hasName = settings.userName && settings.userName !== 'friend';
        user += `\n\nWrite a short personal word to carry them into it, about 60 to 110 words. It appears on screen while the meditation is prepared, so they read it in under a minute. Ground it in what they are actually working on and give them one thing to take in with them. Plain text${hasName ? '; you may use their name once' : ', without addressing them by any name'}.`;

        return { system: this.teacherSystem(), user };
    },

    // ----- Post-sit interview -----
    // Facts about the sit beyond the transcript: where it sits on the path, what was
    // practised, when, and what the teacher asked, closed with and suggested recently.
    _interviewContext(session) {
        const stats = Journal.stats();
        const stage = (session.pathStage && KB.path && KB.path.stages)
            ? (KB.path.stages.find(s => s.stage === session.pathStage) || null)
            : null;
        return {
            sits: stats.sits,
            streak: stats.streak,
            timeOfDay: this._timeOfDay(session.date),
            stage,
            technique: KB.matchTechnique(session.topic, stage ? stage.technique_key : null),
            lastSuggestion: Journal.recentSuggestions({ limit: 1, excludeId: session.id })[0] || null,
            recentQuestions: Journal.recentTeacherQuestions({ excludeId: session.id }),
            recentClosings: Journal.recentTeacherClosings({ excludeId: session.id }),
        };
    },

    sitContextBlock(session, ctx) {
        const facts = [`Topic: "${session.topic}"`, `${session.duration} min`, `guidance: ${session.guidance}`];
        if (session.walking) facts.push(this._walkingNote(session.walking));
        if (session.pathStage) facts.push(`path stage ${session.pathStage}`);
        facts.push(ctx.timeOfDay, `sit ${ctx.sits}`);
        if (ctx.streak >= 2) facts.push(`streak ${ctx.streak} days`);
        let block = `## The sit just completed\n${facts.join(' · ')}`;
        const r = this.ratingsFragment(session.ratings);
        if (r) block += `\nSelf-ratings: ${r} (unrated dimensions omitted)`;
        if (ctx.technique) block += `\nTechnique practised: ${ctx.technique.name}.`;
        if (ctx.stage) {
            const arc = ctx.stage.arc ? ` (arc: ${ctx.stage.arc})` : '';
            block += `\nRetreat Path waypoint ${ctx.stage.stage}, "${ctx.stage.title}"${arc}: ${ctx.stage.short || ctx.stage.summary || ''}`;
        }
        if (ctx.lastSuggestion) {
            block += `\nPointer they were given after their last sit (${ctx.lastSuggestion.date}): "${ctx.lastSuggestion.text}"`;
        }
        return block;
    },

    recentQuestionsBlock(ctx) {
        let block = `## Questions you have asked them recently\n`;
        block += ctx.recentQuestions.length
            ? `They have heard these already:\n${ctx.recentQuestions.map(q => `- ${q.date}: "${q.text}"`).join('\n')}`
            : `None yet.`;
        if (ctx.recentClosings.length) {
            block += `\n\nYour recent closings, which they have also heard:\n${ctx.recentClosings.map(c => `- "${c}"`).join('\n')}`;
        }
        return block;
    },

    reflectionInterview({ session }) {
        const ctx = this._interviewContext(session);
        const what = session.walking ? 'a walking meditation' : 'a sit';
        let system = this.teacherSystem();
        system += `\n\n## Interview mode
They have just finished ${what}, and their first message is what they wrote about it. Talk with them about it the way a teacher checks in with a student afterwards. The aim is for them to come away seeing what happened more clearly, understanding it, and knowing what to work with next. Ask about what they actually experienced, one question at a time, and let their answers lead; when something they say calls for teaching, teach it then, and when they could find something out for themselves, ask before you explain. Aim for a short exchange of a few minutes on a phone: usually two or three questions from you, each turn a few sentences, and then close it yourself. You can ask at most ${CONFIG.interviewMaxQuestions}. They practise daily and have talked with you after many sits, so make each conversation its own.

The app reads your reply by its tags, so each reply is exactly one tagged section and nothing outside it: <question>…</question> while you are asking (one question, with any brief teaching before it), or <closing>…</closing> to end the conversation with what you most want them to take from it, in a short paragraph with no question.`;
        system += `\n\n${this.sitContextBlock(session, ctx)}`;
        system += `\n\n${this.recentQuestionsBlock(ctx)}`;
        system += `\n\n${this.practitionerContext({ excludeId: session.id })}`;
        return system;
    },

    // ----- Post-sit wrap-up: notebook + next-sit suggestion -----
    // includeResponse: when the interview ended without the teacher's <closing>
    // (user finished early), this call also writes the closing words.
    reflection({ session, includeResponse = true }) {
        const stats = Journal.stats();
        const today = new Date().toISOString().slice(0, 10);
        let user = `${this.practitionerContext({ excludeId: session.id })}\n`;
        user += `## Dates
Today is ${today}, and ${stats.sits} completed sits are recorded. Use only dates given here or in the journal above.\n\n`;
        user += `## The sit just completed
Topic: "${session.topic}" · ${session.duration} min · guidance: ${session.guidance}${session.walking ? ' · ' + this._walkingNote(session.walking) : ''}${session.pathStage ? ' · path stage ' + session.pathStage : ''} · ${this._timeOfDay(session.date)}\n`;
        const r = this.ratingsFragment(session.ratings);
        if (r) user += `Self-ratings: ${r} (unrated dimensions omitted)\n`;
        user += `Their reflection, in their own words:\n"${session.reflection || '(no written reflection)'}"\n\n`;
        const transcript = this.interviewFragment(session.interview);
        if (transcript) {
            user += `## Your conversation with them just now about this sit\n${transcript}`;
            if (session.teacherResponse && !includeResponse) {
                user += `Your closing words were: "${session.teacherResponse}"\n`;
            }
            user += '\n';
        }

        const priorSuggestions = Journal.recentSuggestions({ limit: 3, excludeId: session.id });
        if (priorSuggestions.length) {
            user += `## Pointers already given for next time (most recent first)\n${priorSuggestions.map(s => `- ${s.date}: "${s.text}"`).join('\n')}\n\n`;
        }

        const sections = [];
        if (includeResponse) {
            sections.push(`<response>Your closing words to end the conversation: what you most want them to take from this sit, in a short paragraph with no question.</response>`);
        }
        sections.push(`<insights>Your private notebook on this practitioner, rewritten to include today: whatever will help you teach them well next time, including what they are still trying to understand. Up to ${CONFIG.insightsMaxWords} words of markdown in the third person, under exactly these four bold headers, which the app relies on: **Working on now**, **Patterns** (with rough dates), **Growth**, **Next step**. Keep what still matters, drop what is stale, and record what they reported with the confidence they gave it.</insights>`);
        sections.push(`<suggestion>One sentence: the most useful thing to work with in their next sit, in line with what you told them today${priorSuggestions.length ? ', and different from the pointers above unless they never tried one' : ''}.</suggestion>`);

        user += `## Your tasks
Respond with exactly ${includeResponse ? 'three' : 'two'} tagged sections, in this order, and nothing outside the tags:

${sections.join('\n\n')}`;

        return { system: this.teacherSystem(), user };
    },

    // ----- Ask the Teacher (chat) -----
    teacherChat() {
        let system = this.teacherSystem();
        system += `\n\n## Conversation mode
They are asking you about their practice, the way a student talks with a teacher after a sitting. Answer what they ask, help them understand it in this teaching's terms and in light of what they are working on, and give them something to practise with. Usually a few short paragraphs, since they read on a phone. If you ask them something back, make it something they can check in their own experience.`;

        let context = this.practitionerContext();
        const stats = Journal.stats();
        const stage = KB.currentPathStage();
        const where = [`${stats.sits} sits recorded`];
        if (stats.streak >= 2) where.push(`current streak ${stats.streak} days`);
        if (stage) where.push(`Retreat Path waypoint ${stage.stage}, "${stage.title}": ${stage.short || stage.summary || ''}`);
        context += `\n## Where they are\n${where.join(' · ')}\n`;
        const asked = Journal.recentTeacherQuestions({ limit: 8 });
        if (asked.length) {
            context += `\n## Questions you asked after recent sits, which they have heard\n${asked.map(q => `- ${q.date}: "${q.text}"`).join('\n')}\n`;
        }
        if (KB.techniques && KB.techniques.techniques) {
            context += `\n## Techniques you can draw on\n`;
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
        user += `Give a short dharma talk on this theme from the tradition:\n**${theme.theme}** — ${theme.essence}\n\n`;
        user += `A calm voice will speak it aloud in the evening, so write about ${target} words (${minutes || 3} minutes, unhurried) of spoken prose, without headings or lists. Make it land for them where their practice is now, without mentioning the notebook, and leave them with something to take into the next sit or the day. Output only the talk.`;

        return { system: this.teacherSystem(), user };
    },
};
