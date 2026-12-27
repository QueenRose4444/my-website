// ================================================
// dose-times.js — every time a medication is due between now and a later moment
// The next-dose prediction says when ONE dose is due. Reminders are set for days or
// weeks ahead, because nothing sets more of them until this page runs again, so they
// need every dose in that window.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const DAY = 86400000, HOUR = 3600000, MIN = 60000;
    const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    /**
     * @typedef {Object} DoseTime
     * @property {number} ts          when it is due
     * @property {number} dose
     * @property {string|null} slot   'HH:MM' when it is one of several set times a day
     * @property {string|null} anchor "before bed", for such a slot
     * @property {any} period         the time of day it belongs to, if any
     */

    /** A med's set times of day; with none set, the ones its log shows ("usually 8:00 and 22:00"). */
    function slotsOf(med, nd) {
        if (!(D.freqOf(med) < 0.95)) return [];
        const own = D.getScheduleSlots(med);
        const slots = own.length >= 2 ? own : ((nd && nd.usualSlots) || []).map(s => ({ time: s.time, dose: null, anchor: s.anchor }));
        return slots.length >= 2 ? slots : [];
    }

    /** Every set time from `days` days after today (negative: before) up to `until`, in order. */
    function occurrences(med, slots, now, days, until) {
        // Set weekdays: only the listed days have slots.
        const onDays = new Set(D.getScheduleDays(med).map(e => e.day));
        const today = new Date(now); today.setHours(0, 0, 0, 0);
        const out = [];
        for (let day = days; ; day++) {
            const date = D.addDays(today, day);
            if (date.getTime() > until) break;
            if (onDays.size && !onDays.has(DAY_NAMES[date.getDay()])) continue;
            for (const slot of slots) {
                const ts = new Date(D.ymd(date) + 'T' + slot.time).getTime();
                if (!isNaN(ts) && ts <= until) out.push({ ts, slot, key: D.doseSlotKey(med, ts, slot.time) });
            }
        }
        return out.sort((a, b) => a.ts - b.ts);
    }

    /**
     * Which set times are answered: the one rule, the same before a time and after it.
     *   A dose or skip whose key names a time answers that one.
     *   Any other dose is the coming one taken early once it is 80% of the way there (and
     *   at most 3 hours ahead): 07:30 for 08:00 is this morning's, not last night's.
     *   Otherwise it answers the latest time before it, if that has no answer yet: it was
     *   taken late. When that one has its answer, it is the coming one after all, up to 90
     *   minutes ahead and at most half the way. Otherwise the coming one keeps its reminder.
     *   A time is also over once any dose was taken after it.
     * @param {any} med
     * @param {any[]} log    its doses and skips (MedData.withSkips)
     * @param {any[]} slots  slotsOf()
     * @param {number} now
     * @param {number} until
     */
    function slotAnswers(med, log, slots, now, until) {
        // from ten days back: the time before the first one asked about needs its answer too
        const occ = occurrences(med, slots, now, -10, until);
        const byKey = new Map(occ.map(o => [o.key, o]));
        const done = new Set();
        const loose = [];
        for (const d of log) {
            const named = d.notifKey ? byKey.get(D.padKey(d.notifKey)) : null;
            if (named) done.add(named);
            else if (d.skipped) occ.forEach(o => { if (Math.abs(o.ts - d.timestamp) < 60000) done.add(o); });
            else loose.push(d);
        }
        loose.sort((a, b) => a.timestamp - b.timestamp);
        for (const d of loose) {
            let i = -1;
            while (i + 1 < occ.length && occ[i + 1].ts <= d.timestamp) i++;
            const prev = occ[i], next = occ[i + 1];
            if (!prev) continue;
            const gap = next ? next.ts - prev.ts : 0, ahead = next ? next.ts - d.timestamp : 0;
            if (next && !done.has(next) && ahead <= gap * 0.2 && ahead <= 3 * HOUR) done.add(next);
            else if (!done.has(prev)) done.add(prev);
            else if (next && ahead <= Math.min(90 * MIN, gap / 2)) done.add(next);
        }
        const lastTaken = Math.max(-Infinity, ...log.filter(d => !d.skipped && d.timestamp <= now).map(d => d.timestamp));
        return { occ, done, answered: o => done.has(o) || o.ts <= lastTaken };
    }

    /**
     * Is the dose due at `ts` answered? null for a med without several times a day, which
     * has its own rule (push.js), or when `ts` is not one of its times.
     */
    function slotAnswered(med, log, set, ts, now) {
        const slots = slotsOf(med, D.getScheduleSlots(med).length >= 2 ? null : D.predictNextDose(med, log, set));
        if (!slots.length) return null;
        const a = slotAnswers(med, log, slots, now, Math.max(ts, now) + DAY);
        const o = a.occ.find(x => x.ts === ts);
        return o ? a.answered(o) : null;
    }

    /**
     * Has the dose a reminder names been taken already, by a dose with no key of its own
     * (typed in by hand)? Asked before a Taken press on that reminder adds one. Skips do
     * not count. It is stricter than slotAnswered: a time that is only over, because a
     * later dose was taken, has no dose yet and may still get one.
     * @param {any} med
     * @param {any[]} doses   all doses, any order
     * @param {any} set
     * @param {string} key    the reminder's key
     * @param {number} [slotTs]  when it was due; worked out from the key without it
     */
    function takenByHand(med, doses, set, key, slotTs) {
        const m = /^(\d{4}-\d{2}-\d{2})(?::(\d{2}:\d{2}))?$/.exec(key.startsWith(`dose:${med.id}:`) ? key.slice(`dose:${med.id}:`.length) : '');
        const log = doses.filter(x => x.medId === med.id && !x.skipped).sort((a, b) => b.timestamp - a.timestamp);
        if (!m || !log.length || D.isPRN(med)) return false;
        const freq = D.freqOf(med);
        const nd = D.predictNextDose(med, log, set);
        const slots = slotsOf(med, nd);
        if (slots.length) {
            const day = D.clockAt(m[1], '12:00').getTime();
            const a = slotAnswers(med, log, slots, day, Math.max(day, log[0].timestamp) + 2 * DAY);
            const o = a.occ.find(x => x.key === key);
            if (o) return a.done.has(o);
        }
        // the one it says is due now has no dose
        if (nd && D.doseSlotKey(med, new Date(nd.date).getTime(), nd.time) === key) return false;
        const plan = D.getScheduleDays(med).map(e => DAY_NAMES.indexOf(e.day));
        const due = slotTs > 0 ? slotTs : D.clockAt(m[1], m[2] || (nd && nd.time)).getTime();
        // Taken late, before it is half way to the next one; or earlier on its own day, by
        // up to 12 hours (00:30 is not this evening's). By the clock alone, not by what the
        // person usually does: a dose that was really taken must never be refused here.
        let gap = freq;
        if (plan.length) { gap = 1; while (gap < 7 && !plan.includes((new Date(due).getDay() + gap) % 7)) gap++; }
        return log.some(x => !x.notifKey && x.timestamp < due + gap * DAY / 2
            && (x.timestamp >= due || (freq >= 0.95 && x.timestamp >= due - DAY / 2 && D.ymd(new Date(x.timestamp)) === m[1])));
    }

    /**
     * Every dose of a med with several times a day that still has no answer, from
     * yesterday (a late one may still have repeats to come after midnight).
     */
    function slotTimes(med, nd, slots, log, now, until) {
        const a = slotAnswers(med, log, slots, now, until);
        const from = new Date(now); from.setHours(0, 0, 0, 0);
        const yesterday = D.addDays(from, -1).getTime();
        return a.occ.filter(o => o.ts >= yesterday && !a.answered(o)).map(o => ({ ts: o.ts,
            dose: o.slot.dose != null ? o.slot.dose : nd.dose, slot: o.slot.time, anchor: o.slot.anchor || null, period: null }));
    }

    /**
     * The prediction once the dose due at `ts` is behind us, taken or not.
     * @returns {{ts:number, time:string}|null}  `time`: the clock time it is meant for, which
     *   is not the one it falls on when the clocks go forward over it
     */
    function dueAfter(med, log, set, ts, dose) {
        const dt = new Date(ts);
        const nd = D.predictNextDose(med, [{ id: `due:${med.id}:${ts}`, medId: med.id, timestamp: ts,
            date: D.ymd(dt), time: D.hm(dt), dose, estimated: true, missed: true }].concat(log), set);
        const at = nd ? new Date(nd.date).getTime() : NaN;
        return at > ts ? { ts: at, time: nd.time } : null;
    }

    /**
     * Every dose of a med taken once every so often. It starts at the latest one that is
     * not in the future, however many were missed before it: starting from the one after
     * the last logged dose went silent once those were all past.
     */
    function intervalTimes(med, log, nd, set, now, until) {
        const freq = D.freqOf(med);
        const first = new Date(nd.date).getTime();
        /** @type {(i:number) => number} */
        let at;
        let stepMs;
        if (freq < 0.95) {
            // Hours since the last dose; never closer together than an hour. Cut to the whole
            // minute at each step, as the prediction does, so that the keys agree.
            stepMs = Math.max(HOUR, Math.floor(freq * DAY / MIN + 1e-6) * MIN);
            at = i => first + i * stepMs;
        } else {
            // A day or more. The gap is the one the prediction itself keeps, which is not
            // always the interval (a usual weekday, a set clock time), and it is counted in
            // calendar days, so a daylight-saving change does not move the time.
            const after = ts => {
                const plain = D.addDaysCal(ts, freq);
                return dueAfter(med, log, set, ts, nd.dose) || { ts: plain.getTime(), time: D.hm(plain) };
            };
            const two = after(first), second = two.ts, three = after(second);
            const gap = two.time === three.time ? Math.max(1, Math.round((three.ts - second) / DAY)) : freq;
            stepMs = gap * DAY;
            const steps = [first, second];
            at = i => {
                // Whole days: each from its own date and the set clock time, so that a night
                // without a 02:30 moves that one only. A part of a day step by step, the way
                // the prediction goes on from the dose before.
                if (gap === Math.round(gap)) return i === 0 ? first : D.clockAt(D.ymd(D.addDays(new Date(second), (i - 1) * gap)), two.time).getTime();
                while (steps.length <= i) steps.push(D.addDaysCal(steps[steps.length - 1], gap).getTime());
                return steps[i];
            };
        }
        let i = Math.max(0, Math.floor((now - first) / stepMs) - 1);
        while (at(i + 1) <= now) i++;
        const out = [];
        for (let ts = at(i); ts <= until; ts = at(++i)) out.push({ ts, dose: nd.dose, slot: null, anchor: null, period: null });
        return out;
    }

    /**
     * Every dose of `med` due up to `until`, soonest first, beginning at or just before
     * now: one that is past may still have repeats of its reminder to come.
     * @param {any} med
     * @param {any[]} log   its doses with its skips (MedData.withSkips), newest first
     * @param {any} set     the settings
     * @param {number} now
     * @param {number} until
     * @returns {{nd:any, times:DoseTime[]}|null}  null when nothing can be predicted
     */
    function upcoming(med, log, set, now, until) {
        const nd = D.predictNextDose(med, log, set, { until });
        if (!nd) return null;
        const slots = slotsOf(med, nd);
        if (slots.length) return { nd, times: slotTimes(med, nd, slots, log, now, until) };
        // A set-weekday or time-of-day schedule names its own doses, each at its reminder time.
        if (Array.isArray(nd.following)) {
            const all = [new Date(nd.date).getTime()].concat(nd.following);
            const periods = [nd.period].concat(nd.followingPeriods || []);
            return { nd, times: all.map((ts, i) => ({ ts, dose: nd.dose, slot: null, anchor: null, period: periods[i] || null }))
                .filter(t => t.ts <= until) };
        }
        return { nd, times: intervalTimes(med, log, nd, set, now, until) };
    }

    window.DoseTimes = { upcoming, slotAnswered, takenByHand };
})();
