"""Generate a broad set of meditation-voice samples for Aware (zenbot_v2).

Reads API keys from zenbot_v2/env.local.js (never printed). Writes loudness-matched
mp3s into OUT, one subfolder per group.
"""
import base64, json, os, re, subprocess, sys, tempfile, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

REPO = os.path.expanduser('~/Dropbox/Dropbox/CODING/zenbot_v2')
OUT = sys.argv[1]
FFMPEG = os.path.expanduser('~/.local/bin/ffmpeg')

env = open(os.path.join(REPO, 'env.local.js')).read()
OK = re.search(r"OPENAI_API_KEY:\s*'([^']+)'", env).group(1)
EK = re.search(r"ELEVENLABS_API_KEY:\s*'([^']+)'", env).group(1)

SCRIPT = (
    "Let your attention settle on the breath. "
    "Not controlling it. Just knowing. Breathing in... and breathing out. "
    "When the mind wanders, and it will, simply notice where it went. Thinking. Hearing. Remembering. "
    "Then, gently, come back. "
    "There is nothing to achieve here. Only this breath, as it is."
)
EL_SCRIPT = SCRIPT.replace('Just knowing. ', 'Just knowing... ').replace('come back. ', 'come back... ')

TTS_INSTR = ('Voice: a seasoned vipassana teacher guiding an evening sit on silent retreat. '
             'Tone: calm, grounded, intimate, quietly warm, never sentimental. '
             'Pacing: very slow and spacious, around 75 words per minute, with a long unhurried pause after every sentence. '
             'Delivery: soft but fully voiced (not whispered), restrained natural pitch, no sing-song, no hypnotist drama.')

AUDIO_INSTR = ('You are a seasoned vipassana teacher speaking during an evening sit on silent retreat. Speak the supplied script verbatim, '
               'without adding, omitting, or paraphrasing anything. Make the delivery exceptionally calm and spacious, around 70 to 75 words per minute. '
               'Pause for two to three full seconds after every sentence. Let there be real silence. Sound grounded, intimate, and quietly confident, '
               'but never sentimental. Keep pitch movement restrained and natural. Do not sound dramatic, performative, hypnotic, sing-song, hurried, or whispered. '
               'Begin immediately with its first word. Do not discuss the request, mention the script, or ask questions.')

OPENAI_VOICES = ['cedar', 'marin', 'ash', 'ballad', 'sage', 'onyx', 'echo', 'fable', 'verse', 'alloy', 'coral', 'nova', 'shimmer']

