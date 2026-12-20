// ================================================
// modals-med.js — configuring a medication and its supply:
//                 add/edit med, add containers, edit one container
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, escapeHtml, openModal, toast, todayYmd, uid } = window.UI;
    const Store = () => window.Store;
    // Other modal files, looked up when called rather than at load, so the five
    // files have no load order between them.
    const M = () => window.Modals;

    // ------------------------------------------------
    // Add containers to supply
    // ------------------------------------------------
    // The currency is picked beside a price (Add to supply, Edit supply) and kept as
    // the setting, so every price shown uses it.
    const CURRENCIES = ['AUD', 'NZD', 'USD', 'CAD', 'GBP', 'EUR'];
    function currencySelectHtml(id, cur) {
        return `<select id="${id}" aria-label="Currency">${(CURRENCIES.includes(cur) ? CURRENCIES : CURRENCIES.concat(cur)).map(c =>
            `<option value="${escapeHtml(c)}"${c === cur ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')}</select>`;
    }

    function addContainers(medOverride) {
        const S = Store();
        const med = medOverride || S.activeMed();
        if (!med) return;
        const doseLog = S.medDoses(med.id);
        // pill-type meds: packs come in ONE tablet strength — default to what
        // they already stock (or the smallest strength), never a slot TOTAL
        // like 10mg-meaning-2×5mg
        const flexible = med.type && med.type !== 'injection';
        const ownedStrengths = [...new Set(S.medContainers(med.id).map(p => p.dose))];
        let dose = flexible
            ? (ownedStrengths.length === 1 ? ownedStrengths[0] : Math.min.apply(null, med.doses))
            : (med.preferredNextDose != null ? med.preferredNextDose : (doseLog[0] ? doseLog[0].dose : med.doses[0]));
        const pkgContainers = med.pensPerPackage || 1;
        // the last price paid, for a whole package, so a repeat purchase is one tap
        const lastPriced = S.medContainers(med.id).filter(p => D.priceOf(p) != null)
            .sort((a, b) => String(b.acquiredDate || '').localeCompare(String(a.acquiredDate || '')))[0];
        const lastPackPrice = lastPriced ? Math.round(D.priceOf(lastPriced) * pkgContainers * 100) / 100 : null;
        const curNow = S.state.settings.currency || 'AUD';
        // The package size is asked here and nowhere else: the med keeps the last one as
        // the default. Open from the start while the med has no supply yet.
        const firstSupply = !S.medContainers(med.id).length;

        openModal({
            title: 'Add to supply',
            sub: `One package of ${med.name} = ${pkgContainers} ${D.containerName(med)}${pkgContainers === 1 ? '' : 's'} × ${med.penCapacity} ${med.type === 'pill' ? 'tablet' : 'dose'}${med.penCapacity === 1 ? '' : 's'}.`,
            bodyHtml: `
                <div class="field">
                    <label>Dose (${escapeHtml(med.unit)})</label>
                    <div class="chip-grp" id="penDoseChips">
                        ${med.doses.map(x => `<button class="chip ${dose === x ? 'active' : ''}" data-dose="${x}">${x}${escapeHtml(med.unit)}</button>`).join('')}
                    </div>
                </div>
                <div class="field-row">
                    <div class="field nomb"><label>Picked up on (backdating is fine)</label><input type="date" id="penAcquired" value="${todayYmd()}"></div>
                    <div class="field nomb"><label>Note (optional)</label><input id="penNote" placeholder="e.g. pharmacy / batch / refill #2"></div>
                </div>
                <div class="field">
                    <label for="penPrice">Price paid for this package (optional; 0 = free)</label>
                    <div class="price-row">
                        <input type="number" min="0" step="0.01" inputmode="decimal" id="penPrice" value="${lastPackPrice != null ? lastPackPrice : ''}" placeholder="for cost per dose and per month">
                        ${currencySelectHtml('penCurrency', curNow)}
                    </div>
                </div>
                <div class="field">
                    <label for="penLeft">Already opened? How many ${med.type === 'pill' ? 'tablets' : 'doses'} are left in it (optional)</label>
                    <input type="number" min="0" step="1" id="penLeft" placeholder="leave empty if it is full">
                </div>
                <div class="field">
                    <button class="link no-ml" id="advToggle">${firstSupply ? '↑ hide package size' : '↓ package size'}</button>
                    <div class="field-row" id="advRow" style="${firstSupply ? '' : 'display:none;'}margin-top:10px">
                        <div class="field nomb"><label>${(() => { const w = D.containerPlural(med, 2); return w.charAt(0).toUpperCase() + w.slice(1); })()} in this package</label><input type="number" min="1" id="containerCount" value="${pkgContainers}"></div>
                        <div class="field nomb"><label>${med.type === 'pill' ? 'Tablets' : 'Doses'} per ${D.containerName(med)}</label><input type="number" min="1" id="containerCap" value="${med.penCapacity}"></div>
                    </div>
                    <label class="check-line usual-pack" id="usualPackRow" style="${firstSupply ? '' : 'display:none;'}">
                        <input type="checkbox" id="usualPack"${firstSupply ? ' checked' : ''}> Make this my usual pack size</label>
                </div>
                <div class="container-hint" id="penSummary"></div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="save">${Icons.plus} Add to supply</button>`,
            onMount(modal, close) {
                const summary = modal.querySelector('#penSummary');
                // an opened one: what is already gone from it (the first container only)
                const openedUse = cap => {
                    const left = parseInt(/** @type {HTMLInputElement} */ (modal.querySelector('#penLeft')).value);
                    return Number.isFinite(left) && left >= 0 && left < cap ? cap - left : 0;
                };
                modal.querySelector('#penLeft').addEventListener('input', () => refresh());
                const refresh = () => {
                    const count = parseInt(modal.querySelector('#containerCount').value) || 1;
                    const cap = parseInt(modal.querySelector('#containerCap').value) || 1;
                    const total = count * cap - openedUse(cap);
                    summary.innerHTML = `Adding <strong>${count}</strong> ${D.containerPlural(med, count)} of <strong>${dose}${escapeHtml(med.unit)}</strong> = <strong>${total}</strong> ${med.type === 'pill' ? 'tablet' : 'dose'}${total === 1 ? '' : 's'} to supply.`;
                };
                refresh();
                modal.querySelector('#penDoseChips').addEventListener('click', e => {
                    const b = e.target.closest('[data-dose]');
                    if (!b) return;
                    dose = parseFloat(b.dataset.dose);
                    modal.querySelectorAll('#penDoseChips .chip').forEach(c => c.classList.toggle('active', parseFloat(c.dataset.dose) === dose));
                    refresh();
                });
                modal.querySelector('#advToggle').addEventListener('click', () => {
                    const row = modal.querySelector('#advRow');
                    const show = row.style.display === 'none';
                    row.style.display = show ? '' : 'none';
                    const usual = /** @type {HTMLElement|null} */ (modal.querySelector('#usualPackRow'));
                    if (usual) usual.style.display = show ? '' : 'none';
                    modal.querySelector('#advToggle').textContent = show ? '↑ hide package size' : '↓ package size';
                });
                modal.querySelector('#containerCount').addEventListener('input', refresh);
                modal.querySelector('#containerCap').addEventListener('input', refresh);
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                modal.querySelector('[data-act="save"]').addEventListener('click', () => {
                    const count = parseInt(modal.querySelector('#containerCount').value) || 1;
                    const cap = parseInt(modal.querySelector('#containerCap').value) || 1;
                    const note = modal.querySelector('#penNote').value.trim();
                    const acquired = modal.querySelector('#penAcquired').value || null;
                    const gone = openedUse(cap);
                    const priceRaw = /** @type {HTMLInputElement} */ (modal.querySelector('#penPrice')).value.trim();
                    const pkgPrice = priceRaw === '' ? null : Math.max(0, parseFloat(priceRaw));
                    // the package's price, shared between the containers in it
                    const each = pkgPrice == null || !Number.isFinite(pkgPrice) ? null : Math.round(pkgPrice / count * 10000) / 10000;
                    const currency = /** @type {HTMLSelectElement} */ (modal.querySelector('#penCurrency')).value;
                    const makeUsual = !!(/** @type {HTMLInputElement|null} */ (modal.querySelector('#usualPack')) || { checked: false }).checked;
                    Store().update(s => {
                        // the currency is remembered for the next price, wherever it is shown
                        if (currency && currency !== (s.settings.currency || 'AUD')) s.settings.currency = currency;
                        // The package size becomes this med's default only when it has none
                        // yet, or when the person says so: one odd pack changes nothing else.
                        const m = s.meds.find(x => x.id === med.id);
                        if (m && (!m.penCapacity || makeUsual) && (cap !== m.penCapacity || count !== (m.pensPerPackage || 1))) {
                            const prov = Object.assign({}, m._prov || {});
                            if (cap !== m.penCapacity) prov.penCapacity = 'user';
                            if (count !== (m.pensPerPackage || 1)) prov.pensPerPackage = 'user';
                            m.penCapacity = cap;
                            m.pensPerPackage = count;
                            m._prov = prov;
                        }
                        for (let i = 0; i < count; i++) {
                            s.pens.push({
                                id: uid('container'), medId: med.id, dose, capacity: cap, used: i === 0 ? gone : 0,
                                // the same correction the edit-supply form stores
                                ...(i === 0 && gone ? { usedOffset: gone, openedDate: acquired } : { openedDate: null }),
                                exhaustedDate: null, note,
                                acquiredDate: acquired,
                                ...(each != null ? { price: each } : {}),
                            });
                        }
                    });
                    const added = count * cap - gone;
                    toast(`${added} ${med.type === 'pill' ? 'tablet' : 'dose'}${added === 1 ? '' : 's'} added to supply`);
                    close();
                });
            },
        });
    }

    // ------------------------------------------------
    // Edit one supply container — fix mistakes: strength,
    // capacity, used-so-far, dates, or retire it entirely
    // ------------------------------------------------
    function editPen(penId) {
        const S = Store();
        const raw = S.state.pens.find(p => p.id === penId);
        if (!raw) return;
        const med = S.state.meds.find(m => m.id === raw.medId)
            || (S.state.trashedMeds || []).find(m => m.id === raw.medId);
        if (!med) { toast('This item belongs to a deleted medication'); return; }
        const derived = S.medContainers(med.id).find(p => p.id === penId) || raw;
        const cn = D.containerName(med);
        const unitWord = med.type === 'pill' ? 'tablets' : 'doses';
        const assigned = S.state.shots.filter(x => x.penId === penId).length;
        let markEmpty = !!raw.manuallyExhausted;

        openModal({
            title: `Edit ${cn}`,
            sub: `${med.name} · ${assigned} logged dose${assigned === 1 ? '' : 's'} draw${assigned === 1 ? 's' : ''} from this ${cn}`,
            bodyHtml: `
                <div class="field-row">
                    <div class="field nomb"><label>Strength (${escapeHtml(med.unit)})</label>
                        <input type="number" min="0" step="any" id="epDose" value="${derived.dose}"></div>
                    <div class="field nomb"><label>Capacity (${unitWord})</label>
                        <input type="number" min="1" step="any" id="epCap" value="${derived.capacity}"></div>
                </div>
                <div class="field-row">
                    <div class="field nomb"><label>Used so far (${unitWord})</label>
                        <input type="number" min="0" step="any" id="epUsed" value="${Math.round(derived.used * 100) / 100}"></div>
                    <div class="field nomb"><label>Opened on (blank = auto from doses)</label>
                        <input type="date" id="epOpened" value="${raw.openedDate || ''}"></div>
                </div>
                <div class="field-row">
                    <div class="field nomb"><label>Picked up on (backdating is fine)</label>
                        <input type="date" id="epAcquired" value="${raw.acquiredDate || ''}"></div>
                    <div class="field nomb"><label>Note</label>
                        <input id="epNote" value="${escapeHtml(raw.note || '')}" placeholder="optional"></div>
                </div>
                <div class="field">
                    <label for="epPrice">Price of this ${escapeHtml(cn)} (optional; 0 = free)</label>
                    <div class="price-row">
                        <input type="number" min="0" step="0.01" inputmode="decimal" id="epPrice" value="${D.priceOf(raw) != null ? D.priceOf(raw) : ''}" placeholder="not entered">
                        ${currencySelectHtml('epCurrency', S.state.settings.currency || 'AUD')}
                    </div>
                </div>
                <div class="chip-grp" style="margin-top:4px">
                    <button class="chip ${markEmpty ? 'active' : ''}" id="epEmpty">Mark as empty / retired</button>
                </div>
                <div class="container-hint">Retired ${D.containerPlural(med, 2)} stop being suggested for new doses. "Used" corrections stick even as more doses get logged.</div>`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="save">Save</button>`,
            onMount(modal, close) {
                modal.querySelector('#epEmpty').addEventListener('click', () => {
                    markEmpty = !markEmpty;
                    modal.querySelector('#epEmpty').classList.toggle('active', markEmpty);
                });
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                modal.querySelector('[data-act="save"]').addEventListener('click', () => {
                    const newDose = parseFloat(modal.querySelector('#epDose').value);
                    const newCap = parseFloat(modal.querySelector('#epCap').value);
                    const wantUsed = parseFloat(modal.querySelector('#epUsed').value);
                    const opened = modal.querySelector('#epOpened').value || null;
                    const acquired = modal.querySelector('#epAcquired').value || null;
                    const note = modal.querySelector('#epNote').value.trim();
                    const priceRaw = /** @type {HTMLInputElement} */ (modal.querySelector('#epPrice')).value.trim();
                    const currency = /** @type {HTMLSelectElement} */ (modal.querySelector('#epCurrency')).value;
                    S.update(s => {
                        // the currency is the setting every price is shown in
                        if (currency && currency !== (s.settings.currency || 'AUD')) s.settings.currency = currency;
                        const p = s.pens.find(x => x.id === penId);
                        if (!p) return;
                        if (!isNaN(newDose) && newDose > 0) p.dose = newDose;
                        if (!isNaN(newCap) && newCap > 0) p.capacity = newCap;
                        p.openedDate = opened;
                        p.acquiredDate = acquired;
                        if (priceRaw === '') delete p.price;
                        else if (Number.isFinite(parseFloat(priceRaw))) p.price = Math.max(0, parseFloat(priceRaw));
                        p.note = note;
                        if (!isNaN(wantUsed)) {
                            // store the manual correction as an offset on top of
                            // whatever the assigned doses consume — future logs
                            // keep counting from the corrected number
                            const shotSum = s.shots.filter(x => x.penId === penId)
                                .reduce((a, x) => a + D.doseConsumption(x.dose, p), 0);
                            p.usedOffset = Math.round((wantUsed - shotSum) * 1000) / 1000;
                        }
                        p.manuallyExhausted = markEmpty;
                        if (markEmpty) p.exhaustedDate = p.exhaustedDate || D.ymd(new Date());
                        else p.exhaustedDate = null; // recompute re-derives if truly full
                    });
                    toast('Supply updated');
                    close();
                });
            },
        });
    }

    // ------------------------------------------------
    // Add / edit medication (preset or custom)
    // ------------------------------------------------
    /**
     * The substance link on a med.
     *
     * Optional, and deliberately so: a med with no substance keeps the legacy
     * single-exponential model and loses nothing. Linking one is what buys the
     * Bateman curve, the combined-substance view and the therapeutic window.
     *
     * Only ONE ingredient is editable here. Multi-ingredient products (Panadeine
     * Forte) are a stage-5 concern and the data model already carries them — the
     * editor just does not offer a way to build one yet, which is better than
     * offering a half-working one.
     */
    /**
     * What a dose counts as when the unit is a mass, in place of the "mg per unit"
     * box: there the unit sets the mass, and a number typed in the box would be
     * ignored. Empty for a countable unit (a tablet, a patch, IU, ml), where the box
     * is the strength. The stored strength is kept either way.
     * @param {string} [unit]
     * @param {any[]} [ingredients] the med's list, to tell a combination product
     * @returns {string}
     */
    function massNote(unit, ingredients) {
        const per = D.mgPerMassUnit(unit);
        if (per == null) return '';
        const u = String(unit).trim();
        const each = per === 1 ? `The dose is already in mg.` : `Counted from the unit: 1 ${u} is ${D.fmtAmount(per)} mg.`;
        return Array.isArray(ingredients) && ingredients.length > 1
            ? `${each} Counted as the whole product, split between its ingredients by their strengths.`
            : each;
    }

    function substanceFieldHtml(m) {
        const all = Store().allSubstances();
        const ing = (m && m.ingredients && m.ingredients[0]) || null;
        const curr = ing ? ing.substanceId : '';
        const currSub = curr ? all.find(x => x.id === curr) : null;
        const currForms = currSub ? window.Substances.saltFormsFor(currSub.id) : {};
        const hasForms = Object.keys(currForms).length > 0;
        const group = (label, list) => list.length
            ? `<optgroup label="${label}">${list.map(x =>
                `<option value="${escapeHtml(x.id)}"${curr === x.id ? ' selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}</optgroup>`
            : '';
        const mine = all.filter(x => x.custom);
        const curated = all.filter(x => !x.custom);
        return `<div class="field">
            <label for="cmSubstance">What it contains <span class="dim-sm">— optional; links this product to the
                pharmacology, so it can be added up with anything else that delivers the same
                molecule</span></label>
            <div class="freq-row">
                <select id="cmSubstance">
                    <option value=""${curr ? '' : ' selected'}>— not linked —</option>
                    ${group('Yours', mine)}
                    ${group('Curated', curated)}
                    <option value="__new">+ Add a substance…</option>
                </select>
                <input type="number" min="0" step="any" id="cmSubPer" aria-label="mg of it in one unit of dose"
                    value="${ing && ing.mgPerDoseUnit != null ? ing.mgPerDoseUnit : 1}"${massNote(m && m.unit, m && m.ingredients) ? ' hidden' : ''}
                    title="mg of the substance in one unit of dose: 500 for a 500 mg tablet counted as tablets.">
            </div>
            <div class="dim-sm" id="cmSubPerNote"${massNote(m && m.unit, m && m.ingredients) ? '' : ' hidden'}>${escapeHtml(massNote(m && m.unit, m && m.ingredients))}</div>
            <div id="cmSubSaltRow" style="${hasForms ? '' : 'display:none'}">
                <div class="dim-sm" style="margin-top:8px">Salt form
                    <select id="cmSubSalt">${(() => {
                        const forms = currForms;
                        return ['<option value="">— none / free base —</option>'].concat(
                            Object.keys(forms).map(k => `<option value="${escapeHtml(k)}"${
                                ing && ing.salt === k ? ' selected' : ''}>${escapeHtml(k.replace(/-/g, ' '))} (x${forms[k]})</option>`)).join('');
                    })()}</select>
                    — what is on the box is the salt; the chart needs the base
                </div>
            </div>
        </div>`;
    }

    /**
     * Create a user substance. Everything is optional except a name, because a
     * half-known substance is still worth recording — it just will not draw a curve
     * until it has a half-life and a time to peak, and the form says so rather than
     * filling the gaps in.
     */
    function addSubstance(onSaved) {
        openModal({
            title: 'Add a substance',
            sub: 'Yours alone. It syncs with your account and is never shared.',
            bodyHtml: `
                <div class="field"><label>Name</label>
                    <input id="nsName" placeholder="e.g. Pregabalin"></div>
                <div class="field-row">
                    <div class="field nomb"><label>Half-life (hours)</label>
                        <input type="number" min="0" step="any" id="nsHl" placeholder="leave blank if unknown"></div>
                    <div class="field nomb"><label>Peaks after (hours)</label>
                        <input type="number" min="0" step="any" id="nsTmax" placeholder="optional"></div>
                </div>
                <div class="field-row">
                    <div class="field nomb"><label>Works for (hours)</label>
                        <input type="number" min="0" step="any" id="nsDur" placeholder="optional"></div>
                    <div class="field nomb"><label>Also sold as</label>
                        <input id="nsAka" placeholder="brand names, comma separated"></div>
                </div>
                <div class="field"><label>Where these numbers came from</label>
                    <input id="nsSource" placeholder="a label, a leaflet, your prescriber…"></div>
                <div class="note">
                    Anything you add here is marked as <strong>yours</strong> and never as sourced,
                    so it stays visibly different from the built-in figures. Leave a box blank rather
                    than guessing: a missing half-life hides the curve, and a wrong one draws a
                    confident line that is not true.
                </div>`,
            footHtml: `<button class="btn" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="save">Add substance</button>`,
            onMount(modal, close) {
                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                modal.querySelector('[data-act="save"]').addEventListener('click', () => {
                    const name = modal.querySelector('#nsName').value.trim();
                    if (!name) { window.UI.toast('Give it a name first'); return; }
                    const num = id => {
                        const v = parseFloat(modal.querySelector(id).value);
                        return isFinite(v) && v > 0 ? v : undefined;
                    };
                    const src = modal.querySelector('#nsSource').value.trim();
                    const aka = modal.querySelector('#nsAka').value.split(',')
                        .map(x => x.trim()).filter(Boolean);
                    const id = Store().saveSubstance({
                        name,
                        halfLifeH: num('#nsHl'),
                        tmaxH: num('#nsTmax'),
                        durationH: num('#nsDur'),
                        aka: aka.length ? aka : undefined,
                        note: src ? 'Added by you. Source given: ' + src : 'Added by you, with no source recorded.',
                    });
                    if (!id) {
                        // The one refusal: a name that slugs onto a curated id.
                        window.UI.toast('There is already a built-in substance with that name');
                        return;
                    }
                    close();
                    if (onSaved) onSaved(id);
                });
            },
        });
    }

    // ------------------------------------------------
    // The medication form: its fields, and the rules that read them
    // ------------------------------------------------
    // One form, two places: the Add / Edit dialog below, and a medication's own page
    // (med-page.js), which lays the same fields out in sections. Every field keeps its
    // id in both, and both read it back through wireMedForm, so a rule (how a time of
    // day is saved, what a blank late window means, provenance) is written once.

    // value + unit pair for durations so "3 hours" doesn't have to be typed as 0.125 days
    const durVal = (days, dflt, allowPerDay) => {
        const v = m2 => Math.round(m2 * 100) / 100;
        if (days == null || isNaN(days)) return { val: dflt != null ? dflt : '', unit: 'days' };
        // sub-daily frequencies read most naturally as "N × per day"
        if (allowPerDay && days > 0 && days < 0.95) {
            const per = 1 / days;
            if (Math.abs(per - Math.round(per)) < 0.06) return { val: Math.round(per), unit: 'perday' };
        }
        // pick the natural unit: minutes under an hour, hours under a day
        if (days > 0 && days < 1 / 24) return { val: v(days * 1440), unit: 'minutes' };
        return days < 0.99 ? { val: v(days * 24), unit: 'hours' } : { val: v(days), unit: 'days' };
    };
    /**
     * The anchor picker on a schedule row. Optional by design — "" is a plain clock
     * time, which is what most slots are and must stay the zero-effort default.
     * Defined once so the two places that build a time row (initial render and
     * "+ add time") cannot drift apart.
     */
    const anchorSelectHtml = (selected) => `<select data-schedanchor title="Name this time, e.g. before bed" aria-label="Name this time">
        <option value=""${!selected ? ' selected' : ''}>—</option>
        ${D.SCHEDULE_ANCHORS.map(a => `<option value="${a.id}"${selected === a.id ? ' selected' : ''}>${a.label}</option>`).join('')}
    </select>`;

    // ---- which days and what time of day ----
    // "Time of day" is one obvious control: auto (saying what auto is using right
    // now), one of the person's periods, a clock time, or several times a day. The
    // time rows below it are the same rows as before, shown only for the last two.
    const setNow = () => Store().state.settings;
    const tStr = t => D.fmtTimeStr(t, setNow());
    const periodRange = p => `${tStr(p.start)}–${tStr(p.end === '24:00' ? '00:00' : p.end)}`;
    const todModeOf = m => {
        const slots = D.getScheduleSlots(m || {});
        if (slots.length >= 2) return 'slots';
        if (m && m.schedulePeriod && D.periodById(setNow(), m.schedulePeriod)) return 'period:' + m.schedulePeriod;
        if (slots.length === 1 || (m && m.scheduleTime && m.scheduleTime !== 'auto')) return 'time';
        return 'auto';
    };
    /** What "Auto" is using now: the time the page would predict from the doses. */
    const autoText = m => {
        const doses = m && m.id ? Store().medDoses(m.id) : [];
        const det = doses.length ? D.detectSchedule(doses, m) : null;
        // with only a dose or two, "from your doses" overstates it: say what it rests on
        return det && det.time ? `Auto: ${tStr(det.time)}, from your ${doses.length < 3 ? 'last dose' : 'doses'}` : 'Auto: from the time you take it';
    };
    const todSelectHtml = m => {
        const cur = todModeOf(m);
        const opt = (v, label) => `<option value="${escapeHtml(v)}"${cur === v ? ' selected' : ''}>${escapeHtml(label)}</option>`;
        return `<select id="cmTod" aria-label="Time of day">
            ${opt('auto', autoText(m))}
            ${D.periodsOf(setNow()).map(p => opt('period:' + p.id, `${p.name} (${periodRange(p)}) · reminder ${tStr(p.remindAt)}`)).join('')}
            ${opt('time', 'A clock time')}
            ${opt('slots', 'Several times a day')}
        </select>`;
    };
    /** The same choice as a list of radio buttons, each saying what it does (the med page). */
    const todRadiosHtml = m => {
        const cur = todModeOf(m);
        const auto = autoText(m).replace(/^Auto: /, '');
        const opt = (v, name, sub) => `<label class="mp-radio">
                <input type="radio" name="cmTod" value="${escapeHtml(v)}"${cur === v ? ' checked' : ''}>
                <span class="mp-radio-text"><span class="mp-radio-name">${escapeHtml(name)}</span>
                <span class="mp-radio-sub">${escapeHtml(sub)}</span></span></label>`;
        return `<div class="mp-radios" role="radiogroup" aria-label="Time of day">
            ${D.periodsOf(setNow()).map(p => opt('period:' + p.id, p.name, `reminds ${tStr(p.remindAt)} · counts ${periodRange(p)}`)).join('')}
            ${opt('time', 'At a clock time', 'just for this medication')}
            ${opt('slots', 'Several times a day', 'a time for each dose')}
            ${opt('auto', 'Auto', auto.charAt(0).toUpperCase() + auto.slice(1))}
        </div>`;
    };
    /** The weekdays a med is set to: its set-day list, or its one usual weekday. */
    const initialDays = m => {
        const sd = D.getScheduleDays(m || {});
        if (sd.length) return sd;
        return m && D.DAY_NAMES.indexOf(m.scheduleDay) >= 0 ? [{ day: m.scheduleDay }] : [];
    };
    /** One row per chosen weekday, when two or more are chosen: its own period or time. */
    const dayRowHtml = e => `<div class="day-row" data-dayrow="${e.day}">
        <span class="day-name">${e.day}</span>
        <select data-dayperiod aria-label="${e.day}: time of day">
            <option value="">Same as Time of day</option>
            ${D.periodsOf(setNow()).map(p => `<option value="period:${escapeHtml(p.id)}"${e.period === p.id ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
            <option value="time"${!e.period && e.time ? ' selected' : ''}>Clock time</option>
        </select>
        <input type="time" data-daytime value="${!e.period && e.time ? e.time : ''}" aria-label="${e.day}: clock time"${!e.period && e.time ? '' : ' style="display:none"'}>
    </div>`;

    const durRow = (id, label, days, dflt, ph, allowPerDay) => {
        const d0 = durVal(days, dflt, allowPerDay);
        return `<div class="field nomb"><label for="${id}">${label}</label>
            <div class="freq-row">
                <input type="number" min="0" step="0.5" id="${id}" value="${d0.val}" placeholder="${ph || ''}">
                <select id="${id}Unit" aria-label="${escapeHtml(label.replace(/ —.*$| \(.*$/, ''))}: unit">
                    ${allowPerDay ? `<option value="perday" ${d0.unit === 'perday' ? 'selected' : ''}>× per day</option>` : ''}
                    <option value="minutes" ${d0.unit === 'minutes' ? 'selected' : ''}>minutes</option>
                    <option value="hours" ${d0.unit === 'hours' ? 'selected' : ''}>hours</option>
                    <option value="days" ${d0.unit === 'days' ? 'selected' : ''}>days</option>
                    <option value="weeks">weeks</option>
                </select>
            </div></div>`;
    };

    // ---- the fields, one piece each, so the dialog and the med page can place them ----
    const nameRowHtml = m => `<div class="field-row">
            <div class="field nomb"><label for="cmName">Name</label><input id="cmName" value="${escapeHtml(m ? m.name : '')}" placeholder="e.g. Trulicity"></div>
            <div class="field nomb"><label for="cmGeneric">Generic / active</label><input id="cmGeneric" value="${escapeHtml(m ? m.generic || '' : '')}" placeholder="optional"></div>
        </div>`;
    const typeFieldHtml = m => `<div class="field"><label id="cmTypeLabel">Type</label>
            <div class="chip-grp" id="cmType" role="group" aria-labelledby="cmTypeLabel">
                ${['injection', 'pill', 'patch', 'gel', 'liquid', 'cream'].map(tp => `<button type="button" class="chip ${(m ? (m.type || 'injection') : 'injection') === tp ? 'active' : ''}" data-type="${tp}">${tp}</button>`).join('')}
            </div>
        </div>`;
    const dosesFieldHtml = m => `<div class="field"><label for="cmDoses">Available doses (comma separated)</label>
            <input id="cmDoses" value="${m ? m.doses.join(', ') : ''}" placeholder="e.g. 2.5, 5, 7.5, 10, 12.5, 15"></div>`;
    const unitSelectHtml = m => `<select id="cmUnit">${(() => {
            // The med's own unit is always offered, so an edit can never
            // silently turn a tablet med into an mg one.
            const units = ['mg', 'mcg', 'IU', 'units', 'ml', 'tablet'];
            if (m && m.unit && units.indexOf(m.unit) === -1) units.push(m.unit);
            return units.map(u => `<option ${m && m.unit === u ? 'selected' : ''}>${escapeHtml(u)}</option>`).join('');
        })()}</select>`;
    const unitRowHtml = m => `<div class="field-row">
            <div class="field nomb"><label for="cmUnit">Unit</label>
                ${unitSelectHtml(m)}</div>
        </div>`;
    const lookRowHtml = m => `<div class="field-row">
            <div class="field nomb"><label for="cmColor">Colour</label><input type="color" id="cmColor" value="${m ? m.color || '#5fc8c8' : '#5fc8c8'}" class="color-input"></div>
            <div class="field nomb"><label for="cmCategory">Category (for grouping)</label>
                <select id="cmCategory">${categoryOptionsHtml(m)}</select></div>
        </div>`;
    /**
     * The category choices, with the med's own category always among them. A select
     * cannot hold a value it has no option for: it falls back to its first option, so
     * a category from an older list or another device would be swapped for a
     * different one by a save that changed nothing.
     */
    function categoryOptionsHtml(m) {
        const current = (m && m.category) || 'Other';
        const cats = D.CATEGORY_ORDER.slice();
        if (cats.indexOf(current) === -1) cats.push(current);
        return cats.map(c => `<option value="${escapeHtml(c)}"${current === c ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('');
    }
    const freqRowHtml = m => `<div class="field-row">
            ${durRow('cmFreq', 'How often — e.g. 3 × per day, 12 hours, 1 week', m ? m.frequency : 7, 7, '', true)}
        </div>`;
    const prnFieldHtml = m => `<div class="field prn-field">
            <label class="check-line">
                <input type="checkbox" id="cmPRN" ${m && D.isPRN(m) ? 'checked' : ''}>
                <span>Take only when needed (PRN)</span>
            </label>
            <div class="dim-sm prn-note">No schedule, no reminders, and never overdue. Doses are still
                logged and charted exactly the same.</div>
        </div>`;
    const daysFieldHtml = m => `<div class="field" id="cmDaysField">
            <label id="cmDaysLabel">Which days</label>
            <div class="chip-grp" id="cmSchedDay" role="group" aria-labelledby="cmDaysLabel">
                ${(() => {
                    const picked = initialDays(m).map(e => e.day);
                    const base = picked.length ? '' : (m && (m.scheduleDay === 'daily') ? 'daily' : 'auto');
                    return ['auto', 'daily'].concat(D.DAY_NAMES).map(dn => {
                        const on = dn === 'auto' || dn === 'daily' ? base === dn : picked.indexOf(dn) >= 0;
                        return `<button type="button" class="chip sm ${on ? 'active' : ''}" data-day="${dn}" aria-pressed="${on}">${dn === 'auto' ? 'Auto' : dn === 'daily' ? 'Every day' : dn.slice(0, 3)}</button>`;
                    }).join('');
                })()}
            </div>
            <div class="dim-sm field-note">One weekday for weekly. Several for set days (Tue and Fri): the day never drifts, and each day can have its own time of day.</div>
            <div class="day-rows" id="cmDayRows">${(() => { const d0 = initialDays(m); return d0.length >= 2 ? d0.map(dayRowHtml).join('') : ''; })()}</div>
        </div>`;
    /** Time of day: a dropdown in the dialog, radio buttons on the med page. */
    const todFieldHtml = (m, radios) => `<div class="field" id="cmTodField">
            ${radios ? todRadiosHtml(m) : `<label for="cmTod">Time of day</label>
            ${todSelectHtml(m)}`}
            <div class="dim-sm field-note" id="cmTodNote">A period reminds you at its reminder time and counts any dose inside its hours. Periods are set in Settings.</div>
            <div class="field-note txt-warn" id="cmTodWarn" hidden></div>
        </div>`;
    const timesFieldHtml = m => `<div class="field" id="cmTimesWrap"${['time', 'slots'].indexOf(todModeOf(m)) >= 0 ? '' : ' style="display:none"'}>
            <label>Clock time — one row per dose: count × strength (e.g. 23:00 · 2 × 5mg)</label>
            <div class="time-list" id="cmTimes">
                ${(() => {
                    const slots = D.getScheduleSlots(m || {});
                    // always show at least one time input — daily meds set their
                    // usual time here (leave blank to keep auto-detect)
                    const list = slots.length ? slots
                        : (m && m.scheduleTime && m.scheduleTime !== 'auto' ? [{ time: m.scheduleTime, dose: null }] : [{ time: '', dose: null }]);
                    return list.map(sl => {
                        // show exactly what the user typed (count/per persisted);
                        // legacy slots without it fall back to the supply-based split
                        const b = sl.count >= 1 && sl.per > 0 ? { count: sl.count, per: sl.per }
                            : (sl.dose != null && m
                                ? D.doseBreakdown(m, sl.dose, Store().state.pens)
                                : { count: 1, per: sl.dose != null ? sl.dose : '' });
                        return timeRowHtml(sl.time, sl.anchor, b.count, b.per != null ? b.per : '');
                    }).join('');
                })()}
                <button type="button" class="btn small" id="cmAddTime">+ add time</button>
            </div>
        </div>`;
    /** One clock-time row: the time, its name, and count × strength. */
    function timeRowHtml(time, anchor, count, per) {
        return `<span class="time-item"><input type="time" value="${escapeHtml(time || '')}" data-schedtime aria-label="Clock time">${anchorSelectHtml(anchor || '')}<input type="number" min="1" step="1" value="${escapeHtml(String(count))}" data-schedcount aria-label="How many at once" title="How many at once — 2 × 5mg = a 10mg dose"><span class="dim-sm">×</span><input type="number" min="0" step="any" value="${escapeHtml(String(per))}" data-scheddose placeholder="dose" aria-label="Strength of each" title="Strength of each (blank = usual)"><button type="button" class="icon-btn xs" data-deltime title="Remove" aria-label="Remove this time">✕</button></span>`;
    }
    const pharmaFieldsHtml = m => `<div class="field-row">
            ${durRow('cmLateOk', 'Late dose still OK within (0 = always skip)', m && m.missedDose ? m.missedDose.takeWithinDays : null, '', '0')}
            ${durRow('cmMinGap', 'Min gap between doses', m && m.missedDose ? m.missedDose.minGapDays : null, '', 'e.g. 3')}
        </div>
        <div class="field-row">
            ${durRow('cmHl', 'Half-life (leave empty if unknown)', m ? m.halfLife : null, '', 'unknown')}
            ${durRow('cmTtp', 'Time to peak (optional)', m && m.timeToPeak ? m.timeToPeak : null, '', '0')}
        </div>
        ${substanceFieldHtml(m)}
        <div class="field">
            <label for="cmGraphStep">Chart y-step (blank = auto)</label>
            <input type="number" step="0.1" min="0" id="cmGraphStep" value="${m && m.graphStep ? m.graphStep : ''}" placeholder="e.g. 2">
        </div>
        <div class="field">
            <label>Per-dose half-life override <button type="button" class="link" id="cmAdvToggle">${m && m.dose2halfLife ? 'hide' : 'show'}</button></label>
            <div id="cmDoseHl" style="display:${m && m.dose2halfLife ? '' : 'none'}"></div>
        </div>`;

    // Four groups instead of one long scroll: what it is, when it is taken, how it
    // is supplied, and the pharmacology and chart details most people never need,
    // which start folded away. Every field keeps its id, so nothing that reads the
    // form changes.
    const customFormHtml = m => `
        <div class="form-group"><div class="fg-title">Basics</div>
        ${nameRowHtml(m)}
        ${typeFieldHtml(m)}
        ${dosesFieldHtml(m)}
        ${unitRowHtml(m)}
        ${lookRowHtml(m)}
        </div>
        <div class="form-group" id="cmGroupSchedule"><div class="fg-title">Schedule</div>
        ${freqRowHtml(m)}
        ${prnFieldHtml(m)}
        ${daysFieldHtml(m)}
        ${todFieldHtml(m, false)}
        ${timesFieldHtml(m)}
        </div>
        <details class="form-group fg-advanced" id="cmPharma">
            <summary class="fg-title">Pharmacology <span class="dim-sm">— late-dose window, minimum gap, half-life, what it contains</span></summary>
        ${pharmaFieldsHtml(m)}
        </details>`;

    /**
     * Wire the form's fields and read them back. `root` holds the fields (the dialog,
     * or the med page's form); `wrap` is where their events are caught. The returned
     * `payload()` is the medication the fields describe, or null while the name or the
     * doses are missing.
     * @param {HTMLElement} root
     * @param {HTMLElement} wrap
     * @param {{base?: any, onChange?: () => void}} [opts]
     */
    function wireMedForm(root, wrap, opts) {
        const o = opts || {};
        let customBase = o.base || null; // the med the form was rendered from
        let cmSchedDay = customBase && customBase.scheduleDay ? customBase.scheduleDay : 'auto';
        let cmType = customBase ? (customBase.type || 'injection') : 'injection';
        const changed = () => { if (o.onChange) o.onChange(); };
        const q = sel => /** @type {any} */ (root.querySelector(sel));

        const parseDoses = () => (q('#cmDoses') ? q('#cmDoses').value : '')
            .split(',').map(x => parseFloat(x.trim())).filter(n => !isNaN(n) && n > 0);
        // Time of day is a dropdown in the dialog and radio buttons on the med page.
        const hasTod = () => !!(q('select#cmTod') || q('input[name="cmTod"]'));
        const todValue = () => {
            const sel = q('select#cmTod');
            if (sel) return sel.value;
            const r = q('input[name="cmTod"]:checked');
            return r ? r.value : 'auto';
        };
        const setTod = v => {
            const sel = q('select#cmTod');
            if (sel) { sel.value = v; return; }
            const r = q(`input[name="cmTod"][value="${CSS.escape(v)}"]`);
            if (r) r.checked = true;
        };

        // per-dose half-life grid follows the main half-life UNIT select —
        // stored values are always days, shown/entered in hours/days/weeks
        let doseHlEdits = {}; // dose -> days, survives unit switches/re-renders
        const hlUnitFactor = () => {
            const sel = q('#cmHlUnit');
            const u = sel ? sel.value : 'days';
            return u === 'minutes' ? 1 / 1440 : u === 'hours' ? 1 / 24 : u === 'weeks' ? 7 : 1;
        };
        const renderDoseHl = () => {
            const doseHlWrap = q('#cmDoseHl');
            if (!doseHlWrap) return;
            const doses = parseDoses();
            const src = Object.assign({}, (customBase && customBase.dose2halfLife) || {}, doseHlEdits);
            const f = hlUnitFactor();
            const sel = q('#cmHlUnit');
            const suffix = { minutes: 'min', hours: 'h', weeks: 'w' }[sel ? sel.value : 'days'] || 'd';
            const round = v => Math.round(v * 100) / 100;
            doseHlWrap.innerHTML = doses.length === 0
                ? '<div class="container-hint">Enter doses first.</div>'
                : `<div class="dose-hl-grid">${doses.map(x => `
                    <div class="dose-hl-cell"><span>${x}</span><input type="number" step="0.1" data-dosehl="${x}" aria-label="Half-life at ${x}" value="${src[x] != null ? round(src[x] / f) : ''}" placeholder="${q('#cmHl').value || '5'}"><span class="dim-sm">${suffix}</span></div>`).join('')}</div>`;
        };

        // A mass unit sets the mass of a dose, so the "mg per unit" box gives way to a
        // line saying what the dose counts as. The box stays in the form, hidden, with
        // the stored strength in it, so saving writes that strength back unchanged.
        const syncSubPer = () => {
            const box = /** @type {HTMLInputElement|null} */ (q('#cmSubPer'));
            const note = /** @type {HTMLElement|null} */ (q('#cmSubPerNote'));
            const unitSel = q('#cmUnit');
            if (!box || !note || !unitSel) return;
            const sub = q('#cmSubstance');
            const linked = !!(sub && sub.value && sub.value !== '__new');
            const text = massNote(unitSel.value, customBase && customBase.ingredients);
            box.hidden = !!text;
            note.textContent = text;
            note.hidden = !(text && linked);
        };

        /** The dialog's "Edit these details before adding": the form again, from a preset. */
        const renderCustomForm = m => {
            customBase = m || null;
            wrap.innerHTML = customFormHtml(m);
            cmSchedDay = m && m.scheduleDay ? m.scheduleDay : 'auto';
            cmType = m ? (m.type || 'injection') : 'injection';
            if (m && m.dose2halfLife) renderDoseHl();
            syncSubPer();
        };
        syncSubPer();

        // The weekdays picked in the chips, Sunday first.
        const pickedDays = () => Array.from(wrap.querySelectorAll('#cmSchedDay .chip.active'))
            .map(c => /** @type {HTMLElement} */ (c).dataset.day).filter(d => D.DAY_NAMES.indexOf(d) >= 0);
        // One row per picked day once there are two or more, keeping what was
        // already chosen on a row that stays.
        const syncDayRows = () => {
            const dr = wrap.querySelector('#cmDayRows');
            if (!dr) return;
            const keep = {};
            dr.querySelectorAll('[data-dayrow]').forEach(r => {
                const v = /** @type {HTMLSelectElement} */ (r.querySelector('[data-dayperiod]')).value;
                const t = /** @type {HTMLInputElement} */ (r.querySelector('[data-daytime]')).value;
                keep[/** @type {HTMLElement} */ (r).dataset.dayrow] = v.indexOf('period:') === 0 ? { period: v.slice(7) } : v === 'time' ? { time: t || '09:00' } : {};
            });
            const days = pickedDays();
            dr.innerHTML = days.length >= 2 ? days.map(day => dayRowHtml(Object.assign({ day }, keep[day] || {}))).join('') : '';
        };
        function addTimeRow() {
            const timesWrap = wrap.querySelector('#cmTimes');
            const span = document.createElement('span');
            span.className = 'time-item';
            // Built from the same helper as the rendered rows — a second
            // hand-written copy of this markup is how a new row would quietly
            // end up without an anchor picker.
            const tmp = document.createElement('span');
            tmp.innerHTML = timeRowHtml('', '', 1, '');
            span.innerHTML = /** @type {HTMLElement} */ (tmp.firstElementChild).innerHTML;
            timesWrap.insertBefore(span, wrap.querySelector('#cmAddTime'));
        }
        // Time of day decides whether the clock-time rows show; a clock time
        // needs one row and "several" at least two.
        const syncTod = () => {
            const rowsWrap = /** @type {HTMLElement|null} */ (wrap.querySelector('#cmTimesWrap'));
            if (!hasTod() || !rowsWrap) return;
            const v = todValue();
            rowsWrap.style.display = v === 'time' || v === 'slots' ? '' : 'none';
            // A period whose reminder is hours from when the doses are actually taken
            // is accepted, but said: the reminder is what the period changes.
            const warn = /** @type {HTMLElement|null} */ (wrap.querySelector('#cmTodWarn'));
            if (warn) {
                let text = '';
                const p = v.startsWith('period:') ? D.periodById(setNow(), v.slice(7)) : null;
                const doses = p && customBase && customBase.id ? Store().medDoses(customBase.id) : [];
                const det = doses.length ? D.detectSchedule(doses, customBase) : null;
                if (p && det && det.time) {
                    const mins = t => { const [h, mm] = String(t).split(':').map(Number); return h * 60 + mm; };
                    const d = Math.abs(mins(det.time) - mins(p.remindAt));
                    if (Math.min(d, 1440 - d) > 180) {
                        text = `Your doses are usually around ${tStr(det.time)}; ${p.name} reminds you at ${tStr(p.remindAt)}. The reminder time is set in Settings.`;
                    }
                }
                warn.textContent = text;
                warn.hidden = !text;
            }
            const n = wrap.querySelectorAll('#cmTimes .time-item').length;
            const want = v === 'slots' ? 2 : v === 'time' ? 1 : 0;
            for (let i = n; i < want; i++) addTimeRow();
        };
        syncTod();   // once on opening, so a saved period that is far off says so too
        const todFollowRows = () => {
            if (!hasTod()) return;
            const n = wrap.querySelectorAll('#cmTimes .time-item').length;
            if (n >= 2 && todValue() !== 'slots') setTod('slots');
            else if (n === 1 && todValue() === 'slots') setTod('time');
        };

        wrap.addEventListener('click', e => {
            const t = /** @type {HTMLElement} */ (e.target);
            const dayBtn = /** @type {HTMLElement|null} */ (t.closest('#cmSchedDay [data-day]'));
            if (dayBtn) {
                const dn = dayBtn.dataset.day;
                const chips = wrap.querySelectorAll('#cmSchedDay .chip');
                const setOn = (c, on) => { c.classList.toggle('active', on); c.setAttribute('aria-pressed', String(on)); };
                if (dn === 'auto' || dn === 'daily') {
                    // Auto and Every day replace any weekdays
                    cmSchedDay = dn;
                    chips.forEach(c => setOn(c, /** @type {HTMLElement} */ (c).dataset.day === dn));
                } else {
                    // weekdays toggle; the last one off goes back to Auto
                    setOn(dayBtn, !dayBtn.classList.contains('active'));
                    chips.forEach(c => { const cd = /** @type {HTMLElement} */ (c).dataset.day; if (cd === 'auto' || cd === 'daily') setOn(c, false); });
                    if (!pickedDays().length) { cmSchedDay = 'auto'; chips.forEach(c => { if (/** @type {HTMLElement} */ (c).dataset.day === 'auto') setOn(c, true); }); }
                }
                syncDayRows();
                changed();
                return;
            }
            if (t.closest('#cmAddTime')) {
                addTimeRow();
                todFollowRows();
                changed();
                return;
            }
            const del = t.closest('[data-deltime]');
            if (del) { del.closest('.time-item').remove(); todFollowRows(); changed(); return; }
            const typeBtn = /** @type {HTMLElement|null} */ (t.closest('#cmType [data-type]'));
            if (typeBtn) {
                cmType = typeBtn.dataset.type;
                wrap.querySelectorAll('#cmType .chip').forEach(c => c.classList.toggle('active', /** @type {HTMLElement} */ (c).dataset.type === cmType));
                changed();
                return;
            }
            const advToggle = t.closest('#cmAdvToggle');
            if (advToggle) {
                const doseHlWrap = /** @type {HTMLElement} */ (wrap.querySelector('#cmDoseHl'));
                const show = doseHlWrap.style.display === 'none';
                doseHlWrap.style.display = show ? '' : 'none';
                advToggle.textContent = show ? 'hide' : 'show';
                if (show) renderDoseHl();
                changed();
            }
        });
        // The substance select does two things: "+ Add a substance…" opens
        // the creator and then selects what it made, and choosing a substance
        // shows or hides the salt row — which only exists for the handful that
        // are dispensed as one.
        wrap.addEventListener('change', e => {
            const sel = /** @type {HTMLSelectElement} */ (e.target);
            if (sel.id !== 'cmSubstance') return;
            if (sel.value === '__new') {
                sel.value = sel.dataset.prev || '';
                addSubstance(newId => {
                    const fresh = wrap.querySelector('#cmSubstance');
                    if (!fresh) return;
                    const all = Store().allSubstances();
                    const made = all.find(x => x.id === newId);
                    if (!made) return;
                    const opt = document.createElement('option');
                    opt.value = made.id; opt.textContent = made.name;
                    sel.insertBefore(opt, sel.querySelector('option[value="__new"]'));
                    sel.value = made.id;
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                });
                return;
            }
            sel.dataset.prev = sel.value;
            const sub = Store().allSubstances().find(x => x.id === sel.value);
            const row = /** @type {HTMLElement|null} */ (wrap.querySelector('#cmSubSaltRow'));
            const saltSel = wrap.querySelector('#cmSubSalt');
            const forms = sub ? window.Substances.saltFormsFor(sub.id) : {};
            const any = Object.keys(forms).length > 0;
            if (row) row.style.display = any ? '' : 'none';
            if (saltSel && any) {
                saltSel.innerHTML = ['<option value="">— none / free base —</option>'].concat(
                    Object.keys(forms).map(k => `<option value="${escapeHtml(k)}"${
                        sub.defaultSalt === k ? ' selected' : ''}>${escapeHtml(k.replace(/-/g, ' '))} (x${forms[k]})</option>`)
                ).join('');
            }
        });
        wrap.addEventListener('input', e => {
            const t = /** @type {HTMLInputElement} */ (e.target);
            if (t.id === 'cmDoses') {
                const doseHlWrap = /** @type {HTMLElement|null} */ (wrap.querySelector('#cmDoseHl'));
                if (doseHlWrap && doseHlWrap.style.display !== 'none') renderDoseHl();
            }
            const dh = /** @type {HTMLInputElement|null} */ (t.closest('[data-dosehl]'));
            if (dh) {
                const v = parseFloat(dh.value);
                const key = parseFloat(dh.dataset.dosehl);
                if (!isNaN(v) && v > 0) doseHlEdits[key] = v * hlUnitFactor();
                else delete doseHlEdits[key];
            }
            changed();
        });
        // "How often" and "take when needed" contradict each other, so only one of
        // them can be live at a time. Leaving the interval editable while PRN is
        // ticked reads as though it still applies — it does not, and the saved
        // value would be discarded, which is worse than it being greyed out.
        function syncPrn() {
            const box = /** @type {HTMLInputElement|null} */ (wrap.querySelector('#cmPRN'));
            if (!box) return;
            const on = box.checked;
            ['cmFreq', 'cmFreqUnit'].forEach(id => {
                const el = /** @type {HTMLInputElement|null} */ (wrap.querySelector('#' + id));
                if (el) el.disabled = on;
            });
            const row = wrap.querySelector('#cmFreq');
            const field = row && row.closest('.field');
            if (field) field.classList.toggle('is-disabled', on);
            root.classList.toggle('is-prn', on);
        }
        syncPrn();

        wrap.addEventListener('change', e => {
            const t = /** @type {HTMLElement} */ (e.target);
            // switching the half-life unit re-labels the per-dose grid
            if (t.id === 'cmHlUnit') {
                const doseHlWrap = /** @type {HTMLElement|null} */ (wrap.querySelector('#cmDoseHl'));
                if (doseHlWrap && doseHlWrap.style.display !== 'none') renderDoseHl();
            }
            if (t.id === 'cmPRN') syncPrn();
            if (t.id === 'cmUnit' || t.id === 'cmSubstance') syncSubPer();
            if (t.id === 'cmTod' || /** @type {HTMLInputElement} */ (t).name === 'cmTod') syncTod();
            const dp = /** @type {HTMLSelectElement|null} */ (t.closest('[data-dayperiod]'));
            if (dp) {
                const tm = /** @type {HTMLInputElement} */ (dp.parentElement.querySelector('[data-daytime]'));
                tm.style.display = dp.value === 'time' ? '' : 'none';
                if (dp.value === 'time' && !tm.value) tm.value = '09:00';
            }
            changed();
        });
        if (customBase && customBase.dose2halfLife) renderDoseHl();

        /** The medication the fields describe, or null while the name or doses are missing. */
        function payload() {
            const name = q('#cmName').value.trim();
            const doses = parseDoses();
            if (!name || !doses.length) return null;
            // duration inputs carry their own hours/days/weeks unit
            const durDays = id => {
                const v = parseFloat(q('#' + id).value);
                if (isNaN(v)) return null;
                const u = q('#' + id + 'Unit').value;
                if (u === 'perday') return v > 0 ? Math.round((1 / v) * 100) / 100 : null;
                return u === 'minutes' ? v / 1440 : u === 'hours' ? v / 24 : u === 'weeks' ? v * 7 : v;
            };
            const subSel = q('#cmSubstance');
            const subId = subSel && subSel.value && subSel.value !== '__new' ? subSel.value : '';
            const subPer = parseFloat((q('#cmSubPer') || {}).value);
            const subSalt = (q('#cmSubSalt') || {}).value || undefined;
            const todMode = hasTod() ? todValue() : 'auto';
            const medPayload = {
                name,
                generic: q('#cmGeneric').value.trim(),
                type: cmType,
                doses,
                // null (not 0, not a sentinel) means PRN — see D.isPRN.
                frequency: (q('#cmPRN') || {}).checked
                    ? null : (durDays('cmFreq') || 7),
                // Empty means unknown, and unknown draws no curve. A
                // made-up 5 days here would give such a med a fictional one,
                // and outvote the half-life of the substance it is linked to.
                halfLife: durDays('cmHl'),
                timeToPeak: durDays('cmTtp') || 0,
                // the package size is set in Add to supply, which remembers it on the med
                penCapacity: customBase && customBase.penCapacity > 0 ? customBase.penCapacity : 4,
                pensPerPackage: customBase && customBase.pensPerPackage > 0 ? customBase.pensPerPackage : 1,
                unit: q('#cmUnit').value,
                color: q('#cmColor').value,
                category: q('#cmCategory').value,
                scheduleDay: cmSchedDay === 'daily' ? 'daily' : 'auto',
                // the clock-time rows count only when Time of day is a clock time
                // or several (hidden rows under Auto or a period are not a schedule)
                scheduleTimes: (todMode === 'time' || todMode === 'slots' ? Array.from(root.querySelectorAll('#cmTimes .time-item')) : []).map(item => {
                    const time = /** @type {HTMLInputElement} */ (item.querySelector('[data-schedtime]')).value;
                    const per = parseFloat(/** @type {HTMLInputElement} */ (item.querySelector('[data-scheddose]')).value);
                    const cntEl = /** @type {HTMLInputElement|null} */ (item.querySelector('[data-schedcount]'));
                    const count = cntEl ? (parseInt(cntEl.value) || 1) : 1;
                    const anchorEl = /** @type {HTMLSelectElement|null} */ (item.querySelector('[data-schedanchor]'));
                    const anchor = anchorEl && anchorEl.value ? anchorEl.value : null;
                    // stored dose = the TOTAL taken at that time; count/per
                    // remember exactly how the user typed it (2 × 5mg)
                    const total = (!isNaN(per) && per > 0) ? Math.round(per * count * 1000) / 1000 : null;
                    // The time still has to be valid — the anchor is a label ON a
                    // time, never a replacement for one, so this validator is
                    // deliberately unchanged.
                    return /^\d{1,2}:\d{2}$/.test(time)
                        ? { time, dose: total, count: total != null ? count : null, per: total != null ? per : null,
                            ...(anchor ? { anchor } : {}) }
                        : null;
                }).filter(Boolean),
                graphStep: parseFloat(q('#cmGraphStep').value) || null,
            };
            medPayload.scheduleTime = (medPayload.scheduleTimes[0] && medPayload.scheduleTimes[0].time) || 'auto';
            // Time of day as a period, and the weekdays. One
            // weekday stays the old single `scheduleDay`, so a weekly med saves
            // exactly as before; two or more become `scheduleDays`, each with
            // its own period or time, and set the interval to match.
            medPayload.schedulePeriod = todMode.indexOf('period:') === 0 ? todMode.slice(7) : null;
            const days = pickedDays();
            // An empty list is written only to clear one the med had; a med that never
            // had set weekdays gains no `scheduleDays` field from being saved.
            if (customBase && Array.isArray(customBase.scheduleDays) && customBase.scheduleDays.length) medPayload.scheduleDays = [];
            // Two or more set times a day on set weekdays: the times say
            // WHEN on each day, so every picked day (even one) is a bare entry in
            // `scheduleDays`, which the slot schedule reads. A single weekday as
            // the old `scheduleDay` would be ignored by it, and taken every day.
            if (days.length && medPayload.scheduleTimes.length >= 2) {
                medPayload.scheduleDay = 'days';
                medPayload.scheduleDays = days.map(day => ({ day }));
            } else if (days.length === 1) medPayload.scheduleDay = days[0];
            else if (days.length >= 2) {
                medPayload.scheduleDay = 'days';
                medPayload.scheduleDays = days.map(day => {
                    const row = root.querySelector(`#cmDayRows [data-dayrow="${day}"]`);
                    const v = row ? /** @type {HTMLSelectElement} */ (row.querySelector('[data-dayperiod]')).value : '';
                    const t = row ? /** @type {HTMLInputElement} */ (row.querySelector('[data-daytime]')).value : '';
                    if (v.indexOf('period:') === 0) return { day, period: v.slice(7) };
                    if (v === 'time' && /^\d{1,2}:\d{2}$/.test(t)) return { day, time: t };
                    return { day };
                });
                if (!D.isPRN(medPayload) && todMode !== 'slots') medPayload.frequency = Math.round((7 / days.length) * 100) / 100;
            }
            if (customBase && customBase.presetId) medPayload.presetId = customBase.presetId;
            // An explicit choice — including explicitly NONE — is the
            // user's, and is marked as such so upgradeMedFromPreset never
            // quietly puts the preset's ingredients back (and so preset
            // reconciliation never offers to overwrite it).
            // Only the FIRST ingredient is on the form, so the rest of a
            // combination product (Panadeine Forte's codeine) is carried over
            // untouched. Rebuilding the list from the one field deleted it.
            if (subId) {
                const rest = (customBase && Array.isArray(customBase.ingredients))
                    ? customBase.ingredients.slice(1) : [];
                medPayload.ingredients = [Object.assign({},
                    (customBase && customBase.ingredients && customBase.ingredients[0]) || {}, {
                        substanceId: subId,
                        mgPerDoseUnit: subPer > 0 ? subPer : 1,
                    })].concat(rest);
                if (subSalt) medPayload.ingredients[0].salt = subSalt;
                else delete medPayload.ingredients[0].salt;
            } else {
                medPayload.ingredients = null;
            }
            // 2+ usual times a day only make sense with a multi-daily
            // frequency — derive it so the slot schedule actually applies
            // …but never for a PRN med. `null >= 0.95` is already false so this
            // happens to be safe, but only by coercion — spelling it out so a
            // later edit cannot quietly give an as-needed med an interval again.
            if (!D.isPRN(medPayload)
                && medPayload.scheduleTimes.length >= 2 && medPayload.frequency >= 0.95) {
                medPayload.frequency = Math.round((1 / medPayload.scheduleTimes.length) * 100) / 100;
            }
            // missed-dose window — keep the preset's note + source, override the
            // numbers (entered with hour/day/week units, stored in days)
            // A field still showing the stored number (as it was drawn, rounded to its
            // unit) is that number, kept exactly: hours back to days is not exact
            // (0.4 days is 9.6 hours, and 9.6 / 24 is 0.39999999999999997).
            const md0 = (customBase && customBase.missedDose) || {};
            const asDrawn = (id, days) => {
                if (days == null || isNaN(Number(days))) return false;
                const d0 = durVal(Number(days), null, false);
                return String(d0.val) === q('#' + id).value && d0.unit === q('#' + id + 'Unit').value;
            };
            const lateOk = asDrawn('cmLateOk', md0.takeWithinDays) ? md0.takeWithinDays : durDays('cmLateOk');
            const minGap = asDrawn('cmMinGap', md0.minGapDays) ? md0.minGapDays : durDays('cmMinGap');
            // customBase = whatever the form was rendered from (an edited med OR a
            // preset being tweaked before adding). The two fields start filled from
            // it, so what they hold now is the answer: a blank field is no value
            // (a blank late window means no guidance; the common rule applies).
            // While the late window is the one the guidance came with, its note and
            // source stay; a different window is the person's own, so the published
            // note and link (which would contradict it) are dropped.
            {
                const base = (customBase && customBase.missedDose) || {};
                const baseWin = base.takeWithinDays != null ? Number(base.takeWithinDays) : null;
                const sameWin = lateOk == null ? baseWin == null : baseWin != null && Math.abs(lateOk - baseWin) < 1e-6;
                const md = Object.assign({}, base, { takeWithinDays: lateOk, minGapDays: minGap });
                if (!sameWin) { delete md.note; delete md.sourceUrl; delete md.sourceLabel; }
                medPayload.missedDose = md.takeWithinDays == null && md.minGapDays == null && !md.note ? null : md;
            }
            // pharmacology extras the form has no fields for ride along too
            if (customBase) {
                ['titration', 'splitDose', 'clicksPerDose'].forEach(k => {
                    if (customBase[k] != null && medPayload[k] == null) medPayload[k] = customBase[k];
                });
            }
            const hlInputs = root.querySelectorAll('[data-dosehl]');
            const doseHlWrap = /** @type {HTMLElement|null} */ (q('#cmDoseHl'));
            if (doseHlWrap && doseHlWrap.style.display !== 'none' && hlInputs.length) {
                const map = {};
                const f = hlUnitFactor(); // entered in the selected unit, stored in days
                hlInputs.forEach(inp => {
                    const v = parseFloat(/** @type {HTMLInputElement} */ (inp).value);
                    if (!isNaN(v) && v > 0) map[parseFloat(/** @type {HTMLElement} */ (inp).dataset.dosehl)] = v * f;
                });
                // clearing every box removes the overrides (null overwrites on edit)
                medPayload.dose2halfLife = Object.keys(map).length ? map : null;
            }
            // Provenance follows what the user actually changed. A field edited
            // here is theirs from now on; one left alone keeps its provenance,
            // so a curated number still gets corrections. Marking everything
            // 'user' froze curated values; marking nothing let the next load
            // revert an edit back to the preset (presetDiff's auto rows).
            // Durations round-trip through rounded display units, so a number
            // within 0.1% of the original is the original, kept exactly.
            if (customBase) {
                const prov = Object.assign({}, customBase._prov || {});
                const same = (a, b) => {
                    if (typeof a === 'number' && typeof b === 'number')
                        return Math.abs(a - b) <= 1e-3 * Math.max(Math.abs(a), Math.abs(b));
                    return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
                };
                Store().PROVENANCE_FIELDS.forEach(k => {
                    if (!(k in medPayload)) return;
                    if (same(medPayload[k], customBase[k])) medPayload[k] = customBase[k];
                    else prov[k] = 'user';
                });
                medPayload._prov = prov;
            } else {
                medPayload._prov = { ingredients: 'user' };
            }
            return medPayload;
        }

        return { payload, parseDoses, renderCustomForm, syncPrn };
    }

    /**
     * Save only what was changed in the form: each field whose value differs from what
     * the form gave when it was drawn (`before`) is written over the medication as it
     * is now, and marked the person's own. Fields left alone keep the stored value and
     * its provenance, even if that changed meanwhile (a sync, a supply's pack size, a
     * built-in update taken). Returns whether anything was written.
     */
    function saveMedChanges(medId, before, after) {
        const norm = v => JSON.stringify(v == null ? null : v);
        const keys = Object.keys(after).filter(k => k !== '_prov' && norm(after[k]) !== norm(before[k]));
        if (!keys.length) return false;
        const prov = after._prov || {};
        Store().update(s => {
            const i = s.meds.findIndex(x => x.id === medId);
            if (i < 0) return;
            const next = Object.assign({}, s.meds[i]);
            const nextProv = Object.assign({}, next._prov || {});
            keys.forEach(k => {
                next[k] = after[k];
                if (prov[k] === 'user') nextProv[k] = 'user';
            });
            next._prov = nextProv;
            s.meds[i] = next;
        });
        return true;
    }

    /** Save the form's medication over an existing one: every field it has, the rest kept. */
    function saveMedEdit(medId, medPayload) {
        Store().update(s => {
            const i = s.meds.findIndex(x => x.id === medId);
            if (i >= 0) s.meds[i] = Object.assign({}, s.meds[i], medPayload);
        });
    }

    function addMed(editMed) {
        const isEdit = !!editMed;
        let mode = isEdit ? 'custom' : 'preset';
        let preset = null;

        // The Jump menu: the page's own menu, not the browser's, so it looks like the rest of the page.
        const jumpMenuHtml = () => {
            const g = D.presetGroupsFor(Store().state.settings);
            const item = c => `<button type="button" class="jump-item" data-jump="${escapeHtml(c)}">${escapeHtml(c)}</button>`;
            return g.shown.map(item).join('')
                + (g.hidden.length ? `<div class="jump-sep">Hidden groups</div>${g.hidden.map(item).join('')}` : '')
                + `<div class="jump-sep"></div><button type="button" class="jump-item jump-groups" id="presetGroupsBtn" data-groups-open
                    aria-expanded="false" aria-controls="presetGroupsPanel">Show groups…</button>`;
        };
        // Which groups of presets are listed. They live here, where they act.
        const groupsPanelHtml = () => {
            const set = Store().state.settings;
            const shown = D.presetGroupsFor(set).shown;
            return `<div class="sr-sub">Groups to list</div>
                <div class="chip-grp">${D.presetCategories().map(c => `<button type="button" class="chip sm ${shown.includes(c) ? 'active' : ''}" data-preset-group="${escapeHtml(c)}" aria-pressed="${shown.includes(c)}">${escapeHtml(c)}</button>`).join('')}</div>
                <div class="dim-sm">Hidden groups are still found by search, the Jump list and “Show all groups”.</div>
                <div class="setting-row"><span class="sr-sub">Group chips under the search (one-tap shortcuts)</span>
                    <div class="toggle ${set.presetChipRow === true ? 'on' : ''}" data-toggle="presetChipRow"
                        role="switch" tabindex="0" aria-checked="${set.presetChipRow === true}" aria-label="Group chips under the search"></div></div>
                <button type="button" class="btn small ghost" data-groups-done>Done</button>`;
        };

        openModal({
            title: isEdit ? `Edit ${editMed.name}` : 'Add medication',
            sub: isEdit ? 'Changes only affect this account.' : 'Pick a preset or set up something custom.',
            bodyHtml: `
                ${isEdit ? '' : `
                <div class="mode-row">
                    <div class="chip-grp" id="modeChips">
                        <button class="chip ${mode === 'preset' ? 'active' : ''}" data-mode="preset">From preset</button>
                        <button class="chip ${mode === 'custom' ? 'active' : ''}" data-mode="custom">Custom med</button>
                    </div>
                    <div class="jump-wrap" id="presetJump">
                        <button type="button" class="chip jump-btn" id="presetJumpBtn" aria-haspopup="true" aria-expanded="false">Jump <span class="jump-caret">▾</span></button>
                        <div class="jump-menu" id="presetJumpMenu" hidden>${jumpMenuHtml()}</div>
                    </div>
                </div>
                <div class="preset-groups" id="presetGroupsPanel" hidden>${groupsPanelHtml()}</div>
                <div id="presetWrap">
                    <div class="field nomb"><input id="presetSearch" placeholder="Search presets…" aria-label="Search presets" autofocus></div>
                    <div class="chip-scroll" id="presetJumpBar" aria-label="Groups"></div>
                    <div class="preset-grid" id="presetGrid"></div>
                    <div id="presetDetails"></div>
                </div>`}
                <div id="customWrap" style="display:${mode === 'custom' || isEdit ? '' : 'none'}">${customFormHtml(editMed)}</div>
                ${isEdit ? '' : `<label class="check-line past-doses"><input type="checkbox" id="amPastDoses">
                    <span>Already taking it? Add past doses next</span></label>`}`,
            footHtml: `
                <button class="btn ghost" data-act="cancel">Cancel</button>
                <button class="btn primary" data-act="save" ${isEdit ? '' : 'disabled'}>${Icons.check} ${isEdit ? 'Save changes' : 'Add medication'}</button>`,
            onMount(modal, close) {
                // Editing is mostly changing when it is taken, so the Schedule group comes
                // first there instead of a screen down, below the name and the doses.
                if (isEdit) {
                    const wrap = modal.querySelector('#customWrap'), sched = modal.querySelector('#cmGroupSchedule');
                    if (wrap && sched) wrap.prepend(sched);
                }
                const saveBtn = modal.querySelector('[data-act="save"]');
                const customWrap = modal.querySelector('#customWrap');
                const refreshSaveState = () => {
                    if (mode === 'preset') { saveBtn.disabled = !preset; return; }
                    const name = modal.querySelector('#cmName').value.trim();
                    const doses = form.parseDoses();
                    saveBtn.disabled = !(name && doses.length);
                };
                // custom form behaviour — DELEGATED from customWrap so the form
                // can be re-rendered (e.g. prefilled from a preset) without rebinding
                const form = wireMedForm(modal, customWrap, { base: editMed || null, onChange: () => refreshSaveState() });
                // What the form says before anything is touched. Saving an edit writes
                // only the fields that differ from this, so a field the form cannot
                // show exactly (or has no input for) keeps its stored value.
                const initial = isEdit ? form.payload() : null;

                let showAllGroups = false;
                // Scroll the list so a group's heading sits at the top. A hidden group is
                // listed first (show all), and a search is cleared so the group is there.
                const jumpTo = cat => {
                    const search = modal.querySelector('#presetSearch');
                    if (D.presetGroupsFor(Store().state.settings).hidden.includes(cat)) showAllGroups = true;
                    if (search && search.value) search.value = '';
                    renderPresets('');
                    const head = [...modal.querySelectorAll('#presetGrid .preset-cat')].find(h => h.dataset.cat === cat);
                    if (head) head.scrollIntoView({ block: 'start', behavior: 'smooth' });
                };
                const renderPresets = filter => {
                    const grid = modal.querySelector('#presetGrid');
                    if (!grid) return;
                    const q = (filter || '').toLowerCase();
                    const existing = new Set(Store().state.meds.map(m => m.presetId));
                    const matches = D.MED_PRESETS.filter(p => !q
                        || p.name.toLowerCase().includes(q)
                        || (p.generic || '').toLowerCase().includes(q)
                        // Brands live in `aka`, so searching "Elvanse" has to
                        // find a preset called "Vyvanse". Without this line the drug
                        // would be unfindable by the name on its box.
                        || (p.aka || []).some(a => a.toLowerCase().includes(q))
                        || (p.category || '').toLowerCase().includes(q));
                    const card = p => `<button class="preset ${preset && preset.presetId === p.presetId ? 'active' : ''} ${existing.has(p.presetId) ? 'dim' : ''}" data-preset="${p.presetId}">
                            <div class="p-name">${p.name}<span class="p-type">${p.type}</span></div>
                            <div class="p-meta">${p.generic} · ${p.doses.length} ${p.doses.length === 1 ? 'dose' : 'doses'} ·${D.fmtFreq(p.frequency)}${existing.has(p.presetId) ? ' · added' : ''}</div>
                            ${(p.aka || []).length ? `<div class="p-aka dim-sm">also sold as ${escapeHtml(p.aka[0])}</div>` : ''}
                        </button>`;
                    // The groups the person chose to show; a search, "Show all groups" or a
                    // jump to a hidden group lists every group.
                    const groups = D.presetGroupsFor(Store().state.settings);
                    const cats = q || showAllGroups ? groups.shown.concat(groups.hidden) : groups.shown;
                    const drawn = cats.filter(cat => matches.some(p => p.category === cat));
                    grid.innerHTML = drawn
                        .map(cat => `<div class="preset-cat" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</div>`
                            + matches.filter(p => p.category === cat).map(card).join(''))
                        .join('') || '<div class="empty pad-sm"><div class="em-sub">No matches — try a custom med</div></div>';
                    const moreN = !q && !showAllGroups ? groups.hidden.length : 0;
                    if (moreN) grid.insertAdjacentHTML('beforeend',
                        `<button type="button" class="btn small ghost preset-more" data-show-all>Show all groups (${moreN} more)</button>`);
                    const bar = modal.querySelector('#presetJumpBar');
                    if (bar) {
                        bar.innerHTML = drawn.length > 1
                            ? drawn.map(cat => `<button type="button" class="chip sm" data-jump="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`).join('') : '';
                        // The Jump menu does the same job, so the row is off unless switched on
                        // in Settings (kept, not removed: some prefer one tap over a menu).
                        const rowOn = Store().state.settings.presetChipRow === true;
                        bar.style.display = rowOn && drawn.length > 1 ? '' : 'none';
                    }
                    // details of the selected preset, with a route to tweak them
                    const det = modal.querySelector('#presetDetails');
                    if (det) det.innerHTML = !preset ? '' : `
                        <div class="container-hint col preset-details">
                            <div><strong>${preset.name}</strong> — ${D.fmtFreq(preset.frequency)} · half-life ${D.fmtDur(preset.halfLife)}${preset.timeToPeak ? ` · peaks after ${D.fmtDur(preset.timeToPeak)}` : ''} · ${preset.penCapacity} ${preset.type === 'pill' ? 'tablets' : 'doses'} per ${D.containerName(preset)}</div>
                            <div>Doses: ${preset.doses.join(', ')} ${preset.unit}</div>
                            <button type="button" class="btn small" id="presetEditBtn" style="margin-top:6px">${Icons.edit} Edit these details before adding</button>
                        </div>`;
                };
                renderPresets();

                const presetGrid = modal.querySelector('#presetGrid');
                const jumpBar = modal.querySelector('#presetJumpBar');
                if (jumpBar) jumpBar.addEventListener('click', e => {
                    const b = e.target.closest('[data-jump]');
                    if (b) jumpTo(b.dataset.jump);
                });
                const jumpBtn = modal.querySelector('#presetJumpBtn');
                const jumpMenu = modal.querySelector('#presetJumpMenu');
                const setJumpOpen = open => {
                    if (!jumpMenu || !jumpBtn) return;
                    jumpMenu.hidden = !open;
                    jumpBtn.setAttribute('aria-expanded', String(open));
                    jumpBtn.classList.toggle('active', open);
                };
                if (jumpBtn) jumpBtn.addEventListener('click', e => { e.stopPropagation(); setJumpOpen(jumpMenu.hidden); });
                if (jumpMenu) jumpMenu.addEventListener('click', e => {
                    // "Show groups…": which groups are listed, folded under the menu
                    if (e.target.closest('[data-groups-open]')) {
                        setJumpOpen(false);
                        const panel = /** @type {HTMLElement|null} */ (modal.querySelector('#presetGroupsPanel'));
                        if (panel) {
                            panel.hidden = !panel.hidden;
                            const gb = modal.querySelector('#presetGroupsBtn');
                            if (gb) gb.setAttribute('aria-expanded', String(!panel.hidden));
                            if (!panel.hidden) { const first = /** @type {HTMLElement|null} */ (panel.querySelector('[data-preset-group]')); if (first) first.focus(); }
                        }
                        return;
                    }
                    const b = e.target.closest('[data-jump]');
                    if (!b) return;
                    setJumpOpen(false);
                    jumpTo(b.dataset.jump);
                });
                // a tap anywhere else, or Escape, closes the menu (Escape only the menu, not the modal)
                modal.addEventListener('click', e => { if (!e.target.closest('#presetJump')) setJumpOpen(false); });
                modal.addEventListener('keydown', e => {
                    if (e.key === 'Escape' && jumpMenu && !jumpMenu.hidden) { e.stopPropagation(); setJumpOpen(false); jumpBtn.focus(); }
                }, true);
                if (presetGrid) presetGrid.addEventListener('click', e => {
                    if (e.target.closest('[data-show-all]')) {
                        showAllGroups = true;
                        renderPresets(modal.querySelector('#presetSearch').value);
                        return;
                    }
                    const b = e.target.closest('[data-preset]');
                    if (!b) return;
                    preset = D.MED_PRESETS.find(p => p.presetId === b.dataset.preset);
                    renderPresets(modal.querySelector('#presetSearch').value);
                    refreshSaveState();
                });
                const presetSearch = modal.querySelector('#presetSearch');
                if (presetSearch) presetSearch.addEventListener('input', () => renderPresets(presetSearch.value));

                // Show groups… (in the Jump menu): which preset groups are listed, and the chip row
                const groupsPanel = /** @type {HTMLElement|null} */ (modal.querySelector('#presetGroupsPanel'));
                function hideGroups() {
                    if (groupsPanel) groupsPanel.hidden = true;
                    const gb = modal.querySelector('#presetGroupsBtn');
                    if (gb) gb.setAttribute('aria-expanded', 'false');
                }
                if (groupsPanel) {
                    const redrawGroups = () => {
                        // keepFocus: the chip or switch just pressed keeps keyboard focus
                        window.UI.keepFocus(groupsPanel, () => { groupsPanel.innerHTML = groupsPanelHtml(); });
                        if (jumpMenu) {
                            jumpMenu.innerHTML = jumpMenuHtml();
                            const gb = jumpMenu.querySelector('#presetGroupsBtn');
                            if (gb) gb.setAttribute('aria-expanded', 'true');
                        }
                        renderPresets(presetSearch ? presetSearch.value : '');
                    };
                    groupsPanel.addEventListener('click', e => {
                        const t = /** @type {HTMLElement} */ (e.target);
                        const g = /** @type {HTMLElement|null} */ (t.closest('[data-preset-group]'));
                        if (g) {
                            Store().update(s => {
                                const all = D.presetCategories();
                                const cur = D.presetGroupsFor(s.settings).shown.slice();
                                const i = cur.indexOf(g.dataset.presetGroup);
                                if (i >= 0) cur.splice(i, 1); else cur.push(g.dataset.presetGroup);
                                // all ticked, or none: the same as never choosing, so every group is
                                // listed (an empty list, not a deleted key, so the change syncs)
                                s.settings.presetGroups = cur.length && cur.length < all.length ? all.filter(c => cur.includes(c)) : [];
                            });
                            redrawGroups();
                            return;
                        }
                        if (t.closest('[data-groups-done]')) {
                            groupsPanel.hidden = true;
                            const gb = modal.querySelector('#presetGroupsBtn');
                            if (gb) gb.setAttribute('aria-expanded', 'false');
                            // focus goes back to where the panel was opened from
                            const jb = /** @type {HTMLElement|null} */ (modal.querySelector('#presetJumpBtn'));
                            if (jb) jb.focus();
                            return;
                        }
                        if (t.closest('[data-toggle="presetChipRow"]')) {
                            Store().update(s => { s.settings.presetChipRow = !(s.settings.presetChipRow === true); });
                            redrawGroups();
                        }
                    });
                }

                const modeChips = modal.querySelector('#modeChips');
                if (modeChips) modeChips.addEventListener('click', e => {
                    const b = e.target.closest('[data-mode]');
                    if (!b) return;
                    mode = b.dataset.mode;
                    modeChips.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.mode === mode));
                    modal.querySelector('#presetWrap').style.display = mode === 'preset' ? '' : 'none';
                    modal.querySelector('#presetJump').style.display = mode === 'preset' ? '' : 'none';
                    // the groups panel belongs to the preset list
                    if (mode !== 'preset') hideGroups();
                    modal.querySelector('#customWrap').style.display = mode === 'custom' ? '' : 'none';
                    refreshSaveState();
                });

                // "Edit these details before adding" — preset values, custom form
                modal.addEventListener('click', e => {
                    if (!e.target.closest('#presetEditBtn') || !preset) return;
                    mode = 'custom';
                    const modeChipsEl = modal.querySelector('#modeChips');
                    if (modeChipsEl) modeChipsEl.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c.dataset.mode === 'custom'));
                    modal.querySelector('#presetWrap').style.display = 'none';
                    modal.querySelector('#presetJump').style.display = 'none';
                    hideGroups();
                    customWrap.style.display = '';
                    form.renderCustomForm(Object.assign({}, preset));
                    refreshSaveState();
                });

                modal.querySelector('[data-act="cancel"]').addEventListener('click', close);
                // The history estimator is optional: ticked, it opens next (its own ways out
                // each say what happened); otherwise the toast offers it.
                const afterAdd = med => {
                    const past = /** @type {HTMLInputElement|null} */ (modal.querySelector('#amPastDoses'));
                    if (past && past.checked) { M().backfill(med); return; }
                    toast(`${med.name} added`, '', { actions: [{ label: 'Add past doses', act: () => M().backfill(med) }] });
                };
                saveBtn.addEventListener('click', () => {
                    if (mode === 'preset' && preset) {
                        const id = preset.presetId + '-' + Date.now().toString(36);
                        const med = Object.assign({}, preset, { id });
                        Store().update(s => { s.meds.push(med); s.activeMedId = med.id; });
                        close();
                        afterAdd(med);
                        return;
                    }
                    const medPayload = form.payload();
                    if (!medPayload) return;
                    if (isEdit) {
                        if (initial) toast(saveMedChanges(editMed.id, initial, medPayload) ? 'Medication updated' : 'Nothing to save');
                        else { saveMedEdit(editMed.id, medPayload); toast('Medication updated'); }
                        close();
                        return;
                    }
                    const newMed = Object.assign({ id: medPayload.name.toLowerCase().replace(/\s+/g, '-') + '-' + Date.now().toString(36) }, medPayload);
                    Store().update(s => {
                        s.meds.push(newMed);
                        s.activeMedId = newMed.id;
                    });
                    close();
                    afterAdd(newMed);
                });
            },
        });
    }

    // The form's pieces, for a medication's own page (med-page.js).
    window.MedForm = {
        wire: wireMedForm, saveEdit: saveMedEdit, saveChanges: saveMedChanges, todModeOf,
        nameRowHtml, typeFieldHtml, unitSelectHtml, lookRowHtml, freqRowHtml, prnFieldHtml, daysFieldHtml,
        todFieldHtml, timesFieldHtml, pharmaFieldsHtml,
    };

    // Each file adds to the shared namespace rather than replacing it, so app.js can
    // keep one reference and the load order below stops mattering.
    Object.assign(window.Modals = window.Modals || {}, { addContainers, editPen, addMed });
})();
