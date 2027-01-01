/**
 * Plán služeb – klientská aplikace pro GitHub Pages (100 % ukládání v localStorage).
 *
 * Výpočetní pravidla:
 * - Ranní (R) / RN: přičítá 1 směnu, a pokud je den víkend/svátek, přičítá 1 víkendovou/sváteční směnu (12 h).
 * - Noční (N) / RN: přičítá 1 směnu a 1 noční; přechod přes půlnoc přičítá 1,0 (12 h, oba dny) nebo 0,5 (6 h, jeden den).
 * - Svátek 1. v měsíci (např. 1. 1., 1. 5.): část noční směny po půlnoci (0:00–6:00, tedy 6 h) z posledního dne
 *   předchozího měsíce se započítává až do nového měsíce (pamatuje se a automaticky přenáší).
 * - Typ dne se bere výhradně z kalendáře (víkendy + státní svátky ČR + případný ruční přepis dne),
 *   takže červená nemoc (Ne) nebo žlutá dovolená (D) nikdy nezkresluje výpočet sousední noční směny.
 */

const STORAGE_KEY = 'smenyprace_v1';
const ROTATION_8 = ['R', 'R', 'N', 'N', '', '', '', ''];

/**
 * Výchozí ukázková data (vymyšlená jména – žádná reálná data).
 */
function createDemoState() {
  const now = new Date();
  const year = now.getFullYear();
  const monthIndex = now.getMonth();

  const employees = [
    { id: 'e0', code: '10001', name: 'Fiala Jan', duchodType: '', pomer: 'HPP', premie: 'VS', tracked: true },
    { id: 'e1', code: '10101', name: 'Nováková Jana', duchodType: '', pomer: 'HPP', premie: 'VS', team: 'A' },
    { id: 'e2', code: '10102', name: 'Svoboda Petr', duchodType: '', pomer: 'HPP', premie: '', team: 'A' },
    { id: 'e3', code: '10201', name: 'Dvořáková Lucie', duchodType: '', pomer: 'HPP', premie: '', team: 'B' },
    { id: 'e4', code: '10202', name: 'Černý Tomáš', duchodType: '', pomer: 'HPP', premie: '', team: 'B' },
    { id: 'e5', code: '10301', name: 'Procházka Marek', duchodType: '', pomer: 'HPP', premie: 'VS', team: 'C' },
    { id: 'e6', code: '10302', name: 'Kučerová Eva', duchodType: '', pomer: 'HPP', premie: '', team: 'C' },
    { id: 'e7', code: '10401', name: 'Veselý Jakub', duchodType: '', pomer: 'HPP', premie: '', team: 'D' },
    { id: 'e8', code: '10402', name: 'Horáková Petra', duchodType: 'ČID', pomer: 'HPP', premie: '', team: 'D' },
    { id: 'e9', code: '10501', name: 'Králová Tereza', duchodType: '', pomer: 'HPP', premie: '', team: 'R' },
    { id: 'e10', code: '10502', name: 'Beneš Ondřej', duchodType: '', pomer: 'HPP', premie: '', team: 'R' }
  ];

  const cal = getMonthCalendar(year, monthIndex);
  const shifts = {};
  const teamOffsets = { A: 0, B: 2, C: 4, D: 6 };

  employees.forEach((emp) => {
    const row = {};
    if (emp.tracked) {
      // Sledovaný zaměstnanec na 1. řádku (ranní Po–St mimo svátky)
      cal.days.forEach((d) => {
        if (!d.isWeekend && !d.isHoliday && [1, 2, 3].includes(d.dow)) {
          row[d.day] = 'R';
        }
      });
    } else if (emp.team === 'R') {
      // Doplnění ranní směny Čt–Pá mimo svátky (druhý v páru připraven jako záskok)
      if (emp.id === 'e9') {
        cal.days.forEach((d) => {
          if (!d.isWeekend && !d.isHoliday && [4, 5].includes(d.dow)) {
            row[d.day] = 'R';
          }
        });
      }
    } else {
      const offset = teamOffsets[emp.team] || 0;
      for (let d = 1; d <= cal.daysInMonth; d++) {
        const val = ROTATION_8[(d - 1 + offset) % 8];
        if (val) row[d] = val;
      }
    }
    shifts[emp.id] = row;
  });

  // Ukázková dovolená u jednoho zaměstnance
  shifts.e8[10] = 'D';
  shifts.e8[11] = 'D';

  return {
    settings: {
      objectName: 'Objekt A – Recepce',
      shiftHours: 12,
      nightHours: 8,
      contractHoursPerDay: 7.5,
      targetStaffWeekdayDay: 3,
      targetStaffPerShift: 2,
      excelHeader1: 'Hlídací a detektivní agentura VIDOCQ s.r.o.',
      excelHeader2: 'Hlídací a úklidová agentura s.r.o.',
      excelHeader3: 'VIDOCQ s.r.o.',
      excelObjectName: 'ČSOB Pojišťovna',
      monthlyBilling: ''
    },
    employees,
    activeMonthKey: cal.monthKey,
    months: {
      [cal.monthKey]: {
        year,
        monthIndex,
        updatedAt: formatCzechDate(now),
        overrides: {},
        notes: {
          e0: 'Po–St ranní',
          e8: 'D 10.–11.'
        },
        shifts
      }
    }
  };
}

function getEmpDuchodType(emp) {
  if (emp.duchodType !== undefined) return emp.duchodType;
  return emp.duchod ? 'ČID' : '';
}

/**
 * Vrátí zaměstnance seřazené tak, aby sledovaní byli vždy nahoře (1. řádek)
 * a ostatní pod nimi ve svém pořadí (automaticky oddělovaní po dvojicích).
 */
function getOrderedEmployees(employees) {
  const tracked = [];
  const regular = [];
  (employees || []).forEach((emp) => {
    if (emp.tracked) tracked.push(emp);
    else regular.push(emp);
  });
  return [...tracked, ...regular];
}

function formatCzechDate(d) {
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}

function formatNum(n) {
  if (n === 0) return '0';
  const rounded = Math.round(n * 100) / 100;
  return String(rounded).replace('.', ',');
}

function shortenName(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  const parts = s.split(/\s+/);
  const cap = (w) => w.charAt(0).toLocaleUpperCase('cs-CZ') + w.slice(1).toLocaleLowerCase('cs-CZ');
  if (parts.length === 1) return cap(parts[0]);
  return `${cap(parts[0])} ${parts[1].charAt(0).toLocaleUpperCase('cs-CZ')}.`;
}

/**
 * Pokud buňka obsahuje číslo (např. "8", "7,5", "6.5"), vrátí počet hodin (> 0 a <= 24), jinak null.
 */
