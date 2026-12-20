// ================================================
// labs-view.js — the Blood tests page (experimental). One card per thing measured:
// the latest result, the lab's range, a chart of every result with dose changes
// marked, and the estimate between tests where one can be made. Then every result,
// to edit or delete. The arithmetic is in labs.js, the chart in labs-chart.js.
//
// Nothing here is drawn on the dashboard: the level chart there is amounts on board,
// this page is blood concentrations, and the two are kept apart on purpose.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const L = window.Labs;
    const { Icons, escapeHtml } = window.UI;

    // a test tube, for the Log page's tile and the page links
    const flask = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2h6"/><path d="M10 2v13a2 2 0 0 0 4 0V2"/><path d="M10 9h4"/></svg>';

    /**
     * Results grouped by what was measured, catalogue order first, newest result first
     * inside each group.
     * @param {LabResult[]} labs
     */
    function groups(labs) {
        const by = new Map();
        for (const r of labs || []) {
            const k = L.groupKey(r);
            if (!by.has(k)) by.set(k, { key: k, analyte: L.analyte(r.analyte) ? r.analyte : null, name: L.displayName(r), results: [] });
            by.get(k).results.push(r);
        }
        const list = Array.from(by.values());
        list.forEach(g => g.results.sort((a, b) => b.timestamp - a.timestamp));
        const rank = g => (g.analyte ? L.ORDER.indexOf(g.analyte) : L.ORDER.length);
        return list.sort((a, b) => (rank(a) - rank(b)) || a.name.localeCompare(b.name));
    }

    const num = v => String(Math.round(Number(v) * 1000) / 1000);
    const rangeText = r => {
        const lo = typeof r.refLow === 'number', hi = typeof r.refHigh === 'number';
        if (lo && hi) return `${num(r.refLow)}–${num(r.refHigh)} ${r.unit}`;
        if (lo) return `over ${num(r.refLow)} ${r.unit}`;
        if (hi) return `under ${num(r.refHigh)} ${r.unit}`;
        return '';
    };
    const flagText = r => ({
        high: 'above the lab’s range', low: 'below the lab’s range', in: 'within the lab’s range',
    })[L.flag(r)] || '';

    /**
     * Everything one card shows, worked out (kept apart from the markup so it can be read
     * by a test without parsing HTML).
     * @param {{analyte:string|null, name:string, results:LabResult[]}} g
     * @param {any} s   the app state
     * @param {number} now
     */
    function cardData(g, s, now) {
        const key = g.analyte;
        const a = key ? L.analyte(key) : null;
        // The chart is in the unit of the newest result in a unit this page can convert
        // (the canonical one if none is). A result in any other unit is listed as the lab
        // gave it, and left out of the chart and the estimate.
        const known = r => (a ? Object.prototype.hasOwnProperty.call(a.units, r.unit) : r.unit === g.results[0].unit);
        const newestKnown = g.results.find(known);
        const unit = newestKnown ? newestKnown.unit : (a ? a.canonical : g.results[0].unit);
        const inUnit = r => (!known(r) ? null : a ? L.convert(r.value, r.unit, unit, key) : r.value);
        const points = g.results.map(r => ({ t: r.timestamp, v: inUnit(r), flag: L.flag(r) })).filter(p => p.v != null);
        const out = {
            unit, points, skipped: g.results.length - points.length, band: [], cal: null, now: null,
            driven: !!(key && L.isDriven(key)), markers: [],
            // the lab's range drawn on the chart: the newest one entered in the chart's unit
            refRec: g.results.find(r => r.unit === unit && (typeof r.refLow === 'number' || typeof r.refHigh === 'number')) || null,
            /** @type {Med[]} */ skippedDrivers: [],
        };
        if (out.driven) {
            const modelAt = L.modelFor(key, s);
            const canon = g.results.map(r => ({ t: r.timestamp, v: L.toCanonical(r.value, r.unit, key) })).filter(p => p.v != null);
            const split = L.driverSplit(key, s.meds, s.substances);
            out.skippedDrivers = split.skipped;
            const drivers = new Set(split.used.map(m => m.id));
            const doseTimes = (s.shots || []).filter(x => drivers.has(x.medId)).map(x => x.timestamp);
            // "nothing on board" is judged against the highest amount these doses ever reached
            const peak = doseTimes.length ? L.peakOf(modelAt, Math.min(...doseTimes), now, canon.map(p => p.t)) : 0;
            const cal = L.calibrate(canon, modelAt, { peak, now });
            out.cal = cal;
            if (cal.canEstimate) {
                const back = v => L.convert(v, a.canonical, unit, key);
                out.band = L.estimateSeries(cal, modelAt).map(b => ({ t: b.t, lo: back(b.lo), hi: back(b.hi) }))
                    .filter(b => b.lo != null && b.hi != null);
                const e = L.estimateAt(cal, modelAt, now);
                const lo = e && back(e.lo), hi = e && back(e.hi);
                if (lo != null && hi != null) out.now = { lo, hi };
            }
        }
        if (key) {
            const medById = new Map((s.meds || []).map(m => [m.id, m]));
            const related = L.relatedMeds(key, s.meds, s.substances);
            out.markers = L.doseChanges(related, s.shots).map(c => {
                const m = medById.get(c.medId);
                const amt = v => D.fmtDoseUnit(v, m.unit);
                const what = c.kind === 'start' ? 'started' + (c.dose != null ? ' ' + amt(c.dose) : '')
                    : c.kind === 'stop' ? 'stopped'
                    : `${amt(c.prev)} → ${amt(c.dose)}`;
                return { t: c.t, color: m.color || '#5fc8c8', label: `${m.name}: ${what}` };
            });
        }
        return out;
    }

    function cardHtml(g, s, now) {
        const set = s.settings;
        const c = cardData(g, s, now);
        const latest = g.results[0];
        const f = L.flag(latest);
        const rng = rangeText(latest);
        const lines = [];
        if (c.cal && c.cal.canEstimate) {
            const n = c.cal.nOn + c.cal.nBaseline;
            lines.push(c.now
                ? `<div class="lab-est">Estimate today: <strong>${escapeHtml(D.fmtAmount(c.now.lo))}–${escapeHtml(D.fmtAmount(c.now.hi))} ${escapeHtml(c.unit)}</strong></div>`
                : `<div class="lab-est">No estimate for today: it stops ${L.WINDOW_DAYS} days after your latest result.</div>`);
            lines.push(`<div class="dim-sm" data-lab-est-label>estimate from ${n} result${n === 1 ? '' : 's'} — experimental</div>`);
        } else if (c.driven) {
            const n = c.cal ? c.cal.nOn : 0;
            lines.push(`<div class="dim-sm" data-lab-no-est>Needs ${L.MIN_ON_RESULTS} results while taking it to estimate between tests (${n} so far).</div>`);
        } else {
            lines.push(`<div class="dim-sm" data-lab-no-est>${escapeHtml(L.notModelledText(g.analyte))}</div>`);
        }
        if (c.cal && c.cal.nBaseline) {
            const base = L.convert(c.cal.baseline, L.analyte(g.analyte).canonical, c.unit, g.analyte);
            lines.push(`<div class="dim-sm">Starting level ${escapeHtml(D.fmtAmount(base))} ${escapeHtml(c.unit)}, from ${c.cal.nBaseline} result${c.cal.nBaseline === 1 ? '' : 's'} with none of it on board.</div>`);
        }
        if (c.cal && c.cal.nLowAmount) {
            const n = c.cal.nLowAmount;
            lines.push(`<div class="dim-sm" data-lab-low-amount>${n} result${n === 1 ? ' was' : 's were'} left out of the estimate: taken with very little of the medicine on board, where a small difference in the result would swing the estimate a long way.</div>`);
        }
        if (c.skippedDrivers.length) {
            lines.push(`<div class="dim-sm" data-lab-skipped-driver>Not counted in the estimate: ${escapeHtml(c.skippedDrivers.map(m => `${m.name} (in ${m.unit || 'no unit'})`).join(', '))}. Only medicines in ${escapeHtml(L.driverSplit(g.analyte, s.meds, s.substances).unit || '')} are added up.</div>`);
        }
        if (c.skipped) lines.push(`<div class="dim-sm" data-lab-unit-skipped>${c.skipped} result${c.skipped === 1 ? '' : 's'} in a unit this page can\u2019t convert ${c.skipped === 1 ? 'is' : 'are'} listed below as the lab gave ${c.skipped === 1 ? 'it' : 'them'}, but not drawn or used for the estimate.</div>`);

        const rr = c.refRec;
        const ref = rr ? { lo: typeof rr.refLow === 'number' ? rr.refLow : NaN, hi: typeof rr.refHigh === 'number' ? rr.refHigh : NaN } : null;
        const svg = window.LabsChart.chartSvg({ points: c.points, band: c.band, markers: c.markers, ref, unit: c.unit, name: g.name });
        const span = window.LabsChart.timeRange(c.points, c.band);
        const shownMarks = c.markers.filter(m => m.t >= span.from && m.t <= span.to);
        const marks = shownMarks.length ? `<div class="lab-marks">${shownMarks.slice(-6).map(m =>
            `<div class="lab-mark"><span class="lab-mark-dot" style="background:${escapeHtml(m.color)}"></span>${escapeHtml(D.fmtDateShort(m.t))} · ${escapeHtml(m.label)}</div>`).join('')}
            ${shownMarks.length > 6 ? `<div class="dim-sm">and ${shownMarks.length - 6} earlier</div>` : ''}</div>` : '';

        const addAttrs = g.analyte ? `data-analyte="${escapeHtml(g.analyte)}"` : `data-analyte="other" data-name="${escapeHtml(g.name)}"`;
        return `<div class="card lab-card" data-lab-group="${escapeHtml(g.key)}">
            <div class="card-head wrap">
                <div class="card-title">${escapeHtml(g.name)}</div>
                <button class="btn small ghost" data-action="log-lab" ${addAttrs}>${Icons.plus} Add result</button>
            </div>
            <div class="stat-value" data-lab-latest>${escapeHtml(num(latest.value))}<span class="unit">${escapeHtml(latest.unit)}</span></div>
            <div class="vsub lab-when">${escapeHtml(D.fmtDate(latest.timestamp, set))} · ${escapeHtml(D.fmtTimeStr(latest.time, set))}</div>
            ${f ? `<div class="lab-flag ${f === 'in' ? '' : 'txt-warn'}" data-lab-flag="${f}">${escapeHtml(flagText(latest))}${rng ? ` (${escapeHtml(rng)})` : ''}</div>` : ''}
            <div class="lab-lines">${lines.join('')}</div>
            ${svg}
            ${marks}
        </div>`;
    }

    function listHtml(labs, set) {
        const rows = labs.slice().sort((a, b) => b.timestamp - a.timestamp).map(r => {
            const f = L.flag(r);
            const rng = rangeText(r);
            const sub = [D.fmtDate(r.timestamp, set) + ' ' + D.fmtTimeStr(r.time, set), rng ? 'range ' + rng : '', r.note || '']
                .filter(Boolean).map(escapeHtml).join(' · ');
            return `<div class="lab-row" data-lab-id="${escapeHtml(r.id)}">
                <div class="lab-row-main">
                    <div class="lab-row-top"><span class="lab-row-name">${escapeHtml(L.displayName(r))}</span>
                        <span class="lab-row-val">${escapeHtml(num(r.value))} ${escapeHtml(r.unit)}</span>
                        ${f === 'high' || f === 'low' ? `<span class="pill sm warn">${f}</span>` : ''}</div>
                    <div class="dim-sm">${sub}</div>
                </div>
                <div class="tbl-actions">
                    <button data-action="edit-lab" data-id="${escapeHtml(r.id)}" title="Edit" aria-label="Edit this result">${Icons.edit}</button>
                    <button data-action="delete-lab" data-id="${escapeHtml(r.id)}" title="Delete" aria-label="Delete this result">${Icons.trash}</button>
                </div>
            </div>`;
        }).join('');
        return `<div class="card lab-list-card">
            <div class="card-head"><div class="card-title">All results</div><span class="dim-sm">${labs.length}</span></div>
            <div class="lab-list">${rows}</div>
        </div>`;
    }

    function render(el) {
        const s = window.Store.state;
        const labs = s.labs || [];
        const now = Date.now();
        el.innerHTML = `
            <div class="labs-page">
                <button class="btn small ghost labs-back" data-action="labs-back">${Icons.chevL} Back</button>
                <div class="meds-head">
                    <div>
                        <div class="labs-title"><h1 class="card-title">Blood tests</h1> <span class="pill sm warn" data-labs-experimental>Experimental</span></div>
                        <p class="dim-sm labs-why">The estimate between tests is fitted to your own results, so it is only as good as they are and can be off. It is not medical advice: talk to your doctor about your results.</p>
                    </div>
                    ${labs.length ? `<button class="btn primary" data-action="log-lab">${Icons.plus} Log result</button>` : ''}
                </div>
                ${labs.length ? `
                    <div class="labs-grid">${groups(labs).map(g => cardHtml(g, s, now)).join('')}</div>
                    ${listHtml(labs, s.settings)}`
                : `<div class="card empty" data-labs-empty>
                    <div class="em-title">No blood test results yet</div>
                    <div class="em-sub">Type in a result from your lab report: what was measured, the number and unit, and when the blood was taken.</div>
                    <button class="btn primary" data-action="log-lab" style="margin-top:14px">${Icons.plus} Log your first result</button>
                </div>`}
            </div>`;
    }

    window.LabsView = { render, groups, cardData, flask };
})();
