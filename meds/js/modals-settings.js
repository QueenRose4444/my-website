// ================================================
// modals-settings.js — import and export of data (reached from Settings >
//                      Account and data). The Settings drawer itself is
//                      settings-hub.js and the settings-*.js sections.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml, openModal, confirmModal, toast, todayYmd } = window.UI;
    const Store = () => window.Store;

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

    // Each file adds to the shared namespace rather than replacing it, so app.js can
    // keep one reference and the load order below stops mattering.
    Object.assign(window.Modals = window.Modals || {}, { importExport });
})();
