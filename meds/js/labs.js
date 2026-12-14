// ================================================
// labs.js — blood test results: what can be measured, unit conversion, and the
// calibration that turns a few of the person's own results into an estimate
// between tests. Pure functions; the page is labs-view.js, the form modals-labs.js.
//
// Why calibration and not prediction: the dose model knows how much of a medicine
// is on board (mg, IU), never a blood concentration. How an amount on board turns
// into a concentration differs a lot from person to person, so it is measured from
// that person's results instead of assumed:
//
//     estimate(t) = baseline + ratio × amountOnBoard(t)
//
// `baseline` is the mean of results taken with nothing on board (0 when there are
// none). Each result taken while something is on board gives one ratio. The estimate
// is drawn as a band from the smallest ratio to the largest: the spread is the
// person's own, nothing is added to it.
// ================================================
(function () {
    'use strict';

    const DAY = 86400000;
    /** Results needed while the medicine is on board before any estimate is drawn. */
    const MIN_ON_RESULTS = 2;
    /** An estimate goes no further than this past the newest result. */
    const WINDOW_DAYS = 30;
    /** An amount on board under this share of the peak counts as nothing on board. */
    const ZERO_FRACTION = 0.02;
    /**
     * A result taken with less on board than this share of the most any of the
     * analyte's on-medicine results had is left out of the ratio band. The ratio divides
     * by the amount on board, so a near-zero amount turns a small lab or timing error
     * into a huge ratio, and one such result would blow the band wide open. It is still
     * shown as a dot.
     */
    const MIN_AMOUNT_SHARE = 0.25;

    // Each analyte's units, as "canonical units per one of this unit". The canonical
    // unit is the one Australian labs mostly report, and the form's default.
    // Mass units are converted through the molecular weight (MW, g/mol):
    //     1 ng/L = 1 / MW nmol/L = 1000 / MW pmol/L
    /**
     * @typedef {Object} Analyte
     * @property {string} key
     * @property {string} name
     * @property {string} canonical
     * @property {Object<string, number>} units   canonical units per one of each unit
     * @property {string} [driverSubstance]  modelled from the amount of this substance on board
     * @property {string} [driverPreset]     modelled from meds made from this preset
     * @property {RegExp} [driverName]        or meds whose name, generic name or other names match
     * @property {string} [driverUnit]        only driver meds in this unit are added up
     * @property {string[]} relatedSubstances meds whose dose changes are marked on the chart
     * @property {string} [notModelled]       why there is no estimate, in a sentence
     */
    /** @type {Object<string, Analyte>} */
    const ANALYTES = {
        estradiol: {
            key: 'estradiol', name: 'Estradiol', canonical: 'pmol/L',
            // MW 272.38: 1 pg/mL = 1 ng/L = 1000 / 272.38 pmol/L = 3.671 pmol/L
            units: { 'pmol/L': 1, 'pg/mL': 3.671 },
            driverSubstance: 'estradiol',
            relatedSubstances: ['estradiol'],
        },
        'vitamin-d': {
            key: 'vitamin-d', name: 'Vitamin D (25-hydroxyvitamin D)', canonical: 'nmol/L',
            // MW 400.64 (25-hydroxyvitamin D3): 1 ng/mL = 1000 / 400.64 nmol/L = 2.496 nmol/L
            units: { 'nmol/L': 1, 'ng/mL': 2.496 },
            driverPreset: 'vitamin-d3',
            // a med typed in by hand rather than picked from the presets
            driverName: /vitamin d|cholecalciferol|colecalciferol/i,
            // amounts in different units cannot be added: only meds in this one count
            driverUnit: 'IU',
            relatedSubstances: [],
        },
        testosterone: {
            key: 'testosterone', name: 'Testosterone', canonical: 'nmol/L',
            // MW 288.42: 1 ng/dL = 10 ng/L = 10 / 288.42 nmol/L = 0.03467 nmol/L
            units: { 'nmol/L': 1, 'ng/dL': 0.03467 },
            relatedSubstances: ['estradiol', 'spironolactone', 'cyproterone', 'bicalutamide', 'testosterone'],
            notModelled: 'This page can’t estimate testosterone between tests: how much a medicine lowers it is the body’s response, not an amount of medicine, and it differs too much between people. Your results are shown against your dose changes.',
        },
        prolactin: {
            key: 'prolactin', name: 'Prolactin', canonical: 'mIU/L',
            units: { 'mIU/L': 1 },
            relatedSubstances: ['estradiol', 'cyproterone'],
        },
        potassium: {
            key: 'potassium', name: 'Potassium', canonical: 'mmol/L',
            units: { 'mmol/L': 1 },
            relatedSubstances: ['spironolactone'],
        },
    };
    /** Catalogue order, then 'other' (a free name and unit). */
    const ORDER = ['estradiol', 'vitamin-d', 'testosterone', 'prolactin', 'potassium'];
    const NOT_MODELLED = 'This page can’t estimate this between tests. Your results are shown against your dose changes.';

    /** @param {string} key @returns {Analyte|null} */
    const analyte = key => (Object.prototype.hasOwnProperty.call(ANALYTES, key) ? ANALYTES[key] : null);

    /** The units offered for an analyte, canonical first; [] for 'other'. */
    const unitsFor = key => { const a = analyte(key); return a ? Object.keys(a.units) : []; };

    /** Is the analyte estimated from doses at all? */
    const isDriven = key => { const a = analyte(key); return !!(a && (a.driverSubstance || a.driverPreset)); };

    /** Why an analyte has no estimate, in a sentence. */
    const notModelledText = key => { const a = analyte(key); return (a && a.notModelled) || NOT_MODELLED; };

    /**
     * A value in one unit, in another. Same unit: the value. Units the analyte does not
     * list (or any change of unit for 'other'): null, never a guess.
     * @param {number} value
     * @param {string} from
     * @param {string} to
     * @param {string} key
     * @returns {number|null}
     */
    function convert(value, from, to, key) {
        const v = Number(value);
        if (!isFinite(v)) return null;
        if (from === to) return v;
        const a = analyte(key);
        if (!a || !(from in a.units) || !(to in a.units)) return null;
        return v * a.units[from] / a.units[to];
    }

    /** A value in the analyte's canonical unit, or null. */
    function toCanonical(value, unit, key) {
        const a = analyte(key);
        return a ? convert(value, unit, a.canonical, key) : null;
    }

    /** @param {LabResult} rec */
    function displayName(rec) {
        const a = rec && analyte(rec.analyte);
        if (a) return a.name;
        return (rec && (rec.name || (rec.analyte !== 'other' ? rec.analyte : ''))) || 'Other test';
    }

    /** Results that belong on one card: the same analyte, or the same name for 'other'. */
    function groupKey(rec) {
        if (analyte(rec.analyte)) return rec.analyte;
        return 'other:' + displayName(rec).trim().toLowerCase();
    }

    /**
     * Above, below or inside the lab's own range, when one was entered.
     * @param {LabResult} rec
     * @returns {'high'|'low'|'in'|null}
     */
    function flag(rec) {
        const lo = rec.refLow, hi = rec.refHigh;
        const hasLo = typeof lo === 'number' && isFinite(lo), hasHi = typeof hi === 'number' && isFinite(hi);
        if (!hasLo && !hasHi) return null;
        if (hasHi && rec.value > hi) return 'high';
        if (hasLo && rec.value < lo) return 'low';
        return 'in';
    }

    // ---------- which medicines ----------

    /** Substance ids a med delivers. */
    function substancesOf(med, userSubstances) {
        const D = window.MedData;
        if (!D || typeof D.resolveIngredients !== 'function') return [];
        return D.resolveIngredients(med, userSubstances).map(i => i.substanceId);
    }

    /**
     * Meds whose doses drive the analyte's estimate.
     * @param {string} key
     * @param {Med[]} meds
     * @param {object[]} [userSubstances]
     * @returns {Med[]}
     */
    function driverMeds(key, meds, userSubstances) {
        return driverSplit(key, meds, userSubstances).used;
    }

    /**
     * Driver meds, split into the ones the estimate adds up and the ones it leaves out
     * because their unit differs (IU and mcg of vitamin D cannot be summed as they are).
     * Without a `driverUnit` the reference is the first driver's unit.
     * @param {string} key
     * @param {Med[]} meds
     * @param {object[]} [userSubstances]
     * @returns {{used:Med[], skipped:Med[], unit:string|null}}
     */
    function driverSplit(key, meds, userSubstances) {
        const a = analyte(key);
        if (!a) return { used: [], skipped: [], unit: null };
        const named = m => !!a.driverName && [m.name, m.generic].concat(Array.isArray(m.aka) ? m.aka : [])
            .some(n => typeof n === 'string' && a.driverName.test(n));
        const all = (meds || []).filter(m => m && (
            (a.driverPreset && (m.presetId === a.driverPreset || named(m)))
            || (a.driverSubstance && substancesOf(m, userSubstances).includes(a.driverSubstance))));
        // The substance load is already in mg of the substance for every product.
        if (a.driverSubstance) return { used: all, skipped: [], unit: 'mg' };
        const unit = a.driverUnit || (all[0] ? all[0].unit : null);
        return { used: all.filter(m => m.unit === unit), skipped: all.filter(m => m.unit !== unit), unit };
    }

    /** Meds whose dose changes are marked on the analyte's chart (drivers included). */
    function relatedMeds(key, meds, userSubstances) {
        const a = analyte(key);
        if (!a) return [];
        const split = driverSplit(key, meds, userSubstances);
        const drivers = new Set(split.used.concat(split.skipped).map(m => m.id));
        return (meds || []).filter(m => m && (drivers.has(m.id)
            || substancesOf(m, userSubstances).some(id => a.relatedSubstances.includes(id))));
    }

    /**
     * The amount on board that drives an analyte, as a function of time, or null for an
     * analyte that is not estimated. Estradiol: mg of estradiol from every product, as the
     * substance chart works it out. Vitamin D: IU on board from the vitamin D3 meds.
     * @param {string} key
     * @param {{meds:Med[], shots:Dose[], substances?:object[]}} state
     * @returns {((t:number) => number)|null}
     */
    function modelFor(key, state) {
        const a = analyte(key);
        if (!a || !state) return null;
        const meds = state.meds || [], shots = state.shots || [];
        if (a.driverSubstance) {
            const PK = window.PK;
            const row = PK ? PK.buildLoad(meds, shots, { userSubstances: state.substances }).get(a.driverSubstance) : null;
            return t => (row ? PK.levelAt(row, t) : 0);
        }
        if (a.driverPreset) {
            const D = window.MedData;
            // Only the meds in the one unit (driverSplit): IU and mcg are never added together.
            const list = driverMeds(key, meds, state.substances)
                .map(m => ({ m, doses: shots.filter(x => x.medId === m.id) }));
            return t => list.reduce((sum, x) => sum + (D.medLevelAt(x.doses, x.m, t) || 0), 0);
        }
        return null;
    }

    /**
     * The highest amount on board between two times, sampled (plus any extra times
     * given). Used to decide what "nothing on board" means for this person's doses.
     * @param {(t:number) => number} modelAt
     * @param {number} from
     * @param {number} to
     * @param {number[]} [extra]
     * @param {number} [n]
     */
    function peakOf(modelAt, from, to, extra, n) {
        let best = 0;
        const steps = n || 400;
        if (isFinite(from) && isFinite(to) && to > from) {
            for (let i = 0; i <= steps; i++) best = Math.max(best, modelAt(from + (to - from) * i / steps) || 0);
        }
        for (const t of extra || []) best = Math.max(best, modelAt(t) || 0);
        return best;
    }

    // ---------- calibration ----------

    /**
     * Fit baseline and ratios to the person's results.
     * @param {Array<{t:number, v:number}>} results  canonical values and draw times
     * @param {(t:number) => number} modelAt          amount on board at t
     * @param {{peak?:number, now?:number}} [opts]    peak: the highest amount on board
     *        over the dose history (default: the highest at the result times);
     *        now: an estimate never runs past it
     * @returns {LabCalibration}
     */
    function calibrate(results, modelAt, opts) {
        const o = opts || {};
        const pts = (results || []).filter(r => r && isFinite(r.t) && isFinite(r.v))
            .map(r => ({ t: r.t, v: r.v, m: Math.max(0, modelAt(r.t) || 0) }))
            .sort((a, b) => a.t - b.t);
        const peak = o.peak != null ? o.peak : pts.reduce((b, p) => Math.max(b, p.m), 0);
        const zeroBelow = Math.max(peak * ZERO_FRACTION, 1e-9);
        const base = pts.filter(p => p.m <= zeroBelow);
        const on = pts.filter(p => p.m > zeroBelow);
        // see MIN_AMOUNT_SHARE: a result with too little on board is left out of the band
        const mostOn = on.reduce((b, p) => Math.max(b, p.m), 0);
        const used = on.filter(p => p.m >= mostOn * MIN_AMOUNT_SHARE);
        const baseline = base.length ? base.reduce((s, p) => s + p.v, 0) / base.length : 0;
        const ratios = used.map(p => (p.v - baseline) / p.m);
        const from = pts.length ? pts[0].t : null;
        let to = pts.length ? pts[pts.length - 1].t + WINDOW_DAYS * DAY : null;
        if (to != null && o.now != null) to = Math.min(to, o.now);
        return {
            baseline, nBaseline: base.length, ratios, nOn: used.length, nLowAmount: on.length - used.length,
            canEstimate: used.length >= MIN_ON_RESULTS, from, to, zeroBelow,
        };
    }

    /**
     * The estimated range at one moment, in canonical units, or null outside the
     * window (before the first result, or past `cal.to`) or with too few results.
     * @param {LabCalibration} cal
     * @param {(t:number) => number} modelAt
     * @param {number} t
     * @returns {{lo:number, hi:number}|null}
     */
    function estimateAt(cal, modelAt, t) {
        if (!cal || !cal.canEstimate || cal.from == null || t < cal.from || t > cal.to) return null;
        const m = Math.max(0, modelAt(t) || 0);
        const rLo = Math.min(...cal.ratios), rHi = Math.max(...cal.ratios);
        return { lo: Math.max(0, cal.baseline + rLo * m), hi: Math.max(0, cal.baseline + rHi * m) };
    }

    /**
     * The band across the whole window, for drawing. Steps of at most `maxStepH` hours
     * (fewer on a short window), so a daily dose's rise and fall is never lost between
     * samples however long the history is.
     * @param {LabCalibration} cal
     * @param {(t:number) => number} modelAt
     * @param {{maxPoints?:number, maxStepH?:number}} [opts]
     * @returns {Array<{t:number, lo:number, hi:number}>}
     */
    function estimateSeries(cal, modelAt, opts) {
        if (!cal || !cal.canEstimate || cal.from == null || !(cal.to > cal.from)) return [];
        const o = opts || {};
        const span = cal.to - cal.from;
        const step = Math.min(span / (o.maxPoints || 600), (o.maxStepH || 3) * 3600000);
        const out = [];
        for (let t = cal.from; ; t += step) {
            const at = Math.min(t, cal.to);
            const e = estimateAt(cal, modelAt, at);
            if (e) out.push({ t: at, lo: e.lo, hi: e.hi });
            if (at >= cal.to) break;
        }
        return out;
    }

    // ---------- dose changes ----------

    /**
     * When each med started, changed dose and stopped, for the chart's markers.
     * @param {Med[]} meds
     * @param {Dose[]} shots
     * @returns {Array<{t:number, medId:string, kind:'start'|'change'|'stop', dose:number|null, prev:number|null}>}
     */
    function doseChanges(meds, shots) {
        /** @type {Array<{t:number, medId:string, kind:'start'|'change'|'stop', dose:number|null, prev:number|null}>} */
        const out = [];
        for (const m of meds || []) {
            const list = (shots || []).filter(x => x.medId === m.id && isFinite(x.timestamp))
                .sort((a, b) => a.timestamp - b.timestamp);
            let prev = null;
            list.forEach((x, i) => {
                const d = x.dose == null ? null : Number(x.dose);
                if (i === 0) out.push({ t: x.timestamp, medId: m.id, kind: 'start', dose: d, prev: null });
                else if (d != null && prev != null && Math.abs(d - prev) > 1e-9) {
                    out.push({ t: x.timestamp, medId: m.id, kind: 'change', dose: d, prev });
                }
                if (d != null) prev = d;
            });
            if (m.stoppedAt && isFinite(m.stoppedAt)) out.push({ t: m.stoppedAt, medId: m.id, kind: 'stop', dose: null, prev });
        }
        return out.sort((a, b) => a.t - b.t);
    }

    window.Labs = {
        ANALYTES, ORDER, MIN_ON_RESULTS, WINDOW_DAYS, ZERO_FRACTION, MIN_AMOUNT_SHARE, driverSplit,
        analyte, unitsFor, isDriven, notModelledText, convert, toCanonical, displayName, groupKey, flag,
        driverMeds, relatedMeds, modelFor, peakOf, calibrate, estimateAt, estimateSeries, doseChanges,
    };
})();
