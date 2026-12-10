// ================================================
// due-now.js — the doses that are due, with one-press Taken and Skip
// Every medication whose next dose is due, overdue or coming up soon, in one
// list: on the dashboard and at the top of the Log sheet. Taken records the
// usual dose for that time; pressing the name opens the full form instead.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { escapeHtml } = window.UI;
    const S = () => window.Store;

    // How long before it is due a dose may be listed, in minutes. 90 is the most there
    // can be: the next-dose prediction counts a dose as "the 08:00 one" only when it
    // was taken within 90 minutes of 08:00, so anything earlier would be asked for again.
    const LEAD_CHOICES = [0, 30, 60, 90];

    /** @param {any} set */
    function config(set) {
        const lead = Number(set.dueSoonMin);
        return {
            on: set.dueNowList !== false && set.medsTrackingEnabled !== false,
            leadMin: LEAD_CHOICES.includes(lead) ? lead : 60,
            // One rule for "Taken", wherever it is pressed: on a reminder or here.
            takenAt: set.reminderTakenAt === 'tap' ? 'tap' : 'due',
        };
    }

    /**
     * The doses to list, soonest first.
     *
     *   status   'late' (see MedData.lateDoseStatus), 'due', or 'soon' (not due yet)
     *   canNow   one press may log it at this moment
     *   canThen  one press may log it at the time it was due
     *   takeAt   what a plain "Taken" records: the due time, or now (always now for a
     *            dose that is not due yet: a dose cannot be logged in the future)
     *
     * One press is refused when there is no usual dose to log, or when a dose at that
     * time would be inside the medication's minimum gap or over a daily limit. The row
     * then only opens the full form, which explains why.
     * @param {number} [now]
     */
    function items(now) {
        now = now || Date.now();
        const st = S().state, set = st.settings, cfg = config(set);
        if (!cfg.on) return [];
        const allMeds = st.meds.concat(st.trashedMeds || []);
        const out = [];
        for (const med of S().activeMeds()) {
            if (D.isPRN(med)) continue;          // as-needed: nothing is ever "due"
            const log = S().scheduleDoses(med.id);
            let nd = D.predictNextDose(med, log, set);
            if (!nd) continue;
            // The next dose after the last one logged may be days old. This list shows the
            // most recent slot that is due (today's), not the oldest; the missed ones
            // before it are in Missed doses (the same rule), and the row counts them.
            const missed = D.missedDoses(med, log, { now, days: 60, settings: set });
            let earlier = 0;
            if (missed.length) {
                const missedTs = new Set(missed.map(m => m.ts));
                const walked = log.slice();
                for (let i = 0; i < 400 && missedTs.has(new Date(nd.date).getTime()); i++) {
                    const due = new Date(nd.date).getTime(), dt = new Date(due);
                    const next = D.predictNextDose(med, [{ id: `due:${med.id}:${due}`, medId: med.id, timestamp: due,
                        date: D.ymd(dt), time: D.hm(dt), dose: nd.dose, estimated: true, missed: true }].concat(walked), set);
                    const nextTs = next ? new Date(next.date).getTime() : NaN;
                    // the newest missed slot stays here while nothing newer is due yet
                    if (!(nextTs > due) || nextTs > now) break;
                    walked.unshift({ id: `due:${med.id}:${due}`, medId: med.id, timestamp: due, date: D.ymd(dt), time: D.hm(dt),
                        dose: nd.dose, estimated: true, missed: true });
                    nd = next;
                }
                // counted over the same 7 days as the Missed doses list, so the two agree;
                // the slot shown here is not one of the "earlier" ones
                const sod = new Date(now); sod.setHours(0, 0, 0, 0);
                const from = D.addDays(sod, -7).getTime();
                const shownTs = new Date(nd.date).getTime();
                earlier = missed.filter(m => m.ts >= from && m.ts < shownTs).length;
            }
            const dueTs = new Date(nd.date).getTime();
            if (!Number.isFinite(dueTs) || dueTs - now > cfg.leadMin * 60000) continue;
            const late = D.lateDoseStatus(med, nd);
            const status = late ? 'late' : dueTs <= now ? 'due' : 'soon';
            const dose = Number(nd.dose) > 0 ? Number(nd.dose) : null;
            const fine = t => dose != null && !D.nextAllowedDose(med, S().medDoses(med.id), allMeds, st.shots, dose, t);
            out.push({
                med, nd, dueTs, dose, status, late, earlier,
                key: D.doseSlotKey(med, dueTs, nd.time),
                canNow: fine(now),
                canThen: status !== 'soon' && fine(dueTs),
                takeAt: status === 'soon' || cfg.takenAt === 'tap' ? 'now' : 'then',
            });
        }
        return out.sort((a, b) => a.dueTs - b.dueTs);
    }

    /** May a plain "Taken" be pressed for this one? */
    const plainOk = it => it.status !== 'late' && (it.takeAt === 'now' ? it.canNow : it.canThen);

    /**
     * Log one. `when`: 'now', 'then' (the time it was due), or nothing for the plain rule.
     * @returns {{id:string, at:number}|null} the dose that was written
     */
    function take(medId, when) {
        const now = Date.now();
        const it = items(now).find(x => x.med.id === medId);
        if (!it) return null;
        const mode = when === 'now' || when === 'then' ? when : it.takeAt;
        if (mode === 'then' ? !it.canThen : !it.canNow) return null;
        const at = mode === 'then' ? it.dueTs : now;
        if (!S().logDoseFromNotification({ medId, dose: it.dose, at, notifKey: it.key })) return null;
        const shot = S().state.shots.find(x => x.medId === medId && x.timestamp === at);
        return shot ? { id: shot.id, at } : null;
    }

    /** Skip one: recorded against the time it was due. @returns {string|null} the skip's id */
    function skip(medId) {
        const it = items().find(x => x.med.id === medId);
        if (!it || it.status === 'soon') return null;
        return S().skipDose({ medId, at: it.dueTs, dose: it.dose, notifKey: it.key, source: 'app' });
    }

    // ------------------------------------------------ drawing
    function whenText(it, set, now) {
        const time = D.fmtTimeStr(it.nd.time, set);
        // "before bed", or a time-of-day period's name: "due Night, 9:00 pm"
        const anchor = D.anchorLabel(it.nd.anchor) || it.nd.periodName || '';
        const named = anchor ? `${anchor}, ${time}` : time;
        if (it.status === 'late') return `overdue · was due ${D.dayLabel(it.nd.date).toLowerCase()} ${time}`;
        if (it.status === 'due') return `due ${named}`;
        const mins = Math.max(1, Math.round((it.dueTs - now) / 60000));
        return `due ${named} · in ${mins} min`;
    }

    function rowHtml(it, set, now) {
        const m = it.med, id = escapeHtml(m.id);
        const btn = (act, label, cls) =>
            `<button type="button" class="btn small ${cls}" data-due="${act}" data-med="${id}">${label}</button>`;
        // Two different facts, so two buttons, each saying the time it will log: it was
        // taken when it was due and not logged yet, or it is being taken now. One
        // "Taken" whose time came from a setting logged the wrong one without saying so.
        // Late, "now" is offered only while taking it late is what the medication's
        // missed-dose guidance says. Coming up, only "now" exists. The setting only
        // decides which of the two is highlighted.
        const cfg = config(set);
        const today = it.nd.date && D.ymd(new Date(it.dueTs)) === D.ymd(new Date(now));
        const dueAt = D.fmtTimeStr(it.nd.time, set);
        const thenLabel = today ? `Took it at ${dueAt}` : `Took it ${D.dayLabel(it.nd.date).toLowerCase()} ${dueAt}`;
        const nowOk = it.canNow && (it.status !== 'late' || it.late.action === 'take');
        const thenOk = it.status !== 'soon' && it.canThen;
        const nowFirst = it.status === 'soon' || (cfg.takenAt === 'tap' && it.status !== 'late') || !thenOk;
        let acts = '';
        const nowBtn = nowOk ? btn('now', 'Taking it now', nowFirst ? 'primary' : '') : '';
        const thenBtn = thenOk ? btn('then', escapeHtml(thenLabel), nowFirst ? '' : 'primary') : '';
        acts += nowFirst ? nowBtn + thenBtn : thenBtn + nowBtn;
        acts += btn('open', 'Other time…', 'ghost');
        if (it.status !== 'soon') acts += btn('skip', 'Skip', 'ghost');
        const blocked = !nowOk && !thenOk;
        return `<div class="due-row is-${it.status}" data-due-row="${id}">
            <button type="button" class="due-main" data-due="open" data-med="${id}" title="Open the full form">
                <span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}"></span>
                <span class="due-text">
                    <span class="due-name">${escapeHtml(m.name)}${it.dose != null ? ` <span class="due-dose">· ${escapeHtml(D.fmtDoseCount(m, it.dose, S().state.pens))}</span>` : ''}</span>
                    <span class="due-when">${escapeHtml(whenText(it, set, now))}${blocked ? ' · open to check before logging' : ''}${
                        it.earlier ? ` <span class="due-earlier" data-due-earlier="${it.earlier}">· plus ${it.earlier} earlier missed</span>` : ''}</span>
                </span>
            </button>
            <span class="due-acts">${acts}</span>
        </div>`;
    }

    /** The rows, the "all taken" button and the note; '' when nothing is due. */
    function listHtml(now) {
        now = now || Date.now();
        const list = items(now);
        if (!list.length) return '';
        const set = S().state.settings, cfg = config(set);
        const plain = list.filter(plainOk);
        const title = list.some(it => it.status !== 'soon') ? 'Due now' : 'Coming up';
        return `<div class="due-head">
                <span class="card-title">${title}</span>
                ${plain.length > 1 ? `<button type="button" class="btn small" data-due="all">All ${plain.length} taken ${cfg.takenAt === 'tap' ? 'now' : 'when due'}</button>` : ''}
            </div>
            <div class="due-list">${list.map(it => rowHtml(it, set, now)).join('')}</div>
            <div class="dim-sm due-note">Each button logs the usual dose at the time it shows. Other time… or a name opens the full form.</div>`;
    }

    /** For the dashboard. */
    function cardHtml() {
        const inner = listHtml();
        return inner ? `<div class="card due-card" data-due-live="card">${inner}</div>` : '';
    }
    /** For the top of the Log sheet. */
    function sheetHtml() {
        const inner = listHtml();
        return inner ? `<div class="due-sheet" data-due-live="sheet">${inner}</div>` : '';
    }

    /** Redraw every list on screen after something was logged or skipped. */
    function refresh() {
        const inner = listHtml();
        document.querySelectorAll('[data-due-live]').forEach(el => {
            // keepFocus: a redraw must not drop keyboard focus to <body>
            window.UI.keepFocus(/** @type {HTMLElement} */ (el), () => { if (inner) el.innerHTML = inner; else el.remove(); });
        });
    }

    // ------------------------------------------------ pressing
    const timeOf = ts => D.fmtTimeStr(D.hm(new Date(ts)), S().state.settings);

    function press(act, medId) {
        const toast = window.UI.toast;
        const med = S().state.meds.find(m => m.id === medId);
        if (act === 'open') {
            if (!med) return;
            S().update(st => { st.activeMedId = medId; }, { silent: true });
            window.Modals.logDose();
            return;
        }
        if (act === 'all') {
            const done = items().filter(plainOk).map(it => take(it.med.id)).filter(Boolean);
            if (done.length) {
                toast(`${done.length} dose${done.length === 1 ? '' : 's'} logged`, '',
                    { actions: [{ label: 'Undo', act: () => { done.forEach(x => S().deleteDose(x.id)); refresh(); } }] });
            } else toast('Nothing was logged', 'error');
        } else if (act === 'skip') {
            const sid = skip(medId);
            if (sid) toast(`${med ? med.name : 'Dose'} skipped`, '', { actions: [{ label: 'Undo', act: () => { S().unskipDose(sid); refresh(); } }] });
            else toast('Nothing to skip: a dose is already logged for that time', 'error');
        } else {
            const done = take(medId, act === 'take' ? undefined : act);
            if (done) toast(`${med ? med.name : 'Dose'} logged at ${timeOf(done.at)}`, '',
                { actions: [{ label: 'Undo', act: () => { S().deleteDose(done.id); refresh(); } }] });
            else toast('Not logged: a dose is already there for that time', 'error');
        }
        refresh();
    }

    document.addEventListener('click', e => {
        const t = /** @type {Element} */ (e.target);
        const b = t && t.closest ? /** @type {HTMLElement|null} */ (t.closest('[data-due]')) : null;
        if (!b) return;
        e.preventDefault();
        press(b.dataset.due, b.dataset.med);
    });

    window.DueNow = { items, take, skip, cardHtml, sheetHtml, refresh, config, LEAD_CHOICES };
})();
