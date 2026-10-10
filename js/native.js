/* native.js — the small set of iOS behaviours the screens are built from: bottom
   sheets (drag to dismiss), a pushed detail page (edge-swipe back), keyboard-aware
   docking, an action-sheet confirmation, and haptics via the iOS wrapper. */

const Haptics = {
    // The iOS wrapper registers `zenbotHaptics`; in a browser these are no-ops.
    _post(kind) {
        try { window.webkit?.messageHandlers?.zenbotHaptics?.postMessage(kind); } catch (e) {}
    },
    selection() { this._post('selection'); },
    light() { this._post('light'); },
    medium() { this._post('medium'); },
    success() { this._post('success'); },
};

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const Sheets = {
    _stack: [],
    CLOSE_MS: 420,

    isOpen(id) {
        return this._stack.some(el => el.id === id);
    },

    open(id, { onClose = null } = {}) {
        const el = document.getElementById(id);
        if (!el || this._stack.includes(el)) return;
        clearTimeout(el._hideTimer);
        el.hidden = false;
        el.style.removeProperty('--drag-y');
        el._onClose = onClose;
        this._stack.push(el);
        document.body.classList.add('sheet-open');
        void el.offsetHeight; // commit the closed position so the slide-up animates
        el.classList.add('is-open');
        const body = el.querySelector('.sheet-body');
        if (body) body.scrollTop = 0;
    },

    close(target, { instant = false } = {}) {
        const el = typeof target === 'string' ? document.getElementById(target) : target;
        if (!el || !this._stack.includes(el)) return;
        this._stack = this._stack.filter(s => s !== el);
        if (el.contains(document.activeElement)) document.activeElement.blur();
        el.classList.remove('is-open', 'is-dragging');
        el.style.removeProperty('--drag-y');
        const hide = () => { if (!el.classList.contains('is-open')) el.hidden = true; };
        if (instant || reduceMotion()) hide();
        else el._hideTimer = setTimeout(hide, this.CLOSE_MS);
        if (!this._stack.length) document.body.classList.remove('sheet-open');
        const cb = el._onClose;
        el._onClose = null;
        if (cb) cb();
    },

    closeAll(options) {
        [...this._stack].reverse().forEach(el => this.close(el, options));
    },

    init() {
        document.addEventListener('click', (e) => {
            const dismiss = e.target.closest('[data-sheet-dismiss]');
            if (dismiss) this.close(dismiss.closest('.sheet'));
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this._stack.length) {
                e.stopPropagation();
                this.close(this._stack[this._stack.length - 1]);
            }
        }, true);
        document.querySelectorAll('.sheet').forEach(sheet => this._enableDrag(sheet));
    },

    // Pull a sheet down by its header, or by its content once that is scrolled to the top.
    _enableDrag(sheet) {
        const panel = sheet.querySelector('.sheet-panel');
        if (!panel) return;
        let startY = 0, lastY = 0, lastT = 0, velocity = 0, dragging = false, eligible = false;
        panel.addEventListener('touchstart', (e) => {
            if (e.touches.length !== 1) return;
            const body = sheet.querySelector('.sheet-body');
            const inHeader = !!e.target.closest('.sheet-header, .sheet-grabber');
            const inField = !!e.target.closest('input, textarea, select');
            eligible = inHeader || (!inField && body && body.contains(e.target) && body.scrollTop <= 0);
            startY = lastY = e.touches[0].clientY;
            lastT = e.timeStamp;
            velocity = 0;
            dragging = false;
        }, { passive: true });
        panel.addEventListener('touchmove', (e) => {
            if (!eligible) return;
            const y = e.touches[0].clientY;
            const dy = y - startY;
            if (!dragging) {
                if (dy < 6) { if (dy < -4) eligible = false; return; }
                dragging = true;
                sheet.classList.add('is-dragging');
            }
            e.preventDefault();
            const dt = Math.max(1, e.timeStamp - lastT);
            velocity = (y - lastY) / dt;
            lastY = y;
            lastT = e.timeStamp;
            sheet.style.setProperty('--drag-y', `${Math.max(0, dy)}px`);
        }, { passive: false });
        const end = () => {
            if (!dragging) return;
            dragging = false;
            sheet.classList.remove('is-dragging');
            const dy = lastY - startY;
            if (dy > Math.min(140, panel.offsetHeight * 0.3) || velocity > 0.6) {
                this.close(sheet);
            } else {
                sheet.style.removeProperty('--drag-y');
            }
        };
        panel.addEventListener('touchend', end);
        panel.addEventListener('touchcancel', end);
    },
};

