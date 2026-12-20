// ================================================
// med-page.js — one medication's own page, opened from its row on Meds. In order:
// When (the time of day, already showing), Dose (its strengths), Supply (what is left,
// Add supply, the packs), then folded rows: Name and look, Pharmacology, In your
// system, Dose history. Stop taking and Move to trash are in the ⋯ menu. Back (the
// arrow, Escape, or the phone's Back key) returns to where it was opened from.
//
// Every field the Edit dialog has is on this page, and both read them through
// MedForm.wire (modals-med.js), so the rules are the same. The fields save together
// with one Save button, as the dialog does: one change to the medication, one sync
// operation, one reschedule of its reminders. The form works on its own copy of the
// medication; Save writes only the fields the person changed, over the medication as
// it is then, so a change made meanwhile (a sync, Add supply, a built-in update) is
// kept. While there are unsaved changes the fields are kept across redraws, and
// leaving asks first; with none, the fields are drawn again from the medication.
// Supply and the rest act at once, through the actions they always used.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml, confirmModal, toast } = window.UI;
    const S = () => window.Store;
    const M = () => window.Modals;
    const F = () => window.MedForm;
    const V = () => window.Views;

    const MORE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>';
    const CHEV = '<span class="mp-fold-chev" aria-hidden="true">›</span>';

    /** The form being edited: its fields, kept while they hold unsaved changes. */
    let form = null; // { medId, el, ctl, snap, initial }
    /** Which folded rows are open, per medication, across redraws. */
    const openFolds = {};
    /** What had focus when the page opened (a row on Meds), to go back to. */
    let opener = null;

    const med = () => {
        const id = window.App && window.App.medId;
        return id ? S().state.meds.find(m => m.id === id) || null : null;
    };
    /**
     * What the fields hold: every value and tick, and which chips are picked. A
     * strength still being typed into the "+ strength" box is not a change yet, and
     * an empty per-dose half-life box is the same as no box.
     */
    function fieldsNow(el) {
        const out = [];
        el.querySelectorAll('input, select, textarea').forEach(f => {
            const i = /** @type {HTMLInputElement} */ (f);
            if (i.id === 'mpNewDose' || i.closest('[data-mp-live]')) return;
            if (i.dataset.dosehl != null) { if (i.value !== '') out.push('hl' + i.dataset.dosehl + '=' + i.value); return; }
            out.push(i.type === 'checkbox' || i.type === 'radio' ? (i.checked ? '1' : '0') : i.value);
        });
        el.querySelectorAll('.chip.active, [aria-pressed="true"]').forEach(c => {
            if (!c.closest('[data-mp-live]')) out.push('chip:' + JSON.stringify(/** @type {HTMLElement} */ (c).dataset));
        });
        return JSON.stringify(out);
    }
    /** Unsaved changes: a field differs from what it held when the page was drawn. */
    const dirty = () => !!(form && form.el && fieldsNow(form.el) !== form.snap);

    // ------------------------------------------------ the parts that follow the store
    /** The level now and what comes next: the facts for the "In your system" row. */
    function factsHtml(m) {
        const st = S().state, set = st.settings;
        const medDoses = S().medDoses(m.id);
        const medContainers = S().medContainers(m.id);
        const lvl = D.medLevelAt(medDoses, m, Date.now());
        const lvlHtml = lvl == null ? '<span class="dim">no half-life</span>' : lvl.toFixed(lvl >= 100 ? 0 : 2) + ' ' + escapeHtml(m.unit);
        const cell = (k, v) => `<div><div class="k">${k}</div><div>${v}</div></div>`;
        // A stopped med has no next dose and no future peak: what is still true is how
        // much is in the system and when the last dose was.
        if (m.stoppedAt) {
            const last = medDoses[0];
            return `<div class="mc-facts mc-live">
                ${cell('In system now', `<span class="txt-accent">${lvlHtml}</span>`)}
                ${cell('Last dose', last ? `${D.fmtDate(last.timestamp, set)} · ${escapeHtml(D.fmtDoseCount(m, last.dose, medContainers))}` : '—')}
                ${cell('Stopped', escapeHtml(D.fmtDate(m.stoppedAt, set)))}
                ${cell('Next dose', '<span class="dim">not taking</span>')}
            </div>`;
        }
        // As needed: how often it is actually being reached for (counted off the
        // timestamp, never the local date string, which shifts across time zones).
        if (D.isPRN(m)) {
            const last = medDoses[0];
            const since = n => medDoses.filter(x => x.timestamp >= Date.now() - n * 86400000).length;
            const d7 = since(7), d30 = since(30);
            const times = n => n === 0 ? '<span class="dim">none</span>' : `${n} dose${n === 1 ? '' : 's'}`;
            return `<div class="mc-facts mc-live">
                ${cell('In system now', `<span class="txt-accent">${lvlHtml}</span>`)}
                ${cell('Last taken', last ? `${window.UI.whenAgo(last.timestamp)} · ${escapeHtml(D.fmtDoseCount(m, last.dose, medContainers))}` : '<span class="dim">never</span>')}
                ${cell('Last 7 days', times(d7))}
                ${cell('Last 30 days', times(d30))}
            </div>`;
        }
        const nd = D.predictNextDose(m, D.withSkips(medDoses, st.skips, m.id), set);
        const ext = medDoses.length ? D.levelExtremes(medDoses, m, nd ? new Date(nd.date).getTime() : null) : null;
        const at = ts => V().atText(ts, set);
        return `<div class="mc-facts mc-live">
            ${cell('In system now', `<span class="txt-accent">${lvlHtml}</span>`)}
            ${cell('Next dose', nd ? `${D.fmtTimeStr(nd.time, set)} ${D.dayLabel(nd.date).toLowerCase()} · ${escapeHtml(D.fmtDoseCount(m, nd.dose, medContainers))}` : '—')}
            ${cell('Est. peak', ext ? `${D.fmtAmount(ext.peak.v)} ${escapeHtml(m.unit)} @ ${at(ext.peak.ts)}` : '—')}
            ${cell('Est. low', ext ? `${D.fmtAmount(ext.low.v)} ${escapeHtml(m.unit)} @ ${at(ext.low.ts)}` : '—')}
        </div>`;
    }

    /** As needed: "Can take another" (when a limit says so) and its reminder. */
    function prnHtml(m) {
        if (!D.isPRN(m) || m.stoppedAt) return '';
        const st = S().state, set = st.settings;
        const allowed = D.nextAllowedDose(m, S().medDoses(m.id), st.meds.concat(st.trashedMeds || []), st.shots);
        const when = !D.hasDoseTiming(m) ? '<span class="dim">no published limit</span>'
            : allowed ? `<span class="txt-warn">${D.fmtTime(allowed.at, set)}${D.fmtDateShort(allowed.at) !== D.fmtDateShort(Date.now()) ? ' ' + D.fmtDateShort(allowed.at) : ''}</span>
                <span class="dim-sm">(${allowed.reason === 'gap' ? 'minimum gap' : 'daily ' + escapeHtml(((allowed.substance || {}).name || '').toLowerCase()) + ' limit'})</span>`
            : '<span class="txt-success">now</span>';
        return `<div class="mp-prn" data-mp-prn>
            <div class="mp-prn-line"><span class="k">Can take another</span> ${when}</div>
            ${allowed ? `<button type="button" class="prn-remind${m.remindAt > Date.now() ? ' is-set' : ''}" data-action="remind-allowed" data-id="${escapeHtml(m.id)}">
                ${m.remindAt > Date.now() ? `${Icons.check} Reminder set for ${D.fmtTime(m.remindAt, set)}, press to cancel` : `Remind me at ${D.fmtTime(allowed.at, set)}`}
            </button>` : ''}
        </div>`;
    }

    /** On a pain medicine: per area, how it has gone, and a verdict only with enough pairs. */
    function painHelpHtml(m) {
        const P = window.Pain, s = S().state;
        if (!P || !s.settings.painTrackingEnabled || !P.isPainMed(m)) return '';
        const rows = P.helpSummary(s, m.id);
        if (!rows.length) return `<div class="mc-help dim-sm">Log a pain before taking it and you will be asked how it is
            once ${escapeHtml(m.name)} should be working. After ${P.MIN_PAIRS} of those, this says whether it helps.</div>`;
        return `<div class="mc-help"><div class="k">Did it help?</div>${rows.map(r => {
            const verdict = r.change === 'better' ? '<span class="txt-success">usually helps</span>'
                : r.change === 'worse' ? '<span class="txt-danger">usually worse after</span>'
                : r.change === 'same' ? '<span class="dim">no real change</span>'
                : `<span class="dim">${r.n} of ${P.MIN_PAIRS} needed</span>`;
            return `<div class="mh-row"><span>${escapeHtml(P.areaLabel(r.area))}</span>
                <span>${r.before} → ${r.after}</span><span>${verdict}</span></div>`;
        }).join('')}<div class="dim-sm">Averages of your before and after scores. About 2 points or 30% is a change people notice (Farrar et al. 2001).</div></div>`;
    }

    /** Built-in data that changed since the med was added: an offer, for the fields the person owns. */
    function reconHtml(m) {
        const ask = D.presetDiff(m).ask;
        if (!ask.length) return '';
        return `<button type="button" class="recon-prompt" data-action="reconcile-med" data-id="${escapeHtml(m.id)}">
            <span class="rp-dot"></span>
            <span>Built-in data for ${escapeHtml(m.name)} has changed
                <span class="dim-sm">— ${ask.length} value${ask.length === 1 ? '' : 's'}
                differ${ask.length === 1 ? 's' : ''} from yours</span></span>
            <span class="dim-sm">review</span>
        </button>`;
    }

    /**
     * What one dose delivers, per substance: shown with the label amount beside it,
     * because the two are different numbers and both are true (5 mg on the box is
     * 3.67 mg of dexamfetamine in you). Everywhere else stays in label units.
     */
    function deliversHtml(m) {
        // the dose actually taken (the newest logged, else the one set for next time,
        // else the smallest listed)
        const lastDose = (S().medDoses(m.id)[0] || {}).dose;
        const example = lastDose > 0 ? lastDose : m.preferredNextDose > 0 ? m.preferredNextDose : (m.doses && m.doses.length ? m.doses : [null])[0];
        // the same table of mass units the dose arithmetic uses (every spelling of mcg)
        const unitMg = D.mgPerMassUnit(m.unit);
        const inOwnUnit = mg => unitMg != null
            ? D.fmtDoseUnit(Math.round(mg / unitMg * 1000) / 1000, m.unit)
            : D.fmtAmount(mg) + ' mg';
        const rows = example == null ? [] : D.doseBaseMg(m, example);
        if (!rows.length) return '';
        return `<div class="mc-substances">
            <div class="k">Delivers</div>
            ${rows.map(r => `<button type="button" class="sub-chip" data-action="substance-info"
                data-sub="${escapeHtml(r.substance.id)}" data-id="${escapeHtml(m.id)}"
                title="What this is, and where the numbers come from">
                <span class="sub-name">${escapeHtml(r.substance.name)}</span>
                <span class="dim-sm">${(() => {
                    // A countable unit: the strength per tablet. A mass unit: the amount
                    // already is the mass, so "per 1 mg" would be circular.
                    const perUnit = D.fmtAmount(r.labelMg / example) + ' mg';
                    const base = D.fmtAmount(r.baseMg / example) + ' mg base';
                    if (D.isCountableUnit(m.unit)) {
                        return escapeHtml(perUnit + ' per ' + D.fmtDoseUnit(1, m.unit) + (r.saltFactor === 1 ? '' : ' · ' + base));
                    }
                    return escapeHtml(r.saltFactor === 1 ? inOwnUnit(r.labelMg) : D.fmtAmount(r.baseMg) + ' mg base per ' + inOwnUnit(r.labelMg));
                })()}</span>
                ${r.substance.verified ? '' : '<span class="pill warn sm">unsourced</span>'}
            </button>`).join('')}
        </div>`;
    }

    /** "18 tablets · about 18 days"; a med with no supply records says so. */
    function supplyFigsHtml(m) {
        const r = window.HomeCards.runway(m);
        if (!r) return '<span class="dim">Nothing in supply yet</span>';
        const word = m.type === 'pill' ? 'tablet' : 'dose';
        const cls = r.left === 0 ? 'txt-danger' : r.low ? 'txt-warn' : '';
        const days = r.days != null ? ` · about ${r.days < 1 ? 'less than a day' : `${Math.round(r.days)} day${Math.round(r.days) === 1 ? '' : 's'}`}` : '';
        return `<strong class="${cls}">${r.left} ${word}${r.left === 1 ? '' : 's'}</strong>${days}`;
    }

    /** The packs: grouped by strength, spent ones folded away, each with edit and delete. */
    function packsHtml(m) {
        const L = V().local;
        const medContainers = S().medContainers(m.id);
        const orphans = S().medDoses(m.id).filter(x => !x.penId).length;
        const cnPl = D.containerPlural(m, 2);
        const rowHtml = p => `
            <div class="container-row">
                <span class="pr-dose">${p.dose}${escapeHtml(m.unit)}</span>
                <span>
                    <span class="pr-used-txt">${Math.round(p.used * 10) / 10}/${p.capacity}</span>
                    <span class="pr-cells">${Array.from({ length: Math.min(20, Math.ceil(p.capacity)) }).map((_, i) => `<span class="pr-cell ${i < Math.floor(p.used + 0.001) ? 'used' : ''}"></span>`).join('')}</span>
                    ${p.note ? `<span class="pr-note">${escapeHtml(p.note)}</span>` : ''}
                </span>
                <span class="pr-status ${p.exhaustedDate ? 'exhausted' : (p.openedDate ? 'open' : '')}">${p.exhaustedDate ? 'done' : (p.openedDate ? 'in use' : 'unopened')}</span>
                <span class="pr-date">${p.openedDate ? D.fmtDateShort(p.openedDate) : (p.acquiredDate ? 'got ' + D.fmtDateShort(p.acquiredDate) : '—')}</span>
                <span class="pr-actions">
                    <button type="button" class="icon-btn xs" data-action="edit-container" data-id="${escapeHtml(p.id)}" title="Edit" aria-label="Edit this ${escapeHtml(D.containerName(m))}">${Icons.edit}</button>
                    <button type="button" class="icon-btn xs" data-action="delete-container" data-id="${escapeHtml(p.id)}" title="Delete" aria-label="Delete this ${escapeHtml(D.containerName(m))}">${Icons.trash}</button>
                </span>
            </div>`;
        const active = medContainers.filter(p => !p.exhaustedDate)
            .sort((a, b) => (a.dose - b.dose) || ((a.openedDate ? 0 : 1) - (b.openedDate ? 0 : 1)));
        const spent = medContainers.filter(p => p.exhaustedDate)
            .sort((a, b) => +new Date(b.exhaustedDate) - +new Date(a.exhaustedDate));
        const groupHtml = (key, label, sub, list, defaultOpen) => {
            const open = L.penGroups[key] != null ? L.penGroups[key] : defaultOpen;
            return `<div class="container-group">
                <button type="button" class="container-group-head" data-action="toggle-container-group" data-key="${escapeHtml(key)}" data-open="${defaultOpen}" aria-expanded="${open}">
                    <span class="pg-chev ${open ? 'open' : ''}">${Icons.chevR}</span>
                    <span class="pg-label">${label}</span>
                    <span class="pg-sub">${sub}</span>
                </button>
                ${open ? list.map(rowHtml).join('') : ''}
            </div>`;
        };
        const doseGroups = [...new Set(active.map(p => p.dose))].sort((a, b) => a - b).map(dose => {
            const list = active.filter(p => p.dose === dose);
            const left = Math.round(list.reduce((a, p) => a + Math.max(0, p.capacity - p.used), 0) * 10) / 10;
            return groupHtml(`${m.id}:${dose}`, `${dose}${escapeHtml(m.unit)}`,
                `${list.length} ${D.containerPlural(m, list.length)} · ${left} dose${left === 1 ? '' : 's'} left`, list, true);
        }).join('');
        const spentHtml = spent.length
            ? groupHtml(`${m.id}:spent`, 'Spent', `${spent.length} ${D.containerPlural(m, spent.length)} used up`, spent, false) : '';
        return `<div class="mc-containers">
            ${medContainers.length === 0 ? `<div class="empty pad-sm"><div class="em-sub">No ${escapeHtml(cnPl)} yet${orphans ? ` — use <strong>From history</strong> to build ${escapeHtml(cnPl)} from your ${orphans} logged dose${orphans === 1 ? '' : 's'}` : ''}</div></div>`
                : `<div class="container-list">${doseGroups}${spentHtml}</div>`}
            <div class="btn-cluster mp-pack-acts">
                ${orphans > 0 ? `<button type="button" class="btn small" data-action="infer-containers" data-id="${escapeHtml(m.id)}" title="Rebuild supply from dose history">${Icons.refresh} From history</button>` : ''}
                ${medContainers.length ? `<button type="button" class="btn small ghost danger-text" data-action="clear-containers" data-id="${escapeHtml(m.id)}" title="Wipe this med's supply records and start over; doses stay logged">Clear supply</button>` : ''}
            </div>
        </div>`;
    }

    /** This med's latest doses and skips, by day, with everything History offers on them. */
    function historyHtml(m) {
        const st = S().state, set = st.settings;
        const doses = S().medDoses(m.id);
        const skips = (st.skips || []).filter(k => k.medId === m.id).map(k => Object.assign({}, k, { skipped: true }));
        const rows = doses.concat(skips).sort((a, b) => b.timestamp - a.timestamp).slice(0, 10);
        const medById = { [m.id]: m };
        const missed = m.stoppedAt ? 0 : D.missedDoses(m, D.withSkips(doses, st.skips, m.id), { days: 7, settings: set }).length;
        return `${rows.length ? window.HistoryPage.daysHtml(rows, { set, medById, showLoc: !!set.shotLocationTrackingEnabled })
                : '<div class="empty pad-sm"><div class="em-sub">No doses logged yet</div></div>'}
            <div class="btn-cluster mp-hist-acts">
                ${doses.length + skips.length > rows.length ? `<button type="button" class="btn small" data-mp-history="${escapeHtml(m.id)}">All ${doses.length} in History ${Icons.chevR}</button>` : ''}
                ${missed ? `<button type="button" class="btn small" data-action="catch-up" data-id="${escapeHtml(m.id)}" title="Scheduled doses with nothing logged against them">Catch up · ${missed}</button>` : ''}
                <button type="button" class="btn small ghost" data-action="backfill-med" data-id="${escapeHtml(m.id)}" title="Estimate past doses">${Icons.wand} Add past doses</button>
            </div>`;
    }

    /** Every part of the page that follows the store, by name (`data-mp-live`). */
    function liveParts(m) {
        const doses = S().medDoses(m.id);
        const lvl = D.medLevelAt(doses, m, Date.now());
        return {
            prn: prnHtml(m),
            recon: reconHtml(m),
            supplyFigs: m.stoppedAt ? '' : supplyFigsHtml(m),
            packs: m.stoppedAt ? '' : packsHtml(m),
            packsCount: (() => { const n = S().medContainers(m.id).filter(p => !p.exhaustedDate).length; return `${n} in use or unopened`; })(),
            delivers: deliversHtml(m),
            now: factsHtml(m) + painHelpHtml(m),
            nowRight: lvl == null ? 'no half-life' : `${D.fmtAmount(lvl)} ${escapeHtml(m.unit)} now`,
            history: historyHtml(m),
            historyRight: `${doses.length} dose${doses.length === 1 ? '' : 's'}`,
        };
    }

    /** Put the store's current values into the live parts (the form's fields stay as they are). */
    function refreshLive(root, m) {
        const parts = liveParts(m);
        root.querySelectorAll('[data-mp-live]').forEach(el => {
            const k = /** @type {HTMLElement} */ (el).dataset.mpLive;
            if (k in parts && el.innerHTML !== parts[k]) el.innerHTML = parts[k];
        });
        const sup = /** @type {HTMLElement|null} */ (root.querySelector('[data-mp-sec="supply"]'));
        if (sup) sup.hidden = !!m.stoppedAt;
    }

    // ------------------------------------------------ the page
    const fold = (m, key, title, right, body, extraCls) => {
        const k = m.id + ':' + key;
        const open = openFolds[k] != null ? openFolds[k] : false;
        return `<details class="mp-fold${extraCls ? ' ' + extraCls : ''}" data-mp-fold="${key}"${open ? ' open' : ''}>
            <summary><span class="mp-fold-title">${escapeHtml(title)}</span><span class="mp-fold-right"${typeof right === 'object' ? ` data-mp-live="${right.live}"` : ''}>${typeof right === 'object' ? '' : right}</span>${CHEV}</summary>
            <div class="mp-fold-body">${body}</div>
        </details>`;
    };

    /** The strengths as chips (the dialog's comma list, here one chip each), the usual one marked. */
    function doseChipsHtml(doses, unit, usual) {
        return doses.map(x => `<span class="mp-dose${x === usual ? ' is-usual' : ''}">
                <span class="mp-dose-amt">${escapeHtml(D.fmtAmount(x))} ${escapeHtml(unit)}</span>${x === usual ? '<span class="mp-usual">usual</span>' : ''}
                <button type="button" class="mp-dose-x" data-mp-dose-rm="${x}" aria-label="Remove ${escapeHtml(D.fmtAmount(x) + ' ' + unit)}">×</button>
            </span>`).join('')
            + `<button type="button" class="chip mp-dose-new" data-mp-dose-new aria-expanded="false" aria-controls="mpAddDose">+ strength</button>`;
    }

    /** The page body: the form's sections and the live parts among them. */
    function bodyHtml(m) {
        const MF = F(), set = S().state.settings;
        const usualDose = M().usualDose(m, M().slotOf(m));
        const often = D.isPRN(m) ? 'As needed' : (() => {
            const w = window.MedsPage.everyWords(Object.assign({}, m, { schedulePeriod: null, scheduleTimes: [], scheduleTime: 'auto' }), set);
            return w.charAt(0).toUpperCase() + w.slice(1);
        })();
        const typeName = m.type || 'injection';
        const hl = m.halfLife > 0 ? `half-life ${D.fmtDur(m.halfLife)}` : 'no half-life';
        return `<div class="mp-form" data-mp-form data-med-id="${escapeHtml(m.id)}">
            <section class="card mp-card" data-mp-sec="when" aria-labelledby="mpWhenH">
                <div class="mp-card-head"><h2 class="mp-sec-title" id="mpWhenH">When</h2>
                    <span class="mp-card-meta">${escapeHtml(window.MedsPage.everyWords(m, set).replace(/^./, c => c.toUpperCase()))}</span></div>
                <p class="mp-prn-note">Taken only when needed: no schedule, no reminders. To give it one, untick "Take only when needed" under How often.</p>
                <div data-mp-live="prn"></div>
                ${MF.todFieldHtml(m, true)}
                ${MF.timesFieldHtml(m)}
                ${fold(m, 'often', 'How often', escapeHtml(often), MF.freqRowHtml(m) + MF.prnFieldHtml(m) + MF.daysFieldHtml(m), 'mp-often')}
            </section>
            <section class="card mp-card" data-mp-sec="dose" aria-labelledby="mpDoseH">
                <div class="mp-card-head"><h2 class="mp-sec-title" id="mpDoseH">Dose</h2><span class="mp-card-meta">usual is marked</span></div>
                <input type="hidden" id="cmDoses" value="${escapeHtml(m.doses.join(', '))}">
                <div class="mp-doses" data-mp-doses data-usual="${usualDose != null ? usualDose : ''}" role="group" aria-labelledby="mpDoseH">${doseChipsHtml(m.doses, m.unit, usualDose)}</div>
                <div class="mp-add-dose" id="mpAddDose" hidden>
                    <input type="number" min="0" step="any" id="mpNewDose" aria-label="New strength" placeholder="e.g. 50">
                    <button type="button" class="btn small" data-mp-dose-add>Add</button>
                </div>
                <p class="mp-dose-empty txt-warn" data-mp-dose-empty hidden>Add at least one strength to save.</p>
                <div class="mp-unit"><label for="cmUnit">Unit</label>${MF.unitSelectHtml(m)}</div>
            </section>
            <section class="card mp-card" data-mp-sec="supply" aria-labelledby="mpSupplyH"${m.stoppedAt ? ' hidden' : ''}>
                <div class="mp-supply-top">
                    <div class="mp-supply-text"><h2 class="mp-sec-title" id="mpSupplyH">Supply</h2>
                        <div class="mp-supply-figs" data-mp-live="supplyFigs"></div></div>
                    <button type="button" class="btn small" data-action="add-containers-for" data-id="${escapeHtml(m.id)}">${Icons.plus} Add supply</button>
                </div>
                ${fold(m, 'packs', 'Packs', { live: 'packsCount' }, '<div data-mp-live="packs"></div>', 'mp-packs')}
            </section>
            <div data-mp-live="recon"></div>
            <div class="card mp-folds">
                ${fold(m, 'look', 'Name and look', `<span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}" aria-hidden="true"></span>${escapeHtml(typeName)}`,
                    MF.nameRowHtml(m) + MF.typeFieldHtml(m) + MF.lookRowHtml(m))}
                ${fold(m, 'pharma', 'Pharmacology', escapeHtml(hl), '<div data-mp-live="delivers"></div>' + MF.pharmaFieldsHtml(m))}
                ${fold(m, 'now', 'In your system', { live: 'nowRight' }, '<div data-mp-live="now"></div>')}
                ${fold(m, 'history', 'Dose history', { live: 'historyRight' }, '<div data-mp-live="history"></div>')}
            </div>
        </div>`;
    }

    function headHtml(m) {
        const st = S().state, set = st.settings;
        const doses = S().medDoses(m.id);
        const first = doses[doses.length - 1];
        const sinceTxt = first ? new Date(first.timestamp).toLocaleDateString('en', { month: 'short', year: 'numeric' }) : '';
        const sub = [m.type || 'injection', m.stoppedAt ? `stopped ${D.fmtDate(m.stoppedAt, set)}` : sinceTxt ? `taking since ${sinceTxt}` : '']
            .filter(Boolean).join(' · ');
        const from = { meds: 'Meds', dashboard: 'Home', history: 'History', calendar: 'Calendar', log: 'Log', labs: 'Blood tests' }[backTarget()] || 'Meds';
        const id = escapeHtml(m.id);
        return `<div class="mp-head mp-med-head">
            <button type="button" class="icon-btn log-back" data-mp-back aria-label="Back to ${escapeHtml(from)}" title="Back to ${escapeHtml(from)}">${Icons.chevL}</button>
            <span class="ml-dot mp-head-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}" aria-hidden="true"></span>
            <div class="mp-head-text">
                <h1 class="mp-title" id="mpTitle" tabindex="-1">${escapeHtml(m.name)}</h1>
                <div class="mp-sub">${escapeHtml(sub)}</div>
            </div>
            <div class="mp-more-wrap">
                <button type="button" class="icon-btn mp-more" data-mp-more aria-expanded="false" aria-controls="mpMenu" aria-label="More for ${escapeHtml(m.name)}" title="Stop taking, move to trash">${MORE}</button>
                <div class="mp-menu" id="mpMenu" hidden>
                    ${m.stoppedAt
                        ? `<button type="button" class="mp-menu-item" data-action="resume-med" data-id="${id}">${Icons.refresh} Start again</button>`
                        : `<button type="button" class="mp-menu-item" data-action="stop-med" data-id="${id}">Stop taking</button>`}
                    ${m.stoppedAt ? `<button type="button" class="mp-menu-item" data-action="log-entry-for" data-id="${id}">${Icons.plus} Log a dose</button>` : ''}
                    ${window.MED_ENVIRONMENT === 'wip' ? `<button type="button" class="mp-menu-item" data-action="dev-clear-med" data-id="${id}" title="Test helper on the test site only: wipes this med's doses and supply">Clear data (test site)</button>` : ''}
                    <button type="button" class="mp-menu-item danger-text" data-action="trash-med" data-id="${id}">${Icons.trash} Move to trash</button>
                </div>
            </div>
        </div>
        ${m.stoppedAt ? '' : `<div class="mp-actions">
            <button type="button" class="btn primary mp-log" data-action="log-entry-for" data-id="${id}">${Icons.plus} Log a dose</button>
        </div>`}`;
    }

    function saveBarHtml() {
        const d = dirty();
        return `<div class="mp-savebar${d ? ' is-dirty' : ''}" data-mp-savebar>
            ${d ? '<button type="button" class="btn ghost" data-mp-discard>Discard</button>' : ''}
            <button type="button" class="btn primary mp-save" data-mp-save aria-disabled="${!d}">${Icons.check} ${d ? 'Save changes' : 'Saved'}</button>
        </div>`;
    }

    /** Draw the page into `main`. Called by App.render, inside UI.keepFocus. */
    function render(main) {
        const m = med();
        if (!m) { main.innerHTML = ''; return; }
        // Unsaved changes stay: the same fields are put back, and only the parts that
        // follow the store are redrawn around them.
        const keep = form && form.medId === m.id && dirty() ? form.el : null;
        main.innerHTML = `<div class="mp-page mp-med" data-med-page data-med-id="${escapeHtml(m.id)}">
            ${headHtml(m)}
            <div data-mp-body-slot></div>
            <div data-mp-bar-slot></div>
        </div>`;
        const slot = main.querySelector('[data-mp-body-slot]');
        if (keep) slot.replaceWith(keep);
        else {
            slot.outerHTML = bodyHtml(m);
            mountForm(/** @type {HTMLElement} */ (main.querySelector('[data-mp-form]')), m);
        }
        refreshLive(main, m);
        main.querySelector('[data-mp-bar-slot]').outerHTML = saveBarHtml();
    }

    function mountForm(el, m) {
        // Its own copy: the stored medication can change under the page (a sync, Add
        // supply, a built-in update), and the form must not read those changes as edits.
        const base = JSON.parse(JSON.stringify(m));
        const ctl = F().wire(el, el, { base, onChange: () => { syncDoseChips(); refreshBar(); } });
        form = { medId: m.id, el, ctl, snap: fieldsNow(el), initial: ctl.payload() };
        // the fold's own open state is kept across redraws
        el.addEventListener('toggle', e => {
            const d = /** @type {HTMLElement} */ (e.target);
            if (d.matches && d.matches('details[data-mp-fold]')) openFolds[m.id + ':' + d.dataset.mpFold] = /** @type {HTMLDetailsElement} */ (d).open;
        }, true);
        // as needed: its schedule fold starts open, so "Take only when needed" is in sight
        if (D.isPRN(m) && openFolds[m.id + ':often'] == null) {
            const often = /** @type {HTMLDetailsElement|null} */ (el.querySelector('details[data-mp-fold="often"]'));
            if (often) often.open = true;
        }
    }

    /** The Save bar says whether there is anything to save. */
    function refreshBar() {
        const bar = document.querySelector('[data-mp-savebar]');
        if (!bar) return;
        const fresh = document.createElement('div');
        fresh.innerHTML = saveBarHtml();
        const nb = /** @type {HTMLElement} */ (fresh.firstElementChild);
        // keep focus on Save while typing elsewhere is unaffected; replace only when it changed
        if (bar.outerHTML === nb.outerHTML) return;
        const hadFocus = bar.contains(document.activeElement);
        bar.replaceWith(nb);
        if (hadFocus) { const s = /** @type {HTMLElement|null} */ (nb.querySelector('[data-mp-save]')); if (s) s.focus(); }
    }

    // ------------------------------------------------ the strength chips
    function dosesInput() { return /** @type {HTMLInputElement|null} */ (form && form.el.querySelector('#cmDoses')); }
    function syncDoseChips() {
        if (!form) return;
        const wrap = /** @type {HTMLElement|null} */ (form.el.querySelector('[data-mp-doses]'));
        if (!wrap) return;
        const list = form.ctl.parseDoses();
        const unit = /** @type {HTMLSelectElement} */ (form.el.querySelector('#cmUnit')).value;
        const usual = wrap.dataset.usual ? Number(wrap.dataset.usual) : null;
        const open = !/** @type {HTMLElement} */ (form.el.querySelector('#mpAddDose')).hidden;
        const html = doseChipsHtml(list, unit, usual);
        if (wrap.dataset.drawn !== html) {
            window.UI.keepFocus(wrap, () => { wrap.innerHTML = html; });
            wrap.dataset.drawn = html;
        }
        const nb = wrap.querySelector('[data-mp-dose-new]');
        if (nb) nb.setAttribute('aria-expanded', String(open));
        const empty = /** @type {HTMLElement|null} */ (form.el.querySelector('[data-mp-dose-empty]'));
        if (empty) empty.hidden = list.length > 0;
    }
    function setDoses(list) {
        const inp = dosesInput();
        if (!inp) return;
        inp.value = list.join(', ');
        // through the form's own input handling: the per-dose half-lives follow it
        inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function addDose() {
        const inp = /** @type {HTMLInputElement|null} */ (form && form.el.querySelector('#mpNewDose'));
        if (!inp) return;
        const v = parseFloat(inp.value);
        if (!(v > 0)) { inp.focus(); return; }
        const list = form.ctl.parseDoses();
        if (list.indexOf(v) < 0) setDoses(list.concat(v).sort((a, b) => a - b));
        inp.value = '';
        inp.focus();
    }

    // ------------------------------------------------ the ⋯ menu
    function setMenu(open) {
        const b = /** @type {HTMLElement|null} */ (document.querySelector('[data-mp-more]'));
        const menu = /** @type {HTMLElement|null} */ (document.getElementById('mpMenu'));
        if (!b || !menu) return;
        menu.hidden = !open;
        b.setAttribute('aria-expanded', String(open));
        if (open) { const first = /** @type {HTMLElement|null} */ (menu.querySelector('button')); if (first) first.focus(); }
    }
    const menuOpen = () => { const menu = document.getElementById('mpMenu'); return !!(menu && !menu.hidden); };

    // ------------------------------------------------ opening, saving and leaving
    function focusTitle() {
        const h = document.getElementById('mpTitle');
        if (h) { try { h.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }

    /** Open a medication's page; it remembers the page it came from. */
    function open(id) {
        const A = window.App;
        if (!S().state.meds.some(m => m.id === id)) return;
        const a = /** @type {HTMLElement|null} */ (document.activeElement);
        opener = a && a !== document.body ? a : null;
        const same = A.page === 'med' && A.medId === id;
        if (!same) form = null;
        A.medId = id;
        A.setPage('med');
        focusTitle();
    }

    /** Where Back goes: the page it was opened from, while that can still be shown; else Meds. */
    function backTarget() {
        const A = window.App;
        const from = A.medFrom;
        return from && from !== 'med' && A.pageOn(from) ? from : 'meds';
    }

    /** May the page be left? Unsaved changes ask first; `go` runs once they are kept or thrown away. */
    function holdLeave(go) {
        if (!dirty()) { form = null; return false; }
        const m = med();
        confirmModal(`Leave without saving your changes to ${m ? m.name : 'this medication'}?`,
            { title: 'Unsaved changes', yesLabel: 'Discard changes', danger: true }).then(ok => {
            if (!ok) return;
            form = null;
            go();
        });
        return true;
    }

    /** Back to the page it was opened from; focus goes back to the row it was opened by. */
    function back() {
        const A = window.App;
        const m = med();
        const go = () => {
            A.setPage(backTarget(), { back: true, leave: true });
            const main = /** @type {HTMLElement} */ (document.getElementById('appMain'));
            const row = m ? /** @type {HTMLElement|null} */ (main.querySelector(`[data-med-open="${CSS.escape(m.id)}"]`)) : null;
            const to = row || (opener && opener.isConnected && opener.getClientRects().length ? opener : main);
            if (to === main && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
            try { to.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
            opener = null;
        };
        if (holdLeave(go)) return;
        go();
    }

    function save() {
        const m = med();
        if (!form || !m) return;
        if (!dirty()) { toast('Nothing to save'); return; }
        const p = form.ctl.payload();
        if (!p) {
            toast('A name and at least one strength are needed', 'error');
            const name = /** @type {HTMLInputElement} */ (form.el.querySelector('#cmName'));
            if (name && !name.value.trim()) {
                const look = /** @type {HTMLDetailsElement|null} */ (form.el.querySelector('details[data-mp-fold="look"]'));
                if (look) look.open = true;
                name.focus();
            }
            return;
        }
        // Only what was changed here is written, over the medication as it is now;
        // the page is then drawn again from the saved medication.
        const before = form.initial;
        form = null;
        if (!before) F().saveEdit(m.id, p);
        else if (!F().saveChanges(m.id, before, p)) { window.App.render(); toast('Nothing to save'); return; }
        toast('Medication updated');
    }

    function discard() {
        form = null;
        window.App.render();
        toast('Changes discarded');
    }

    // ------------------------------------------------ presses
    // A choice in the ⋯ menu closes it first, with focus on ⋯, so a dialog it opens
    // gives focus back there (capturing: before app.js acts on it).
    document.addEventListener('click', e => {
        const t = /** @type {HTMLElement} */ (e.target);
        if (!t || !t.closest || !t.closest('[data-med-page]')) return;
        if (t.closest('#mpMenu [data-action]')) {
            setMenu(false);
            const b = /** @type {HTMLElement|null} */ (document.querySelector('[data-mp-more]'));
            if (b) b.focus();
        }
    }, true);

    document.addEventListener('click', e => {
        const t = /** @type {HTMLElement} */ (e.target);
        if (!t || !t.closest) return;
        if (!t.closest('.mp-more-wrap') && menuOpen()) setMenu(false);
        if (!t.closest('[data-med-page]')) return;
        const el = /** @type {HTMLElement|null} */ (t.closest('[data-mp-back], [data-mp-more], [data-mp-save], [data-mp-discard], [data-mp-dose-new], [data-mp-dose-add], [data-mp-dose-rm], [data-mp-history]'));
        if (!el) return;
        const d = el.dataset;
        if (d.mpBack != null) { back(); return; }
        if (d.mpMore != null) { setMenu(!menuOpen()); return; }
        if (d.mpSave != null) { save(); return; }
        if (d.mpDiscard != null) { discard(); return; }
        if (d.mpDoseNew != null) {
            const box = /** @type {HTMLElement|null} */ (form && form.el.querySelector('#mpAddDose'));
            if (!box) return;
            box.hidden = !box.hidden;
            el.setAttribute('aria-expanded', String(!box.hidden));
            if (!box.hidden) { const inp = /** @type {HTMLElement|null} */ (box.querySelector('input')); if (inp) inp.focus(); }
            return;
        }
        if (d.mpDoseAdd != null) { addDose(); return; }
        if (d.mpDoseRm != null && form) {
            const v = Number(d.mpDoseRm);
            setDoses(form.ctl.parseDoses().filter(x => x !== v));
            const nb = /** @type {HTMLElement|null} */ (form.el.querySelector('[data-mp-dose-new]'));
            if (nb) nb.focus();
            return;
        }
        if (d.mpHistory) {
            const L = V().local;
            L.historyMedId = d.mpHistory;
            L.historyTab = 'shots';
            L.historyPage = 0;
            window.App.setPage('history');
        }
    });

    document.addEventListener('keydown', e => {
        // already handled (the Log page's Escape, which may have just come back here)
        if (e.defaultPrevented || !window.App || window.App.page !== 'med') return;
        const t = /** @type {HTMLElement} */ (e.target);
        // Enter in the new-strength box adds it
        if (e.key === 'Enter' && t && t.id === 'mpNewDose') { e.preventDefault(); addDose(); return; }
        if (e.key !== 'Escape') return;
        // a dialog or Settings over the page takes the key itself
        if (document.querySelector('[aria-modal="true"], .modal-back, .drawer')) return;
        e.preventDefault();
        // handled here: a dialog this opens ("leave without saving?") must not take it too
        e.stopPropagation();
        if (menuOpen()) {
            setMenu(false);
            const b = /** @type {HTMLElement|null} */ (document.querySelector('[data-mp-more]'));
            if (b) b.focus();
            return;
        }
        back();
    }, true);

    // Closing or reloading the tab with unsaved changes: the browser's own question.
    window.addEventListener('beforeunload', e => {
        if (!window.App || window.App.page !== 'med' || !dirty()) return;
        e.preventDefault();
        e.returnValue = '';
    });

    window.MedPage = { render, open, back, save, holdLeave, dirty, menuOpen, closeMenu: () => setMenu(false) };
})();
