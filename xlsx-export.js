/**
 * Nativní generátor Excelu (.xlsx / OOXML) v čistém JavaScriptu – bez externích knihoven.
 * Vytváří platný ZIP archiv (metoda STORE) přesně podle vzorové tabulky:
 * - Sloupce A–O (15 sloupců včetně sloupce O "pes")
 * - Řádek 1: A1:E1 "Hlídací a detektivní agentura VIDOCQ s.r.o." | F1:K1 "Hlídací a úklidová agentura s.r.o." | L1:O1 "VIDOCQ s.r.o."
 * - Řádek 2: D2 "objekt" | E2:G2 "ČSOB Pojišťovna" | H2:J2 "měsíční fakturace v Kč" | K2:L2 | M2:O2
 * - Řádky 3–4: přesná dvouřádková hlavička (A–O), dole dvojitá čára
 * - Řádky 5–25: 1. sledovaný řádek oddělený dvojitou čarou po jednom, ostatní řádky oddělené dvojitou čarou po dvou
 * - Řádek celkem (řádek 26 u <=21 lidí): "celkem" v A + živé vzorce SUM
 * - Řádek datum: "datum:" ve sloupci J + datum v K:L
 */

const DEFAULT_EXCEL_HEADER_1 = 'Hlídací a detektivní agentura VIDOCQ s.r.o.';
const DEFAULT_EXCEL_HEADER_2 = 'Hlídací a úklidová agentura s.r.o.';
const DEFAULT_EXCEL_HEADER_3 = 'VIDOCQ s.r.o.';
const DEFAULT_EXCEL_OBJECT = 'ČSOB Pojišťovna';

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  files.forEach((file) => {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.data === 'string' ? encoder.encode(file.data) : file.data;
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5821, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5821, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    centralParts.push(ch);
    offset += lh.length + dataBytes.length;
  });

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  localParts.forEach((p) => { out.set(p, pos); pos += p.length; });
  centralParts.forEach((p) => { out.set(p, pos); pos += p.length; });
  out.set(eocd, pos);
  return out;
}

