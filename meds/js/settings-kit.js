// ================================================
// settings-kit.js — the parts every Settings section is built from: panels with
// their "i" help and scope tag, rows, chips, switches, links into a sub-screen,
// and the one place a chip, switch or number field writes its setting.
//
// Each section lives in its own settings-*.js file and registers itself here with
// SettingsUI.add(). A section gives:
//   id, title, icon, group (which panel of the hub it sits in), order
//   status(S)        the hub row's status line, built from the settings the
//                    section edits, so the two cannot disagree
//   view(ctx, sub)   { title, html, bind?(ctx) } for the section itself (sub = '')
//                    or one of its sub-screens (sub = 'advanced', 'period:morning', …)
//   enter(ctx)?      the section was just opened (not only redrawn)
// settings-hub.js draws the hub, opens a section in place, and steps back.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { escapeHtml } = window.UI;

    const svg = (inner) =>
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

    const ICONS = {
        info: svg('<circle cx="12" cy="12" r="9.5"/><path d="M12 16.5v-5M12 7.8h.01"/>'),
        bell: svg('<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>'),
        track: svg('<path d="M3 17l2 2 4-4"/><path d="M3 7l2 2 4-4"/><path d="M13 6h8M13 12h8M13 18h8"/>'),
        layout: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>'),
        palette: svg('<path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.5-.67 1.5-1.5 0-.4-.15-.74-.39-1.01-.24-.27-.39-.62-.39-1.01 0-.83.67-1.5 1.5-1.5H16c3.31 0 6-2.69 6-6 0-4.97-4.5-9-10-9z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>'),
        user: svg('<circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/>'),
        globe: svg('<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5a14.5 14.5 0 0 1 4 9.5 14.5 14.5 0 0 1-4 9.5 14.5 14.5 0 0 1-4-9.5 14.5 14.5 0 0 1 4-9.5z"/>'),
        chevR: svg('<path d="M9 18l6-6-6-6"/>'),
        back: svg('<path d="M15 18l-6-6 6-6"/>'),
        plus: svg('<path d="M12 5v14M5 12h14"/>'),
    };

    /** Where a per-device setting lives, in words: a phone says "this phone". */
    function here() {
        const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
        return coarse || window.innerWidth <= 720 ? 'this phone' : 'this device';
    }
    /** The words for a scope: 'device' settings stay on this phone, 'account' ones sync. */
    const scopeWords = scope => scope === 'device' ? here() : scope === 'account' ? 'your account' : '';

    const esc = escapeHtml;

    /** A choice chip that writes `key` = `val` (see applySet). */
    function chip(key, val, label, cur) {
        return `<button type="button" class="chip ${String(cur) === String(val) ? 'active' : ''}" data-set="${esc(key)}" data-val="${esc(String(val))}">${label}</button>`;
    }
    /**
     * An on/off switch that flips the boolean `key`. Drawn as a switch with its state and
     * a tab stop, so a redraw never finds it without one; ui.js names it from its row.
     */
    function toggle(key, on) {
        return `<div class="toggle ${on ? 'on' : ''}" data-toggle="${esc(key)}" role="switch" tabindex="0" aria-checked="${!!on}"></div>`;
    }
    /**
     * A row: a short label (and an optional one-line note under it) with its control.
     * @param {string} label  HTML
     * @param {string} control  HTML
     * @param {{ id?: string, note?: string }} [opts]
     */
    function row(label, control, opts) {
        const o = opts || {};
        return `<div class="setting-row"${o.id ? ` id="${esc(o.id)}"` : ''}>
            <span class="sr-text"><span class="sr-sub">${label}</span>${o.note ? `<span class="sr-note">${o.note}</span>` : ''}</span>
            ${control}</div>`;
    }
    /** A row whose control is a line of chips; wide chip sets go under the label. */
    function chipRow(label, chips, opts) {
        const o = opts || {};
        const id = o.id ? ` id="${esc(o.id)}"` : '';
        // no label: the panel's heading already says what the chips choose
        if (!label) return `<div class="setting-row chips-row"${id}><div class="chip-grp">${chips}</div>${o.note ? `<span class="sr-note">${o.note}</span>` : ''}</div>`;
        return `<div class="setting-row chips-row"${id}>
            <span class="sr-text"><span class="sr-sub">${label}</span>${o.note ? `<span class="sr-note">${o.note}</span>` : ''}</span>
            <div class="chip-grp">${chips}</div></div>`;
    }
    /**
     * A row that opens a sub-screen: a title, its live status, a chevron.
     * @param {string} path   where it goes (data-go)
     * @param {string} title  HTML
     * @param {string} status HTML
     * @param {{ right?: string, id?: string }} [opts]
     */
    function link(path, title, status, opts) {
        const o = opts || {};
        return `<button type="button" class="set-link" data-go="${esc(path)}"${o.id ? ` id="${esc(o.id)}"` : ''}>
            <span class="sl-text"><span class="sl-title">${title}</span>${status ? `<span class="sl-status">${status}</span>` : ''}</span>
            ${o.right ? `<span class="sl-right">${o.right}</span>` : ''}${ICONS.chevR}</button>`;
    }
    /**
     * A panel of a section: its small heading, the scope tag ("this phone" / "your
     * account"), an "i" that folds out the longer explanation, then its rows. The
     * help stays folded until asked for; ctx.helpOpen remembers which are open while
     * the drawer is.
     * @param {any} ctx
     * @param {{ id: string, label: string, scope?: string, help?: string, body: string, cls?: string }} p
     */
    function panel(ctx, p) {
        const open = !!(p.help && ctx.helpOpen.has(p.id));
        const scope = scopeWords(p.scope);
        return `<div class="setting-block set-panel${p.cls ? ' ' + p.cls : ''}" id="${esc(p.id)}">
            <div class="sr-head">
                <h3 class="sr-label">${esc(p.label)}</h3>
                ${scope ? `<span class="scope-tag" data-scope="${esc(p.scope)}">${esc(scope)}</span>` : ''}
                ${p.help ? `<button type="button" class="icon-btn set-info" data-info="${esc(p.id)}" aria-expanded="${open}" aria-controls="${esc(p.id)}-help" aria-label="About ${esc(p.label)}">${ICONS.info}</button>` : ''}
            </div>
            ${p.help ? `<div class="set-help" id="${esc(p.id)}-help"${open ? '' : ' hidden'}>${p.help}</div>` : ''}
            ${p.body}
        </div>`;
    }

    // ------------------------------------------------
    // Writing a setting
    // ------------------------------------------------
    /**
     * A chip's write: `key` = `val`, through the one rule each special key has.
     * Called inside Store.update.
     */
    function applySet(s, key, val) {
        // a mode also switches on the parts it uses: one rule, in MedData
        if (key === 'quickMode') D.applyQuickMode(s.settings, val);
        // The choices other than the DVPRS are all the plain 0-10: bare, with a
        // published set of descriptions on it, or with the person's own.
        else if (key === 'painScale') {
            s.settings.painScale = val === 'dvprs' ? 'dvprs' : 'nrs';
            s.settings.painOwnWords = val === 'own';
            s.settings.painWordSet = window.Pain.WORD_SETS[val] ? val : '';
            s.settings.painScaleChosen = true;
        }
        else s.settings[key] = val;
    }
    /** A number field's write. Weights are typed in the chosen unit and kept in kg. */
    function applyNum(s, key, raw) {
        const v = parseFloat(raw);
        if (isNaN(v)) { s.settings[key] = null; return; }
        if (key === 'goalKg' || key === 'startKg') {
            const u = s.settings.weightUnit;
            s.settings[key] = u === 'lbs' ? D.lbsToKg(v) : u === 'st-lbs' ? v * 14 / 2.20462 : v;
        } else s.settings[key] = v;
    }

    // ------------------------------------------------
    // Sections
    // ------------------------------------------------
    /** @type {any[]} */
    const sections = [];
    function add(section) {
        sections.push(section);
        sections.sort((a, b) => (a.group - b.group) || (a.order - b.order));
    }
    const section = id => sections.find(s => s.id === id) || null;
    /** A section's status line, as its hub row shows it. */
    function status(id, S) {
        const s = section(id);
        return s ? s.status(S || window.Store) : '';
    }

    window.SettingsUI = { ICONS, here, scopeWords, chip, toggle, row, chipRow, link, panel, applySet, applyNum,
        add, sections, section, status, esc };
})();
