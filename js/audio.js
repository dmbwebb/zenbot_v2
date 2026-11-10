/* audio.js — audio engine. The meditation is BUILT with Web Audio (TTS chunks decoded,
   resampled, written onto a mono 22.05kHz Int16 timeline where silence is free zeros)
   and PLAYED through a single <audio> element with a WAV blob: on iOS only <audio>-element
   playback survives screen lock (Web Audio contexts get "interrupted"), and it gives
   lock-screen controls via the Media Session API. TTS provider logic lives in tts.js. */

const TARGET_RATE = 22050; // mono voice+bells; keeps a 30-min sit under ~80MB

class AudioManager {
    constructor() {
        this.audioContext = null;
        this.bellBuffer = null;        // at target rate, mono
        this.isInitialized = false;
        this.totalDuration = 0;
        this.isPlaying = false;
        this.onProgress = null;   // (percentage, message) during build
        this.onComplete = null;   // fired when playback reaches the end
        this.onPlayState = null;  // (isPlaying) for UI sync
        this.onTick = null;       // every time/position update (mini player)
        this._blobUrl = null;

        this.timeDisplay = document.getElementById('timeDisplay');
        this.progressFill = document.getElementById('audioProgressFill');
        this.progressBar = document.getElementById('audioProgressBar');

        // The single playback element.
        this.player = new Audio();
        this.player.preload = 'auto';
        this.player.addEventListener('timeupdate', () => this._syncUI());
        this.player.addEventListener('ended', () => {
            this.isPlaying = false;
            if (this.onPlayState) this.onPlayState(false);
            this._syncUI();
            if (this.onComplete) this.onComplete();
        });
        this.player.addEventListener('play', () => {
            this.isPlaying = true;
            if (this.onPlayState) this.onPlayState(true);
            // Tell the iOS wrapper to activate its audio session.
            try { window.webkit?.messageHandlers?.zenbotAudio?.postMessage('play'); } catch (e) {}
        });
        this.player.addEventListener('pause', () => {
            this.isPlaying = false;
            if (this.onPlayState) this.onPlayState(false);
        });
        this.player.addEventListener('loadedmetadata', () => {
            if (Number.isFinite(this.player.duration)) {
                this.totalDuration = this.player.duration;
                this._syncUI();
            }
        });

        // Scrubber: tap or drag to seek; arrow keys step 15 s.
        if (this.progressBar) {
            const seekToPointer = (e) => {
                const rect = this.progressBar.getBoundingClientRect();
                const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                this.seekTo(frac * this.totalDuration);
            };
            this.progressBar.addEventListener('pointerdown', (e) => {
                this.progressBar.setPointerCapture(e.pointerId);
                this.progressBar.classList.add('is-dragging');
                seekToPointer(e);
            });
            this.progressBar.addEventListener('pointermove', (e) => {
                if (this.progressBar.hasPointerCapture(e.pointerId)) seekToPointer(e);
            });
            const release = () => this.progressBar.classList.remove('is-dragging');
            this.progressBar.addEventListener('pointerup', release);
            this.progressBar.addEventListener('pointercancel', release);
            this.progressBar.addEventListener('keydown', (e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    this.skip(e.key === 'ArrowLeft' ? -15 : 15);
                }
            });
        }
    }

    async initialize() {
        if (this.isInitialized) return;
        this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        if (this.audioContext.state === 'suspended') {
            await this.audioContext.resume();
        }
        this.isInitialized = true;
        await this.loadBellSound();
    }

    async ensureAudioContext() {
        if (!this.isInitialized) {
            await this.initialize();
        }
        if (this.audioContext.state === 'suspended') {
            await this.audioContext.resume();
        }
    }

    async loadBellSound() {
        if (this.bellBuffer) return;
        const response = await fetch(CONFIG.bellPath);
        const arrayBuffer = await response.arrayBuffer();
        const decoded = await this.audioContext.decodeAudioData(arrayBuffer);
        this.bellBuffer = await this._toTargetRate(decoded);
    }

    // Resample any decoded buffer to mono TARGET_RATE.
    async _toTargetRate(buffer) {
        if (buffer.sampleRate === TARGET_RATE && buffer.numberOfChannels === 1) return buffer;
        const length = Math.ceil(buffer.duration * TARGET_RATE);
        const offline = new OfflineAudioContext(1, length, TARGET_RATE);
        const source = offline.createBufferSource();
        source.buffer = buffer;
        source.connect(offline.destination);
        source.start(0);
        return offline.startRendering();
    }

    updateProgress(percentage, message) {
        if (this.onProgress) this.onProgress(percentage, message);
    }

    // Parse a script with [PAUSE MM:SS] markers into segments.
    parseScript(script) {
        const parts = script.split(/\[PAUSE (\d{2}:\d{2})\]/);
        const segments = [];
        for (let i = 0; i < parts.length; i++) {
            if (i % 2 === 0) {
                const text = parts[i].trim();
                if (text) segments.push({ type: 'speech', text });
            } else {
                const [m, s] = parts[i].split(':').map(Number);
                segments.push({ type: 'pause', seconds: m * 60 + s });
            }
        }
        return segments;
    }

    /* Build the full meditation from a script. isCancelled() is polled before every
       paid TTS call and before committing — a cancelled build throws {cancelled: true}
       and never touches player state. */
    async processScript(script, meta, isCancelled = () => false) {
        await this.ensureAudioContext();
        await this.loadBellSound();

        const segments = this.parseScript(script);
        const speechSegments = segments.filter(s => s.type === 'speech');

        // Timeline: [{buffer, offsetSamples}] writes; silence just advances the cursor.
        const writes = [];
        let cursor = 0;
        const place = (buffer) => {
            writes.push({ buffer, offset: cursor });
            cursor += buffer.length;
        };
        const silence = (seconds) => { cursor += Math.round(seconds * TARGET_RATE); };

        place(this.bellBuffer);
        silence(3); // breathing room after the opening bell

        const voiceId = TTS.pickElevenVoice(); // one voice for the whole sit
        let done = 0;
        for (const seg of segments) {
            if (isCancelled()) throw this._cancelled();
            if (seg.type === 'speech') {
                done++;
                this.updateProgress((done / speechSegments.length) * 75 + 20,
                    `Rendering voice ${done} of ${speechSegments.length}…`);
                const i = speechSegments.indexOf(seg);
                const blockBuffers = await TTS.synthesizeBlock(seg.text, {
                    previousText: speechSegments[i - 1]?.text || '',
                    nextText: speechSegments[i + 1]?.text || '',
                    audioContext: this.audioContext,
                    voiceId,
                });
                for (let j = 0; j < blockBuffers.length; j++) {
                    place(await this._toTargetRate(blockBuffers[j]));
                    if (j < blockBuffers.length - 1) silence(1);
                }
            } else {
                silence(seg.seconds);
            }
        }

        silence(2);
        place(this.bellBuffer);

        if (isCancelled()) throw this._cancelled();
        this.updateProgress(96, 'Finalizing audio…');
        this._commit(writes, cursor, meta);
        this.updateProgress(100, 'Ready');
    }

    // Bells-only sit, with optional interval bells every N minutes.
    async createBellsOnlyMeditation(durationMinutes, intervalMinutes = 0, meta, isCancelled = () => false) {
        await this.ensureAudioContext();
        await this.loadBellSound();

        const totalSamples = Math.round(durationMinutes * 60 * TARGET_RATE);
        const writes = [{ buffer: this.bellBuffer, offset: 0 }];

        if (intervalMinutes > 0) {
            for (let t = intervalMinutes * 60; t < durationMinutes * 60 - 30; t += intervalMinutes * 60) {
                writes.push({ buffer: this.bellBuffer, offset: Math.round(t * TARGET_RATE) });
            }
        }
        writes.push({ buffer: this.bellBuffer, offset: totalSamples });

        if (isCancelled()) throw this._cancelled();
        this._commit(writes, totalSamples + this.bellBuffer.length, meta || { title: 'Bells' });
    }

    // A spoken talk: paragraphs become blocks with short gaps.
    async processTalk(text, meta, isCancelled = () => false) {
        const paragraphs = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
        const script = paragraphs.join('\n[PAUSE 00:03]\n');
        await this.processScript(script, meta, isCancelled);
    }

    // Load a bundled, precached track without Web Audio or an API call. Keeping
    // playback on the same <audio> element preserves lock-screen controls on iOS.
    loadBundledMeditation(source, meta, expectedDurationSeconds) {
        this.stopPlayback();
        if (this._blobUrl) {
            URL.revokeObjectURL(this._blobUrl);
            this._blobUrl = null;
        }
        this.player.src = source;
        this.player.load();
        this.totalDuration = expectedDurationSeconds || 0;
        this._setMediaSession(meta);
        this.updateTimeDisplay(0);
        this.updateAudioProgressBar(0);
    }

    _cancelled() {
        return Object.assign(new Error('Build cancelled'), { cancelled: true });
    }

    // Write the timeline into a WAV blob and hand it to the player.
    _commit(writes, totalSamples, meta) {
        const dataSize = totalSamples * 2;
        const wav = new ArrayBuffer(44 + dataSize);
        const view = new DataView(wav);
        const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);                  // PCM
        view.setUint16(22, 1, true);                  // mono
        view.setUint32(24, TARGET_RATE, true);
        view.setUint32(28, TARGET_RATE * 2, true);    // byte rate
        view.setUint16(32, 2, true);                  // block align
        view.setUint16(34, 16, true);                 // bits per sample
        writeStr(36, 'data');
        view.setUint32(40, dataSize, true);

        // Int16 timeline view over the data section (zeros = silence). Little-endian
        // platform assumption holds on all ARM/x86 targets.
        const pcm = new Int16Array(wav, 44, totalSamples);
        for (const w of writes) {
            const src = w.buffer.getChannelData(0);
            const n = Math.min(src.length, totalSamples - w.offset);
            for (let i = 0; i < n; i++) {
                const s = Math.max(-1, Math.min(1, src[i]));
                pcm[w.offset + i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
            }
        }

        if (this._blobUrl) URL.revokeObjectURL(this._blobUrl);
        this._blobUrl = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
        this.player.src = this._blobUrl;
        this.totalDuration = totalSamples / TARGET_RATE;
        this._setMediaSession(meta);
        this.updateTimeDisplay(0);
        this.updateAudioProgressBar(0);
    }

    _setMediaSession(meta) {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: (meta && meta.title) || 'Meditation',
                artist: 'Aware',
                artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
            });
            navigator.mediaSession.setActionHandler('play', () => this.player.play());
            navigator.mediaSession.setActionHandler('pause', () => this.player.pause());
            navigator.mediaSession.setActionHandler('seekbackward', () => this.skip(-15));
            navigator.mediaSession.setActionHandler('seekforward', () => this.skip(15));
        } catch (e) { /* metadata is a nicety */ }
    }

    // ----- playback controls (all delegate to the <audio> element) -----
    startPlayback() {
        if (!this.player.src) return;
        this.player.play().catch(err => console.error('Playback failed:', err));
    }

    togglePlayPause() {
        if (this.player.paused) {
            if (this.player.ended || this.player.currentTime >= this.totalDuration) {
                this.player.currentTime = 0;
            }
            this.player.play().catch(() => {});
        } else {
            this.player.pause();
        }
    }

    pausePlayback() {
        this.player.pause();
    }

    stopPlayback() {
        this.player.pause();
        try { this.player.currentTime = 0; } catch (e) {}
        this._syncUI();
    }

    seekTo(seconds) {
        if (!this.player.src || !this.totalDuration) return;
        this.player.currentTime = Math.max(0, Math.min(seconds, this.totalDuration));
        this._syncUI();
    }

    skip(seconds) {
        this.seekTo(this.player.currentTime + seconds);
    }

    _syncUI() {
        const t = this.player.currentTime || 0;
        this.updateTimeDisplay(t);
        this.updateAudioProgressBar(this.totalDuration ? Math.min((t / this.totalDuration) * 100, 100) : 0);
        if (this.onTick) this.onTick(t);
    }

    formatTime(seconds) {
        const minutes = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${minutes}:${secs.toString().padStart(2, '0')}`;
    }

    // Elapsed on the left, time remaining on the right, as in a native player.
    updateTimeDisplay(currentSeconds) {
        if (!this.timeDisplay) return;
        const elapsed = this.timeDisplay.querySelector('.time-elapsed');
        const remaining = this.timeDisplay.querySelector('.time-remaining');
        const left = Math.max(0, (this.totalDuration || 0) - currentSeconds);
        if (elapsed && remaining) {
            elapsed.textContent = this.formatTime(currentSeconds);
            remaining.textContent = `−${this.formatTime(left)}`;
        } else {
            this.timeDisplay.textContent =
                `${this.formatTime(currentSeconds)} / ${this.formatTime(this.totalDuration)}`;
        }
    }

    updateAudioProgressBar(percentage) {
        if (this.progressFill) {
            this.progressFill.style.width = `${percentage}%`;
        }
        if (this.progressBar) {
            this.progressBar.setAttribute('aria-valuenow', String(Math.round(percentage)));
            this.progressBar.setAttribute('aria-valuetext',
                `${this.formatTime(this.player.currentTime || 0)} of ${this.formatTime(this.totalDuration || 0)}`);
        }
    }

    dispose() {
        this.player.pause();
        if (this._blobUrl) URL.revokeObjectURL(this._blobUrl);
        if (this.audioContext) {
            this.audioContext.close();
        }
    }
}

const audioManager = new AudioManager();
