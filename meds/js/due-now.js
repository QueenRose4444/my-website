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
            // What Taken on a reminder logs. Here both times have their own button.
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

    /**
     * Log one. `when`: 'now', 'then' (the time it was due), or nothing for the plain rule.
     * `key`: the slot the button was drawn for; nothing is logged when it is another by now.
     * @returns {{id:string, at:number}|null} the dose that was written
     */
    function take(medId, when, key) {
        const now = Date.now();
        const it = items(now, true).find(x => x.med.id === medId);
        if (!it || (key && it.key !== key)) return null;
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
    function skip(medId, key) {
        const it = items(undefined, true).find(x => x.med.id === medId);
        if (!it || it.status === 'soon' || (key && it.key !== key)) return null;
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

    /** What a button says besides its medication: the time and the amount. Its key alone may
     *  name only the day, and stays the same when the set time is changed. */
    const stamp = it => `${it.dueTs}|${it.dose}`;

    /**
     * One due dose. Two different facts, so two buttons of one size: it was taken when it
     * was due and not logged yet ("Took it 7:56 AM"), or it is being taken now. When one
     * press may log only one of them (not due yet, a minimum gap, a daily limit), that
     * one has the whole width. A ⋯ holds the rest (Other time…, Skip, Next dose details).
     * Overdue, and the missed-dose guidance says skip: Skip is the one main button.
     * Every button is in `.due-acts`, the main ones first.
     * @param {string} scope 'c' (the dashboard card) or 'p' (the Log page): ids stay unique
     */
    function rowHtml(it, set, now, scope) {
        const m = it.med, id = escapeHtml(m.id);
        // a main button logs at one press: never a stand-in for focus after a redraw
        const shown = escapeHtml(stamp(it));
        const btn = (act, label, cls) =>
            `<button type="button" class="btn small ${cls}" data-due="${act}" data-med="${id}" data-key="${escapeHtml(it.key)}" data-shown="${shown}"${/due-take/.test(cls) ? ' data-refocus-skip' : ''}>${label}</button>`;
        const MAIN = 'primary due-take';
        const dueAt = D.fmtTimeStr(it.nd.time, set);
        const today = D.ymd(new Date(it.dueTs)) === D.ymd(new Date(now));
        const dl = D.dayLabel(it.nd.date);
        // "yesterday", or the day itself: "Fri 18 Dec"
        const dueDay = /^(Today|Yesterday)$/.test(dl) ? dl.toLowerCase()
            : `${new Date(it.dueTs).toLocaleDateString('en', { weekday: 'short' })} ${D.fmtDateShort(it.dueTs)}`;
        // a time, or a date, is never split over two lines
        const timeHtml = `<span class="due-t">${escapeHtml(dueAt)}</span>`;
        const menuId = `due-menu-${scope}-${id}`;
        const detailOpen = scope === 'c' && nextOpen === 'due:' + m.id;
        // the full next-dose card for this med: its last dose, level, and the dose to take next time
        const detailBtn = scope === 'c' ? `<button type="button" class="btn small ghost" data-due="details" data-med="${id}" aria-expanded="${detailOpen}">${detailOpen ? 'Hide dose details' : 'Next dose details'}</button>` : '';
        const otherBtn = btn('open', 'Other time…', 'ghost');
        let main, menu, blocked = false;
        if (it.status === 'late' && !lateTakeOk(it.late)) {
            main = btn('skip', 'Skip this dose', MAIN);
            // With no guidance saved, skipping is only the common rule: the person may
            // know better, so "Taking it now…" stays in the ⋯ (it opens the form: one
            // press is refused for it). Saved guidance that says skip offers no "now".
            // "Took it on time" is for a dose that really was taken back then.
            menu = (!it.late.info && it.canNow ? btn('open', 'Taking it now…', '') : '')
                + (it.canThen ? btn('then', escapeHtml(`Took it on time (${dueDay} ${dueAt})`), '') : '')
                + otherBtn + detailBtn;
        } else {
            const thenBtn = it.canThen ? btn('then', `<span>Took it ${today ? '' : `<span class="due-t">${escapeHtml(dueDay)}</span> `}${timeHtml}</span>`, MAIN) : '';
            const nowBtn = it.canNow ? btn('now', 'Taking it now', MAIN) : '';
            // Nothing can be logged in one press: the button opens the form, which says why.
            blocked = !thenBtn && !nowBtn;
            main = blocked ? btn('open', 'Open to log…', MAIN) : thenBtn + nowBtn;
            menu = (blocked ? '' : otherBtn) + (it.status !== 'soon' ? btn('skip', 'Skip', 'ghost') : '') + detailBtn;
        }
        main = `<span class="due-pair">${main}</span>`;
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
     * The rows one "All" button logs: every row not overdue that one press may log that
     * way ('then', when it was due; 'now'). Each is checked with the ones before it
     * counted as taken: two medications that share a daily limit may each fit alone and
     * not together, and the button must not promise more than it logs.
     * @param {any[]} list  items()
     * @param {'then'|'now'} mode
     * @param {number} now
     */
    function allRows(list, mode, now) {
        const st = S().state, meds = st.meds.concat(st.trashedMeds || []);
        let doses = st.shots;
        return list.filter(it => {
            if (it.status === 'late' || !(mode === 'then' ? it.canThen : it.canNow)) return false;
            const at = mode === 'then' ? it.dueTs : now;
            const mine = doses.filter(x => x.medId === it.med.id).sort((a, b) => b.timestamp - a.timestamp);
            if (!D.oneTapAllowed(it.med, mine, meds, doses, it.dose, at)
                || !S().mayLogFromNotification({ medId: it.med.id, dose: it.dose, at, notifKey: it.key }, doses)) return false;
            const dt = new Date(at);
            doses = doses.concat([{ id: 'all:' + it.key, medId: it.med.id, dose: it.dose, timestamp: at, date: D.ymd(dt), time: D.hm(dt), notifKey: it.key }]);
            return true;
        });
    }

    /** "All 2 when due" and "All 2 now": each only when it logs two or more. */
    function allHtml(list, now) {
        const one = (mode, words) => {
            const on = allRows(list, mode, now), n = on.length;
            return n < 2 ? '' : `<button type="button" class="btn small" data-due="all-${mode}" data-keys="${escapeHtml(JSON.stringify(on.map(it => it.key)))}" data-shown="${escapeHtml(JSON.stringify(on.map(stamp)))}" data-refocus-skip>All ${n} ${words}</button>`;
        };
        const both = one('then', 'when due') + one('now', 'now');
        return both ? `<div class="due-pair due-all">${both}</div>` : '';
    }

    /** Home's rows and the "All" buttons; '' when nothing is due. */
    function listHtml(now) {
        now = now || Date.now();
        const list = items(now);
        if (!list.length) return '';
        const set = S().state.settings;
        const title = list.some(it => it.status !== 'soon') ? 'Due now' : 'Coming up';
        return `<div class="due-head">
                <span class="card-title">${title}</span>
            </div>
            <div class="due-list">${list.map(it => rowHtml(it, set, now, 'c')).join('')}</div>
            ${allHtml(list, now)}`;
    }

    /**
     * The Log page's "Take now": the same rows, then the "All"
     * buttons. Listed whether or not Home's list is on.
     * @returns {{html:string, ids:string[]}} html '' when nothing is due
     */
    function takeNowHtml(now) {
        now = now || Date.now();
        const list = items(now, true);
        if (!list.length) return { html: '', ids: [] };
        const set = S().state.settings;
        return {
            ids: list.map(it => it.med.id),
            html: `<div class="due-list">${list.map(it => rowHtml(it, set, now, 'p')).join('')}</div>
                ${allHtml(list, now)}`,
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
        holdIfMoved(document.querySelector('[data-due-live]'), inner);
        return inner ? `<div class="card due-card" data-due-live="card">${inner}</div>` : '';
    }
    /** What is where in a list of doses: each row's dose and buttons, then the "All" ones. */
    const layout = root => [...root.querySelectorAll('.due-row, .due-all, .log-row')].map(r =>
        [...r.querySelectorAll('[data-due], [data-log-now], [data-log-up]')].map(b => {
            const d = /** @type {HTMLElement} */ (b).dataset;
            return [d.due, d.key, d.keys, d.shown, d.logNow, d.logUp].join('|');
        }).join(' '));
    /**
     * The list is about to be drawn again (a sync, the minute, another dose): when a row
     * would leave its place, presses wait a moment as after a dose, so that a tap already
     * on its way does not land on the row that moved up. A row added at the end moves none.
     * @param {Element|null} shown  the list as it is on the page now, if it is
     * @param {string} html         what it will be
     */
    function holdIfMoved(shown, html) {
        if (!shown) return;
        const next = document.createElement('template');
        next.innerHTML = html;
        const after = layout(next.content);
        if (layout(shown).some((row, i) => row !== after[i])) settle();
    }

    /** Where each button that logs is on the screen now, by what it is. */
    function spots() {
        const at = new Map();
        document.querySelectorAll('.due-card [data-due], .log-page [data-due], .log-page [data-log-now]').forEach(b => {
            const he = /** @type {HTMLElement} */ (b), d = he.dataset;
            if (he.offsetParent) at.set([he.closest('.log-page') ? 'log' : 'home', d.due, d.med, d.logNow].join('|'), he.getBoundingClientRect().top);
        });
        return at;
    }
    /**
     * Run something that may move the dose rows without changing them (a warning above
     * them, details opened between them): when one did move, presses wait as after a dose.
     * @param {() => void} draw
     */
    function holdRows(draw) {
        const before = spots();
        draw();
        if (!before.size) return;
        const after = spots();
        for (const [b, top] of before) if (after.has(b) && Math.abs(after.get(b) - top) > 4) { settle(); return; }
    }

    /** Redraw Home's card after something was logged or skipped. (The Log page is
     *  redrawn with the rest of the page whenever the data changes.) */
    function refresh() {
        document.querySelectorAll('[data-due-live]').forEach(el => {
            const he = /** @type {HTMLElement} */ (el);
            const inner = cardInner();
            holdIfMoved(he, inner);
            const menu = /** @type {HTMLElement|null} */ (he.querySelector('.due-menu:not([hidden])'));
            // keepFocus: a redraw must not drop keyboard focus to <body>
            holdRows(() => window.UI.keepFocus(he, () => {
                if (inner) he.innerHTML = inner; else he.remove();
                // an open ⋯ menu stays open while its row is there
                if (inner && menu && document.getElementById(menu.id)) toggleMenu(menu.id, true);
            }));
        });
    }

    /** Draw what is due now, on whichever page shows it. */
    function redraw() {
        const page = window.App && window.App.page;
        // no card yet, and something to say by now: the page puts one in
        if (page === 'log' || (page === 'dashboard' && !document.querySelector('[data-due-live]') && cardInner())) window.App.render();
        else refresh();
    }
    // Home says what is due "now" and "in 40 min" too: redrawn each minute, and when the
    // page is looked at again. (The Log page has its own minute, in log-page.js.)
    const covered = () => !!document.querySelector('[aria-modal="true"], .modal-back, .drawer');
    setInterval(() => {
        if (window.App && window.App.page === 'dashboard' && !document.hidden && !covered()) redraw();
    }, 60000);
    document.addEventListener('visibilitychange', () => {
        const page = window.App && window.App.page;
        if (document.hidden || covered() || (page !== 'dashboard' && page !== 'log')) return;
        if (page === 'log' && document.querySelector('.due-menu:not([hidden])')) return;
        redraw();
    });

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

    /**
     * After a press that logged or skipped something, the row is gone and the next one is
     * under the finger: presses that log are ignored for a moment, so a double tap cannot
     * log another medication. (Undo is in the message, not in the list.)
     */
    const SETTLE_MS = 700;
    let settledAt = -Infinity;
    const settle = () => { settledAt = performance.now() + SETTLE_MS; };
    const settling = () => performance.now() < settledAt;
    // A ⋯ menu opens inside its row and moves the ones below it. Its own row stays put, and
    // the choice in it is what comes next, so only the other rows wait (see the click below).
    let menuAt = -Infinity;

    /** The slot a button was drawn for is not the one on now. */
    function changed() {
        window.UI.toast('The list has changed, so nothing was logged. Check it and press again.', 'error');
        redraw();
    }

    /**
     * @param {string} act
     * @param {string} [medId]
     * @param {string} [key]     the slot the button was drawn for
     * @param {string[]} [keys]  the slots an "All" button listed
     * @param {string|string[]} [said]  the time and amount it showed (stamp), or each one's
     * @param {boolean} [held]   the rows had just moved when it was pressed
     */
    function press(act, medId, key, keys, said, held) {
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
        if (held) return;
        const isAll = act === 'all-then' || act === 'all-now';
        const shown = items(undefined, true);
        const as = x => { const i = keys.indexOf(x.key); return i >= 0 && (!said || said[i] === stamp(x)); };
        if (isAll ? !shown.some(as) : key && !shown.some(x => x.med.id === medId && x.key === key && (!said || said === stamp(x)))) { changed(); return; }
        // a dose logged or skipped: its row, and the details under it, go
        if (nextOpen && nextOpen.startsWith('due:') && (act.startsWith('all-') || nextOpen === 'due:' + medId)) nextOpen = null;
        if (isAll) {
            const mode = act === 'all-now' ? 'now' : 'then';
            const done = allRows(shown.filter(as), mode, Date.now()).map(it => take(it.med.id, mode, it.key)).filter(Boolean);
            if (done.length) {
                settle();
                const left = keys.length - done.length;
                toast(`${done.length} dose${done.length === 1 ? '' : 's'} logged${left > 0 ? `, ${left} not: check the list` : ''}`, '',
                    { actions: [{ label: 'Undo', act: () => { done.forEach(x => S().deleteDose(x.id)); refresh(); } }] });
            } else { changed(); return; }
        } else if (act === 'skip') {
            const sid = skip(medId, key);
            if (sid) settle();
            if (sid) toast(`${med ? med.name : 'Dose'} skipped`, '', { actions: [{ label: 'Undo', act: () => { S().unskipDose(sid); refresh(); } }] });
            else toast('Nothing to skip: a dose is already logged for that time', 'error');
        } else {
            // One press logs only what needs no second look. Anything else (too late by
            // its guidance, a minimum gap, a daily limit) opens the form with the warning
            // at the top; saving it there always records the dose. Nothing is refused.
            const it = shown.find(x => x.med.id === medId);
            const done = take(medId, act === 'take' ? undefined : act, key);
            if (done) settle();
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
        const moved = () => { menuAt = performance.now() + SETTLE_MS; };
        if (more) { e.preventDefault(); toggleMenu(more.dataset.dueMore); moved(); return; }
        const b = /** @type {HTMLElement|null} */ (t.closest('[data-due]'));
        // asked before the menu closes, which moves the rows again
        const held = settling() || (performance.now() < menuAt && !t.closest('.due-row.menu-open'));
        // a press anywhere else closes an open ⋯ menu
        if (!t.closest('.due-menu') && document.querySelector('.due-menu:not([hidden])')) { toggleMenu(null, false); moved(); }
        if (!b) return;
        e.preventDefault();
        // a choice made in a ⋯ menu closes it, and focus moves to that row's ⋯ first:
        // a form opened by the choice then gives focus back to the ⋯, not to a button
        // that is now hidden (which would leave it on <body>)
        if (b.closest('.due-menu')) {
            const row = b.closest('.due-row');
            toggleMenu(null, false);
            moved();
            const more = /** @type {HTMLElement|null} */ (row && row.querySelector('[data-due-more]'));
            if (more) { try { more.focus({ preventScroll: true }); } catch (err) { /* ignore */ } }
        }
        press(b.dataset.due, b.dataset.med, b.dataset.key, b.dataset.keys ? JSON.parse(b.dataset.keys) : [],
            b.dataset.keys && b.dataset.shown ? JSON.parse(b.dataset.shown) : b.dataset.shown, held);
    });

    window.DueNow = { items, currentSlot, slotNd, take, skip, cardHtml, takeNowHtml, refresh, config, whenWords, nextUp, sameSlot, settle, settling: () => settling() || performance.now() < menuAt, holdIfMoved, holdRows, lateHintHtml, lateTakeOk, LEAD_CHOICES };
})();
