// ================================================
// modals-account.js — sign in / register / change password, and the two
//                     sync conflict modals
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml, openModal, toast } = window.UI;
    const Store = () => window.Store;

    // ------------------------------------------------
    // Auth modals
    // ------------------------------------------------
    function authModal(kind) {
        const isLogin = kind === 'login';
        openModal({
            title: isLogin ? 'Log in' : 'Create account',
            sub: isLogin ? 'Your data syncs to your account automatically.' : 'Free account so your data follows you across devices.',
            bodyHtml: `
                <div class="field"><label>Username</label><input id="authUser" autocomplete="username"></div>
                <div class="field"><label>Password</label><input id="authPass" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" minlength="4"></div>
                ${isLogin ? '' : '<div class="field"><label>Confirm password</label><input id="authPass2" type="password" minlength="4"></div>'}
                <div class="error-text" id="authErr"></div>
                <div class="dim-sm" id="authPrivacy">What an account stores, and who can read it: <a href="${escapeHtml(D.PRIVACY_URL)}" target="_blank" rel="noopener">privacy policy</a></div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="go">${Icons.check} ${isLogin ? 'Log in' : 'Register'}</button>`,
            onMount(modal, close) {
                const err = modal.querySelector('#authErr');
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                const go = async () => {
                    err.textContent = '';
                    const user = modal.querySelector('#authUser').value.trim();
                    const pass = modal.querySelector('#authPass').value;
                    if (!user || !pass) { err.textContent = 'Fill in both fields.'; return; }
                    try {
                        if (isLogin) {
                            await Store().auth.login(user, pass);
                            close();
                        } else {
                            const p2 = modal.querySelector('#authPass2').value;
                            if (pass !== p2) { err.textContent = 'Passwords do not match.'; return; }
                            await Store().auth.register(user, pass);
                            toast('Registered! Logging you in…');
                            await Store().auth.login(user, pass);
                            close();
                        }
                    } catch (e) { err.textContent = e.message; }
                };
                modal.querySelector('[data-act="go"]').addEventListener('click', go);
                modal.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
            },
        });
    }

    function changePasswordModal() {
        openModal({
            title: 'Change password',
            bodyHtml: `
                <div class="field"><label>Current password</label><input id="cpCur" type="password" autocomplete="current-password"></div>
                <div class="field"><label>New password</label><input id="cpNew" type="password" autocomplete="new-password" minlength="4"></div>
                <div class="field"><label>Confirm new password</label><input id="cpNew2" type="password" minlength="4"></div>
                <div class="error-text" id="cpErr"></div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="go">${Icons.check} Update password</button>`,
            onMount(modal, close) {
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                modal.querySelector('[data-act="go"]').addEventListener('click', async () => {
                    const err = modal.querySelector('#cpErr');
                    err.textContent = '';
                    const cur = modal.querySelector('#cpCur').value;
                    const nw = modal.querySelector('#cpNew').value;
                    if (nw !== modal.querySelector('#cpNew2').value) { err.textContent = 'New passwords do not match.'; return; }
                    try {
                        const data = await Store().auth.changePassword(cur, nw);
                        toast(data.message || 'Password updated');
                        close();
                    } catch (e) { err.textContent = e.message; }
                });
            },
        });
    }

    // ------------------------------------------------
    // Deleted here, edited there
    // ------------------------------------------------
    // The one sync question the app asks. Everything else the two devices sort out
    // between themselves; this one is a genuine choice — a dose record that was
    // deleted on one device and corrected on the other.
    //
    // ONE ENTRY AT A TIME. Three collisions are three decisions, because the answer
    // for one dose is not the answer for another. "Apply to the rest" is there for
    // when it is.
    //
    // Closing this — the X, Escape, the backdrop, the tab — keeps everything. The
    // destructive answer is only ever the one that was explicitly clicked.

    function describeSyncEntry(coll, item) {
        const S = Store();
        const set = S.state.settings;
        try {
            if (!item) return 'an entry that is no longer here';
            const when = item.timestamp
                ? `${D.fmtDate(item.timestamp, set)} · ${D.fmtTime(item.timestamp, set)}`
                : '';
            if (coll === 'shots') {
                const med = S.state.meds.concat(S.state.trashedMeds || []).find(m => m.id === item.medId);
                const unit = (med && med.unit) || 'mg';
                const name = med ? med.name : 'dose';
                return `${item.dose}${unit} ${name}${when ? ' — ' + when : ''}`;
            }
            if (coll === 'weights') {
                return `${D.fmtWeight(item.kg, set.weightUnit, true)}${when ? ' — ' + when : ''}`;
            }
            if (coll === 'meds' || coll === 'trashedMeds') return item.name || item.id;
            if (coll === 'pens') return `Supply of ${item.dose ?? '?'} (${item.capacity ?? '?'} doses)`;
            const on = item.timestamp ? ' on ' + D.fmtDateShort(item.timestamp) : '';
            if (coll === 'labs') {
                const name = window.Labs ? window.Labs.displayName(item) : (item.name || item.analyte || 'Blood test');
                return `${name} ${item.value} ${item.unit || ''}`.trim() + on;
            }
            if (coll === 'pains') {
                return (item.kind === 'checkin' ? 'Daily pain check-in' : `Pain ${item.score}/10`) + on;
            }
            return String(item.id || 'an entry');
        } catch (e) {
            return String((item && item.id) || 'an entry');
        }
    }

    const ENTRY_NOUN = {
        shots: 'dose', weights: 'weight', meds: 'medication',
        trashedMeds: 'medication', pens: 'supply',
        labs: 'blood test result', pains: 'pain entry',
    };

    function syncItemConflicts(collisions) {
        return new Promise(resolve => {
            const answers = {};
            let settled = false;
            const done = () => { if (!settled) { settled = true; resolve(answers); } };
            let i = 0;

            function step() {
                if (i >= collisions.length) { done(); return; }
                const c = collisions[i];
                let advancing = false;
                const noun = ENTRY_NOUN[c.coll] || 'entry';
                const remaining = collisions.length - i - 1;
                const deletedWhere = c.deletedOnThisDevice ? 'this device' : 'your other device';
                const editedWhere = c.deletedOnThisDevice ? 'your other device' : 'this device';
                const bulk = c.kind === 'bulk-delete';

                const plural = Store().collectionLabel(c.coll);
                const bulkBody = () => `
                        <p><strong>Your other device deleted ${c.count} of your ${c.total} ${escapeHtml(plural)}</strong>
                           in one go. That can be exactly what was meant — or an old backup, or a mistake.
                           Nothing has been deleted here yet.</p>
                        <div class="conflict-grid">
                            <div class="data-column">
                                <h3>Here now</h3>
                                <p>${c.total} ${escapeHtml(plural)}</p>
                            </div>
                            <div class="data-column">
                                <h3>If you delete</h3>
                                <p>${Math.max(0, c.total - c.count)} ${escapeHtml(plural)}</p>
                            </div>
                        </div>
                        ${(c.sample || []).filter(Boolean).length ? `<p class="dim-sm" style="margin-top:10px">
                            For example: ${(c.sample || []).filter(Boolean).slice(0, 3)
                                .map(x => escapeHtml(describeSyncEntry(c.coll, x))).join(' · ')}
                        </p>` : ''}
                        <p class="dim-sm" style="margin-top:10px">Keeping them is the safe answer — they go back to your other device too, and you can delete them later.</p>`;

                openModal({
                    title: bulk
                        ? `${c.count} ${plural} were deleted on your other device`
                        : `A ${noun} was deleted in one place and changed in another`,
                    sub: collisions.length > 1 ? `${i + 1} of ${collisions.length}` : '',
                    noBackdropClose: true,
                    bodyHtml: bulk ? bulkBody() : `
                        <p>This ${escapeHtml(noun)} was <strong>deleted on ${escapeHtml(deletedWhere)}</strong>
                           and <strong>changed on ${escapeHtml(editedWhere)}</strong>. Only you know which was meant.</p>
                        <div class="conflict-grid">
                            <div class="data-column">
                                <h3>It was</h3>
                                <p>${escapeHtml(describeSyncEntry(c.coll, c.before))}</p>
                            </div>
                            <div class="data-column">
                                <h3>${c.wasAdded ? 'Added as' : 'Changed to'}</h3>
                                <p>${escapeHtml(describeSyncEntry(c.coll, c.after))}</p>
                            </div>
                        </div>
                        <p class="dim-sm" style="margin-top:10px">Keeping it is the safe answer — nothing is lost, and you can delete it later.</p>
                        ${remaining ? `<label class="dim-sm" style="display:flex;gap:8px;align-items:center;margin-top:10px">
                            <input type="checkbox" data-act="all"> Do the same for the other ${remaining}
                        </label>` : ''}`,
                    footHtml: bulk ? `
                        <button class="btn danger-solid" data-act="delete">${Icons.trash || ''} Delete all ${c.count}</button>
                        <button class="btn primary" data-act="keep">${Icons.check || ''} Keep them</button>` : `
                        <button class="btn danger-solid" data-act="delete">${Icons.trash || ''} Delete it</button>
                        <button class="btn primary" data-act="keep">${Icons.check || ''} Keep it</button>`,
                    onMount(modal, close) {
                        const applyAll = () => {
                            const box = modal.querySelector('[data-act="all"]');
                            return !!(box && box.checked);
                        };
                        const answer = (choice) => {
                            const rest = applyAll();
                            answers[c.key] = choice;
                            if (rest) {
                                for (let j = i + 1; j < collisions.length; j++) answers[collisions[j].key] = choice;
                                i = collisions.length;
                            } else {
                                i += 1;
                            }
                            // Moving to the next question also fires onClose, which
                            // must not be read as a dismissal.
                            advancing = true;
                            close();
                            advancing = false;
                            step();
                        };
                        modal.querySelector('[data-act="keep"]').addEventListener('click', () => answer('keep'));
                        modal.querySelector('[data-act="delete"]').addEventListener('click', () => answer('delete'));
                    },
                    // Dismissed. Whatever is left keeps its entry: sync-wip.js treats
                    // an unanswered collision as "keep", and records it so this is
                    // not asked again on every sync.
                    onClose() { if (!advancing) done(); },
                });
            }

            step();
        });
    }

    function triggerBackupDownload() {
        const S = Store();
        const blob = new Blob([S.exportJson()], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `med-tracker-backup-${D.ymd(new Date())}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        toast('Backup downloaded');
    }

    async function clearPushAccount(appName) {
        const S = Store();
        if (!window.Push || !window.Push.BACKEND || !S.auth) return;
        const q = appName ? `?app=${encodeURIComponent(appName)}` : '';
        try {
            await S.auth.fetchWithAuth(`${window.Push.BACKEND}/api/push/account${q}`, { method: 'DELETE' });
        } catch (e) { /* best-effort cleanup */ }
    }

    function deleteMedsDataModal() {
        openModal({
            title: 'Delete meds data',
            sub: 'Removes your synced Medication & Weight Tracker data, change history, and reminders.',
            bodyHtml: `
                <div class="callout-warn" style="margin-bottom:12px">
                    This permanently deletes your synced meds data and server history for this app.
                    Your RoseStuffs account and data from other pages stay intact. This cannot be undone.
                </div>
                <div style="margin-bottom:10px">
                    <button type="button" class="btn small" data-act="backup">Download backup first</button>
                </div>
                <div class="error-text" id="delMedErr"></div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn danger" data-act="go">Delete meds data</button>`,
            onMount(modal, close) {
                const err = modal.querySelector('#delMedErr');
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                modal.querySelector('[data-act="backup"]').addEventListener('click', triggerBackupDownload);
                modal.querySelector('[data-act="go"]').addEventListener('click', async () => {
                    err.textContent = '';
                    try {
                        await clearPushAccount('med-tracker-v2');
                        await Store().auth.deleteAppData('med-tracker-v2');
                        Store().reset();
                        toast('Synced meds data deleted');
                        close();
                    } catch (e) { err.textContent = e.message; }
                });
            },
        });
    }

    function deleteAccountModal() {
        openModal({
            title: 'Delete entire account',
            sub: 'Permanently deletes your RoseStuffs account and all synced data across every page.',
            bodyHtml: `
                <div class="callout-warn" style="margin-bottom:12px">
                    This permanently deletes your account, sign-in sessions, change history, reminders,
                    and synced data across <strong>all</strong> rosestuffs.org apps. It cannot be undone.
                </div>
                <div class="dim-sm" id="delAcctApps" style="margin-bottom:10px">Checking saved apps…</div>
                <div style="margin-bottom:12px">
                    <button type="button" class="btn small" data-act="backup">Download meds backup first</button>
                </div>
                <div class="field"><label>Confirm your password</label><input id="delAcctPass" type="password" autocomplete="current-password"></div>
                <div class="error-text" id="delAcctErr"></div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn danger" data-act="go">Delete entire account</button>`,
            onMount(modal, close) {
                const err = modal.querySelector('#delAcctErr');
                const appsEl = modal.querySelector('#delAcctApps');
                Store().auth.listApps().then(res => {
                    const names = (res && res.apps || []).map(a => a.appName);
                    appsEl.textContent = names.length
                        ? `Apps with saved data on this account: ${names.join(', ')}`
                        : 'No synced app data found on this account.';
                }).catch(() => { appsEl.textContent = ''; });
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                modal.querySelector('[data-act="backup"]').addEventListener('click', triggerBackupDownload);
                modal.querySelector('[data-act="go"]').addEventListener('click', async () => {
                    err.textContent = '';
                    const pass = modal.querySelector('#delAcctPass').value;
                    if (!pass) { err.textContent = 'Enter your password to confirm.'; return; }
                    try {
                        await clearPushAccount(null);
                        await Store().auth.deleteAccount(pass);
                        Store().reset();
                        toast('Account and all synced data deleted');
                        close();
                    } catch (e) { err.textContent = e.message; }
                });
            },
        });
    }

    // Each file adds to the shared namespace rather than replacing it, so app.js can
    // keep one reference and the load order below stops mattering.
    Object.assign(window.Modals = window.Modals || {}, {
        authModal, changePasswordModal, deleteMedsDataModal, deleteAccountModal, syncItemConflicts,
    });
})();
