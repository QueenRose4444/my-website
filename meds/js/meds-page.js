// ================================================
// meds-page.js — the Meds list: one row per medication with its dose, when it is
// taken and what is left; stopped medications in their own short list; the trash.
// A row opens that medication's own page (med-page.js). "Order" is a shortcut to the
// same setting as Settings > What I track > "When picking a med".
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml } = window.UI;
    const S = () => window.Store;
    const M = () => window.Modals;

    /** The choices of "When picking a med", in the order Settings lists them. */
    const ORDERS = [['smart', 'Smart'], ['most', 'Most taken'], ['time', 'Time of day'], ['az', 'A-Z'], ['custom', 'My order']];
    const CHEV = '<span class="log-chev" aria-hidden="true">›</span>';

    /** 3.5 as "3½", 2 as "2", 2.25 as "2.3". */
    function num(n) {
        const whole = Math.floor(n + 1e-9);
        if (Math.abs(n - whole) < 0.02) return String(whole);
        if (Math.abs(n - whole - 0.5) < 0.02) return `${whole || ''}½`;
        return String(Math.round(n * 10) / 10);
    }

    /**
     * When a medication is taken, in words: "every morning", "every 3½ days · 9:00 AM",
     * "every Monday", "Tue, Fri · night", "3 times a day", "as needed".
     * @param {Med} med
     */
    function everyWords(med, set) {
        if (D.isPRN(med)) return 'as needed';
        const slots = D.getScheduleSlots(med);
        const days = D.getScheduleDays(med);
        const dayList = days.map(e => String(e.day).slice(0, 3)).join(', ');
        if (slots.length >= 2) return `${slots.length} times a day${dayList ? ' · ' + dayList : ''}`;
        const period = med.schedulePeriod ? D.periodById(set, med.schedulePeriod) : null;
        const time = slots.length === 1 ? slots[0].time : (med.scheduleTime && med.scheduleTime !== 'auto' ? med.scheduleTime : '');
        const at = period ? period.name.toLowerCase() : time ? D.fmtTimeStr(time, set) : '';
        const tail = at ? ` · ${at}` : '';
        if (days.length >= 2) return dayList + tail;
        if (D.DAY_NAMES.indexOf(med.scheduleDay) >= 0) return `every ${med.scheduleDay}${tail}`;
        const f = D.freqOf(med);
        if (Math.abs(f - 1) < 0.05) return period ? `every ${at}` : `every day${tail}`;
        if (f < 0.95) return `${Math.round(1 / f)} times a day`;
        if (Math.abs(f - 7) < 0.3) return `every week${tail}`;
        if (Math.abs(f - 14) < 0.5) return `every 2 weeks${tail}`;
        return `every ${num(f)} days${tail}`;
    }

    /** The amount usually taken: the one due next, else the last one logged. */
    function usualDose(med) {
        if (med.stoppedAt) {
            const last = S().medDoses(med.id).find(x => !x.estimated && Number(x.dose) > 0) || S().medDoses(med.id)[0];
            return last ? Number(last.dose) : null;
        }
        return M().usualDose(med, M().slotOf(med));
    }

    /** "25 mg · every morning"; a stopped one "was 5 mg every week · stopped 15 Nov". */
    function summary(med) {
        const st = S().state, set = st.settings;
        const dose = usualDose(med);
        const amount = dose != null ? D.fmtDoseCount(med, dose, st.pens) : '';
        if (med.stoppedAt) {
            const was = [amount, everyWords(Object.assign({}, med, { stoppedAt: null }), set)].filter(Boolean).join(' ');
            return `was ${was} · stopped ${D.fmtDateShort(med.stoppedAt)}`;
        }
        return [amount, everyWords(med, set)].filter(Boolean).join(' · ');
    }

    /** What is left, on the right of a row: amber when low (the rule Home's supply card uses). */
    function supplyHtml(med) {
        if (med.stoppedAt || !window.HomeCards) return '';
        const r = window.HomeCards.runway(med);
        if (!r) return '';
        const cls = r.left === 0 ? 'txt-danger' : r.low ? 'txt-warn' : '';
        return `<span class="mp-row-right ${cls}" data-supply-left${r.low ? ' data-low' : ''}>${r.left} left</span>`;
    }

    function rowHtml(med) {
        return `<button type="button" class="mp-row${med.stoppedAt ? ' is-stopped' : ''}" data-med-open="${escapeHtml(med.id)}">
            <span class="ml-dot" style="background:${escapeHtml(med.stoppedAt ? 'var(--text-3)' : med.color || '#5fc8c8')}" aria-hidden="true"></span>
            <span class="mp-row-text"><span class="mp-row-name">${escapeHtml(med.name)}</span>
                <span class="mp-row-sub">${escapeHtml(summary(med))}</span></span>
            ${supplyHtml(med)}${CHEV}</button>`;
    }

    /** The order control: the same setting as Settings' "When picking a med". */
    function orderHtml(set) {
        const cur = set.medPickerOrder || 'smart';
        return `<select class="mp-order" data-med-order aria-label="Order of the list (the same as When picking a med, in Settings)">
            ${ORDERS.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>Order: ${escapeHtml(l)}</option>`).join('')}</select>`;
    }

    /** Draw the page into `main`. Called by App.render, inside UI.keepFocus. */
    function render(main) {
        const st = S().state, set = st.settings;
        const live = D.orderMedsForPicker(S().activeMeds(), st.shots, set, undefined, st.skips);
        const stopped = S().stoppedMeds();
        const trash = st.trashedMeds || [];
        const sub = live.length || stopped.length
            ? `${live.length} taking${stopped.length ? `, ${stopped.length} stopped` : ''}` : 'Nothing added yet';
        main.innerHTML = `<div class="mp-page" data-meds-page>
            <div class="mp-head">
                <div class="mp-head-text">
                    <h1 class="mp-title" id="medsTitle" tabindex="-1">Meds</h1>
                    <div class="mp-sub">${escapeHtml(sub)}</div>
                </div>
                ${set.labsTrackingEnabled && window.LabsView ? `<button type="button" class="btn ghost mp-head-btn" data-action="open-labs">${window.LabsView.flask} Blood tests</button>` : ''}
                <button type="button" class="btn primary mp-head-btn" data-action="add-med">${Icons.plus} Add</button>
            </div>
            ${live.length ? `<section class="mp-sec" data-meds-sec="taking" aria-labelledby="medsTaking">
                <div class="mp-sec-head"><h2 class="mp-sec-title" id="medsTaking">Taking</h2>${live.length > 1 ? orderHtml(set) : ''}</div>
                <div class="card mp-list">${live.map(rowHtml).join('')}</div>
            </section>` : `<div class="card mp-empty">
                <div class="em-title">No medications yet</div>
                <div class="em-sub">Add one from a preset (brand names work too) or set up your own.</div>
                <button type="button" class="btn primary" data-action="add-med">${Icons.plus} Add medication</button>
            </div>`}
            ${stopped.length ? `<section class="mp-sec" data-meds-sec="stopped" aria-labelledby="medsStopped">
                <div class="mp-sec-head"><h2 class="mp-sec-title" id="medsStopped">Stopped</h2></div>
                <div class="card mp-list">${stopped.map(rowHtml).join('')}</div>
                <p class="mp-note">Still charted as they clear your system, with no reminders or next dose.</p>
            </section>` : ''}
            ${trash.length ? `<section class="mp-sec" data-meds-sec="trash" aria-labelledby="medsTrash">
                <div class="mp-sec-head"><h2 class="mp-sec-title" id="medsTrash">Trash</h2></div>
                <div class="card mp-list">${trash.map(m => `<div class="mp-trash-row">
                    <span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}" aria-hidden="true"></span>
                    <span class="mp-row-text"><span class="mp-row-name">${escapeHtml(m.name)}</span>
                        <span class="mp-row-sub">${S().medDoses(m.id).length} doses kept</span></span>
                    <button type="button" class="btn small" data-action="restore-med" data-id="${escapeHtml(m.id)}">Restore</button>
                    <button type="button" class="btn small danger" data-action="delete-med-forever" data-id="${escapeHtml(m.id)}" aria-label="Delete ${escapeHtml(m.name)} forever">Delete forever</button>
                </div>`).join('')}</div>
                <p class="mp-note">Removed medications keep their history until deleted forever.</p>
            </section>` : ''}
        </div>`;
    }

    // ------------------------------------------------ presses
    document.addEventListener('click', e => {
        const t = /** @type {HTMLElement} */ (e.target);
        const row = /** @type {HTMLElement|null} */ (t && t.closest ? t.closest('[data-med-open]') : null);
        if (!row || !window.MedPage) return;
        window.MedPage.open(row.dataset.medOpen);
    });
    // Order: writes the setting Settings shows ("When picking a med")
    document.addEventListener('change', e => {
        const sel = /** @type {HTMLSelectElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-med-order]'));
        if (!sel) return;
        const v = sel.value;
        S().update(s => { s.settings.medPickerOrder = v; });
    });

    window.MedsPage = { render, summary, everyWords, num };
})();
