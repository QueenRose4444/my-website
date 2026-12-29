// ================================================
// push.js — Web Push client for the notifications-backend worker.
// Builds the next 7 days of dose + supply-low reminders from local
// state and replaces the server-side schedule whenever state changes.
// Requires a signed-in account (the worker verifies the same JWT).
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const BACKEND = 'https://notifications-backend.rosiesite.workers.dev';
    const APP = 'med-tracker-v2';

    const supported = () =>
        'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

    // pushManager.subscribe wants the VAPID key as bytes (Firefox insists)
    function b64uToU8(s) {
        s = s.replace(/-/g, '+').replace(/_/g, '/');
        while (s.length % 4) s += '=';
        const bin = atob(s);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    async function api(path, body) {
        const S = window.Store;
        const res = await S.auth.fetchWithAuth(BACKEND + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        let data = {};
        try { data = await res.json(); } catch (e) { /* non-json error */ }
        if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
        return data;
    }

    const swReg = () => navigator.serviceWorker.register('push-sw.js');

    async function enable() {
        const S = window.Store;
        if (!supported()) throw new Error('This browser can\'t do push notifications' + (/iPhone|iPad/.test(navigator.userAgent) ? ' — on iOS, add the site to your Home Screen first' : ''));
        if (!S.isLoggedIn()) throw new Error('Sign in first — reminders need your account');
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('Notifications are blocked for this site');
        const reg = await swReg();
        const { key } = await (await fetch(BACKEND + '/api/push/vapid-public-key')).json();
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToU8(key) });
        await api('/api/push/subscribe', { app: APP, subscription: sub.toJSON() });
        S.update(s => { s.settings.pushEnabled = true; });
        await reschedule(true);
    }

    async function disable() {
        const S = window.Store;
        try {
            const reg = await navigator.serviceWorker.getRegistration('push-sw.js');
            const sub = reg && await reg.pushManager.getSubscription();
            if (sub) {
                try { await api('/api/push/unsubscribe', { endpoint: sub.endpoint }); } catch (e) { /* best effort */ }
                await sub.unsubscribe();
            }
        } catch (e) { console.warn('push disable:', e); }
        S.update(s => { s.settings.pushEnabled = false; });
    }

    // ------------------------------------------------
    // Schedule builder — pure(ish): state in, notification rows out.
    // One row per upcoming dose (per SLOT for multi-daily meds, with that
    // slot's dose) plus a daily 10:00 supply-low reminder for any med whose
    // remaining supply covers ≤ settings.supplyAlertDays days of use (or
    // can't even serve the next dose).
    // ------------------------------------------------
    /**
     * Supply rows for a PRN med.
     *
     * The scheduled path measures supply in DAYS LEFT, which needs a rate of use. An
     * as-needed med has none, so the only honest alert is the one that needs no rate:
     * there is not enough left for a single typical dose. Anything else — "about 3 days
     * left" for something you might take once a month, or not at all — would be a guess
     * presented as a fact.
     *
     * @returns {Array<object>} zero or one scheduled notification
     */
    function prnSupplyRows(med, state, set, now) {
        const alertDays = set.supplyAlertDays != null ? Number(set.supplyAlertDays) : 1;
        if (alertDays <= 0) return []; // supply alerts switched off entirely
        const containers = (state.pens || []).filter(p => p.medId === med.id && !p.exhaustedDate);
        if (!containers.length) return [];

        const remaining = containers.reduce((a, p) => a + Math.max(0, p.capacity - p.used) * (p.dose || 0), 0);
        // What one dose costs: what they usually take, else the smallest they ever take.
        const doseLog = (state.shots || []).filter(x => x.medId === med.id);
        const typical = med.preferredNextDose != null ? med.preferredNextDose
            : (doseLog.length ? doseLog[doseLog.length - 1].dose
                : (med.doses && med.doses.length ? Math.min.apply(null, med.doses) : 0));
        if (!(typical > 0) || remaining >= typical) return [];

        const at = new Date(); at.setHours(10, 0, 0, 0);
        if (at.getTime() <= now) at.setDate(at.getDate() + 1);
        const cn = D.containerName(med);
        return [{
            key: `supply:${med.id}`,
            fireAt: at.getTime(),
            title: `${med.name} — none left`,
            body: `Not enough for a dose when you next need it. Time to pick up a new ${cn}.`,
            url: OPEN_URL, tag: `supply-${med.id}`,
        }];
    }

    /* ── what a dose reminder offers ───────────────────────────────────────────
     * Three settings, all synced with the account because the schedule this page
     * uploads is the account's, not this device's:
     *   reminderButtons    which buttons, in order ('taken,snooze,skip'). A phone
     *                      draws only the first `Notification.maxActions` of them and
     *                      drops the rest without saying so, so ORDER is the choice of
     *                      what a two-button phone shows.
     *   reminderSnoozeMin  how long "Remind again" waits
     *   reminderTakenAt    whether Taken logs the dose when it was due, or at the tap
     *   reminderRepeatMin  send an unanswered reminder again every N minutes ('0' = off)
     *   reminderRepeatTimes  and how many times
     * Anything unrecognised falls back to the default rather than to no buttons. */
    const REMINDER_ACTIONS = ['taken', 'snooze', 'skip'];
    const SNOOZE_CHOICES = [5, 10, 15, 30];
    /** Minutes between repeats of an unanswered reminder; 0 is off, the default. */
    const REPEAT_CHOICES = [0, 5, 10, 15, 30];
    const REPEAT_TIMES = [1, 2, 3, 5];
    /** The button orders offered in Settings. `none` sends a reminder with no buttons. */
    const BUTTON_PRESETS = [
        { value: 'taken,snooze,skip', label: 'Taken · Remind · Skip' },
        { value: 'taken,skip,snooze', label: 'Taken · Skip · Remind' },
        { value: 'taken,snooze', label: 'Taken · Remind' },
        { value: 'taken,skip', label: 'Taken · Skip' },
        { value: 'taken', label: 'Taken only' },
        { value: 'none', label: 'No buttons' },
    ];
    /**
     * @param {Settings} [set]
     * @returns {{buttons:string[], snoozeMin:number, takenAt:'due'|'tap', repeatMin:number, repeatTimes:number}}
     */
    function reminderConfig(set) {
        set = set || {};
        const known = BUTTON_PRESETS.some(x => x.value === set.reminderButtons);
        const raw = known ? String(set.reminderButtons) : BUTTON_PRESETS[0].value;
        const n = Number(set.reminderSnoozeMin);
        const every = Number(set.reminderRepeatMin);
        const times = Number(set.reminderRepeatTimes);
        return {
            buttons: raw === 'none' ? [] : raw.split(',').filter(x => REMINDER_ACTIONS.includes(x)),
            snoozeMin: SNOOZE_CHOICES.includes(n) ? n : 5,
            takenAt: set.reminderTakenAt === 'tap' ? 'tap' : 'due',
            repeatMin: REPEAT_CHOICES.includes(every) ? every : 0,
            repeatTimes: REPEAT_TIMES.includes(times) ? times : 3,
        };
    }

    /* ── a Taken pressed too late ───────────────────────────────────────────────
     * With "the time I press" chosen, Taken records the press time. For a dose so
     * overdue that its missed-dose guidance says skip rather than take, that one press
     * would record a dose nobody was warned about. The in-app Taken (Due now, Log now)
     * opens the dose form with the warning instead, and a reminder's Taken does the
     * same: nothing is recorded until the form is saved.
     *
     * Asked as of the moment the button was pressed, not when the app next runs. */

    /**
     * Would a Taken pressed at `at` be refused by the in-app rule: the dose is overdue
     * and its guidance says skip it rather than take it now?
     *
     * The dose is the reminder's own (`slotTs`, when it was due): a reminder left over
     * from a missed day is judged as that day's dose, not as whichever dose is due by
     * the time it is pressed. Without a slot (an older reminder), the med's current one.
     * @param {string} medId
     * @param {number} at  when the button was pressed
     * @param {number} [slotTs]  when the reminder's dose was due
     * @returns {object|null} the late status (MedData.lateDoseStatus) when it would
     *   be, else null
     */
    function lateSkipAt(medId, at, slotTs) {
        const S = window.Store, DN = window.DueNow;
        if (!S || !DN || !(at > 0)) return null;
        const med = (S.state.meds || []).find(m => m.id === medId);
        if (!med || med.stoppedAt || D.isPRN(med)) return null;
        const nd = Number(slotTs) > 0 ? { date: new Date(Number(slotTs)) } : DN.slotNd(med, at);
        const late = nd ? D.lateDoseStatus(med, nd, at) : null;
        return late && !DN.lateTakeOk(late) ? late : null;
    }

    /**
     * The first moment, to the millisecond, at which the dose due at `slotTs` is past
     * the point where its guidance says take it: what the service worker and the phone
     * compare a press against, so they agree with lateSkipAt to the millisecond. null
     * when that is more than 60 days away (or there is no rule to ask).
     */
    function skipFromTs(med, slotTs) {
        if (!window.DueNow || !(slotTs > 0) || D.isPRN(med)) return null;
        const skipAt = t => {
            const late = D.lateDoseStatus(med, { date: new Date(slotTs) }, t);
            return !!late && !window.DueNow.lateTakeOk(late);
        };
        // not due → due → late but take → skip: it only moves forward, so a halving search
        let lo = slotTs, hi = slotTs + 60 * 86400000;
        if (!skipAt(hi)) return null;
        if (skipAt(lo)) return lo;
        while (hi - lo > 1) {
            const mid = Math.floor((lo + hi) / 2);
            if (skipAt(mid)) hi = mid; else lo = mid;
        }
        return hi;
    }

    /**
     * Open the dose form for a Taken that was not logged (see lateSkipAt): that med,
     * that dose, at the time the button was pressed, with the late warning for the
     * reminder's own dose at the top, however long ago the press was. Saving it records
     * the dose and answers the reminder (its key); closing it records nothing.
     * @param {string} medId
     * @param {number} dose
     * @param {number} at  when Taken was pressed
     * @param {{slotTs?:number, notifKey?:string, saidLogged?:boolean}} [opts]
     *   saidLogged: the notification already said "logged" (it could not tell), so
     *   the page says it was not
     */
    function openTakenForm(medId, dose, at, opts) {
        opts = opts || {};
        if (!window.Modals || !window.Modals.logDose) return false;
        const med = (window.Store.state.meds || []).find(m => m.id === medId);
        if (!med) return false;
        if (!(Number(at) > 0)) at = Date.now();
        window.Modals.logDose(null, { medId, at: Number(at), late: true,
            ...(Number(dose) > 0 ? { dose: Number(dose) } : {}),
            ...(Number(opts.slotTs) > 0 ? { slotTs: Number(opts.slotTs) } : {}),
            ...(opts.notifKey ? { notifKey: String(opts.notifKey) } : {}) });
        if (opts.saidLogged && window.UI && window.UI.toast) {
            window.UI.toast(`${med.name} was not logged yet: it is past the time its guidance says to take it. Check, then save or close.`, 'error');
        }
        return true;
    }

    /**
     * The action buttons on a dose reminder, and the data the SW hands back.
     *
     * `slotTs` is what makes the deferred write honest: the dose is recorded at the
     * moment it was DUE, not whenever the app next runs. `snoozeMin` rides along
     * because the service worker cannot read settings; it snoozes for what the
     * button on that notification says.
     */
    function doseActions(med, dose, slotTs, set) {
        const cfg = reminderConfig(set);
        const titles = { taken: 'Taken', snooze: `Remind in ${cfg.snoozeMin}m`, skip: 'Skip' };
        const out = { data: { medId: med.id, dose, slotTs, snoozeMin: cfg.snoozeMin } };
        // "When I press it": the service worker cannot read the dose log, so it is told
        // from when this dose's guidance says skip rather than take. A Taken pressed after
        // that opens the app instead of logging (see lateSkipAt).
        if (cfg.takenAt === 'tap') {
            const from = skipFromTs(med, slotTs);
            out.data.takenAt = 'tap';
            if (from) out.data.skipFrom = from;
        }
        if (cfg.buttons.length) out.actions = cfg.buttons.map(x => ({ action: x, title: titles[x] }));
        // Also said on the row itself, where the server reads it.
        if (cfg.buttons.includes('snooze')) out.snoozeMin = cfg.snoozeMin;
        return out;
    }

    /* ── repeating an unanswered reminder ──────────────────────────────────────
     * The server repeats a reminder by itself: the row carries the rule and each
     * send writes the next copy. But the schedule this page uploads REPLACES every
     * pending row, that copy included, so the page has to say the same thing from
     * its own state: a reminder that is past, unanswered and still has repeats to
     * come is uploaded again at its next repeat time, with how many are left. The
     * times are counted from when it was first due, exactly as the server counts
     * them, so whichever of the two wrote the pending row, it fires the same minute. */
    /**
     * When a reminder first due at `base` should next be sent.
     * @returns {{fireAt:number, repeat?:{everyMin:number, times:number, left?:number}}|null}
     *   null when it is past and has nothing more to come.
     */
    function repeatAt(base, now, cfg) {
        if (!cfg.repeatMin) return base > now ? { fireAt: base } : null;
        const rule = { everyMin: cfg.repeatMin, times: cfg.repeatTimes };
        if (base > now) return { fireAt: base, repeat: rule };
        const step = cfg.repeatMin * 60000;
        const k = Math.floor((now - base) / step) + 1;      // the first repeat still ahead
        if (k > cfg.repeatTimes) return null;
        return { fireAt: base + k * step, repeat: { ...rule, left: cfg.repeatTimes - k } };
    }
    const REPEAT_UNSUPPORTED_KEY = 'meds-repeat-unsupported';
    /** Where tapping a reminder opens. The server only accepts a path from the site root. */
    const OPEN_URL = '/meds/';
    /** True when the last upload asked for repeats and the server did not know them. */
    function repeatUnsupported() {
        try { return localStorage.getItem(REPEAT_UNSUPPORTED_KEY) === '1'; } catch { return false; }
    }

    /* ── draining the intent queue ─────────────────────────────────────────────
     * The service worker cannot reach the sync API (no localStorage, so no token),
     * so a tapped action is written to IndexedDB as an intent and applied here — on
     * boot, and immediately on postMessage if a tab is already open.
     * See the long comment at the top of push-sw.js for why it works this way. */
    /* ── snoozed reminders ─────────────────────────────────────────────────────
     * The server re-sends a snoozed notification by itself, but the schedule this
     * page uploads REPLACES the whole set and would delete that copy. So a snooze is
     * remembered here, on this device only, and re-emitted by buildSchedule until it
     * fires or the dose is logged (which is also what cancels it). With repeats on, a
     * snoozed reminder that fired and was not answered repeats from its own time. */
    const SNOOZE_KEY = 'meds-snoozes-v1';
    function readSnoozes() {
        try { return JSON.parse(localStorage.getItem(SNOOZE_KEY) || '[]') || []; } catch { return []; }
    }
    function writeSnoozes(list) {
        try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(list)); } catch { /* storage full or blocked */ }
    }
    /**
     * Has a dose taken ahead of its time already answered the one due at `slotTs`? By the
     * schedule's own rule: going by what was logged up to then, the next dose is on a later
     * day (for hours apart: at a later time). Without this, a daily dose taken three hours
     * early left its reminder standing, though the schedule had already moved on.
     * The key is compared too: a next dose that only moved within its day keeps its reminder.
     * There must be such a dose, less than half an interval before: correcting an older one
     * also moves the next time a little, and must not answer a dose nobody took. For the same
     * reason, with hours between doses the next one must still be ahead.
     */
    function takenAhead(med, log, state, slotTs, key) {
        const upTo = log.filter(x => x.timestamp <= slotTs);
        if (!upTo.length || D.isPRN(med)) return false;
        const freq = D.freqOf(med);
        if (!(slotTs - upTo[0].timestamp < freq * 86400000 / 2)) return false;
        const nd = D.predictNextDose(med, D.withSkips(upTo, (state.skips || []).filter(k => k.timestamp <= slotTs), med.id), state.settings || {});
        const next = nd ? new Date(nd.date).getTime() : NaN;
        return next > (freq < 0.95 ? Math.max(slotTs, Date.now()) : slotTs) && D.padKey(D.doseSlotKey(med, next, nd.time)) !== (key || D.padKey(D.doseSlotKey(med, slotTs)));
    }
    /** Was the dose this reminder is about logged, or skipped? */
    function snoozeDone(sn, state) {
        const app = sn.data || {};
        const key = sn.key ? D.padKey(sn.key) : '';
        const med = app.medId && app.slotTs ? (state.meds || []).find(m => m.id === app.medId) : null;
        if (med && window.DoseTimes) {
            const log = (state.shots || []).filter(x => x.medId === med.id).sort((a, b) => b.timestamp - a.timestamp);
            const slot = log.length ? window.DoseTimes.slotAnswered(med, D.withSkips(log, state.skips, med.id), state.settings || {}, app.slotTs, Date.now()) : null;
            if (slot != null) return slot;
            if (takenAhead(med, log, state, app.slotTs, key)) return true;
        }
        return (state.shots || []).some(x => (key && x.notifKey && D.padKey(x.notifKey) === key)
            || (app.medId && x.medId === app.medId && app.slotTs && x.timestamp >= app.slotTs - 3600000))
            || (state.skips || []).some(k => (key && k.notifKey && D.padKey(k.notifKey) === key)
                || (app.medId && k.medId === app.medId && app.slotTs && Math.abs(k.timestamp - app.slotTs) < 60000));
    }
    function snoozeRows(state, now, cfg) {
        return readSnoozes()
            .filter(sn => !snoozeDone(sn, state))
            .map(sn => ({ sn, at: repeatAt(sn.fireAt, now, cfg) }))
            .filter(x => x.at)
            .map(({ sn, at }) => ({ key: sn.key, fireAt: at.fireAt, title: sn.title, body: sn.body,
                url: sn.url && sn.url !== './' ? sn.url : OPEN_URL, tag: sn.tag, actions: sn.actions, data: sn.data,
                ...(at.repeat ? { repeat: at.repeat } : {}),
                ...(sn.data && sn.data.snoozeMin ? { snoozeMin: sn.data.snoozeMin } : {}) }));
    }

    const INTENT_DB = 'meds-intents';
    const INTENT_STORE = 'queue';

    function openIntentDb() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(INTENT_DB, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(INTENT_STORE)) {
                    db.createObjectStore(INTENT_STORE, { keyPath: 'id' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function drainIntents() {
        if (!window.indexedDB || !window.Store) return 0;
        let db;
        try { db = await openIntentDb(); } catch { return 0; }

        const all = await new Promise(resolve => {
            try {
                const tx = db.transaction(INTENT_STORE, 'readonly');
                const req = tx.objectStore(INTENT_STORE).getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => resolve([]);
            } catch { resolve([]); }
        });
        if (!all.length) { db.close(); return 0; }
        // In the order they were tapped: the first answer to a reminder is the one that
        // counts (the Store refuses a second; only a Taken replaces a Skip). getAll() returns them in key order, which
        // put a later "Skip" ahead of an earlier "Taken" for the same reminder.
        const when = it => Number(it.tappedAt || it.at || 0);
        all.sort((a, b) => when(a) - when(b));

        let applied = 0;
        let skipped = 0;
        let snoozes = 0;
        const done = [];
        const forms = [];
        const cfg = reminderConfig(window.Store.state.settings);
        for (const it of all) {
            if (it.action === 'taken' && it.app && it.app.medId
                && cfg.takenAt === 'tap' && it.tappedAt > 0 && lateSkipAt(it.app.medId, it.tappedAt, it.app.slotTs)) {
                // Too late to take by its guidance: not logged; the form opens instead,
                // once it is claimed (below).
                forms.push(it);
            } else if (it.action === 'taken' && it.app && it.app.medId) {
                const ok = window.Store.logDoseFromNotification({
                    medId: it.app.medId,
                    dose: it.app.dose,
                    // When it was due, unless the person chose "when I tap it".
                    at: cfg.takenAt === 'tap' && it.tappedAt > 0 ? it.tappedAt : it.at,
                    notifKey: it.key,
                    slotTs: it.app.slotTs,
                });
                if (ok) applied++;
                // Delete either way. A rejected intent (already logged, med deleted) is
                // not going to succeed on a later attempt, and leaving it would retry
                // forever — the de-duplication lives in the Store, not in the queue.
                done.push(it.id);
            } else if (it.action === 'skip' && it.app && it.app.medId) {
                // Always the slot's own time: a skip is about WHICH dose, not when
                // the button was pressed.
                const id = window.Store.skipDose({
                    medId: it.app.medId,
                    at: it.app.slotTs || it.at,
                    dose: it.app.dose,
                    notifKey: it.key,
                    source: 'reminder',
                });
                if (id) skipped++;
                done.push(it.id);
            } else if (it.action === 'snooze' && it.snoozeUntil > Date.now() && it.notif) {
                const keep = readSnoozes().filter(sn => sn.key !== it.key && repeatAt(sn.fireAt, Date.now(), cfg));
                keep.push({ key: it.key, fireAt: it.snoozeUntil, data: it.app || null,
                    title: it.notif.title, body: it.notif.body, tag: it.notif.tag,
                    actions: it.notif.actions, url: it.notif.url });
                writeSnoozes(keep);
                snoozes++;
                done.push(it.id);
            } else {
                // Anything unrecognised, or a snooze that has already fired.
                done.push(it.id);
            }
        }

        await new Promise(resolve => {
            try {
                const tx = db.transaction(INTENT_STORE, 'readwrite');
                const store = tx.objectStore(INTENT_STORE);
                done.forEach(id => store.delete(id));
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            } catch { resolve(); }
        });
        // A form is opened only by the drain that takes its press out of the queue.
        // Two can run at once, in one tab (boot, a message, the tab coming back) or in
        // several (the service worker tells every tab), and they all read the same
        // queue; IndexedDB runs read-write transactions on one store one after another,
        // so only one finds the press still there.
        const claimed = forms.length ? await new Promise(resolve => {
            const got = [];
            try {
                const tx = db.transaction(INTENT_STORE, 'readwrite');
                const store = tx.objectStore(INTENT_STORE);
                forms.forEach(it => {
                    const req = store.get(it.id);
                    req.onsuccess = () => {
                        const cur = req.result;
                        if (cur && Number(cur.tappedAt) === Number(it.tappedAt)) { store.delete(it.id); got.push(it); }
                    };
                });
                tx.oncomplete = () => resolve(got);
                tx.onerror = () => resolve([]);
            } catch { resolve([]); }
        }) : [];
        db.close();

        // One form at a time: the latest press. Any others were not logged either.
        if (claimed.length) {
            claimed.sort((a, b) => when(a) - when(b));
            const it = claimed[claimed.length - 1];
            // `opened`: the service worker knew and opened the app without saying
            // "logged". Without it (an older reminder, or one that could not tell) the
            // notification already said "Dose logged", so the page says it was not.
            openTakenForm(it.app.medId, it.app.dose, it.tappedAt,
                { slotTs: it.app.slotTs, notifKey: it.key, saidLogged: !it.opened });
            if (claimed.length > 1 && window.UI && window.UI.toast) {
                window.UI.toast(`${claimed.length - 1} more late dose${claimed.length === 2 ? ' was' : 's were'} not logged. Check Due now.`);
            }
        }
        if (snoozes && window.Store.state.settings.pushEnabled) rescheduleDebounced();
        if (applied || skipped) {
            if (window.UI && window.UI.toast) {
                const n = (k) => `${k} dose${k === 1 ? '' : 's'}`;
                window.UI.toast([applied ? `${n(applied)} logged` : '', skipped ? `${n(skipped)} skipped` : '']
                    .filter(Boolean).join(', ') + ' from a reminder');
            }
            if (window.Store.flushToServer) window.Store.flushToServer();
            if (window.App && window.App.render) window.App.render();
        }
        return applied;
    }

    /** What the server is sent: 7 days, and the 64 rows it keeps from one upload. */
    const SCHEDULE_DAYS = 7, SCHEDULE_MAX = 64;

    /**
     * The soonest `max` reminders, but never none for a medication: each one's first
     * reminder is kept before any second one, so a medication taken many times a day
     * cannot push out one taken weekly.
     * @param {any[]} rows
     * @param {number} max
     * @param {boolean} [whole]  end with a whole day: the first day that does not fit is left
     *   out, with all after it, so that "set up to 19 Jan" is true of every medication
     *   (each one's first reminder still stays). Not when that is the very first day.
     */
    function fitRows(rows, max, whole) {
        rows.sort((a, b) => a.fireAt - b.fireAt);
        if (rows.length <= max) return rows;
        const seen = new Set(), keep = new Set();
        for (const r of rows) {
            const of = r.data && r.data.medId ? 'dose:' + r.data.medId : r.key;
            if (!seen.has(of) && keep.size < max) keep.add(r);
            seen.add(of);
        }
        const firsts = new Set(keep);
        for (const r of rows) if (keep.size < max) keep.add(r);
        const kept = rows.filter(r => keep.has(r));
        if (!whole) return kept;
        const cut = new Date(rows.find(r => !keep.has(r)).fireAt); cut.setHours(0, 0, 0, 0);
        const days = kept.filter(r => r.fireAt < cut.getTime() || firsts.has(r));
        return rows[0].fireAt < cut.getTime() ? days : kept;
    }

    /**
     * Every reminder from now on.
     * @param {any} state
     * @param {{days?:number, max?:number}} [opts]  how far ahead, and how many at most. The
     *   app asks for more than the web: its reminders are set on the phone itself.
     */
    function buildSchedule(state, opts) {
        // A reminder is uploaded until it is past, even inside the server's 30 s early
        // window: a schedule upload replaces every pending row, so leaving an imminent
        // one out here deleted it before it was sent. The server itself refuses
        // to re-add a key and time it has already sent, so it is never sent twice.
        const now = Date.now();
        const days = opts && opts.days > 0 ? opts.days : SCHEDULE_DAYS;
        const max = opts && opts.max > 0 ? opts.max : SCHEDULE_MAX;
        const horizon = now + days * 86400000;
        const set = state.settings || {};
        const rows = [];
        const cfg = reminderConfig(set);
        const snoozed = new Set(readSnoozes().map(sn => D.padKey(sn.key)));
        /** When the dose reminder for the slot at `ts` should next be sent: at `ts`
         *  while that is ahead; after it, only while the slot is unanswered and has
         *  repeats to come (see repeatAt). */
        const keyDone = key => (state.shots || []).some(x => x.notifKey && D.padKey(x.notifKey) === key)
            || (state.skips || []).some(k => k.notifKey && D.padKey(k.notifKey) === key);
        const dueOrRepeat = (ts, key, medId) => {
            const at = repeatAt(ts, now, cfg);
            if (!at) return at;
            // Not due yet but already answered: a dose logged ahead of time from the
            // Due now list carries its slot's key, and needs no reminder.
            if (ts > now) return keyDone(key) ? null : at;
            if (snoozed.has(key)) return null;   // its snoozed copy carries on from its own time
            return snoozeDone({ key, data: { medId, slotTs: ts } }, state) ? null : at;
        };

        // Medications switched off: no dose or supply reminders at all.
        for (const med of set.medsTrackingEnabled === false ? [] : (state.meds || [])) {
            // A stopped med has no next dose and no supply to run low, so it gets no
            // reminders. Worth being explicit: this schedule is pushed to the server and
            // fires for days, so without this you keep being told to take something
            // you deliberately stopped.
            if (med.stoppedAt) continue;
            // PRN: no interval, so no dose reminder and no "days of supply left" —
            // both need a rate of use that an as-needed med does not have. A reminder
            // to take something you take only when you need it is noise, and guessing
            // a rate to compute days-left would be a made-up number shown as fact.
            // Running out still matters; that is the "not enough for a dose" check
            // below, which needs no rate. The min-gap protection is separate.
            if (D.isPRN(med)) {
                rows.push(...prnSupplyRows(med, state, set, now));
                // The ONE reminder a PRN med can honestly send: not "take this",
                // which it cannot know, but "you asked to be told when you could".
                if (med.remindAt > now && med.remindAt < horizon) {
                    rows.push({
                        key: `allowed:${med.id}:${med.remindAt}`,
                        fireAt: med.remindAt,
                        title: `${med.name} — you can take another`,
                        body: 'You asked to be reminded when the gap was up.',
                        url: OPEN_URL, tag: `allowed-${med.id}`,
                    });
                }
                continue;
            }
            const doseLog = (state.shots || []).filter(x => x.medId === med.id)
                .sort((a, b) => b.timestamp - a.timestamp);
            if (!doseLog.length) continue; // nothing to predict from yet
            const freq = D.freqOf(med);
            // A skipped slot counts as answered: the next reminder is for the one after.
            const plan = window.DoseTimes.upcoming(med, D.withSkips(doseLog, state.skips, med.id), set, now, horizon);
            if (!plan) continue;
            const nd = plan.nd;
            const slots = D.getScheduleSlots(med);
            // The site is known for the next dose only: the ones after it depend on where
            // that one goes.
            let site = set.shotLocationTrackingEnabled && nd.location && (!med.type || med.type === 'injection') ? ' · ' + nd.location : '';
            for (const t of plan.times) {
                // Keyed by the DAY it is due (and the time, more than once a day), not its
                // place in this list: a key like "the next one" is the same every week, and
                // a Taken from last week would make this week's look like a duplicate.
                const key = D.doseSlotKey(med, t.ts, t.slot || undefined);
                const at = dueOrRepeat(t.ts, key, med.id);
                if (!at) continue;
                // "your before bed dose" beats "your 22:30 dose" on a lock screen — it is
                // the phrasing the user set it up with.
                const which = t.slot ? ` — ${D.anchorLabel(t.anchor) ? `your ${D.anchorLabel(t.anchor)} dose` : `${D.fmtTimeStr(t.slot, set)} dose`}`
                    : (t.period ? ` — your ${t.period.name} dose` : '') + site;
                site = '';
                rows.push({
                    key,
                    fireAt: at.fireAt,
                    title: `${med.name} due`,
                    body: D.fmtDoseCount(med, t.dose, state.pens) + which,
                    url: OPEN_URL, tag: t.slot ? `dose-${med.id}-${t.slot}` : `dose-${med.id}`,
                    ...doseActions(med, t.dose, t.ts, set),
                    ...(at.repeat ? { repeat: at.repeat } : {}),
                });
            }

            // supply-low: measured in total drug amount so split doses and
            // mixed container strengths count correctly
            const alertDays = set.supplyAlertDays != null ? Number(set.supplyAlertDays) : 1;
            const containers = (state.pens || []).filter(p => p.medId === med.id && !p.exhaustedDate);
            if (alertDays > 0 && containers.length) {
                const remaining = containers.reduce((a, p) => a + Math.max(0, p.capacity - p.used) * (p.dose || 0), 0);
                const dailyUse = (freq < 0.95 && slots.length >= 2)
                    ? slots.reduce((a, sl) => a + (sl.dose != null ? sl.dose : nd.dose || 0), 0)
                    : (nd.dose || 0) / Math.max(freq, 1 / 24);
                const daysLeft = dailyUse > 0 ? remaining / dailyUse : Infinity;
                if (daysLeft <= alertDays || remaining < (nd.dose || 0)) {
                    const at = new Date(); at.setHours(10, 0, 0, 0);
                    if (at.getTime() <= now) at.setDate(at.getDate() + 1);
                    const cn = D.containerName(med);
                    rows.push({
                        key: `supply:${med.id}`,
                        fireAt: at.getTime(),
                        title: `${med.name} — supply low`,
                        body: remaining < (nd.dose || 0)
                            ? `Not enough left for your next dose. Time to pick up a new ${cn}.`
                            : `About ${daysLeft < 1 ? D.fmtDur(daysLeft) : `${Math.round(daysLeft * 10) / 10} day${daysLeft >= 0.95 && daysLeft < 1.05 ? '' : 's'}`} of doses left. Time to pick up a new ${cn}.`,
                        url: OPEN_URL, tag: `supply-${med.id}`,
                    });
                }
            }
        }
        // Snoozed reminders are re-sent from here so this upload does not delete them.
        // Their keys are past slots, which the loop above never produces again.
        rows.push(...snoozeRows(state, now, cfg));
        // "How is the pain now?" at the moment a pain medicine should be working, for
        // each dose that followed a logged pain. Logging the re-rate removes it.
        if (set.painTrackingEnabled && window.Pain) {
            window.Pain.followUps(state, now, D.medPeakHours, window.Pain.dismissedFollowUps())
                .filter(f => !f.due && f.dueAt < horizon)
                .forEach(f => rows.push({
                    key: `followup:${f.dose.id}`, fireAt: f.dueAt,
                    title: 'How is the pain now?',
                    body: `${f.med.name} should be working by now. Tap to re-rate it.`,
                    url: OPEN_URL, tag: `followup-${f.dose.id}`,
                }));
        }
        // The web's 64 are sent again at each visit; what the app asked for may have to last.
        return fitRows(rows, max, !!(opts && opts.max > 0));
    }

    // The last schedule the server accepted from this page. Every synced change asks
    // for an upload, from every device with reminders on, and each one rewrites the
    // whole schedule server-side; an identical one is skipped. A failed upload is
    // tried again when the device is back online, or after a minute.
    let lastSent = '';
    let retryT = null;
    const retrySoon = () => {
        clearTimeout(retryT);
        retryT = setTimeout(() => reschedule(), navigator.onLine === false ? 5 * 60000 : 60000);
    };
    window.addEventListener('online', () => { if (retryT) { clearTimeout(retryT); retryT = null; reschedule(); } });

    async function reschedule(force) {
        const S = window.Store;
        if (!S || (!force && !S.state.settings.pushEnabled)) return;
        if (!S.isLoggedIn()) return;
        try {
            const rows = buildSchedule(S.state);
            // Reminders answered here (a dose or skip logged against their key) in the
            // last 3 days. The server keeps "Remind again" and repeat copies it made
            // itself, even ones another device asked for, and drops only these.
            const since = Date.now() - 3 * 86400000;
            const cancel = [...new Set([...(S.state.shots || []), ...(S.state.skips || [])]
                .filter(x => typeof x.notifKey === 'string' && x.notifKey && Number(x.timestamp || x.at || 0) >= since)
                .map(x => x.notifKey))];
            const body = JSON.stringify({ rows, cancel });
            if (!force && body === lastSent) return;
            const res = await api('/api/push/schedule', { app: APP, notifications: rows, cancel });
            lastSent = body;
            clearTimeout(retryT); retryT = null;
            // A server from before repeats existed keeps the reminders and ignores the
            // rule, without saying so; its answer has no `repeating`. Settings says it.
            if (rows.some(r => r.repeat)) {
                try {
                    if (res && res.repeating === undefined) localStorage.setItem(REPEAT_UNSUPPORTED_KEY, '1');
                    else localStorage.removeItem(REPEAT_UNSUPPORTED_KEY);
                } catch { /* storage blocked */ }
            }
        } catch (e) {
            console.warn('push schedule failed:', e.message);
            retrySoon();
        }
    }

    let debounceT = null;
    function rescheduleDebounced() {
        clearTimeout(debounceT);
        debounceT = setTimeout(() => reschedule(), 3000);
    }

    const test = () => api('/api/push/test', { app: APP });

    /* How many action buttons this device draws on a notification. Browsers cap it
     * (`Notification.maxActions`) and drop the rest without saying so, and the cap
     * differs between a desktop browser, a phone browser and an installed app, so
     * the reminder buttons are chosen from what the device reports, not assumed. */
    const maxActions = () => {
        const n = supported() ? /** @type {any} */ (Notification).maxActions : null;
        return typeof n === 'number' ? n : null;
    };
    const installed = () =>
        !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || /** @type {any} */ (navigator).standalone);

    /** Shows a local notification carrying three buttons, straight from this page's
     *  service worker (no server involved), so the person can count what appears.
     *  It needs no account: it asks for notification permission itself if unasked. */
    async function buttonTest() {
        if (!supported()) throw new Error("This browser can't do push notifications");
        if (Notification.permission === 'default') await Notification.requestPermission();
        if (Notification.permission !== 'granted') throw new Error('Notifications are blocked for this site');
        const reg = await swReg();
        await navigator.serviceWorker.ready;
        await reg.showNotification('Button test', /** @type {any} */ ({
            body: 'Count the buttons on this notification. Tapping one does nothing.',
            tag: 'button-test',
            actions: [
                { action: 'test-1', title: 'Taken' },
                { action: 'test-2', title: 'Skip' },
                { action: 'test-3', title: 'Remind 5m' },
            ],
            data: { test: true },
        }));
    }

    function init() {
        const S = window.Store;
        if (!S) return;
        S.onChange(what => {
            if (what !== 'sync' && S.state.settings.pushEnabled) rescheduleDebounced();
        });
        // keep the subscription + schedule fresh on every boot
        if (S.state.settings.pushEnabled && supported() && Notification.permission === 'granted') {
            swReg().then(() => rescheduleDebounced()).catch(() => { });
        }

        // Anything tapped on a notification since this app was last open.
        // Unconditional: the queue may hold intents from a session where push was
        // later disabled, and those doses were still really taken.
        drainIntents().catch(() => { });
        if (navigator.serviceWorker) {
            navigator.serviceWorker.addEventListener('message', e => {
                if (e.data && e.data.type === 'meds-intent') drainIntents().catch(() => { });
            });
        }
        // Coming back to a backgrounded tab is the other moment a tap could have
        // happened without this page ever reloading.
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) drainIntents().catch(() => { });
        });
    }
    // app.js registers its DOMContentLoaded first (script order) and runs
    // Store.init synchronously — the timeout puts us safely after it
    document.addEventListener('DOMContentLoaded', () => setTimeout(init, 0));

    window.Push = { supported, enable, disable, reschedule, buildSchedule, test, drainIntents, maxActions, installed, buttonTest,
        reminderConfig, BUTTON_PRESETS, SNOOZE_CHOICES, REPEAT_CHOICES, REPEAT_TIMES, repeatUnsupported, BACKEND,
        lateSkipAt, openTakenForm,
        /** Is this reminder's dose answered? {key, data: {medId, slotTs}} @see snoozeDone */
        reminderAnswered: r => snoozeDone(r, window.Store.state) };
})();
