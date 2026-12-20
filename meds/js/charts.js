// ================================================
// charts.js — SVG charts (med level decay + weight trend)
// Vanilla port of the design prototype charts, with
// pointer events so tooltips work on touch screens.
// Both can be moved back in time: drag sideways, or
// the arrows in the top right corner.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    // SVG <text> carries user-authored strings (a med name, a formatted clock);
    // ui.js owns the escaping so there is exactly one implementation of it.
    const escapeHtml = s => window.UI.escapeHtml(s);
    // A med's name, unit and colour are the user's own text — and an imported backup can
    // carry anything at all — so none of them reaches markup unescaped. A colour goes
    // into SVG attributes and inline styles, where escaping is not enough, so only a
    // hex colour is used as given; anything else becomes the accent.
    const safeColor = c => (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c)) ? c : 'var(--accent)';

    function clearChart(wrap) {
        // A chart is redrawn in place (a resize, every frame of a drag), and each draw
        // binds its tooltip listeners to `wrap`. They are bound through this signal
        // and dropped here, so a redraw replaces them instead of stacking them.
        if (wrap._ac) wrap._ac.abort();
        wrap._ac = new AbortController();
        if (wrap._ro) { wrap._ro.disconnect(); wrap._ro = null; }
        if (wrap._offTap) { document.removeEventListener('pointerdown', wrap._offTap, true); wrap._offTap = null; }
        wrap.innerHTML = '';
    }

    // touch tooltips stay pinned after the finger lifts — tapping anywhere
    // outside the chart dismisses them. Self-cleans once the chart is gone.
    function bindOffTapHide(wrap, hide) {
        if (wrap._offTap) document.removeEventListener('pointerdown', wrap._offTap, true);
        wrap._offTap = e => {
            if (!document.contains(wrap)) { document.removeEventListener('pointerdown', wrap._offTap, true); wrap._offTap = null; return; }
            if (!wrap.contains(e.target)) hide();
        };
        document.addEventListener('pointerdown', wrap._offTap, true);
    }

    function watchResize(wrap, render) {
        if (wrap._ro) wrap._ro.disconnect();
        let lastW = wrap.clientWidth, lastH = wrap.clientHeight;
        wrap._ro = new ResizeObserver(() => {
            // Taken out of the page (the dashboard rebuilt itself): its width drops to 0,
            // which is not a resize. Redrawing it would also overwrite where the chart
            // that replaced it has been moved to, since both share one element id.
            if (!wrap.isConnected) { wrap._ro.disconnect(); wrap._ro = null; return; }
            // Height counts as well: the weight chart takes the height of its card, and a
            // drawing stretched to a new height would have squashed text.
            if (Math.abs(wrap.clientWidth - lastW) > 4 || Math.abs(wrap.clientHeight - lastH) > 4) {
                lastW = wrap.clientWidth;
                lastH = wrap.clientHeight;
                render();
            }
        });
        wrap._ro.observe(wrap);
    }

    function emptyState(wrap, title, sub) {
        wrap.innerHTML = `<div class="empty"><div class="em-title">${escapeHtml(title)}</div>${sub ? `<div class="em-sub">${escapeHtml(sub)}</div>` : ''}</div>`;
    }

    function tooltipEl(wrap) {
        const t = document.createElement('div');
        t.className = 'chart-tooltip';
        t.style.display = 'none';
        wrap.appendChild(t);
        return t;
    }

    // ------------------------------------------------
    // Moving a chart in time: drag it sideways, or use the arrows in its top right
    // corner. Both charts share everything here; each only says how far it may go.
    // ------------------------------------------------
    const DAY_MS = 86400000;
    const DRAG_START_PX = 6;      // sideways movement before a press counts as a drag
    const ARROW_STEP = 0.5;       // one arrow press moves half of what is on screen
    const GOTO_MARGIN = 0.15;     // "show it" leaves this much of the window after the point

    // How far back from "now" each chart has been moved, in ms. Kept by the chart's
    // element id for this visit only: the dashboard rebuilds its chart elements on
    // every change, and a moved chart must not jump back because a dose was logged.
    // Asking for a different range starts again from now.
    const panState = {};
    function panFor(wrap, rangeKey) {
        if (!wrap.id) return { range: rangeKey, offset: 0, fixed: true };
        let st = panState[wrap.id];
        if (!st || st.range !== rangeKey) st = panState[wrap.id] = { range: rangeKey, offset: 0 };
        return st;
    }

    /** Top padding of the plot. A chart that can be moved keeps a band above the plot
     *  for its arrows, so they never sit on a line. The band is there whether or not
     *  the arrows are showing (on "All" they are not), so the plot does not jump
     *  between ranges. Its height is the CSS variable --pan-h: one size, set in meds.css. */
    function plotTop(wrap, pan, base) {
        if (pan.fixed) return base;
        const h = parseFloat(getComputedStyle(wrap).getPropertyValue('--pan-h')) || 0;
        return Math.max(base, h + 4);
    }

    /** The arrows. Nothing when there is nowhere to go and nowhere to come back from. */
    function panControlHtml(pan) {
        if (!pan || pan.state.fixed || (pan.max <= 0 && pan.state.offset <= 0)) return '';
        const I = window.UI.Icons;
        // "now" moves on between two draws, and the furthest point with it: within a
        // thousandth of the window counts as there.
        const atOldest = pan.max - pan.state.offset <= Math.max(1, pan.windowMs * 0.001);
        const atNow = pan.state.offset <= 0;
        return `<div class="chart-pan" role="group" aria-label="Move the chart in time">
                <button type="button" data-pan="back" aria-label="Earlier" title="Earlier" ${atOldest ? 'disabled' : ''}>${I.chevL}</button>
                ${atNow ? '' : '<button type="button" class="pan-now" data-pan="now" title="Back to now">Now</button>'}
                <button type="button" data-pan="fwd" aria-label="Later" title="Later" ${atNow ? 'disabled' : ''}>${I.chevR}</button>
            </div>`;
    }

    /**
     * Called by every draw with what that draw knows:
     *   state     the chart's entry in panState (its offset is what gets changed)
     *   max       the furthest offset that still shows data (0 = cannot move)
     *   msPerPx   time per CSS pixel, so a drag moves the chart exactly with the finger
     *   windowMs  the time on screen, for the arrow step
     *   render    redraw
     * The listeners are bound once per element and read the latest of these.
     */
    function setPan(wrap, pan) {
        pan.state.offset = Math.min(Math.max(0, pan.state.offset), Math.max(0, pan.max));
        wrap._pan = pan;
        wrap.classList.toggle('pannable', pan.max > 0 && !pan.state.fixed);
        if (wrap._panBound) return;
        wrap._panBound = true;

        let drag = null, frame = 0;
        const moveTo = offset => {
            const p = wrap._pan;
            const next = Math.min(Math.max(0, offset), Math.max(0, p.max));
            if (next === p.state.offset) return false;
            p.state.offset = next;
            return true;
        };
        wrap.addEventListener('pointerdown', e => {
            const p = wrap._pan;
            if (!p || p.max <= 0 || p.state.fixed || e.button > 0 || e.target.closest('.chart-pan')) return;
            drag = { id: e.pointerId, x: e.clientX, from: p.state.offset, on: false };
        });
        wrap.addEventListener('pointermove', e => {
            if (!drag || e.pointerId !== drag.id) return;
            const dx = e.clientX - drag.x;
            if (!drag.on) {
                if (Math.abs(dx) < DRAG_START_PX) return;
                drag.on = true;
                wrap.classList.add('panning');
                try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
            }
            // dragging right pulls earlier time into view. One redraw per frame at most.
            if (moveTo(drag.from + dx * wrap._pan.msPerPx) && !frame) {
                frame = requestAnimationFrame(() => { frame = 0; wrap._pan.render(); });
            }
        });
        const endDrag = e => {
            if (!drag || e.pointerId !== drag.id) return;
            drag = null;
            wrap.classList.remove('panning');
        };
        wrap.addEventListener('pointerup', endDrag);
        wrap.addEventListener('pointercancel', endDrag);   // a vertical swipe became a page scroll

        wrap.addEventListener('click', e => {
            const btn = e.target.closest('[data-pan]');
            if (!btn || !wrap.contains(btn)) return;
            const p = wrap._pan, which = btn.dataset.pan;
            const step = p.windowMs * ARROW_STEP;
            // "at": move so that the moment named on the button is in view, near the right edge
            const moved = which === 'now' ? moveTo(0)
                : which === 'at' ? moveTo(Date.now() - Number(btn.dataset.at) - p.windowMs * GOTO_MARGIN)
                : moveTo(p.state.offset + (which === 'back' ? step : -step));
            if (!moved) return;
            const hadFocus = document.activeElement === btn;
            p.render();
            // the draw replaced the button: someone using the keyboard stays on the arrows
            if (hadFocus) {
                const again = wrap.querySelector(`[data-pan="${which}"]:not(:disabled)`) || wrap.querySelector('[data-pan]:not(:disabled)');
                if (again) again.focus({ preventScroll: true });
            }
        });
    }
    /** A press on the arrows, or a drag in progress, is not a request for the tooltip. */
    const tooltipBusy = (wrap, e) => wrap.classList.contains('panning') || !!(e.target.closest && e.target.closest('.chart-pan'));

    // ------------------------------------------------
    // Estimated medication level (past range + 14d projection)
    // ------------------------------------------------
    const MED_RANGE_DAYS = { w: 7, '14': 14, m: 30, '3m': 90, '6m': 180, y: 365 };
    // default days projected past "now", scaled to the chosen range
    const AUTO_PROJ = { w: 2, '14': 4, m: 7, '3m': 21, '6m': 45, y: 90, all: 30 };

    /**
     * One plottable line, whatever it came from.
     *
     * A MED series is `{med, doseLog}` and is normalised here. A GENERIC series already
     * carries `level(ts)` and is passed straight through — that is how one
     * substance fed by two different products is drawn, without this file ever learning what a
     * substance is.
     */
    function normSeries(sr) {
        if (!sr) return null;
        if (typeof sr.level === 'function') {
            return Object.assign({ doses: [], critTimes: [], modelled: true, unit: '' }, sr);
        }
        const med = sr.med, doseLog = sr.doseLog || [];
        if (!med || !doseLog.length) return null;
        // The peak is a SOLVED quantity under the Bateman model, not the med's stored
        // timeToPeak — they agree for a preset-derived med and do not for one that
        // inherited its numbers from a substance.
        const ttpMs = D.peakOffsetDays(med) * 86400000;
        const critTimes = [];
        for (const s of doseLog) {
            if (ttpMs > 0) critTimes.push(s.timestamp, s.timestamp + ttpMs);
            else critTimes.push(s.timestamp - 1000, s.timestamp);
        }
        return {
            key: med.id, name: med.name, unit: med.unit, baseColor: med.color,
            modelled: D.hasPharmacokinetics(med),
            doses: doseLog, critTimes,
            level: ts => D.medLevelAt(doseLog, med, ts),
            // The threshold fields are attached by the caller, which knows about substances.
            // They are copied across explicitly because this builds a NEW object —
            // the same trap getScheduleSlots had, where an anchor set on the
            // input silently vanished downstream while still looking right upstream.
            threshold: sr.threshold, crossingTs: sr.crossingTs, thresholdNote: sr.thresholdNote,
            med, doseLog, scheduleLog: sr.scheduleLog || null,
        };
    }

    // The doses the schedule says are still coming, for the part of the chart right
    // of now. Asked of predictNextDose one at a time: predict, add that dose to a copy
    // of the list, predict again. Nothing about schedules is worked out here, so this
    // draws whatever the next-dose card would say, weekdays, slots and all.
    const PRED_MAX_STEPS = 1000;   // a two-year-old last dose of a daily med is 730 steps
    function predictedDoses(sr, untilTs, now, settings) {
        const med = sr.med;
        const log = sr.scheduleLog;
        if (!med || !log || !log.length || med.stoppedAt || D.isPRN(med)) return [];
        // newest first, as predictNextDose expects
        const list = log.slice().sort((a, b) => b.timestamp - a.timestamp);
        const out = [];
        let lastTs = list[0].timestamp;
        for (let i = 0; i < PRED_MAX_STEPS; i++) {
            const nd = D.predictNextDose(med, list, settings);
            if (!nd || !nd.date) break;
            const ts = new Date(nd.date).getTime();
            // A schedule that does not move on would loop for ever: stop instead.
            if (!(ts > lastTs) || ts > untilTs) break;
            const dose = Number(nd.dose != null ? nd.dose : list[0].dose);
            const dt = new Date(ts);
            const entry = {
                id: `pred-${med.id}-${ts}`, medId: med.id, dose, timestamp: ts,
                date: D.ymd(dt), time: D.hm(dt), location: nd.location || null, penId: null,
                // `estimated` keeps schedule detection on the real logs only
                estimated: true, predicted: true,
            };
            list.unshift(entry);
            lastTs = ts;
            // A dose that was due before now and not logged did not happen: it moves
            // the schedule on, and is not drawn.
            if (ts >= now && dose > 0) out.push(entry);
        }
        return out;
    }

    // opts: { series: [{ med, doseLog } | { name, unit, level(ts), doses, critTimes }],
    //         range, projection, graphStep, settings }
    // (or legacy single { med, doseLog }). One line per med; round axis steps.
    function medLevel(wrap, opts) {
        // Predictions per med, worked out once per call rather than on every frame of
        // a drag. Moving back only shortens what is needed; a longer reach recomputes.
        const predCache = new Map();
        const render = () => {
            clearChart(wrap);
            const settings = opts.settings;
            // A series is either a MED (the common case, normalised below) or something
            // that already knows how to answer "how much at time t" — which is how a
            // substance fed by several products is plotted. Everything past this point
            // deals only in the normalised shape, so the chart has no idea which it is.
            const candidates = (opts.series || (opts.med ? [{ med: opts.med, doseLog: opts.doseLog || [] }] : []))
                .map(normSeries).filter(sr => sr && sr.doses.length);
            // A med with no half-life cannot be modelled, so it is left off the chart entirely
            // rather than drawn from a guessed constant. Say how many, so the gap is explained.
            const series = candidates.filter(sr => sr.modelled);
            const unmodelled = candidates.filter(sr => !sr.modelled);
            if (!series.length) {
                if (unmodelled.length) {
                    emptyState(wrap, 'No half-life recorded',
                        unmodelled.length === 1
                            ? `Add a half-life for ${unmodelled[0].name} to estimate its level`
                            : 'These meds have no half-life recorded, so their levels cannot be estimated');
                } else if (opts.emptyText) {
                    emptyState(wrap, opts.emptyText[0], opts.emptyText[1]);
                } else {
                    emptyState(wrap, 'No doses yet', 'Log a dose to see your estimated level');
                }
                watchResize(wrap, render);
                return;
            }
            const allShots = series.reduce((a, sr) => a.concat(sr.doses), []);

            // range key ('w','14','m','3m','6m','y','all') or a number of days
            let range = opts.range || 'm';
            const rangeKey = typeof range === 'string' ? range : null;
            if (typeof range === 'string') {
                if (range === 'all') {
                    const oldest = Math.min.apply(null, allShots.map(s => s.timestamp));
                    range = Math.max(14, Math.ceil((Date.now() - oldest) / 86400000) + 3);
                } else {
                    range = MED_RANGE_DAYS[range] || 30;
                }
            }
            let proj = opts.projection;
            if (proj == null || proj === 'auto') {
                proj = rangeKey && AUTO_PROJ[rangeKey] != null ? AUTO_PROJ[rangeKey] : Math.max(2, Math.round(range * 0.2));
            }
            proj = Math.max(0, Number(proj) || 0);

            // Where the chart has been moved to (see "Moving a chart in time" above).
            const pan = panFor(wrap, rangeKey || String(range));
            const w = Math.max(280, wrap.clientWidth || 600);
            const h = wrap.clientHeight || 240;
            // A legend sits over the top of the plot: room for its measured height (it
            // wraps on a phone), so it never covers the axis label or "now".
            const legendH = Number(wrap.dataset.legendH) || 0;
            const PAD = { t: plotTop(wrap, pan, legendH ? Math.max(22, legendH + 24) : 22), r: 14, b: 26, l: 46 };
            const innerW = w - PAD.l - PAD.r, innerH = h - PAD.t - PAD.b;

            const now = Date.now();
            // Moved back in time by a drag or the arrows: the same window, earlier. It can
            // go back until the first dose sits just inside the left edge. "All" already
            // shows everything, so it does not move.
            const fullMs = Math.max(1, (range + proj) * DAY_MS);
            const oldestDose = Math.min.apply(null, allShots.map(s => s.timestamp));
            // A new med: while the first dose is still inside the range, the window
            // starts just before it instead of at now - range. It still ends "days ahead"
            // past now (that setting), so a new med shows its doses and how they wear off,
            // not weeks of empty future. As the history grows the start slides back, and
            // once it covers the range this is the usual [now - range, now + ahead]. The
            // margin is the one the arrows stop at, so the two meet without a jump.
            const EDGE = fullMs * 0.05;
            const homeStart = rangeKey === 'all' ? now - range * DAY_MS
                : Math.min(now, Math.max(now - range * DAY_MS, oldestDose - EDGE));
            const homeEnd = Math.max(now + proj * DAY_MS, homeStart + DAY_MS);
            const windowMs = homeEnd - homeStart;
            const panMax = rangeKey === 'all' ? 0
                : Math.max(0, homeStart - (oldestDose - EDGE));
            pan.offset = Math.min(Math.max(0, pan.offset), panMax);
            const startTs = homeStart - pan.offset;
            const endTs = homeEnd - pan.offset;
            // How far past now the unmoved window reaches; the header pill reads it.
            wrap.dataset.aheadDays = String(Math.max(0, Math.round((homeEnd - now) / DAY_MS)));
            const totalMs = Math.max(1, endTs - startTs);
            const sampleCount = Math.min(500, Math.max(200, Math.floor(w / 2.5)));
            const tickFont = w < 520 ? 12 : 10;

            // sample each med separately; exact points at every dose time and its
            // absorption peak keep the spikes sharp instead of sampling past them
            series.forEach(sr => {
                // The doses still to come, fed through the same level model as the
                // logged ones. From the first of them on, the line is an estimate of
                // an estimate, and is drawn so (see `predFrom` below).
                sr.predicted = [];
                sr.predFrom = null;
                let critTimes = sr.critTimes;
                if (sr.med && sr.scheduleLog && endTs > now && settings && settings.medShowExpected === true) {
                    let c = predCache.get(sr.key);
                    if (!c || c.until < endTs) {
                        c = { until: endTs, doses: predictedDoses(sr, endTs, now, settings) };
                        predCache.set(sr.key, c);
                    }
                    sr.predicted = c.doses.filter(p => p.timestamp <= endTs);
                }
                if (sr.predicted.length) {
                    const withPred = sr.doseLog.concat(sr.predicted);
                    const med = sr.med;
                    sr.level = ts => D.medLevelAt(withPred, med, ts);
                    const ttpMs = D.peakOffsetDays(med) * DAY_MS;
                    critTimes = critTimes.slice();
                    for (const p of sr.predicted) {
                        if (ttpMs > 0) critTimes.push(p.timestamp, p.timestamp + ttpMs);
                        else critTimes.push(p.timestamp - 1000, p.timestamp);
                    }
                    sr.predFrom = sr.predicted[0].timestamp;
                }
                const samples = [];
                for (let i = 0; i <= sampleCount; i++) {
                    const ts = startTs + (i / sampleCount) * totalMs;
                    samples.push({ ts, level: sr.level(ts) });
                }
                // Extra exact samples where the curve turns, so a peak that falls
                // between two evenly-spaced samples is not simply stepped over.
                for (const ts of critTimes) {
                    if (ts >= startTs && ts <= endTs) samples.push({ ts, level: sr.level(ts) });
                }
                // where the line changes from logged to expected
                if (sr.predFrom != null && sr.predFrom >= startTs) samples.push({ ts: sr.predFrom, level: sr.level(sr.predFrom) });
                samples.sort((a, b) => a.ts - b.ts);
                sr.samples = samples;
                sr.color = series.length === 1 ? 'var(--accent)' : safeColor(sr.baseColor);
            });

            // Meds in different units cannot share a scale: 100 mcg and 100 mg would draw at
            // the same height. Then each line is drawn as a percentage of its own highest
            // level in view, and the tooltip still gives the real amounts.
            const unitKey = u => {
                const k = String(u || '').trim().toLowerCase();
                const perMg = D.mgPerMassUnit(k);
                return perMg != null ? 'mass:' + perMg : k;
            };
            const mixedUnits = new Set(series.map(sr => unitKey(sr.unit))).size > 1;
            series.forEach(sr => {
                const peak = Math.max(...sr.samples.map(s => s.level));
                sr.k = mixedUnits && peak > 0 ? 100 / peak : 1;
            });
            const axisLabel = mixedUnits ? '% of each peak' : String(series[0].unit || '');
            wrap.dataset.axis = axisLabel;

            // y axis: round steps (1/2/2.5/5×10ⁿ). Density chips pick how many
            // gridlines; an exact per-med step (single-med view) wins over both.
            const dataMax = Math.max(0.5, ...series.map(sr => Math.max(...sr.samples.map(s => s.level * sr.k))));
            const dataMin = Math.min(...series.map(sr => Math.min(...sr.samples.map(s => s.level * sr.k))));
            // "Fit" mode floats the axis floor just under the lowest visible
            // level, with the same breathing room below as above the peaks
            const fitMin = !!opts.fitMin && dataMin > 0.001 && dataMax - dataMin > 0.001;
            const span = fitMin ? dataMax - dataMin : dataMax;
            const densityDivs = { fine: 9, auto: 5, coarse: 3 };
            let step = (series.length === 1 && opts.graphStep > 0)
                ? opts.graphStep
                : D.niceStep(span, densityDivs[opts.density] || 5);
            while (span / step > 24) step *= 2; // cap runaway gridline counts
            // top of the chart hugs the data (+5%) so peaks stay tall;
            // gridlines still land on round step multiples below it
            const yBottom = fitMin ? Math.max(0, dataMin - span * 0.05) : 0;
            const yTop = fitMin ? dataMax + span * 0.05 : Math.max(step, dataMax * 1.05);
            const x = ts => PAD.l + ((ts - startTs) / totalMs) * innerW;
            const y = v => PAD.t + (1 - (v - yBottom) / (yTop - yBottom)) * innerH;
            const fmtTick = v => {
                if (step >= 1) return String(Math.round(v * 100) / 100);
                return v.toFixed(step >= 0.25 ? 1 : 2);
            };

            let gridHtml = '';
            for (let v = Math.ceil(yBottom / step - 0.001) * step; v <= yTop + step * 0.01; v += step) {
                gridHtml += `<line x1="${PAD.l}" x2="${w - PAD.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)" stroke-dasharray="2 3"/>
                    <text x="${PAD.l - 8}" y="${y(v) + 3}" text-anchor="end" font-size="${tickFont}" fill="var(--text-3)" font-family="var(--font-mono)">${fmtTick(v)}</text>`;
            }
            let xTickHtml = '';
            const xTickCount = w < 480 ? 3 : 5;
            for (let i = 0; i <= xTickCount; i++) {
                const ts = startTs + (i / xTickCount) * totalMs;
                // the end labels hug the edges so they are never cut off
                const anchor = i === xTickCount ? 'end' : i === 0 ? 'start' : 'middle';
                xTickHtml += `<text x="${x(ts)}" y="${h - 8}" text-anchor="${anchor}" font-size="${tickFont}" fill="var(--text-3)" font-family="var(--font-mono)">${D.fmtDateShort(ts)}</text>`;
            }

            let seriesHtml = '', defsHtml = '', markerHtml = '';
            // `threshold` is the level below which the curve is estimated to be
            // detectable but no longer doing anything. Only a single scoped series can
            // carry one — two meds in different units share no horizontal line.
            const threshold = (series.length === 1 && series[0].threshold > 0
                && series[0].threshold < yTop) ? series[0].threshold : null;
            series.forEach((sr, si) => {
                const pathD = sr.samples.map((s, i) => `${i === 0 ? 'M' : 'L'} ${x(s.ts).toFixed(1)} ${y(s.level * sr.k).toFixed(2)}`).join(' ');
                if (series.length === 1) {
                    const areaD = `${pathD} L ${x(endTs).toFixed(1)} ${(PAD.t + innerH).toFixed(1)} L ${x(startTs).toFixed(1)} ${(PAD.t + innerH).toFixed(1)} Z`;
                    if (threshold == null) {
                        defsHtml += `<linearGradient id="ml-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="${sr.color}" stop-opacity="0.32"/>
                            <stop offset="100%" stop-color="${sr.color}" stop-opacity="0"/>
                        </linearGradient>`;
                        seriesHtml += `<path d="${areaD}" fill="url(#ml-grad)"/>`;
                    } else {
                        // One area path, drawn twice through two clips: solid above the
                        // line (estimated to be working), hatched below it (estimated
                        // detectable, not necessarily effective). Never hue alone —
                        // the fill PATTERN is the distinction, so it survives both
                        // colour-blindness and a greyscale print.
                        const yT = y(threshold);
                        defsHtml += `<linearGradient id="ml-grad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stop-color="${sr.color}" stop-opacity="0.34"/>
                                <stop offset="100%" stop-color="${sr.color}" stop-opacity="0.18"/>
                            </linearGradient>
                            <pattern id="ml-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                                <line x1="0" y1="0" x2="0" y2="6" stroke="${sr.color}" stroke-width="1.4" stroke-opacity="0.45"/>
                            </pattern>
                            <clipPath id="ml-clip-hi"><rect x="${PAD.l}" y="${PAD.t}" width="${innerW}" height="${Math.max(0, yT - PAD.t)}"/></clipPath>
                            <clipPath id="ml-clip-lo"><rect x="${PAD.l}" y="${yT}" width="${innerW}" height="${Math.max(0, PAD.t + innerH - yT)}"/></clipPath>`;
                        seriesHtml += `<path d="${areaD}" fill="url(#ml-hatch)" clip-path="url(#ml-clip-lo)"/>
                            <path d="${areaD}" fill="url(#ml-grad)" clip-path="url(#ml-clip-hi)"/>
                            <line x1="${PAD.l}" x2="${w - PAD.r}" y1="${yT}" y2="${yT}"
                                stroke="${sr.color}" stroke-width="1" stroke-dasharray="5 4" opacity="0.85"/>`;
                    }
                }
                // Logged history solid; from the first expected dose on, dashed and
                // fainter, so an estimate is never read as something that happened.
                const lineD = pts => pts.map((s, i) => `${i === 0 ? 'M' : 'L'} ${x(s.ts).toFixed(1)} ${y(s.level * sr.k).toFixed(2)}`).join(' ');
                const keyAttr = `data-key="${escapeHtml(String(sr.key == null ? si : sr.key))}"`;
                if (sr.predFrom == null) {
                    seriesHtml += `<path class="ml-line" ${keyAttr} d="${pathD}" fill="none" stroke="${sr.color}" stroke-width="2" stroke-linejoin="round"/>`;
                } else {
                    const logged = sr.samples.filter(s => s.ts <= sr.predFrom);
                    const ahead = sr.samples.filter(s => s.ts >= sr.predFrom);
                    if (logged.length > 1) seriesHtml += `<path class="ml-line" ${keyAttr} d="${lineD(logged)}" fill="none" stroke="${sr.color}" stroke-width="2" stroke-linejoin="round"/>`;
                    if (ahead.length > 1) seriesHtml += `<path class="ml-line ml-pred" ${keyAttr} d="${lineD(ahead)}" fill="none" stroke="${sr.color}" stroke-width="2" stroke-linejoin="round" stroke-dasharray="6 5" opacity="0.6"/>`;
                }
                if (opts.showDots !== false) {
                    sr.doses.filter(s => s.timestamp >= startTs && s.timestamp <= Math.min(now, endTs)).forEach(s => {
                        const lvl = sr.level(s.timestamp) * sr.k;
                        markerHtml += `<line x1="${x(s.timestamp)}" x2="${x(s.timestamp)}" y1="${PAD.t + innerH}" y2="${y(lvl)}" stroke="${sr.color}" stroke-width="1" stroke-dasharray="1 2" opacity="0.5"/>
                            <circle cx="${x(s.timestamp)}" cy="${PAD.t + innerH - 2}" r="3" fill="${s.estimated ? 'var(--surface)' : sr.color}" stroke="${sr.color}" stroke-width="1.5"/>`;
                    });
                    // expected doses: hollow, dashed ring, fainter than any logged one
                    sr.predicted.filter(s => s.timestamp >= startTs && s.timestamp <= endTs).forEach(s => {
                        markerHtml += `<circle class="ml-pred-dot" ${keyAttr} cx="${x(s.timestamp)}" cy="${PAD.t + innerH - 2}" r="3" fill="var(--bg)" stroke="${sr.color}" stroke-width="1.5" stroke-dasharray="2 1.5" opacity="0.75"/>`;
                    });
                }
            });

            // "…wears off around 4:10 PM". The one number on this chart a person can
            // act on, so it is drawn at the crossing rather than left to be read off.
            if (threshold != null && series[0].crossingTs
                && series[0].crossingTs >= startTs && series[0].crossingTs <= endTs) {
                const cx = x(series[0].crossingTs), cy = y(threshold);
                const label = D.fmtTime(series[0].crossingTs, settings);
                const anchorEnd = cx > w - PAD.r - 70;
                markerHtml += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5"
                        fill="var(--bg)" stroke="${series[0].color}" stroke-width="2"/>
                    <text x="${(anchorEnd ? cx - 8 : cx + 8).toFixed(1)}" y="${(cy - 8).toFixed(1)}"
                        text-anchor="${anchorEnd ? 'end' : 'start'}" font-size="${tickFont}"
                        fill="var(--text-2)" font-family="var(--font-sans)">${escapeHtml(label)}</text>`;
            }

            // legend only when comparing meds, and not when the levels table under the
            // chart already names each one with its colour
            const legendHtml = series.length > 1 && opts.hideLegend ? ''
                : series.length > 1
                ? `<div class="ml-legend">${series.map(sr => `<span><span class="ml-dot" style="background:${sr.color}"></span>${escapeHtml(sr.name)}</span>`).join('')}</div>`
                : threshold != null
                // In words, not by swatch alone. "Shaded" and "hatched" mean nothing
                // to someone who cannot tell the two fills apart at a glance, and the
                // difference between them is the whole claim the chart is making.
                ? `<div class="ml-legend ml-legend-band">
                        <span><span class="ml-swatch solid"></span>estimated to be working</span>
                        <span><span class="ml-swatch hatch"></span>estimated detectable, not necessarily effective</span>
                        ${series[0].thresholdNote ? `<span class="dim-sm">${escapeHtml(series[0].thresholdNote)}</span>` : ''}
                    </div>`
                : '';

            wrap.innerHTML = `
                <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
                    <defs>${defsHtml}</defs>
                    ${gridHtml}${xTickHtml}
                    ${axisLabel ? `<text class="ml-axis-unit" x="4" y="${PAD.t - 8}" text-anchor="start" font-size="${tickFont}" fill="var(--text-3)" font-family="var(--font-sans)">${escapeHtml(axisLabel)}</text>` : ''}
                    ${now >= startTs && now <= endTs ? `<line class="now-line" x1="${x(now)}" x2="${x(now)}" y1="${PAD.t}" y2="${PAD.t + innerH}" stroke="var(--text-3)" stroke-dasharray="3 4" stroke-width="1"/>
                    <text x="${x(now)}" y="${PAD.t - 8}" text-anchor="middle" font-size="${tickFont}" fill="var(--text-3)" font-family="var(--font-sans)">now</text>` : ''}
                    ${seriesHtml}
                    ${markerHtml}
                    <g class="hover-g" style="display:none">
                        <line class="hv-line" y1="${PAD.t}" y2="${PAD.t + innerH}" stroke="var(--border-strong)" stroke-dasharray="2 2"/>
                        ${series.map((sr, si) => `<circle class="hv-dot" data-si="${si}" r="4" fill="var(--bg)" stroke="${sr.color}" stroke-width="2"/>`).join('')}
                    </g>
                </svg>${legendHtml}`;
            // measured once drawn: a different height than the room left for it redraws once
            const lg = /** @type {HTMLElement|null} */ (wrap.querySelector('.ml-legend'));
            const lh = lg ? Math.ceil(lg.offsetHeight) : 0;
            if (Math.abs(lh - legendH) > 1 && wrap.dataset.legendRetry !== '1') {
                wrap.dataset.legendH = String(lh);
                wrap.dataset.legendRetry = '1';
                try { render(); } finally { delete wrap.dataset.legendRetry; }
                return;
            }
            const panInfo = { state: pan, max: panMax, windowMs, msPerPx: totalMs / Math.max(1, innerW * ((wrap.getBoundingClientRect().width || w) / w)), render };
            wrap.insertAdjacentHTML('beforeend', panControlHtml(panInfo));
            setPan(wrap, panInfo);
            // what is on screen, for anything that wants to say so (and for the tests)
            wrap.dataset.from = String(Math.round(startTs));
            wrap.dataset.to = String(Math.round(endTs));
            wrap.dataset.predicted = String(series.reduce((n, sr) => n + sr.predicted.length, 0));

            const tip = tooltipEl(wrap);
            const hoverG = wrap.querySelector('.hover-g');
            const hvLine = wrap.querySelector('.hv-line');
            const hvDots = wrap.querySelectorAll('.hv-dot');
            const showAt = (clientX) => {
                const rect = wrap.getBoundingClientRect();
                const px = (clientX - rect.left) * (w / rect.width);
                const ts = startTs + Math.min(1, Math.max(0, (px - PAD.l) / innerW)) * totalMs;
                hoverG.style.display = '';
                hvLine.setAttribute('x1', x(ts)); hvLine.setAttribute('x2', x(ts));
                let topLevel = 0;
                const rows = series.map((sr, si) => {
                    // nearest sample in this series
                    let best = 0, bd = Infinity;
                    sr.samples.forEach((s, i) => { const dx = Math.abs(s.ts - ts); if (dx < bd) { bd = dx; best = i; } });
                    const s = sr.samples[best];
                    hvDots[si].setAttribute('cx', x(s.ts)); hvDots[si].setAttribute('cy', y(s.level * sr.k));
                    if (s.level * sr.k > topLevel) topLevel = s.level * sr.k;
                    // Three decimals would read as a measurement. These are estimates
                    // from a model, and several of the half-lives behind them carry no
                    // citation at all.
                    const amt = D.fmtAmount(s.level) + ' ' + escapeHtml(sr.unit);
                    const extra = sr.breakdown ? sr.breakdown(s.ts) : '';
                    const expected = sr.predFrom != null && s.ts > sr.predFrom;
                    return series.length === 1
                        ? `<div class="t-val">${amt}</div>${expected ? '<div class="t-label">if you keep to your schedule</div>' : ''}${extra}`
                        : `<div class="t-val"><span class="ml-dot" style="background:${sr.color}"></span>${escapeHtml(sr.name)}: ${amt}${expected ? ' <span class="t-label">(expected)</span>' : ''}</div>`;
                });
                tip.style.display = '';
                tip.innerHTML = `<div class="t-label">${D.fmtDate(ts, settings)} · ${D.fmtTime(ts, settings)}</div>${rows.join('')}`;
                tip.style.left = (x(ts) / w * 100) + '%';
                tip.style.top = (y(topLevel) / h * 100) + '%';
            };
            // touch: tap shows the tooltip and it STAYS until the next tap;
            // tapping outside the chart closes it. Mouse keeps hover behaviour.
            const hideTip = () => { hoverG.style.display = 'none'; tip.style.display = 'none'; };
            const sig = { signal: wrap._ac.signal };
            wrap.addEventListener('pointermove', e => { if (e.pointerType !== 'touch' && !tooltipBusy(wrap, e)) showAt(e.clientX); }, sig);
            wrap.addEventListener('pointerdown', e => { if (!tooltipBusy(wrap, e)) showAt(e.clientX); }, sig);
            wrap.addEventListener('pointerleave', e => {
                if (e.pointerType === 'touch') return;
                hideTip();
            }, sig);
            bindOffTapHide(wrap, hideTip);
            watchResize(wrap, render);
        };
        render();
    }

    // ------------------------------------------------
    // Weight trend
    // ------------------------------------------------
    const RANGE_DAYS = { w: 7, '14': 14, m: 30, '3m': 90, '6m': 180, y: 365, all: Infinity };

    function weight(wrap, opts) {
        const render = () => {
            clearChart(wrap);
            const { weights, unit, goalKg, settings } = opts;
            const range = opts.range || 'm';
            const now = Date.now();
            const days = RANGE_DAYS[range] != null ? RANGE_DAYS[range] : 30;

            const sorted = (weights || []).slice().sort((a, b) => a.timestamp - b.timestamp);
            // Moved back in time by a drag or the arrows: the same number of days, ending
            // earlier. It can go back until the first weight is at the left edge. "All"
            // already shows everything, so it does not move.
            const pan = panFor(wrap, range);
            const windowMs = days === Infinity ? 0 : days * DAY_MS;
            const panMax = days === Infinity || !sorted.length ? 0 : Math.max(0, (now - windowMs) - sorted[0].timestamp);
            pan.offset = Math.min(Math.max(0, pan.offset), panMax);
            const winEnd = now - pan.offset;
            const cutoff = days === Infinity ? 0 : winEnd - windowMs;
            const panInfo = { state: pan, max: panMax, windowMs, msPerPx: 0, render };

            let data = sorted.filter(x => x.timestamp >= cutoff && x.timestamp <= winEnd);
            // anchor the line at the range start using the last point before the window
            const before = sorted.filter(x => x.timestamp < cutoff);
            if (before.length && data.length) {
                const prev = before[before.length - 1];
                const next = data[0];
                const frac = (cutoff - prev.timestamp) / Math.max(1, next.timestamp - prev.timestamp);
                data = [{ timestamp: cutoff, kg: prev.kg + (next.kg - prev.kg) * frac, estimated: true }].concat(data);
            }
            // and, once moved back, close the line at the right edge the same way
            const after = sorted.filter(x => x.timestamp > winEnd);
            if (after.length && data.length) {
                const prev = data[data.length - 1];
                const next = after[0];
                const frac = (winEnd - prev.timestamp) / Math.max(1, next.timestamp - prev.timestamp);
                data = data.concat([{ timestamp: winEnd, kg: prev.kg + (next.kg - prev.kg) * frac, estimated: true }]);
            }
            wrap.dataset.from = String(Math.round(cutoff));
            wrap.dataset.to = String(Math.round(winEnd));

            if (data.length < 2) {
                // Nothing to draw. Say what there is instead of "not enough data": after a
                // break from logging, every weight is older than a short range, and the
                // chart looked broken when it was only looking at the wrong weeks.
                const prev = before.length ? before[before.length - 1] : null;
                if (!sorted.length) {
                    emptyState(wrap, 'No weights yet', 'Log a weight to start the trend');
                } else if (sorted.length < 2) {
                    emptyState(wrap, 'One weight so far', 'Log another to see the trend');
                } else if (prev) {
                    emptyState(wrap, 'No weights in this range', pan.offset > 0
                        ? `The one before it was logged on ${D.fmtDate(prev.timestamp, settings)}`
                        : `Your last weight was logged on ${D.fmtDate(prev.timestamp, settings)}`);
                    wrap.querySelector('.empty').insertAdjacentHTML('beforeend',
                        `<button type="button" class="btn small" data-pan="at" data-at="${Math.round(prev.timestamp)}">Show it</button>`);
                } else {
                    emptyState(wrap, 'Not enough data', 'Log at least two weights for this range');
                }
                // the arrows stay: an empty stretch must not be a dead end
                wrap.insertAdjacentHTML('beforeend', panControlHtml(panInfo));
                panInfo.msPerPx = windowMs / Math.max(1, wrap.clientWidth || 600);
                setPan(wrap, panInfo);
                watchResize(wrap, render);
                return;
            }

            const w = Math.max(280, wrap.clientWidth || 600);
            const h = wrap.clientHeight || 260;
            const PAD = { t: plotTop(wrap, pan, 16), r: 14, b: 26, l: 46 };
            const innerW = w - PAD.l - PAD.r, innerH = h - PAD.t - PAD.b;

            const tickFont = w < 520 ? 12 : 10;
            const val = kg => D.weightValue(kg, unit);
            const xs = data.map(d => d.timestamp);
            const ys = data.map(d => val(d.kg));
            const xMin = Math.min(...xs), xMax = Math.max(...xs);
            let yMin = Math.min(...ys), yMax = Math.max(...ys);
            const goalVal = goalKg != null ? val(goalKg) : null;
            const yPad = Math.max((yMax - yMin) * 0.18, 0.4);
            const yLo = yMin - yPad, yHi = yMax + yPad;

            const x = t => PAD.l + ((t - xMin) / Math.max(1, xMax - xMin)) * innerW;
            const y = v => PAD.t + (1 - (v - yLo) / Math.max(0.001, yHi - yLo)) * innerH;

            // smooth path
            let pathD = `M ${x(data[0].timestamp).toFixed(1)} ${y(val(data[0].kg)).toFixed(1)}`;
            for (let i = 1; i < data.length; i++) {
                const px = x(data[i - 1].timestamp), py = y(val(data[i - 1].kg));
                const cx = x(data[i].timestamp), cy = y(val(data[i].kg));
                const mx = (px + cx) / 2;
                pathD += ` Q ${px.toFixed(1)} ${py.toFixed(1)} ${mx.toFixed(1)} ${((py + cy) / 2).toFixed(1)} T ${cx.toFixed(1)} ${cy.toFixed(1)}`;
            }
            const areaD = `${pathD} L ${x(data[data.length - 1].timestamp).toFixed(1)} ${PAD.t + innerH} L ${x(data[0].timestamp).toFixed(1)} ${PAD.t + innerH} Z`;

            const ticks = 4;
            let gridHtml = '';
            for (let i = 0; i <= ticks; i++) {
                const v = yLo + (i / ticks) * (yHi - yLo);
                gridHtml += `<line x1="${PAD.l}" x2="${w - PAD.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)" stroke-dasharray="2 3"/>
                    <text x="${PAD.l - 8}" y="${y(v) + 3}" text-anchor="end" font-size="${tickFont}" fill="var(--text-3)" font-family="var(--font-mono)">${v.toFixed(1)}</text>`;
            }
            const xTickCount = Math.min(w < 480 ? 3 : 5, data.length);
            let xTickHtml = '';
            for (let i = 0; i < xTickCount; i++) {
                const d = data[Math.round(i * (data.length - 1) / Math.max(1, xTickCount - 1))];
                const anchor = xTickCount > 1 && i === xTickCount - 1 ? 'end' : xTickCount > 1 && i === 0 ? 'start' : 'middle';
                xTickHtml += `<text x="${x(d.timestamp)}" y="${h - 8}" text-anchor="${anchor}" font-size="${tickFont}" fill="var(--text-3)" font-family="var(--font-mono)">${D.fmtDateShort(d.timestamp)}</text>`;
            }

            let goalHtml = '';
            if (goalVal != null && goalVal >= yLo && goalVal <= yHi) {
                goalHtml = `<line x1="${PAD.l}" x2="${w - PAD.r}" y1="${y(goalVal)}" y2="${y(goalVal)}" stroke="var(--success)" stroke-dasharray="3 4" stroke-width="1"/>
                    <text x="${w - PAD.r}" y="${y(goalVal) - 4}" text-anchor="end" font-size="${tickFont}" fill="var(--success)" font-family="var(--font-sans)">GOAL ${goalVal.toFixed(1)}</text>`;
            }

            const dotHtml = data.map((d, i) =>
                `<circle data-i="${i}" cx="${x(d.timestamp)}" cy="${y(val(d.kg))}" r="3" fill="var(--bg)" stroke="var(--accent)" stroke-width="2"${d.estimated ? ' stroke-dasharray="2 2"' : ''}/>`).join('');

            wrap.innerHTML = `
                <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
                    <defs><linearGradient id="wt-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.25"/>
                        <stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/>
                    </linearGradient></defs>
                    ${gridHtml}${xTickHtml}${goalHtml}
                    <path d="${areaD}" fill="url(#wt-grad)"/>
                    <path d="${pathD}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                    ${dotHtml}
                    <line class="hv-line" y1="${PAD.t}" y2="${PAD.t + innerH}" stroke="var(--border-strong)" stroke-dasharray="2 2" style="display:none"/>
                </svg>`;
            // the line spans from its first point to its last, which once moved is the window
            panInfo.msPerPx = Math.max(1, xMax - xMin) / Math.max(1, innerW * ((wrap.getBoundingClientRect().width || w) / w));
            wrap.insertAdjacentHTML('beforeend', panControlHtml(panInfo));
            setPan(wrap, panInfo);

            const tip = tooltipEl(wrap);
            const hvLine = wrap.querySelector('.hv-line');
            const showAt = clientX => {
                const rect = wrap.getBoundingClientRect();
                const px = (clientX - rect.left) * (w / rect.width);
                let best = 0, bd = Infinity;
                data.forEach((d, i) => { const dx = Math.abs(px - x(d.timestamp)); if (dx < bd) { bd = dx; best = i; } });
                const d = data[best];
                hvLine.style.display = '';
                hvLine.setAttribute('x1', x(d.timestamp)); hvLine.setAttribute('x2', x(d.timestamp));
                tip.style.display = '';
                const deltaTxt = best > 0 ? (() => {
                    const diff = d.kg - data[best - 1].kg;
                    if (Math.abs(diff) < 0.05) return '';
                    return `<div class="t-label">${diff > 0 ? '+' : '−'}${D.fmtWeight(Math.abs(diff), unit, true)} vs prev</div>`;
                })() : '';
                tip.innerHTML = `<div class="t-label">${D.fmtDate(d.timestamp, settings)} · ${D.fmtTime(d.timestamp, settings)}${d.estimated ? ' · est' : ''}</div><div class="t-val">${D.fmtWeight(d.kg, unit, true)}</div>${deltaTxt}`;
                tip.style.left = (x(d.timestamp) / w * 100) + '%';
                tip.style.top = (y(val(d.kg)) / h * 100) + '%';
            };
            const hideTip = () => { hvLine.style.display = 'none'; tip.style.display = 'none'; };
            const sig = { signal: wrap._ac.signal };
            wrap.addEventListener('pointermove', e => { if (e.pointerType !== 'touch' && !tooltipBusy(wrap, e)) showAt(e.clientX); }, sig);
            wrap.addEventListener('pointerdown', e => { if (!tooltipBusy(wrap, e)) showAt(e.clientX); }, sig);
            wrap.addEventListener('pointerleave', e => {
                if (e.pointerType === 'touch') return;
                hideTip();
            }, sig);
            bindOffTapHide(wrap, hideTip);
            watchResize(wrap, render);
        };
        render();
    }

    window.Charts = { medLevel, weight, AUTO_PROJ };
})();