function parseCellHours(raw) {
  const s = String(raw == null ? '' : raw).trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const num = Number(s);
  if (!Number.isFinite(num) || num <= 0 || num > 24) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Normalizuje ruční zápis do buňky směny (R/N/RN/D/Ne/X, číslo hodin > 0 až 24, nebo prázdné).
 * Vrací undefined pro neplatný vstup.
 */
function normalizeShiftOrHoursInput(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (s === '') return '';
  const lower = s.toLowerCase();
  if (lower === 'r') return 'R';
  if (lower === 'n') return 'N';
  if (lower === 'rn' || lower === 'c') return 'RN';
  if (lower === 'd') return 'D';
  if (lower === 'ne' || lower === 'm') return 'Ne';
  if (lower === 'x') return 'X';
  const hours = parseCellHours(s);
  if (hours !== null) return formatNum(hours);
  return undefined;
}

/**
 * Zjistí zaměstnance, kteří měli na poslední den předchozího měsíce noční směnu (N nebo RN).
 */
function extractLastDayNights(prevMonthData, employees) {
  const map = {};
  if (!prevMonthData || !prevMonthData.shifts) return map;
  const prevDays = getMonthCalendar(prevMonthData.year, prevMonthData.monthIndex).daysInMonth;
  (employees || []).forEach((emp) => {
    const val = String((prevMonthData.shifts[emp.id] && prevMonthData.shifts[emp.id][prevDays]) || '').trim();
    if (val === 'N' || val === 'RN') {
      map[emp.id] = true;
    }
  });
  return map;
}

/**
 * Výpočet hodin a směn pro celý měsíc (čistá funkce – snadno testovatelná).
 * @param {object} monthData
 * @param {Array} employees
 * @param {object} settings
 * @param {object|null} prevMonthData - data předchozího měsíce pro přenos svátku 1. dne z noční z posledního dne
 */
function calculateMonthStats(monthData, employees, settings, prevMonthData = null) {
  const cal = getMonthCalendar(monthData.year, monthData.monthIndex, monthData.overrides || {});
  const dayTypes = cal.days.map((d) => d.type);
  dayTypes.push(cal.nextDayType);

  const shiftH = Number(settings.shiftHours) || 12;
  const nightH = Number(settings.nightHours) || 8;
  const contractH = Number(settings.contractHoursPerDay) || 7.5;
  const targetOther = Number(settings.targetStaffPerShift) || 2;
  const targetWeekdayDay = Number(settings.targetStaffWeekdayDay) || 3;

  const baselineHours = Math.round(cal.workdaysCount * contractH * 100) / 100;
  const baselineShifts = Math.round(baselineHours / shiftH);

  const dailyR = Array(cal.daysInMonth).fill(0);
  const dailyN = Array(cal.daysInMonth).fill(0);
  // Ve všední den bez svátku jsou na ranní 3 lidé, o víkendech/svátcích a na všech nočních po 2 lidech
  const dailyTargetR = cal.days.map((d) => (!d.isWeekend && !d.isHoliday ? targetWeekdayDay : targetOther));
  const dailyTargetN = cal.days.map(() => targetOther);

  const isDay1Holiday = Boolean(cal.days[0] && (cal.days[0].type === 's' || cal.days[0].type === 'vs'));
  const hasPrevMonthObj = Boolean(prevMonthData && prevMonthData.shifts);
  const prevDaysCount = hasPrevMonthObj
    ? getMonthCalendar(prevMonthData.year, prevMonthData.monthIndex).daysInMonth
    : 0;

  const byEmployee = {};
  const totals = {
    hoursTotal: 0,
    hoursNight: 0,
    hoursHoliday: 0,
    hoursWeekend: 0,
    shiftsTotal: 0,
    shiftsNight: 0,
    vacationDays: 0,
    sickDays: 0
  };

  employees.forEach((emp) => {
    const rowShifts = (monthData.shifts && monthData.shifts[emp.id]) || {};
    let rCount = 0;
    let nCount = 0;
    let dCount = 0;
    let neCount = 0;
    let wkCount = 0;
    let holCount = 0;
    let customHours = 0;
    let customWeekendHours = 0;
    let customHolidayHours = 0;

    for (let i = 0; i < cal.daysInMonth; i++) {
      const val = String(rowShifts[i + 1] || '').trim();
      if (!val) continue;

      const isLastDay = i === cal.daysInMonth - 1;
      const t0 = dayTypes[i];
      const t1 = dayTypes[i + 1];
      const isW0 = t0 === 'v' || t0 === 'vs';
      const isH0 = t0 === 's' || t0 === 'vs';
      const isW1 = t1 === 'v' || t1 === 'vs';
      const isH1 = t1 === 's' || t1 === 'vs';

      if (val === 'R' || val === 'RN') {
        rCount++;
        dailyR[i]++;
        if (isW0) wkCount += 1;
        if (isH0) holCount += 1;
      }

      if (val === 'N' || val === 'RN') {
        nCount++;
        dailyN[i]++;
        if (isW0 && isW1) wkCount += 1;
        else if (isW0 || isW1) wkCount += 0.5;

        // Svátek po půlnoci z posledního dne měsíce (např. 31. 12. -> 1. 1., 30. 4. -> 1. 5.)
        // se počítá až v následujícím měsíci, nikoli v tomto.
        const nextHolidaySameMonth = !isLastDay && isH1;
        if (isH0 && nextHolidaySameMonth) holCount += 1;
        else if (isH0 || nextHolidaySameMonth) holCount += 0.5;
      }

      if (val === 'D') dCount++;
      if (val === 'Ne') neCount++;

      // Číselný zápis hodin přímo v buňce (např. 8, 6, 7,5)
      const numH = parseCellHours(val);
      if (numH !== null) {
        customHours += numH;
        if (isW0) customWeekendHours += numH;
        if (isH0) customHolidayHours += numH;
      }
    }

    // Pokud je 1. den tohoto měsíce svátek a člověk měl noční poslední den předchozího měsíce,
    // přičte se mu +6 h (0,5 směny) za svátek (0:00–6:00) do tohoto měsíce.
    let prevMonthHolidayCarryHours = 0;
    if (isDay1Holiday) {
      let hadPrevLastNight = false;
      if (hasPrevMonthObj) {
        const prevVal = String((prevMonthData.shifts[emp.id] && prevMonthData.shifts[emp.id][prevDaysCount]) || '').trim();
        hadPrevLastNight = prevVal === 'N' || prevVal === 'RN';
      } else if (monthData.prevMonthLastNight && monthData.prevMonthLastNight[emp.id]) {
        hadPrevLastNight = true;
      }
      if (hadPrevLastNight) {
        holCount += 0.5;
        prevMonthHolidayCarryHours = Math.round(0.5 * shiftH * 100) / 100;
      }
    }

    const computed = {
      shiftsTotal: Math.round((rCount + nCount + customHours / shiftH) * 100) / 100,
      nCount,
      hoursTotal: Math.round(((rCount + nCount) * shiftH + customHours) * 100) / 100,
      hoursNight: Math.round(nCount * nightH * 100) / 100,
      hoursHoliday: Math.round((holCount * shiftH + customHolidayHours) * 100) / 100,
      hoursWeekend: Math.round((wkCount * shiftH + customWeekendHours) * 100) / 100,
      vacationDays: dCount,
      sickDays: neCount
    };

    const ov = (monthData.statOverrides && monthData.statOverrides[emp.id]) || {};
    const pick = (key) => (typeof ov[key] === 'number' && !Number.isNaN(ov[key]) ? ov[key] : computed[key]);

    const shiftsTotal = pick('shiftsTotal');
    const finalNCount = pick('nCount');
    const hoursTotal = pick('hoursTotal');
    const hoursNight = pick('hoursNight');
    const hoursHoliday = pick('hoursHoliday');
    const hoursWeekend = pick('hoursWeekend');
    const vacationDays = pick('vacationDays');
    const sickDays = pick('sickDays');

    byEmployee[emp.id] = {
      rCount,
      nCount: finalNCount,
      shiftsTotal,
      hoursTotal,
      hoursNight,
      hoursHoliday,
      hoursWeekend,
      vacationDays,
      sickDays,
      prevMonthHolidayCarryHours,
      computed,
      overrides: ov,
      isUnderBaseline: hoursTotal > 0 && hoursTotal < baselineHours
    };

    totals.hoursTotal = Math.round((totals.hoursTotal + hoursTotal) * 100) / 100;
    totals.hoursNight = Math.round((totals.hoursNight + hoursNight) * 100) / 100;
    totals.hoursHoliday = Math.round((totals.hoursHoliday + hoursHoliday) * 100) / 100;
    totals.hoursWeekend = Math.round((totals.hoursWeekend + hoursWeekend) * 100) / 100;
    totals.shiftsTotal = Math.round((totals.shiftsTotal + shiftsTotal) * 100) / 100;
    totals.shiftsNight = Math.round((totals.shiftsNight + finalNCount) * 100) / 100;
    totals.vacationDays = Math.round((totals.vacationDays + vacationDays) * 100) / 100;
    totals.sickDays = Math.round((totals.sickDays + sickDays) * 100) / 100;
  });

  // Očekávané měsíční hodiny podle denního cílového obsazení (3× R ve všední dny, 2× vše ostatní)
  const expectedRShifts = dailyTargetR.reduce((sum, n) => sum + n, 0);
  const expectedNShifts = dailyTargetN.reduce((sum, n) => sum + n, 0);
  const expected = {
    hoursTotal: Math.round((expectedRShifts + expectedNShifts) * shiftH * 100) / 100,
    hoursNight: Math.round(expectedNShifts * nightH * 100) / 100,
    hoursHoliday: Math.round(cal.holidaysCount * 24 * targetOther * 100) / 100,
    hoursWeekend: Math.round(cal.weekendDaysCount * 24 * targetOther * 100) / 100
  };

  return {
    cal,
    baselineHours,
    baselineShifts,
    dailyR,
    dailyN,
    dailyTargetR,
    dailyTargetN,
    byEmployee,
    totals,
    expected
  };
}

/**
 * Odvodí navazující směny z předchozího měsíce:
 * - Pro směnové pracovníky naváže 8denní cyklus (2R–2N–4V).
 * - Pro všední ranní posily (jen R ve všední dny) naváže jejich dny v týdnu mimo víkendy a svátky.
 */
function inferNextMonthShifts(prevMonthData, employees, nextCalOrDays) {
  const result = {};
  if (!prevMonthData || !prevMonthData.shifts) return result;
  const prevCal = getMonthCalendar(prevMonthData.year, prevMonthData.monthIndex, prevMonthData.overrides || {});
  const lastDay = prevCal.daysInMonth;
  const nextCal = typeof nextCalOrDays === 'object' && nextCalOrDays.days
    ? nextCalOrDays
    : getMonthCalendar(
        getAdjacentMonth(prevMonthData.year, prevMonthData.monthIndex, 1).year,
        getAdjacentMonth(prevMonthData.year, prevMonthData.monthIndex, 1).monthIndex
      );
  const nextDaysInMonth = nextCal.daysInMonth;

  employees.forEach((emp) => {
    const prevRow = prevMonthData.shifts[emp.id] || {};
    let hasNight = false;
    let hasWeekdayR = false;
    const dowCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const dowTotals = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

    prevCal.days.forEach((d) => {
      const v = prevRow[d.day] || '';
      if (v === 'N' || v === 'RN') hasNight = true;
      if (!d.isWeekend && !d.isHoliday) {
        dowTotals[d.dow]++;
        if (v === 'R') {
          hasWeekdayR = true;
          dowCounts[d.dow]++;
        }
      }
    });

    // 1. Všední ranní posila (nikdy nešla noční, pracovala R ve všední dny)
    if (!hasNight && hasWeekdayR) {
      const activeDows = [1, 2, 3, 4, 5].filter((dow) => dowTotals[dow] > 0 && dowCounts[dow] / dowTotals[dow] >= 0.5);
      const nextRow = {};
      if (activeDows.length) {
        nextCal.days.forEach((d) => {
          if (!d.isWeekend && !d.isHoliday && activeDows.includes(d.dow)) {
            nextRow[d.day] = 'R';
          }
        });
      }
      result[emp.id] = nextRow;
      return;
    }

    // 2. Směnový 8denní cyklus (2R–2N–4V) podle posledních 8 dnů
    let bestOffset = -1;
    let bestScore = -1;
    let hasAnyShift = false;

    for (let d = Math.max(1, lastDay - 7); d <= lastDay; d++) {
      const v = prevRow[d];
      if (v === 'R' || v === 'N') hasAnyShift = true;
    }

    if (!hasAnyShift) {
      result[emp.id] = {};
      return;
    }

    for (let off = 0; off < 8; off++) {
      let score = 0;
      for (let d = Math.max(1, lastDay - 7); d <= lastDay; d++) {
        const actual = prevRow[d] || '';
        const expected = ROTATION_8[(d - 1 + off) % 8];
        if (actual === expected) score += 2;
        else if (actual === 'D' || actual === 'Ne') score += 0.5;
      }
      if (score > bestScore) {
        bestScore = score;
        bestOffset = off;
      }
    }

    const nextRow = {};
    if (bestOffset >= 0 && bestScore >= 8) {
      for (let d = 1; d <= nextDaysInMonth; d++) {
        const val = ROTATION_8[(lastDay + d - 1 + bestOffset) % 8];
        if (val) nextRow[d] = val;
      }
    }
    result[emp.id] = nextRow;
  });

  return result;
}

/* ============================================================================
 * STAV APLIKACE A LOCALSTORAGE
 * ============================================================================ */

const VAC_MODE_STORAGE_KEY = 'smenyprace_vac_mode';
const A11Y_MODE_STORAGE_KEY = 'smenyprace_a11y_mode';

let state = null;
let viewMode = 'hours'; // 'hours' | 'shifts'
let vacationViewMode = 'days'; // 'days' | 'hours' (1 den = 7,5 h)
let activeTool = 'keyboard'; // 'keyboard' | 'R' | 'N' | 'RN' | 'D' | 'Ne' | 'X' | '' | 'color:green' | 'color:red' | 'color:blue' | 'color:'
let selectedCell = null; // { empId, day }
let isDragging = false;
let dragEmpId = null;
let dragColorValue = null;

function getVacationDayHours() {
  return (state && state.settings && Number(state.settings.contractHoursPerDay)) || 7.5;
}
let colorMenuCellKey = null;
let saveTimer = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.months && parsed.employees && parsed.settings) {
        if (parsed.settings.targetStaffWeekdayDay === undefined) {
          parsed.settings.targetStaffWeekdayDay = 3;
        }
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Nelze načíst uložená data, použita ukázková data:', e);
  }
  const demo = createDemoState();
  saveState(demo, false);
  return demo;
}

function saveState(nextState = state, showFeedback = true, skipCloud = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    const cloudActive = typeof CloudSync !== 'undefined' && CloudSync.isSignedIn() && CloudSync.hasAccess();

    if (!skipCloud && cloudActive) {
      CloudSync.scheduleSave(nextState);
    } else if (showFeedback) {
      const badge = document.getElementById('save-status');
      if (badge) {
        badge.classList.remove('status-busy', 'status-warn');
        badge.textContent = 'Uloženo ✓';
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          badge.textContent = 'Uloženo v prohlížeči';
        }, 1400);
      }
    }
  } catch (e) {
    console.error('Chyba ukládání do localStorage:', e);
  }
}

