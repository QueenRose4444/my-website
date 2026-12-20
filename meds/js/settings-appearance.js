// ================================================
// settings-appearance.js — Settings > Appearance: theme, accent colour and text
// size on phones. All three are kept on this device.
// ================================================
(function () {
    'use strict';
    const K = window.SettingsUI;

    const ACCENTS = [['teal', '#5fc8c8'], ['violet', '#a78bfa'], ['amber', '#f0b955'], ['green', '#6fcf97'], ['rose', '#f48fb1']];
    const SIZES = [['md', 'Normal'], ['lg', 'Large'], ['xl', 'Extra large']];
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
    const sizeOf = set => SIZES.some(([v]) => v === set.textScale) ? set.textScale : 'md';

    function status(S) {
        const set = S.state.settings;
        const size = SIZES.find(([v]) => v === sizeOf(set))[1].toLowerCase();
        return `${set.theme === 'light' ? 'Light' : 'Dark'}, ${set.accent || 'teal'}, ${size} text · ${K.here()}`;
    }

    function mainView(ctx) {
        const set = ctx.set;
        const chip = K.chip;
        const body = [
            K.chipRow('Theme', chip('theme', 'dark', 'Dark', set.theme === 'light' ? 'light' : 'dark') + chip('theme', 'light', 'Light', set.theme === 'light' ? 'light' : 'dark')),
            `<div class="setting-row chips-row"><span class="sr-text"><span class="sr-sub">Accent</span></span>
                <div class="swatch-row">${ACCENTS.map(([k, c]) =>
                    `<button type="button" class="swatch-btn ${(set.accent || 'teal') === k ? 'active' : ''}" style="--sw:${c}" data-set="accent" data-val="${k}" aria-label="${cap(k)} accent"></button>`).join('')}
                </div></div>`,
            K.chipRow('Text size on phones', SIZES.map(([v, l]) => chip('textScale', v, l, sizeOf(set))).join(''), { id: 'textScaleRow' }),
        ].join('');
        return { title: 'Appearance', html: K.panel(ctx, { id: 'appearanceBlock', label: 'Look', scope: 'device', body }) };
    }

    K.add({
        id: 'appearance', title: 'Appearance', icon: 'palette', group: 2, order: 2,
        status,
        view(ctx, sub) { return sub ? null : mainView(ctx); },
    });
})();
