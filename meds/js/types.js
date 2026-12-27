// ================================================
// types.js — the shapes, written down once
// ================================================
// This file has no runtime code and is not loaded by the page. It exists so the
// editor and `tsc --noEmit` know what a Med, a Dose, a Weight and a Container
// actually are, and so the field names that mean something other than what they
// look like are documented in the one place nobody can avoid reading.
//
// THE FOUR TRAPS, up front, because each has already cost real time:
//
//   1. `med.frequency` is in DAYS, not hours and not "times per day". A med taken
//      three times a day has frequency 1 and three entries in `doses`.
//   2. `container.dose` is the container's STRENGTH — what one unit in it delivers
//      — not an amount that was taken. Nothing is consumed by reading it.
//   3. A number in `med.doses` is the TOTAL at that slot, not per-tablet. Two
//      500 mg tablets at 08:00 is `500` twice if they are two slots, but `1000`
//      once if they are one.
//   4. THE CODE SAYS `doseLog` / `entry` / `container`. THE WIRE SAYS `shots` /
//      `pens`. That split is deliberate and permanent.
//      Sync operations are keyed by COLLECTION WIRE NAME (`sync-wip.js:638`), so
//      renaming `state.shots` makes the server hold N deletions that a device on
//      the old build will happily apply while silently discarding the matching
//      additions — total loss of dose history, reported as a successful sync
//      The same is true of `penId`, `penCapacity` and `pensPerPackage`,
//      which are fields inside persisted records.
//      So: rename anything that is CODE, never anything that is DATA.
//      Note also that the plural is `doseLog` and not `doses` — `med.doses` already
//      means the dose STRENGTHS available, and a bare local `doses` beside it in
//      the same function is a real ambiguity rather than a stylistic one.
//
// Everything is stored as plain JSON and round-trips through localStorage and the
// sync worker, so no type here may contain a Date, a Map, a Set or undefined.

