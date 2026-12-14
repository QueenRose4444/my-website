// ================================================
// labs-chart.js — one analyte's blood test results over time, as an SVG string.
// Each result as a dot in the lab's unit, the lab's reference range behind them, the
// estimate between tests as a band (never a line), and a dashed mark wherever a
// related medicine started, changed dose or stopped. Pure: data in, markup out.
// ================================================
(function () {
    'use strict';

    const DAY = 86400000;
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    /** Three or four round numbers covering lo..hi. */
    function niceTicks(lo, hi) {
        const span = hi - lo;
        if (!(span > 0)) return [lo];
        const raw = span / 3;
        const mag = Math.pow(10, Math.floor(Math.log10(raw)));
        const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || 10 * mag;
        const out = [];
        for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
        return out;
    }

    /**
     * The time span a chart covers: its results and band, with a little room either side.
     * @param {Array<{t:number}>} points
     * @param {Array<{t:number}>} [band]
     * @returns {{from:number, to:number, pad:number}}
     */
    function timeRange(points, band) {
        const ts = (points || []).map(p => p.t).concat((band || []).map(b => b.t));
        let from = Math.min(...ts), to = Math.max(...ts);
        const pad = Math.max((to - from) * 0.06, 3 * DAY);
        return { from: from - pad, to: to + pad, pad };
    }

    /**
     * @param {object} o
     * @param {Array<{t:number, v:number, flag?:string|null}>} o.points  results, in the chart's unit
     * @param {Array<{t:number, lo:number, hi:number}>} [o.band]        the estimate, same unit
     * @param {Array<{t:number, color:string, label:string}>} [o.markers] dose changes
     * @param {{lo?:number, hi?:number}|null} [o.ref]                    the lab's range, same unit
     * @param {string} o.unit
     * @param {string} o.name   what is measured, for the description
     * @param {number} [o.width]
     * @param {number} [o.height]
     * @returns {string} an <svg> element, or '' with no results
     */
    function chartSvg(o) {
        const points = (o.points || []).slice().sort((a, b) => a.t - b.t);
        if (!points.length) return '';
        const band = o.band || [];
        const W = o.width || 360, H = o.height || 170;
        const PAD = { l: 40, r: 12, t: 10, b: 22 };
        const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;

        const { from, to, pad } = timeRange(points, band);
        const markers = (o.markers || []).filter(m => m.t >= from && m.t <= to);

        // values: everything drawn, plus the range when one was entered
        const vals = points.map(p => p.v).concat(band.map(b => b.hi), band.map(b => b.lo));
        const ref = o.ref || null;
        if (ref && isFinite(ref.lo)) vals.push(ref.lo);
        if (ref && isFinite(ref.hi)) vals.push(ref.hi);
        let vMax = Math.max(...vals), vMin = Math.min(...vals);
        if (vMax === vMin) { vMax = vMax * 1.2 || 1; vMin = vMin * 0.8; }
        // from zero unless the values sit well clear of it (potassium 3.5-5.0 would be a flat line)
        let lo = vMin < 0.4 * vMax ? 0 : vMin - (vMax - vMin) * 0.15;
        let hi = vMax + (vMax - lo) * 0.1;
        const ticks = niceTicks(lo, hi);
        lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);

        const x = t => PAD.l + (t - from) / (to - from) * iw;
        const y = v => PAD.t + (1 - (v - lo) / (hi - lo)) * ih;
        const f = n => Math.round(n * 10) / 10;
        const fmt = v => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));

        const grid = ticks.map(v => `<line class="lc-grid" x1="${PAD.l}" x2="${PAD.l + iw}" y1="${f(y(v))}" y2="${f(y(v))}"/>
            <text class="lc-axis" x="${PAD.l - 5}" y="${f(y(v)) + 3.5}" text-anchor="end">${fmt(v)}</text>`).join('');

        let refEl = '';
        if (ref && isFinite(ref.lo) && isFinite(ref.hi)) {
            refEl = `<rect class="lc-ref" x="${PAD.l}" y="${f(y(ref.hi))}" width="${iw}" height="${f(Math.max(0, y(ref.lo) - y(ref.hi)))}"/>`;
        }
        if (ref) {
            refEl += ['lo', 'hi'].filter(k => isFinite(ref[k])).map(k =>
                `<line class="lc-ref-edge" x1="${PAD.l}" x2="${PAD.l + iw}" y1="${f(y(ref[k]))}" y2="${f(y(ref[k]))}"/>`).join('');
        }

        const bandEl = band.length > 1
            ? `<path class="lc-band" d="M${band.map(b => `${f(x(b.t))},${f(y(b.hi))}`).join('L')}L${band.slice().reverse().map(b => `${f(x(b.t))},${f(y(b.lo))}`).join('L')}Z"/>`
            : '';
        const markEl = markers.map(m => `<line class="lc-mark" x1="${f(x(m.t))}" x2="${f(x(m.t))}" y1="${PAD.t}" y2="${PAD.t + ih}" style="stroke:${esc(m.color)}"><title>${esc(m.label)}</title></line>`).join('');
        const dots = points.map(p => `<circle class="lc-dot${p.flag === 'high' || p.flag === 'low' ? ' out' : ''}" cx="${f(x(p.t))}" cy="${f(y(p.v))}" r="3.5"/>`).join('');

        // dates along the bottom: the two ends and the middle
        const M = window.MedData;
        const dateLabel = t => (M && M.fmtDateShort ? M.fmtDateShort(t) : new Date(t).toLocaleDateString());
        /** @type {Array<[number, string]>} */
        const ends = [[from + pad, 'start'], [(from + to) / 2, 'middle'], [to - pad, 'end']];
        const labels = ends
            .filter((l, i, a) => i === 0 || Math.abs(l[0] - a[i - 1][0]) > DAY)
            .map(([t, anchor]) => `<text class="lc-axis" x="${f(Math.min(Math.max(x(t), PAD.l), PAD.l + iw))}" y="${H - 4}" text-anchor="${anchor}">${esc(dateLabel(t))}</text>`).join('');

        return `<svg class="labs-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.name)} results over time, in ${esc(o.unit)}${band.length ? ', with the estimated range between tests' : ''}">
            ${refEl}${grid}${bandEl}${markEl}${dots}${labels}</svg>`;
    }

    window.LabsChart = { chartSvg, timeRange, niceTicks };
})();