function getActiveMonth() {
  if (!state.months[state.activeMonthKey]) {
    const keys = Object.keys(state.months).sort();
    state.activeMonthKey = keys[keys.length - 1];
  }
  return state.months[state.activeMonthKey];
}

function getPrevMonthData(monthData) {
  if (!monthData || !state || !state.months) return null;
  const prev = getAdjacentMonth(monthData.year, monthData.monthIndex, -1);
  const prevKey = `${prev.year}-${String(prev.monthIndex + 1).padStart(2, '0')}`;
  return state.months[prevKey] || null;
}

function syncNextMonthCarryover(monthData) {
  if (!monthData || !state || !state.months) return;
  const next = getAdjacentMonth(monthData.year, monthData.monthIndex, 1);
  const nextKey = `${next.year}-${String(next.monthIndex + 1).padStart(2, '0')}`;
  const nextMonth = state.months[nextKey];
  if (!nextMonth) return;
  const lastNights = extractLastDayNights(monthData, state.employees);
  if (Object.keys(lastNights).length > 0) {
    nextMonth.prevMonthLastNight = lastNights;
  } else {
    delete nextMonth.prevMonthLastNight;
  }
}

function ensureMonthExists(year, monthIndex, continueRotation = false) {
  const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  if (!state.months[key]) {
    const prev = getAdjacentMonth(year, monthIndex, -1);
    const prevKey = `${prev.year}-${String(prev.monthIndex + 1).padStart(2, '0')}`;
    const prevMonth = state.months[prevKey] || null;
    const cal = getMonthCalendar(year, monthIndex);
    const shifts = continueRotation && prevMonth
      ? inferNextMonthShifts(prevMonth, state.employees, cal)
      : {};
    const prevMonthLastNight = prevMonth ? extractLastDayNights(prevMonth, state.employees) : {};

    state.months[key] = {
      year,
      monthIndex,
      updatedAt: formatCzechDate(new Date()),
      overrides: {},
      shifts,
      ...(Object.keys(prevMonthLastNight).length > 0 ? { prevMonthLastNight } : {})
    };
  }
  state.activeMonthKey = key;
  saveState();
  renderAll();
}

/* ============================================================================
 * VYKRESLOVÁNÍ TABULKY A UI
 * ============================================================================ */

function renderAll() {
  const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
  const hadShiftFocus = Boolean(activeEl && activeEl.classList && activeEl.classList.contains('shift-cell'));

  const monthData = getActiveMonth();
  const stats = calculateMonthStats(monthData, state.employees, state.settings, getPrevMonthData(monthData));

  renderTopbar(monthData, stats);
  renderTable(monthData, stats);
  renderSummary(stats);
  applySelectedCellVisual(hadShiftFocus);
}

function renderTopbar(monthData, stats) {
  document.getElementById('object-label').textContent = state.settings.objectName || 'Pracoviště';

  // Výběr uložených měsíců seřazených od nejnovějšího
  const sel = document.getElementById('month-select');
  const keys = Object.keys(state.months).sort().reverse();
  sel.innerHTML = '';
  keys.forEach((k) => {
    const m = state.months[k];
    const opt = document.createElement('option');
    opt.value = k;
    opt.textContent = `${CZECH_MONTHS[m.monthIndex]} ${m.year}`;
    if (k === state.activeMonthKey) opt.selected = true;
    sel.appendChild(opt);
  });

  document.getElementById('meta-baseline').textContent =
    `Základ: ${formatNum(stats.baselineHours)} h / ${stats.baselineShifts} sm (${stats.cal.workdaysCount} prac. dnů)`;

  const holidayNames = stats.cal.days.filter((d) => d.isHoliday).map((d) => `${d.day}. ${d.holidayName}`);
  const holEl = document.getElementById('meta-holidays');
  holEl.textContent = `Svátky: ${stats.cal.holidaysCount}`;
  holEl.title = holidayNames.length ? holidayNames.join('\n') : 'V tomto měsíci nejsou státní svátky';

  // Hlavička pro tisk
  document.getElementById('print-title').textContent = `PLÁN SLUŽEB – ${stats.cal.label.toUpperCase()}`;
  document.getElementById('print-object').textContent = state.settings.objectName ? ` (${state.settings.objectName})` : '';
  document.getElementById('print-baseline').textContent = `Základ: ${formatNum(stats.baselineHours)} h / ${stats.baselineShifts} sm`;
  document.getElementById('print-updated').textContent = `Aktualizace: ${monthData.updatedAt || formatCzechDate(new Date())}`;
}

function renderTable(monthData, stats) {
  const { cal } = stats;
  const thead = document.getElementById('schedule-head');
  const tbody = document.getElementById('schedule-body');
  const tfoot = document.getElementById('schedule-foot');

  // --- THEAD ---
  const headTr = document.createElement('tr');
  headTr.innerHTML = `<th class="col-code">sl.č.</th><th class="col-name">Jméno</th>`;

  cal.days.forEach((d, idx) => {
    const th = document.createElement('th');
    const prevIsW = idx > 0 && cal.days[idx - 1].isWeekend;
    const weekEdge = idx > 0 && d.isWeekend !== prevIsW ? ' week-edge-left' : '';
    th.className = `col-day day-head${d.type ? ' day-type-' + d.type : ''}${weekEdge}`;
    th.dataset.day = d.day;
    th.title = [
      `${d.day}. ${cal.monthIndex + 1}. ${cal.year} (${d.dowShort})`,
      d.holidayName ? `Svátek: ${d.holidayName}` : '',
      'Kliknutím přepneš typ dne (běžný / víkend / svátek)'
    ].filter(Boolean).join('\n');

    th.innerHTML = `<span class="day-num">${d.day}${d.isHoliday ? '<i class="day-holiday-dot"></i>' : ''}</span><span class="day-dow">${d.dowShort}</span>`;
    headTr.appendChild(th);
  });

  const vacDayH = getVacationDayHours();
  const vacIsHours = vacationViewMode === 'hours';
  const vacHeader = vacIsHours
    ? {
        label: 'D h',
        title: `Dovolená v hodinách (1 den = ${formatNum(vacDayH)} h)\nKlikni pro přepnutí zpět na dny`,
        isVacToggle: true
      }
    : {
        label: 'D',
        title: `Dovolená (dny)\nKlikni na D pro přepnutí na hodiny (1 den = ${formatNum(vacDayH)} h)`,
        isVacToggle: true
      };

  const statHeaders = viewMode === 'hours'
    ? [
        { label: 'C', title: 'Celkem hodin' },
        { label: 'N', title: 'Noční hodiny' },
        { label: 'Sv', title: 'Sváteční hodiny' },
        { label: 'SoNe', title: 'Víkendové hodiny' },
        vacHeader,
        { label: 'Ne', title: 'Nemoc (dny)' }
      ]
    : [
        { label: 'C sm', title: 'Celkem směn' },
        { label: 'N sm', title: 'Počet nočních směn' },
        { label: 'Sv', title: 'Sváteční hodiny' },
        { label: 'SoNe', title: 'Víkendové hodiny' },
        vacHeader,
        { label: 'Ne', title: 'Nemoc (dny)' }
      ];

  statHeaders.forEach((h, i) => {
    const th = document.createElement('th');
    let cls = `col-stat${i === 0 ? ' col-stat-first' : ''}`;
    if (h.isVacToggle) {
      cls += ' stat-head-vac-toggle';
      if (vacIsHours) cls += ' stat-head-toggle-active';
    }
    th.className = cls;
    th.textContent = h.label;
    th.title = h.title;
    headTr.appendChild(th);
  });

  const noteColTitle = (state.settings.noteColumnTitle || '').trim() || 'Poznámky';
  const thNote = document.createElement('th');
  thNote.className = 'col-note note-head-editable';
  thNote.textContent = noteColTitle;
  thNote.title = 'Klikni pro změnu názvu sloupce';
  headTr.appendChild(thNote);

  thead.innerHTML = '';
  thead.appendChild(headTr);

  // --- TBODY ---
  tbody.innerHTML = '';
  const orderedEmployees = getOrderedEmployees(state.employees);
  const trackedCount = orderedEmployees.filter((e) => e.tracked).length;
  const cellColors = monthData.cellColors || {};
  const applyCellHighlight = (td, key) => {
    td.dataset.cellKey = key;
    const hl = cellColors[key];
    if (hl === 'green' || hl === 'red' || hl === 'blue') {
      td.classList.add('cell-hl-' + hl);
    }
  };
  let regularIdx = 0;

  orderedEmployees.forEach((emp) => {
    const tr = document.createElement('tr');
    if (emp.tracked) {
      tr.classList.add('tracked-row');
    } else {
      if (regularIdx === 0 && trackedCount > 0) {
        tr.classList.add('tracked-break');
      } else if (regularIdx > 0 && regularIdx % 2 === 0) {
        // Automatické oddělení vodorovnou čarou po každé dvojici (i pro nově přidané)
        tr.classList.add('team-break');
      }
      regularIdx++;
    }

    const tdCode = document.createElement('td');
    tdCode.className = 'col-code';
    tdCode.textContent = emp.code || '';
    applyCellHighlight(tdCode, `code:${emp.id}`);
    tr.appendChild(tdCode);

    const tdName = document.createElement('td');
    tdName.className = 'col-name';
    tdName.title = emp.tracked ? `${emp.name} (sledovaný – 1. řádek)` : emp.name;
    const star = emp.tracked ? '<span class="emp-tracked-tag" title="Sledovaný zaměstnanec">★</span>' : '';
    const duchodLabel = getEmpDuchodType(emp);
    const duchod = duchodLabel ? `<span class="emp-duchod-tag" title="${escapeAttr(duchodLabel)}">${escapeHtml(duchodLabel)}</span>` : '';
    tdName.innerHTML = star + escapeHtml(emp.name) + duchod;
    applyCellHighlight(tdName, `name:${emp.id}`);
    tr.appendChild(tdName);

    const empShifts = (monthData.shifts && monthData.shifts[emp.id]) || {};

    cal.days.forEach((d, idx) => {
      const td = document.createElement('td');
      const val = empShifts[d.day] || '';
      const prevIsW = idx > 0 && cal.days[idx - 1].isWeekend;
      const weekEdge = idx > 0 && d.isWeekend !== prevIsW ? ' week-edge-left' : '';
      const numHours = parseCellHours(val);
      const valCls = !val ? '' : (numHours !== null ? ' shift-val-num' : ' shift-val-' + val);

      td.className = `col-day shift-cell${d.type ? ' day-type-' + d.type : ''}${weekEdge}${valCls}`;
      td.dataset.emp = emp.id;
      td.dataset.day = d.day;
      td.tabIndex = 0;
      td.textContent = val;
      if (val === 'X') td.title = 'Nemůže do práce';
      else if (numHours !== null) td.title = `Odpracováno: ${formatNum(numHours)} h (2× klik pro úpravu)`;
      applyCellHighlight(td, `shift:${emp.id}:${d.day}`);
      tr.appendChild(td);
    });

    const st = stats.byEmployee[emp.id];
    const statKeys = viewMode === 'hours'
      ? ['hoursTotal', 'hoursNight', 'hoursHoliday', 'hoursWeekend', 'vacationDays', 'sickDays']
      : ['shiftsTotal', 'nCount', 'hoursHoliday', 'hoursWeekend', 'vacationDays', 'sickDays'];

    statKeys.forEach((key, i) => {
      const rawVal = st[key];
      const isVacHoursCell = key === 'vacationDays' && vacIsHours;
      const v = isVacHoursCell ? Math.round(rawVal * vacDayH * 100) / 100 : rawVal;
      const isManual = typeof st.overrides[key] === 'number' && !Number.isNaN(st.overrides[key]);
      const td = document.createElement('td');
      let cls = `col-stat stat-editable${i === 0 ? ' col-stat-first' : ''}`;
      if (i === 0 && st.isUnderBaseline) cls += ' col-stat-low';
      else if (v === 0) cls += ' col-stat-muted';
      if (isManual) cls += ' col-stat-manual';
      td.className = cls;
      td.dataset.emp = emp.id;
      td.dataset.stat = key;
      td.dataset.val = v;
      if (isVacHoursCell) td.dataset.vacHours = '1';
      td.textContent = formatNum(v);
      applyCellHighlight(td, `stat:${emp.id}:${i}`);

      const tips = [];
      if (i === 0 && st.isUnderBaseline) {
        tips.push(`Pod měsíčním základem (${formatNum(stats.baselineHours)} h)`);
      }
      if (key === 'hoursHoliday' && st.prevMonthHolidayCarryHours > 0) {
        tips.push(`Včetně +${formatNum(st.prevMonthHolidayCarryHours)} h z noční z posledního dne předchozího měsíce`);
      }
      if (key === 'vacationDays' && rawVal > 0) {
        const hoursEq = Math.round(rawVal * vacDayH * 100) / 100;
        if (isVacHoursCell) {
          tips.push(`Dovolená: ${formatNum(hoursEq)} h (${formatNum(rawVal)} dnů × ${formatNum(vacDayH)} h)`);
        } else {
          tips.push(`Dovolená: ${formatNum(rawVal)} dnů (${formatNum(hoursEq)} h)`);
        }
      }
      if (isManual) {
        const autoDisplay = isVacHoursCell ? Math.round(st.computed[key] * vacDayH * 100) / 100 : st.computed[key];
        tips.push(`Ručně upraveno: ${formatNum(v)} (automatický výpočet: ${formatNum(autoDisplay)})`);
        tips.push('Klikni pro úpravu, vymaž obsah pro návrat k výpočtu');
      } else {
        tips.push('Klikni pro ruční úpravu (lze zadat i +6 nebo -3,5)');
      }
      td.title = tips.join('\n');
      tr.appendChild(td);
    });

    const noteText = (monthData.notes && monthData.notes[emp.id]) || '';
    const tdNote = document.createElement('td');
    tdNote.className = 'col-note note-editable';
    tdNote.dataset.emp = emp.id;
    tdNote.textContent = noteText;
    tdNote.title = noteText ? `${noteText}\nKlikni pro úpravu poznámky` : 'Klikni pro přidání poznámky';
    applyCellHighlight(tdNote, `note:${emp.id}`);
    tr.appendChild(tdNote);

    tbody.appendChild(tr);
  });

  // --- TFOOT (Ranní / Noční obsazenost + kontrolní součty) ---
  tfoot.innerHTML = '';

  const buildStaffRow = (label, dailyCounts, dailyTargets, summaryCells, summaryLabel) => {
    const tr = document.createElement('tr');
    const tdEmpty = document.createElement('td');
    tdEmpty.className = 'col-code';
    tr.appendChild(tdEmpty);

    const tdLabel = document.createElement('td');
    tdLabel.className = 'col-name foot-label';
    tdLabel.textContent = label;
    tr.appendChild(tdLabel);

    dailyCounts.forEach((cnt, idx) => {
      const td = document.createElement('td');
      const prevIsW = idx > 0 && cal.days[idx - 1].isWeekend;
      const weekEdge = idx > 0 && cal.days[idx].isWeekend !== prevIsW ? ' week-edge-left' : '';
      const dayTarget = dailyTargets[idx];
      let cls = 'col-day' + weekEdge;
      if (cnt < dayTarget) cls += ' staff-low';
      else if (cnt > dayTarget) cls += ' staff-high';
      else cls += ' staff-ok';
      td.className = cls;
      td.textContent = cnt;
      td.title = `${label} ${idx + 1}.: ${cnt} (cíl ${dayTarget})`;
      tr.appendChild(td);
    });

    summaryCells.forEach((item, i) => {
      const td = document.createElement('td');
      td.className = `col-stat foot-stat${i === 0 ? ' col-stat-first' : ''}${item.cls ? ' ' + item.cls : ''}`;
      td.textContent = item.text;
      if (item.title) td.title = item.title;
      tr.appendChild(td);
    });

    const tdTag = document.createElement('td');
    tdTag.colSpan = 2;
    tdTag.className = 'foot-stat ta-left';
    tdTag.style.paddingLeft = '6px';
    tdTag.textContent = summaryLabel;
    tr.appendChild(tdTag);

    const tdFootNote = document.createElement('td');
    tdFootNote.className = 'col-note foot-stat';
    tr.appendChild(tdFootNote);

    return tr;
  };

  tfoot.appendChild(buildStaffRow(
    'Ranní',
    stats.dailyR,
    stats.dailyTargetR,
    [
      { text: formatNum(stats.totals.hoursTotal), title: 'Součet všech hodin (Je)' },
      { text: formatNum(stats.totals.hoursNight), title: 'Součet nočních hodin (Je)' },
      { text: formatNum(stats.totals.hoursHoliday), title: 'Součet svátečních hodin (Je)' },
      { text: formatNum(stats.totals.hoursWeekend), title: 'Součet víkendových hodin (Je)' }
    ],
    'Je (hod.)'
  ));

  tfoot.appendChild(buildStaffRow(
    'Noční',
    stats.dailyN,
    stats.dailyTargetN,
    [
      { text: formatNum(stats.expected.hoursTotal), title: 'Očekávané hodiny celkem (Má být)' },
      { text: formatNum(stats.expected.hoursNight), title: 'Očekávané noční hodiny (Má být)' },
      { text: formatNum(stats.expected.hoursHoliday), title: 'Očekávané sváteční hodiny (Má být)' },
      { text: formatNum(stats.expected.hoursWeekend), title: 'Očekávané víkendové hodiny (Má být)' }
    ],
    'Má být'
  ));
}

