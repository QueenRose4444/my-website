// ================================================
// settings-about.js — Settings > About: the version, and in the phone app whether
// Android lets it remind you, what is set, and the reminder log to copy or share.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { $, $$, toast, whenAgo } = window.UI;
    const K = window.SettingsUI;
    const A = window.AppInfo;
    const Push = () => window.Push;

    /** How many log lines show before "Show all". */
    const LOG_SHORT = 15;
    /** @type {Array<{at:number, kind:string, text:string}>|null} null: not read yet */
    let log = null;
    let logFailed = false;

    const when = ts => K.section('reminders').whenWords(ts, window.Store.state.settings);

    /** What the version panel lists, as [name, value]. */
    function versionFacts() {
        const i = A.info;
        const out = [];
        if (i && i.version) out.push(['App', `${i.version}${i.build != null ? ` (build ${i.build})` : ''}`]);
        out.push(['Page', A.PAGE_VERSION]);
        if (i && i.android) out.push(['Android', String(i.android)]);
        if (i && i.device) out.push(['Phone', String(i.device)]);
        return out;
    }
    /** What the app says about its reminders; a thing it does not know is left out. */
    function reminderFacts() {
        const i = A.info, S = window.Store;
        if (!i) return [];
        const out = [['Reminders', A.wanted() ? 'on' : 'off']];
        if (i.alarms != null) out.push(['Set on this phone', i.alarms > 0 && i.lastAlarm ? `${i.alarms}, up to ${when(i.lastAlarm)}` : String(i.alarms)]);
        if (i.alarms > 0 && i.firstAlarm) out.push(['Next one', when(i.firstAlarm)]);
        if (i.exactAlarms === true) out.push(['Exact times', 'allowed']);
        if (i.waiting > 0) out.push(['Waiting to be logged', `${i.waiting} button press${i.waiting === 1 ? '' : 'es'}`]);
        if (S.isLoggedIn()) out.push(['Saved to your account', i.lastSync ? whenAgo(i.lastSync) : 'not yet']);
        if (i.lastRun !== undefined) out.push(['Last background check', i.lastRun ? whenAgo(i.lastRun) : 'not yet']);
        return out;
    }
    /** Android takes every reminder away with that permission, and tells nobody. Nothing
     *  to say where it cannot be turned off (exactAlarmsFixed). */
    const exactNote = () => A.info && A.info.exactAlarms === true && A.info.exactAlarmsFixed !== true
        ? '<div class="sr-note" id="aboutExact">Leave exact times allowed. Turning them off in Android\'s settings clears the reminders until you next open this app.</div>' : '';
    const factsHtml = facts => `<dl class="about-facts">${facts.map(([k, v]) => `<div><dt>${K.esc(k)}</dt><dd>${K.esc(v)}</dd></div>`).join('')}</dl>`;

    /** Everything on this screen as plain text, for Copy and Share. */
    function asText() {
        const set = window.Store.state.settings;
        const facts = versionFacts().concat(reminderFacts()).map(([k, v]) => `${k}: ${v}`);
        const bad = A.problems().map(p => `Problem: ${p.text}`);
        const lines = (log || []).map(l => `${D.ymd(new Date(l.at))} ${D.fmtTime(l.at, set)}  ${l.text}`);
        return ['Meds', ...facts, ...bad, ...(A.inApp() ? ['', 'Reminder log, newest first', ...(lines.length ? lines : [log ? '(empty)' : '(could not be read)'])] : [])].join('\n');
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch (e) { /* not allowed here: the older way */ }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (e) { /* ok stays false */ }
        ta.remove();
        return ok;
    }

    const hasLog = () => A.inApp() && typeof Push().reminderLog === 'function';
    let logAsked = 0;
    async function readLog() {
        if (!hasLog()) return;
        const n = ++logAsked;
        let got = null;
        try { got = await A.within(() => Push().reminderLog(), A.ANSWER_MS); } catch (e) { console.warn('reminder log:', e); }
        if (n !== logAsked) return;          // read again since
        logFailed = !Array.isArray(got);
        if (!logFailed) log = got.filter(l => l && Number(l.at) > 0);
        redraw();
    }

    function logBody(ctx) {
        if (logFailed) return '<div class="sr-note">The log could not be read.</div>';
        if (!log) return '<div class="sr-note">Reading…</div>';
        if (!log.length) return '<div class="sr-note">Nothing yet.</div>';
        const all = ctx.helpOpen.has('aboutLogAll');
        const set = ctx.set;
        const day = ts => D.ymd(new Date(ts)) === D.ymd(new Date()) ? 'today' : D.fmtDateShort(ts);
        return `<ul class="about-log">${(all ? log : log.slice(0, LOG_SHORT)).map(l =>
            `<li><time>${K.esc(`${day(l.at)} ${D.fmtTime(l.at, set)}`)}</time>${K.esc(String(l.text == null ? '' : l.text))}</li>`).join('')}</ul>
            ${log.length > LOG_SHORT ? `<div class="chip-grp" style="margin-top:8px"><button type="button" class="chip" data-info="aboutLogAll" aria-expanded="${all}">${all ? 'Show fewer' : `Show all ${log.length}`}</button></div>` : ''}`;
    }

    function mainView(ctx) {
        const app = A.inApp();
        const copyBtn = '<button type="button" class="chip" data-act="about-copy">Copy</button>';
        const html = [
            K.panel(ctx, { id: 'aboutVersion', label: 'Version',
                body: factsHtml(versionFacts()) + (hasLog() ? '' : `<div class="chip-grp" style="margin-top:8px">${copyBtn}</div>`) }),
            app ? K.panel(ctx, { id: 'aboutReminders', label: 'Reminders', scope: 'device',
                body: (A.failed ? '<div class="sr-note" id="aboutFailed">The app did not answer. Close it and open it again.</div>' : '') + (A.info ? A.problems().map(p => `<div class="about-problem" data-problem="${p.id}"><span>${K.esc(p.text)}</span>
                        ${A.canFix(p.id) ? `<button type="button" class="btn small" data-fix="${p.id}">${K.esc(p.button)}</button>` : ''}</div>`).join('')
                    + factsHtml(reminderFacts()) + exactNote()
                    : A.failed ? '' : '<div class="sr-note">Reading…</div>') }) : '',
            hasLog() ? K.panel(ctx, { id: 'aboutLog', label: 'Reminder log', scope: 'device',
                body: `<div class="sr-note">Kept on this phone only. It can name your medications.</div>
                    <div class="chip-grp" style="margin-top:8px">${copyBtn}${typeof Push().shareLog === 'function' ? '<button type="button" class="chip" data-act="about-share">Share</button>' : ''}</div>
                    ${logBody(ctx)}` }) : '',
        ].join('');
        return {
            title: 'About', html,
            bind() {
                const d = ctx.drawer;
                const act = (sel, fn) => { const b = $(sel, d); if (b) b.addEventListener('click', fn); };
                act('[data-act="about-copy"]', async () => toast(await copyText(asText()) ? 'Copied' : 'Could not copy'));
                act('[data-act="about-share"]', async () => {
                    try { await Push().shareLog(asText()); } catch (e) { toast('Could not share'); }
                });
                $$('[data-fix]', d).forEach(b => b.addEventListener('click', async () => {
                    try { await A.fix(b.dataset.fix); } catch (e) {
                        console.warn('about:', e);
                        toast(b.dataset.fix === 'none' ? 'The reminders could not be set. Close the app and open it again.'
                            : 'Android settings did not open. Open them from the phone\'s own Settings.', 'error');
                    }
                }));
            },
        };
    }

    /** The Settings drawer About was opened in, while it is open. */
    let open = null;
    function redraw() {
        if (open && open.drawer.isConnected && $('[data-level="about"]', open.drawer)) open.render();
    }
    A.onChange(redraw);
    /** Opened: ask the app and read the log again, each drawn as it answers. */
    function enter(ctx) {
        open = ctx;
        A.load();
        readLog();
    }

    // The hub row, when the app answers after the hub was drawn.
    A.onChange(() => {
        const el = document.querySelector('.drawer [data-status="about"]');
        if (el) el.textContent = status();
    });
    function status() {
        const n = A.problems().length;
        return `Version ${A.version()}${n ? ` · ${n} thing${n === 1 ? '' : 's'} to fix` : ''}`;
    }

    K.add({
        id: 'about', title: 'About', icon: 'info', group: 3, order: 3,
        status,
        view(ctx, sub) { return sub ? null : mainView(ctx); },
        enter,
    });
})();
