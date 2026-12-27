// ================================================
// globals.d.ts — what this app hangs off `window`
// ================================================
// Types only. Nothing here is loaded, bundled or served; it exists so
// `tsc --noEmit -p jsconfig.json` understands the module pattern this app uses —
// nine IIFEs that each assign one object to `window`.
//
// WHY THESE ARE `any`, and what that costs:
//
// A namespace here is a plain object literal built inside a closure. There is no
// declaration to point at, so typing them properly would mean hand-maintaining a
// second copy of every module's public surface — which would rot, silently, and be
// worse than nothing.
//
// So the checking that matters lives on the FUNCTIONS instead: `@param {Med}`,
// `@returns {Dose[]}` and friends in js/types.js. Those catch the mistakes that
// have actually happened here (a med where a dose was meant, hours where days were
// meant). `window.Store.foo` being untyped catches nothing, because a typo there
// fails loudly on the first click anyway.

declare global {
    interface Window {
        /** data.js — pure functions, presets, formatting, pharmacokinetics. */
        MedData: any;
        /** substances.js — curated substance and conversion tables (shipped as code, not synced state). */
        Substances: any;
        /** pain.js — body areas, the pain scales, and the arithmetic. */
        Pain: any;
        DueNow: any;
        /** dose-times.js — every time a med is due inside a window, for the reminders. */
        DoseTimes: any;
        /** app-info.js — the page's version and what the phone app says about its reminders. */
        AppInfo: any;
        /** pain-chart.js — pain over time, as SVG. */
        PainChart: any;
        /** labs.js — the blood test catalogue, unit conversion and calibration. */
        Labs: any;
        /** labs-chart.js — one analyte's results over time, as SVG. */
        LabsChart: any;
        /** labs-view.js — the Blood tests page. */
        LabsView: any;
        /** log-page.js — the Log page: take now, coming up, as needed, everything else. */
        LogPage: any;
        /** modals-med.js — the medication form's fields and rules, shared by the dialog and the med page. */
        MedForm: any;
        /** meds-page.js — the Meds list: one row per med, stopped meds, the trash. */
        MedsPage: any;
        /** med-page.js — one medication's own page: when, dose, supply, and the rest folded. */
        MedPage: any;
        /** history-page.js — History: doses by day, weight, pain and supply. */
        HistoryPage: any;
        /** report.js — the doctor-visit spreadsheet. */
        Report: any;
        /** pk.js — the Bateman one-compartment model. */
        PK: any;
        /** store.js — state, persistence, sync, and every destructive mutation. */
        Store: any;
        /** ui.js — icons, DOM helpers, the modal and toast framework. */
        UI: any;
        /** charts.js — hand-rolled SVG charts. */
        Charts: any;
        /** home-cards.js — the Viewing control, weight card, level lines and supply list on Home. */
        HomeCards: any;
        /** views.js — every rendered page. */
        Views: any;
        /** settings-kit.js — the parts the Settings sections are built from, and the sections (settings-*.js). */
        SettingsUI: any;
        /** The five modals-*.js files, which all assign into this one object. */
        Modals: any;
        /** onboarding.js — first-run flow and v1/v2 import. */
        Onboarding: any;
        /** app.js — routing, the delegated click handler, render. */
        App: any;
        /** push.js — web push subscription. */
        Push: any;

        /** /sync-wip.js and /sync.js. sync.js sets BOTH names, so this one always works. */
        SyncWip: any;
        /** Set by /sync.js only. Prefer SyncWip, which exists on both. */
        Sync: any;
        /** /auth-wip.js */
        AuthManagerWip: any;
        /** /auth.js */
        AuthManager: any;
        /** Set by the auth module: which environment this host is, 'live' or 'wip'. */
        SiteEnv?: { current(): 'live' | 'wip'; isLive(): boolean; LIVE_HOSTS: string[] };

        /** 'live' | 'wip' — read by views.js to show the WIP-only dev controls. */
        MED_ENVIRONMENT: string;
    }

    // The same names again, unqualified: these files say `SyncWip.SyncClient`, not
    // `window.SyncWip.SyncClient`.
    var SyncWip: any;
    var Sync: any;
    var AuthManagerWip: any;
    var AuthManager: any;
    var Store: any;
    var MedData: any;
}

export {};