function renderSummary(stats) {
  const diffTotal = Math.round((stats.expected.hoursTotal - stats.totals.hoursTotal) * 100) / 100;
  const diffNight = Math.round((stats.expected.hoursNight - stats.totals.hoursNight) * 100) / 100;
  const diffHol = Math.round((stats.expected.hoursHoliday - stats.totals.hoursHoliday) * 100) / 100;
  const diffWk = Math.round((stats.expected.hoursWeekend - stats.totals.hoursWeekend) * 100) / 100;

  const fmtDiff = (d) => {
    if (d === 0) return '<span class="foot-diff-ok">OK</span>';
    const sign = d > 0 ? 'chybí ' : 'navíc ';
    return `<span class="foot-diff-warn">${sign}${formatNum(Math.abs(d))} h</span>`;
  };

  document.getElementById('summary-metrics').innerHTML = `
    <div class="metric-item"><span class="metric-name">Celkem:</span><span class="metric-val">${formatNum(stats.totals.hoursTotal)} h</span><span class="metric-target">(${fmtDiff(diffTotal)})</span></div>
    <div class="metric-item"><span class="metric-name">Noční:</span><span class="metric-val">${formatNum(stats.totals.hoursNight)} h</span><span class="metric-target">(${fmtDiff(diffNight)})</span></div>
    <div class="metric-item"><span class="metric-name">Svátky:</span><span class="metric-val">${formatNum(stats.totals.hoursHoliday)} h</span><span class="metric-target">(${fmtDiff(diffHol)})</span></div>
    <div class="metric-item"><span class="metric-name">Víkendy:</span><span class="metric-val">${formatNum(stats.totals.hoursWeekend)} h</span><span class="metric-target">(${fmtDiff(diffWk)})</span></div>
  `;
}

/* ============================================================================
 * EDITACE BUNĚK (KLIK, TAŽENÍ MYŠÍ, KLÁVESNICE)
 * ============================================================================ */

function setCellShift(empId, day, value) {
  const monthData = getActiveMonth();
  if (!monthData.shifts[empId]) monthData.shifts[empId] = {};
  const clean = String(value || '').trim();
  const prev = monthData.shifts[empId][day] || '';
  if (prev === clean) return;

  if (clean) monthData.shifts[empId][day] = clean;
  else delete monthData.shifts[empId][day];

  const daysInMonth = getMonthCalendar(monthData.year, monthData.monthIndex).daysInMonth;
  if (day === daysInMonth) {
    syncNextMonthCarryover(monthData);
  }

  monthData.updatedAt = formatCzechDate(new Date());
  saveState();
  renderAll();
}

function isColorTool(tool = activeTool) {
  return typeof tool === 'string' && tool.startsWith('color:');
}

function getColorFromTool(tool = activeTool) {
  return isColorTool(tool) ? tool.slice(6) : '';
}

function setCellColor(cellKey, color) {
  if (!cellKey) return;
  const monthData = getActiveMonth();
  if (!monthData.cellColors) monthData.cellColors = {};
  const clean = (color === 'green' || color === 'red' || color === 'blue') ? color : '';
  const prev = monthData.cellColors[cellKey] || '';
  if (prev === clean) return;

  if (clean) {
    monthData.cellColors[cellKey] = clean;
  } else {
    delete monthData.cellColors[cellKey];
    if (Object.keys(monthData.cellColors).length === 0) {
      delete monthData.cellColors;
    }
  }

  monthData.updatedAt = formatCzechDate(new Date());
  saveState();
  renderAll();
}

function applyToolToCell(td) {
  if (activeTool === 'keyboard' || isColorTool()) return;
  const empId = td.dataset.emp;
  const day = Number(td.dataset.day);
  setCellShift(empId, day, activeTool);
}

function toggleDayOverride(day) {
  const monthData = getActiveMonth();
  if (!monthData.overrides) monthData.overrides = {};
  const cal = getMonthCalendar(monthData.year, monthData.monthIndex, monthData.overrides);
  const info = cal.days[day - 1];
  const order = ['normal', 'v', 's', 'vs'];
  const cur = info.type || 'normal';
  const next = order[(order.indexOf(cur) + 1) % order.length];

  // Pokud se vrátí na přirozenou hodnotu z kalendáře, ruční přepis smaže
  const natural = getMonthCalendar(monthData.year, monthData.monthIndex, {}).days[day - 1];
  const naturalKey = natural.type || 'normal';
  if (next === naturalKey) delete monthData.overrides[day];
  else monthData.overrides[day] = next;

  saveState();
  renderAll();
}

