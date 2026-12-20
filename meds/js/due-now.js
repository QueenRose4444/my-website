// ================================================
// due-now.js — the doses that are due, with one-press Taken and Skip
// Every medication whose next dose is due, overdue or coming up soon, in one
// list: on the dashboard and under "Take now" on the Log page. Taken records the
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
     * The slot a med is on now: the next dose after the last one logged, moved forward
     * past missed slots to the most recent one that is due (today's), the same rule as
     * Missed doses. `earlier`: the missed ones before it in the last 7 days. Used by the
     * Due now list and by the Log form and page, so they agree on what is due and late.
     * @param {any} med
     * @param {number} [now]
     * @returns {{nd:any, earlier:number}|null} null when nothing is predicted
     */
    function currentSlot(med, now) {
        now = now || Date.now();
        const set = S().state.settings;
        const log = S().scheduleDoses(med.id);
        let nd = D.predictNextDose(med, log, set);
        if (!nd) return null;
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
        return { nd, earlier };
    }
    /** Just the slot's prediction (see currentSlot), or null. @param {any} med @param {number} [now] */
    const slotNd = (med, now) => { const sl = currentSlot(med, now); return sl ? sl.nd : null; };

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
     *
     * `any`: list them even with Home's Due now list switched off. That switch is about
     * Home; the Log page always says what to take now, and a press is always honoured.
     * @param {number} [now]
     * @param {boolean} [any]
     */
    function items(now, any) {
        now = now || Date.now();
        const st = S().state, set = st.settings, cfg = config(set);
        if (!(any ? set.medsTrackingEnabled !== false : cfg.on)) return [];
        const allMeds = st.meds.concat(st.trashedMeds || []);
        const out = [];
        for (const med of S().activeMeds()) {
            if (D.isPRN(med)) continue;          // as-needed: nothing is ever "due"
            const slot = currentSlot(med, now);
            if (!slot) continue;
            const { nd, earlier } = slot;
            const dueTs = new Date(nd.date).getTime();
            if (!Number.isFinite(dueTs) || dueTs - now > cfg.leadMin * 60000) continue;
            const late = D.lateDoseStatus(med, nd);
            const status = late ? 'late' : dueTs <= now ? 'due' : 'soon';
            const dose = Number(nd.dose) > 0 ? Number(nd.dose) : null;
            const fine = t => dose != null && D.oneTapAllowed(med, S().medDoses(med.id), allMeds, st.shots, dose, t);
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

    /**
     * May an overdue dose be taken now in one press? What its missed-dose guidance
     * says; with none saved, the common rule MedData applies: not when it is more than
     * halfway to the next dose. The full form can still log it either way.
     * @param {any} late  MedData.lateDoseStatus(...), or null when not overdue
     */
    const lateTakeOk = late => !late || late.action === 'take';

    /** May a plain "Taken" be pressed for this one? */
    const plainOk = it => it.status !== 'late' && (it.takeAt === 'now' ? it.canNow : it.canThen);

    /**
     * Log one. `when`: 'now', 'then' (the time it was due), or nothing for the plain rule.
     * @returns {{id:string, at:number}|null} the dose that was written
     */
    function take(medId, when) {
        const now = Date.now();
        const it = items(now, true).find(x => x.med.id === medId);
        if (!it) return null;
        const mode = when === 'now' || when === 'then' ? when : it.takeAt;
        if (mode === 'then' ? !it.canThen : !it.canNow) return null;
        // too late to take now in one press, by the guidance or the common rule: never
        // here, whatever button asked (the form can still log it)
        if (mode === 'now' && it.status === 'late' && !lateTakeOk(it.late)) return null;
        const at = mode === 'then' ? it.dueTs : now;
        if (!S().logDoseFromNotification({ medId, dose: it.dose, at, notifKey: it.key })) return null;
        const shot = S().state.shots.find(x => x.medId === medId && x.timestamp === at);
        return shot ? { id: shot.id, at } : null;
    }

    /** Skip one: recorded against the time it was due. @returns {string|null} the skip's id */
    function skip(medId) {
        const it = items(undefined, true).find(x => x.med.id === medId);
        if (!it || it.status === 'soon') return null;
        return S().skipDose({ medId, at: it.dueTs, dose: it.dose, notifKey: it.key, source: 'app' });
    }

    // ------------------------------------------------ drawing
    /**
     * When a dose is, in words first: "in 40 min", "in 9 h", "tomorrow morning",
     * "Mon night", "in 12 days". A time-of-day period lends its own name.
     * @param {number} ts
     * @param {number} [now]
     * @param {string} [periodName]
     */
    function whenWords(ts, now, periodName) {
        now = now || Date.now();
        const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
        const d1 = new Date(ts); d1.setHours(0, 0, 0, 0);
        const days = Math.round((d1.getTime() - d0.getTime()) / 86400000);
        const h = new Date(ts).getHours();
        const part = periodName ? String(periodName).toLowerCase()
            : h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
        const mins = Math.round((ts - now) / 60000);
        if (mins <= 0) return 'now';
        if (days <= 0) return mins < 60 ? `in ${mins} min` : `in ${Math.round(mins / 60)} h`;
        if (days === 1) return `tomorrow ${part}`;
        if (days < 7) return `${new Date(ts).toLocaleDateString('en', { weekday: 'short' })} ${part}`;
        return `in ${days} days`;
    }

    /**
     * Missed-dose guidance for an overdue dose: what to do now, where that advice comes
     * from, and a reminder to check it. '' when the dose is not overdue.
     * @param {any} med
     * @param {any} late  MedData.lateDoseStatus(...)
     */
    function lateHintHtml(med, late) {
        if (!late) return '';
        const days = late.daysLate < 1.5 ? `${Math.round(late.daysLate * 24)} h` : `${Math.round(late.daysLate)} days`;
        const info = late.info;
        const win = info ? Number(info.takeWithinDays) : NaN;
        const within = win > 0 ? ` (within ${D.fmtDur(win)})` : '';
        // Who says so: published guidance is "Official guidance"; a window the person
        // typed is theirs. With none saved there is nothing to quote: it says so, and
        // gives the common rule the buttons follow. A skip always says why.
        let advice;
        if (!info) {
            advice = 'No missed-dose guidance is saved for this medication. A common rule is to skip a dose that is more than halfway to the next one. Check its leaflet or ask your pharmacist.';
        } else if (late.action === 'take') {
            advice = `${late.curated ? 'Official guidance' : 'Your saved guidance'}: it's OK to take it now${within}, then continue your usual schedule.`;
        } else if (info.note) {
            advice = late.curated ? info.note : `Your saved guidance: ${info.note}`;
        } else {
            const rule = win > 0 ? `a dose more than ${D.fmtDur(win)} late is skipped` : 'a late dose is skipped (late-dose window 0 days)';
            advice = `${late.curated ? 'Official guidance' : 'Your saved setting'}: ${rule}.`;
        }
        return `<div class="container-hint warn late-hint" data-late-hint="${escapeHtml(late.action || '')}">
                <div><strong>${days} overdue.</strong> ${escapeHtml(advice)}
                ${info && info.sourceUrl ? ` <a class="src-link" href="${escapeHtml(window.UI.safeUrl(info.sourceUrl))}" target="_blank" rel="noopener">Source: ${escapeHtml(info.sourceLabel || 'official guidance')} ↗</a>` : ''}
                <span class="disclaimer">We're not doctors — check the source or ask your pharmacist.</span></div>
            </div>`;
    }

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

    /**
     * One due dose: ONE main button, and a ⋯ that opens the rest (the other time,
     * Other time…, Skip, Next dose details). Due on time, the main button is the time
     * the setting prefers; overdue, it is what the missed-dose guidance says. Every
     * button is in `.due-acts`, main first.
     * @param {string} scope 'c' (the dashboard card) or 'p' (the Log page): ids stay unique
     */
    function rowHtml(it, set, now, scope) {
        const m = it.med, id = escapeHtml(m.id);
        // the main button logs at one press: never a stand-in for focus after a redraw
        const btn = (act, label, cls) =>
            `<button type="button" class="btn small ${cls}" data-due="${act}" data-med="${id}"${/due-take/.test(cls) ? ' data-refocus-skip' : ''}>${label}</button>`;
        // Two different facts: it was taken when it was due and not logged yet, or it is
        // being taken now. Coming up, only "now" exists. Due (not late yet), the setting
        // decides which of the two is the main button. Overdue, the main button follows
        // the missed-dose guidance (see below).
        const cfg = config(set);
        const today = it.nd.date && D.ymd(new Date(it.dueTs)) === D.ymd(new Date(now));
        const dueAt = D.fmtTimeStr(it.nd.time, set);
        const menuId = `due-menu-${scope}-${id}`;
        const detailOpen = scope === 'c' && nextOpen === 'due:' + m.id;
        // the full next-dose card for this med: its last dose, level, and the dose to take next time
        const detailBtn = scope === 'c' ? `<button type="button" class="btn small ghost" data-due="details" data-med="${id}" aria-expanded="${detailOpen}">${detailOpen ? 'Hide dose details' : 'Next dose details'}</button>` : '';
        let main, menu, blocked;
        if (it.status === 'late') {
            // Overdue: the guidance says take it now, or skip it. "Took it on time" is in
            // the ⋯, for a dose that really was taken back then and not logged.
            const takeNow = lateTakeOk(it.late);
            const nowOk = it.canNow && takeNow;
            const dl = D.dayLabel(it.nd.date);
            // "yesterday 21:00", or the day itself: "Fri 18 Dec 09:00"
            const dueDay = /^(Today|Yesterday)$/.test(dl) ? dl.toLowerCase()
                : `${new Date(it.dueTs).toLocaleDateString('en', { weekday: 'short' })} ${D.fmtDateShort(it.dueTs)}`;
            const onTime = it.canThen ? btn('then', escapeHtml(`Took it on time (${dueDay} ${dueAt})`), '') : '';
            blocked = takeNow && !nowOk && !it.canThen;
            // a minimum gap or a daily limit says not now: the form says why
            main = !takeNow ? btn('skip', 'Skip this dose', 'primary due-take')
                : nowOk ? btn('now', 'Taking it now', 'primary due-take') : btn('open', 'Open to log…', 'primary due-take');
            // With no guidance saved, skipping is only the common rule: the person may
            // know better, so "Taking it now" stays in the ⋯. Saved guidance that says
            // skip offers no one-press "now".
            // It opens the form (one press is refused for it), hence the "…".
            const nowAlt = !takeNow && !it.late.info && it.canNow ? btn('open', 'Taking it now…', '') : '';
            menu = nowAlt + onTime + (takeNow && !nowOk ? '' : btn('open', 'Other time…', 'ghost')) + (takeNow ? btn('skip', 'Skip', 'ghost') : '') + detailBtn;
        } else {
            // the Log page has the button beside the name, so its label is a little shorter
            const thenLabel = today ? (scope !== 'c' ? `Took it ${dueAt}` : `Took it at ${dueAt}`) : `Took it ${D.dayLabel(it.nd.date).toLowerCase()} ${dueAt}`;
            const nowOk = it.canNow;
            const thenOk = it.status !== 'soon' && it.canThen;
            const nowFirst = it.status === 'soon' || cfg.takenAt === 'tap' || !thenOk;
            const mainAct = nowFirst ? (nowOk ? 'now' : thenOk ? 'then' : null) : (thenOk ? 'then' : nowOk ? 'now' : null);
            const nowBtn = nowOk ? btn('now', 'Taking it now', mainAct === 'now' ? 'primary due-take' : '') : '';
            const thenBtn = thenOk ? btn('then', escapeHtml(thenLabel), mainAct === 'then' ? 'primary due-take' : '') : '';
            blocked = !nowOk && !thenOk;
            // Nothing can be logged in one press (a minimum gap, a daily limit): the main
            // button opens the form, which says why.
            main = mainAct === 'now' ? nowBtn : mainAct === 'then' ? thenBtn
                : btn('open', 'Open to log…', 'primary due-take');
            const alt = mainAct === 'now' ? thenBtn : mainAct === 'then' ? nowBtn : '';
            menu = alt + (blocked ? '' : btn('open', 'Other time…', 'ghost')) + (it.status !== 'soon' ? btn('skip', 'Skip', 'ghost') : '') + detailBtn;
        }
        const detail = detailOpen && window.Views && window.Views.nextDoseHtml ? window.Views.nextDoseHtml(m.id) : '';
        const doseTxt = it.dose != null ? escapeHtml(D.fmtDoseCount(m, it.dose, S().state.pens)) : '';
        // On the Log page the dose goes on the second line, so the name has the room
        // beside the button.
        const sheet = scope !== 'c';
        return `<div class="due-row is-${it.status}" data-due-row="${id}">
            <button type="button" class="due-main" data-due="open" data-med="${id}" title="Open the full form">
                <span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}"></span>
                <span class="due-text">
                    <span class="due-name">${escapeHtml(m.name)}${doseTxt && !sheet ? ` <span class="due-dose">· ${doseTxt}</span>` : ''}</span>
                    <span class="due-when">${doseTxt && sheet ? `<span class="due-dose">${doseTxt}</span> · ` : ''}${escapeHtml(whenText(it, set, now))}${blocked ? ' · open to check before logging' : ''}${
                        it.earlier ? ` <span class="due-earlier" data-due-earlier="${it.earlier}">· plus ${it.earlier} earlier missed</span>` : ''}</span>
                </span>
            </button>
            <span class="due-acts">${main}${menu ? `<button type="button" class="icon-btn due-more" data-due-more="${menuId}"
                    aria-expanded="false" aria-controls="${menuId}" aria-label="More for ${escapeHtml(m.name)}" title="Other time, skip, details">${MORE}</button>
                <span class="due-menu" id="${menuId}" hidden>${menu}</span>` : ''}</span>
            ${it.status === 'late' && !detail ? lateHintHtml(m, it.late) : ''}
        </div>${detail ? `<div class="due-next-detail" data-due-detail="${id}">${detail}</div>` : ''}`;
    }
    const MORE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>';

    /**
     * The "all taken" button's words, saying what pressing it records: "when due" when
     * every one is logged at the time it was due, "now" when every one is logged at the
     * press (the setting says so, or none is due yet), plain "All 2 taken" when they
     * differ. '' for fewer than two.
     * @param {any[]} plain  the rows it logs (plainOk)
     */
    function allLabel(plain) {
        if (plain.length < 2) return '';
        const now = plain.every(it => it.takeAt === 'now'), then = plain.every(it => it.takeAt === 'then');
        return `All ${plain.length} taken${now ? ' now' : then ? ' when due' : ''}`;
    }

    /** Home's rows and the "all taken" button; '' when nothing is due. */
    function listHtml(now) {
        now = now || Date.now();
        const list = items(now);
        if (!list.length) return '';
        const set = S().state.settings;
        const all = allLabel(list.filter(plainOk));
        const title = list.some(it => it.status !== 'soon') ? 'Due now' : 'Coming up';
        return `<div class="due-head">
                <span class="card-title">${title}</span>
                ${all ? `<button type="button" class="btn small ghost" data-due="all" data-refocus-skip>${all}</button>` : ''}
            </div>
            <div class="due-list">${list.map(it => rowHtml(it, set, now, 'c')).join('')}</div>`;
    }

    /**
     * The Log page's "Take now": the same rows (one main button and a ⋯ each), then
     * the "all taken" button. Listed whether or not Home's list is on.
     * @returns {{html:string, ids:string[]}} html '' when nothing is due
     */
    function takeNowHtml(now) {
        now = now || Date.now();
        const list = items(now, true);
        if (!list.length) return { html: '', ids: [] };
        const set = S().state.settings;
        const all = allLabel(list.filter(plainOk));
        return {
            ids: list.map(it => it.med.id),
            html: `<div class="due-list">${list.map(it => rowHtml(it, set, now, 'p')).join('')}</div>
                ${all ? `<button type="button" class="btn ghost due-all-wide" data-due="all" data-refocus-skip>${all}</button>` : ''}`,
        };
    }

    /** Doses this close together are one moment ("both at 9:00"). */
    const SAME_SLOT_MS = 10 * 60000;
    /**
     * Two next doses are the same slot: minutes apart, or the same day in the same named
     * time of day (a period reminds everyone in it at one time). A shared anchor alone
     * ("with breakfast") is not: those keep their own clock times. An overdue dose is
     * never in a slot with one that is not, so "overdue" is said only of what is.
     */
    function sameSlot(a, b) {
        if (!!D.lateDoseStatus(a.med, a.nd) !== !!D.lateDoseStatus(b.med, b.nd)) return false;
        if (Math.abs(a.ts - b.ts) <= SAME_SLOT_MS) return true;
        if (D.ymd(new Date(a.ts)) !== D.ymd(new Date(b.ts))) return false;
        return !!a.nd.periodName && a.nd.periodName === b.nd.periodName;
    }

    /**
     * The next dose to name under the Due now list (one not already listed there), and
     * every other med whose next dose falls in the same slot. Viewing one med: that med's
     * next dose, however far off, on its own. Viewing all meds: the soonest slot among
     * the meds being taken. null when there is none.
     * @returns {{med:any, nd:any, ts:number, group:Array<{med:any, nd:any, ts:number}>}|null}
     */
    function nextUp(now) {
        now = now || Date.now();
        const st = S().state, set = st.settings;
        if (set.medsTrackingEnabled === false) return null;
        const listed = new Set(items(now).map(it => it.med.id));
        const live = S().activeMeds();
        const single = set.dashAll === false || live.length <= 1;
        const viewed = single ? live.find(m => m.id === st.activeMedId) : null;
        if (viewed && !D.isPRN(viewed) && !listed.has(viewed.id)) {
            const nd = slotNd(viewed, now);
            const ts = nd ? new Date(nd.date).getTime() : NaN;
            if (Number.isFinite(ts)) { const one = { med: viewed, nd, ts }; return Object.assign({ group: [one] }, one); }
        }
        const all = [];
        for (const med of live) {
            if (D.isPRN(med) || listed.has(med.id)) continue;
            const nd = slotNd(med, now);
            const ts = nd ? new Date(nd.date).getTime() : NaN;
            if (Number.isFinite(ts)) all.push({ med, nd, ts });
        }
        if (!all.length) return null;
        all.sort((a, b) => a.ts - b.ts);
        const best = all[0];
        return Object.assign({ group: all.filter(x => x === best || sameSlot(best, x)) }, best);
    }
    // What is open under Due now, one at a time: a row's "Next dose details"
    // ('due:' and that med's id) or the Next line ('next:' and its first med's id).
    // Two keys, so taking a dose whose row details were open does not open the line.
    let nextOpen = null;

    /** "Spironolactone + Vitamin D3", "A, B + 1 more" */
    function namesHtml(group) {
        const n = group.map(x => `<b>${escapeHtml(x.med.name)}</b>`);
        if (n.length <= 2) return n.join(' + ');
        return `${n.slice(0, 2).join(', ')} + ${n.length - 2} more`;
    }

    function nextLineHtml(now) {
        const n = nextUp(now);
        // a row's details stay open only while that row is listed
        if (nextOpen && nextOpen.startsWith('due:') && !items(now).some(it => 'due:' + it.med.id === nextOpen)) nextOpen = null;
        if (!n) {
            if (nextOpen && nextOpen.startsWith('next:')) nextOpen = null;
            return '';
        }
        const set = S().state.settings;
        const late = D.lateDoseStatus(n.med, n.nd);
        const words = late ? 'overdue' : whenWords(n.ts, now, n.nd.periodName);
        // a dose tied to a moment of the day says so: "in 11 h · before bed · 10:30 PM"
        const anchor = D.anchorLabel(n.nd.anchor);
        const clock = (anchor && !late ? anchor + ' · ' : '') + D.fmtTimeStr(n.nd.time, set);
        const open = nextOpen === 'next:' + n.med.id;
        const group = n.group || [n];
        // every med of the slot, each its own card (its own dose picker and levels)
        const detail = open && window.Views && window.Views.nextDoseHtml
            ? group.map(x => `<div class="due-next-one" data-next-med="${escapeHtml(x.med.id)}">${window.Views.nextDoseHtml(x.med.id)}</div>`).join('') : '';
        return `<button type="button" class="due-next" data-due="next" data-med="${escapeHtml(n.med.id)}" data-next-count="${group.length}" aria-expanded="${open}">
                <span class="due-next-dots">${group.slice(0, 3).map(x => `<span class="ml-dot" style="background:${escapeHtml(x.med.color || '#5fc8c8')}"></span>`).join('')}</span>
                <span class="due-next-text">Next: ${namesHtml(group)} · ${escapeHtml(words)}${
                    // today it is "in 9 h · 6:34 PM"; another day the words say enough
                    words === 'now' || late ? '' : D.ymd(new Date(n.ts)) !== D.ymd(new Date(now || Date.now()))
                        ? (anchor ? ` · ${escapeHtml(anchor)}` : '') : ` · ${escapeHtml(clock)}`}</span>
                <span class="due-next-chev" aria-hidden="true">${open ? '▴' : '›'}</span>
            </button>${detail ? `<div class="due-next-detail${group.length > 1 ? ' is-group' : ''}">${detail}</div>` : ''}`;
    }

    function cardInner(now) {
        now = now || Date.now();
        return listHtml(now) + nextLineHtml(now);
    }

    /** For the dashboard: the due doses, then the next one. '' when there is neither. */
    function cardHtml() {
        const inner = cardInner();
        return inner ? `<div class="card due-card" data-due-live="card">${inner}</div>` : '';
    }
    /** Redraw Home's card after something was logged or skipped. (The Log page is
     *  redrawn with the rest of the page whenever the data changes.) */
    function refresh() {
        document.querySelectorAll('[data-due-live]').forEach(el => {
            const he = /** @type {HTMLElement} */ (el);
            const inner = cardInner();
            // keepFocus: a redraw must not drop keyboard focus to <body>
            window.UI.keepFocus(he, () => { if (inner) he.innerHTML = inner; else he.remove(); });
        });
    }

    /** Open or close one row's ⋯ menu; every other one closes. */
    function toggleMenu(menuId, open) {
        document.querySelectorAll('[data-due-more]').forEach(b => {
            const be = /** @type {HTMLElement} */ (b);
            const on = be.dataset.dueMore === menuId ? (open == null ? be.getAttribute('aria-expanded') !== 'true' : open) : false;
            be.setAttribute('aria-expanded', String(on));
            const m = document.getElementById(be.dataset.dueMore);
            if (m) m.hidden = !on;
            be.closest('.due-row') && be.closest('.due-row').classList.toggle('menu-open', on);
        });
    }

    // ------------------------------------------------ pressing
    const timeOf = ts => D.fmtTimeStr(D.hm(new Date(ts)), S().state.settings);

    function press(act, medId) {
        const toast = window.UI.toast;
        const med = S().state.meds.find(m => m.id === medId);
        if (act === 'next' || act === 'details') {
            const k = (act === 'next' ? 'next:' : 'due:') + medId;
            nextOpen = nextOpen === k ? null : k;
            refresh();
            return;
        }
        if (act === 'open') {
            // the form for this med; which med Home is viewing does not change
            if (!med) return;
            window.Modals.logDose(null, { medId });
            return;
        }
        // a dose logged or skipped: its row, and the details under it, go
        if (nextOpen && nextOpen.startsWith('due:') && (act === 'all' || nextOpen === 'due:' + medId)) nextOpen = null;
        if (act === 'all') {
            const done = items(undefined, true).filter(plainOk).map(it => take(it.med.id)).filter(Boolean);
            if (done.length) {
                toast(`${done.length} dose${done.length === 1 ? '' : 's'} logged`, '',
                    { actions: [{ label: 'Undo', act: () => { done.forEach(x => S().deleteDose(x.id)); refresh(); } }] });
            } else toast('Nothing was logged', 'error');
        } else if (act === 'skip') {
            const sid = skip(medId);
            if (sid) toast(`${med ? med.name : 'Dose'} skipped`, '', { actions: [{ label: 'Undo', act: () => { S().unskipDose(sid); refresh(); } }] });
            else toast('Nothing to skip: a dose is already logged for that time', 'error');
        } else {
            // One press logs only what needs no second look. Anything else (too late by
            // its guidance, a minimum gap, a daily limit) opens the form with the warning
            // at the top; saving it there always records the dose. Nothing is refused.
            const it = items(undefined, true).find(x => x.med.id === medId);
            const done = take(medId, act === 'take' ? undefined : act);
            if (done) toast(`${med ? med.name : 'Dose'} logged at ${timeOf(done.at)}`, '',
                { actions: [{ label: 'Undo', act: () => { S().deleteDose(done.id); refresh(); } }] });
            else if (med) {
                const atThen = it && (act === 'then' || (act === 'take' && it.takeAt === 'then'));
                window.Modals.logDose(null, atThen ? { medId, at: it.dueTs } : { medId });
                return;
            }
        }
        refresh();
    }

    // Escape closes an open ⋯ menu first (not the dialog or the Log page around it), and puts focus
    // back on its ⋯ button. Capturing, so it runs before a dialog's own Escape.
    window.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        // only a menu in the dialog on top (or on the page when no dialog is open)
        const dialogs = document.querySelectorAll('.modal');
        const top = dialogs.length ? dialogs[dialogs.length - 1] : document;
        const open = /** @type {HTMLElement|null} */ (top.querySelector('.due-menu:not([hidden])'));
        if (!open) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        toggleMenu(null, false);
        const more = /** @type {HTMLElement|null} */ (document.querySelector(`[data-due-more="${CSS.escape(open.id)}"]`));
        if (more) more.focus();
    }, true);

    document.addEventListener('click', e => {
        const t = /** @type {Element} */ (e.target);
        if (!t || !t.closest) return;
        const more = /** @type {HTMLElement|null} */ (t.closest('[data-due-more]'));
        if (more) { e.preventDefault(); toggleMenu(more.dataset.dueMore); return; }
        // a press anywhere else closes an open ⋯ menu
        if (!t.closest('.due-menu')) toggleMenu(null, false);
        const b = /** @type {HTMLElement|null} */ (t.closest('[data-due]'));
        if (!b) return;
        e.preventDefault();
        // a choice made in a ⋯ menu closes it, and focus moves to that row's ⋯ first:
        // a form opened by the choice then gives focus back to the ⋯, not to a button
        // that is now hidden (which would leave it on <body>)
        if (b.closest('.due-menu')) {
            const row = b.closest('.due-row');
            toggleMenu(null, false);
            const more = /** @type {HTMLElement|null} */ (row && row.querySelector('[data-due-more]'));
            if (more) { try { more.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
        }
        press(b.dataset.due, b.dataset.med);
    });

    window.DueNow = { items, currentSlot, slotNd, take, skip, cardHtml, takeNowHtml, refresh, config, whenWords, nextUp, sameSlot, lateHintHtml, lateTakeOk, LEAD_CHOICES };
})();