/**
 * A medication the user is taking or has taken.
 *
 * @typedef {Object} Med
 * @property {string} id
 * @property {string} name              what the user calls it — brand or generic
 * @property {string} [generic]         active ingredient, shown under the name
 * @property {string} [presetId]        which preset it came from, if any
 * @property {'pill'|'injection'|'liquid'|'patch'|'other'} type
 * @property {string} category          must exist in CATEGORY_ORDER or the med is
 *                                      invisible in the picker — adding a category
 *                                      to a preset without adding it there is a
 *                                      silent failure
 * @property {number[]} doses           one entry PER SLOT PER DAY. The number is the
 *                                      total taken at that slot, in `unit`
 * @property {Array<string|ScheduleSlot>} [scheduleTimes]
 *                                      When it is taken. HETEROGENEOUS on purpose:
 *                                      older data stores bare 'HH:MM' strings, newer
 *                                      data stores objects. Read it through
 *                                      getScheduleSlots(), never directly. `count`
 *                                      and `per` remember that the user typed
 *                                      "2 x 5mg" so the editor round-trips it
 * @property {string} [scheduleDay]     'auto' | 'daily' | a weekday name | 'days' (set
 *                                      weekdays: see scheduleDays)
 * @property {string} [scheduleTime]    'auto' | 'HH:MM'
 * @property {ScheduleDay[]} [scheduleDays]  set weekdays, each with its own period or
 *                                      time. When present it wins over
 *                                      scheduleDay. Read through MedData.getScheduleDays()
 * @property {string} [schedulePeriod]  a Period id: the dose is taken in that period
 *                                      (reminded at its remind-at time) instead of at a
 *                                      clock time
 * @property {{takeWithinDays?:number|null, minGapDays?:number, text?:string, note?:string, sourceUrl?:string, sourceLabel?:string}} [missedDose]
 *                                      official guidance for a late dose. Absent
 *                                      means "no published advice", and the
 *                                      take-or-skip fallback is half the interval
 * @property {string} unit              'mg', 'ml', 'tablet' — display only, no
 *                                      conversion is ever done on it
 * @property {number} [remindAt]        a one-off reminder the user asked for,
 *                                      ms since epoch, for when a PRN med may be
 *                                      taken again. On the med so it follows them to
 *                                      their other device; cleared once it has passed
 * @property {number} [bioavailability] the PRODUCT's absorbed fraction, 0..1, when it
 *                                    differs from its substance's (oral semaglutide)
 * @property {Release} [release]        how the FORMULATION lets the dose
 *                                      out. Absent means immediate release, which is
 *                                      most products. It belongs to the product and
 *                                      never to the substance — Concerta and Ritalin IR
 *                                      are both methylphenidate with wildly different
 *                                      curves, so a substance-level release spec makes
 *                                      one of them wrong by construction
 * @property {Ingredient[]} [ingredients]
 *                                      which substances this product
 *                                      delivers. ABSENT is meaningful — it means the
 *                                      product has never been linked, and the legacy
 *                                      single-exponential model is used instead of a
 *                                      guessed one
 * @property {Object.<string,'curated'|'pbs'|'user'>} [_prov]
 *                                      provenance, per field. **An unrecorded
 *                                      field means `user`**, and that is deliberate:
 *                                      a value with no recorded origin could be
 *                                      anything, so guessing would let a preset
 *                                      correction silently overwrite something a
 *                                      person typed
 * @property {Object.<string,*>} [_declined]
 *                                      curated values the user looked at and
 *                                      chose not to take, keyed by field and holding
 *                                      the exact value declined. Storing the VALUE
 *                                      rather than a flag is what makes the question
 *                                      askable once: it comes back only if the curated
 *                                      figure changes again, which is new information
 *                                      rather than the same nag
 * @property {number|null} frequency    DAYS between doses. 1 = daily, 7 = weekly.
 *                                      **null means PRN** — as needed, no interval at
 *                                      all. Not 0 and not a sentinel: both are numbers
 *                                      arithmetic will happily use, and a med quietly
 *                                      "due every 999 days" hides better than one with
 *                                      no interval. Test with `D.isPRN(med)`; for a
 *                                      number use `D.freqOf(med)`, which returns NaN
 *                                      for PRN so a missed check is loud.
 *                                      ⚠ `med.frequency || 7` turns PRN into weekly —
 *                                      that makes as-needed meds go overdue
 * @property {number|null} halfLife     HOURS. null means unknown, and unknown must
 *                                      stay null — a default here draws a confident
 *                                      curve for a med nobody has data for
 * @property {number} [timeToPeak]      HOURS to Tmax. Feeds the absorption model
 * @property {Object<string,number>} [dose2halfLife]  per-dose half-life overrides,
 *                                      keyed by the dose as a string
 * @property {number|null} [preferredNextDose]
 * @property {number} penCapacity       units per container (30 tablets, 4 doses)
 * @property {number} pensPerPackage    containers per box, for supply maths
 * @property {string} color             hex, used by the chart and the badges
 * @property {boolean} [splitDose]      one dose may be drawn from a container of a
 *                                      different strength. Implied for everything
 *                                      that is not an injection
 * @property {number|null} [graphStep]  exact y-axis step, null = automatic
 * @property {number} [trashedAt]       present ONLY while in `trashedMeds`;
 *                                      restoreMed deletes it
 * @property {number} [stoppedAt]       ms since epoch the user stopped taking this.
 *                                      The med STAYS in `meds` — that is what keeps its
 *                                      chart curve and decay tail alive. Absent means
 *                                      still being taken, so `!m.stoppedAt` is the test.
 *                                      Anything about the FUTURE (next dose, overdue,
 *                                      supply) must iterate `Store.activeMeds()` instead
 *                                      of `state.meds`
 */

