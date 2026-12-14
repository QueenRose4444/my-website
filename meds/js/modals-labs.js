// ================================================
// modals-labs.js — log or edit one blood test result.
// The catalogue and unit conversion live in labs.js; this is only the form.
// ================================================
(function () {
    'use strict';
    const L = window.Labs;
    const { Icons, escapeHtml, openModal, toast, todayYmd, nowHm, liveClock } = window.UI;
    const Store = () => window.Store;

    /**
     * @param {LabResult} [initial]  an existing result to edit
     * @param {{analyte?:string, name?:string}} [preset]  what to measure, for a new result
     */
    function logLab(initial, preset) {
        const S = Store();
        const labs = S.state.labs || [];
        const newest = labs.slice().sort((a, b) => b.timestamp - a.timestamp)[0];
        const p = preset || {};
        let analyte = (initial && initial.analyte) || p.analyte || (newest && newest.analyte) || L.ORDER[0];
        // An analyte key this build does not know (a newer build may) stays that key: it
        // gets its own entry in the list and is edited like Other, with a free unit.
        const unknown = analyte !== 'other' && !L.analyte(analyte) ? analyte : null;
        if (unknown && !initial) analyte = 'other';
        const freeForm = key => key === 'other' || !L.analyte(key);
        const name0 = (initial && initial.name) || (freeForm(analyte) && !initial ? p.name || '' : '');
        const d0 = initial ? initial.date : todayYmd();
        const t0 = initial ? initial.time : nowHm();
        const val = v => (v == null ? '' : escapeHtml(String(v)));

        const unitHtml = (key, current) => {
            if (freeForm(key)) {
                return `<input type="text" id="lbUnitText" maxlength="16" placeholder="e.g. mmol/L" value="${escapeHtml(current || '')}">`;
            }
            // A stored unit the catalogue does not list is offered as it is, selected, so
            // editing anything else never changes what the lab reported.
            const units = L.unitsFor(key).slice();
            if (current && !units.includes(current)) units.push(current);
            const pick = current || units[0];
            return `<select id="lbUnit">${units.map(u => `<option value="${escapeHtml(u)}" ${u === pick ? 'selected' : ''}>${escapeHtml(u)}</option>`).join('')}</select>`;
        };

        openModal({
            title: initial ? 'Edit blood test result' : 'Log blood test result',
            sub: 'From your lab report, in the unit the lab used',
            bodyHtml: `
                <div class="field"><label>Test</label>
                    <select id="lbAnalyte">
                        ${L.ORDER.map(k => `<option value="${k}" ${k === analyte ? 'selected' : ''}>${escapeHtml(L.ANALYTES[k].name)}</option>`).join('')}
                        <option value="other" ${analyte === 'other' ? 'selected' : ''}>Other…</option>
                        ${unknown && initial ? `<option value="${escapeHtml(unknown)}" selected>${escapeHtml(initial.name || unknown)}</option>` : ''}
                    </select></div>
                <div class="field" id="lbNameWrap" style="${freeForm(analyte) ? '' : 'display:none'}"><label>What was measured</label>
                    <input type="text" id="lbName" maxlength="60" placeholder="e.g. Ferritin" value="${escapeHtml(name0)}"></div>
                <div class="field-row">
                    <div class="field nomb"><label>Result</label>
                        <input type="number" id="lbValue" step="any" min="0" inputmode="decimal" value="${val(initial && initial.value)}" autofocus></div>
                    <div class="field nomb" id="lbUnitWrap"><label>Unit</label>${unitHtml(analyte, initial && initial.unit)}</div>
                </div>
                <div class="field-row">
                    <div class="field nomb"><label>Date taken</label><input type="date" id="lbDate" value="${escapeHtml(d0)}"></div>
                    <div class="field nomb"><label>Time taken</label><input type="time" id="lbTime" value="${escapeHtml(t0)}"></div>
                </div>
                <div class="field-row nomb">
                    <div class="field nomb"><label>Range low</label>
                        <input type="number" id="lbRefLow" step="any" min="0" inputmode="decimal" value="${val(initial && initial.refLow)}"></div>
                    <div class="field nomb"><label>Range high</label>
                        <input type="number" id="lbRefHigh" step="any" min="0" inputmode="decimal" value="${val(initial && initial.refHigh)}"></div>
                </div>
                <div class="dim-sm" style="margin:6px 0 14px">Optional: the lab's reference range, in the same unit, if the report gives one.</div>
                <div class="field"><label>Note</label><textarea id="lbNote" rows="2" maxlength="500" placeholder="optional">${escapeHtml((initial && initial.note) || '')}</textarea></div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="save">${Icons.check} ${initial ? 'Save changes' : 'Save result'}</button>`,
            onMount(modal, close) {
                const q = sel => /** @type {HTMLInputElement} */ (modal.querySelector(sel));
                if (!initial) liveClock(modal, '#lbDate', '#lbTime');
                q('#lbAnalyte').addEventListener('change', () => {
                    analyte = q('#lbAnalyte').value;
                    q('#lbNameWrap').style.display = freeForm(analyte) ? '' : 'none';
                    // back on the stored test: its stored unit again
                    const keep = initial && analyte === initial.analyte ? initial.unit : '';
                    q('#lbUnitWrap').innerHTML = `<label for="lbUnit${freeForm(analyte) ? 'Text' : ''}">Unit</label>${unitHtml(analyte, keep)}`;
                });
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                modal.querySelector('[data-act="save"]').addEventListener('click', () => {
                    const rawValue = q('#lbValue').value;
                    // an untouched stored value is kept as it is, whatever it is
                    const sameValue = !!initial && rawValue === String(initial.value);
                    const value = sameValue ? initial.value : parseFloat(rawValue);
                    if (!sameValue && (!isFinite(value) || value <= 0)) { toast('Enter the result as a number above 0', 'error'); return; }
                    const other = freeForm(analyte);
                    const name = other ? q('#lbName').value.trim() : '';
                    if (analyte === 'other' && !name) { toast('Say what was measured', 'error'); return; }
                    const unit = (other ? q('#lbUnitText').value : q('#lbUnit').value).trim();
                    if (!unit) { toast('Enter the unit from the lab report', 'error'); return; }
                    const date = q('#lbDate').value, time = q('#lbTime').value;
                    // Date and time untouched: the stored moment, to the millisecond.
                    const ts = initial && date === initial.date && time === initial.time
                        ? initial.timestamp : new Date(date + 'T' + time).getTime();
                    if (!date || !time || !isFinite(ts)) { toast('Enter the date and time the blood was taken', 'error'); return; }
                    const ref = id => { const raw = q(id).value; if (raw === '') return null; const n = parseFloat(raw); return isFinite(n) && n >= 0 ? n : NaN; };
                    const refLow = ref('#lbRefLow'), refHigh = ref('#lbRefHigh');
                    if (Number.isNaN(refLow) || Number.isNaN(refHigh)) { toast('The lab range must be numbers', 'error'); return; }
                    if (refLow != null && refHigh != null && refLow > refHigh) { toast('The range’s first number must be the lower one', 'error'); return; }
                    const note = q('#lbNote').value.trim();
                    // An edit starts from the stored record, so fields this form does not
                    // know about (a newer build's) come through untouched.
                    /** @type {Partial<LabResult>} */
                    const rec = Object.assign({}, initial || {}, { analyte, value, unit, timestamp: ts });
                    const put = (k, v) => { if (v != null && v !== '') rec[k] = v; else delete rec[k]; };
                    put('name', other ? name : null);
                    put('refLow', refLow);
                    put('refHigh', refHigh);
                    put('note', note);
                    S.saveLab(rec);
                    toast(initial ? 'Result updated' : 'Result logged');
                    close();
                });
            },
        });
    }

    Object.assign(window.Modals = window.Modals || {}, { logLab });
})();
