// ================================================
// settings-track.js — Settings > What I track: medications (and how one is picked,
// and injection sites), weight, pain and blood tests. Each is a switch; what it
// controls shows only while it is on. The injection site list has its own screen.
// ================================================
(function () {
    'use strict';
    const D = window.MedData;
    const { Icons, $, $$, escapeHtml } = window.UI;
    const K = window.SettingsUI;

    /** The hub row: what is switched on. */
    function status(S) {
        const set = S.state.settings;
        const on = [];
        if (set.medsTrackingEnabled !== false) on.push('Meds');
        if (set.weightTrackingEnabled !== false) on.push('weight');
        if (set.painTrackingEnabled) on.push('pain');
        if (set.labsTrackingEnabled) on.push('blood tests');
        if (!on.length) return 'Nothing switched on';
        const s = on.join(', ');
        return s.charAt(0).toUpperCase() + s.slice(1);
    }

    const sitesStatus = set => {
        const n = (set.shotLocations || []).length;
        return `${n} site${n === 1 ? '' : 's'}`;
    };

    function painScaleHelp(set) {
        const P = window.Pain;
        return {
            dvprs: 'The Defense and Veterans Pain Rating Scale (DVPRS): each number has words for how it affects you, and it comes with a short daily check-in (activity, sleep, mood, stress). It is a tested scale, used exactly as published.',
            mankoski: `The Mankoski Pain Scale: each number says what the pain stops you doing. Andrea Mankoski, a patient, wrote it to explain her pain to her doctors. One study of 200 US veterans with long-term pain found it valid and reliable, and it was the scale they most often preferred (<a href="${P.WORD_SETS.mankoski.study.url}" target="_blank" rel="noopener noreferrer">${P.WORD_SETS.mankoski.study.label}</a>). ${P.WORD_SETS.mankoski.credit} Shown without its column on which painkillers work at each level.`,
            nrs: 'A plain 0-10: 0 is no pain, 10 is pain as bad as you can imagine.',
            own: 'A plain 0-10 with your own description on each number. You can copy in any scale you like, such as one from your pain clinic.',
        }[P.scaleChoice(set)];
    }

    function mainView(ctx) {
        const S = ctx.S, set = ctx.set;
        const chip = K.chip;
        const medsOn = set.medsTrackingEnabled !== false;
        const order = set.medPickerOrder || 'smart';

        const medsBody = K.row('Track medications', K.toggle('medsTrackingEnabled', medsOn),
            { note: medsOn ? 'Doses, supply and reminders' : 'Off: the medication pages and reminders are hidden. Nothing you logged is deleted.' })
            + (medsOn ? [
                K.chipRow('When picking a med',
                    chip('medPickerOrder', 'smart', 'Smart', order) + chip('medPickerOrder', 'most', 'Most taken', order)
                    + chip('medPickerOrder', 'time', 'Time of day', order) + chip('medPickerOrder', 'az', 'A-Z', order)
                    + chip('medPickerOrder', 'custom', 'My order', order),
                    { id: 'medOrderRow' }),
                order === 'custom' ? `<div class="order-list">${D.orderMedsForPicker(S.state.meds, S.state.shots, set, undefined, S.state.skips).map((m, i, all) => `
                    <div class="order-row"><span class="ml-dot" style="background:${escapeHtml(m.color || '#5fc8c8')}"></span><span class="order-name">${escapeHtml(m.name)}</span>
                        <button type="button" class="icon-btn" data-order-move="${escapeHtml(m.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(m.name)} up">${Icons.arrowUp}</button>
                        <button type="button" class="icon-btn" data-order-move="${escapeHtml(m.id)}" data-dir="1" ${i === all.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(m.name)} down">${Icons.arrowDn}</button></div>`).join('')}</div>` : '',
                K.row('Injection sites', K.toggle('shotLocationTrackingEnabled', !!set.shotLocationTrackingEnabled),
                    { note: 'Pick where each injection went, and see the next one in turn' }),
                set.shotLocationTrackingEnabled ? `<div class="set-list set-list-solo">${K.link('track/sites', 'Injection sites', escapeHtml(sitesStatus(set)))}</div>` : '',
            ].join('') : '');

        const wOn = set.weightTrackingEnabled !== false;
        const unit = D.unitLabel(set.weightUnit);
        const weightBody = K.row('Track weight', K.toggle('weightTrackingEnabled', wOn), { note: 'The weight card, its chart and BMI' })
            + (wOn ? [
                K.chipRow('Unit', chip('weightUnit', 'kg', 'kg', set.weightUnit) + chip('weightUnit', 'lbs', 'lbs', set.weightUnit)
                    + chip('weightUnit', 'st-lbs', 'st & lbs', set.weightUnit), { id: 'weightUnitRow' }),
                K.row(`Goal weight (${unit})`, `<input class="setting-input" type="number" step="0.1" data-num="goalKg" aria-label="Goal weight (${unit})" value="${set.goalKg != null ? D.weightValue(set.goalKg, set.weightUnit).toFixed(1) : ''}" placeholder="—">`),
                K.row(`Start weight (${unit})`, `<input class="setting-input" type="number" step="0.1" data-num="startKg" aria-label="Start weight (${unit})" value="${set.startKg != null ? D.weightValue(set.startKg, set.weightUnit).toFixed(1) : ''}" placeholder="auto">`,
                    { note: 'Empty: your first weight' }),
                K.row('Show BMI', K.toggle('showBmi', !!set.showBmi)),
                set.showBmi ? K.row('Height (cm)', `<input class="setting-input" type="number" step="0.1" data-num="userHeight" aria-label="Height (cm)" value="${set.userHeight != null ? set.userHeight : ''}" placeholder="e.g. 170">`, { id: 'heightRow' }) : '',
            ].join('') : '');

        const P = window.Pain;
        const pOn = !!set.painTrackingEnabled;
        const scale = P.scaleChoice(set);
        const painBody = K.row('Track pain', K.toggle('painTrackingEnabled', pOn), { note: 'Where it hurts, how much, and whether a dose helped' })
            + (pOn ? [
                K.chipRow('Scale', ['dvprs', 'mankoski', 'nrs', 'own'].map(v => chip('painScale', v,
                    { dvprs: 'Described: DVPRS', mankoski: 'Described: Mankoski', nrs: 'Plain 0-10', own: 'My own words' }[v], scale)).join(''), { id: 'painScaleRow' }),
                scale === 'own' ? K.row(P.ownWords(set) ? 'Your descriptions' : 'Nothing written yet',
                    `<button type="button" class="btn small" id="painWordsBtn">${Icons.edit} ${P.ownWords(set) ? 'Edit' : 'Write them'}</button>`) : '',
                K.chipRow('Up front when logging', [['kind', 'Kind'], ['context', 'When'], ['coping', 'Carry on?'], ['note', 'Note']].map(([k, l]) =>
                    `<button type="button" class="chip ${(set.painQuickFields || []).includes(k) ? 'active' : ''}" data-pq="${k}">${l}</button>`).join(''),
                { note: 'The rest stays under "More detail".' }),
            ].join('') : '');

        const lOn = !!set.labsTrackingEnabled;
        const nLabs = (S.state.labs || []).length;
        const labsBody = K.row('Blood tests (experimental)', K.toggle('labsTrackingEnabled', lOn))
            + (lOn ? K.row(`${nLabs} result${nLabs === 1 ? '' : 's'}`, '<button type="button" class="btn small" data-act="open-labs">Open Blood tests</button>') : '');

        const html = [
            K.panel(ctx, {
                id: 'medsBlock', label: 'Medications', scope: 'account', body: medsBody,
                help: medsOn ? 'When picking a med: Smart lists the next to take first (overdue, then the soonest), then as-needed meds by what you usually take at this time of day. My order lets you set the order yourself.' : '',
            }),
            K.panel(ctx, { id: 'weightBlock', label: 'Weight', scope: 'account', body: weightBody }),
            K.panel(ctx, { id: 'painBlock', label: 'Pain', scope: 'account', help: pOn ? painScaleHelp(set) : '', body: painBody }),
            K.panel(ctx, {
                id: 'labsBlock', label: 'Blood tests', scope: 'account',
                help: 'Type in your blood test results to see them over time against your dose changes. For estradiol and vitamin D it estimates the level between tests, fitted to your own results. Experimental, and not medical advice.',
                body: labsBody,
            }),
        ].join('');

        return {
            title: 'What I track', html,
            bind() {
                const d = ctx.drawer;
                const wordsBtn = $('#painWordsBtn', d);
                if (wordsBtn) wordsBtn.addEventListener('click', () => window.Modals.painWords(ctx.render));
                $$('[data-pq]', d).forEach(b => b.addEventListener('click', () => {
                    const k = b.dataset.pq;
                    S.update(s => {
                        const cur = Array.isArray(s.settings.painQuickFields) ? s.settings.painQuickFields : [];
                        s.settings.painQuickFields = cur.includes(k) ? cur.filter(x => x !== k) : cur.concat(k);
                    });
                    ctx.render();
                }));
                $$('[data-order-move]', d).forEach(b => b.addEventListener('click', () => {
                    // The current order is what is on screen; moving one writes the whole list,
                    // so a med added later simply joins the end.
                    const ids = D.orderMedsForPicker(S.state.meds, S.state.shots, S.state.settings, undefined, S.state.skips).map(m => m.id);
                    const i = ids.indexOf(b.dataset.orderMove), j = i + Number(b.dataset.dir);
                    if (i < 0 || j < 0 || j >= ids.length) return;
                    [ids[i], ids[j]] = [ids[j], ids[i]];
                    S.update(s => { s.settings.medCustomOrder = ids; });
                    ctx.render();
                }));
                const labs = $('[data-act="open-labs"]', d);
                if (labs) labs.addEventListener('click', () => { ctx.close(); window.App.setPage('labs'); });
            },
        };
    }

    /** The injection sites, in the order they are suggested. */
    function sitesView(ctx) {
        const S = ctx.S, set = ctx.set;
        if (!set.shotLocationTrackingEnabled) return null;
        const locs = set.shotLocations || [];
        const html = K.panel(ctx, {
            id: 'sitesBlock', label: 'Injection sites', scope: 'account',
            body: `<div class="loc-list">
                ${locs.map((L, i) => `
                    <div class="loc-row">
                        <span>${escapeHtml(L)}</span>
                        <span class="loc-btns">
                            <button type="button" class="icon-btn xs" data-loc-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(L)} up">${Icons.arrowUp}</button>
                            <button type="button" class="icon-btn xs" data-loc-dn="${i}" ${i === locs.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(L)} down">${Icons.arrowDn}</button>
                            <button type="button" class="icon-btn xs" data-loc-del="${i}" aria-label="Remove ${escapeHtml(L)}">${Icons.close}</button>
                        </span>
                    </div>`).join('')}
                <div class="loc-add">
                    <input id="newLoc" placeholder="Add a site…" aria-label="New injection site">
                    <button type="button" class="btn small" data-act="add-loc">Add</button>
                </div>
            </div>
            <div class="sr-note" style="margin-top:8px">The next site is suggested in this order.</div>`,
        });
        return {
            title: 'Injection sites', html,
            bind() {
                const d = ctx.drawer;
                $$('[data-loc-up]', d).forEach(b => b.addEventListener('click', () => {
                    const i = parseInt(b.dataset.locUp);
                    S.update(s => { const a = s.settings.shotLocations; [a[i - 1], a[i]] = [a[i], a[i - 1]]; });
                    ctx.render();
                }));
                $$('[data-loc-dn]', d).forEach(b => b.addEventListener('click', () => {
                    const i = parseInt(b.dataset.locDn);
                    S.update(s => { const a = s.settings.shotLocations; [a[i], a[i + 1]] = [a[i + 1], a[i]]; });
                    ctx.render();
                }));
                $$('[data-loc-del]', d).forEach(b => b.addEventListener('click', () => {
                    const i = parseInt(b.dataset.locDel);
                    S.update(s => { s.settings.shotLocations.splice(i, 1); });
                    ctx.render();
                }));
                const add = () => {
                    const inp = /** @type {HTMLInputElement} */ ($('#newLoc', d));
                    const v = inp.value.trim();
                    if (!v) return;
                    S.update(s => { if (!s.settings.shotLocations.includes(v)) s.settings.shotLocations.push(v); });
                    ctx.render();
                };
                const addBtn = $('[data-act="add-loc"]', d);
                if (addBtn) addBtn.addEventListener('click', add);
                const inp = $('#newLoc', d);
                if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
            },
        };
    }

    K.add({
        id: 'track', title: 'What I track', icon: 'track', group: 1, order: 2,
        status, sitesStatus,
        view(ctx, sub) {
            if (!sub) return mainView(ctx);
            if (sub === 'sites') return sitesView(ctx);
            return null;
        },
    });
})();