/**
 * One slot in a daily schedule.
 *
 * @typedef {Object} ScheduleSlot
 * @property {string} time              'HH:MM'. ALWAYS present and always valid —
 *                                      five separate regex validators depend on it
 * @property {number|null} dose         TOTAL taken at this slot (2 x 5mg = 10)
 * @property {number} [count]           how the user typed it: count x strength,
 * @property {number} [per]             so the editor round-trips it exactly
 * @property {string} [anchor]          a NAME for this time — 'waking' | 'breakfast' |
 *                                      'lunch' | 'dinner' | 'bed'. A label ON a
 *                                      time, never a replacement for one, which is why
 *                                      every HH:MM validator stayed untouched. Unknown
 *                                      values are dropped by getScheduleSlots rather
 *                                      than rendered raw. Read it with D.anchorLabel()
 *                                      or D.slotLabel()
 */

/**
 * One dose that was taken. Called a "entry" everywhere because this app began as a
 * Mounjaro logger; it is any dose of anything now.
 *
 * @typedef {Object} Dose
 * @property {string} id                sync identity — every dose has had one since v2
 * @property {string} medId             may point at a med in `trashedMeds`
 * @property {number} dose              amount actually taken, in the med's `unit`
 * @property {number} timestamp         ms since epoch. THE authority on when. Every
 *                                      rolling-window calculation must use this and
 *                                      never `date`, which is a local-time string
 *                                      and shifts across timezones
 * @property {string} date              'YYYY-MM-DD' as shown to the user
 * @property {string} time              'HH:MM' as shown to the user
 * @property {string|null} [location]   injection site, for meds that have one
 * @property {string} [note]           the person's own note: how it worked, side effects
 * @property {string|null} [penId]      the container it came from, or null for
 *                                      unassigned. Deleting a container MUST null
 *                                      this — see Store.deleteContainer
 * @property {string} [notifKey]        the reminder slot this dose answered (see
 *                                      MedData.doseSlotKey), when it was logged from a
 *                                      reminder or the Due now list
 * @property {boolean} [estimated]      created by the backfill estimator rather than
 *                                      logged by the user. clearEstimated() removes
 *                                      exactly these, and their containers
 * @property {boolean} [skipped]       never stored: marks a placeholder for a skipped slot in a
 *                                     list from MedData.withSkips (scheduling only)
 */

/**
 * One weight reading.
 *
 * @typedef {Object} Weight
 * @property {string} id
 * @property {number} kg                ALWAYS kilograms in storage. lbs and st-lbs
 *                                      exist only at the edges of the UI
 * @property {number} timestamp
 * @property {string} date
 * @property {string} time
 */

/**
 * One blood test result, as the lab reported it. The value stays in the lab's own
 * unit; labs.js converts to the analyte's canonical unit wherever results are compared.
 *
 * @typedef {Object} LabResult
 * @property {string} id
 * @property {number} timestamp         when the blood was drawn
 * @property {string} date              'YYYY-MM-DD'
 * @property {string} time              'HH:MM'
 * @property {string} analyte           a key of Labs.ANALYTES, or 'other'
 * @property {string} [name]            what was measured, for 'other'
 * @property {number} value
 * @property {string} unit
 * @property {number} [refLow]          the lab's reference range, in `unit`
 * @property {number} [refHigh]
 * @property {string} [note]
 */

/**
 * One calibration of an analyte against the amount of its medicine on board.
 *
 * @typedef {Object} LabCalibration
 * @property {number} baseline          canonical units with nothing on board
 * @property {number} nBaseline         results the baseline is the mean of
 * @property {number[]} ratios          per on-medicine result: (value - baseline) / amount
 * @property {number} nOn               on-medicine results the band is made from
 * @property {number} nLowAmount        on-medicine results left out: too little on board
 *                                      (Labs.MIN_AMOUNT_SHARE)
 * @property {boolean} canEstimate      at least Labs.MIN_ON_RESULTS on-medicine results
 * @property {number|null} from         first result time (ms); no estimate before it
 * @property {number|null} to           last time an estimate may be drawn (ms)
 * @property {number} zeroBelow         an amount on board at or under this counts as none
 */

