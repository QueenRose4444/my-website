// ================================================
// log-page.js — the Log page, opened by the Log button (the centre of the phone's
// bottom bar, the Log button in the desktop bar). In order: what to take now, each
// with its main buttons; what is coming up, in words, with no button; as-needed meds,
// the only rows with a one-press "Log now"; tiles for everything else; and a line
// for stopped meds. Back (the arrow, Escape, or the phone's Back key, which the app
// sends here) returns to the page it was opened from.
//
// The rules live where they always did: which doses are due and what one press may
// log come from DueNow (due-now.js), "Log now" and the dose form from Modals
// (modals-log.js). This file only lays them out and routes the presses.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml, toast, todayYmd, openModal, whenAgo } = window.UI;
    const S = () => window.Store;
    const M = () => window.Modals;
    const DN = () => window.DueNow;

    const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
    const PAGE_NAMES = { dashboard: 'Home', history: 'History', calendar: 'Calendar', meds: 'Meds', labs: 'Blood tests' };

    /** What is being tracked, the four things the page can offer. */
    function tracked() {
        const set = S().state.settings;
        return {
            meds: set.medsTrackingEnabled !== false,
            weight: set.weightTrackingEnabled !== false,
            pain: !!set.painTrackingEnabled,
            labs: !!set.labsTrackingEnabled && !!(M() && M().logLab),
        };
    }

    /** Is there anything for the page to offer? (With nothing tracked it would be empty.) */
    function hasAnything() {
        const t = tracked();
        return t.meds || t.weight || t.pain || t.labs;
    }

    /**
     * May the page open? With nothing tracked it says so; with medications the only
     * thing tracked and none added yet, Add medication opens instead.
     */
    function canOpen() {
        const t = tracked();
        if (!t.meds && !t.weight && !t.pain && !t.labs) { toast('Turn on something to track in Settings'); return false; }
        const live = t.meds ? S().activeMeds() : [];
        const stopped = t.meds ? S().state.meds.filter(m => m.stoppedAt) : [];
        if (!live.length && !stopped.length && !t.weight && !t.pain && !t.labs) { M().addMed(); return false; }
        return true;
    }

    const dot = m => `<span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}" aria-hidden="true"></span>`;
    const CHEV = '<span class="log-chev" aria-hidden="true">›</span>';

    /** "9:00 AM" today, "Mon 9:00 AM" this week, "5 Jan 9:00 AM" later. */
    function clockText(ts, now, set) {
        const time = D.fmtTime(ts, set);
        const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
        const days = Math.round((new Date(ts).setHours(0, 0, 0, 0) - d0.getTime()) / 86400000);
        if (days <= 0) return time;
        if (days < 7) return `${new Date(ts).toLocaleDateString('en', { weekday: 'short' })} ${time}`;
        return `${D.fmtDateShort(ts)} ${time}`;
    }

    /**
     * Coming up: every scheduled med not under Take now, soonest first, meds due together
     * in one row (the same rule as Home's Next line). Meds due at the same time keep the
     * order meds are picked in (`meds` comes in it); meds with no dose yet come last.
     * @returns {Array<{ts:number, nd:any, meds:any[]}>}
     */
    function comingUp(meds, now) {
        const timed = [], none = [];
        for (const med of meds) {
            const nd = DN().slotNd(med, now);
            const ts = nd ? new Date(nd.date).getTime() : NaN;
            if (Number.isFinite(ts)) timed.push({ med, nd, ts }); else none.push(med);
        }
        const rank = m => meds.indexOf(m);
        timed.sort((a, b) => a.ts - b.ts || rank(a.med) - rank(b.med));
        const groups = [];
        for (const x of timed) {
            const g = groups.find(gr => DN().sameSlot(gr.first, x));
            if (g) g.meds.push(x.med); else groups.push({ first: x, ts: x.ts, nd: x.nd, meds: [x.med] });
        }
        return groups.map(g => ({ ts: g.ts, nd: g.nd, meds: g.meds.sort((a, b) => rank(a) - rank(b)) }))
            .concat(none.map(m => ({ ts: NaN, nd: null, meds: [m] })));
    }

    /** One Coming up row: a single med is one button; meds due together share the
     *  when and each keep their own button, so each opens its own form. */
    function upRowHtml(g, now, set) {
        let words = 'no doses yet', clock = '';
        if (g.nd) {
            words = DN().whenWords(g.ts, now, g.nd.periodName);
            const anchor = D.anchorLabel(g.nd.anchor);
            if (anchor) words += ` · ${anchor}`;
            clock = clockText(g.ts, now, set);
        }
        const when = `<span class="log-sub">${escapeHtml(words)}</span>`;
        const clockHtml = clock ? `<span class="log-clock">${escapeHtml(clock)}</span>` : '';
        if (g.meds.length === 1) {
            const m = g.meds[0];
            return `<button type="button" class="log-row log-up" data-log-up="${escapeHtml(m.id)}" title="Open the dose form">
                ${dot(m)}<span class="log-text"><span class="log-name">${escapeHtml(m.name)}</span>${when}</span>${clockHtml}${CHEV}</button>`;
        }
        const ids = g.meds.map(m => m.id).join(' ');
        return `<div class="log-row log-up-group" data-log-up-group="${escapeHtml(ids)}" role="group"
                aria-label="${escapeHtml(`${g.meds.map(m => m.name).join(', ')}: ${words}${clock ? ', ' + clock : ''}`)}">
            <div class="log-up-when">${when}${clockHtml}</div>
            ${g.meds.map(m => `<button type="button" class="log-up log-up-one" data-log-up="${escapeHtml(m.id)}" title="Open the dose form">
                ${dot(m)}<span class="log-name">${escapeHtml(m.name)}</span>${CHEV}</button>`).join('')}
        </div>`;
    }

    /** An as-needed row: the name opens the form (another amount, another time);
     *  "Log now" logs the usual amount at once, when one press may. */
    function prnRowHtml(m) {
        const st = S().state;
        const nd = M().slotOf ? M().slotOf(m) : null;
        const dose = M().usualDose(m, nd);
        const last = S().medDoses(m.id).find(x => !x.estimated);
        const parts = [];
        if (dose != null) parts.push(D.fmtDoseCount(m, dose, st.pens));
        parts.push(last ? `last ${whenAgo(last.timestamp)}` : 'as needed');
        const id = escapeHtml(m.id);
        const what = dose != null ? escapeHtml(D.fmtDoseCount(m, dose, st.pens)) : '';
        // with no usual amount yet there is nothing to log in one press: the row is just
        // the way to the form, its chevron inside it
        return `<div class="log-row log-prn" data-log-prn="${id}">
            <button type="button" class="log-open" data-log-open="${id}" title="Open the dose form: another amount or time">
                ${dot(m)}<span class="log-text"><span class="log-name">${escapeHtml(m.name)}</span>
                <span class="log-sub">${escapeHtml(parts.join(' · '))}</span></span>${dose != null ? '' : CHEV}</button>
            ${dose != null ? `<button type="button" class="btn log-now" data-log-now="${id}" title="Logs ${what} at the time you press"
                aria-label="Log ${what} of ${escapeHtml(m.name)} now">Log now</button>` : ''}
        </div>`;
    }

    function tile(key, icon, title, sub, subCls) {
        return `<button type="button" class="log-tile" data-log-tile="${key}">${icon}
            <span class="log-tile-title">${escapeHtml(title)}</span>
            <span class="log-tile-sub${subCls ? ' ' + subCls : ''}">${escapeHtml(sub)}</span></button>`;
    }

    function tilesHtml(t, live, stopped) {
        const st = S().state, set = st.settings;
        const out = [];
        if (t.weight) {
            const ws = S().sortedWeights();
            const w = ws[ws.length - 1];
            out.push(tile('weight', Icons.scale, 'Weight', w ? `last ${whenAgo(w.timestamp)}` : 'nothing logged yet'));
        }
        if (t.meds) {
            // scheduled doses with nothing logged in the last 7 days, across every med
            const missed = M().missedCount();
            if (missed) out.push(tile('missed', Icons.history, 'Missed doses', `${missed} in 7 days`, 'txt-danger'));
            if (live.length || stopped.length) out.push(tile('earlier', CLOCK, 'Earlier dose', 'any med, any time'));
            else out.push(tile('addmed', Icons.plus, 'Add a medication', 'to log its doses'));
        }
        if (t.pain) {
            out.push(tile('pain', Icons.pain, 'Pain', 'how it is now'));
            if (set.painScale === 'dvprs' && window.Pain && !window.Pain.checkinDoneOn(st.pains, todayYmd()))
                out.push(tile('checkin', Icons.check, 'Daily check-in', 'not done today'));
        }
        if (t.labs) out.push(tile('labs', window.LabsView ? window.LabsView.flask : Icons.chart, 'Blood test', 'add a result'));
        return out.join('');
    }

    const section = (key, title, body) => `<section class="log-sec" data-log-sec="${key}" aria-labelledby="logSec-${key}">
            <h2 class="log-sec-title" id="logSec-${key}">${escapeHtml(title)}</h2>${body}</section>`;

    /** Draw the page into `main`. Called by App.render, inside UI.keepFocus. */
    function render(main) {
        const st = S().state, set = st.settings, now = Date.now();
        const t = tracked();
        const live = t.meds ? D.orderMedsForPicker(S().activeMeds(), st.shots, set, undefined, st.skips) : [];
        const stopped = t.meds ? st.meds.filter(m => m.stoppedAt) : [];
        const take = t.meds ? DN().takeNowHtml(now) : { html: '', ids: [] };
        const listed = new Set(take.ids);
        const up = comingUp(live.filter(m => !D.isPRN(m) && !listed.has(m.id)), now);
        const prn = live.filter(m => D.isPRN(m));
        const tiles = tilesHtml(t, live, stopped);
        // where Back goes: the page it came from, while that page can still be shown
        const to = backTarget();
        const backMed = to === 'med' ? st.meds.find(m => m.id === window.App.medId) : null;
        const from = backMed ? backMed.name : PAGE_NAMES[to] || 'Home';
        const date = D.fmtDayLong(now, set);

        const html = `<div class="log-page" data-log-page>
            <div class="log-head">
                <button type="button" class="icon-btn log-back" data-log-back aria-label="Back to ${escapeHtml(from)}" title="Back to ${escapeHtml(from)}">${Icons.chevL}</button>
                <div class="log-head-text">
                    <h1 class="log-title" id="logTitle" tabindex="-1">Log</h1>
                    <div class="log-date">${escapeHtml(date)}, ${escapeHtml(D.fmtTime(now, set))}</div>
                </div>
            </div>
            ${take.html ? section('take', 'Take now', `<div class="card log-card log-take">${take.html}</div>`) : ''}
            ${up.length ? section('up', 'Coming up', `<div class="card log-card log-list">${up.map(g => upRowHtml(g, now, set)).join('')}</div>`) : ''}
            ${prn.length ? section('prn', 'As needed', `<div class="card log-card log-list">${prn.map(m => prnRowHtml(m)).join('')}</div>`) : ''}
            ${tiles ? section('else', 'Something else', `<div class="log-tiles">${tiles}</div>`) : ''}
            ${stopped.length ? `<p class="log-stopped" data-log-stopped-line>Stopped: ${stopped.map(m => escapeHtml(m.name)).join(', ')}.
                <button type="button" class="link log-stopped-btn" data-log-stopped>Log a dose anyway</button></p>` : ''}
        </div>`;
        DN().holdIfMoved(main.querySelector('[data-log-page]'), html);
        main.innerHTML = html;
    }

    /** Pick a med, then its form: "Earlier dose" (any med) or a stopped one. */
    function pickMed(kind) {
        const st = S().state;
        const stopped = st.meds.filter(m => m.stoppedAt);
        // in the order meds are picked in (Settings, What I track), stopped ones last
        const meds = kind === 'stopped' ? stopped
            : D.orderMedsForPicker(S().activeMeds(), st.shots, st.settings, undefined, st.skips).concat(stopped);
        /** "1 tablet · as needed": the amount usually logged (left out when there is none), and what kind of med */
        const subOf = m => {
            const dose = M().usualDose(m, M().slotOf(m));
            return [dose != null ? D.fmtDoseCount(m, dose, st.pens) : '', m.stoppedAt ? 'stopped' : D.isPRN(m) ? 'as needed' : '']
                .filter(Boolean).join(' · ');
        };
        const go = id => M().logDose(null, kind === 'stopped' ? { medId: id } : { medId: id, date: todayYmd() });
        if (meds.length === 1) { go(meds[0].id); return; }
        openModal({
            title: kind === 'stopped' ? 'Log a stopped medication' : 'Earlier dose',
            sub: 'Which medication?',
            bodyHtml: `<div class="log-pick-list">${meds.map(m => `<button type="button" class="log-row log-pick" data-log-pick="${escapeHtml(m.id)}">
                ${dot(m)}<span class="log-text"><span class="log-name">${escapeHtml(m.name)}</span>
                ${subOf(m) ? `<span class="log-sub">${escapeHtml(subOf(m))}</span>` : ''}</span>${CHEV}</button>`).join('')}</div>`,
            onMount(modal, close) {
                modal.addEventListener('click', e => {
                    const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-log-pick]'));
                    if (!b) return;
                    close();
                    go(b.dataset.logPick);
                });
            },
        });
    }

    // ------------------------------------------------ opening and leaving
    /** What had focus when the page opened (the Log button), to go back to. */
    let opener = null;

    function focusTitle() {
        const h = document.getElementById('logTitle');
        if (h) { try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }

    /** Open the Log page; it remembers the page it came from. */
    function open() {
        const A = window.App;
        if (A.page === 'log') { focusTitle(); return; }
        if (!canOpen()) return;
        const a = /** @type {HTMLElement|null} */ (document.activeElement);
        const main = document.getElementById('appMain');
        opener = a && a !== document.body && !(main && main.contains(a)) ? a : null;
        A.setPage('log');
        focusTitle();
    }

    /** Where Back goes: the page it was opened from, while that can still be shown; else Home. */
    function backTarget() {
        const A = window.App;
        return A.page === 'log' ? A.backFrom(A.logFrom) : A.logFrom && A.pageOn(A.logFrom) ? A.logFrom : 'dashboard';
    }

    /** Back to the page it was opened from (keeping that page's own Back as it was);
     *  focus goes back to the Log button. */
    function back() {
        const A = window.App;
        A.setPage(backTarget(), { back: true });
        const main = /** @type {HTMLElement} */ (document.getElementById('appMain'));
        const to = opener && opener.isConnected && opener.getClientRects().length ? opener : main;
        if (to === main && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
        try { to.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        opener = null;
    }

    // ------------------------------------------------ presses
    document.addEventListener('click', e => {
        const t = /** @type {HTMLElement} */ (e.target);
        if (!t || !t.closest || !t.closest('[data-log-page]')) return;
        const el = /** @type {HTMLElement|null} */ (t.closest('[data-log-back], [data-log-up], [data-log-open], [data-log-now], [data-log-tile], [data-log-stopped]'));
        if (!el) return;
        const d = el.dataset;
        if (d.logBack != null) { back(); return; }
        if (d.logUp) { M().logDose(null, { medId: d.logUp }); return; }
        if (d.logOpen) { M().logDose(null, { medId: d.logOpen }); return; }
        if (d.logNow) {
            // one press, or (a minimum gap, a daily limit) the form, which says why;
            // saving it there always records the dose
            if (DN().settling()) return;      // a second tap, just after a dose was logged
            if (M().logNow(d.logNow)) DN().settle();
            else M().logDose(null, { medId: d.logNow });
            return;
        }
        if (d.logStopped != null) { pickMed('stopped'); return; }
        switch (d.logTile) {
            case 'weight': M().logWeight(); break;
            case 'missed': M().catchUp(null); break;
            case 'earlier': pickMed('earlier'); break;
            case 'pain': M().logPain(); break;
            case 'checkin': M().painCheckin(); break;
            case 'labs': M().logLab(); break;
            case 'addmed': M().addMed(); break;
        }
    });

    // Escape (and the phone's Back key) returns to the page it came from. Capturing, so
    // a dialog or Settings over the page is seen while it is still open: it takes the
    // key itself. An open ⋯ menu takes it first (due-now.js, on window).
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || !window.App || window.App.page !== 'log') return;
        if (document.querySelector('[aria-modal="true"], .modal-back, .drawer')) return;
        e.preventDefault();
        back();
    }, true);

    // The page says what is due "now" and "in 40 min": redrawn each minute while it is
    // shown, unless a ⋯ menu is open or a dialog is over it.
    setInterval(() => {
        const A = window.App;
        if (!A || A.page !== 'log' || document.hidden) return;
        if (document.querySelector('.due-menu:not([hidden]), [aria-modal="true"], .modal-back, .drawer')) return;
        A.render();
    }, 60000);

    window.LogPage = { render, open, back, canOpen, hasAnything };
})();
