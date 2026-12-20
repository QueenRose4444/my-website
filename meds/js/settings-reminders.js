// ================================================
// settings-reminders.js — Settings > Reminders: reminders on this phone (with the
// next one that is set), the times of day, what "Taken" logs, and Advanced
// reminders (lead time, the buttons on a reminder, snooze, repeats, supply alerts,
// and the tests). Each time of day opens its own small editor.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, $, $$, escapeHtml, toast } = window.UI;
    const K = window.SettingsUI;
    const Push = () => window.Push;

    const isNative = () => !!(Push() && Push().isNative && Push().isNative());

    /** "midnight", "noon", or the time in the person's format. */
    function clockWord(hm, set) {
        if (hm === '00:00' || hm === '24:00') return 'midnight';
        if (hm === '12:00') return 'noon';
        return D.fmtTimeStr(hm, set);
    }
    /** @param {Period} p */
    const periodRange = (p, set) => `${clockWord(p.start, set)} to ${clockWord(p.end, set)}`;

    /** Reminders can be shown here at all: the browser can, and the web page is signed in (or this is the app). */
    const pushPossible = S => !!(Push() && Push().supported()) && (S.isLoggedIn() || isNative());
    /**
     * Reminders really come to this phone: switched on here, possible here, and there are
     * medications to remind about. The status, the switch and the test button all ask this.
     */
    const pushActive = S => !!S.state.settings.pushEnabled && pushPossible(S) && S.state.settings.medsTrackingEnabled !== false;

    /** The hub row: on or off here, then each time of day and when it reminds. */
    function status(S) {
        const set = S.state.settings;
        if (set.medsTrackingEnabled === false) return 'Off · medications are switched off';
        const times = D.periodsOf(set).map(p => `${p.name} ${D.fmtTimeStr(p.remindAt, set)}`).join(', ');
        return `${pushActive(S) ? 'On' : 'Off'}${times ? ' · ' + times : ''}`;
    }

    /** The Advanced reminders row: snooze, repeats and how many buttons. */
    function advancedStatus(set) {
        const P = Push();
        if (!P) return '';
        const rc = P.reminderConfig(set);
        const n = rc.buttons.length;
        return [`Snooze ${rc.snoozeMin} min`,
            rc.repeatMin ? `repeat every ${rc.repeatMin} min` : 'no repeat',
            n ? `${n} button${n === 1 ? '' : 's'}` : 'no buttons'].join(' · ');
    }

    /** When, in the app's own words: "today 9:00 PM", "tomorrow 9:00 AM", "Wed 9:00 AM", "28 Dec 9:00 AM". */
    function whenWords(ts, set) {
        const at = window.Views.atText(ts, set);
        return D.ymd(new Date(ts)) === D.ymd(new Date()) ? `today ${at}` : at;
    }

    /**
     * The next reminder this schedule sets, from the same schedule the server is sent:
     * when, and for what ("Estradiol patch and 2 more"). Null when there is none.
     */
    function nextReminder(S) {
        const P = Push();
        if (!P || !P.buildSchedule) return null;
        let rows = [];
        try { rows = P.buildSchedule(S.state); } catch (e) { return null; }
        const now = Date.now();
        rows = rows.filter(r => r.fireAt > now);
        if (!rows.length) return null;
        const at = rows[0].fireAt;
        const same = rows.filter(r => r.fireAt === at);
        const names = same.map(r => String(r.title || '').replace(/ due$/, '').replace(/ — .*$/, ''));
        return { at, what: names[0] + (names.length > 1 ? ` and ${names.length - 1} more` : '') };
    }

    // ------------------------------------------------ the section
    function mainView(ctx) {
        const S = ctx.S, set = ctx.set;
        const P = Push();
        const loggedIn = S.isLoggedIn();
        const periods = D.periodsOf(set);

        let pushBody;
        if (!(P && P.supported())) {
            pushBody = `<div class="sr-note">This browser can't show reminders.${/iPhone|iPad/.test(navigator.userAgent)
                ? ' On iPhone or iPad: add the site to your Home Screen first (iOS 16.4 or later), then look again.' : ''}</div>`;
        } else if (set.medsTrackingEnabled === false) {
            pushBody = '<div class="sr-note">Medications are switched off in What I track, so there is nothing to remind you about.</div>';
        } else if (!loggedIn && !isNative()) {
            pushBody = `<div class="sr-note">Reminders on the web need an account, to send them to you. Everything else works without one.</div>
                <div class="chip-grp" style="margin-top:8px"><button type="button" class="chip" data-act="login">Log in</button><button type="button" class="chip" data-act="register">Register</button></div>`;
        } else {
            const on = pushActive(S);
            const nx = on ? nextReminder(S) : null;
            pushBody = K.row(`Reminders on ${escapeHtml(K.here())}`,
                `<div class="toggle ${on ? 'on' : ''}" data-act="push-toggle" role="switch" tabindex="0" aria-checked="${on}" aria-label="Reminders on ${escapeHtml(K.here())}"></div>`,
                { id: 'pushRow', note: 'Doses and low supply' })
                + `<div class="next-reminder" id="nextReminder">${!on ? 'Off: no reminders come here.'
                    : nx ? `Next: <strong>${escapeHtml(whenWords(nx.at, set))}</strong>, ${escapeHtml(nx.what)}`
                        : 'Nothing to remind you about in the next 7 days.'}</div>`;
        }

        const isDefault = JSON.stringify(periods) === JSON.stringify(D.cleanPeriods(D.DEFAULT_PERIODS));
        const takenAt = window.DueNow.config(set).takenAt;

        const html = [
            K.panel(ctx, { id: 'pushBlock', label: 'Reminders', scope: 'device', body: pushBody }),
            K.panel(ctx, {
                id: 'periodsBlock', label: 'Times of day', scope: 'account',
                help: 'A medication can be set to one of these instead of a clock time. Its reminder comes at the reminder time, and a dose taken any time in the hours counts as that one. An end at or before the start runs past midnight.',
                body: `<div class="set-list">${periods.map(p => K.link(`reminders/period:${p.id}`,
                    escapeHtml(p.name), escapeHtml(periodRange(p, set)),
                    { right: `reminds ${escapeHtml(D.fmtTimeStr(p.remindAt, set))}` })).join('')}
                    <button type="button" class="set-link set-add" data-act="period-add">${K.ICONS.plus}<span class="sl-text"><span class="sl-title">Add a time of day</span></span></button>
                </div>
                ${isDefault ? '' : '<div class="chip-grp" style="margin-top:8px"><button type="button" class="btn small ghost" data-act="period-reset">Back to Morning and Night</button></div>'}`,
            }),
            K.panel(ctx, {
                id: 'takenBlock', label: '"Taken" logs the time', scope: 'account',
                help: 'The Taken button on a due dose says the time it logs. The ⋯ beside it has the other time, Other time… and Skip. The same choice sets what "All taken" and the Taken on a reminder log.',
                body: K.chipRow('', K.chip('reminderTakenAt', 'due', 'the time it was due', takenAt)
                    + K.chip('reminderTakenAt', 'tap', 'the time I press', takenAt),
                { id: 'reminderTakenRow', note: 'Used by the Taken buttons and the reminder.' }),
            }),
            `<div class="set-list set-list-solo">${K.link('reminders/advanced', 'Advanced reminders', escapeHtml(advancedStatus(set)))}</div>`,
        ].join('');

        return {
            title: 'Reminders', html,
            bind() {
                const act = (sel, fn) => { const b = $(sel, ctx.drawer); if (b) b.addEventListener('click', fn); };
                act('[data-act="login"]', () => { ctx.close(); window.Modals.authModal('login'); });
                act('[data-act="register"]', () => { ctx.close(); window.Modals.authModal('register'); });
                act('[data-act="push-toggle"]', async () => {
                    try {
                        if (S.state.settings.pushEnabled) {
                            await Push().disable();
                            toast('Reminders off for this device');
                        } else {
                            await Push().enable();
                            toast('Reminders on — schedule synced');
                        }
                    } catch (e) {
                        toast(e.message || 'Could not change notifications');
                    }
                    ctx.render();
                });
                act('[data-act="period-add"]', () => {
                    const id = 'p-' + Date.now().toString(36);
                    S.update(s => { s.settings.periods = D.cleanPeriods(D.periodsOf(s.settings).concat([{
                        id, name: 'New time', start: '17:00', end: '21:00', remindAt: '18:00' }])); });
                    ctx.go(`reminders/period:${id}`);
                });
                act('[data-act="period-reset"]', () => {
                    S.update(s => { s.settings.periods = D.DEFAULT_PERIODS.map(p => Object.assign({}, p)); });
                    ctx.render();
                });
            },
        };
    }

    // ------------------------------------------------ one time of day
    function periodView(ctx, id) {
        const S = ctx.S, set = ctx.set;
        const p = D.periodsOf(set).find(x => x.id === id);
        if (!p) return null;
        const users = S.state.meds.filter(m => m.schedulePeriod === id
            || D.getScheduleDays(m).some(e => e.period === id)).length;
        const html = K.panel(ctx, {
            id: 'periodEdit', label: 'Time of day', scope: 'account',
            body: `<div class="period-row" data-period-row="${escapeHtml(p.id)}">
                    <div class="pr-fields">
                        <label class="pr-name">Name<input data-pf="name" maxlength="40" value="${escapeHtml(p.name)}"></label>
                        <label>From<input type="time" data-pf="start" value="${p.start}"></label>
                        <label>To<input type="time" data-pf="end" value="${p.end === '24:00' ? '00:00' : p.end}"></label>
                        <label>Reminder<input type="time" data-pf="remindAt" value="${p.remindAt}"></label>
                    </div>
                </div>
                <div class="sr-note" style="margin-top:8px">${users ? `Used by ${users} medication${users === 1 ? '' : 's'}.` : 'No medication uses it yet.'} Changes are saved as you leave each field.</div>
                <div class="chip-grp" style="margin-top:10px"><button type="button" class="btn small ghost danger-text" data-period-del="${escapeHtml(p.id)}">${Icons.trash} Remove <span data-period-name>${escapeHtml(p.name)}</span></button></div>`,
        });
        return {
            title: p.name, html,
            bind() {
                // Each change is saved when a field is left, through the same cleaning
                // the store applies, so a half-typed name never lands. Nothing is redrawn:
                // the field is left by pressing something (Back, Remove, the X), and a
                // redraw between that press and its release would lose the press. Only
                // the name shows elsewhere on this screen, and it is updated in place.
                $$('[data-period-row] [data-pf]', ctx.drawer).forEach(el => el.addEventListener('change', () => {
                    const inp = /** @type {HTMLInputElement} */ (el);
                    const field = inp.dataset.pf;
                    const cur = D.periodsOf(S.state.settings).find(x => x.id === id);
                    if (!cur) return;
                    const shown = f => f === 'end' && cur.end === '24:00' ? '00:00' : cur[f];
                    let v = String(inp.value || '').trim();
                    if (field === 'end' && v === '00:00') v = '24:00';
                    const next = D.cleanPeriods(D.periodsOf(S.state.settings).map(x => x.id === id ? Object.assign({}, x, { [field]: v }) : x));
                    const saved = v && next.find(x => x.id === id);
                    // an empty or unusable value: the field goes back to what is saved
                    if (!saved) { inp.value = shown(field); return; }
                    S.update(s => { s.settings.periods = next; });
                    if (field === 'name') {
                        inp.value = saved.name;
                        const h = $('#drawerTitle', ctx.drawer);
                        if (h) h.textContent = saved.name;
                        $$('[data-period-name]', ctx.drawer).forEach(x => { x.textContent = saved.name; });
                    }
                }));
                $$('[data-period-del]', ctx.drawer).forEach(b => b.addEventListener('click', () => {
                    const before = D.periodsOf(S.state.settings);
                    const gone = before.find(x => x.id === id);
                    S.update(s => { s.settings.periods = D.cleanPeriods(D.periodsOf(s.settings).filter(x => x.id !== id)); });
                    ctx.up();
                    toast(`${gone ? gone.name : 'Time of day'} removed${users ? `: ${users} medication${users === 1 ? '' : 's'} using it go back to their own time` : ''}`, '',
                        { actions: [{ label: 'Undo', act: () => { S.update(s => { s.settings.periods = D.cleanPeriods(before); }); if (ctx.drawer.isConnected) ctx.render(); } }] });
                }));
            },
        };
    }

    // ------------------------------------------------ Advanced reminders
    function advancedView(ctx) {
        const S = ctx.S, set = ctx.set;
        const P = Push();
        const chip = K.chip;
        const dn = window.DueNow;
        const rc = P ? P.reminderConfig(set) : null;
        const cur = rc ? (rc.buttons.length ? rc.buttons.join(',') : 'none') : '';

        // The Log page's "Take now" uses it too, so it is here whether Home's list is on or off.
        const dueBody = K.chipRow('List a dose before it is due', dn.LEAD_CHOICES.map(n => chip('dueSoonMin', String(n),
                n === 0 ? 'Not before' : n === 60 ? '1 hour' : n + ' min', String(dn.config(set).leadMin))).join(''),
            { id: 'dueSoonRow', note: set.dueNowList !== false ? 'On Home and under "Take now" on the Log page.'
                : 'Under "Take now" on the Log page. The Due now list on Home is off.' })
            + (set.dueNowList !== false ? ''
                : `<div class="set-list set-list-solo" style="margin-top:8px">${K.link('home', 'Home screen', 'Turn the Due now list on')}</div>`);

        const reminderBody = rc ? [
            K.chipRow('Buttons on a dose reminder, in order', P.BUTTON_PRESETS.map(x => chip('reminderButtons', x.value, x.label, cur)).join(''),
                { id: 'reminderButtonsRow', note: 'A phone that shows fewer buttons keeps the first ones.' }),
            K.chipRow('"Remind" brings it back after', P.SNOOZE_CHOICES.map(n => chip('reminderSnoozeMin', String(n), n + ' min', String(rc.snoozeMin))).join(''),
                { id: 'reminderSnoozeRow' }),
            K.chipRow('If a reminder is not answered, send it again', P.REPEAT_CHOICES.map(n =>
                chip('reminderRepeatMin', String(n), n ? `every ${n} min` : 'Off', String(rc.repeatMin))).join(''), { id: 'reminderRepeatRow' }),
            rc.repeatMin ? K.chipRow('up to', P.REPEAT_TIMES.map(n =>
                chip('reminderRepeatTimes', String(n), n === 1 ? 'once' : `${n} times`, String(rc.repeatTimes))).join(''), { id: 'reminderRepeatTimesRow' })
                + `<div class="sr-note" id="reminderRepeatInfo">${P.repeatUnsupported()
                    ? 'The reminder server has not been updated for repeats yet: reminders arrive once for now.'
                    : 'It stops when you answer it (Taken or Skip, on the reminder or in the app). "Remind" starts the count again.'}</div>` : '',
            K.row('Supply alert when this many days are left, or fewer',
                `<input class="setting-input" style="width:80px" type="number" min="0" step="0.5" data-num="supplyAlertDays" aria-label="Supply alert days" value="${set.supplyAlertDays != null ? set.supplyAlertDays : 1}">`,
                { id: 'supplyAlertRow' }),
        ].join('') : '';

        let testBody = '';
        if (P && P.supported()) {
            const n = P.maxActions();
            const where = P.installed() ? 'installed app' : 'browser';
            let line;
            if (n == null) line = `This ${where} does not say how many buttons it shows on a reminder.`;
            else {
                // Say which of the chosen buttons that leaves, by name.
                const names = { taken: 'Taken', snooze: 'Remind', skip: 'Skip' };
                const chosen = rc.buttons;
                const cut = chosen.length > n
                    ? ` With your order that is ${chosen.slice(0, n).map(k => names[k]).join(' and ') || 'none'}; ${
                        chosen.slice(n).map(k => names[k]).join(' and ')} will not show here.` : '';
                line = `This ${where} shows up to ${n} button${n === 1 ? '' : 's'} on a reminder.${cut}`;
            }
            testBody = `<div class="sr-note" id="pushButtonsInfo">${escapeHtml(line)}</div>
                <div class="chip-grp" style="margin-top:8px">
                    ${pushActive(S) ? '<button type="button" class="chip" data-act="push-test">Send test notification</button>' : ''}
                    <button type="button" class="chip" data-act="push-button-test">Show a 3-button test</button>
                </div>`;
        } else {
            testBody = '<div class="sr-note">This browser can\'t show reminders, so there is nothing to test here.</div>';
        }

        const html = [
            K.panel(ctx, { id: 'dueSoonBlock', label: 'Due now list', scope: 'account', body: dueBody }),
            K.panel(ctx, {
                id: 'reminderOptsBlock', label: 'On a reminder', scope: 'account',
                help: 'These are saved with your account, so every phone of yours gets the same buttons. They apply on any phone where reminders are on.',
                body: reminderBody,
            }),
            K.panel(ctx, { id: 'pushTestBlock', label: 'Test reminders', scope: 'device', body: testBody }),
        ].join('');

        return {
            title: 'Advanced reminders', html,
            bind() {
                const act = (sel, fn) => { const b = $(sel, ctx.drawer); if (b) b.addEventListener('click', fn); };
                act('[data-act="push-button-test"]', async () => {
                    try {
                        await Push().buttonTest();
                        toast('Test shown: count the buttons on it');
                    } catch (e) {
                        toast(e.message || 'Test failed');
                    }
                });
                act('[data-act="push-test"]', async () => {
                    try {
                        const r = await Push().test();
                        toast(`Test sent to ${r.devices} device${r.devices === 1 ? '' : 's'} — check your notifications`);
                    } catch (e) {
                        toast(e.message || 'Test failed');
                    }
                });
            },
        };
    }

    K.add({
        id: 'reminders', title: 'Reminders', icon: 'bell', group: 1, order: 1,
        status, advancedStatus, nextReminder, periodRange, pushActive,
        view(ctx, sub) {
            if (!sub) return mainView(ctx);
            if (sub === 'advanced') return advancedView(ctx);
            if (sub.startsWith('period:')) return periodView(ctx, sub.slice(7));
            return null;
        },
    });
})();