function xmlEscape(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(colIdx) {
  let n = colIdx;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Dynamický registr stylů pro styles.xml – zajistí přesné kombinace písma, zarovnání a ohraničení
 * (včetně dvojitých vodorovných čar po 1 sledovaném řádku, po každé dvojici a nad řádkem celkem).
 */
function createStyleRegistry() {
  const borders = [];
  const borderIndex = new Map();
  const xfs = [];
  const xfIndex = new Map();

  function getBorderId(l, r, t, bt) {
    const key = `${l}|${r}|${t}|${bt}`;
    if (borderIndex.has(key)) return borderIndex.get(key);
    const id = borders.length;
    borders.push(
      `<border>` +
      `<left${l ? ` style="${l}"><color rgb="FF000000"/></left>` : '/>'}` +
      `<right${r ? ` style="${r}"><color rgb="FF000000"/></right>` : '/>'}` +
      `<top${t ? ` style="${t}"><color rgb="FF000000"/></top>` : '/>'}` +
      `<bottom${bt ? ` style="${bt}"><color rgb="FF000000"/></bottom>` : '/>'}` +
      `<diagonal/>` +
      `</border>`
    );
    borderIndex.set(key, id);
    return id;
  }

  function getStyleId({ fontId = 0, fillId = 0, l = '', r = '', t = '', bt = '', h = 'center', v = 'center' }) {
    const borderId = getBorderId(l, r, t, bt);
    const key = `${fontId}|${fillId}|${borderId}|${h}|${v}`;
    if (xfIndex.has(key)) return xfIndex.get(key);
    const id = xfs.length;
    xfs.push(
      `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">` +
      `<alignment horizontal="${h}" vertical="${v}"/>` +
      `</xf>`
    );
    xfIndex.set(key, id);
    return id;
  }

  // Výchozí styl 0
  getStyleId({ fontId: 0, fillId: 0, h: 'left' });

  function toXml() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><sz val="9"/><color rgb="FF000000"/><name val="Arial"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="${borders.length}">
    ${borders.join('\n    ')}
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${xfs.length}">
    ${xfs.join('\n    ')}
  </cellXfs>
</styleSheet>`;
  }

  return { getStyleId, toXml };
}

/**
 * Vygeneruje bajty (.xlsx Uint8Array) v přesné podobě ze vzorového obrázku (sloupce A–O).
 */
function buildReportXlsxBytes(monthData, orderedEmployees, stats, settings) {
  const TOTAL_COLS = 15; // A..O
  const reg = createStyleRegistry();
  const rowsXml = [];

  const merges = [
    'A1:E1',
    'F1:K1',
    'L1:O1',
    'E2:G2',
    'H2:J2',
    'K2:L2',
    'M2:O2',
    'F3:H3',
    'J3:O3'
  ];

  const cellXml = (colIdx, rowIdx, val, styleId, opts = {}) => {
    const ref = `${colLetter(colIdx)}${rowIdx}`;
    if (opts.formula) {
      if (typeof opts.cachedValue === 'number' && !Number.isNaN(opts.cachedValue)) {
        return `<c r="${ref}" s="${styleId}"><f>${xmlEscape(opts.formula)}</f><v>${opts.cachedValue}</v></c>`;
      }
      if (typeof opts.cachedValue === 'string') {
        return `<c r="${ref}" t="str" s="${styleId}"><f>${xmlEscape(opts.formula)}</f><v>${xmlEscape(opts.cachedValue)}</v></c>`;
      }
      return `<c r="${ref}" s="${styleId}"><f>${xmlEscape(opts.formula)}</f></c>`;
    }
    if (val === '' || val === null || val === undefined) {
      return `<c r="${ref}" s="${styleId}"/>`;
    }
    if (typeof val === 'number' && !Number.isNaN(val)) {
      return `<c r="${ref}" s="${styleId}"><v>${val}</v></c>`;
    }
    return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t>${xmlEscape(val)}</t></is></c>`;
  };

  const makeRow = (rowIdx, height, cells) =>
    `<row r="${rowIdx}" ht="${height}" customHeight="1">${cells.join('')}</row>`;

  const h1 = settings.excelHeader1 !== undefined && settings.excelHeader1 !== ''
    ? settings.excelHeader1
    : DEFAULT_EXCEL_HEADER_1;
  const h2 = settings.excelHeader2 !== undefined && settings.excelHeader2 !== ''
    ? settings.excelHeader2
    : DEFAULT_EXCEL_HEADER_2;
  const h3 = settings.excelHeader3 !== undefined && settings.excelHeader3 !== '' && settings.excelHeader3 !== 'VIDOCQ'
    ? settings.excelHeader3
    : DEFAULT_EXCEL_HEADER_3;
  const excelObj = settings.excelObjectName !== undefined && settings.excelObjectName !== ''
    ? settings.excelObjectName
    : DEFAULT_EXCEL_OBJECT;
  const billing = (settings.monthlyBilling || '').trim();

  // --- ŘÁDEK 1: A1:E1 | F1:K1 | L1:O1 ---
  const r1Texts = { 1: h1, 6: h2, 12: h3 };
  const r1 = [];
  for (let c = 1; c <= TOTAL_COLS; c++) {
    const l = (c === 1 || c === 6 || c === 12) ? 'medium' : '';
    const r = (c === 5 || c === 11 || c === 15) ? 'medium' : '';
    const h = c <= 5 ? 'left' : 'center';
    const st = reg.getStyleId({ fontId: 1, l, r, t: 'medium', bt: 'medium', h });
    r1.push(cellXml(c, 1, r1Texts[c] || '', st));
  }
  rowsXml.push(makeRow(1, 20, r1));

  // --- ŘÁDEK 2: A2:B2 | C2:D2 ("objekt") | E2:G2 ("ČSOB Pojišťovna") | H2:J2 ("měsíční fakturace v Kč") | K2:L2 | M2:O2 ---
  const r2Texts = {
    4: 'objekt',
    5: excelObj,
    8: 'měsíční fakturace v Kč',
    11: billing
  };
  const r2 = [];
  for (let c = 1; c <= TOTAL_COLS; c++) {
    const l = (c === 1 || c === 3 || c === 5 || c === 8 || c === 11 || c === 13) ? 'medium' : '';
    const r = (c === 2 || c === 4 || c === 7 || c === 10 || c === 12 || c === 15) ? 'medium' : '';
    const isBold = c === 4 || (c >= 8 && c <= 10);
    const st = reg.getStyleId({ fontId: isBold ? 1 : 0, l, r, t: 'medium', bt: 'medium', h: 'center' });
    r2.push(cellXml(c, 2, r2Texts[c] || '', st));
  }
  rowsXml.push(makeRow(2, 19, r2));

  // --- ŘÁDEK 3: horní řádek hlavičky sloupců ---
  const r3Texts = {
    1: 'osobní', 2: 'jméno', 3: 'ČID', 4: 'poměr', 5: 'hodiny',
    6: 'hodiny', 10: 'dny'
  };
  const r3 = [];
  for (let c = 1; c <= TOTAL_COLS; c++) {
    const isGrouped = (c >= 6 && c <= 8) || (c >= 10 && c <= 15);
    const l = c === 1 ? 'medium' : (c === 5 ? 'medium' : 'thin');
    const r = (c === 4 || c === 15) ? 'medium' : 'thin';
    const bt = isGrouped ? 'thin' : '';
    const st = reg.getStyleId({ fontId: 2, l, r, t: 'medium', bt, h: 'center' });
    r3.push(cellXml(c, 3, r3Texts[c] || '', st));
  }
  rowsXml.push(makeRow(3, 16, r3));

  // --- ŘÁDEK 4: dolní řádek hlavičky sloupců (dole dvojitá čára) ---
  const r4Texts = {
    1: 'číslo', 2: 'příjmení', 3: 'PID', 4: '', 5: 'celkem',
    6: 'noční', 7: 'SO+NE', 8: 'svátek', 9: 'prémie',
    10: 'dovolená', 11: 'PND', 12: '§', 13: 'NV', 14: 'A', 15: 'pes'
  };
  const r4 = [];
  for (let c = 1; c <= TOTAL_COLS; c++) {
    const isGrouped = (c >= 6 && c <= 8) || (c >= 10 && c <= 15);
    const l = c === 1 ? 'medium' : (c === 5 ? 'medium' : 'thin');
    const r = (c === 4 || c === 15) ? 'medium' : 'thin';
    const t = isGrouped ? 'thin' : '';
    const st = reg.getStyleId({ fontId: 2, l, r, t, bt: 'double', h: 'center' });
    r4.push(cellXml(c, 4, r4Texts[c] || '', st));
  }
  rowsXml.push(makeRow(4, 16, r4));

  // --- ŘÁDKY 5+: data zaměstnanců + prázdné řádky do min. řádku 25 (jako na fotce) ---
  const firstDataRow = 5;
  const totalDataSlots = Math.max(21, orderedEmployees.length + 2); // 5..25 = 21 řádků
  const lastGridRow = firstDataRow + totalDataSlots - 1;
  const trackedCount = orderedEmployees.filter((e) => e.tracked).length;

  for (let slot = 0; slot < totalDataSlots; slot++) {
    const rowNum = firstDataRow + slot;
    const emp = orderedEmployees[slot] || null;

    // Kdy má řádek dole dvojitou čáru:
    // 1. Po posledním sledovaném zaměstnanci (nahoře po jednom)
    // 2. Po každé dvojici ostatních zaměstnanců (po dvou)
    // 3. Na posledním řádku tabulky těsně nad řádkem "celkem"
    let hasDoubleBottom = false;
    if (rowNum === lastGridRow) {
      hasDoubleBottom = true;
    } else if (emp && emp.tracked) {
      if (slot === trackedCount - 1) hasDoubleBottom = true;
    } else {
      const regIdx = slot - trackedCount;
      // Dvojitá čára po každé dvojici u obsazených dvojic (včetně neúplné poslední dvojice končící prázdným řádkem)
      const regularEmpCount = orderedEmployees.length - trackedCount;
      const lastPairEndIdx = regularEmpCount > 0 ? Math.ceil(regularEmpCount / 2) * 2 - 1 : -1;
      if (regIdx >= 0 && regIdx <= lastPairEndIdx && regIdx % 2 === 1) {
        hasDoubleBottom = true;
      }
    }

    const bt = hasDoubleBottom ? 'double' : 'thin';
    const cells = [];

    if (emp) {
      const st = stats.byEmployee[emp.id];
      const cidPid = emp.duchodType !== undefined ? emp.duchodType : (emp.duchod ? 'ČID' : '');
      const pomer = emp.pomer || 'HPP';
      const premie = (emp.premie || '').toUpperCase();
      const codeNum = emp.code && /^\d+$/.test(String(emp.code).trim()) ? Number(emp.code) : (emp.code || '');

      const vals = [
        codeNum,                                    // A: osobní číslo
        emp.name || '',                             // B: jméno příjmení
        cidPid,                                     // C: ČID / PID
        pomer,                                      // D: poměr
        st.hoursTotal,                              // E: hodiny celkem
        st.hoursNight,                              // F: hodiny noční
        st.hoursWeekend,                            // G: hodiny SO+NE
        st.hoursHoliday,                            // H: hodiny svátek
        premie,                                     // I: prémie (např. VS)
        st.vacationDays > 0 ? st.vacationDays : '', // J: dovolená
        st.sickDays > 0 ? st.sickDays : '',         // K: PND
        '',                                         // L: §
        '',                                         // M: NV
        '',                                         // N: A
        ''                                          // O: pes
      ];

      const isRowBold = Boolean(String(cidPid || '').trim());
      for (let c = 1; c <= TOTAL_COLS; c++) {
        const l = c === 1 ? 'medium' : (c === 5 ? 'medium' : 'thin');
        const r = (c === 4 || c === 15) ? 'medium' : 'thin';
        const h = c === 1 ? 'right' : (c === 2 ? 'left' : 'center');
        const styleId = reg.getStyleId({ fontId: isRowBold ? 1 : 0, l, r, t: 'thin', bt, h });
        cells.push(cellXml(c, rowNum, vals[c - 1], styleId));
      }
    } else {
      for (let c = 1; c <= TOTAL_COLS; c++) {
        const l = c === 1 ? 'medium' : (c === 5 ? 'medium' : 'thin');
        const r = (c === 4 || c === 15) ? 'medium' : 'thin';
        const styleId = reg.getStyleId({ fontId: 0, l, r, t: 'thin', bt, h: 'center' });
        cells.push(cellXml(c, rowNum, '', styleId));
      }
    }

    rowsXml.push(makeRow(rowNum, 18, cells));
  }

  // --- ŘÁDEK CELKEM (řádek 26 u <=21 lidí) – živý vzorec SUM + předpočítaná hodnota pro okamžité zobrazení ---
  const totalRow = lastGridRow + 1;
  const cachedSums = {
    5: stats.totals.hoursTotal,
    6: stats.totals.hoursNight,
    7: stats.totals.hoursWeekend,
    8: stats.totals.hoursHoliday,
    10: stats.totals.vacationDays,
    11: stats.totals.sickDays,
    12: 0,
    13: 0,
    14: 0,
    15: 0
  };
  const alwaysSumCols = [5, 6, 7, 8];
  const optionalSumCols = [10, 11, 12, 13, 14, 15];
  const totalCells = [];

  for (let c = 1; c <= TOTAL_COLS; c++) {
    const l = c === 1 ? 'medium' : (c === 5 ? 'medium' : 'thin');
    const r = (c === 4 || c === 15) ? 'medium' : 'thin';
    const h = c === 1 ? 'left' : 'center';
    const styleId = reg.getStyleId({ fontId: 1, l, r, t: 'double', bt: 'medium', h });

    if (c === 1) {
      totalCells.push(cellXml(c, totalRow, 'celkem', styleId));
    } else if (alwaysSumCols.includes(c)) {
      const colL = colLetter(c);
      totalCells.push(cellXml(c, totalRow, '', styleId, {
        formula: `SUM(${colL}${firstDataRow}:${colL}${lastGridRow})`,
        cachedValue: cachedSums[c]
      }));
    } else if (optionalSumCols.includes(c)) {
      const colL = colLetter(c);
      const val = cachedSums[c];
      totalCells.push(cellXml(c, totalRow, '', styleId, {
        formula: `IF(SUM(${colL}${firstDataRow}:${colL}${lastGridRow})>0,SUM(${colL}${firstDataRow}:${colL}${lastGridRow}),"")`,
        cachedValue: val > 0 ? val : ''
      }));
    } else {
      totalCells.push(cellXml(c, totalRow, '', styleId));
    }
  }
  rowsXml.push(makeRow(totalRow, 19, totalCells));

  // --- ŘÁDEK DATUM (řádek 27: pouze "datum:" ve sloupci J bez konkrétního data) ---
  const dateRow = totalRow + 1;
  const dateLabelStyle = reg.getStyleId({ fontId: 0, h: 'center' });
  rowsXml.push(makeRow(dateRow, 18, [
    cellXml(10, dateRow, 'datum:', dateLabelStyle)
  ]));

  const colWidths = [11, 24, 7, 7.5, 8.5, 8, 8, 8, 8, 9.5, 7, 5.5, 5.5, 5.5, 6.5];
  const colsXml = colWidths.map((w, i) =>
    `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`
  ).join('');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colsXml}</cols>
  <sheetData>
    ${rowsXml.join('\n    ')}
  </sheetData>
  <mergeCells count="${merges.length}">
    ${merges.map((m) => `<mergeCell ref="${m}"/>`).join('\n    ')}
  </mergeCells>
  <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.3" footer="0.3"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/>
</worksheet>`;

  const sheetName = stats.cal.label.slice(0, 31);

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
  <calcPr fullCalcOnLoad="1"/>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: 'xl/workbook.xml', data: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
    { name: 'xl/styles.xml', data: reg.toXml() },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml }
  ]);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildReportXlsxBytes,
    buildZip,
    colLetter,
    DEFAULT_EXCEL_HEADER_1,
    DEFAULT_EXCEL_HEADER_2,
    DEFAULT_EXCEL_HEADER_3,
    DEFAULT_EXCEL_OBJECT
  };
}
