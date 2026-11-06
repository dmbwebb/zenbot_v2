const CACHE_NAME = 'zenbot-cache-v22';

const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './manifest.webmanifest',
    './css/styles.css',
    './js/config.js',
    './js/saved-meditations.js',
    './js/storage.js',
    './js/kb.js',
    './js/journal.js',
    './js/prompts.js',
    './js/llm.js',
    './js/tts.js',
    './js/audio.js',
    './js/native.js',
    './js/ui.js',
    './js/main.js',
    './assets/meditation-bell.mp3',
    './assets/saved/arriving-in-the-body.mp3',
    './assets/saved/meeting-the-wandering-mind.mp3',
    './assets/saved/open-awareness.mp3',
    './assets/fonts/dm-serif-display.woff2',
    './assets/fonts/dm-serif-display-italic.woff2',
    './assets/fonts/outfit-variable.woff2',
    './icons/icon-192.png',
    './icons/icon-512.png',
];

// Install — cache the app shell (KB files are cached at fetch time; readings.json
// may legitimately 404 on the hosted version, so it must not fail the install).
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(ASSETS_TO_CACHE))
            .then(() => self.skipWaiting())
            .catch(error => {
                console.error('Cache install error:', error);
                throw error; // fail the install so the old SW and its cache stay live
            })
    );
});

// Activate — clean up old caches.
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames =>
            Promise.all(
                cacheNames.map(name => name !== CACHE_NAME ? caches.delete(name) : null)
            )
        ).then(() => self.clients.claim())
    );
});

// Fetch — never touch API calls. Static shell: cache-first with background revalidate
// (fast open on flaky networks). Navigations + kb json: network-first with a short
// timeout so fresh content lands when online but offline open stays instant.
const SHELL_RE = /\.(js|css|mp3|png|webmanifest|woff2)$/;

function networkWithTimeout(request, ms) {
    return Promise.race([
        fetch(request),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
    ]);
}

self.addEventListener('fetch', event => {
    const url = event.request.url;
    if (url.includes('api.openai.com') || url.includes('api.anthropic.com') ||
        url.includes('api.elevenlabs.io')) {
        return;
    }
    if (event.request.method !== 'GET') return;
    const sameOrigin = new URL(url).origin === self.location.origin;

    const putInCache = (response) => {
        if (response && response.ok && sameOrigin) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return response;
    };

    if (sameOrigin && SHELL_RE.test(new URL(url).pathname) && !url.includes('/kb/')) {
        // Cache-first + background revalidate.
        event.respondWith(
            caches.match(event.request).then(cached => {
                const fresh = fetch(event.request).then(putInCache).catch(() => null);
                return cached || fresh.then(r => r || new Response('', { status: 504 }));
            })
        );
        return;
    }

    // Navigations, kb json, fonts: network (3s) first, cache fallback.
    event.respondWith(
        networkWithTimeout(event.request, 3000)
            .then(putInCache)
            .catch(() => caches.match(event.request)
                .then(cached => cached || new Response('', { status: 504 })))
    );
});