/**
 * A supply container — a container, a box, a bottle. Called a "container" in storage.
 *
 * @typedef {Object} Container
 * @property {string} id
 * @property {string} medId
 * @property {number} dose              STRENGTH of this container, i.e. what one unit
 *                                      from it delivers. Not an amount taken
 * @property {number} capacity          units it holds when full
 * @property {number} [used]            units taken from it so far. DERIVED —
 *                                      recomputeContainerState sums the doses that cite
 *                                      this container; do not write it directly
 * @property {number} [usedOffset]      manual correction from the edit-supply modal,
 *                                      added on top of what the doses consumed. This
 *                                      is the field a correction actually writes to
 * @property {boolean} [manuallyExhausted]  user said it is empty even though the
 *                                      logged doses do not account for all of it
 * @property {number|null} [price]      what this container cost, in Settings' currency; 0 = free;
 *                                      none = not entered (no cost shown)
 * @property {string|null} [note]       'estimated' marks one the backfill estimator
 *                                      invented; clearEstimated() deletes those
 * @property {string} [openedDate]     'YYYY-MM-DD'. Set by recomputeContainerState from
 *                                     the first dose that cites this container —
 *                                     derived, never authored
 * @property {string} [exhaustedDate]  'YYYY-MM-DD'. Likewise, from the dose that
 *                                     emptied it
 */

/**
 * A scheduled dose the person chose not to take. Not a dose: nothing that adds up
 * what was taken may read these (see MedData.withSkips).
 *
 * @typedef {Object} Skip
 * @property {string} id
 * @property {string} medId
 * @property {number} timestamp   when the dose was DUE (the slot), ms since epoch
 * @property {string} date        'YYYY-MM-DD' of `timestamp`
 * @property {string} time        'HH:MM' of `timestamp`
 * @property {number|null} [dose] what was due, when known
 * @property {string|null} [notifKey]  the reminder that was answered with Skip
 * @property {'reminder'|'app'} [source]
 * @property {number} [recordedAt]  when Skip was pressed
 */

