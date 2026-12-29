/**
 * Český kalendář – automatický výpočet dnů v týdnu, víkendů a státních svátků ČR
 * včetně pohyblivých velikonočních svátků (Velký pátek, Velikonoční pondělí).
 */

const CZECH_MONTHS = [
  'Leden', 'Únor', 'Březen', 'Duben', 'Květen', 'Červen',
  'Červenec', 'Srpen', 'Září', 'Říjen', 'Listopad', 'Prosinec'
];

const CZECH_DAYS_SHORT = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];

/**
 * Výpočet Velikonoční neděle pro libovolný rok (Meeus/Jones/Butcherův algoritmus).
 */
function getEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = březen, 4 = duben
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

function formatDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Vrátí mapu všech státních a ostatních svátků ČR pro daný rok: { 'YYYY-MM-DD': 'Název' }.
 */
function getCzechHolidays(year) {
  const pad = (n) => String(n).padStart(2, '0');
  const holidays = {
    [`${year}-01-01`]: 'Nový rok / Den obnovy samostatného českého státu',
    [`${year}-05-01`]: 'Svátek práce',
    [`${year}-05-08`]: 'Den vítězství',
    [`${year}-07-05`]: 'Den slovanských věrozvěstů Cyrila a Metoděje',
    [`${year}-07-06`]: 'Den upálení mistra Jana Husa',
    [`${year}-09-28`]: 'Den české státnosti',
    [`${year}-10-28`]: 'Den vzniku samostatného československého státu',
    [`${year}-11-17`]: 'Den boje za svobodu a demokracii',
    [`${year}-12-24`]: 'Štědrý den',
    [`${year}-12-25`]: '1. svátek vánoční',
    [`${year}-12-26`]: '2. svátek vánoční'
  };

  const easter = getEasterSunday(year);
  const goodFriday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() - 2);
  const easterMonday = new Date(easter.getFullYear(), easter.getMonth(), easter.getDate() + 1);

  holidays[formatDateKey(goodFriday)] = 'Velký pátek';
  holidays[formatDateKey(easterMonday)] = 'Velikonoční pondělí';

  return holidays;
}

/**
 * Vrátí typ dne ('', 'v', 's', 'vs') pro konkrétní datum, s podporou ručního přepisu.
 */
function computeDayInfo(year, monthIndex, day, holidaysMap, customOverrides) {
  const date = new Date(year, monthIndex, day);
  const key = formatDateKey(date);
  const dow = date.getDay(); // 0 = Ne, 6 = So
  let isWeekend = dow === 0 || dow === 6;
  const holidayName = holidaysMap[key] || '';
  let isHoliday = Boolean(holidayName);

  const override = customOverrides && customOverrides[day];
  if (override) {
    if (override === 'normal') { isWeekend = false; isHoliday = false; }
    else if (override === 'v') { isWeekend = true; isHoliday = false; }
    else if (override === 's') { isWeekend = false; isHoliday = true; }
    else if (override === 'vs') { isWeekend = true; isHoliday = true; }
  }

  let type = '';
  if (isWeekend && isHoliday) type = 'vs';
  else if (isWeekend) type = 'v';
  else if (isHoliday) type = 's';

  return {
    day,
    dateKey: key,
    dow,
    dowShort: CZECH_DAYS_SHORT[dow],
    isWeekend,
    isHoliday,
    holidayName: holidayName || (isHoliday ? 'Vlastní svátek' : ''),
    type,
    isOverridden: Boolean(override)
  };
}

/**
 * Sestaví kompletní kalendář pro měsíc (monthIndex: 0..11).
 * Zahrnuje i typ 1. dne následujícího měsíce pro přesný přechod noční směny přes půlnoc.
 */
function getMonthCalendar(year, monthIndex, customOverrides = {}) {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const holidays = getCzechHolidays(year);
  const days = [];

  let workdaysCount = 0; // Po–Pá (včetně svátků v týdnu, odpovídá C27 pro fond hodin)
  let weekendDaysCount = 0;
  let holidaysCount = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const info = computeDayInfo(year, monthIndex, d, holidays, customOverrides);
    days.push(info);
    if (info.isWeekend) weekendDaysCount++;
    else workdaysCount++;
    if (info.isHoliday) holidaysCount++;
  }

  // 1. den následujícího měsíce (pro přechod noční směny z posledního dne měsíce přes půlnoc)
  const nextMonthDate = new Date(year, monthIndex + 1, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextHolidays = nextYear === year ? holidays : getCzechHolidays(nextYear);
  const nextDayInfo = computeDayInfo(nextYear, nextMonthDate.getMonth(), 1, nextHolidays, null);

  return {
    year,
    monthIndex,
    monthKey: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
    label: `${CZECH_MONTHS[monthIndex]} ${year}`,
    daysInMonth,
    days,
    nextDayType: nextDayInfo.type,
    workdaysCount,
    weekendDaysCount,
    holidaysCount
  };
}

function getAdjacentMonth(year, monthIndex, delta) {
  const d = new Date(year, monthIndex + delta, 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth() };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CZECH_MONTHS,
    CZECH_DAYS_SHORT,
    getEasterSunday,
    getCzechHolidays,
    getMonthCalendar,
    getAdjacentMonth
  };
}