/**
 * Otevře inline editor přímo v buňce směny pro zadání počtu hodin (např. 8, 7,5, 10)
 * nebo kódu směny (R, N, RN, D, Ne, X).
 */
function startShiftCellEdit(td, initialChar = null) {
  if (!td || td.querySelector('input.shift-inline-input')) return;
  const empId = td.dataset.emp;
  const day = Number(td.dataset.day);
  const monthData = getActiveMonth();
  const currentVal = (monthData.shifts && monthData.shifts[empId] && monthData.shifts[empId][day]) || '';
  const ordered = getOrderedEmployees(state.employees);
  const empIdx = ordered.findIndex((x) => x.id === empId);
  const daysInMonth = getMonthCalendar(monthData.year, monthData.monthIndex).daysInMonth;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'shift-inline-input';
  input.maxLength = 5;
  input.inputMode = 'decimal';
  input.value = initialChar !== null ? initialChar : currentVal;

  td.textContent = '';
  td.appendChild(input);
  input.focus();
  if (initialChar !== null) {
    const len = input.value.length;
    input.setSelectionRange(len, len);
  } else {
    input.select();
  }

  let done = false;
  const commit = (moveRow = 0, moveDay = 0, refocus = true) => {
    if (done) return;
    done = true;

    const normalized = normalizeShiftOrHoursInput(input.value);
    const nextRow = Math.max(0, Math.min(ordered.length - 1, empIdx + moveRow));
    const nextDay = Math.max(1, Math.min(daysInMonth, day + moveDay));
    const nextEmpId = ordered[nextRow] ? ordered[nextRow].id : empId;

    selectedCell = { empId: nextEmpId, day: nextDay };

    if (normalized !== undefined && normalized !== currentVal) {
      setCellShift(empId, day, normalized);
    } else {
      renderAll();
    }

    if (refocus) {
      selectCell(nextEmpId, nextDay, true);
    }
  };

  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(0, 1, true);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commit(0, e.shiftKey ? -1 : 1, true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      commit(1, 0, true);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      commit(-1, 0, true);
    } else if (e.key === 'ArrowRight' && input.selectionEnd === input.value.length) {
      e.preventDefault();
      commit(0, 1, true);
    } else if (e.key === 'ArrowLeft' && input.selectionStart === 0) {
      e.preventDefault();
      commit(0, -1, true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      done = true;
      selectedCell = { empId, day };
      renderAll();
      selectCell(empId, day, true);
    }
  });

  input.addEventListener('blur', () => commit(0, 0, false));
}

/**
 * Parsuje ručně zadanou hodnotu v součtovém sloupci:
 * - prázdné -> null (zruší ruční úpravu a vrátí automatický výpočet)
 * - "+6" / "-3,5" -> přičte/odečte k aktuální hodnotě
 * - "198" / "227,5" -> nastaví přesnou hodnotu
 */
function parseStatInput(raw, currentVal) {
  const s = String(raw == null ? '' : raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (s === '') return null;
  if (/^[+-]\d+(\.\d+)?$/.test(s)) {
    const delta = Number(s);
    if (Number.isNaN(delta)) return undefined;
    return Math.max(0, Math.round((Number(currentVal) + delta) * 100) / 100);
  }
  const num = Number(s);
  if (Number.isNaN(num) || num < 0) return undefined;
  return Math.round(num * 100) / 100;
}

function setStatOverride(empId, statKey, value) {
  const monthData = getActiveMonth();
  if (!monthData.statOverrides) monthData.statOverrides = {};
  if (!monthData.statOverrides[empId]) monthData.statOverrides[empId] = {};

  if (value === null) {
    delete monthData.statOverrides[empId][statKey];
    if (Object.keys(monthData.statOverrides[empId]).length === 0) {
      delete monthData.statOverrides[empId];
    }
  } else {
    monthData.statOverrides[empId][statKey] = value;
  }

  monthData.updatedAt = formatCzechDate(new Date());
  saveState();
  renderAll();
}

function startStatCellEdit(td) {
  if (td.querySelector('input.stat-inline-input')) return;
  const empId = td.dataset.emp;
  const statKey = td.dataset.stat;
  const currentVal = Number(td.dataset.val) || 0;
  const isVacHours = td.dataset.vacHours === '1';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'stat-inline-input';
  input.value = formatNum(currentVal);
  input.title = 'Zadej číslo (nebo +6 / -3,5). Vymaž pro návrat k automatickému výpočtu.';

  td.textContent = '';
  td.appendChild(input);
  input.focus();
  input.select();

  let done = false;
  const commit = (moveNextDir = 0) => {
    if (done) return;
    done = true;
    const parsed = parseStatInput(input.value, currentVal);
    if (parsed === undefined) {
      renderAll();
      return;
    }
    const monthData = getActiveMonth();
    const prevManual = monthData.statOverrides && monthData.statOverrides[empId] && monthData.statOverrides[empId][statKey];
    if (parsed === null) {
      setStatOverride(empId, statKey, null);
    } else if (parsed !== currentVal || prevManual !== undefined) {
      const storeVal = isVacHours
        ? Math.round((parsed / getVacationDayHours()) * 10000) / 10000
        : parsed;
      setStatOverride(empId, statKey, storeVal);
    } else {
      renderAll();
    }

    if (moveNextDir !== 0) {
      const cells = Array.from(document.querySelectorAll(`td.stat-editable[data-emp="${empId}"]`));
      const curIdx = cells.findIndex((c) => c.dataset.stat === statKey);
      const nextCell = cells[curIdx + moveNextDir];
      if (nextCell) startStatCellEdit(nextCell);
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(0);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commit(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      done = true;
      renderAll();
    }
  });

  input.addEventListener('blur', () => commit(0));
}

function setEmployeeNote(empId, text) {
  const monthData = getActiveMonth();
  if (!monthData.notes) monthData.notes = {};
  const clean = String(text || '').trim();
  const prev = monthData.notes[empId] || '';
  if (prev === clean) {
    renderAll();
    return;
  }
  if (clean) monthData.notes[empId] = clean;
  else delete monthData.notes[empId];

  monthData.updatedAt = formatCzechDate(new Date());
  saveState();
  renderAll();
}

function startNoteCellEdit(td) {
  if (td.querySelector('input.note-inline-input')) return;
  const empId = td.dataset.emp;
  const monthData = getActiveMonth();
  const currentText = (monthData.notes && monthData.notes[empId]) || '';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'note-inline-input';
  input.maxLength = 120;
  input.placeholder = 'Poznámka…';
  input.value = currentText;

  td.textContent = '';
  td.appendChild(input);
  input.focus();
  input.select();

  let done = false;
  const commit = (moveRowDir = 0) => {
    if (done) return;
    done = true;
    setEmployeeNote(empId, input.value);
    if (moveRowDir !== 0) {
      const cells = Array.from(document.querySelectorAll('td.note-editable'));
      const curIdx = cells.findIndex((c) => c.dataset.emp === empId);
      const nextCell = cells[curIdx + moveRowDir];
      if (nextCell) startNoteCellEdit(nextCell);
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(0);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commit(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      done = true;
      renderAll();
    }
  });

  input.addEventListener('blur', () => commit(0));
}

function startNoteHeaderEdit(th) {
  if (th.querySelector('input.note-head-input')) return;
  const currentTitle = (state.settings.noteColumnTitle || '').trim() || 'Poznámky';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'note-head-input';
  input.maxLength = 40;
  input.placeholder = 'Poznámky';
  input.value = currentTitle;

  th.textContent = '';
  th.appendChild(input);
  input.focus();
  input.select();

  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const nextTitle = input.value.trim() || 'Poznámky';
    if (nextTitle !== currentTitle) {
      state.settings.noteColumnTitle = nextTitle;
      saveState();
    }
    renderAll();
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      done = true;
      renderAll();
    }
  });

  input.addEventListener('blur', commit);
}

function getValidSelectedCell() {
  if (!selectedCell || !state) return null;
  const ordered = getOrderedEmployees(state.employees);
  if (!ordered.length) return null;
  const exists = ordered.some((e) => e.id === selectedCell.empId);
  if (!exists) return null;
  const m = getActiveMonth();
  const daysInMonth = getMonthCalendar(m.year, m.monthIndex).daysInMonth;
  const day = Math.max(1, Math.min(daysInMonth, Number(selectedCell.day) || 1));
  selectedCell = { empId: selectedCell.empId, day };
  return selectedCell;
}

function applySelectedCellVisual(refocus = false) {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.shift-cell.cell-selected').forEach((el) => el.classList.remove('cell-selected'));

  if (activeTool !== 'keyboard') return;
  const valid = getValidSelectedCell();
  if (!valid) return;

  const el = document.querySelector(`.shift-cell[data-emp="${valid.empId}"][data-day="${valid.day}"]`);
  if (!el) return;
  el.classList.add('cell-selected');

  if (refocus && !document.querySelector('dialog[open]')) {
    const activeEl = document.activeElement;
    const isInlineEditing = activeEl && activeEl.matches && activeEl.matches('input, textarea, select');
    if (!isInlineEditing) {
      el.focus({ preventScroll: true });
    }
  }
}

function selectCell(empId, day, shouldFocus = true) {
  const m = getActiveMonth();
  const daysInMonth = getMonthCalendar(m.year, m.monthIndex).daysInMonth;
  const clampedDay = Math.max(1, Math.min(daysInMonth, Number(day) || 1));
  selectedCell = { empId, day: clampedDay };

  document.querySelectorAll('.shift-cell.cell-selected').forEach((el) => el.classList.remove('cell-selected'));
  const el = document.querySelector(`.shift-cell[data-emp="${empId}"][data-day="${clampedDay}"]`);
  if (!el) return;

  if (activeTool === 'keyboard') {
    el.classList.add('cell-selected');
  }
  if (shouldFocus) {
    el.focus();
  }
}

function selectCellByIndex(empIdx, day, shouldFocus = true) {
  const ordered = getOrderedEmployees(state.employees);
  if (!ordered.length) return;
  const idx = Math.max(0, Math.min(ordered.length - 1, empIdx));
  selectCell(ordered[idx].id, day, shouldFocus);
}

/* ============================================================================
 * MODÁLY: DALŠÍ MĚSÍC, VÝKAZ, ZAMĚSTNANCI, NASTAVENÍ
 * ============================================================================ */

function openNextMonthModal() {
  const cur = getActiveMonth();
  const next = getAdjacentMonth(cur.year, cur.monthIndex, 1);

  const selM = document.getElementById('next-month-m');
  selM.innerHTML = '';
  CZECH_MONTHS.forEach((name, idx) => {
    const opt = document.createElement('option');
    opt.value = idx;
    opt.textContent = name;
    if (idx === next.monthIndex) opt.selected = true;
    selM.appendChild(opt);
  });
  document.getElementById('next-month-y').value = next.year;
  updateNextMonthPreview();
  document.getElementById('modal-next-month').showModal();
}

