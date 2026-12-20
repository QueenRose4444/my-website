// ================================================
// settings-account.js — Settings > Account and data: signing in (optional: it only
// adds sync), what sync changed on its own, what you use this for, import and
// export, the setup wizard, and the danger zone.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, $, $$, escapeHtml, confirmModal, toast, whenAgo } = window.UI;
    const K = window.SettingsUI;
    const M = () => window.Modals;

    const SYNC_WORDS = { syncing: 'syncing…', synced: 'synced', error: 'sync error, will retry' };

    function status(S) {
        if (!S.isLoggedIn()) return `Not signed in · saved on ${K.here()}`;
        const name = S.auth.currentUser ? S.auth.currentUser.username : 'you';
        return `Signed in as ${name} · ${SYNC_WORDS[S.syncStatus] || 'sync idle'}`;
    }

    /** The line under "What you use this for": what the choice does, or a suggestion. */
    function quickModeInfo(S, set) {
        const mode = D.quickMode(set.quickMode);
        if (mode) return `${escapeHtml(mode.label)}: ${escapeHtml(mode.first.join(' and '))} medications are listed first when you add one.`;
        // Not set, but the meds being taken say which it is: say so, rather than leave
        // "Not set" looking like a fact about them.
        const taking = S.activeMeds();
        let hint = '';
        if (taking.length) {
            const fit = D.QUICK_MODES.filter(q => q.id !== 'general')
                .map(q => ({ q, n: taking.filter(m => q.first.includes(m.category)).length }))
                .sort((a, b) => b.n - a.n)[0];
            if (fit && fit.n * 2 > taking.length) hint = ` ${fit.n === taking.length ? 'All' : 'Most'} of the medications you take are ${escapeHtml(fit.q.label)} ones: <button type="button" class="link" data-set="quickMode" data-val="${escapeHtml(fit.q.id)}">pick ${escapeHtml(fit.q.short)}</button>.`;
        }
        return `Pick one to list its medications first when you add one.${hint}`;
    }

    function mainView(ctx) {
        const S = ctx.S, set = ctx.set;
        const loggedIn = S.isLoggedIn();
        // Changes the sync made on its own — a catch-up from the account copy, a silent
        // merge. Listed here because the toast that announced one is long gone by the
        // time somebody notices what it did.
        const syncActions = S.recentSyncActions ? S.recentSyncActions() : [];

        const account = loggedIn ? `
            <div class="sr-note" style="margin-bottom:8px">Signed in as <strong class="txt-accent">${escapeHtml(S.auth.currentUser ? S.auth.currentUser.username : 'user')}</strong>: your data syncs to your other devices.</div>
            <div class="sync-line" style="margin-bottom:8px">${{
                syncing: '<span class="pill">⟳ Syncing…</span>',
                synced: '<span class="pill success"><span class="pill-dot"></span>Synced to your account</span>',
                error: '<span class="pill danger"><span class="pill-dot"></span>Sync error — will retry</span>',
            }[S.syncStatus] || '<span class="pill"><span class="pill-dot"></span>Sync idle</span>'}</div>
            <div class="chip-grp">
                <button type="button" class="chip" data-act="change-pass">Change password</button>
                <button type="button" class="chip" data-act="logout">Log out</button>
            </div>
            <div class="sr-note" style="margin-top:8px"><a href="https://rosestuffs.org/account/" target="_blank" rel="noopener">Manage account &amp; data on rosestuffs.org/account/</a></div>` : `
            <div class="sr-note" style="margin-bottom:8px">Not signed in: everything is saved on ${escapeHtml(K.here())}. Free, no account needed. Signing in only adds sync between devices.</div>
            <div class="chip-grp">
                <button type="button" class="chip" data-act="login">Log in</button>
                <button type="button" class="chip" data-act="register">Register</button>
            </div>`;

        const sync = syncActions.length ? K.panel(ctx, {
            id: 'syncActionsBlock', label: 'Recent sync actions',
            help: 'Changes sync made on its own. Putting one back asks your other device before anything there changes.',
            body: `<div class="sync-action-list">${syncActions.map(a => `
                <div class="sync-action">
                    <span class="sa-text">
                        <span class="sa-msg">${escapeHtml(a.message)}</span>
                        <span class="sa-when">${escapeHtml(whenAgo(a.at))}</span>
                    </span>
                    <button type="button" class="btn small ghost" data-revert="${escapeHtml(a.id)}">Revert</button>
                </div>`).join('')}</div>`,
        }) : '';

        const html = [
            K.panel(ctx, { id: 'accountBlock', label: 'Account', body: account }),
            sync,
            K.panel(ctx, {
                id: 'quickModeBlock', label: 'What you use this for', scope: 'account',
                help: 'Picking one switches on what it uses (weight for weight loss, pain tracking for pain) and never switches anything off: the switches are in What I track.',
                body: `<div class="chip-grp">${D.QUICK_MODES.map(m => K.chip('quickMode', m.id, m.short, set.quickMode || '')).join('')}${K.chip('quickMode', '', 'Not set', set.quickMode || '')}</div>
                    <div class="sr-note" id="quickModeInfo" style="margin-top:8px">${quickModeInfo(S, set)}</div>
                    <div class="drawer-btn-col" style="margin-top:10px"><button type="button" class="btn" data-act="replay-onboarding">${Icons.wand} Replay setup wizard</button></div>`,
            }),
            K.panel(ctx, {
                id: 'dataBlock', label: 'Your data',
                body: `<div class="drawer-btn-col"><button type="button" class="btn" data-act="import-export">${Icons.refresh} Import / export data</button></div>
                    <div class="sr-note" style="margin-top:8px">Back up everything, bring in a backup, or make a spreadsheet for a doctor.</div>`,
            }),
            K.panel(ctx, {
                id: 'dangerBlock', label: 'Danger zone', cls: 'danger-zone',
                body: `<div class="drawer-btn-col">
                    ${loggedIn ? `<button type="button" class="btn ghost danger-text" data-act="delete-meds-data">${Icons.trash} Delete meds data</button>
                    <button type="button" class="btn ghost danger-text" data-act="delete-account">${Icons.trash} Delete account</button>` : ''}
                    <button type="button" class="btn ghost danger-text" data-act="reset">${Icons.trash} Reset all data</button>
                </div>
                <div class="sr-note" style="margin-top:8px">Reset all data removes your doses, weights, meds, supply and settings, not only the settings.</div>`,
            }),
        ].join('');

        return {
            title: 'Account and data', html,
            bind() {
                const d = ctx.drawer;
                const act = (sel, fn) => { const b = $(sel, d); if (b) b.addEventListener('click', fn); };
                act('[data-act="login"]', () => { ctx.close(); M().authModal('login'); });
                act('[data-act="register"]', () => { ctx.close(); M().authModal('register'); });
                act('[data-act="change-pass"]', () => { ctx.close(); M().changePasswordModal(); });
                act('[data-act="logout"]', () => { S.auth.logout(); ctx.close(); });
                act('[data-act="delete-meds-data"]', () => { ctx.close(); M().deleteMedsDataModal(); });
                act('[data-act="delete-account"]', () => { ctx.close(); M().deleteAccountModal(); });
                act('[data-act="import-export"]', () => { ctx.close(); M().importExport(); });
                act('[data-act="replay-onboarding"]', () => { ctx.close(); window.Onboarding.start(true); });
                act('[data-act="reset"]', async () => {
                    const ok = await confirmModal('Reset ALL data (doses, weights, meds, supply, settings)? This also clears your server copy if signed in.', { danger: true, yesLabel: 'Reset everything' });
                    if (ok) { S.resetAll(); ctx.close(); toast('All data reset'); }
                });
                // Putting an automatic change back is itself destructive to the account
                // copy (it publishes older data), so it is confirmed here — unlike the
                // Revert on the toast, where the click IS the confirmation because the
                // change just happened and is still on screen.
                $$('[data-revert]', d).forEach(b => b.addEventListener('click', async () => {
                    const id = b.dataset.revert;
                    const entry = (S.recentSyncActions ? S.recentSyncActions() : []).find(a => a.id === id);
                    const ok = await confirmModal(
                        `Put this device back to how it was before "${entry ? entry.message : 'this change'}"? `
                        + 'Your other device keeps its own data and will be asked what to do.',
                        { yesLabel: 'Revert it' });
                    if (!ok) return;
                    await S.revertSyncAction(id);
                    ctx.render();
                }));
            },
        };
    }

    K.add({
        id: 'account', title: 'Account and data', icon: 'user', group: 3, order: 1,
        status,
        view(ctx, sub) { return sub ? null : mainView(ctx); },
    });
})();
