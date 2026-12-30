/**
 * Nativní generátor Excelu (.xlsx / OOXML) v čistém JavaScriptu – bez externích knihoven.
 * Vytváří platný ZIP archiv (metoda STORE) s plnou podporou české diakritiky (UTF-8),
 * přesnou hlavičkou ze vzoru (řádky 1–4), sloučenými buňkami, ohraničením a vzorci SUM.
 */

const DEFAULT_EXCEL_HEADER_1 = 'Hlídací a detektivní agentura VIDOCQ s.r.o.';
const DEFAULT_EXCEL_HEADER_2 = 'Hlídací a úklidová agentura s.r.o.';
const DEFAULT_EXCEL_HEADER_3 = 'VIDOCQ';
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

/**
 * Zabalí pole { name, data: Uint8Array } do standardního ZIP archivu (STORE).
 */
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
 * Sestaví styles.xml s přesnými okraji a fonty podle fotky vzoru:
 * - Řádek 1: tučné hlavičky firem (A1:E1 vlevo, F1:K1 na střed, L1:N1 na střed) se svislými silnými předěly a silnou spodní čarou
 * - Řádek 2: A2:B2 prázdné (vpravo silná), C2:D2 "objekt" tučně (vpravo silná), E2:G2 název objektu (vpravo silná),
 *            H2:J2 "měsíční fakturace v Kč" tučně (vpravo silná), K2:L2 částka (vpravo silná), M2:N2 prázdné
 * - Řádky 3–4: A3/A4, B3/B4, C3/C4, D3/D4, E3/E4, I3/I4 BEZ vodorovné dělící čáry uprostřed;
 *              F3:H3 ("hodiny") a J3:N3 ("dny") S vodorovnou čarou nad řádkem 4
 * - Datové řádky 5+: silná svislá čára vpravo u sloupce D a silná vodorovná čára pod sledovaným řádkem
 */