/* A detail page pushed over a tab (slides in from the right, edge-swipe to go back). */
const PushPage = {
    open(id) {
        const el = document.getElementById(id);
        if (!el) return;
        clearTimeout(el._hideTimer);
        el.hidden = false;
        el.scrollTop = 0;
        el.style.removeProperty('transform');
        void el.offsetHeight;
        el.classList.add('is-open');
        document.body.classList.add('push-open');
        if (!el._swipeReady) { this._enableEdgeSwipe(el); el._swipeReady = true; }
    },

    close(id, { instant = false } = {}) {
        const el = document.getElementById(id);
        if (!el || el.hidden) return;
        el.classList.remove('is-open');
        el.style.removeProperty('transform');
        el.style.removeProperty('transition');
        document.body.classList.remove('push-open');
        const hide = () => { if (!el.classList.contains('is-open')) el.hidden = true; };
        if (instant || reduceMotion()) hide();
        else el._hideTimer = setTimeout(hide, 440);
    },

    isOpen(id) {
        const el = document.getElementById(id);
        return !!el && el.classList.contains('is-open');
    },

    _enableEdgeSwipe(el) {
        let startX = 0, startY = 0, dx = 0, tracking = false, decided = false, lastX = 0, lastT = 0, v = 0;
        el.addEventListener('touchstart', (e) => {
            const t = e.touches[0];
            tracking = e.touches.length === 1 && t.clientX < 28;
            decided = false;
            startX = lastX = t.clientX;
            startY = t.clientY;
            lastT = e.timeStamp;
            dx = 0;
            v = 0;
        }, { passive: true });
        el.addEventListener('touchmove', (e) => {
            if (!tracking) return;
            const t = e.touches[0];
            if (!decided) {
                if (Math.abs(t.clientY - startY) > Math.abs(t.clientX - startX)) { tracking = false; return; }
                decided = true;
                el.style.transition = 'none';
            }
            e.preventDefault();
            dx = Math.max(0, t.clientX - startX);
            v = (t.clientX - lastX) / Math.max(1, e.timeStamp - lastT);
            lastX = t.clientX;
            lastT = e.timeStamp;
            el.style.transform = `translate3d(${dx}px, 0, 0)`;
        }, { passive: false });
        const end = () => {
            if (!tracking || !decided) return;
            tracking = false;
            el.style.removeProperty('transition');
            if (dx > window.innerWidth * 0.35 || v > 0.5) {
                el.style.transform = 'translate3d(100%, 0, 0)';
                this.close(el.id);
            } else {
                el.style.removeProperty('transform');
            }
        };
        el.addEventListener('touchend', end);
        el.addEventListener('touchcancel', end);
    },
};

/* Tracks the on-screen keyboard so docked composers sit on top of it and the tab
   bar steps aside, as in a native app. */
const Keyboard = {
    /* Two ways a keyboard shows up: the iOS wrapper shrinks the whole web view above
       it (window.innerHeight drops; fixed bars already clear it), while a browser
       overlays it (the visual viewport shrinks; --kb lifts docked bars by its height). */
    _fullHeight: 0,
    _width: 0,

    init() {
        const vv = window.visualViewport;
        const update = () => {
            if (window.innerWidth !== this._width) {
                this._width = window.innerWidth;
                this._fullHeight = 0;
            }
            this._fullHeight = Math.max(this._fullHeight, window.innerHeight);
            const focused = document.activeElement;
            const typing = !!focused && focused.matches('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea');
            const overlay = vv ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
            const resized = this._fullHeight - window.innerHeight;
            document.documentElement.style.setProperty('--kb', `${overlay}px`);
            document.body.classList.toggle('keyboard-open', typing && (overlay > 80 || resized > 80));
        };
        if (vv) {
            vv.addEventListener('resize', update);
            vv.addEventListener('scroll', update);
        }
        window.addEventListener('resize', update);
        document.addEventListener('focusin', () => requestAnimationFrame(update));
        document.addEventListener('focusout', () => setTimeout(update, 60));
        update();
    },
};

/* Action-sheet confirmation; resolves true only when the action is chosen. */
function confirmAction({ title, message = '', confirmLabel, destructive = false }) {
    return new Promise(resolve => {
        document.getElementById('confirmTitle').textContent = title;
        document.getElementById('confirmMessage').textContent = message;
        const ok = document.getElementById('confirmOk');
        ok.textContent = confirmLabel;
        ok.classList.toggle('is-destructive', destructive);
        let confirmed = false;
        const onOk = () => { confirmed = true; Sheets.close('confirmSheet'); };
        ok.addEventListener('click', onOk, { once: true });
        Sheets.open('confirmSheet', {
            onClose: () => {
                ok.removeEventListener('click', onOk);
                resolve(confirmed);
            },
        });
    });
}

/* Textareas that grow with their content, up to their CSS max-height. */
function autoGrow(textarea) {
    textarea.style.height = 'auto';
    const max = parseFloat(getComputedStyle(textarea).maxHeight) || 132;
    textarea.style.height = `${Math.min(textarea.scrollHeight, max)}px`;
}