/**
 * User settings. Three tiers, and which tier a key is in changes its behaviour:
 *
 *   DEVICE_KEYS         never leave this device. No sync operation is generated and
 *                       none is applied. Theme, chart ranges, which cards show.
 *   VIEW_ONLY_SETTINGS  DEVICE_KEYS plus keys that DO sync but must never look like
 *                       a data conflict. Excluded from Store.canonical()
 *   everything else     real data. Changing it can raise a sync conflict
 *
 * @typedef {Object} Settings
 * @property {boolean} [weightTrackingEnabled]
 * @property {boolean} [medsTrackingEnabled]   false hides every medication page and reminder
 * @property {boolean} [painTrackingEnabled]
 * @property {boolean} [labsTrackingEnabled]  the experimental blood tests page and its Log row
 * @property {string} [quickMode]   '' | 'glp1' | 'adhd' | 'pain' | 'hrt' | 'general': what the
 *                                  person is mainly here for (MedData.QUICK_MODES)
 * @property {boolean} [presetChipRow] show the group chip row under Jump when adding a med (off by default)
 * @property {string[]} [presetGroups] preset groups the pickers list (MedData.presetGroupsFor);
 *                                  missing or empty = all. Hidden ones stay searchable.
 * @property {'nrs'|'dvprs'} [painScale]
 * @property {boolean} [painScaleChosen]  the person picked the scale (it is not just the default)
 * @property {boolean} [painOwnWords]     plain 0-10 with their own description per number
 * @property {string[]} [painWords]       those descriptions, index = the number
 * @property {string} [painWordSet]       or a published set of descriptions ('mankoski'); '' for none
 * @property {string[]} [painQuickFields]  of 'kind' | 'context' | 'coping' | 'note'
 * @property {'smart'|'most'|'time'|'az'|'custom'} [medPickerOrder]
 * @property {string[]} [medCustomOrder]
 * @property {number} [startKg]
 * @property {number} [goalKg]
 * @property {number} [userHeight]      centimetres
 * @property {'kg'|'lbs'|'st'} [weightUnit]
 * @property {boolean} [showBmi]
 * @property {string} [dateFormat]
 * @property {'12hr'|'24hr'} [timeFormat]
 * @property {string} [weekStart]
 * @property {string} [theme]           DEVICE_KEY
 * @property {string} [accent]          DEVICE_KEY
 * @property {boolean} [dashAll]        DEVICE_KEY
 * @property {string} [currency]        ISO code prices are in, 'AUD' by default
 * @property {string} [medRange]        DEVICE_KEY
 * @property {boolean} [medChartOpts] the med chart's Options rows are open; DEVICE_KEY, closed by default
 * @property {boolean} [medShowSummary] the per-med levels table under the med chart; DEVICE_KEY, on by default
 * @property {boolean} [medShowExpected] draw the expected (scheduled, not logged) doses past now, dashed; DEVICE_KEY, off by default
 * @property {string} [weightRange]     DEVICE_KEY
 * @property {boolean} [pushEnabled]    DEVICE_KEY — a push subscription belongs to a
 *                                      browser, so the toggle has to as well
 * @property {string[]} [shotLocations] injection sites, in the rotation order the
 *                                      user arranged them in
 * @property {number} [onboardedAt]     syncs, but never raises a conflict
 * @property {string} [reminderButtons]   the buttons on a dose reminder, in order:
 *                                      'taken,snooze,skip' and its subsets, or 'none'
 * @property {string} [reminderSnoozeMin] '5' | '10' | '15' | '30' minutes
 * @property {'due'|'tap'} [reminderTakenAt]  when a reminder's Taken logs the dose
 * @property {boolean} [dueNowList]       show the list of due doses with Taken and Skip
 * @property {string} [dueSoonMin]        minutes before due that a dose is listed: '0'|'30'|'60'|'90'
 * @property {string} [reminderRepeatMin]   '0' (off) | '5' | '10' | '15' | '30': minutes
 *                                      between repeats of an unanswered reminder
 * @property {string} [reminderRepeatTimes] '1' | '2' | '3' | '5': how many repeats
 * @property {Period[]} [periods]        time-of-day periods; missing = the defaults
 *                                      Morning 00:00-12:00 (09:00) and Night 12:00-24:00
 *                                      (21:00). Read through MedData.periodsOf()
 */

/**
 * A named time-of-day range with its own reminder time. It decides when the
 * reminder fires and which period a logged dose counts as; it never makes a dose late.
 *
 * @typedef {Object} Period
 * @property {string} id         stable key a med's schedule refers to ('morning', 'p-...')
 * @property {string} name       what the person calls it, up to 40 characters
 * @property {string} start      'HH:MM'
 * @property {string} end        'HH:MM' or '24:00'; at or before `start` crosses midnight
 * @property {string} remindAt   'HH:MM': when the reminder for a dose in it fires
 */

/**
 * One day of a set-weekday schedule.
 *
 * @typedef {Object} ScheduleDay
 * @property {string} day        a weekday name, 'Monday'
 * @property {string} [period]   a Period id: taken in that period that day
 * @property {string} [time]     or a clock time 'HH:MM'; with neither, the med's own
 *                               period or time applies
 */

/**
 * The whole app state, as stored and as synced. Every array here is a sync
 * collection and must be registered in all six places listed at SYNC_COLLECTIONS.
 *
 * @typedef {Object} AppState
 * @property {number} version
 * @property {Med[]} meds
 * @property {Med[]} trashedMeds        kept whole, so restoring loses nothing
 * @property {Dose[]} doseLog
 * @property {Weight[]} weights
 * @property {Skip[]} [skips]           scheduled doses skipped on purpose
 * @property {LabResult[]} [labs]       blood test results entered by hand
 * @property {Container[]} containers
 * @property {Settings} settings
 * @property {Object} user
 * @property {string|null} activeMedId  per device; normalize() resets it from the
 *                                      device blob, so it never syncs
 */

