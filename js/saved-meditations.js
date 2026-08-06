/* saved-meditations.js — a small, fully offline practice library.
   Audio files are bundled with the PWA/iOS app and precached by the service worker. */

const SAVED_MEDITATIONS = [
    {
        id: 'arriving-in-the-body',
        title: 'Arriving in the Body',
        focus: 'Contact, breath, and a steady return',
        duration: 10,
        audio: './assets/saved/arriving-in-the-body.mp3',
        script: `Take a posture that can be both alert and at ease. Feel the simple fact of the body sitting: the pressure of the seat, the touch of the hands, the temperature of the air. There is nothing special to produce. Begin with the sensations that are already here.

[PAUSE 01:45]

Let the breath be known where it is clearest. You might feel movement at the abdomen, the chest, or the nostrils. Stay close to one breath at a time. When the mind leaves, recognize that gently, and return to the next physical sensation of breathing.

[PAUSE 02:30]

Now include the whole field of the body. Notice pressure, warmth, pulsing, tightness, and ease as changing sensations rather than as a fixed body. If one sensation calls strongly, let attention rest there. Know its texture, and notice whether it stays the same.

[PAUSE 03:15]

For these last minutes, let the breath remain an anchor without shutting anything out. Sounds, thoughts, and feelings can be known and allowed to pass. Each time you remember, begin again. Finish by feeling the whole body sitting, awake and present.`,
    },
    {
        id: 'meeting-the-wandering-mind',
        title: 'Meeting the Wandering Mind',
        focus: 'Thought, restlessness, and beginning again',
        duration: 12,
        audio: './assets/saved/meeting-the-wandering-mind.mp3',
        script: `Settle into the body and feel a few natural breaths. Let attention gather around the clearest sensations of breathing. The aim is not to hold the mind still. The practice is to know what is happening, and to begin again without blame.

[PAUSE 01:30]

When a thought appears, notice the moment you become aware of thinking. You do not need to finish the thought or push it away. A quiet label such as thinking can help. Then feel the body again, and return to one complete breath.

[PAUSE 02:15]

If the mind is restless, let restlessness itself become the object. Where is it felt in the body? Is there pressure, heat, movement, or an urge to be elsewhere? Stay interested in the changing sensations. Restlessness is something to know, not a mistake.

[PAUSE 02:45]

Notice whether the next thought is already present, or whether there is a small space before it begins. Do not wait for a special gap. Simply receive each moment as it comes: breath, sound, thought, sensation. Know it, and let it change on its own.

[PAUSE 02:50]

For the remaining time, practice the uncomplicated return. Each return is a moment of mindfulness, not evidence that the sit has gone wrong. Feel the steadiness of the body beneath the changing mind. End with one full breath, known from beginning to end.`,
    },
    {
        id: 'open-awareness',
        title: 'Open Awareness',
        focus: 'Receiving the changing field of experience',
        duration: 15,
        audio: './assets/saved/open-awareness.mp3',
        script: `Begin with the body sitting and the breath moving by itself. Let attention rest with the breath long enough to become steady. Feel each in-breath and out-breath as a sequence of changing sensations, without needing to control their pace.

[PAUSE 02:00]

Now allow awareness to widen. Sounds can be heard, sensations can be felt, and thoughts can be known without choosing one in advance. Let the next clear object come forward on its own. Receive it simply, and notice when it changes or disappears.

[PAUSE 03:00]

Pay attention to the quality of knowing itself. A sound is already known when it arrives. A sensation is already present before it is named. See whether awareness can be receptive rather than reaching. Nothing needs to be held, and nothing needs to be excluded.

[PAUSE 03:30]

If one object becomes strong, let the field narrow naturally around it. Know pressure as pressure, hearing as hearing, thinking as thinking. When it fades, let the field open again. Notice the continuous movement between prominence and background, appearing and vanishing.

[PAUSE 03:45]

For these last minutes, rest in the whole changing field. There may be effort, ease, clarity, or confusion; each can be known in the same way. Let experience unfold without trying to improve it. End by feeling the body as a whole and recognizing this simple capacity to be aware.`,
    },
];