# (voice_id, label) — ElevenLabs shared-library + account voices
EL_MALE = [
    ('UmQN7jS1Ee8B1czsUtQh', 'Theo Silk - British deep sleep & meditation'),
    ('pFQStpMdprGFILRDrWR2', 'Nathaniel - British deep, meditative, mellow'),
    ('qxTFXDYbGcR8GaHSjczg', 'James - British calm, comforting, gentle'),
    ('xzZRXG86mSM3naOyL9fa', 'Rowan - British soothing, relaxing'),
    ('Aqqzjc8no56A9UgQcOnP', 'Chill Phil - British calm meditative narrator'),
    ('LfjSv1XCdZ96k4B1jNJl', 'Ryan - British velvety, intimate'),
    ('auq43ws1oslv0tO4BDa7', 'Adam Stone - British smooth, relaxed, deep'),
    ('b7MDAvO8w5EIC2H7xdXI', 'Artaius - British calm narrator'),
    ('qxePw1S1QmBgjlU3GIy5', 'Older Joe - British older, calm authoritative'),
    ('KJEm37Eur9OPxG4df2Cu', 'David - Scottish calm, relaxed'),
    ('wgHvco1wiREKN0BdyVx5', 'Drew - American deep guided meditation'),
    ('iRItcIx4sdrKJ1k6Ovv7', 'Jerry B - American guided meditation & sleep'),
    ('GUDYcgRAONiI1nXDcNQQ', 'Milo - American calm, soothing, meditative'),
    ('pVnrL6sighQX7hVz89cp', 'Henry - American deep, soothing'),
    ('PTX7PgQRJRPEzGT9exN9', 'Solomon - American deep guided meditation'),
    ('5kMbtRSEKIkRZSdXxrZg', 'Jason - American calm, meditative'),
    ('Fxt4GZnlXkUGMtWSYIcm', 'Cal - American deep, calming'),
    ('VU16byTywsWv5JpI8rbc', 'Ash - American calm, magnetic'),
    ('XmUeU0FRyne67Dy7UaT4', 'Christian - American warm dad, sleep stories'),
    ('ToW5f6Q4JNOYHENdBd0v', 'Grant - American guided meditation narrator'),
    ('IsEXLHzSvLH9UMB6SLHj', 'Mellow Matt - American young, mellow'),
    ('pqHfZKP75CvOlQylNhV4', 'Bill - American older, wise'),
    ('HZTk7bUIkiI7yT7FKH4h', 'Brad - Australian meditation & relaxation'),
    ('KmnvDXRA0HU55Q0aqkPG', 'Australian Baritone - soft, slow, calming'),
    ('3FP8zog6uhdEdir09I9N', 'Kai - Australian calm wellness'),
    ('1U02n4nD6AdIZ9CjF053', 'Viraj - Indian smooth, gentle'),
    ('xMagNCpMgZ83QOEsHNre', 'Aaditya - Indian calm, soft'),
    ('UCYikFhJ1MxdJf40ZcRX', 'Santhi Prakash - Indian warm narrator'),
    ('SAz9YHcvj6GT2YYXdXww', 'River - American neutral, relaxed (premade)'),
]
EL_FEMALE = [
    ('WuBPEavIaQB56EnsGvFh', 'Eryn - American therapist, meditation'),
    ('Atp5cNFg1Wj5gyKD7HWV', 'Natasha - American gentle meditation'),
    ('KGZeK6FsnWQdrkDHnDNA', 'Kristen - American calm, meditative'),
    ('Qggl4b0xRMiqOwhPtVWT', 'Clara - American relaxing, calm'),
    ('KoVIHoyLDrQyd4pGalbs', 'Autumn Veil - American warm, reflective'),
    ('M6N6IdXhi5YNZyZSDe7k', 'Amanda - American mature, wise'),
    ('dYJIWpEFaxYXREVlofDm', 'Maigen - American calm reflective'),
    ('2qfp6zPuviqeCOZIE9RZ', 'Trinity - American calm sleep voice'),
    ('uIZsnBL0YK1S5j69bAih', 'Samantha - American soft, intimate'),
    ('bgU7lBMo69PNEOWHFqxM', 'Rainbird - British soothing calm'),
    ('NtS6nEHDYMQC9QczMQuq', 'Katherine - British calm narrator'),
    ('FA6HhUjVbervLw2rNl8M', 'Ophelia Rose - British soothing'),
    ('FrzKLwOr0y3qieiphjs2', 'Paula - British gentle, warm'),
    ('kbX5GFsXCR5EpQkZJgeu', 'Olivia - British smooth, calm'),
    ('TKePFuDtAVp14EppI8GC', 'Emily - British calming'),
    ('uhYnkYTBc711oAY590Ea', 'Charlotte - Australian meditation'),
    ('1mrmwdWVC5cggRCdxBXt', 'Monika Sogam - Indian meditation guide'),
    ('eUdJpUEN3EslrgE24PKx', 'Rhea - Indian soft, polished'),
]
MODEL_CMP = [  # same voice across ElevenLabs models
    ('JBFqnCBsd6RMkjVDRZzb', 'George (current Aware default)'),
    ('UmQN7jS1Ee8B1czsUtQh', 'Theo Silk'),
    ('pFQStpMdprGFILRDrWR2', 'Nathaniel'),
    ('qxTFXDYbGcR8GaHSjczg', 'James'),
    ('wgHvco1wiREKN0BdyVx5', 'Drew'),
    ('WuBPEavIaQB56EnsGvFh', 'Eryn'),
]


def post(url, headers, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers, method='POST')
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'{e.code} {e.read()[:300]!r}')


def to_mp3(raw, ext, dest):
    with tempfile.NamedTemporaryFile(suffix='.' + ext, delete=False) as f:
        f.write(raw)
        src = f.name
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    subprocess.run([FFMPEG, '-y', '-loglevel', 'error', '-i', src, '-af', 'loudnorm=I=-20:TP=-2',
                    '-ar', '44100', '-ac', '1', '-b:a', '128k', dest], check=True)
    os.unlink(src)