/**
 * What the phone app answers to Push.appInfo(). Times are in ms; null is "not known".
 *
 * @typedef {Object} AppInfoAnswer
 * @property {string} version
 * @property {number|string} [build]
 * @property {string} [android]
 * @property {string} [device]
 * @property {boolean|null} [notificationsAllowed]
 * @property {boolean|null} [exactAlarms]          reminders may come at an exact time
 * @property {boolean|null} [exactAlarmsFixed]     Android lets nobody turn that off
 * @property {boolean|null} [batteryUnrestricted]  battery saving does not hold it back
 * @property {number|null} [alarms]      reminders set on the phone
 * @property {number|null} [firstAlarm]
 * @property {number|null} [lastAlarm]
 * @property {number|null} [lastSync]
 * @property {number|null} [lastRun]     the last background run
 * @property {number} [waiting]          button presses not applied yet
 */

// NO `export` and no `import` in this file, deliberately. Adding either makes it a
// module, and typedefs in a module are private to it — every other file here is a
// plain script, so the types would silently stop applying anywhere.

/**
 * One substance inside a product.
 *
 *     baseMg = doseAmount x mgPerDoseUnit x saltFactor
 *
 * `mgPerDoseUnit: 1` means the med's own dose numbers are already mg of the
 * substance as dispensed — true of every existing preset, because they all have
 * `unit: 'mg'` and one ingredient. A tablet product carries the real per-tablet
 * strength instead: Panadeine Forte is `500` for paracetamol and `30` for codeine
 * with `unit: 'tablet'`.
 *
 * @typedef {Object} Ingredient
 * @property {string} substanceId   into the curated table, or a user substance
 * @property {number} mgPerDoseUnit mg of the substance AS DISPENSED per unit of dose
 * @property {string} [salt]        which salt. Absent uses the substance's default;
 *                                  an unrecognised name resolves to a factor of 1
 *                                  rather than a guess
 */

/**
 * How a formulation lets the dose out.
 *
 * Two shapes, and they are NOT interchangeable — an ascending zero-order release
 * drawn as a delayed bolus is a different claim about the drug.
 *
 *   `{ fractions: [{frac, delayH}, ...] }`
 *       the dose arrives in discrete portions. Concerta's OROS tablet is a 22%
 *       immediate coat plus 78% pushed out later; Adderall XR is 50/50 beads.
 *       The fractions MUST add to 1 — a spec summing to 0.9 would silently lose a
 *       tenth of every dose and still draw a plausible curve, so it is refused.
 *
 *   `{ type: 'zero-order', immediateFrac, durationH, ratePerDay }`
 *       a constant rate for `durationH`. This is what a transdermal patch does by
 *       design, and the curve climbs to a PLATEAU instead of peaking — that plateau
 *       is the whole visible point of an extended-release product.
 *       `ratePerDay` says the recorded dose is an amount PER DAY rather than a total,
 *       which is how patches are labelled ("50 mcg/day"). Without it a 3.5-day patch
 *       delivers a seventh of what it should and the curve is quietly wrong by 3.5x.
 *
 * 🔴 When a med has a `release` spec, its `timeToPeak` describes the FORMULATION's
 * observed peak, not the molecule's absorption — so the absorption rate for each
 * released fraction comes from the SUBSTANCE instead. Feeding a formulation's Tmax
 * to the absorption solver would make Concerta unmodellable.
 *
 * @typedef {Object} Release
 * @property {Array<{frac:number, delayH:number}>} [fractions]
 * @property {'zero-order'} [type]
 * @property {number} [immediateFrac]
 * @property {number} [durationH]
 * @property {boolean} [ratePerDay]
 */
