// ================================================
// home-cards.js — the cards on Home that are not charts of their own:
//                 the Viewing control, the weight card, the level card's
//                 short lines, and the all-meds supply list
// ================================================
// views.js builds Home and decides which cards show; the cards live here so that
// file stays about pages. Everything here returns HTML from state and draws nothing.
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml } = window.UI;
    const S = () => window.Store;

    // From this width the level card and the weight card show their full charts
    // unless the person chose otherwise in Settings, Home screen.
    const WIDE_PX = 900;
    const wide = () => window.innerWidth >= WIDE_PX;

    /** How the level card shows on Home on this device: 'mini' | 'full'. */
    function levelMode(set) {
        return set.homeLevels === 'mini' || set.homeLevels === 'full' ? set.homeLevels : wide() ? 'full' : 'mini';
    }
    /** How the weight card shows its trend on this device: 'spark' | 'full'. */
    function weightMode(set) {
        return set.homeWeight === 'spark' || set.homeWeight === 'full' ? set.homeWeight : wide() ? 'full' : 'spark';
    }

    /** A line through `values`, scaled to its own range, as an inline SVG. */
    function sparkSvg(values, opts) {
        const o = Object.assign({ w: 120, h: 34, color: 'var(--accent)', dashed: false, label: '' }, opts || {});
        const pts = values.filter(v => Number.isFinite(v));
        if (pts.length < 2) return '';
        const lo = o.zero ? 0 : Math.min(...pts), hi = Math.max(...pts);
        const span = hi - lo || 1;
        const pad = 3;
        const step = (o.w - 2 * pad) / (values.length - 1);
        const line = values.map((v, i) => Number.isFinite(v)
            ? `${(pad + i * step).toFixed(1)},${(o.h - pad - ((v - lo) / span) * (o.h - 2 * pad)).toFixed(1)}` : null)
            .filter(Boolean).join(' ');
        return `<svg class="spark" viewBox="0 0 ${o.w} ${o.h}" preserveAspectRatio="none" width="${o.w}" height="${o.h}"
            role="img" aria-label="${escapeHtml(o.label)}"><polyline fill="none" stroke="${o.color}" stroke-width="1.8"
            stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"${o.dashed ? ' stroke-dasharray="3 3"' : ''} points="${line}"/></svg>`;
    }

    // ------------------------------------------------ Viewing
    /**
     * The one med selector on Home: all meds, or one.
     * Meds being taken, plus the selected one even when it is stopped (otherwise
     * choosing a stopped med on the Meds page would leave nothing selected here).
     */
    function viewingHtml(d, allMode) {
        const meds = d.s.meds.filter(m => !m.stoppedAt || m.id === d.s.activeMedId);
        const today = new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
        if (meds.length < 2) return `<div class="home-bar"><span></span><span class="home-date">${escapeHtml(today)}</span></div>`;
        const sel = allMode ? '' : d.s.activeMedId;
        return `<div class="home-bar">
            <label class="viewing"><span class="viewing-k">Viewing</span>
                <select data-viewing aria-label="Viewing: which medications Home shows">
                    <option value=""${sel === '' ? ' selected' : ''}>All meds</option>
                    ${meds.map(m => `<option value="${escapeHtml(m.id)}"${sel === m.id ? ' selected' : ''}>${escapeHtml(m.name)}${m.stoppedAt ? ' (stopped)' : ''}</option>`).join('')}
                </select>
            </label>
            <span class="home-date">${escapeHtml(today)}</span>
        </div>`;
    }

    // ------------------------------------------------ Weight
    /**
     * The weight card: the latest weight, the change and the goal, and its trend: a
     * small line, or the full chart with its ranges. `open` overrides the mode for
     * this visit (the card's own Chart / Less button).
     */
    function weightCardHtml(d, open) {
        const set = d.s.settings;
        const unit = set.weightUnit;
        const mode = open == null ? weightMode(set) : open ? 'full' : 'spark';
        const trendOn = set.showWeight !== false;
        let delta = '';
        if (d.latest && d.startKg != null && Math.abs(d.totalChange) > 0.04) {
            const dir = d.changeDir(d.totalChange);
            const gained = d.totalChange > 0;
            // coloured by whether it moved TOWARD the goal, not by which way it moved;
            // with no goal set there is nothing to be good or bad about
            const tone = dir > 0 ? 'pos' : dir < 0 ? 'neg' : 'neutral';
            delta = `<div class="stat-delta ${tone}">
                ${gained ? Icons.arrowUp : Icons.arrowDn} ${D.fmtWeight(Math.abs(d.totalChange), unit, true)} ${gained ? 'gained' : 'lost'}${
                d.goalReached ? ' <span class="dim-sm">· goal reached</span>'
                    : d.toGo != null && d.toGo > 0.04 ? ` <span class="dim-sm">· ${D.fmtWeight(d.toGo, unit, true)} to go</span>` : ''}
            </div>`;
        }
        // the last 8 weeks, or every weight when there are fewer
        const since = (d.latest ? d.latest.timestamp : Date.now()) - 56 * 86400000;
        const recent = d.weights.filter(w => w.timestamp >= since);
        const pts = (recent.length >= 2 ? recent : d.weights).map(w => D.weightValue(w.kg, unit));
        const spark = trendOn && mode === 'spark' ? sparkSvg(pts, { w: 160, h: 46, label: 'Weight over the last weeks' }) : '';
        const canChart = trendOn && d.weights.length >= 1;
        return `<div class="card weight-card" data-home-card="weight">
            <div class="card-head">
                <div class="card-title">Weight</div>
                <span class="card-acts">
                    ${canChart ? `<button type="button" class="btn small text" data-action="weight-open" aria-expanded="${mode === 'full'}">${mode === 'full' ? 'Less' : 'Chart'}</button>` : ''}
                    <button type="button" class="btn small ghost" data-action="log-weight">${Icons.plus} Log weight</button>
                </span>
            </div>
            <div class="weight-top">
                <div>
                    <div class="stat-value lg">${d.latest ? D.fmtWeight(d.latest.kg, unit) : '—'}<span class="unit">${D.unitLabel(unit)}</span></div>
                    ${d.latestStale ? `<div class="dim-sm" data-weight-asof>as of ${D.fmtDateShort(d.latest.timestamp)}</div>` : ''}
                    ${delta}
                    ${d.bmi != null ? `<div class="stat-delta ${d.bmiBand ? d.bmiBand.tone : 'neutral'}">
                        BMI ${d.bmi.toFixed(1)}${d.bmiBand ? ` <span class="dim-sm">· ${escapeHtml(d.bmiBand.label)}</span>` : ''}
                        <button class="link bmi-info" data-action="bmi-info" title="What BMI does and does not tell you">?</button>
                    </div>` : ''}
                </div>
                ${spark ? `<div class="weight-spark">${spark}</div>` : ''}
            </div>
            ${d.goalKg != null && d.startKg != null ? `
                <div class="progress-track"><div class="progress-fill" style="width:${d.progress}%"></div></div>
                <div class="progress-ends"><span>${D.fmtWeight(d.startKg, unit, true)}</span><span>${d.progress.toFixed(0)}%</span><span>goal ${D.fmtWeight(d.goalKg, unit, true)}</span></div>` : ''}
            ${trendOn && mode === 'full' ? `
                <div class="range-tabs weight-ranges">
                    ${[['w', '7d'], ['14', '14d'], ['m', '1M'], ['3m', '3M'], ['6m', '6M'], ['y', '1Y'], ['all', 'All']].map(([k, l]) =>
                        `<button class="${set.weightRange === k ? 'active' : ''}" data-action="weight-range" data-range="${k}">${l}</button>`).join('')}
                </div>
                <div class="chart-wrap tall" id="weightChart"></div>` : ''}
        </div>`;
    }

    // ------------------------------------------------ Level: short lines
    /** "today", "tomorrow", "Mon", "in 12 days": the day of a timestamp, in words. */
    function dayWords(ts, now) {
        const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
        const d1 = new Date(ts); d1.setHours(0, 0, 0, 0);
        const days = Math.round((d1.getTime() - d0.getTime()) / 86400000);
        if (days <= 0) return 'today';
        if (days === 1) return 'tomorrow';
        if (days < 7) return new Date(ts).toLocaleDateString('en', { weekday: 'short' });
        return `in ${days} days`;
    }

    /** One word or phrase for where a med's level is going. */
    function levelWord(m, log, nd, now) {
        if (!log.length) return 'no doses yet';
        if (m.stoppedAt) return 'stopped, fading';
        if (D.isPRN(m)) return 'as needed';
        if (!nd) return 'no next dose';
        const ts = new Date(nd.date).getTime();
        if (D.lateDoseStatus(m, nd)) return 'dose overdue';
        if (ts <= now) return 'dose due now';
        const freq = D.freqOf(m);
        if (freq > 1.05) {
            const verb = m.type === 'patch' ? 'change' : m.type === 'injection' || !m.type ? 'next injection' : 'next dose';
            return `${verb} due ${dayWords(ts, now)}`;
        }
        // Taken every day or more often: a level settles after about four or five
        // half-lives of regular doses, and before that it is still rising.
        const first = log[log.length - 1];
        const hl = Number(m.halfLife) || 0;
        if (hl > 0 && first && now - first.timestamp < 4 * hl * 86400000) return 'building up';
        return 'steady';
    }

    /**
     * The numbers beside a med's short line: its estimated level now and the next
     * extreme ahead: the peak while it is still rising, the low once it is falling
     * ("19.7 mg now · peak 32.3 mg 11:34 AM", "46.3 mcg now · low 31 mcg tomorrow 9:00 AM").
     * The same figures as the table under the full chart (Views.levelFigures); an
     * amount too small to matter is left out, as the table leaves it out.
     */
    function levelFiguresText(m, set) {
        const V = window.Views;
        const f = V && V.levelFigures ? V.levelFigures(m) : null;
        if (!f) return '';
        const amt = v => `${D.fmtAmount(v)} ${V.levelUnit(m, v)}`.trim();
        const parts = [];
        if (f.shown(f.now)) parts.push(`${amt(f.now)} now`);
        // as-needed: no next dose, so nothing ahead to name
        if (f.next && !D.isPRN(m) && f.shown(f.next.v)) parts.push(`${f.next.kind} ${amt(f.next.v)} ${V.atText(f.next.ts, set)}`);
        return parts.join(' · ');
    }

    /**
     * The level card's short form: one row per med with a small line of its estimated
     * level over the last days and a word for where it is going. The full chart is
     * one tap away (Details), with its ranges, table and options.
     * @param {Med[]} meds the meds in view that have a half-life
     */
    function levelMiniHtml(meds, set) {
        const now = Date.now();
        const rows = meds.map(m => {
            const log = S().medDoses(m.id);
            // the slot Due now shows, so "dose due now" and "dose overdue" agree with it
            const nd = m.stoppedAt || D.isPRN(m) ? null : window.DueNow.slotNd(m, now);
            const freq = D.isPRN(m) ? 7 : D.freqOf(m);
            // about three doses' worth, between 3 days and 4 weeks
            const days = Math.max(3, Math.min(28, (Number(freq) || 1) * 3));
            const from = now - days * 86400000, N = 48;
            const vals = log.length ? Array.from({ length: N }, (_, i) => D.medLevelAt(log, m, from + (i / (N - 1)) * (now - from))) : [];
            const word = levelWord(m, log, nd, now);
            const figs = levelFiguresText(m, set);
            const color = m.stoppedAt ? 'var(--text-4)' : (m.color || '#5fc8c8');
            return `<div class="lvl-mini-row${m.stoppedAt ? ' is-stopped' : ''}" data-lvl-mini="${escapeHtml(m.id)}">
                <span class="ml-dot" style="background:${escapeHtml(m.stoppedAt ? '#666a75' : (m.color || '#5fc8c8'))}"></span>
                <span class="lvl-mini-text"><span class="lvl-mini-name">${escapeHtml(m.name)}</span>
                    <span class="lvl-mini-word">${escapeHtml(word)}</span></span>
                <span class="lvl-mini-spark">${sparkSvg(vals, { w: 112, h: 30, color: escapeHtml(color), dashed: !!m.stoppedAt, zero: true,
                    label: `${m.name}: estimated level over the last ${Math.round(days)} days` })}</span>
                ${figs ? `<span class="lvl-mini-figs" data-lvl-figs>${escapeHtml(figs)}</span>` : ''}
            </div>`;
        });
        return rows.length ? `<div class="lvl-mini">${rows.join('')}</div>`
            : '<div class="empty pad-sm"><div class="em-sub">No medication with a half-life to estimate</div></div>';
    }

    // ------------------------------------------------ Supply, every med
    /**
     * What is left of one med, and about how long it lasts at its schedule. PRN has
     * no rate, so no days: only the count.
     * @returns {{left:number, days:number|null, low:boolean}|null} null without supply records
     */
    function runway(med) {
        const containers = S().medContainers(med.id);
        if (!containers.length) return null;
        const left = Object.values(D.supplyByDose(containers, med.id)).reduce((a, b) => a + b, 0);
        const last = S().medDoses(med.id).find(x => !x.estimated) || S().medDoses(med.id)[0];
        const target = med.preferredNextDose != null ? med.preferredNextDose : last ? last.dose : null;
        const prn = D.isPRN(med);
        const active = containers.filter(p => !p.exhaustedDate);
        const remainingAmt = active.reduce((a, p) => a + Math.max(0, p.capacity - p.used) * (p.dose || 0), 0);
        const daily = prn || target == null ? 0 : D.dailyAmount(med, target);
        const days = daily > 0 ? remainingAmt / daily : null;
        return { left, days, low: left === 0 || (days != null && days <= 3) };
    }

    /** Home's supply card when viewing all meds: one line per med. */
    function supplyAllHtml() {
        const rows = S().activeMeds().map(m => ({ m, r: runway(m) })).filter(x => x.r);
        if (!rows.length) return '';
        return `<div class="card supply-all" data-home-card="supply">
            <div class="card-head"><div class="card-title">Supply</div><span class="dim-sm">all meds</span></div>
            ${rows.map(({ m, r }) => {
                const word = m.type === 'pill' ? 'tablet' : 'dose';
                return `<button type="button" class="supply-row" data-action="select-med" data-id="${escapeHtml(m.id)}" title="Show ${escapeHtml(m.name)}'s supply">
                    <span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}"></span>
                    <span class="supply-name">${escapeHtml(m.name)}</span>
                    <span class="supply-left ${r.left === 0 ? 'txt-danger' : r.low ? 'txt-warn' : ''}">${r.left} ${word}${r.left === 1 ? '' : 's'} left${
                        r.days != null ? ` · ~${r.days < 1 ? '<1' : Math.round(r.days)} day${Math.round(r.days) === 1 ? '' : 's'}` : ''}</span>
                </button>`;
            }).join('')}
        </div>`;
    }

    // The level and weight cards follow the screen width unless set: crossing it
    // redraws Home, so turning a tablet round gives the matching card.
    try {
        window.matchMedia(`(min-width: ${WIDE_PX}px)`).addEventListener('change', () => {
            const set = window.Store && window.Store.state && window.Store.state.settings;
            if (set && window.App && window.App.page === 'dashboard' && (!set.homeLevels || !set.homeWeight)) window.App.render();
        });
    } catch (e) { /* an old browser without matchMedia events: the next redraw picks it up */ }

    window.HomeCards = { levelMode, weightMode, sparkSvg, viewingHtml, weightCardHtml, levelMiniHtml, supplyAllHtml, runway, WIDE_PX };
})();