function updateNextMonthPreview() {
  const m = Number(document.getElementById('next-month-m').value);
  const y = Number(document.getElementById('next-month-y').value) || new Date().getFullYear();
  const cal = getMonthCalendar(y, m);
  const exists = Boolean(state.months[cal.monthKey]);
  const holidays = cal.days.filter((d) => d.isHoliday);

  const baseline = Math.round(cal.workdaysCount * state.settings.contractHoursPerDay * 100) / 100;
  let html = `<strong>${cal.label}</strong> (${cal.daysInMonth} dnů · ${cal.workdaysCount} prac. dnů · ${cal.weekendDaysCount} víkendových dnů · základ ${formatNum(baseline)} h)`;
  if (exists) {
    html += `<div style="color:#b45309;margin-top:4px;">Tento měsíc už existuje – po potvrzení se na něj přepneš.</div>`;
  }
  if (holidays.length) {
    html += `<ul>${holidays.map((h) => `<li><strong>${h.day}. ${m + 1}.</strong> (${h.dowShort}) – ${escapeHtml(h.holidayName)}</li>`).join('')}</ul>`;
  } else {
    html += `<div style="color:var(--text-muted);margin-top:4px;">Žádné státní svátky v tomto měsíci.</div>`;
  }

  // Pokud 1. den nového měsíce připadá na svátek, ukázat přenos +6 h z noční posledního dne předchozího měsíce
  if (cal.days[0] && cal.days[0].isHoliday) {
    const prev = getAdjacentMonth(y, m, -1);
    const prevKey = `${prev.year}-${String(prev.monthIndex + 1).padStart(2, '0')}`;
    const prevMonth = state.months[prevKey];
    if (prevMonth) {
      const carryMap = extractLastDayNights(prevMonth, state.employees);
      const carryNames = getOrderedEmployees(state.employees)
        .filter((e) => carryMap[e.id])
        .map((e) => escapeHtml(e.name));
      if (carryNames.length) {
        const carryH = formatNum(Math.round(0.5 * (Number(state.settings.shiftHours) || 12) * 100) / 100);
        html += `<div style="color:#15803d;margin-top:6px;">Přenos svátku z noční z posledního dne předchozího měsíce (+${carryH} h): <strong>${carryNames.join(', ')}</strong></div>`;
      }
    }
  }

  document.getElementById('next-month-preview').innerHTML = html;
  document.getElementById('btn-create-month-confirm').textContent = exists ? 'Otevřít měsíc' : 'Vytvořit měsíc';
}

function openReportModal() {
  const monthData = getActiveMonth();
  const ordered = getOrderedEmployees(state.employees);
  const stats = calculateMonthStats(monthData, ordered, state.settings, getPrevMonthData(monthData));
  const trackedCount = ordered.filter((e) => e.tracked).length;

  document.getElementById('report-subtitle').textContent =
    `${stats.cal.label} · ${state.settings.objectName} · Pracovních dnů: ${stats.cal.workdaysCount}`;
  document.getElementById('report-print-title').textContent = `VÝKAZ ODPRACOVANÝCH HODIN – ${stats.cal.label.toUpperCase()}`;
  document.getElementById('report-print-meta').textContent =
    `Objekt: ${state.settings.objectName} · Prac. dnů: ${stats.cal.workdaysCount} · Základ: ${formatNum(stats.baselineHours)} h`;

  const tbody = document.getElementById('report-body');
  tbody.innerHTML = '';

  ordered.forEach((emp, idx) => {
    const st = stats.byEmployee[emp.id];
    const cidPid = getEmpDuchodType(emp);
    const pomer = emp.pomer || 'HPP';
    const premie = (emp.premie || '').toUpperCase();
    const tr = document.createElement('tr');
    if (cidPid) tr.classList.add('report-cid-row');
    if (emp.tracked) {
      if (idx === trackedCount - 1) tr.classList.add('report-tracked-end');
    } else {
      const regIdx = idx - trackedCount;
      if (regIdx % 2 === 1) tr.classList.add('report-pair-end');
    }
    tr.innerHTML = `
      <td style="text-align:right">${escapeHtml(emp.code || '')}</td>
      <td class="ta-left">${escapeHtml(emp.name || '')}</td>
      <td><strong>${escapeHtml(cidPid)}</strong></td>
      <td class="grp-right">${escapeHtml(pomer)}</td>
      <td>${formatNum(st.hoursTotal)}</td>
      <td>${formatNum(st.hoursNight)}</td>
      <td>${formatNum(st.hoursWeekend)}</td>
      <td>${formatNum(st.hoursHoliday)}</td>
      <td>${escapeHtml(premie)}</td>
      <td>${st.vacationDays > 0 ? st.vacationDays : ''}</td>
      <td>${st.sickDays > 0 ? st.sickDays : ''}</td>
      <td></td>
      <td></td>
      <td></td>
      <td></td>
    `;
    tbody.appendChild(tr);
  });

  document.getElementById('report-foot').innerHTML = `
    <tr>
      <td class="ta-left">celkem</td>
      <td></td>
      <td></td>
      <td class="grp-right"></td>
      <td>${formatNum(stats.totals.hoursTotal)}</td>
      <td>${formatNum(stats.totals.hoursNight)}</td>
      <td>${formatNum(stats.totals.hoursWeekend)}</td>
      <td>${formatNum(stats.totals.hoursHoliday)}</td>
      <td></td>
      <td>${stats.totals.vacationDays > 0 ? stats.totals.vacationDays : ''}</td>
      <td>${stats.totals.sickDays > 0 ? stats.totals.sickDays : ''}</td>
      <td></td>
      <td></td>
      <td></td>
      <td></td>
    </tr>
  `;

  document.getElementById('report-date-row').textContent = 'datum:';

  document.getElementById('modal-report').showModal();
}

function exportReportXlsx() {
  const monthData = getActiveMonth();
  const ordered = getOrderedEmployees(state.employees);
  const stats = calculateMonthStats(monthData, ordered, state.settings, getPrevMonthData(monthData));
  const bytes = buildReportXlsxBytes(monthData, ordered, stats, state.settings);
  downloadFile(
    `vykaz_${stats.cal.monthKey}.xlsx`,
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}

function exportReportCsv() {
  const monthData = getActiveMonth();
  const ordered = getOrderedEmployees(state.employees);
  const stats = calculateMonthStats(monthData, ordered, state.settings, getPrevMonthData(monthData));
  const sep = ';';
  const rows = [
    ['osobní číslo', 'jméno příjmení', 'ČID/PID', 'poměr', 'hodiny celkem', 'noční', 'SO+NE', 'svátek', 'prémie', 'dovolená', 'PND', '§', 'NV', 'A', 'pes']
  ];
  ordered.forEach((emp) => {
    const st = stats.byEmployee[emp.id];
    rows.push([
      emp.code || '',
      emp.name || '',
      getEmpDuchodType(emp),
      emp.pomer || 'HPP',
      formatNum(st.hoursTotal),
      formatNum(st.hoursNight),
      formatNum(st.hoursWeekend),
      formatNum(st.hoursHoliday),
      (emp.premie || '').toUpperCase(),
      st.vacationDays > 0 ? st.vacationDays : '',
      st.sickDays > 0 ? st.sickDays : '',
      '', '', '', ''
    ]);
  });
  rows.push([
    'celkem', '', '', '',
    formatNum(stats.totals.hoursTotal),
    formatNum(stats.totals.hoursNight),
    formatNum(stats.totals.hoursWeekend),
    formatNum(stats.totals.hoursHoliday),
    '',
    stats.totals.vacationDays > 0 ? stats.totals.vacationDays : '',
    stats.totals.sickDays > 0 ? stats.totals.sickDays : '',
    '', '', '', ''
  ]);

  const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(sep)).join('\r\n');
  downloadFile(`vykaz_${stats.cal.monthKey}.csv`, csv, 'text/csv;charset=utf-8;');
}

function openEmployeesModal() {
  renderEmployeesEditor(getOrderedEmployees(state.employees));
  document.getElementById('modal-employees').showModal();
}

function createEmployeeEditorRow(emp) {
  const row = document.createElement('div');
  row.className = 'emp-row';
  row.dataset.id = emp.id;
  const dt = getEmpDuchodType(emp);
  const pm = emp.pomer || 'HPP';
  row.innerHTML = `
    <div class="move-btns">
      <button type="button" class="move-btn emp-up" title="Posunout nahoru">↑</button>
      <button type="button" class="move-btn emp-down" title="Posunout dolů">↓</button>
    </div>
    <input type="text" class="emp-code" value="${escapeAttr(emp.code || '')}" placeholder="10101">
    <input type="text" class="emp-name" value="${escapeAttr(emp.name || '')}" placeholder="Příjmení Jméno">
    <select class="emp-duchod-type" title="ČID / PID">
      <option value=""${dt === '' ? ' selected' : ''}>—</option>
      <option value="ČID"${dt === 'ČID' ? ' selected' : ''}>ČID</option>
      <option value="PID"${dt === 'PID' ? ' selected' : ''}>PID</option>
    </select>
    <select class="emp-pomer" title="Pracovní poměr">
      <option value="HPP"${pm === 'HPP' ? ' selected' : ''}>HPP</option>
      <option value="DPP"${pm === 'DPP' ? ' selected' : ''}>DPP</option>
      <option value="DPČ"${pm === 'DPČ' ? ' selected' : ''}>DPČ</option>
    </select>
    <input type="text" class="emp-premie" value="${escapeAttr(emp.premie || '')}" placeholder="vs">
    <label title="Oddělit na 1. řádek ke sledování"><input type="checkbox" class="emp-tracked"${emp.tracked ? ' checked' : ''}> ★ 1. ř.</label>
    <button type="button" class="icon-btn emp-del" title="Odebrat">✕</button>
  `;
  row.querySelector('.emp-up').onclick = () => {
    const prev = row.previousElementSibling;
    if (prev && prev.dataset.id) {
      row.parentElement.insertBefore(row, prev);
    }
  };
  row.querySelector('.emp-down').onclick = () => {
    const next = row.nextElementSibling;
    if (next && next.dataset.id) {
      row.parentElement.insertBefore(next, row);
    }
  };
  row.querySelector('.emp-del').onclick = () => row.remove();
  return row;
}

function renderEmployeesEditor(list) {
  const wrap = document.getElementById('employees-list');
  wrap.innerHTML = `
    <div class="emp-row emp-row-head">
      <span>Pořadí</span><span>Os. č.</span><span>Jméno příjmení</span><span>ČID/PID</span><span>Poměr</span><span>Prémie</span><span>Sledovat</span><span></span>
    </div>
  `;
  list.forEach((emp) => {
    wrap.appendChild(createEmployeeEditorRow(emp));
  });
}

function saveEmployeesFromModal() {
  const rows = document.querySelectorAll('#employees-list .emp-row[data-id]');
  const updated = [];
  rows.forEach((row) => {
    const name = row.querySelector('.emp-name').value.trim();
    if (!name) return;
    const duchodType = row.querySelector('.emp-duchod-type').value;
    updated.push({
      id: row.dataset.id,
      code: row.querySelector('.emp-code').value.trim(),
      name,
      duchodType,
      duchod: Boolean(duchodType),
      pomer: row.querySelector('.emp-pomer').value || 'HPP',
      premie: row.querySelector('.emp-premie').value.trim(),
      tracked: row.querySelector('.emp-tracked').checked
    });
  });
  if (!updated.length) {
    alert('V seznamu musí zůstat alespoň jeden zaměstnanec.');
    return;
  }
  state.employees = getOrderedEmployees(updated);
  saveState();
  renderAll();
  document.getElementById('modal-employees').close();
}

