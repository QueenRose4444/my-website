// ================================================
// modals-settings.js — the settings drawer, and import/export
//                      (which is reached from it)
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, $, $$, escapeHtml, openModal, confirmModal, toast, todayYmd, whenAgo } = window.UI;
    const Store = () => window.Store;
    // Other modal files, looked up when called rather than at load, so the five
    // files have no load order between them.
    const M = () => window.Modals;

    // ------------------------------------------------
    // Import / export
    // ------------------------------------------------
    // WHAT AN IMPORT WILL DO IS SHOWN BEFORE IT DOES IT.
    //
    // Both actions are previewed the same way — added / removed / changed /
    // unchanged, per section, counted from the real merge rather than described.
    // Removals are the number that matters and are given their own line.
    //
    // Merge and replace are NOT peers. Merge is the button; replace is a separate,
    // clearly destructive action that names the number of entries it will delete
    // before it will run. A segmented control made "wipe everything" one tap away
    // from "keep everything", which is how a backup that was not a superset
    // destroyed a year of dose records.

    /** One row per collection that actually changes. */
    function importPreviewHtml(preview) {
        const rows = preview.collections.filter(c => c.added || c.removed || c.changed);
        const t = preview.totals;
        const lines = rows.map(c => {
            const bits = [];
            if (c.added) bits.push(`<strong>+${c.added}</strong> added`);
            if (c.changed) bits.push(`<strong>${c.changed}</strong> changed`);
            if (c.removed) bits.push(`<strong class="txt-danger">−${c.removed}</strong> deleted`);
            bits.push(`${c.identical} unchanged`);
            return `<p><strong>${escapeHtml(c.label)}</strong> — ${bits.join(' · ')}</p>`;
        }).join('');

        const nothing = !rows.length
            ? '<p>Nothing would change — this backup matches what is already here.</p>' : '';

        const warn = t.removed
            ? `<div class="container-hint warn" style="margin-top:10px">${Icons.alert}
                 <div><strong>This will delete ${t.removed} ${t.removed === 1 ? 'entry' : 'entries'}</strong>
                 that ${t.removed === 1 ? 'is' : 'are'} here now and not in the backup.
                 Deleted entries are removed from your other devices too.</div></div>`
            : `<div class="container-hint" style="margin-top:10px">${Icons.check}
                 <div>Nothing will be deleted.</div></div>`;

        return `
            <div class="data-column" style="margin-top:10px">
                <h3>${preview.mode === 'replace' ? 'Replacing would' : 'Merging would'}</h3>
                ${lines || nothing}
            </div>
            ${warn}`;
    }

    function importExport() {
        const S = Store();
        let parsed = null;

        openModal({
            title: 'Import / export data',
            sub: 'Bring data in from the old site, or back everything up.',
            bodyHtml: `
                <div class="chip-grp" style="margin-bottom:16px" id="ieMode">
                    <button class="chip active" data-mode="import">Import</button>
                    <button class="chip" data-mode="export">Export</button>
                    <button class="chip" data-mode="report">For a doctor</button>
                </div>
                <div id="importWrap">
                    <div class="field"><label>Backup file</label>
                        <input type="file" id="ieFile" accept=".json,application/json" class="file-input"></div>
                    <div class="field"><label>or paste JSON</label>
                        <textarea id="iePaste" rows="4" placeholder='{"shotHistory":[...],"weightHistory":[...],"userSettings":{...}}'></textarea></div>
                    <div id="iePreview"></div>
                    <div id="ieReplaceWrap" style="display:none;margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">
                        <p class="dim-sm" style="margin-bottom:8px">Or throw away what is here and keep only the backup:</p>
                        <button class="btn danger" data-act="replace">${Icons.trash || ''} Replace everything instead…</button>
                    </div>
                </div>
                <div id="exportWrap" style="display:none">
                    <p class="confirm-text">Download a JSON backup of all your doses, weights, meds, supply and settings. The file also works with the old site's import.</p>
                    <div class="container-hint col">
                        <div><strong>${S.state.shots.length}</strong> doses · <strong>${S.state.weights.length}</strong> weights · <strong>${(S.state.pains || []).length}</strong> pain entries · ${(S.state.labs || []).length ? `<strong>${S.state.labs.length}</strong> blood test results · ` : ''}<strong>${S.state.meds.length}</strong> meds · <strong>${S.state.pens.length}</strong> supply items</div>
                    </div>
                </div>
                <div id="reportWrap" style="display:none">
                    <p class="confirm-text">A spreadsheet (CSV, opens in Excel or Sheets) of what you logged between two dates, to take to an appointment.</p>
                    <div class="field-row">
                        <div class="field nomb"><label>From</label><input type="date" id="rpFrom" value="${D.ymd(new Date(Date.now() - 90 * 86400000))}"></div>
                        <div class="field nomb"><label>To</label><input type="date" id="rpTo" value="${todayYmd()}"></div>
                    </div>
                    <div class="chip-grp" id="rpWhat" style="margin-top:10px">
                        <button class="chip active" data-rp="doses">Doses</button>
                        ${S.state.settings.painTrackingEnabled || (S.state.pains || []).length ? '<button class="chip active" data-rp="pain">Pain</button>' : ''}
                        ${S.state.settings.weightTrackingEnabled !== false ? '<button class="chip active" data-rp="weights">Weight</button>' : ''}
                    </div>
                    <div class="dim-sm" id="rpCount" style="margin-top:8px"></div>
                </div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="go" disabled>${Icons.check} Merge into my data</button>`,
            onMount(modal, close) {
                const goBtn = modal.querySelector('[data-act="go"]');
                let mode = 'import';
                const preview = modal.querySelector('#iePreview');
                const replaceWrap = modal.querySelector('#ieReplaceWrap');

                let kindHtml = '';
                const showPreview = (mergeOrReplace) => {
                    // Counted before anything is applied — this is the whole point.
                    preview.innerHTML = kindHtml + importPreviewHtml(S.previewImport(parsed, mergeOrReplace));
                };

                const handleText = text => {
                    try {
                        parsed = S.parseBackup(text);
                        const kind = parsed.kind === 'v2' ? 'v2 backup' : 'v1 / old-site backup';
                        kindHtml = `<div class="container-hint col"><div>Read as a <strong>${kind}</strong></div></div>`;
                        showPreview('merge');
                        replaceWrap.style.display = '';
                        goBtn.disabled = false;
                    } catch (e) {
                        parsed = null;
                        kindHtml = '';
                        preview.innerHTML = `<div class="container-hint warn">${Icons.alert} ${escapeHtml(e.message)}</div>`;
                        replaceWrap.style.display = 'none';
                        goBtn.disabled = true;
                    }
                };

                modal.querySelector('#ieMode').addEventListener('click', e => {
                    const b = e.target.closest('[data-mode]');
                    if (!b) return;
                    mode = b.dataset.mode;
                    modal.querySelectorAll('#ieMode .chip').forEach(c => c.classList.toggle('active', c.dataset.mode === mode));
                    modal.querySelector('#importWrap').style.display = mode === 'import' ? '' : 'none';
                    modal.querySelector('#exportWrap').style.display = mode === 'export' ? '' : 'none';
                    modal.querySelector('#reportWrap').style.display = mode === 'report' ? '' : 'none';
                    goBtn.innerHTML = mode === 'import' ? `${Icons.check} Merge into my data`
                        : mode === 'report' ? `${Icons.download} Download spreadsheet` : `${Icons.download} Download backup`;
                    goBtn.disabled = mode === 'import' ? !parsed : false;
                    if (mode === 'report') reportCount();
                });
                modal.querySelector('#ieFile').addEventListener('change', e => {
                    const f = e.target.files && e.target.files[0];
                    if (!f) return;
                    const r = new FileReader();
                    r.onload = ev => handleText(ev.target.result);
                    r.readAsText(f);
                });
                modal.querySelector('#iePaste').addEventListener('input', e => { if (e.target.value.trim()) handleText(e.target.value); });
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);

                const report = () => {
                    const from = new Date(modal.querySelector('#rpFrom').value + 'T00:00').getTime();
                    const to = new Date(modal.querySelector('#rpTo').value + 'T23:59:59').getTime();
                    const on = k => { const b = modal.querySelector(`[data-rp="${k}"]`); return !!(b && b.classList.contains('active')); };
                    return window.Report.buildCsv(S.state, { from, to, doses: on('doses'), pain: on('pain'), weights: on('weights'),
                        weightUnit: S.state.settings.weightUnit });
                };
                const reportCount = () => {
                    const r = report();
                    const c = r.counts;
                    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
                    modal.querySelector('#rpCount').textContent =
                        `${n(c.doses, 'dose', 'doses')} · ${n(c.pain, 'pain entry', 'pain entries')} · ${n(c.weights, 'weight', 'weights')} in this range`;
                };
                modal.querySelector('#rpWhat').addEventListener('click', e => {
                    const b = e.target.closest('[data-rp]');
                    if (!b) return;
                    b.classList.toggle('active');
                    reportCount();
                });
                ['#rpFrom', '#rpTo'].forEach(sel => modal.querySelector(sel).addEventListener('change', reportCount));

                // The destructive path. It shows the replace preview — which is a
                // different set of numbers from the merge preview — and will not
                // run until the confirmation, which NAMES the deletions, is agreed.
                modal.querySelector('[data-act="replace"]').addEventListener('click', async () => {
                    if (!parsed) return;
                    const p = S.previewImport(parsed, 'replace');
                    showPreview('replace');
                    const n = p.totals.removed;
                    const msg = n
                        ? `This deletes ${n} ${n === 1 ? 'entry' : 'entries'} that ${n === 1 ? 'is' : 'are'} here now and not in the backup, on this device and on every device signed in to your account. It cannot be undone. Merging instead would keep all of it.`
                        : 'Replace everything with the backup? Nothing here would be deleted, since the backup already contains all of it.';
                    const ok = await confirmModal(msg, {
                        danger: true,
                        title: n ? `Delete ${n} ${n === 1 ? 'entry' : 'entries'}?` : 'Replace everything?',
                        yesLabel: n ? `Delete ${n} and replace` : 'Replace everything',
                    });
                    // Backing out puts the panel back on what the button says it
                    // will do, so the two can never disagree on screen.
                    if (!ok) { showPreview('merge'); return; }
                    await S.importBackup(parsed, 'replace');
                    toast(n ? `Replaced — ${n} deleted` : 'Replaced from backup');
                    close();
                });

                goBtn.addEventListener('click', async () => {
                    if (mode === 'report') {
                        const r = report();
                        const blob = new Blob([r.csv], { type: 'text/csv;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `meds-report-${modal.querySelector('#rpFrom').value}-to-${modal.querySelector('#rpTo').value}.csv`;
                        document.body.appendChild(a); a.click(); a.remove();
                        URL.revokeObjectURL(url);
                        toast('Spreadsheet downloaded');
                        return;
                    }
                    if (mode === 'export') {
                        const blob = S.exportBackup();
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `med-tracker-backup-${todayYmd()}.json`;
                        document.body.appendChild(a); a.click(); a.remove();
                        URL.revokeObjectURL(url);
                        toast('Backup downloaded');
                        return;
                    }
                    if (!parsed) return;
                    await S.importBackup(parsed, 'merge');
                    toast('Import complete — nothing was deleted');
                    close();
                });
            },
        });
    }

    // ------------------------------------------------
    // Settings drawer
    // ------------------------------------------------
    function settingsDrawer() {
        const S = Store();
        const back = document.createElement('div');
        back.className = 'drawer-back';
        const drawer = document.createElement('div');
        drawer.className = 'drawer';
        // A dialog, like the sheets: named by its heading (which is redrawn with the rest,
        // so the id is on the heading each time), focus moves in, Tab stays in, and focus
        // goes back to the control that opened it.
        drawer.setAttribute('role', 'dialog');
        drawer.setAttribute('aria-modal', 'true');
        drawer.setAttribute('aria-labelledby', 'drawerTitle');
        drawer.tabIndex = -1;
        const opener = /** @type {HTMLElement|null} */ (document.activeElement);
        document.body.appendChild(back);
        document.body.appendChild(drawer);
        // Escape closes it, as it closes a dialog; a dialog opened from inside the
        // drawer takes the key first (it is in front, and it handles its own). Tab is
        // kept inside the drawer the same way: a dialog over it does its own trapping.
        const onKey = e => {
            if (document.querySelector('.modal-back, .modal')) return;
            if (e.key === 'Escape') close();
            else if (e.key === 'Tab') window.UI.trapTab(e, drawer);
        };
        const close = () => {
            back.remove(); drawer.remove(); document.removeEventListener('keydown', onKey, true);
            if (opener && opener.isConnected && typeof opener.focus === 'function') {
                try { opener.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
            }
        };
        // capture: runs before the page's own Escape handler closes a dialog, so the
        // dialog's presence is still seen here
        document.addEventListener('keydown', onKey, true);
        back.addEventListener('click', close);

        const draw = () => {
            const set = S.state.settings;
            const loggedIn = S.isLoggedIn();
            // Changes the sync made on its own — a catch-up from the account copy,
            // a silent merge. Listed here because the toast that announced one is
            // long gone by the time somebody notices what it did.
            const syncActions = S.recentSyncActions ? S.recentSyncActions() : [];
            const chip = (group, val, label, cur) => `<button class="chip ${cur === val ? 'active' : ''}" data-set="${group}" data-val="${escapeHtml(String(val))}">${label}</button>`;
            const locs = set.shotLocations || [];

            drawer.innerHTML = `
                <div class="drawer-head"><h2 id="drawerTitle">Settings</h2><button class="icon-btn" data-act="close" aria-label="Close settings">${Icons.close}</button></div>

                <div class="setting-block">
                    <div class="sr-label">Account</div>
                    ${loggedIn ? `
                        <div class="sr-sub" style="margin-bottom:8px">Signed in as <strong class="txt-accent">${escapeHtml(S.auth.currentUser ? S.auth.currentUser.username : 'user')}</strong> — data syncs automatically.</div>
                        <div class="sr-sub sync-line" style="margin-bottom:8px">${{
                            syncing: '<span class="pill">⟳ Syncing…</span>',
                            synced: '<span class="pill success"><span class="pill-dot"></span>Synced to your account</span>',
                            error: '<span class="pill danger"><span class="pill-dot"></span>Sync error — will retry</span>',
                        }[S.syncStatus] || '<span class="pill"><span class="pill-dot"></span>Sync idle</span>'}</div>
                        <div class="chip-grp">
                            <button class="chip" data-act="change-pass">Change password</button>
                            <button class="chip" data-act="logout">Log out</button>
                            <button class="chip danger" data-act="delete-meds-data">Delete meds data</button>
                            <button class="chip danger" data-act="delete-account">Delete account</button>
                        </div>
                        <div class="sr-sub" style="margin-top:6px"><a href="https://rosestuffs.org/account/" target="_blank" rel="noopener">Manage account &amp; data on rosestuffs.org/account/</a></div>` : `
                        <div class="sr-sub" style="margin-bottom:8px">Not signed in — data only lives in this browser.</div>
                        <div class="chip-grp">
                            <button class="chip" data-act="login">Log in</button>
                            <button class="chip" data-act="register">Register</button>
                        </div>`}
                </div>

                ${syncActions.length ? `
                <div class="setting-block">
                    <div class="sr-label">Recent sync actions</div>
                    <div class="sr-sub" style="margin-bottom:8px">Changes sync made on its own. Putting one back asks your other device before anything there changes.</div>
                    <div class="sync-action-list">
                        ${syncActions.map(a => `
                            <div class="sync-action">
                                <span class="sa-text">
                                    <span class="sa-msg">${escapeHtml(a.message)}</span>
                                    <span class="sa-when">${escapeHtml(whenAgo(a.at))}</span>
                                </span>
                                <button class="btn small ghost" data-revert="${escapeHtml(a.id)}">Revert</button>
                            </div>`).join('')}
                    </div>
                </div>` : ''}

                <div class="setting-block">
                    <div class="sr-label">Appearance</div>
                    <div class="setting-row"><span class="sr-sub">Theme</span>
                        <div class="chip-grp">${chip('theme', 'dark', 'Dark', set.theme)}${chip('theme', 'light', 'Light', set.theme)}</div></div>
                    <div class="setting-row"><span class="sr-sub">Accent</span>
                        <div class="swatch-row">
                            ${[['teal', '#5fc8c8'], ['violet', '#a78bfa'], ['amber', '#f0b955'], ['green', '#6fcf97'], ['rose', '#f48fb1']].map(([k, c]) =>
                                `<button class="swatch-btn ${set.accent === k ? 'active' : ''}" style="background:${c}" data-set="accent" data-val="${k}" aria-label="${k[0].toUpperCase() + k.slice(1)} accent"></button>`).join('')}
                        </div></div>
                </div>

                <div class="setting-block">
                    <div class="sr-label">Mobile text size</div>
                    <div class="setting-row"><span class="sr-sub">Bigger text on phones</span>
                        <div class="chip-grp">${[['md', 'Normal'], ['lg', 'Large'], ['xl', 'Extra large']].map(([v, l]) =>
                            `<button class="chip ${(set.textScale || 'lg') === v ? 'active' : ''}" data-set="textScale" data-val="${v}">${l}</button>`).join('')}</div></div>
                </div>

                <div class="setting-block">
                    <div class="sr-label">Formats</div>
                    <div class="setting-row"><span class="sr-sub">Time</span>
                        <div class="chip-grp">${chip('timeFormat', '12hr', '12h', set.timeFormat)}${chip('timeFormat', '24hr', '24h', set.timeFormat)}</div></div>
                    <div class="setting-row"><span class="sr-sub">Date</span>
                        <div class="chip-grp">${chip('dateFormat', 'dd/mm/yyyy', 'DD/MM', set.dateFormat)}${chip('dateFormat', 'mm/dd/yyyy', 'MM/DD', set.dateFormat)}${chip('dateFormat', 'yyyy/mm/dd', 'YYYY/MM', set.dateFormat)}</div></div>
                    <div class="setting-row"><span class="sr-sub">Currency (med prices)</span>
                        <div class="chip-grp">${['AUD', 'NZD', 'USD', 'CAD', 'GBP', 'EUR'].map(c => chip('currency', c, c, set.currency || 'AUD')).join('')}</div></div>
                    <div class="setting-row"><span class="sr-sub">Week starts</span>
                        <div class="chip-grp">${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
                            .map(dn => chip('weekStart', dn, dn.slice(0, 3), set.weekStart)).join('')}</div></div>
                </div>

                <div class="setting-block" id="quickModeBlock">
                    <div class="sr-label">What you use this for</div>
                    <div class="chip-grp">${D.QUICK_MODES.map(m => chip('quickMode', m.id, m.short, set.quickMode || '')).join('')}${chip('quickMode', '', 'Not set', set.quickMode || '')}</div>
                    <div class="dim-sm" id="quickModeInfo" style="margin-top:8px">${D.quickMode(set.quickMode)
                        ? `${D.quickMode(set.quickMode).label}: ${D.quickMode(set.quickMode).first.join(' and ')} medications are listed first when you add one.`
                        : `Pick one to list its medications first when you add one.${(() => {
                            // Not set, but the meds being taken say which it is: say so,
                            // rather than leave "Not set" looking like a fact about them.
                            const taking = S.activeMeds();
                            if (!taking.length) return '';
                            const fit = D.QUICK_MODES.filter(q => q.id !== 'general')
                                .map(q => ({ q, n: taking.filter(m => q.first.includes(m.category)).length }))
                                .sort((a, b) => b.n - a.n)[0];
                            return fit && fit.n * 2 > taking.length
                                ? ` ${fit.n === taking.length ? 'All' : 'Most'} of the medications you take are ${escapeHtml(fit.q.label)} ones: <button type="button" class="link" data-set="quickMode" data-val="${escapeHtml(fit.q.id)}">pick ${escapeHtml(fit.q.short)}</button>.`
                                : '';
                        })()}`} Picking one switches on what it uses and never switches anything off: the switches are below.</div>
                </div>

                <div class="setting-block" id="presetGroupsBlock">
                    <div class="sr-label">Medication groups to show when adding</div>
                    <div class="chip-grp">${(() => {
                        const shown = D.presetGroupsFor(set).shown;
                        return D.presetCategories().map(c => `<button type="button" class="chip sm ${shown.includes(c) ? 'active' : ''}" data-preset-group="${escapeHtml(c)}" aria-pressed="${shown.includes(c)}">${escapeHtml(c)}</button>`).join('');
                    })()}</div>
                    <div class="dim-sm" style="margin-top:8px">Hidden groups are still found by search, the Jump list and “Show all groups”.</div>
                    <div class="setting-row" style="margin-top:8px"><span class="sr-sub">Group chips under Jump (a row of one-tap shortcuts)</span>
                        <div class="toggle ${set.presetChipRow === true ? 'on' : ''}" data-toggle="presetChipRow"></div></div>
                </div>

                <div class="setting-block">
                    <div class="sr-label">Weight</div>
                    <div class="setting-row"><span class="sr-sub">Track weight</span>
                        <div class="toggle ${set.weightTrackingEnabled !== false ? 'on' : ''}" data-toggle="weightTrackingEnabled"></div></div>
                    <div class="setting-row"><span class="sr-sub">Unit</span>
                        <div class="chip-grp">${chip('weightUnit', 'kg', 'kg', set.weightUnit)}${chip('weightUnit', 'lbs', 'lbs', set.weightUnit)}${chip('weightUnit', 'st-lbs', 'st & lbs', set.weightUnit)}</div></div>
                    <div class="setting-row"><span class="sr-sub">Goal weight (${D.unitLabel(set.weightUnit)})</span>
                        <input class="setting-input" type="number" step="0.1" data-num="goalKg" value="${set.goalKg != null ? D.weightValue(set.goalKg, set.weightUnit).toFixed(1) : ''}" placeholder="—"></div>
                    <div class="setting-row"><span class="sr-sub">Start weight (${D.unitLabel(set.weightUnit)})</span>
                        <input class="setting-input" type="number" step="0.1" data-num="startKg" value="${set.startKg != null ? D.weightValue(set.startKg, set.weightUnit).toFixed(1) : ''}" placeholder="auto"></div>
                    <div class="setting-row"><span class="sr-sub">Show BMI</span>
                        <div class="toggle ${set.showBmi ? 'on' : ''}" data-toggle="showBmi"></div></div>
                    ${set.showBmi ? `<div class="setting-row"><span class="sr-sub">Height (cm)</span>
                        <input class="setting-input" type="number" step="0.1" data-num="userHeight" value="${set.userHeight != null ? set.userHeight : ''}" placeholder="e.g. 170"></div>` : ''}
                </div>

                <div class="setting-block">
                    <div class="sr-label">Pain</div>
                    <div class="setting-row"><span class="sr-sub">Track pain</span>
                        <div class="toggle ${set.painTrackingEnabled ? 'on' : ''}" data-toggle="painTrackingEnabled"></div></div>
                    ${set.painTrackingEnabled ? `<div class="setting-row"><span class="sr-sub">Scale</span>
                        <div class="chip-grp">${['dvprs', 'mankoski', 'nrs', 'own'].map(v => chip('painScale', v,
                            { dvprs: 'Described: DVPRS', mankoski: 'Described: Mankoski', nrs: 'Plain 0-10', own: 'My own words' }[v], window.Pain.scaleChoice(set))).join('')}</div></div>
                    <div class="dim-sm">${{
                        dvprs: 'The Defense and Veterans Pain Rating Scale (DVPRS): each number has words for how it affects you, and it comes with a short daily check-in (activity, sleep, mood, stress). It is a tested scale, used exactly as published.',
                        mankoski: `The Mankoski Pain Scale: each number says what the pain stops you doing. Andrea Mankoski, a patient, wrote it to explain her pain to her doctors. One study of 200 US veterans with long-term pain found it valid and reliable, and it was the scale they most often preferred (<a href="${window.Pain.WORD_SETS.mankoski.study.url}" target="_blank" rel="noopener noreferrer">${window.Pain.WORD_SETS.mankoski.study.label}</a>). ${window.Pain.WORD_SETS.mankoski.credit} Shown without its column on which painkillers work at each level.`,
                        nrs: 'A plain 0-10: 0 is no pain, 10 is pain as bad as you can imagine.',
                        own: 'A plain 0-10 with your own description on each number. You can copy in any scale you like, such as one from your pain clinic.',
                    }[window.Pain.scaleChoice(set)]}</div>
                    ${window.Pain.scaleChoice(set) === 'own' ? `<div class="setting-row"><span class="sr-sub">${window.Pain.ownWords(set) ? 'Your descriptions' : 'Nothing written yet'}</span>
                        <button class="btn small" id="painWordsBtn">${Icons.edit} ${window.Pain.ownWords(set) ? 'Edit' : 'Write them'}</button></div>` : ''}
                    <div class="setting-row"><span class="sr-sub">Up front when logging</span>
                        <div class="chip-grp">${[['kind', 'Kind'], ['context', 'When'], ['coping', 'Carry on?'], ['note', 'Note']].map(([k, l]) =>
                            `<button class="chip ${(set.painQuickFields || []).includes(k) ? 'active' : ''}" data-pq="${k}">${l}</button>`).join('')}</div></div>
                    <div class="dim-sm">The rest stays under "More detail".</div>` : ''}
                </div>

                <div class="setting-block">
                    <div class="sr-label">Blood tests</div>
                    <div class="setting-row"><span class="sr-sub">Blood tests (experimental)</span>
                        <div class="toggle ${set.labsTrackingEnabled ? 'on' : ''}" data-toggle="labsTrackingEnabled"></div></div>
                    <div class="dim-sm">Type in your blood test results to see them over time against your dose changes. For estradiol and vitamin D it estimates the level between tests, fitted to your own results. Experimental, and not medical advice.</div>
                    ${set.labsTrackingEnabled ? `<div class="setting-row"><span class="sr-sub">${(S.state.labs || []).length} result${(S.state.labs || []).length === 1 ? '' : 's'}</span>
                        <button class="btn small" data-act="open-labs">Open Blood tests</button></div>` : ''}
                </div>

                <div class="setting-block">
                    <div class="sr-label">Medications</div>
                    <div class="setting-row"><span class="sr-sub">Track medications</span>
                        <div class="toggle ${set.medsTrackingEnabled !== false ? 'on' : ''}" data-toggle="medsTrackingEnabled"></div></div>
                    ${set.medsTrackingEnabled === false ? '<div class="dim-sm">Off: the medication pages and reminders are hidden. Nothing you logged is deleted.</div>' : ''}
                    <div class="setting-row"><span class="sr-sub">When picking a med</span>
                        <div class="chip-grp">${chip('medPickerOrder', 'smart', 'Smart', set.medPickerOrder || 'smart')}${chip('medPickerOrder', 'most', 'Most taken', set.medPickerOrder)}${chip('medPickerOrder', 'time', 'Time of day', set.medPickerOrder)}${chip('medPickerOrder', 'az', 'A-Z', set.medPickerOrder)}${chip('medPickerOrder', 'custom', 'My order', set.medPickerOrder)}</div></div>
                    <div class="dim-sm">${(set.medPickerOrder || 'smart') === 'smart' ? 'Next to take first (overdue, then the soonest), then as-needed meds by what you usually take at this time of day.' : ''}</div>
                    ${set.medPickerOrder === 'custom' ? `<div class="order-list">${D.orderMedsForPicker(S.state.meds, S.state.shots, set, undefined, S.state.skips).map((m, i, all) => `
                        <div class="order-row"><span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}"></span><span class="order-name">${escapeHtml(m.name)}</span>
                            <button class="icon-btn" data-order-move="${escapeHtml(m.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${Icons.arrowUp}</button>
                            <button class="icon-btn" data-order-move="${escapeHtml(m.id)}" data-dir="1" ${i === all.length - 1 ? 'disabled' : ''} aria-label="Move down">${Icons.arrowDn}</button></div>`).join('')}</div>` : ''}
                </div>

                <div class="setting-block">
                    <div class="sr-label">Injection sites</div>
                    <div class="setting-row"><span class="sr-sub">Track locations</span>
                        <div class="toggle ${set.shotLocationTrackingEnabled ? 'on' : ''}" data-toggle="shotLocationTrackingEnabled"></div></div>
                    ${set.shotLocationTrackingEnabled ? `
                    <div class="loc-list">
                        ${locs.map((L, i) => `
                            <div class="loc-row">
                                <span>${escapeHtml(L)}</span>
                                <span class="loc-btns">
                                    <button class="icon-btn xs" data-loc-up="${i}" ${i === 0 ? 'disabled' : ''}>${Icons.arrowUp}</button>
                                    <button class="icon-btn xs" data-loc-dn="${i}" ${i === locs.length - 1 ? 'disabled' : ''}>${Icons.arrowDn}</button>
                                    <button class="icon-btn xs" data-loc-del="${i}">${Icons.close}</button>
                                </span>
                            </div>`).join('')}
                        <div class="loc-add">
                            <input id="newLoc" placeholder="Add location…">
                            <button class="btn small" data-act="add-loc">Add</button>
                        </div>
                    </div>` : ''}
                </div>

                <div class="setting-block">
                    <div class="sr-label">Dashboard layout</div>
                    <div class="setting-row"><span class="sr-sub">Chart order</span>
                        <div class="chip-grp">${chip('chartOrder', 'level-first', 'Med level first', set.chartOrder)}${chip('chartOrder', 'weight-first', 'Weight first', set.chartOrder)}</div></div>
                    <div class="setting-row"><span class="sr-sub">Med level chart</span><div class="toggle ${set.showMedLevel ? 'on' : ''}" data-toggle="showMedLevel"></div></div>
                    <div class="setting-row"><span class="sr-sub">Weight chart</span><div class="toggle ${set.showWeight ? 'on' : ''}" data-toggle="showWeight"></div></div>
                    <div class="setting-row"><span class="sr-sub">Calendar</span><div class="toggle ${set.showCalendar ? 'on' : ''}" data-toggle="showCalendar"></div></div>
                    <div class="setting-row"><span class="sr-sub">Stats grid</span><div class="toggle ${set.showStats ? 'on' : ''}" data-toggle="showStats"></div></div>
                    <div class="setting-row"><span class="sr-sub">Due now list</span><div class="toggle ${set.dueNowList !== false ? 'on' : ''}" data-toggle="dueNowList"></div></div>
                    ${set.dueNowList !== false ? `<div class="setting-row"><span class="sr-sub">List a dose before it is due</span>
                        <div class="chip-grp">${window.DueNow.LEAD_CHOICES.map(n => chip('dueSoonMin', String(n),
                            n === 0 ? 'Not before' : n === 60 ? '1 hour' : n + ' min', String(window.DueNow.config(set).leadMin))).join('')}</div></div>
                    <div class="setting-row"><span class="sr-sub">The button that comes first logs</span>
                        <div class="chip-grp">${chip('reminderTakenAt', 'due', 'the time it was due', window.DueNow.config(set).takenAt)}${
                            chip('reminderTakenAt', 'tap', 'the time I press', window.DueNow.config(set).takenAt)}</div></div>
                    <div class="dim-sm">A dose that is due gets one button per time, each showing the time it logs (“Took it at 9:00 AM”, “Taking it now”), plus Other time… and Skip, on the dashboard and in the Log sheet. This choice only sets which comes first, what “All taken” logs, and what a reminder's Taken logs. A dose that is not due yet is logged at the time you press.</div>` : ''}
                    <div class="setting-row"><span class="sr-sub">Med graph: days ahead</span>
                        <span style="display:inline-flex;gap:6px;align-items:center">
                            <button class="chip ${set.medProjection === 'auto' || set.medProjection == null ? 'active' : ''}" data-act="proj-auto">Auto</button>
                            <input class="setting-input" style="width:70px" type="number" min="0" max="365" data-proj
                                value="${set.medProjection !== 'auto' && set.medProjection != null ? set.medProjection : ''}" placeholder="auto">
                        </span></div>
                    <div class="setting-row"><span class="sr-sub">History: rows per page</span>
                        <div class="chip-grp">${['10', '20', '30', '50', '100'].map(v =>
                            chip('historyPageSize', v, v, String(set.historyPageSize || 20))).join('')}</div></div>
                </div>

                <div class="setting-block" id="periodsBlock">
                    <div class="sr-label">Times of day</div>
                    <div class="dim-sm" style="margin-bottom:8px">A medication can be set to one of these instead of a clock time.
                        Its reminder comes at the reminder time, and a dose taken any time in the hours counts as that one.
                        An end at or before the start runs past midnight.</div>
                    <div class="period-rows">${D.periodsOf(set).map(p => `
                        <div class="period-row" data-period-row="${escapeHtml(p.id)}">
                            <div class="pr-fields">
                                <label class="pr-name">Name<input data-pf="name" maxlength="40" value="${escapeHtml(p.name)}"></label>
                                <label>From<input type="time" data-pf="start" value="${p.start}"></label>
                                <label>To<input type="time" data-pf="end" value="${p.end === '24:00' ? '00:00' : p.end}"></label>
                                <label>Reminder<input type="time" data-pf="remindAt" value="${p.remindAt}"></label>
                            </div>
                            <button type="button" class="icon-btn xs" data-period-del="${escapeHtml(p.id)}" title="Remove ${escapeHtml(p.name)}" aria-label="Remove ${escapeHtml(p.name)}">${Icons.close}</button>
                        </div>`).join('')}</div>
                    <div class="chip-grp" style="margin-top:8px">
                        <button type="button" class="btn small" data-act="period-add">+ Add a time of day</button>
                        ${JSON.stringify(D.periodsOf(set)) === JSON.stringify(D.cleanPeriods(D.DEFAULT_PERIODS)) ? ''
                            : '<button type="button" class="btn small ghost" data-act="period-reset">Back to Morning and Night</button>'}
                    </div>
                </div>

                <div class="setting-block">
                    <div class="sr-label">Notifications</div>
                    ${!(window.Push && window.Push.supported()) ? `
                        <div class="sr-sub">This browser can't do push notifications.${/iPhone|iPad/.test(navigator.userAgent) ? ' On iPhone/iPad: add the site to your Home Screen first (iOS 16.4+), then check again.' : ''}</div>`
                    : (!loggedIn && !(window.Push.isNative && window.Push.isNative())) ? `
                        <div class="sr-sub">Sign in to get dose & supply reminders on this device.</div>`
                    : `
                        <div class="setting-row"><span class="sr-sub">Dose & supply reminders (this device)</span>
                            <div class="toggle ${set.pushEnabled ? 'on' : ''}" data-act="push-toggle"></div></div>
                        <div class="setting-row"><span class="sr-sub">Supply alert when ≤ this many days left</span>
                            <input class="setting-input" style="width:70px" type="number" min="0" step="0.5" data-num="supplyAlertDays" value="${set.supplyAlertDays != null ? set.supplyAlertDays : 1}"></div>
                        ${set.pushEnabled ? `<div class="chip-grp" style="margin-top:6px"><button class="chip" data-act="push-test">Send test notification</button></div>` : ''}`}
                    ${(loggedIn || (window.Push && window.Push.isNative && window.Push.isNative())) && window.Push ? (() => {
                            // What a dose reminder offers. Saved with the account, so every
                            // device of this person gets the same buttons; shown even on a
                            // browser that cannot do push, since the phone may be the one
                            // that does.
                            const rc = window.Push.reminderConfig(set);
                            const cur = rc.buttons.length ? rc.buttons.join(',') : 'none';
                            return `
                        <div class="setting-row" id="reminderButtonsRow"><span class="sr-sub">Buttons on a dose reminder, in order</span>
                            <div class="chip-grp">${window.Push.BUTTON_PRESETS.map(x =>
                                chip('reminderButtons', x.value, x.label, cur)).join('')}</div></div>
                        <div class="setting-row" id="reminderSnoozeRow"><span class="sr-sub">"Remind" brings it back after</span>
                            <div class="chip-grp">${window.Push.SNOOZE_CHOICES.map(n =>
                                chip('reminderSnoozeMin', String(n), n + ' min', String(rc.snoozeMin))).join('')}</div></div>
                        <div class="setting-row" id="reminderTakenRow"><span class="sr-sub">"Taken" logs the dose at</span>
                            <div class="chip-grp">${chip('reminderTakenAt', 'due', 'the time it was due', rc.takenAt)}${
                                chip('reminderTakenAt', 'tap', 'the time I press', rc.takenAt)}</div></div>
                        <div class="dim-sm">The same choice also sets which button comes first in the Due now list: changing one changes both.</div>
                        <div class="setting-row" id="reminderRepeatRow"><span class="sr-sub">If a reminder is not answered, send it again</span>
                            <div class="chip-grp">${window.Push.REPEAT_CHOICES.map(n =>
                                chip('reminderRepeatMin', String(n), n ? `every ${n} min` : 'Off', String(rc.repeatMin))).join('')}</div></div>
                        ${rc.repeatMin ? `
                        <div class="setting-row" id="reminderRepeatTimesRow"><span class="sr-sub">up to</span>
                            <div class="chip-grp">${window.Push.REPEAT_TIMES.map(n =>
                                chip('reminderRepeatTimes', String(n), n === 1 ? 'once' : `${n} times`, String(rc.repeatTimes))).join('')}</div></div>
                        <div class="sr-sub" id="reminderRepeatInfo" style="margin-top:6px">${
                            window.Push.repeatUnsupported()
                                ? 'The reminder server has not been updated for repeats yet: reminders arrive once for now.'
                                : 'It stops when you answer it (Taken or Skip, on the reminder or in the app). "Remind" starts the count again.'}</div>` : ''}`;
                        })() : ''}
                    ${window.Push && window.Push.supported() ? `
                        <div class="sr-sub" id="pushButtonsInfo" style="margin-top:6px">${(() => {
                            const n = window.Push.maxActions();
                            const where = window.Push.installed() ? 'installed app' : 'browser';
                            if (n == null) return `This ${where} does not say how many buttons it shows on a reminder.`;
                            // Say which of the chosen buttons that leaves, by name.
                            const names = { taken: 'Taken', snooze: 'Remind', skip: 'Skip' };
                            const chosen = window.Push.reminderConfig(set).buttons;
                            const cut = chosen.length > n
                                ? ` With your order that is ${chosen.slice(0, n).map(k => names[k]).join(' and ') || 'none'}; ${
                                    chosen.slice(n).map(k => names[k]).join(' and ')} will not show here.` : '';
                            return `This ${where} shows up to ${n} button${n === 1 ? '' : 's'} on a reminder.${cut}`;
                        })()}</div>
                        <div class="chip-grp" style="margin-top:6px"><button class="chip" data-act="push-button-test">Show a 3-button test</button></div>` : ''}
                </div>

                <div class="setting-block">
                    <div class="sr-label">Data</div>
                    <div class="drawer-btn-col">
                        <button class="btn" data-act="import-export">${Icons.refresh} Import / export data</button>
                        <button class="btn" data-act="replay-onboarding">${Icons.wand} Replay setup wizard</button>
                        <button class="btn ghost danger-text" data-act="reset">${Icons.trash} Reset all data</button>
                    </div>
                </div>

                <div class="drawer-foot">
                    <a href="${escapeHtml(D.REPO_URL)}" target="_blank" rel="noopener">
                        <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.55v-2.15c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.75 2.69 1.25 3.34.95.1-.74.4-1.25.72-1.53-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.78 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.66.41.35.77 1.05.77 2.12v3.14c0 .3.21.66.8.55A10.52 10.52 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
                        View source on GitHub
                    </a>
                    <a href="${escapeHtml(D.PRIVACY_URL)}" target="_blank" rel="noopener" id="privacyLink">Privacy policy</a>
                </div>`;

            // bindings
            $('[data-act="close"]', drawer).addEventListener('click', close);
            // Times of day. Each change is saved when a field is left, through
            // the same cleaning the store applies, so a half-typed name never lands.
            const savePeriods = (fn) => {
                S.update(s => { s.settings.periods = D.cleanPeriods(fn(D.periodsOf(s.settings))); });
                render();
            };
            $$('[data-period-row] [data-pf]', drawer).forEach(inp => inp.addEventListener('change', () => {
                const id = inp.closest('[data-period-row]').dataset.periodRow;
                const field = inp.dataset.pf;
                let v = String(inp.value || '').trim();
                if (field === 'end' && v === '00:00') v = '24:00';
                if (!v) { render(); return; }
                savePeriods(list => list.map(p => p.id === id ? Object.assign({}, p, { [field]: v }) : p));
            }));
            $$('[data-period-del]', drawer).forEach(b => b.addEventListener('click', () => {
                const id = b.dataset.periodDel;
                const before = D.periodsOf(S.state.settings);
                const gone = before.find(p => p.id === id);
                const users = S.state.meds.filter(m => m.schedulePeriod === id
                    || D.getScheduleDays(m).some(e => e.period === id)).length;
                savePeriods(list => list.filter(p => p.id !== id));
                toast(`${gone ? gone.name : 'Time of day'} removed${users ? `: ${users} medication${users === 1 ? '' : 's'} using it go back to their own time` : ''}`, '',
                    { actions: [{ label: 'Undo', act: () => savePeriods(() => before) }] });
            }));
            const periodAdd = $('[data-act="period-add"]', drawer);
            if (periodAdd) periodAdd.addEventListener('click', () => savePeriods(list => list.concat([{
                id: 'p-' + Date.now().toString(36), name: 'New time', start: '17:00', end: '21:00', remindAt: '18:00',
            }])));
            const periodReset = $('[data-act="period-reset"]', drawer);
            if (periodReset) periodReset.addEventListener('click', () => savePeriods(() => D.DEFAULT_PERIODS.map(p => Object.assign({}, p))));
            $$('[data-preset-group]', drawer).forEach(b => b.addEventListener('click', () => {
                S.update(s => {
                    const all = D.presetCategories();
                    const cur = D.presetGroupsFor(s.settings).shown.slice();
                    const i = cur.indexOf(b.dataset.presetGroup);
                    if (i >= 0) cur.splice(i, 1); else cur.push(b.dataset.presetGroup);
                    // all ticked, or none: the same as never choosing, so every group is listed
                    // (an empty list, not a deleted key, so the change syncs to other devices)
                    s.settings.presetGroups = cur.length && cur.length < all.length ? all.filter(c => cur.includes(c)) : [];
                });
                render();
            }));
            $$('[data-set]', drawer).forEach(b => b.addEventListener('click', () => {
                const key = b.dataset.set;
                let val = b.dataset.val;
                S.update(s => {
                    if (key === 'goalKg' || key === 'startKg') val = parseFloat(val);
                    // a mode also switches on the parts it uses: one rule, in MedData
                    if (key === 'quickMode') D.applyQuickMode(s.settings, val);
                    // The choices other than the DVPRS are all the plain 0-10: bare, with a
                    // published set of descriptions on it, or with the person's own.
                    else if (key === 'painScale') {
                        s.settings.painScale = val === 'dvprs' ? 'dvprs' : 'nrs';
                        s.settings.painOwnWords = val === 'own';
                        s.settings.painWordSet = window.Pain.WORD_SETS[val] ? val : '';
                        s.settings.painScaleChosen = true;
                    }
                    else s.settings[key] = val;
                });
                // Choosing your own words with none written yet goes straight to writing them.
                if (key === 'painScale' && val === 'own' && !window.Pain.ownWords(S.state.settings)) window.Modals.painWords(render);
                if (key === 'theme' || key === 'accent' || key === 'textScale') window.App.applyTheme();
                render();
            }));
            const wordsBtn = $('#painWordsBtn', drawer);
            if (wordsBtn) wordsBtn.addEventListener('click', () => window.Modals.painWords(render));
            $$('[data-pq]', drawer).forEach(b => b.addEventListener('click', () => {
                const k = b.dataset.pq;
                S.update(s => {
                    const cur = Array.isArray(s.settings.painQuickFields) ? s.settings.painQuickFields : [];
                    s.settings.painQuickFields = cur.includes(k) ? cur.filter(x => x !== k) : cur.concat(k);
                });
                render();
            }));
            $$('[data-order-move]', drawer).forEach(b => b.addEventListener('click', () => {
                // The current order is what is on screen; moving one writes the whole list,
                // so a med added later simply joins the end.
                const ids = D.orderMedsForPicker(S.state.meds, S.state.shots, S.state.settings, undefined, S.state.skips).map(m => m.id);
                const i = ids.indexOf(b.dataset.orderMove), j = i + Number(b.dataset.dir);
                if (i < 0 || j < 0 || j >= ids.length) return;
                [ids[i], ids[j]] = [ids[j], ids[i]];
                S.update(s => { s.settings.medCustomOrder = ids; });
                render();
            }));
            $$('[data-toggle]', drawer).forEach(t => t.addEventListener('click', () => {
                S.update(s => { s.settings[t.dataset.toggle] = !s.settings[t.dataset.toggle]; });
                render();
            }));
            $$('[data-num]', drawer).forEach(inp => inp.addEventListener('change', () => {
                const key = inp.dataset.num;
                const v = parseFloat(inp.value);
                S.update(s => {
                    if (isNaN(v)) { s.settings[key] = null; return; }
                    if (key === 'goalKg' || key === 'startKg') {
                        const u = s.settings.weightUnit;
                        s.settings[key] = u === 'lbs' ? D.lbsToKg(v) : u === 'st-lbs' ? v * 14 / 2.20462 : v;
                    } else s.settings[key] = v;
                });
            }));
            const projAuto = $('[data-act="proj-auto"]', drawer);
            if (projAuto) projAuto.addEventListener('click', () => {
                S.update(s => { s.settings.medProjection = 'auto'; });
                render();
            });
            const projInput = $('[data-proj]', drawer);
            if (projInput) projInput.addEventListener('change', () => {
                const v = parseInt(projInput.value);
                S.update(s => { s.settings.medProjection = isNaN(v) ? 'auto' : Math.max(0, Math.min(365, v)); });
                render();
            });
            // locations
            $$('[data-loc-up]', drawer).forEach(b => b.addEventListener('click', () => {
                const i = parseInt(b.dataset.locUp);
                S.update(s => { const a = s.settings.shotLocations; [a[i - 1], a[i]] = [a[i], a[i - 1]]; });
                render();
            }));
            $$('[data-loc-dn]', drawer).forEach(b => b.addEventListener('click', () => {
                const i = parseInt(b.dataset.locDn);
                S.update(s => { const a = s.settings.shotLocations; [a[i], a[i + 1]] = [a[i + 1], a[i]]; });
                render();
            }));
            $$('[data-loc-del]', drawer).forEach(b => b.addEventListener('click', () => {
                const i = parseInt(b.dataset.locDel);
                S.update(s => { s.settings.shotLocations.splice(i, 1); });
                render();
            }));
            const addLocBtn = $('[data-act="add-loc"]', drawer);
            if (addLocBtn) addLocBtn.addEventListener('click', () => {
                const inp = $('#newLoc', drawer);
                const v = inp.value.trim();
                if (!v) return;
                S.update(s => { if (!s.settings.shotLocations.includes(v)) s.settings.shotLocations.push(v); });
                render();
            });
            // account / data actions
            const act = (sel, fn) => { const b = $(sel, drawer); if (b) b.addEventListener('click', fn); };
            act('[data-act="login"]', () => { close(); M().authModal('login'); });
            act('[data-act="register"]', () => { close(); M().authModal('register'); });
            act('[data-act="change-pass"]', () => { close(); M().changePasswordModal(); });
            act('[data-act="logout"]', () => { S.auth.logout(); close(); });
            act('[data-act="delete-meds-data"]', () => { close(); M().deleteMedsDataModal(); });
            act('[data-act="delete-account"]', () => { close(); M().deleteAccountModal(); });
            act('[data-act="push-toggle"]', async () => {
                try {
                    if (S.state.settings.pushEnabled) {
                        await window.Push.disable();
                        toast('Reminders off for this device');
                    } else {
                        await window.Push.enable();
                        toast('Reminders on — schedule synced');
                    }
                } catch (e) {
                    toast(e.message || 'Could not change notifications');
                }
                render();
            });
            act('[data-act="push-button-test"]', async () => {
                try {
                    await window.Push.buttonTest();
                    toast('Test shown: count the buttons on it');
                } catch (e) {
                    toast(e.message || 'Test failed');
                }
            });
            act('[data-act="push-test"]', async () => {
                try {
                    const r = await window.Push.test();
                    toast(`Test sent to ${r.devices} device${r.devices === 1 ? '' : 's'} — check your notifications`);
                } catch (e) {
                    toast(e.message || 'Test failed');
                }
            });
            // Putting an automatic change back is itself destructive to the account
            // copy (it publishes older data), so it is confirmed here — unlike the
            // Revert on the toast, where the click IS the confirmation because the
            // change just happened and is still on screen.
            $$('[data-revert]', drawer).forEach(b => b.addEventListener('click', async () => {
                const id = b.dataset.revert;
                const entry = (S.recentSyncActions ? S.recentSyncActions() : []).find(a => a.id === id);
                const ok = await confirmModal(
                    `Put this device back to how it was before "${entry ? entry.message : 'this change'}"? `
                    + 'Your other device keeps its own data and will be asked what to do.',
                    { yesLabel: 'Revert it' });
                if (!ok) return;
                await S.revertSyncAction(id);
                render();
            }));
            act('[data-act="import-export"]', () => { close(); importExport(); });
            act('[data-act="open-labs"]', () => { close(); window.App.setPage('labs'); });
            act('[data-act="replay-onboarding"]', () => { close(); window.Onboarding.start(true); });
            act('[data-act="reset"]', async () => {
                const ok = await confirmModal('Reset ALL data (doses, weights, meds, supply, settings)? This also clears your server copy if signed in.', { danger: true, yesLabel: 'Reset everything' });
                if (ok) { S.resetAll(); close(); toast('All data reset'); }
            });
        };
        // Every change redraws the whole drawer; keepFocus puts focus back on the control
        // that was pressed.
        const render = () => window.UI.keepFocus(drawer, draw);
        render();
        drawer.focus({ preventScroll: true });
    }

    // Each file adds to the shared namespace rather than replacing it, so app.js can
    // keep one reference and the load order below stops mattering.
    Object.assign(window.Modals = window.Modals || {}, { importExport, settingsDrawer });
})();
