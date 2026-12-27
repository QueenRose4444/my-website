// ================================================
// app-info.js — the page's version, and what the phone app says about its reminders
// In the app, Push.appInfo() (absent on the web) says whether Android lets it remind:
// notifications, exact times, battery, and how many reminders are set. This turns
// that into plain words, for Settings > About and for one line on Home.
// ================================================
(function () {
    'use strict';
    const { escapeHtml } = window.UI;

    /** The same value as the ?v= in index.html: change them together. */
    const PAGE_VERSION = '20261227a';

    /** @type {AppInfoAnswer|null} the last answer; null until there is one */
    let info = null;
    let failed = false;
    const listeners = new Set();

    const push = () => window.Push;
    const inApp = () => !!(push() && typeof push().appInfo === 'function');
    /** Reminders are switched on here, and there are medications to remind about. */
    const wanted = () => {
        const set = window.Store.state.settings;
        return !!set.pushEnabled && set.medsTrackingEnabled !== false;
    };
    /** Is there anything to remind about in the next month? */
    function expected() {
        try { return push().buildSchedule(window.Store.state, { days: 30, max: 1 }).length > 0; } catch (e) { return false; }
    }
    const noneSet = i => i.alarms === 0 && i.notificationsAllowed !== false && expected();

    /** How long the app has to answer; setting every reminder again takes longer. */
    const ANSWER_MS = 10000, SET_MS = 30000;
    /**
     * The answer to one call to the app, or a failure when it takes longer than `ms`.
     * @template T
     * @param {() => Promise<T>} call
     * @param {number} ms
     * @returns {Promise<T>}
     */
    function within(call, ms) {
        return new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('the app did not answer')), ms);
            Promise.resolve().then(call).then(resolve, reject).finally(() => clearTimeout(t));
        });
    }

    // Calls can overlap (the page opening, coming back to it, About). Each is numbered as
    // it is asked, and an answer older than the one shown is dropped.
    let asked = 0, shown = 0;
    /** @returns {Promise<{n:number, info:AppInfoAnswer|null}>} info null: it failed */
    async function ask() {
        const n = ++asked;
        try { return { n, info: (await within(() => push().appInfo(), ANSWER_MS)) || null }; } catch (e) {
            console.warn('app info:', e);
            return { n, info: null };
        }
    }
    function show(a) {
        if (a.n < shown) return;
        shown = a.n;
        failed = !a.info;
        // a failure keeps what was known before; About says that it failed
        if (a.info) info = a.info;
        listeners.forEach(fn => fn());
    }
    const setAgain = () => within(() => push().reschedule(), SET_MS);

    /**
     * Ask the app again.
     * @param {boolean} [repair]  when no reminder is set and there should be some, set
     *   them first, so that only a real failure is reported
     */
    async function load(repair) {
        if (!inApp()) return null;
        let got = await ask();
        if (repair && got.info && wanted() && noneSet(got.info)) {
            try {
                await setAgain();
                const after = await ask();
                if (after.info) got = after;
            } catch (e) { console.warn('setting reminders:', e); /* the first answer stands */ }
        }
        show(got);
        return info;
    }

    /**
     * What stops or delays reminders on this phone, worst first. An answer the app does
     * not have (null) is not a problem. Nothing while reminders are switched off.
     * @returns {Array<{id:string, text:string, button:string, home?:string}>}
     *   `home`: the short words for Home, for the ones that stop reminders altogether
     */
    function problems() {
        if (!info || !wanted()) return [];
        const out = [];
        if (info.notificationsAllowed === false) {
            out.push({ id: 'notifications', text: 'Notifications are off for this app, so no reminder can show.', button: 'Turn on notifications',
                home: 'Reminders can\'t show: notifications are off' });
        }
        if (noneSet(info)) {
            out.push({ id: 'none', text: 'Reminders are on, but none is set on this phone.', button: 'Set them again',
                home: 'No reminders are set on this phone' });
        }
        if (info.exactAlarms === false) {
            out.push({ id: 'exact', text: 'Android does not let this app remind at an exact time, so reminders can come late.', button: 'Allow exact times' });
        }
        if (info.batteryUnrestricted === false) {
            out.push({ id: 'battery', text: 'Battery saving can delay reminders and saving in the background.', button: 'Change battery setting' });
        }
        return out;
    }

    /** Is there anything a button for this problem could do? */
    const canFix = id => id === 'none' || typeof push().openSystemSettings === 'function';
    /** What a problem's button does. */
    async function fix(id) {
        if (id === 'none') await setAgain();
        else await push().openSystemSettings(id);
        await load();
    }

    /** "0.4.0" in the app once it has answered, else the page's version. */
    const version = () => (info && info.version) || PAGE_VERSION;

    // ------------------------------------------------ Home
    function homeInner() {
        const p = problems().find(x => x.home);
        return p ? `<button type="button" class="app-warn" data-app-warn="${p.id}"><span>${escapeHtml(p.home)}</span>${window.UI.Icons.chevR}</button>` : '';
    }
    /** The place for Home's line; nothing at all on the web. */
    const homeHtml = () => inApp() ? `<div data-app-warn-slot>${homeInner()}</div>` : '';
    listeners.add(() => {
        const slot = /** @type {HTMLElement|null} */ (document.querySelector('[data-app-warn-slot]'));
        const html = homeInner();
        if (slot) { if (slot.innerHTML !== html) window.DueNow.holdRows(() => window.UI.keepFocus(slot, () => { slot.innerHTML = html; })); }
        else if (html && window.App.page === 'dashboard') window.App.render();
    });
    document.addEventListener('click', e => {
        const t = /** @type {Element} */ (e.target);
        if (t && t.closest && t.closest('[data-app-warn]')) window.Modals.settingsDrawer('about');
    });

    // Asked once the app's bridge is up, when the app comes back to the front (a setting
    // may have been changed in Android), and after a change here (reminders switched on).
    // Never in the background run, which has no screen and sets its own reminders.
    document.addEventListener('DOMContentLoaded', () => {
        if (/** @type {any} */ (window).__MEDS_HEADLESS__) return;
        let t = null;
        const soon = () => { clearTimeout(t); t = setTimeout(() => load(true), 2500); };
        soon();
        window.Store.onChange(() => { if (inApp()) soon(); });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) load(true); });
    });

    window.AppInfo = { PAGE_VERSION, ANSWER_MS, inApp, within, load, problems, canFix, fix, version, homeHtml, wanted,
        get info() { return info; }, get failed() { return failed; },
        /** @param {() => void} fn @returns {() => void} stops listening */
        onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
})();