function buildStylesXml() {
  const b = (l, r, t, bt) =>
    `<border>` +
    `<left${l ? ` style="${l}"><color rgb="FF000000"/></left>` : '/>'}` +
    `<right${r ? ` style="${r}"><color rgb="FF000000"/></right>` : '/>'}` +
    `<top${t ? ` style="${t}"><color rgb="FF000000"/></top>` : '/>'}` +
    `<bottom${bt ? ` style="${bt}"><color rgb="FF000000"/></bottom>` : '/>'}` +
    `<diagonal/>` +
    `</border>`;

  const borders = [
    b('', '', '', ''),                           // 0: žádný
    b('', '', 'thin', 'medium'),                 // 1: řádek 1 vnitřní buňka
    b('', 'medium', 'thin', 'medium'),           // 2: řádek 1 pravý okraj bloku (E1, K1, N1)
    b('medium', '', 'thin', 'medium'),           // 3: řádek 1 levý okraj bloku (F1, L1)
    b('', '', 'medium', 'medium'),               // 4: řádek 2 vnitřní buňka
    b('', 'medium', 'medium', 'medium'),         // 5: řádek 2 pravý okraj bloku (B2, D2, G2, J2, L2, N2)
    b('medium', '', 'medium', 'medium'),         // 6: řádek 2 levý okraj bloku (C2, E2, H2, K2, M2)
    b('thin', 'thin', 'medium', ''),             // 7: řádek 3 bez spodní čáry (A3, B3, C3, E3, I3)
    b('thin', 'medium', 'medium', ''),           // 8: řádek 3 bez spodní čáry + silná vpravo (D3)
    b('thin', 'thin', 'medium', 'thin'),         // 9: řádek 3 se spodní čarou (F3:H3, J3:N3)
    b('thin', 'thin', '', 'medium'),             // 10: řádek 4 bez horní čáry (A4, B4, C4, E4, I4)
    b('thin', 'medium', '', 'medium'),           // 11: řádek 4 bez horní čáry + silná vpravo (D4)
    b('thin', 'thin', 'thin', 'medium'),         // 12: řádek 4 s horní čarou (F4:H4, J4:N4)
    b('thin', 'thin', 'thin', 'thin'),           // 13: běžná datová buňka
    b('thin', 'medium', 'thin', 'thin'),         // 14: datová buňka sloupec D (silná vpravo)
    b('thin', 'thin', 'thin', 'double'),         // 15: sledovaný řádek dole dvojitá/silná čára
    b('thin', 'medium', 'thin', 'double'),       // 16: sledovaný řádek sloupec D (vpravo silná + dole dvojitá)
    b('thin', 'thin', 'medium', 'medium'),       // 17: CELKEM řádek
    b('thin', 'medium', 'medium', 'medium')      // 18: CELKEM řádek sloupec D
  ];

  const xf = (fontId, fillId, borderId, hAlign, vAlign = 'center') =>
    `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">` +
    `<alignment horizontal="${hAlign}" vertical="${vAlign}"/>` +
    `</xf>`;

  const xfs = [
    xf(0, 0, 0, 'left'),            // 0: výchozí
    xf(1, 0, 1, 'left'),            // 1: Řádek 1 A1 (tučně vlevo)
    xf(1, 0, 2, 'left'),            // 2: Řádek 1 pravý okraj bloku vlevo (E1)
    xf(1, 0, 3, 'center'),          // 3: Řádek 1 levý okraj bloku na střed (F1, L1)
    xf(1, 0, 1, 'center'),          // 4: Řádek 1 střední buňka bloku na střed
    xf(1, 0, 2, 'center'),          // 5: Řádek 1 pravý okraj bloku na střed (K1, N1)
    xf(0, 0, 4, 'center'),          // 6: Řádek 2 vnitřní (regular)
    xf(0, 0, 5, 'center'),          // 7: Řádek 2 pravý okraj (regular)
    xf(0, 0, 6, 'center'),          // 8: Řádek 2 levý okraj (regular: E2, K2, M2)
    xf(1, 0, 5, 'center'),          // 9: Řádek 2 popisek tučně + pravý okraj (D2, J2)
    xf(1, 0, 6, 'center'),          // 10: Řádek 2 popisek tučně + levý okraj (H2)
    xf(1, 0, 4, 'center'),          // 11: Řádek 2 popisek tučně střední (I2)
    xf(0, 0, 7, 'center'),          // 12: Řádek 3 bez spodní čáry (A3, B3, C3, E3, I3)
    xf(0, 0, 8, 'center'),          // 13: Řádek 3 D3 (silná vpravo, bez spodní)
    xf(0, 0, 9, 'center'),          // 14: Řádek 3 skupinová hlavička (F3:H3, J3:N3)
    xf(0, 0, 10, 'center'),         // 15: Řádek 4 bez horní čáry (A4, B4, C4, E4, I4)
    xf(0, 0, 11, 'center'),         // 16: Řádek 4 D4 (silná vpravo, bez horní)
    xf(0, 0, 12, 'center'),         // 17: Řádek 4 podhlavička (F4:H4, J4:N4)
    xf(0, 0, 13, 'right'),          // 18: Data A (vpravo)
    xf(0, 0, 13, 'left'),           // 19: Data B (vlevo)
    xf(0, 0, 13, 'center'),         // 20: Data běžná na střed
    xf(1, 0, 13, 'center'),         // 21: Data tučně na střed (ČID/PID)
    xf(0, 0, 14, 'center'),         // 22: Data D (silná vpravo)
    xf(0, 0, 15, 'right'),          // 23: Sledovaný řádek A
    xf(0, 0, 15, 'left'),           // 24: Sledovaný řádek B
    xf(0, 0, 15, 'center'),         // 25: Sledovaný řádek na střed
    xf(1, 0, 15, 'center'),         // 26: Sledovaný řádek ČID/PID tučně
    xf(0, 0, 16, 'center'),         // 27: Sledovaný řádek D (silná vpravo + dole)
    xf(1, 2, 17, 'left'),           // 28: CELKEM B
    xf(1, 2, 17, 'center'),         // 29: CELKEM na střed
    xf(1, 2, 18, 'center')          // 30: CELKEM D
  ];

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>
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

/**
 * Vygeneruje bajty (.xlsx Uint8Array) s přesnou hlavičkou ze vzoru (řádky 1–4).
 */
function buildReportXlsxBytes(monthData, orderedEmployees, stats, settings) {
  const rowsXml = [];
  const merges = [
    'A1:E1',
    'F1:K1',
    'L1:N1',
    'E2:G2',
    'H2:J2',
    'K2:L2',
    'M2:N2',
    'F3:H3',
    'J3:N3'
  ];

  const cellXml = (colIdx, rowIdx, val, styleId, opts = {}) => {
    const ref = `${colLetter(colIdx)}${rowIdx}`;
    if (opts.formula) {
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
  const h3 = settings.excelHeader3 !== undefined && settings.excelHeader3 !== ''
    ? settings.excelHeader3
    : DEFAULT_EXCEL_HEADER_3;
  const excelObj = settings.excelObjectName !== undefined && settings.excelObjectName !== ''
    ? settings.excelObjectName
    : DEFAULT_EXCEL_OBJECT;
  const billing = (settings.monthlyBilling || '').trim();

  // Řádek 1: A1:E1 | F1:K1 | L1:N1 (přesně podle fotky)
  const r1Styles = {
    1: 1, 2: 1, 3: 1, 4: 1, 5: 2,
    6: 3, 7: 4, 8: 4, 9: 4, 10: 4, 11: 5,
    12: 3, 13: 4, 14: 5
  };
  const r1Texts = { 1: h1, 6: h2, 12: h3 };
  const r1 = [];
  for (let c = 1; c <= 14; c++) {
    r1.push(cellXml(c, 1, r1Texts[c] || '', r1Styles[c]));
  }
  rowsXml.push(makeRow(1, 20, r1));

  // Řádek 2: A2:B2 prázdné | C2 prázdné | D2 "objekt" | E2:G2 název objektu | H2:J2 "měsíční fakturace v Kč" | K2:L2 fakturace | M2:N2 prázdné
  const r2Styles = {
    1: 6, 2: 7,
    3: 8, 4: 9,
    5: 8, 6: 6, 7: 7,
    8: 10, 9: 11, 10: 9,
    11: 8, 12: 7,
    13: 8, 14: 7
  };
  const r2Texts = {
    4: 'objekt',
    5: excelObj,
    8: 'měsíční fakturace v Kč',
    11: billing
  };
  const r2 = [];
  for (let c = 1; c <= 14; c++) {
    r2.push(cellXml(c, 2, r2Texts[c] || '', r2Styles[c]));
  }
  rowsXml.push(makeRow(2, 19, r2));

  // Řádek 3: horní řádek hlavičky sloupců
  const r3Texts = {
    1: 'osobní', 2: 'jméno', 3: 'ČID', 4: 'poměr', 5: 'hodiny',
    6: 'hodiny', 10: 'dny'
  };
  const r3 = [];
  for (let c = 1; c <= 14; c++) {
    let st = 12;
    if (c === 4) st = 13;
    else if ((c >= 6 && c <= 8) || (c >= 10 && c <= 14)) st = 14;
    r3.push(cellXml(c, 3, r3Texts[c] || '', st));
  }
  rowsXml.push(makeRow(3, 17, r3));

  // Řádek 4: dolní řádek hlavičky sloupců
  const r4Texts = {
    1: 'číslo', 2: 'příjmení', 3: 'PID', 4: '', 5: 'celkem',
    6: 'noční', 7: 'SO+NE', 8: 'svátek', 9: 'prémie',
    10: 'dovolená', 11: 'PND', 12: '§', 13: 'NV', 14: 'A'
  };
  const r4 = [];
  for (let c = 1; c <= 14; c++) {
    let st = 15;
    if (c === 4) st = 16;
    else if ((c >= 6 && c <= 8) || (c >= 10 && c <= 14)) st = 17;
    r4.push(cellXml(c, 4, r4Texts[c] || '', st));
  }
  rowsXml.push(makeRow(4, 17, r4));

  // Řádky 5+: data zaměstnanců
  const firstDataRow = 5;
  const trackedCount = orderedEmployees.filter((e) => e.tracked).length;

  orderedEmployees.forEach((emp, idx) => {
    const rowNum = firstDataRow + idx;
    const st = stats.byEmployee[emp.id];
    const isLastTracked = emp.tracked && idx === trackedCount - 1;
    const cidPid = emp.duchodType !== undefined ? emp.duchodType : (emp.duchod ? 'ČID' : '');
    const pomer = emp.pomer || 'HPP';
    const premie = emp.premie || '';
    const codeNum = emp.code && /^\d+$/.test(String(emp.code).trim()) ? Number(emp.code) : (emp.code || '');

    const vals = [
      codeNum,
      emp.name || '',
      cidPid,
      pomer,
      st.hoursTotal,
      st.hoursNight,
      st.hoursWeekend,
      st.hoursHoliday,
      premie,
      st.vacationDays > 0 ? st.vacationDays : '',
      st.sickDays > 0 ? st.sickDays : '',
      '',
      '',
      ''
    ];

    const cells = [];
    for (let c = 1; c <= 14; c++) {
      let styleId = 20;
      if (isLastTracked) {
        if (c === 1) styleId = 23;
        else if (c === 2) styleId = 24;
        else if (c === 3 && cidPid) styleId = 26;
        else if (c === 4) styleId = 27;
        else styleId = 25;
      } else {
        if (c === 1) styleId = 18;
        else if (c === 2) styleId = 19;
        else if (c === 3 && cidPid) styleId = 21;
        else if (c === 4) styleId = 22;
        else styleId = 20;
      }
      cells.push(cellXml(c, rowNum, vals[c - 1], styleId));
    }
    rowsXml.push(makeRow(rowNum, 18, cells));
  });

  // 6 prázdných řádků pod zaměstnanci pro ruční doplnění (stejně jako na fotce)
  const extraBlankRows = 6;
  const lastEmployeeRow = firstDataRow + orderedEmployees.length - 1;
  const lastGridRow = lastEmployeeRow + extraBlankRows;

  for (let r = lastEmployeeRow + 1; r <= lastGridRow; r++) {
    const cells = [];
    for (let c = 1; c <= 14; c++) {
      cells.push(cellXml(c, r, '', c === 4 ? 22 : 20));
    }
    rowsXml.push(makeRow(r, 18, cells));
  }

  // Součtový řádek CELKEM s živými Excel vzorci SUM
  const totalRow = lastGridRow + 1;
  const sumCols = [5, 6, 7, 8, 10, 11, 12, 13, 14];
  const totalCells = [];
  for (let c = 1; c <= 14; c++) {
    if (c === 2) {
      totalCells.push(cellXml(c, totalRow, 'CELKEM', 28));
    } else if (sumCols.includes(c)) {
      const colL = colLetter(c);
      totalCells.push(cellXml(c, totalRow, '', c === 4 ? 30 : 29, {
        formula: `SUM(${colL}${firstDataRow}:${colL}${lastGridRow})`
      }));
    } else {
      totalCells.push(cellXml(c, totalRow, '', c === 4 ? 30 : 29));
    }
  }
  rowsXml.push(makeRow(totalRow, 20, totalCells));

  const colWidths = [11, 24, 7, 8, 9, 8.5, 8.5, 8.5, 8.5, 10, 7.5, 6, 6, 6];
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
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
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
    { name: 'xl/styles.xml', data: buildStylesXml() },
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
