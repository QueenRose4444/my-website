// ================================================
// settings-region.js — Settings > Region: how times and dates are written and
// which day a week starts on. Saved with the account.
// ================================================
(function () {
    'use strict';
    const K = window.SettingsUI;
    const { $ } = window.UI;

    const DATES = [['dd/mm/yyyy', 'DD/MM'], ['mm/dd/yyyy', 'MM/DD'], ['yyyy/mm/dd', 'YYYY/MM']];
    const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const dateOf = set => DATES.some(([v]) => v === set.dateFormat) ? set.dateFormat : 'dd/mm/yyyy';
    const dayOf = set => DAYS.includes(set.weekStart) ? set.weekStart : 'Monday';

    function status(S) {
        const set = S.state.settings;
        return [set.timeFormat === '24hr' ? '24h' : '12h', DATES.find(([v]) => v === dateOf(set))[1], dayOf(set), set.currency || 'AUD'].join(' · ');
    }

    function mainView(ctx) {
        const set = ctx.set;
        const chip = K.chip;
        const time = set.timeFormat === '24hr' ? '24hr' : '12hr';
        // Seven choices are a value row that opens its chips, rather than seven chips always shown.
        const weekOpen = ctx.helpOpen.has('weekStartPick');
        const body = [
            K.chipRow('Time', chip('timeFormat', '12hr', '12h', time) + chip('timeFormat', '24hr', '24h', time), { id: 'timeFormatRow' }),
            K.chipRow('Date', DATES.map(([v, l]) => chip('dateFormat', v, l, dateOf(set))).join(''), { id: 'dateFormatRow' }),
            `<button type="button" class="set-value" id="weekStartBtn" aria-expanded="${weekOpen}" aria-controls="weekStartPick">
                <span class="sr-sub">Week starts</span><span class="sv-val">${dayOf(set)}</span>${K.ICONS.chevR}</button>
             <div class="chip-grp set-pick" id="weekStartPick"${weekOpen ? '' : ' hidden'}>${DAYS.map(dn => chip('weekStart', dn, dn.slice(0, 3), dayOf(set))).join('')}</div>`,
            `<div class="sr-note" id="currencyNote" style="margin-top:10px">Prices are in ${K.esc(set.currency || 'AUD')}. Change it beside a price, in Add to supply.</div>`,
        ].join('');
        return {
            title: 'Region',
            html: K.panel(ctx, { id: 'regionBlock', label: 'Formats', scope: 'account', body }),
            bind() {
                const b = $('#weekStartBtn', ctx.drawer);
                if (b) b.addEventListener('click', () => {
                    if (ctx.helpOpen.has('weekStartPick')) ctx.helpOpen.delete('weekStartPick'); else ctx.helpOpen.add('weekStartPick');
                    ctx.render();
                });
            },
        };
    }

    K.add({
        id: 'region', title: 'Region', icon: 'globe', group: 3, order: 2,
        status,
        view(ctx, sub) { return sub ? null : mainView(ctx); },
    });
})();