function openSettingsModal() {
  document.getElementById('set-object').value = state.settings.objectName || '';
  document.getElementById('set-shift-hours').value = state.settings.shiftHours;
  document.getElementById('set-night-hours').value = state.settings.nightHours;
  document.getElementById('set-contract-hours').value = state.settings.contractHoursPerDay;
  document.getElementById('set-target-weekday-day').value = state.settings.targetStaffWeekdayDay ?? 3;
  document.getElementById('set-target-staff').value = state.settings.targetStaffPerShift;
  document.getElementById('set-excel-h1').value = state.settings.excelHeader1 || DEFAULT_EXCEL_HEADER_1;
  document.getElementById('set-excel-h2').value = state.settings.excelHeader2 || DEFAULT_EXCEL_HEADER_2;
  document.getElementById('set-excel-h3').value =
    (state.settings.excelHeader3 && state.settings.excelHeader3 !== 'VIDOCQ')
      ? state.settings.excelHeader3
      : DEFAULT_EXCEL_HEADER_3;
  document.getElementById('set-excel-obj').value = state.settings.excelObjectName || DEFAULT_EXCEL_OBJECT;
  document.getElementById('set-monthly-billing').value = state.settings.monthlyBilling || '';
  document.getElementById('modal-settings').showModal();
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function escapeAttr(s) {
  return escapeHtml(s);
}

/* ============================================================================
 * INICIALIZACE A UDÁLOSTI
 * ============================================================================ */

function applyA11yMode(enabled) {
  const on = Boolean(enabled);
  document.body.classList.toggle('a11y-mode', on);
  const btn = document.getElementById('btn-a11y-mode');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = on ? 'A+ Kontrast ✓' : 'A+ Kontrast';
  }
}