def openai_tts(voice, dest):
    raw = post('https://api.openai.com/v1/audio/speech',
               {'Authorization': f'Bearer {OK}', 'Content-Type': 'application/json'},
               {'model': 'gpt-4o-mini-tts', 'voice': voice, 'input': SCRIPT, 'instructions': TTS_INSTR,
                'response_format': 'wav'})
    to_mp3(raw, 'wav', dest)


def norm(s):
    return re.sub(r'[^a-z ]', '', s.lower()).split()


def openai_audio(voice, dest):
    for _ in range(3):
        raw = post('https://api.openai.com/v1/chat/completions',
                   {'Authorization': f'Bearer {OK}', 'Content-Type': 'application/json'},
                   {'model': 'gpt-audio-1.5', 'modalities': ['text', 'audio'],
                    'audio': {'voice': voice, 'format': 'wav'},
                    'messages': [{'role': 'developer', 'content': AUDIO_INSTR},
                                 {'role': 'user', 'content': 'Voice the meditation between the tags. Speak only the text inside the tags.\n'
                                                             f'<meditation_script>\n{SCRIPT}\n</meditation_script>'}]})
        a = json.loads(raw)['choices'][0]['message']['audio']
        if norm(a['transcript']) == norm(SCRIPT):
            return to_mp3(base64.b64decode(a['data']), 'wav', dest)
    raise RuntimeError('transcript mismatch x3')


def eleven(voice_id, model, dest):
    if model == 'eleven_multilingual_v2':
        vs = {'stability': 0.65, 'similarity_boost': 0.8, 'style': 0.0, 'use_speaker_boost': True, 'speed': 0.85}
    else:
        vs = {'stability': 0.5, 'similarity_boost': 0.8, 'speed': 0.9}
    hdr = {'xi-api-key': EK, 'Content-Type': 'application/json'}
    url = f'https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128'
    try:
        raw = post(url, hdr, {'text': EL_SCRIPT, 'model_id': model, 'voice_settings': vs})
    except RuntimeError as e:
        if '400' not in str(e) and '422' not in str(e):
            raise
        raw = post(url, hdr, {'text': EL_SCRIPT, 'model_id': model})  # model rejected a setting
    to_mp3(raw, 'mp3', dest)


jobs = []
d = lambda *p: os.path.join(OUT, *p)
jobs.append((openai_audio, ('onyx', d('0 Current Aware voices (baseline)', 'OpenAI Onyx - gpt-audio-1.5.mp3'))))
jobs.append((eleven, ('JBFqnCBsd6RMkjVDRZzb', 'eleven_multilingual_v2', d('0 Current Aware voices (baseline)', 'ElevenLabs George - multilingual v2.mp3'))))
for i, v in enumerate(OPENAI_VOICES, 1):
    jobs.append((openai_tts, (v, d('1 OpenAI gpt-4o-mini-tts (steerable)', f'{i:02d} {v.capitalize()}.mp3'))))
    jobs.append((openai_audio, (v, d('2 OpenAI gpt-audio-1.5 (Aware engine)', f'{i:02d} {v.capitalize()}.mp3'))))
for i, (vid, lab) in enumerate(EL_MALE, 1):
    jobs.append((eleven, (vid, 'eleven_v3', d('3 ElevenLabs v3 - male voices', f'{i:02d} {lab}.mp3'))))
for i, (vid, lab) in enumerate(EL_FEMALE, 1):
    jobs.append((eleven, (vid, 'eleven_v3', d('4 ElevenLabs v3 - female voices', f'{i:02d} {lab}.mp3'))))
for vid, lab in MODEL_CMP:
    for m, tag in [('eleven_multilingual_v2', 'a v2'), ('eleven_v3', 'b v3'), ('eleven_v4', 'c v4')]:
        jobs.append((eleven, (vid, m, d('5 ElevenLabs model comparison (v2 vs v3 vs v4)', f'{lab} - {tag}.mp3'))))


def run(job):
    fn, args = job
    dest = args[-1]
    if os.path.exists(dest):
        return None
    try:
        fn(*args)
        return None
    except Exception as e:
        return f'FAIL {os.path.basename(dest)}: {e}'


with ThreadPoolExecutor(6) as ex:
    fails = [r for r in ex.map(run, jobs) if r]
print(f'{len(jobs) - len(fails)}/{len(jobs)} ok')
print('\n'.join(fails))
