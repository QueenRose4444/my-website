// ================================================
// settings-hub.js — the Settings drawer: a hub of rows, each with a live
// status, each opening its section in place. Back (the arrow, Escape, or the
// phone's Back key, which the app turns into Escape) steps up one level: a
// sub-screen to its section, a section to the hub, the hub closes the drawer.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { $, $$, escapeHtml } = window.UI;
    const K = window.SettingsUI;

    const GITHUB = '<svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14" aria-hidden="true"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.55v-2.15c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.75 2.69 1.25 3.34.95.1-.74.4-1.25.72-1.53-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.78 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.66.41.35.77 1.05.77 2.12v3.14c0 .3.21.66.8.55A10.52 10.52 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>';

    /** The hub: three panels, the sections people come back to first. */
    function hubHtml(S) {
        const groups = [];
        K.sections.forEach(s => { (groups[s.group] = groups[s.group] || []).push(s); });
        return `<div class="set-hub">${groups.filter(Boolean).map(g => `
            <div class="hub-panel">${g.map(s => `
                <button type="button" class="hub-row" data-go="${escapeHtml(s.id)}">
                    <span class="hub-icon">${K.ICONS[s.icon] || ''}</span>
                    <span class="hub-text"><span class="hub-title">${escapeHtml(s.title)}</span>
                        <span class="hub-status" data-status="${escapeHtml(s.id)}">${escapeHtml(s.status(S))}</span></span>
                    ${K.ICONS.chevR}
                </button>`).join('')}
            </div>`).join('')}
        </div>
        <div class="drawer-foot">
            <a href="${escapeHtml(D.REPO_URL)}" target="_blank" rel="noopener">${GITHUB} View source on GitHub</a>
            <a href="${escapeHtml(D.PRIVACY_URL)}" target="_blank" rel="noopener" id="privacyLink">Privacy policy</a>
            <p class="hub-free">Free, no account needed. Signing in only adds sync.</p>
        </div>`;
    }

    /**
     * Open Settings. `path` opens straight at a section or one of its sub-screens
     * ('reminders', 'reminders/advanced'); Back still steps up through each level.
     * @param {string} [path]
     */
    function settingsDrawer(path) {
        const S = window.Store;
        const back = document.createElement('div');
        back.className = 'drawer-back';
        const drawer = document.createElement('div');
        drawer.className = 'drawer';
        // A dialog, like the sheets: named by its heading (which is redrawn with the rest,
        // so the id is on the heading each time), focus moves in, Tab stays in, and focus
        // goes back to the control that opened it.
        drawer.setAttribute('role', 'dialog');
        drawer.setAttribute('aria-modal', 'true');
        drawer.setAttribute('aria-labelledby', 'drawerTitle');
        drawer.tabIndex = -1;
        const opener = /** @type {HTMLElement|null} */ (document.activeElement);
        document.body.appendChild(back);
        document.body.appendChild(drawer);

        /** Where the drawer is: [] is the hub; each entry a full path ('reminders/advanced'). */
        let stack = [];
        /** The scroll position of each level left behind, so coming back lands where it was. */
        const scrolls = [];
        const helpOpen = new Set();

        /** A field being typed in saves on `change`, which a browser may not fire for a
         *  field that is removed: leaving it first commits what was typed. */
        const commit = () => {
            const a = /** @type {HTMLElement|null} */ (document.activeElement);
            if (a && drawer.contains(a) && a.matches('input, textarea, select')) a.blur();
        };
        const close = () => {
            commit();
            back.remove(); drawer.remove(); document.removeEventListener('keydown', onKey, true);
            if (opener && opener.isConnected && typeof opener.focus === 'function') {
                try { opener.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
            }
        };
        // A level opened: its heading takes focus, so a screen reader reads where it is.
        // A level returned to: the row that was opened.
        const focusFirst = (sel) => {
            const el = /** @type {HTMLElement|null} */ (sel && drawer.querySelector(sel))
                || /** @type {HTMLElement|null} */ (drawer.querySelector('#drawerTitle'))
                || /** @type {HTMLElement|null} */ (drawer.querySelector('[data-act="close"]'));
            try { (el || drawer).focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        };
        /** One level down: a section from the hub, or a sub-screen from its section. */
        const go = (p) => {
            commit();
            scrolls.push(drawer.scrollTop);
            stack.push(p);
            draw();
            drawer.scrollTop = 0;
            focusFirst(null);
            entered();
        };
        /** Tell a section it was opened. */
        const entered = () => {
            const sec = K.section(stack[stack.length - 1]);
            if (sec && sec.enter) sec.enter(ctx);
        };
        /** One level up; from the hub, close. Focus goes to the row that was opened. */
        const up = () => {
            if (!stack.length) { close(); return; }
            commit();
            const left = stack.pop();
            draw();
            drawer.scrollTop = scrolls.pop() || 0;
            focusFirst(`[data-go="${CSS.escape(left)}"]`);
        };

        // Escape steps up one level, as it closes a dialog; a dialog opened from inside
        // the drawer takes the key first (it is in front, and it handles its own). Tab
        // is kept inside the drawer the same way: a dialog over it does its own trapping.
        const onKey = e => {
            if (document.querySelector('.modal-back, .modal')) return;
            if (e.key === 'Escape') { e.preventDefault(); up(); }
            else if (e.key === 'Tab') window.UI.trapTab(e, drawer);
        };
        // capture: runs before the page's own Escape handler closes a dialog, so the
        // dialog's presence is still seen here
        document.addEventListener('keydown', onKey, true);
        back.addEventListener('click', close);

        const ctx = {
            S, helpOpen, close, go, up,
            /** Redraw where it is, keeping keyboard focus on the same control. */
            render: () => window.UI.keepFocus(drawer, draw),
            get set() { return S.state.settings; },
            drawer,
        };

        /** The current level's title and markup. */
        function current() {
            const p = stack[stack.length - 1];
            if (!p) return { title: 'Settings', html: hubHtml(S) };
            const [id, ...rest] = p.split('/');
            const sec = K.section(id);
            const v = sec && sec.view(ctx, rest.join('/'));
            // a sub-screen that no longer exists (a time of day just removed): its parent
            if (!v) { stack.pop(); scrolls.pop(); return current(); }
            return v;
        }

        function draw() {
            const v = current();
            const backTo = stack.length > 1 ? titleOf(stack[stack.length - 2]) : 'Settings';
            drawer.innerHTML = `
                <div class="drawer-head">
                    ${stack.length ? `<button type="button" class="icon-btn dh-back" data-back aria-label="Back to ${escapeHtml(backTo)}">${K.ICONS.back}</button>` : ''}
                    <h2 id="drawerTitle" tabindex="-1">${escapeHtml(v.title)}</h2>
                    <button type="button" class="icon-btn" data-act="close" aria-label="Close settings">${window.UI.Icons.close}</button>
                </div>
                <div class="set-body" data-level="${escapeHtml(stack[stack.length - 1] || 'hub')}">${v.html}</div>`;
            bindCommon();
            if (v.bind) v.bind(ctx);
        }
        /** The title of a level, for the back button's name. */
        function titleOf(p) {
            const [id, ...rest] = p.split('/');
            const sec = K.section(id);
            if (!sec) return 'Settings';
            if (!rest.length) return sec.title;
            const v = sec.view(ctx, rest.join('/'));
            return v ? v.title : sec.title;
        }

        /** The controls every section shares: chips, switches, number fields, links, "i". */
        function bindCommon() {
            $('[data-act="close"]', drawer).addEventListener('click', close);
            const b = $('[data-back]', drawer);
            if (b) b.addEventListener('click', up);
            $$('[data-go]', drawer).forEach(el => el.addEventListener('click', () => go(el.dataset.go)));
            $$('[data-info]', drawer).forEach(el => el.addEventListener('click', () => {
                const id = el.dataset.info;
                if (helpOpen.has(id)) helpOpen.delete(id); else helpOpen.add(id);
                ctx.render();
            }));
            $$('[data-set]', drawer).forEach(el => el.addEventListener('click', () => {
                const key = el.dataset.set, val = el.dataset.val;
                S.update(s => K.applySet(s, key, val));
                // Choosing your own words with none written yet goes straight to writing them.
                if (key === 'painScale' && val === 'own' && !window.Pain.ownWords(S.state.settings)) window.Modals.painWords(ctx.render);
                if (key === 'theme' || key === 'accent' || key === 'textScale') window.App.applyTheme();
                ctx.render();
            }));
            $$('[data-toggle]', drawer).forEach(t => t.addEventListener('click', () => {
                S.update(s => { s.settings[t.dataset.toggle] = !s.settings[t.dataset.toggle]; });
                ctx.render();
            }));
            $$('[data-num]', drawer).forEach(inp => inp.addEventListener('change', () => {
                S.update(s => K.applyNum(s, inp.dataset.num, /** @type {HTMLInputElement} */ (inp).value));
            }));
        }

        // A path opens each level on the way, so Back steps up through them.
        const parts = String(path || '').split('/').filter(Boolean);
        parts.forEach((_, i) => {
            const p = parts.slice(0, i + 1).join('/');
            const [id, ...rest] = p.split('/');
            const sec = K.section(id);
            if (sec && sec.view(ctx, rest.join('/'))) stack.push(p);
        });
        draw();
        if (stack.length) focusFirst(null);
        else drawer.focus({ preventScroll: true });
        entered();
    }

    Object.assign(window.Modals = window.Modals || {}, { settingsDrawer });
})();