function initApp() {
  state = loadState();
  try {
    if (localStorage.getItem(VAC_MODE_STORAGE_KEY) === 'hours') {
      vacationViewMode = 'hours';
    }
    if (localStorage.getItem(A11Y_MODE_STORAGE_KEY) === '1') {
      applyA11yMode(true);
    }
  } catch (_) {}
  renderAll();

  // Přepínač režimu pro slabozraké (A+ Kontrast)
  const btnA11y = document.getElementById('btn-a11y-mode');
  if (btnA11y) {
    btnA11y.addEventListener('click', () => {
      const next = !document.body.classList.contains('a11y-mode');
      applyA11yMode(next);
      try {
        localStorage.setItem(A11Y_MODE_STORAGE_KEY, next ? '1' : '0');
      } catch (_) {}
    });
  }

  // Přepínání měsíců
  document.getElementById('month-select').addEventListener('change', (e) => {
    state.activeMonthKey = e.target.value;
    saveState(state, false);
    renderAll();
  });

  document.getElementById('btn-prev-month').addEventListener('click', () => {
    const cur = getActiveMonth();
    const prev = getAdjacentMonth(cur.year, cur.monthIndex, -1);
    ensureMonthExists(prev.year, prev.monthIndex, false);
  });

  document.getElementById('btn-next-month').addEventListener('click', () => {
    const cur = getActiveMonth();
    const next = getAdjacentMonth(cur.year, cur.monthIndex, 1);
    const nextKey = `${next.year}-${String(next.monthIndex + 1).padStart(2, '0')}`;
    if (state.months[nextKey]) {
      state.activeMonthKey = nextKey;
      saveState(state, false);
      renderAll();
    } else {
      openNextMonthModal();
    }
  });

  document.getElementById('btn-prepare-next').addEventListener('click', openNextMonthModal);
  document.getElementById('next-month-m').addEventListener('change', updateNextMonthPreview);
  document.getElementById('next-month-y').addEventListener('input', updateNextMonthPreview);

  document.getElementById('form-next-month').addEventListener('submit', (e) => {
    e.preventDefault();
    const m = Number(document.getElementById('next-month-m').value);
    const y = Number(document.getElementById('next-month-y').value);
    const cont = document.getElementById('next-month-continue').checked;
    ensureMonthExists(y, m, cont);
    document.getElementById('modal-next-month').close();
  });

  // Přepínač Hodiny / Směny
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewMode = btn.dataset.mode;
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderAll();
    });
  });

  // Rychlé zadávací nástroje a barevné zvýraznění
  const kbdHintEl = document.getElementById('kbd-hint');
  const colorMenu = document.getElementById('cell-color-menu');

  const closeColorMenu = () => {
    if (colorMenu) colorMenu.hidden = true;
    colorMenuCellKey = null;
  };

  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeColorMenu();
      activeTool = btn.dataset.tool;
      document.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b === btn));
      if (kbdHintEl) kbdHintEl.hidden = activeTool !== 'keyboard';
      document.body.classList.toggle('color-paint-mode', isColorTool());

      if (activeTool === 'keyboard') {
        const valid = getValidSelectedCell();
        if (valid) {
          selectCell(valid.empId, valid.day, true);
        } else {
          selectCellByIndex(0, 1, true);
        }
      } else {
        document.querySelectorAll('.shift-cell.cell-selected').forEach((el) => el.classList.remove('cell-selected'));
      }
    });
  });

  // Události nad tabulkou
  const table = document.getElementById('schedule-table');

  table.addEventListener('mousedown', (e) => {
    closeColorMenu();
    if (e.target.closest('input.shift-inline-input, input.stat-inline-input, input.note-inline-input, input.note-head-input')) return;

    // Režim barevného zvýraznění funguje na libovolnou buňku v těle tabulky
    if (isColorTool() && e.button === 0) {
      const hlCell = e.target.closest('tbody td[data-cell-key]');
      if (hlCell) {
        e.preventDefault();
        const key = hlCell.dataset.cellKey;
        const toolColor = getColorFromTool();
        const curColor = (getActiveMonth().cellColors && getActiveMonth().cellColors[key]) || '';
        const nextColor = toolColor && curColor === toolColor ? '' : toolColor;
        dragColorValue = nextColor;
        isDragging = true;
        dragEmpId = null;
        setCellColor(key, nextColor);
        return;
      }
    }

    const vacHead = e.target.closest('th.stat-head-vac-toggle');
    if (vacHead && e.button === 0) {
      e.preventDefault();
      vacationViewMode = vacationViewMode === 'hours' ? 'days' : 'hours';
      try {
        localStorage.setItem(VAC_MODE_STORAGE_KEY, vacationViewMode);
      } catch (_) {}
      renderAll();
      return;
    }

    const noteHead = e.target.closest('th.note-head-editable');
    if (noteHead && e.button === 0) {
      e.preventDefault();
      startNoteHeaderEdit(noteHead);
      return;
    }

    const noteCell = e.target.closest('td.note-editable');
    if (noteCell && e.button === 0) {
      e.preventDefault();
      startNoteCellEdit(noteCell);
      return;
    }

    const statCell = e.target.closest('td.stat-editable');
    if (statCell && e.button === 0) {
      e.preventDefault();
      startStatCellEdit(statCell);
      return;
    }

    const dayHead = e.target.closest('.day-head');
    if (dayHead) {
      toggleDayOverride(Number(dayHead.dataset.day));
      return;
    }
    const cell = e.target.closest('.shift-cell');
    if (!cell || e.button !== 0) return;

    if (activeTool === 'keyboard') {
      // V režimu Klávesnice kliknutí buňku pouze vybere (nic nepřepisuje)
      e.preventDefault();
      selectCell(cell.dataset.emp, Number(cell.dataset.day), true);
      return;
    }

    applyToolToCell(cell);
    isDragging = true;
    dragEmpId = cell.dataset.emp;
  });

  table.addEventListener('mouseover', (e) => {
    if (!isDragging || activeTool === 'keyboard') return;
    if (isColorTool()) {
      const hlCell = e.target.closest('tbody td[data-cell-key]');
      if (!hlCell) return;
      setCellColor(hlCell.dataset.cellKey, dragColorValue);
      return;
    }
    const cell = e.target.closest('.shift-cell');
    if (!cell || cell.dataset.emp !== dragEmpId) return;
    setCellShift(cell.dataset.emp, Number(cell.dataset.day), activeTool);
  });

  // Pravý klik na libovolnou buňku v tabulce -> rychlá volba barvy zvýraznění
  table.addEventListener('contextmenu', (e) => {
    if (!colorMenu) return;
    if (e.target.closest('input, textarea, select')) return;
    const hlCell = e.target.closest('tbody td[data-cell-key]');
    if (!hlCell) return;

    e.preventDefault();
    colorMenuCellKey = hlCell.dataset.cellKey;
    colorMenu.hidden = false;

    const menuW = colorMenu.offsetWidth || 140;
    const menuH = colorMenu.offsetHeight || 136;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
    colorMenu.style.left = `${Math.max(8, x)}px`;
    colorMenu.style.top = `${Math.max(8, y)}px`;
  });

  if (colorMenu) {
    colorMenu.addEventListener('click', (e) => {
      const btn = e.target.closest('.color-menu-btn');
      if (!btn || !colorMenuCellKey) return;
      setCellColor(colorMenuCellKey, btn.dataset.hl);
      closeColorMenu();
    });

    document.addEventListener('mousedown', (e) => {
      if (!colorMenu.hidden && !e.target.closest('#cell-color-menu')) {
        closeColorMenu();
      }
    });

    window.addEventListener('scroll', closeColorMenu, true);
    window.addEventListener('resize', closeColorMenu);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !colorMenu.hidden) {
        closeColorMenu();
      }
    });
  }

  table.addEventListener('dblclick', (e) => {
    if (e.target.closest('input')) return;
    if (activeTool !== 'keyboard') return;
    const cell = e.target.closest('.shift-cell');
    if (!cell) return;
    e.preventDefault();
    startShiftCellEdit(cell, null);
  });

  table.addEventListener('focusin', (e) => {
    const cell = e.target.closest('.shift-cell');
    if (!cell) return;
    selectedCell = { empId: cell.dataset.emp, day: Number(cell.dataset.day) };
    if (activeTool === 'keyboard') {
      document.querySelectorAll('.shift-cell.cell-selected').forEach((el) => el.classList.remove('cell-selected'));
      cell.classList.add('cell-selected');
    }
  });

  window.addEventListener('mouseup', () => {
    isDragging = false;
    dragEmpId = null;
    dragColorValue = null;
  });

  // Ovládání tabulky z klávesnice
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;

    let targetCell = e.target && e.target.closest ? e.target.closest('.shift-cell') : null;
    let empId = null;
    let day = null;

    if (targetCell) {
      empId = targetCell.dataset.emp;
      day = Number(targetCell.dataset.day);
    } else if (activeTool === 'keyboard' && !(e.target && e.target.closest && e.target.closest('button, a'))) {
      const valid = getValidSelectedCell();
      if (valid) {
        empId = valid.empId;
        day = valid.day;
      }
    }

    if (!empId || !day) return;

    const ordered = getOrderedEmployees(state.employees);
    const empIdx = ordered.findIndex((x) => x.id === empId);
    if (empIdx < 0) return;
    const daysInMonth = getMonthCalendar(getActiveMonth().year, getActiveMonth().monthIndex).daysInMonth;

    if (e.key === 'ArrowRight') { e.preventDefault(); selectCellByIndex(empIdx, Math.min(daysInMonth, day + 1), true); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); selectCellByIndex(empIdx, Math.max(1, day - 1), true); return; }
    if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); selectCellByIndex(Math.min(ordered.length - 1, empIdx + 1), day, true); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); selectCellByIndex(Math.max(0, empIdx - 1), day, true); return; }
    if (e.key === 'Home') { e.preventDefault(); selectCellByIndex(empIdx, 1, true); return; }
    if (e.key === 'End') { e.preventDefault(); selectCellByIndex(empIdx, daysInMonth, true); return; }

    if (e.key === 'Tab' && activeTool === 'keyboard') {
      if (e.shiftKey) {
        if (day > 1) {
          e.preventDefault();
          selectCellByIndex(empIdx, day - 1, true);
          return;
        }
        if (empIdx > 0) {
          e.preventDefault();
          selectCellByIndex(empIdx - 1, daysInMonth, true);
          return;
        }
      } else {
        if (day < daysInMonth) {
          e.preventDefault();
          selectCellByIndex(empIdx, day + 1, true);
          return;
        }
        if (empIdx < ordered.length - 1) {
          e.preventDefault();
          selectCellByIndex(empIdx + 1, 1, true);
          return;
        }
      }
      return;
    }

    const activeCellEl = targetCell || document.querySelector(`.shift-cell[data-emp="${empId}"][data-day="${day}"]`);
    if (e.key === 'F2' && activeCellEl) {
      e.preventDefault();
      startShiftCellEdit(activeCellEl, null);
      return;
    }

    if (/^[0-9]$/.test(e.key) && activeCellEl) {
      e.preventDefault();
      startShiftCellEdit(activeCellEl, e.key);
      return;
    }

    const writeAndMove = (val, nextDay) => {
      e.preventDefault();
      selectedCell = { empId, day: nextDay };
      setCellShift(empId, day, val);
      selectCell(empId, nextDay, true);
    };

    const k = e.key.toLowerCase();
    if (k === 'r') {
      writeAndMove('R', Math.min(daysInMonth, day + 1));
    } else if (k === 'n') {
      writeAndMove('N', Math.min(daysInMonth, day + 1));
    } else if (k === 'c') {
      writeAndMove('RN', Math.min(daysInMonth, day + 1));
    } else if (k === 'd') {
      writeAndMove('D', Math.min(daysInMonth, day + 1));
    } else if (k === 'm') {
      writeAndMove('Ne', Math.min(daysInMonth, day + 1));
    } else if (k === 'x' || e.key === '/') {
      writeAndMove('X', Math.min(daysInMonth, day + 1));
    } else if (e.key === ' ') {
      writeAndMove('', Math.min(daysInMonth, day + 1));
    } else if (e.key === 'Delete') {
      writeAndMove('', day);
    } else if (e.key === 'Backspace') {
      writeAndMove('', Math.max(1, day - 1));
    }
  });

  // Tlačítka v horní liště
  document.getElementById('btn-report').addEventListener('click', openReportModal);
  document.getElementById('btn-export-xlsx-top').addEventListener('click', exportReportXlsx);
  document.getElementById('btn-employees').addEventListener('click', openEmployeesModal);
  document.getElementById('btn-settings').addEventListener('click', openSettingsModal);

  document.getElementById('btn-print-schedule').addEventListener('click', () => {
    document.body.classList.remove('printing-report');
    window.print();
  });

  document.getElementById('btn-print-report').addEventListener('click', () => {
    document.body.classList.add('printing-report');
    window.print();
    setTimeout(() => document.body.classList.remove('printing-report'), 300);
  });

  document.getElementById('btn-export-xlsx').addEventListener('click', exportReportXlsx);
  document.getElementById('btn-export-csv').addEventListener('click', exportReportCsv);

  // Zaměstnanci
  document.getElementById('btn-add-employee').addEventListener('click', () => {
    const wrap = document.getElementById('employees-list');
    const row = createEmployeeEditorRow({
      id: 'e_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      code: '',
      name: '',
      duchodType: '',
      pomer: 'HPP',
      premie: '',
      tracked: false
    });
    wrap.appendChild(row);
    row.querySelector('.emp-name').focus();
  });

  document.getElementById('btn-add-tracked').addEventListener('click', () => {
    const wrap = document.getElementById('employees-list');
    const row = createEmployeeEditorRow({
      id: 'e_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      code: '',
      name: '',
      duchodType: '',
      pomer: 'HPP',
      premie: '',
      tracked: true
    });
    const firstDataRow = wrap.querySelector('.emp-row[data-id]');
    if (firstDataRow) wrap.insertBefore(row, firstDataRow);
    else wrap.appendChild(row);
    row.querySelector('.emp-name').focus();
  });

  document.getElementById('btn-save-employees').addEventListener('click', saveEmployeesFromModal);

  // Nastavení a záloha
  document.getElementById('form-settings').addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings.objectName = document.getElementById('set-object').value.trim();
    state.settings.shiftHours = Number(document.getElementById('set-shift-hours').value) || 12;
    state.settings.nightHours = Number(document.getElementById('set-night-hours').value) || 8;
    state.settings.contractHoursPerDay = Number(document.getElementById('set-contract-hours').value) || 7.5;
    state.settings.targetStaffWeekdayDay = Number(document.getElementById('set-target-weekday-day').value) || 3;
    state.settings.targetStaffPerShift = Number(document.getElementById('set-target-staff').value) || 2;
    state.settings.excelHeader1 = document.getElementById('set-excel-h1').value.trim();
    state.settings.excelHeader2 = document.getElementById('set-excel-h2').value.trim();
    state.settings.excelHeader3 = document.getElementById('set-excel-h3').value.trim();
    state.settings.excelObjectName = document.getElementById('set-excel-obj').value.trim();
    state.settings.monthlyBilling = document.getElementById('set-monthly-billing').value.trim();
    saveState();
    renderAll();
    document.getElementById('modal-settings').close();
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const stamp = formatDateKey(new Date());
    downloadFile(`plan_sluzeb_zaloha_${stamp}.json`, JSON.stringify(state, null, 2), 'application/json');
  });

  document.getElementById('input-import-json').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed.months || !parsed.employees || !parsed.settings) {
          throw new Error('Neplatný formát zálohy.');
        }
        if (parsed.settings.targetStaffWeekdayDay === undefined) {
          parsed.settings.targetStaffWeekdayDay = 3;
        }
        state = parsed;
        saveState();
        renderAll();
        document.getElementById('modal-settings').close();
      } catch (err) {
        alert('Soubor se nepodařilo načíst: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  document.getElementById('btn-reset-demo').addEventListener('click', () => {
    if (!confirm('Opravdu chceš smazat všechna uložená data v prohlížeči a obnovit výchozí ukázku?')) return;
    state = createDemoState();
    saveState();
    renderAll();
    document.getElementById('modal-settings').close();
  });

  // Zavírání všech dialogů
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dialog = btn.closest('dialog');
      if (dialog) dialog.close();
    });
  });

  // Firebase sdílená synchronizace (Google přihlášení + Firestore)
  const btnSignIn = document.getElementById('btn-cloud-signin');
  const btnSignOut = document.getElementById('btn-cloud-signout');
  const userChip = document.getElementById('cloud-user-chip');
  const userEmailEl = document.getElementById('cloud-user-email');

  if (typeof CloudSync !== 'undefined') {
    if (btnSignIn) btnSignIn.addEventListener('click', () => CloudSync.signIn());
    if (btnSignOut) btnSignOut.addEventListener('click', () => CloudSync.signOut());

    CloudSync.init({
      getState: () => state,
      onRemoteState: (remoteState) => {
        if (remoteState.settings && remoteState.settings.targetStaffWeekdayDay === undefined) {
          remoteState.settings.targetStaffWeekdayDay = 3;
        }
        // Zachovat aktuálně prohlížený měsíc, pokud v cloudu existuje
        const prevActive = state && state.activeMonthKey;
        if (prevActive && remoteState.months && remoteState.months[prevActive]) {
          remoteState.activeMonthKey = prevActive;
        }
        state = remoteState;
        saveState(state, false, true);

        // Nerušit uživatele, pokud právě píše do inline editoru buňky
        const activeEl = document.activeElement;
        const isInlineEditing = activeEl && activeEl.matches('input.shift-inline-input, input.stat-inline-input, input.note-inline-input, input.note-head-input');
        if (!isInlineEditing) {
          renderAll();
        }
      },
      onStatusChange: ({ kind, text, email, signedIn }) => {
        const badge = document.getElementById('save-status');
        if (badge) {
          clearTimeout(saveTimer);
          badge.classList.remove('status-busy', 'status-warn');
          if (kind === 'connecting' || kind === 'saving') badge.classList.add('status-busy');
          else if (kind === 'denied' || kind === 'error') badge.classList.add('status-warn');
          badge.textContent = text;
          badge.title = text;
        }
        if (btnSignIn && userChip && userEmailEl) {
          btnSignIn.hidden = signedIn;
          userChip.hidden = !signedIn;
          if (signedIn) {
            userEmailEl.textContent = email || 'Přihlášen';
            userEmailEl.title = email || '';
          }
        }
      }
    });
  }

  checkForAppUpdate();
}

/**
 * Zkontroluje version.json bez mezipaměti – pokud je na GitHub Pages novější verze,
 * automaticky jednou obnoví stránku s čerstvými soubory (bez nutnosti Ctrl+Shift+R).
 */
function checkForAppUpdate() {
  if (typeof window === 'undefined' || !window.fetch || location.protocol === 'file:') return;

  // Vyčistit dočasný cache-busting parametr z URL, aby adresa zůstala čistá
  try {
    const url = new URL(location.href);
    if (url.searchParams.has('_v')) {
      url.searchParams.delete('_v');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch (_) {}

  const currentVer = window.__APP_VERSION__;
  if (!currentVer || currentVer === 'dev') return;

  fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const remoteVer = data && data.version;
      if (!remoteVer || remoteVer === currentVer) return;
      if (sessionStorage.getItem('smenyprace_reloaded_ver') === remoteVer) return;
      sessionStorage.setItem('smenyprace_reloaded_ver', remoteVer);
      const nextUrl = new URL(location.href);
      nextUrl.searchParams.set('_v', remoteVer);
      location.replace(nextUrl.toString());
    })
    .catch(() => {});
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initApp);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    calculateMonthStats,
    inferNextMonthShifts,
    shortenName,
    createDemoState,
    parseStatInput,
    parseCellHours,
    normalizeShiftOrHoursInput
  };
}
