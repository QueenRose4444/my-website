// ================================================
// history-page.js — History: what was logged, one tab per kind. Doses come under one
// heading per day (a tick for taken, grey for skipped), with one "All meds" filter;
// Weight has its chart above the table; Pain and Supply are tables. Every row keeps
// its edit and delete (a skipped slot: Undo skip), and the pager keeps its size.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml } = window.UI;
    const S = () => window.Store;
    const local = () => window.Views.local;

    const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const CROSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';

    /** The tabs History offers now: Doses and Supply with medications on, Weight and Pain when tracked. */
    function tabsOn(set) {
        const meds = set.medsTrackingEnabled !== false;
        return [
            meds ? 'shots' : null,
            set.weightTrackingEnabled !== false ? 'weights' : null,
            set.painTrackingEnabled && window.Pain ? 'pains' : null,
            meds ? 'pens' : null,
        ].filter(Boolean);
    }

    /** "Today, Sunday 20 December", "Yesterday, …", or the day alone; in the Region date order. */
    function dayHeading(ymd, set) {
        const [y, m, d] = String(ymd).split('-').map(Number);
        const day = new Date(y, (m || 1) - 1, d || 1);
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
        const long = D.fmtDayLong(day, set);
        return diff === 0 ? `Today, ${long}` : diff === 1 ? `Yesterday, ${long}` : long;
    }

    /**
     * One dose (or skipped slot) as a row. A dose opens its form; a skip has Undo.
     * @param {any} x a dose, or a skip marked `skipped`
     * @param {{set:any, medById:Object, showLoc:boolean}} ctx
     */
    function rowHtml(x, ctx) {
        const m = ctx.medById[x.medId];
        const name = m ? m.name : 'Unknown medication';
        const time = D.fmtTimeStr(x.time, ctx.set);
        const id = escapeHtml(x.id);
        if (x.skipped) {
            const amount = x.dose > 0 && m ? D.fmtDoseCount(m, x.dose, S().state.pens) : '';
            return `<div class="hist-row is-skipped" data-hist-row="${id}">
                <span class="hist-open">
                    <span class="hist-mark skip" aria-hidden="true">${CROSS}</span>
                    <span class="hist-text"><span class="hist-name">${escapeHtml(name)}</span>
                        <span class="hist-meta">skipped${amount ? ' · ' + escapeHtml(amount) : ''}</span></span>
                    <span class="hist-time">${escapeHtml(time)}</span>
                </span>
                <button type="button" class="btn small ghost hist-undo" data-action="delete-skip" data-id="${id}"
                    aria-label="Undo the skip of ${escapeHtml(name)}, ${escapeHtml(time)}" title="Undo this skip">Undo skip</button>
            </div>`;
        }
        const amount = m ? D.fmtDoseCount(m, x.dose, S().state.pens) : `${x.dose} mg`;
        const meta = [amount, ctx.showLoc && x.location ? x.location : ''].filter(Boolean).map(escapeHtml).join(' · ');
        return `<div class="hist-row" data-hist-row="${id}">
            <button type="button" class="hist-open" data-action="edit-entry" data-id="${id}" title="Edit this dose">
                <span class="hist-mark ok" aria-hidden="true">${TICK}</span>
                <span class="hist-text"><span class="sr-only">Edit: </span><span class="hist-name">${escapeHtml(name)}</span>
                    <span class="hist-meta">${meta}${x.estimated ? ' <span class="pill sm">est</span>' : ''}</span>
                    ${x.note ? `<span class="hist-note dose-note">${escapeHtml(x.note)}</span>` : ''}</span>
                <span class="hist-time">${escapeHtml(time)}</span>
            </button>
            <button type="button" class="icon-btn hist-del" data-action="delete-entry" data-id="${id}"
                aria-label="Delete ${escapeHtml(name)} ${escapeHtml(amount)}, ${escapeHtml(time)}" title="Delete">${Icons.trash}</button>
        </div>`;
    }

    /**
     * The day a dose belongs to: the date it was logged on, as the calendar shows it.
     * After a change of time zone that can differ from the day of its timestamp here.
     */
    const dayKey = x => x.date || D.ymd(new Date(x.timestamp));
    /** Newest day first; within a day, newest first. */
    const byDay = (a, b) => {
        const ka = dayKey(a), kb = dayKey(b);
        return ka !== kb ? (ka < kb ? 1 : -1) : b.timestamp - a.timestamp;
    };

    /** Rows under one heading per day, newest day first. Also used by a medication's own page. */
    function daysHtml(rows, ctx) {
        const groups = [], at = {};
        for (const x of rows.slice().sort(byDay)) {
            const key = dayKey(x);
            if (at[key]) at[key].rows.push(x);
            else groups.push(at[key] = { key, rows: [x] });
        }
        return groups.map(g => `<div class="hist-day" data-hist-day="${escapeHtml(g.key)}">
            <h3 class="hist-day-title">${escapeHtml(dayHeading(g.key, ctx.set))}</h3>
            <div class="card hist-list">${g.rows.map(x => rowHtml(x, ctx)).join('')}</div>
        </div>`).join('');
    }

    /** Draw the page into `main`. Called by App.render, inside UI.keepFocus. */
    function render(main) {
        const V = window.Views;
        const st = S().state;
        const set = st.settings;
        const L = local();
        const tabs = tabsOn(set);
        if (tabs.indexOf(L.historyTab) < 0) L.historyTab = tabs[0] || 'weights';
        const tab = L.historyTab;
        const medById = {};
        st.meds.concat(st.trashedMeds || []).forEach(m => { medById[m.id] = m; });
        // One filter for doses and supply: every med, or one.
        if (L.historyMedId && !medById[L.historyMedId]) L.historyMedId = '';
        const only = L.historyMedId || '';
        const mine = x => !only || x.medId === only;

        const doseLog = st.shots.filter(mine).sort(byDay);
        const allPens = st.pens.filter(mine).sort((a, b) => {
            const order = p => p.exhaustedDate ? 2 : (p.openedDate ? 0 : 1);
            if (order(a) !== order(b)) return order(a) - order(b);
            if (a.openedDate && b.openedDate) return +new Date(b.openedDate) - +new Date(a.openedDate);
            return String(a.id).localeCompare(String(b.id));
        });
        const weights = S().sortedWeights().slice().sort((a, b) => b.timestamp - a.timestamp);
        const pains = (st.pains || []).slice().sort((a, b) => b.timestamp - a.timestamp);
        const hasEstimated = doseLog.some(x => x.estimated);
        // Skipped slots are listed among the doses so the record of a day is complete,
        // but only here: the dose log itself stays real doses for everything else.
        const skipRows = (st.skips || []).filter(mine).map(k => Object.assign({}, k, { skipped: true }));
        const doseRows = skipRows.length ? doseLog.concat(skipRows).sort(byDay) : doseLog;

        // pagination: the page size is chosen on the pager ("Show 20"); the page resets
        // on a tab or filter change
        const pageSize = Math.max(5, Number(set.historyPageSize) || 20);
        const paginate = arr => {
            const pages = Math.max(1, Math.ceil(arr.length / pageSize));
            const p = Math.min(Math.max(0, L.historyPage || 0), pages - 1);
            L.historyPage = p;
            return { rows: arr.slice(p * pageSize, (p + 1) * pageSize), pages, p, total: arr.length, start: p * pageSize };
        };
        const SIZES = [10, 20, 30, 50, 100];
        const sizeHtml = `<label class="pager-size">Show <select data-history-size aria-label="Rows per page">${
            (SIZES.includes(pageSize) ? SIZES : SIZES.concat(pageSize).sort((a, b) => a - b)).map(n =>
                `<option value="${n}"${n === pageSize ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
        const pagerHtml = pg => pg.pages > 1 ? `
            <div class="pager">
                <button type="button" class="btn small ghost" data-action="history-page" data-dir="-1" ${pg.p === 0 ? 'disabled' : ''}>${Icons.chevL} Prev</button>
                <span class="pager-info">${pg.start + 1}–${Math.min(pg.total, pg.start + pageSize)} of ${pg.total}</span>
                ${sizeHtml}
                <button type="button" class="btn small ghost" data-action="history-page" data-dir="1" ${pg.p >= pg.pages - 1 ? 'disabled' : ''}>Next ${Icons.chevR}</button>
            </div>` : pg.total > SIZES[0] ? `<div class="pager"><span class="pager-info">${pg.total} rows</span>${sizeHtml}</div>` : '';
        const medCell = x => {
            const m = medById[x.medId];
            return `<td class="med-cell"><span class="ml-dot" style="background:${escapeHtml((m && m.color) || '#5fc8c8')}"></span>${escapeHtml(m ? m.name : '—')}</td>`;
        };
        const filterHtml = () => {
            if (st.meds.length < 2 && !only) return '';
            const opt = (v, l) => `<option value="${escapeHtml(v)}"${v === only ? ' selected' : ''}>${escapeHtml(l)}</option>`;
            const list = S().activeMeds().concat(S().stoppedMeds());
            return `<div class="hist-filter"><select class="mp-order" data-history-med aria-label="Which medication">
                ${opt('', 'All meds')}${list.map(m => opt(m.id, m.name + (m.stoppedAt ? ' (stopped)' : ''))).join('')}
                ${only && !list.some(m => m.id === only) ? opt(only, medById[only].name) : ''}</select></div>`;
        };

        let body = '';
        if (tab === 'shots') {
            const pg = paginate(doseRows);
            body = `${filterHtml()}
                ${hasEstimated ? `<div class="card table-note hist-est">
                    <span>${Icons.wand} Doses marked <span class="pill sm">est</span> were estimated during onboarding.</span>
                    <button type="button" class="btn small" data-action="clear-estimated">Remove estimated</button>
                </div>` : ''}
                ${pg.total === 0 ? `<div class="card empty"><div class="em-title">No doses yet</div></div>`
                    : daysHtml(pg.rows, { set, medById, showLoc: !!set.shotLocationTrackingEnabled })}
                ${pagerHtml(pg)}`;
        } else if (tab === 'pains' && window.Pain) {
            const P = window.Pain;
            const pg = paginate(pains);
            const label = (o, id) => { const x = o.find(k => k.id === id); return x ? x.label : id; };
            body = `<div class="card table-card"><div class="tbl-scroll"><table class="tbl">
                <thead><tr><th>Date</th><th>Time</th><th>Where</th><th>Pain</th><th>Detail</th><th><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                ${pg.total === 0 ? `<tr><td colspan="6"><div class="empty"><div class="em-title">No pain logged yet</div></div></td></tr>` : ''}
                ${pg.rows.map(x => {
                    const checkin = x.kind === 'checkin';
                    const where = checkin ? '<span class="dim">Daily check-in</span>'
                        : (x.areas && x.areas.length ? escapeHtml(x.areas.map(P.areaLabel).join(', ')) : '<span class="dim">—</span>');
                    const band = !checkin && x.scale === 'dvprs' ? P.dvprsBand(x.score) : null;
                    const score = checkin
                        ? escapeHtml(P.DVPRS_SUPPLEMENTAL.map(q => q.key + ' ' + x[q.key]).join(' · '))
                        : `<span class="pain-score ${band ? 'band-' + band : ''}">${escapeHtml(String(x.score))}/10</span>${x.scale === 'dvprs'
                            ? ' <span class="dim-sm">' + escapeHtml(P.SCALES.dvprs.levels[x.score] || '') + '</span>'
                            : x.words ? ' <span class="dim-sm">' + escapeHtml(x.words) + '</span>' : ''}`;
                    const detail = checkin ? '' : [x.type ? label(P.KINDS, x.type) : '', (x.context || []).map(c => label(P.CONTEXTS, c)).join(', '),
                        x.coping ? label(P.COPING, x.coping) : '', x.note || ''].filter(Boolean).map(escapeHtml).join(' · ');
                    return `<tr>
                        <td>${D.fmtDate(x.timestamp, set)}</td>
                        <td>${D.fmtTimeStr(x.time, set)}</td>
                        <td>${where}</td>
                        <td>${score}</td>
                        <td>${detail || '<span class="dim">—</span>'}</td>
                        <td><div class="tbl-actions">
                            <button data-action="edit-pain" data-id="${escapeHtml(x.id)}" title="Edit" aria-label="Edit this pain entry">${Icons.edit}</button>
                            <button data-action="delete-pain" data-id="${escapeHtml(x.id)}" title="Delete" aria-label="Delete this pain entry">${Icons.trash}</button>
                        </div></td>
                    </tr>`;
                }).join('')}
                </tbody>
            </table></div>${pagerHtml(pg)}</div>`;
        } else if (tab === 'weights') {
            const pg = paginate(weights);
            const dd = V.derive();
            const ranges = [['w', '7d'], ['14', '14d'], ['m', '1M'], ['3m', '3M'], ['6m', '6M'], ['y', '1Y'], ['all', 'All']];
            body = `<div class="card hist-chart-card">
                <div class="card-head">
                    <div class="card-title">Weight</div>
                    <button type="button" class="btn small ghost" data-action="log-weight">${Icons.plus} Log weight</button>
                </div>
                ${weights.length ? `<div class="range-tabs weight-ranges">${ranges.map(([k, l]) =>
                    `<button type="button" class="${set.weightRange === k ? 'active' : ''}" data-action="weight-range" data-range="${k}">${l}</button>`).join('')}</div>
                <div class="chart-wrap tall" id="histWeightChart"></div>` : ''}
            </div>
            <div class="card table-card"><div class="tbl-scroll"><table class="tbl">
                <thead><tr><th>Date</th><th>Time</th><th>Weight</th><th>Δ prev</th><th><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                ${pg.total === 0 ? `<tr><td colspan="5"><div class="empty"><div class="em-title">No weights yet</div></div></td></tr>` : ''}
                ${pg.rows.map((x, i) => {
                    const next = weights[pg.start + i + 1];
                    const delta = next ? x.kg - next.kg : null;
                    const dir = delta != null ? dd.changeDir(delta) : 0;
                    return `<tr>
                        <td>${D.fmtDate(x.timestamp, set)}</td>
                        <td>${D.fmtTimeStr(x.time, set)}</td>
                        <td>${D.fmtWeight(x.kg, set.weightUnit, true)}</td>
                        <td>${delta != null && Math.abs(delta) > 0.04
                            ? `<span class="${dir > 0 ? 'txt-success' : dir < 0 ? 'txt-danger' : 'dim'}">${delta < 0 ? '−' : '+'}${D.fmtWeight(Math.abs(delta), set.weightUnit, true)}</span>`
                            : '<span class="dim">—</span>'}</td>
                        <td><div class="tbl-actions">
                            <button data-action="edit-weight" data-id="${escapeHtml(x.id)}" title="Edit" aria-label="Edit this weight">${Icons.edit}</button>
                            <button data-action="delete-weight" data-id="${escapeHtml(x.id)}" title="Delete" aria-label="Delete this weight">${Icons.trash}</button>
                        </div></td>
                    </tr>`;
                }).join('')}
                </tbody>
            </table></div>${pagerHtml(pg)}</div>`;
        } else {
            const pg = paginate(allPens);
            const one = only ? medById[only] : null;
            body = `${filterHtml()}<div class="card table-card"><div class="tbl-scroll"><table class="tbl">
                <thead><tr>${!one ? '<th>Med</th>' : ''}<th>Dose</th><th>Status</th><th>Opened</th><th>Used</th><th>Note</th><th><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                ${pg.total === 0 ? `<tr><td colspan="7"><div class="empty"><div class="em-title">No ${one ? D.containerPlural(one, 2) : 'supply'} yet</div><div class="em-sub">Add to supply from a medication's page, or import a backup</div></div></td></tr>` : ''}
                ${pg.rows.map(p => {
                    const pm = medById[p.medId];
                    const status = p.exhaustedDate ? 'done' : (p.openedDate ? 'in use' : 'unopened');
                    const cells = Math.min(20, Math.ceil(p.capacity));
                    return `<tr>
                        ${!one ? medCell(p) : ''}
                        <td>${p.dose}${pm ? escapeHtml(pm.unit) : 'mg'}</td>
                        <td><span class="pill sm ${status === 'in use' ? 'accent' : status === 'done' ? 'warn' : ''}"><span class="pill-dot"></span>${status}</span></td>
                        <td>${p.openedDate ? D.fmtDate(p.openedDate, set) : (p.acquiredDate ? `<span class="dim-sm">got ${D.fmtDateShort(p.acquiredDate)}</span>` : '<span class="dim">—</span>')}</td>
                        <td><span class="used-cells">${(Math.round(p.used * 10) / 10)}/${p.capacity}
                            <span class="pr-cells">${Array.from({ length: cells }).map((_, i) => `<span class="pr-cell ${i < Math.floor(p.used + 0.001) ? 'used' : ''}"></span>`).join('')}</span>
                        </span></td>
                        <td class="dim-sm">${escapeHtml(p.note || '—')}</td>
                        <td><div class="tbl-actions">
                            <button data-action="edit-container" data-id="${escapeHtml(p.id)}" title="Edit" aria-label="Edit this supply item">${Icons.edit}</button>
                            <button data-action="delete-container" data-id="${escapeHtml(p.id)}" title="Delete" aria-label="Delete this supply item">${Icons.trash}</button>
                        </div></td>
                    </tr>`;
                }).join('')}
                </tbody>
            </table></div>${pagerHtml(pg)}</div>`;
        }

        const TAB = {
            shots: ['Doses', doseLog.length], weights: ['Weight', weights.length],
            pains: ['Pain', pains.length], pens: ['Supply', allPens.length],
        };
        main.innerHTML = `<div class="mp-page hist-page" data-history-page>
            <div class="mp-head">
                <div class="mp-head-text"><h1 class="mp-title" id="historyTitle" tabindex="-1">History</h1></div>
                ${set.medsTrackingEnabled !== false ? `<button type="button" class="icon-btn cal-link hist-cal" data-action="goto-calendar" aria-label="Open the calendar" title="Calendar">${Icons.calendar}</button>` : ''}
            </div>
            ${tabs.length > 1 ? `<div class="hist-tabs" role="tablist" aria-label="What to show">
                ${tabs.map(k => `<button type="button" role="tab" class="hist-tab${k === tab ? ' active' : ''}" id="histTab-${k}" aria-selected="${k === tab}"
                    aria-controls="histPanel" tabindex="${k === tab ? '0' : '-1'}" data-action="history-tab" data-tab="${k}">${TAB[k][0]}<span class="hist-count">${TAB[k][1]}</span></button>`).join('')}
            </div>` : ''}
            <div class="hist-panel" id="histPanel" role="tabpanel" aria-labelledby="histTab-${tab}" data-history-panel="${tab}">${body}</div>
        </div>`;

        const wc = main.querySelector('#histWeightChart');
        if (wc) {
            const d = V.derive();
            window.Charts.weight(wc, { weights: d.weights, unit: set.weightUnit, range: set.weightRange, goalKg: d.goalKg, settings: set });
        }
    }

    // the filter: every med, or one (doses and supply)
    document.addEventListener('change', e => {
        const sel = /** @type {HTMLSelectElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-history-med]'));
        if (!sel) return;
        local().historyMedId = sel.value;
        local().historyPage = 0;
        window.App.render();
    });
    // the tabs: arrow keys move between them, as tabs do
    document.addEventListener('keydown', e => {
        const t = /** @type {HTMLElement} */ (e.target);
        if (!t || !t.matches || !t.matches('.hist-tab')) return;
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) < 0) return;
        const all = /** @type {HTMLElement[]} */ (Array.from(document.querySelectorAll('.hist-tab')));
        const i = all.indexOf(t);
        const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1
            : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
        e.preventDefault();
        all[j].click();
        const now = document.getElementById(all[j].id);
        if (now) now.focus();
    });

    window.HistoryPage = { render, daysHtml, rowHtml, dayHeading, tabsOn };
})();
