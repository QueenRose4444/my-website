// ================================================
// settings-home.js — Settings > Home screen: which cards Home shows and in what
// order. The layout is kept per device (a phone and a PC want different views);
// the Due now list is the one part saved with the account.
// ================================================
(function () {
    'use strict';
    const K = window.SettingsUI;

    /** The cards Home shows with these settings, in words for the status line. */
    function cardsOn(set) {
        const meds = set.medsTrackingEnabled !== false;
        return [
            meds && set.dueNowList !== false && 'Due now',
            set.weightTrackingEnabled !== false && set.showWeight && 'Weight',
            meds && set.showMedLevel && 'Med level',
            set.showCalendar && 'Calendar',
            set.showStats && 'Stats',
            meds && set.showOverview && 'All-meds table',
        ].filter(Boolean);
    }

    function status(S) {
        const n = cardsOn(S.state.settings).length;
        return `${n} card${n === 1 ? '' : 's'} · ${K.here()}`;
    }

    function mainView(ctx) {
        const set = ctx.set;
        const chip = K.chip;
        const first = set.chartOrder === 'level-first' ? 'level-first' : 'weight-first';
        const layout = [
            K.chipRow('Comes first', chip('chartOrder', 'weight-first', 'Weight', first) + chip('chartOrder', 'level-first', 'Med level', first)),
            K.row('Med level card', K.toggle('showMedLevel', !!set.showMedLevel)),
            set.showMedLevel ? K.chipRow('Levels on Home', chip('homeLevels', '', 'Auto (by screen width)', set.homeLevels || '')
                + chip('homeLevels', 'mini', 'Mini lines', set.homeLevels || '') + chip('homeLevels', 'full', 'Full chart', set.homeLevels || ''),
            { id: 'homeLevelsRow' }) : '',
            K.row('Weight trend', K.toggle('showWeight', !!set.showWeight)),
            set.showWeight ? K.chipRow('Weight on Home', chip('homeWeight', '', 'Auto (by screen width)', set.homeWeight || '')
                + chip('homeWeight', 'spark', 'Trend line', set.homeWeight || '') + chip('homeWeight', 'full', 'Full chart', set.homeWeight || ''),
            { id: 'homeWeightRow' }) : '',
            K.row('Calendar', K.toggle('showCalendar', !!set.showCalendar)),
            K.row('Stats grid', K.toggle('showStats', !!set.showStats)),
            K.row('All-meds table, when viewing all meds', K.toggle('showOverview', !!set.showOverview)),
        ].join('');
        const dueNow = K.row('Due now list', K.toggle('dueNowList', set.dueNowList !== false),
            { note: set.dueNowList !== false ? 'Doses that are due, each with a Taken button' : 'Off: due doses are listed on the Log page only' });

        const html = [
            K.panel(ctx, {
                id: 'homeScreenBlock', label: 'Cards on Home', scope: 'device',
                help: 'These choices are kept on this device only, so a phone and a computer can each show Home their own way. "Auto (by screen width)" shows the full chart on a wide screen and short lines on a phone.',
                body: layout,
            }),
            K.panel(ctx, { id: 'dueNowBlock', label: 'Due now', scope: 'account', body: dueNow }),
        ].join('');
        return { title: 'Home screen', html };
    }

    K.add({
        id: 'home', title: 'Home screen', icon: 'layout', group: 2, order: 1,
        status, cardsOn,
        view(ctx, sub) { return sub ? null : mainView(ctx); },
    });
})();
