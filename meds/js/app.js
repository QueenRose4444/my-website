// ================================================
// app.js — boot, routing, theme, global actions, auth wiring
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, $, $$, escapeHtml, confirmModal, toast } = window.UI;

    const ACCENTS = {
        teal: { color: '#5fc8c8', soft: 'rgba(95,200,200,0.14)', line: 'rgba(95,200,200,0.35)', ink: '#0c2226' },
        violet: { color: '#a78bfa', soft: 'rgba(167,139,250,0.16)', line: 'rgba(167,139,250,0.35)', ink: '#1a1033' },
        amber: { color: '#f0b955', soft: 'rgba(240,185,85,0.14)', line: 'rgba(240,185,85,0.35)', ink: '#241a0a' },
        green: { color: '#6fcf97', soft: 'rgba(111,207,151,0.14)', line: 'rgba(111,207,151,0.35)', ink: '#0c2418' },
        rose: { color: '#f48fb1', soft: 'rgba(244,143,177,0.15)', line: 'rgba(244,143,177,0.35)', ink: '#2b0f1a' },
    };

    // ------------------------------------------------
    // Contrast: text ON the accent, and accent-coloured text on the page
    // ------------------------------------------------
    /** WCAG relative luminance of a #rrggbb colour. */
    function luminance(hex) {
        const n = parseInt(String(hex).replace('#', ''), 16);
        const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    }
    /** Contrast ratio of two #rrggbb colours, 1 to 21. */
    function contrast(a, b) {
        const la = luminance(a), lb = luminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }
    /** Mix a #rrggbb colour toward black by `t` (0 to 1). */
    function darken(hex, t) {
        const n = parseInt(String(hex).replace('#', ''), 16);
        const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(v * (1 - t)));
        return '#' + ch.map(v => v.toString(16).padStart(2, '0')).join('');
    }
    /** A see-through rgba(r,g,b,a) laid over a solid #rrggbb, as a #rrggbb. */
    function over(rgba, hex) {
        const m = String(rgba).match(/[\d.]+/g) || [];
        const alpha = m.length > 3 ? Number(m[3]) : 1;
        const n = parseInt(String(hex).replace('#', ''), 16);
        const base = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        const ch = base.map((b, i) => Math.round(Number(m[i] || 0) * alpha + b * (1 - alpha)));
        return '#' + ch.map(v => v.toString(16).padStart(2, '0')).join('');
    }
    // The darkest place accent-coloured words sit in the light theme: an accent-soft
    // tint (a chosen chip, a supply tile, a pill) over the greyest light surface.
    const LIGHT_DARKEST_SURFACE = '#f3f3f0';
    /**
     * The colours derived from one accent: `ink` for text on it (the accent's own dark
     * ink or white, whichever reads better: the same in both themes, since the accent
     * is the same), and `text` for accent-coloured words on the page, darkened in the
     * light theme until it reaches 4.5:1 on the darkest background it is used on.
     */
    function accentColours(a, theme) {
        const ink = contrast(a.color, a.ink) >= contrast(a.color, '#ffffff') ? a.ink : '#ffffff';
        let text = a.color;
        if (theme === 'light') {
            const bg = over(a.soft, LIGHT_DARKEST_SURFACE);
            for (let t = 0; t < 0.95 && contrast(text, bg) < 4.6; t += 0.02) text = darken(a.color, t);
        }
        return { ink, text };
    }

    const App = {
        page: 'dashboard',
        // Where the Blood tests page's Back goes: it has no place in the nav.
        labsFrom: 'dashboard',
        // Where the Log page's Back (and Escape, and the phone's Back key) goes.
        logFrom: 'dashboard',
        // The medication a med page shows (med-page.js), and where its Back goes.
        medId: null,
        medFrom: 'meds',

        applyTheme() {
            const set = window.Store.state.settings;
            const html = document.documentElement;
            html.dataset.theme = set.theme || 'dark';
            html.dataset.ts = set.textScale || 'lg'; // mobile text zoom level
            const a = ACCENTS[set.accent] || ACCENTS.teal;
            html.style.setProperty('--accent', a.color);
            html.style.setProperty('--accent-soft', a.soft);
            html.style.setProperty('--accent-line', a.line);
            const c = accentColours(a, set.theme);
            html.style.setProperty('--accent-ink', c.ink);
            html.style.setProperty('--accent-text', c.text);
        },

        /**
         * Show a page. A page with a Back of its own (Blood tests, Log) remembers where it
         * was opened from; `opts.back` is a Back to such a page, which keeps what it
         * remembered (otherwise Back from Log to Blood tests would make Blood tests'
         * Back go to Log, and round again).
         * Leaving a med page with unsaved changes asks first (`opts.leave` once it has).
         * @param {string} page
         * @param {{back?: boolean, leave?: boolean}} [opts]
         */
        setPage(page, opts) {
            if (this.page === 'med' && page !== 'med' && !(opts && opts.leave) && window.MedPage
                && window.MedPage.holdLeave(() => this.setPage(page, Object.assign({}, opts, { leave: true })))) return;
            if (!(opts && opts.back)) {
                if (page === 'labs' && this.page !== 'labs') this.labsFrom = this.page;
                if (page === 'log' && this.page !== 'log') this.logFrom = this.page;
                if (page === 'med' && this.page !== 'med') this.medFrom = this.page;
            }
            this.page = page;
            window.Views.local.pickingNextDose = false;
            this.render();
            window.scrollTo({ top: 0 });
        },

        /** Open the Log page (log-page.js), from the Log buttons and anything else
         *  that means "log something". */
        openLog() { window.LogPage.open(); },

        /** Can this page be shown now? (Its feature may be switched off.) */
        pageOn(page) {
            const set = window.Store ? window.Store.state.settings : {};
            if (page === 'meds' || page === 'calendar') return set.medsTrackingEnabled !== false;
            if (page === 'med') return set.medsTrackingEnabled !== false && !!this.medId && !!window.MedPage
                && !!window.Store && window.Store.state.meds.some(m => m.id === this.medId);
            if (page === 'labs') return !!(set.labsTrackingEnabled && window.LabsView);
            if (page === 'log') return !!(window.LogPage && window.LogPage.hasAnything());
            return true;
        },

        /** Where a Back goes: the page it was opened from, while that can still be shown; else Home. */
        backFrom(from) {
            return from && from !== this.page && this.pageOn(from) ? from : 'dashboard';
        },

        render() {
            // With medications switched off, their pages leave the nav and cannot be shown.
            const medsOn = !window.Store || window.Store.state.settings.medsTrackingEnabled !== false;
            $$('[data-page="meds"], [data-page="calendar"]').forEach(b => { b.style.display = medsOn ? '' : 'none'; });
            // A page whose feature is switched off while it is shown (Blood tests, the
            // Log page with nothing tracked, Meds) falls back to where it was opened from
            // when that can still be shown, else Home.
            for (let i = 0; i < 3 && !this.pageOn(this.page); i++) {
                const from = this.page === 'labs' ? this.labsFrom : this.page === 'log' ? this.logFrom
                    : this.page === 'med' ? this.medFrom : 'dashboard';
                this.page = from && from !== this.page ? from : 'dashboard';
            }
            if (!this.pageOn(this.page)) this.page = 'dashboard';
            // nav active states
            $$('[data-page]').forEach(b => {
                const here = b.dataset.page === this.page;
                // a medication's own page is inside Meds
                const inside = this.page === 'med' && b.dataset.page === 'meds';
                b.classList.toggle('active', here || inside);
                if (here) b.setAttribute('aria-current', 'page');
                else if (inside) b.setAttribute('aria-current', 'true');
                else b.toggleAttribute('aria-current', false);
            });
            // the Log page has no data-page button: the two Log buttons stand for it
            ['navLog', 'navLogDesk'].forEach(id => {
                const b = document.getElementById(id);
                if (!b) return;
                b.classList.toggle('active', this.page === 'log');
                if (this.page === 'log') b.setAttribute('aria-current', 'page');
                else b.toggleAttribute('aria-current', false);
            });
            const main = $('#appMain');
            const V = window.Views;
            // keepFocus: the page is rebuilt on every store change, so a keyboard user's
            // focus is put back on the equivalent control instead of dropping to <body>.
            const redraw = () => {
                if (this.page === 'history') window.HistoryPage.render(main);
                else if (this.page === 'calendar') V.renderCalendar(main);
                else if (this.page === 'meds') window.MedsPage.render(main);
                else if (this.page === 'med') window.MedPage.render(main);
                else if (this.page === 'labs') window.LabsView.render(main);
                else if (this.page === 'log') window.LogPage.render(main);
                else V.renderDashboard(main);
            };
            // (and a dose row that ends up somewhere else is not pressed for a moment)
            window.DueNow.holdRows(() => window.UI.keepFocus(main, redraw));
            this.renderTopbarAuth();
            this.renderSyncDot();
        },

        renderTopbarAuth() {
            const S = window.Store;
            const loggedIn = S.isLoggedIn();
            const status = $('#userStatus');
            if (status) {
                status.textContent = loggedIn ? `Logged in: ${S.auth.currentUser ? S.auth.currentUser.username : 'user'}` : 'Local only';
                status.classList.toggle('logged-in', loggedIn);
            }
            const show = (id, vis) => { const el = document.getElementById(id); if (el) el.style.display = vis ? '' : 'none'; };
            show('loginButton', !loggedIn);
            show('registerButton', !loggedIn);
            show('logoutButton', loggedIn);
        },

        renderSyncDot() {
            const S = window.Store;
            const el = $('#syncDot');
            if (!el) return;
            const st = S.isLoggedIn() ? S.syncStatus : 'local';
            el.className = 'sync-dot ' + st;
            el.title = { local: 'Not signed in — local only', syncing: 'Syncing…', synced: 'Synced to your account', error: 'Sync error — will retry' }[st] || '';
            el.innerHTML = st === 'local' ? Icons.cloudOff : Icons.cloud;
        },
    };

    // ------------------------------------------------
    // Global delegated actions (from rendered views)
    // ------------------------------------------------
    /**
     * Home is about one med: it is the selected one, and the level card shows it.
     * Shared by the Viewing picker and anything else that picks a med on Home.
     */
    function viewOnly(s, id) {
        s.activeMedId = id;
        s.settings.dashAll = false;
        s.settings.medLevelScope = id;
        s.settings.medSubstances = [];
    }

    function bindActions() {
        const S = () => window.Store;
        const V = window.Views;
        const M = window.Modals;

        document.body.addEventListener('click', async e => {
            // `closest` is typed as returning Element; every [data-action] in this app
            // is a button or a div, and the handler reads `dataset` off it.
            const el = /** @type {HTMLElement} */ (
                /** @type {HTMLElement} */ (e.target).closest('[data-action]'));
            if (!el) return;
            const act = el.dataset.action;
            const id = el.dataset.id;

            switch (act) {
                case 'select-med':
                    // picking a med on Home is the same as choosing it in Viewing
                    S().update(s => viewOnly(s, id));
                    break;
                case 'history-page':
                    V.local.historyPage = Math.max(0, (V.local.historyPage || 0) + Number(el.dataset.dir));
                    App.render();
                    break;
                case 'dash-all':
                    S().update(s => { s.settings.dashAll = true; });
                    break;
                case 'log-entry-for':
                    // the form for that med; which med Home is viewing does not change
                    M.logDose(null, { medId: id });
                    break;
                case 'add-med': M.addMed(); break;
                case 'add-containers': M.addContainers(); break;
                case 'add-containers-for': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (med) M.addContainers(med);
                    break;
                }
                case 'dismiss-banner':
                    V.local.bannerDismissed = true;
                    App.render();
                    break;
                case 'log-entry': App.openLog(); break;
                case 'log-weight': M.logWeight(); break;
                case 'bmi-info': M.bmiInfo(); break;
                case 'substance-info': M.substanceInfo(el.dataset.sub, id); break;
                case 'reconcile-med': M.reconcileMed(id); break;
                case 'remind-allowed': {
                    const st = S().state;
                    const med = st.meds.find(m => m.id === id);
                    if (!med) break;
                    if (med.remindAt > Date.now()) {
                        S().remindWhenAllowed(id, null);
                        window.UI.toast('Reminder cancelled');
                        break;
                    }
                    const allowed = window.MedData.nextAllowedDose(
                        med, S().medDoses(id), st.meds, st.shots);
                    if (!allowed) { window.UI.toast('You can take one now'); break; }
                    S().remindWhenAllowed(id, allowed.at);
                    // The schedule is pushed from local state, so it has to be
                    // RE-SENT — otherwise the reminder exists on this device and
                    // nowhere the server could ever fire it from.
                    if (window.Push && window.Push.reschedule) window.Push.reschedule();
                    window.UI.toast('You will be reminded at '
                        + window.MedData.fmtTime(allowed.at, st.settings));
                    break;
                }
                case 'toggle-next-dose-pick': {
                    // open on this med's card only; pressing it again closes it
                    const pid = id || S().state.activeMedId;
                    V.local.pickingNextDose = V.local.pickingNextDose === pid || V.local.pickingNextDose === true ? false : pid;
                    App.render();
                    break;
                }
                case 'set-next-dose': {
                    const dose = parseFloat(el.dataset.dose);
                    V.local.pickingNextDose = false;
                    S().update(s => {
                        const m = s.meds.find(x => x.id === (id || s.activeMedId));
                        if (m) m.preferredNextDose = dose;
                    });
                    break;
                }
                case 'level-details':
                    V.local.levelDetails = !V.local.levelDetails;
                    App.render();
                    break;
                case 'weight-open': {
                    const open = V.local.weightOpen != null ? V.local.weightOpen
                        : window.HomeCards.weightMode(S().state.settings) === 'full';
                    V.local.weightOpen = !open;
                    App.render();
                    break;
                }
                case 'med-proj':
                    S().update(s => { s.settings.medProjection = 'auto'; });
                    break;
                case 'weight-range':
                    S().update(s => { s.settings.weightRange = el.dataset.range; });
                    break;
                case 'med-range':
                    S().update(s => { s.settings.medRange = el.dataset.range; });
                    break;
                case 'med-scope':
                    // ONE rule, so there is no mode to get stuck in: a substance
                    // chip TOGGLES that substance; any other scope chip clears the
                    // substance selection and puts the chart back on products.
                    if (String(id).startsWith('sub:')) {
                        const sid = String(id).slice(4);
                        S().update(s => {
                            const cur = (s.settings.medSubstances || []).slice();
                            const i = cur.indexOf(sid);
                            if (i >= 0) cur.splice(i, 1); else cur.push(sid);
                            s.settings.medSubstances = cur;
                        });
                        break;
                    }
                    S().update(s => { s.settings.medSubstances = []; s.settings.medLevelScope = id; });
                    break;
                case 'med-height':
                    S().update(s => { s.settings.medChartHeight = el.dataset.val; });
                    break;
                case 'med-yfit':
                    S().update(s => { s.settings.medYFit = !s.settings.medYFit; });
                    break;
                case 'med-dots':
                    S().update(s => { s.settings.medShowDots = s.settings.medShowDots === false; });
                    break;
                case 'med-opts':
                    S().update(s => { s.settings.medChartOpts = !s.settings.medChartOpts; });
                    break;
                case 'med-summary':
                    S().update(s => { s.settings.medShowSummary = s.settings.medShowSummary === false; });
                    break;
                case 'med-expected':
                    S().update(s => { s.settings.medShowExpected = s.settings.medShowExpected !== true; });
                    break;
                case 'med-ydensity':
                    S().update(s => {
                        s.settings.medYDensity = el.dataset.val;
                        // picking a density preset clears any exact step on the shown med
                        const scope = s.settings.medLevelScope;
                        const single = s.meds.length === 1 ? s.meds[0]
                            : (scope && scope !== 'all' ? s.meds.find(m => m.id === scope) : null);
                        if (single) single.graphStep = null;
                    });
                    break;
                case 'cal-day':
                    M.logDose(null, { date: el.dataset.date });
                    break;
                case 'goto-calendar':
                    App.setPage('calendar');
                    break;
                case 'cal-prev': case 'cal-next': case 'cal-today': {
                    const now = new Date();
                    const cur = V.local.calMonth || { y: now.getFullYear(), m: now.getMonth() };
                    if (act === 'cal-today') V.local.calMonth = null;
                    else if (act === 'cal-prev') V.local.calMonth = cur.m === 0 ? { y: cur.y - 1, m: 11 } : { y: cur.y, m: cur.m - 1 };
                    else V.local.calMonth = cur.m === 11 ? { y: cur.y + 1, m: 0 } : { y: cur.y, m: cur.m + 1 };
                    App.render();
                    break;
                }
                case 'history-tab':
                    V.local.historyTab = el.dataset.tab;
                    V.local.historyPage = 0;
                    App.render();
                    break;
                case 'edit-entry': {
                    const entry = S().state.shots.find(x => x.id === id);
                    if (entry) M.logDose(entry);
                    break;
                }
                case 'delete-entry': {
                    const gone = S().state.shots.find(x => x.id === id);
                    if (gone && await confirmModal('Delete this dose?', { danger: true, yesLabel: 'Delete' })) {
                        S().deleteDose(id);
                        // Undo puts it back under a new id: the deletion has already been
                        // recorded for sync, and a fresh entry cannot collide with it.
                        const copy = JSON.parse(JSON.stringify(gone));
                        window.UI.toast('Dose deleted', '', { actions: [{ label: 'Undo', act: () => {
                            copy.id = window.UI.uid('entry');
                            S().update(s => { s.shots.push(copy); });
                        } }] });
                    }
                    break;
                }
                case 'skip-dose': {
                    const sid = S().skipDose({ medId: id, at: Number(el.dataset.ts),
                        dose: Number(el.dataset.dose) || null, source: 'app' });
                    if (sid) {
                        window.UI.toast('Dose skipped', '', { actions: [{ label: 'Undo', act: () => S().unskipDose(sid) }] });
                    } else {
                        window.UI.toast('Nothing to skip: a dose is already logged for that time', 'error');
                    }
                    break;
                }
                case 'delete-skip':
                    S().unskipDose(id);
                    break;
                case 'pain-followup': {
                    const f = window.Pain.followUps(S().state, Date.now(), window.MedData.medPeakHours, [])
                        .find(x => x.dose.id === id);
                    if (f) M.logPain(null, f);
                    break;
                }
                case 'pain-followup-skip':
                    window.Pain.dismissFollowUp(id);
                    App.render();
                    break;
                case 'pain-range':
                    V.local.painRange = Number(el.dataset.range) || 30;
                    App.render();
                    break;
                case 'pain-area':
                    V.local.painArea = el.dataset.id || null;
                    App.render();
                    break;
                case 'log-pain':
                    M.logPain();
                    break;
                case 'edit-pain': {
                    const p = (S().state.pains || []).find(x => x.id === id);
                    if (p) (p.kind === 'checkin' ? M.painCheckin : M.logPain)(p);
                    break;
                }
                case 'delete-pain': {
                    if (await confirmModal('Delete this pain entry?', { danger: true, yesLabel: 'Delete' }))
                        S().deletePain(id);
                    break;
                }
                case 'open-labs':
                    App.setPage('labs');
                    break;
                case 'labs-back':
                    App.setPage(App.backFrom(App.labsFrom), { back: true });
                    break;
                case 'log-lab':
                    M.logLab(null, { analyte: el.dataset.analyte, name: el.dataset.name });
                    break;
                case 'edit-lab': {
                    const r = (S().state.labs || []).find(x => x.id === id);
                    if (r) M.logLab(r);
                    break;
                }
                case 'delete-lab': {
                    const gone = (S().state.labs || []).find(x => x.id === id);
                    if (gone && await confirmModal('Delete this blood test result?', { danger: true, yesLabel: 'Delete' })) {
                        S().deleteLab(id);
                        // Undo puts it back under a new id: the deletion has already been
                        // recorded for sync, and a fresh entry cannot collide with it.
                        const copy = JSON.parse(JSON.stringify(gone));
                        delete copy.id;
                        window.UI.toast('Result deleted', '', { actions: [{ label: 'Undo', act: () => S().saveLab(copy) }] });
                    }
                    break;
                }
                case 'edit-weight': {
                    const w = S().state.weights.find(x => x.id === id);
                    if (w) M.logWeight(w);
                    break;
                }
                case 'delete-weight': {
                    if (await confirmModal('Delete this weight entry?', { danger: true, yesLabel: 'Delete' }))
                        S().deleteWeight(id);
                    break;
                }
                case 'edit-container':
                    M.editPen(id);
                    break;
                case 'clear-containers': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (!med) break;
                    const n = S().state.pens.filter(p => p.medId === id).length;
                    if (!n) break;
                    if (await confirmModal(`Clear ${med.name}'s entire supply history — all ${n} ${D.containerPlural(med, n)}? Logged doses stay, they just lose their ${D.containerName(med)} assignment. Use this to start supply tracking over after a mistake.`, { danger: true, yesLabel: 'Clear supply' })) {
                        S().clearSupplyFor(id);
                        if (S().flushToServer) S().flushToServer();
                        toast(`${med.name}: supply history cleared`);
                    }
                    break;
                }
                case 'delete-container': {
                    const container = S().state.pens.find(p => p.id === id);
                    const penMed = container && S().state.meds.find(m => m.id === container.medId);
                    const cn = penMed ? D.containerName(penMed) : 'container';
                    if (await confirmModal(`Delete this ${cn}? Doses assigned to it stay logged but become unassigned.`, { danger: true, yesLabel: `Delete ${cn}` }))
                        S().deleteContainer(id);
                    break;
                }
                case 'clear-estimated': {
                    const count = S().state.shots.filter(x => x.estimated).length;
                    if (await confirmModal(`Remove all ${count} estimated doses (and their estimated supply)?`, { danger: true, yesLabel: 'Remove estimated' }))
                        S().clearEstimated();
                    break;
                }
                case 'toggle-container-group': {
                    const key = el.dataset.key;
                    const cur = V.local.penGroups[key] != null
                        ? V.local.penGroups[key] : el.dataset.open === 'true';
                    V.local.penGroups[key] = !cur;
                    App.render();
                    break;
                }
                case 'infer-containers': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (!med) break;
                    const orphans = S().state.shots.filter(x => x.medId === id && !x.penId);
                    if (!orphans.length) break;
                    const icn = D.containerName(med);
                    const unitWord = med.type === 'pill' ? 'tablet' : 'dose';
                    if (await confirmModal(`Build ${icn} history from ${orphans.length} dose${orphans.length === 1 ? '' : 's'} without an assigned ${icn}? Each ${icn} holds ${med.penCapacity} ${unitWord}${med.penCapacity === 1 ? '' : 's'}.`, { yesLabel: `Build ${D.containerPlural(med, 2)}` }))
                        S().buildContainersFromDoses(med);
                    break;
                }
                case 'backfill-med': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (med) M.backfill(med);
                    break;
                }
                case 'catch-up': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (med) M.catchUp(med);
                    break;
                }
                case 'dev-clear-med': {
                    // WIP-only test helper (button never renders on the live build):
                    // wipe one med's history + supply to re-test backfill/import
                    const med = S().state.meds.find(m => m.id === id);
                    if (!med) break;
                    const nShots = S().state.shots.filter(x => x.medId === id).length;
                    const nPens = S().state.pens.filter(p => p.medId === id).length;
                    if (!(await confirmModal(`DEV: wipe ${med.name}'s ${nShots} logged dose${nShots === 1 ? '' : 's'} and ${nPens} supply item${nPens === 1 ? '' : 's'}? The med itself stays. Your server copy updates too.`, { danger: true, yesLabel: 'Wipe history + supply' }))) break;
                    if (!(await confirmModal(`Really sure? ${med.name}'s history is deleted permanently — this is the WIP test button, not for real data.`, { danger: true, yesLabel: 'Yes, wipe it' }))) break;
                    S().wipeMedHistory(id);
                    if (S().flushToServer) S().flushToServer();
                    toast(`${med.name}: history + supply cleared (dev)`);
                    break;
                }
                case 'edit-med': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (med) M.addMed(med);
                    break;
                }
                case 'stop-med': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (!med) break;
                    if (await confirmModal(`Stop taking ${med.name}? It stays on your charts — including the tail as it clears your system — and keeps every logged dose. You just stop getting reminders and a next dose.`, { yesLabel: 'Stop taking it' })) {
                        S().stopMed(id);
                        toast(`${med.name}: stopped. History and chart kept.`);
                    }
                    break;
                }
                case 'resume-med': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (!med) break;
                    S().resumeMed(id);
                    toast(`${med.name}: taking it again`);
                    break;
                }
                case 'trash-med': {
                    const med = S().state.meds.find(m => m.id === id);
                    if (!med) break;
                    // Offer the gentler option first. Trashing a med you merely stopped taking
                    // is the mistake this whole task exists to prevent — it pulls the med out
                    // of `meds`, and its decay tail off the chart with it.
                    if (!med.stoppedAt) {
                        const choice = await confirmModal(`Move ${med.name} to trash? Its history is kept and it can be restored — but it comes off your charts.\n\nIf you have simply stopped taking it, "Stop taking" keeps it charted, tail and all.`,
                            { yesLabel: 'Move to trash', danger: true, altLabel: 'Stop taking instead' });
                        if (choice === 'alt') {
                            S().stopMed(id);
                            toast(`${med.name}: stopped. History and chart kept.`);
                            break;
                        }
                        if (!choice) break;
                    } else if (!(await confirmModal(`Move ${med.name} to trash? Its history is kept and it can be restored.`, { yesLabel: 'Move to trash' }))) {
                        break;
                    }
                    S().trashMed(id);
                    break;
                }
                case 'restore-med':
                    S().restoreMed(id);
                    break;
                case 'delete-med-forever': {
                    const med = S().state.trashedMeds.find(m => m.id === id);
                    if (!med) break;
                    const n = S().state.shots.filter(x => x.medId === id).length;
                    if (await confirmModal(`Permanently delete ${med.name} and its ${n} logged dose${n === 1 ? '' : 's'}? This cannot be undone.`, { danger: true, yesLabel: 'Delete forever' }))
                        S().deleteMedForever(id);
                    break;
                }
            }
        });

        // The selects and number boxes on the pages
        document.body.addEventListener('change', e => {
            const t = /** @type {HTMLElement} */ (e.target);
            // Home's Viewing: all meds, or one. Every card follows it, the level card too.
            const viewing = /** @type {HTMLSelectElement|null} */ (t.closest('[data-viewing]'));
            if (viewing) {
                const mid = viewing.value;
                S().update(s => {
                    if (!mid) { s.settings.medSubstances = []; s.settings.dashAll = true; s.settings.medLevelScope = 'taking'; return; }
                    viewOnly(s, mid);
                });
                return;
            }
            // the level chart's days ahead, in its Options
            const proj = /** @type {HTMLInputElement|null} */ (t.closest('[data-proj-input]'));
            if (proj) {
                const v = parseInt(proj.value);
                S().update(s => { s.settings.medProjection = isNaN(v) ? 'auto' : Math.max(0, Math.min(365, v)); });
                return;
            }
            // History's rows per page, on its pager
            const size = /** @type {HTMLSelectElement|null} */ (t.closest('[data-history-size]'));
            if (size) {
                V.local.historyPage = 0;
                S().update(s => { s.settings.historyPageSize = Number(size.value) || 20; });
                return;
            }
            // exact y-axis step box on the med-level chart
            const inp = /** @type {HTMLInputElement} */ (t.closest('[data-ystep]'));
            if (!inp) return;
            const v = parseFloat(inp.value);
            S().update(s => {
                const med = s.meds.find(m => m.id === inp.dataset.id);
                if (med) med.graphStep = (!isNaN(v) && v > 0) ? v : null;
            });
        });

        // page nav
        $$('[data-page]').forEach(b =>
            b.addEventListener('click', () => App.setPage(b.dataset.page)));

        // topbar buttons
        const wire = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
        wire('loginButton', () => window.Modals.authModal('login'));
        wire('registerButton', () => window.Modals.authModal('register'));
        wire('logoutButton', () => window.Store.auth.logout());
        wire('settingsBtn', () => window.Modals.settingsDrawer());
        wire('settingsBtnMobile', () => window.Modals.settingsDrawer());
        wire('navLog', () => App.openLog());
        wire('navLogDesk', () => App.openLog());
        wire('themeBtn', () => {
            window.Store.update(s => { s.settings.theme = s.settings.theme === 'dark' ? 'light' : 'dark'; });
            App.applyTheme();
        });
    }

    // ------------------------------------------------
    // Auth events
    // ------------------------------------------------
    async function handleAuthed() {
        const result = await window.Store.performSync();
        // The store raises the conflict modal itself now (it also has to handle a
        // conflict that arrives from a background save, which has no caller here).
        // This call is the idempotent belt-and-braces: it no-ops if it is already open.
        if (result === 'conflict') window.Store.showConflictModal();
        else if (result === 'uploaded') toast('Local data uploaded to your account');
        else if (result === 'downloaded') toast('Account data loaded');
        App.render();
        // a login from inside the setup wizard closes it once data arrives
        if (window.Onboarding && window.Onboarding.notifySynced) window.Onboarding.notifySynced(result);
        return result;
    }

    window.addEventListener('auth:login', () => { handleAuthed(); });
    window.addEventListener('auth:logout', e => {
        const detail = /** @type {CustomEvent} */ (e).detail;
        if (detail && detail.message) toast(detail.message);
        window.Store.syncStatus = 'local';
        App.render();
    });
    window.addEventListener('auth:password-changed', () => {
        setTimeout(() => window.Store.auth.logout('Password changed. Please log in again.'), 1500);
    });

    // ------------------------------------------------
    // Boot
    // ------------------------------------------------
    document.addEventListener('DOMContentLoaded', async () => {
        window.Store.init();
        window.Store.onChange(what => {
            if (what === 'sync') App.renderSyncDot();
            else App.render();
        });
        App.applyTheme();
        bindActions();
        // every repo link in static HTML follows the one URL in data.js
        $$('[data-repo-link]').forEach(a => {
            /** @type {HTMLAnchorElement} */ (a).href = D.REPO_URL;
        });
        App.render();

        if (window.Store.auth.isLoggedIn()) {
            // wait for the session + server data before deciding on onboarding
            let synced = false;
            const onRestore = async () => {
                if (synced) return;
                synced = true;
                await handleAuthed();
                offerOnboardingIfEmpty();
            };
            window.addEventListener('auth:session-restored', onRestore, { once: true });
            window.addEventListener('auth:no-session', () => offerOnboardingIfEmpty(), { once: true });
            await window.Store.auth.initialize();
            // fallback if no event fired
            setTimeout(() => { if (!synced) offerOnboardingIfEmpty(); }, 4000);
        } else {
            await window.Store.auth.initialize();
            offerOnboardingIfEmpty();
        }
    });

    async function offerOnboardingIfEmpty() {
        if (window.Onboarding.maybeStart()) return;
        // has data or already onboarded: a device still on the earlier Home is offered
        // the current one, once
        offerHomeLayout();
    }

    /**
     * A device whose Home settings come from the earlier layout (homeLayout 1) keeps
     * them, and is offered the current layout once: "Use it" applies its three choices,
     * anything else keeps the device's own. Shown once: the marker moves on either way.
     */
    function offerHomeLayout() {
        const S = window.Store;
        if (S.state.settings.homeLayout !== 1) return;
        S.update(s => { s.settings.homeLayout = 2; }, { silent: true });
        toast('New Home layout available: weight first, calendar and stats grid off (both can be switched on in Settings).', '', {
            duration: 15000,
            actions: [
                { label: 'Use it', primary: true, act: () => S.update(s => { Object.assign(s.settings, S.HOME_LAYOUT); }) },
                { label: 'Keep mine', act: () => {} },
            ],
        });
    }
    App.offerHomeLayout = offerHomeLayout;

    // flush pending server writes when leaving the page
    // There is deliberately no beforeunload flush here: one that POSTed the whole state straight to
    // the data endpoint would bypass the operation log entirely.
    // That is the wholesale overwrite the op log exists to prevent, and on a shared account it would
    // resurrect another device's deleted rows. If unload-time flushing is ever wanted, it has
    // to go through the sync client so it ships operations, not a snapshot.

    window.App = App;
})();
