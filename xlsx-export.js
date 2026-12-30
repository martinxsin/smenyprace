/**
 * Nativní generátor Excelu (.xlsx / OOXML) v čistém JavaScriptu – bez externích knihoven.
 * Vytváří platný ZIP archiv (metoda STORE) s plnou podporou české diakritiky (UTF-8),
 * sloučených buněk, ohraničení, šířek sloupců, zarovnání a vzorců SUM.
 */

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

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true);         // version needed
    lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
    lv.setUint16(8, 0, true);          // method 0 = STORE
    lv.setUint16(10, 0, true);         // mod time
    lv.setUint16(12, 0x5821, true);    // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, dataBytes);

    // Central directory header (46 bytes + name)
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
 * Sestaví styles.xml podle přesné tabulky ze vzoru:
 * Indexy stylů (cellXfs):
 *  0: výchozí (Arial 10)
 *  1: Řádek 1 hlavička firmy vlevo (tučně, dole střední čára, vpravo střední čára)
 *  2: Řádek 1 hlavička firmy uprostřed (tučně, na střed, dole střední čára, vpravo střední čára)
 *  3: Řádek 2 popisek ("objekt", "měsíční fakturace v Kč") – tučně, na střed, tenký rámeček + dole střední
 *  4: Řádek 2 hodnota (název objektu / měsíc / fakturace) – na střed, tenký rámeček + dole střední
 *  5: Hlavička řádek 3 (na střed, tenké vlevo/vpravo/nahoře)
 *  6: Hlavička řádek 4 (na střed, tenké vlevo/vpravo, dole střední)
 *  7: Hlavička řádek 3 se silnou čarou vpravo (D3, H3, I3, N3)
 *  8: Hlavička řádek 4 se silnou čarou vpravo a dole (D4, H4, I4, N4)
 *  9: Datová buňka na střed (tenký rámeček)
 * 10: Datová buňka vlevo – jméno (tenký rámeček)
 * 11: Datová buňka vpravo – osobní číslo (tenký rámeček)
 * 12: Datová buňka tučně na střed – ČID/PID (tenký rámeček)
 * 13: Datová buňka na střed se silnou čarou vpravo (D, H, I, N)
 * 14: Datová buňka se silnou čarou dole (oddělení 1. sledovaného řádku) – vpravo zarovnaná (A)
 * 15: Datová buňka se silnou čarou dole – vlevo zarovnaná (B)
 * 16: Datová buňka se silnou čarou dole – na střed (C, E, F, G, J..M)
 * 17: Datová buňka se silnou čarou dole + vpravo (D, H, I, N)
 * 18: Součtový řádek CELKEM vlevo (tučně, šedé pozadí, nahoře/dole střední)
 * 19: Součtový řádek CELKEM na střed (tučně, šedé pozadí, nahoře/dole střední)
 * 20: Součtový řádek CELKEM na střed + vpravo střední (D, H, I, N)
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
    b('', '', '', ''),                         // 0: žádný
    b('thin', 'medium', 'thin', 'medium'),     // 1: řádek 1 bloky
    b('thin', 'thin', 'thin', 'medium'),       // 2: řádek 2 a řádek 4 běžné
    b('thin', 'medium', 'thin', 'medium'),     // 3: řádek 2/4 se silným pravým okrajem
    b('thin', 'thin', 'medium', 'thin'),       // 4: řádek 3 běžné
    b('thin', 'medium', 'medium', 'thin'),     // 5: řádek 3 se silným pravým okrajem
    b('thin', 'thin', 'thin', 'thin'),         // 6: běžná datová buňka
    b('thin', 'medium', 'thin', 'thin'),       // 7: datová buňka se silným pravým okrajem
    b('thin', 'thin', 'thin', 'medium'),       // 8: oddělení sledovaného řádku dole
    b('thin', 'medium', 'thin', 'medium'),     // 9: oddělení sledovaného řádku dole + vpravo
    b('thin', 'thin', 'medium', 'medium'),     // 10: řádek CELKEM
    b('thin', 'medium', 'medium', 'medium')    // 11: řádek CELKEM + pravý okraj
  ];

  const xf = (fontId, fillId, borderId, hAlign, vAlign = 'center', wrap = false) =>
    `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">` +
    `<alignment horizontal="${hAlign}" vertical="${vAlign}"${wrap ? ' wrapText="1"' : ''}/>` +
    `</xf>`;

  const xfs = [
    xf(0, 0, 0, 'left'),           // 0
    xf(1, 0, 1, 'left'),           // 1: Row 1 left bold
    xf(1, 0, 1, 'center'),         // 2: Row 1 center bold
    xf(1, 0, 3, 'center'),         // 3: Row 2 label bold
    xf(0, 0, 3, 'center'),         // 4: Row 2 value
    xf(0, 0, 4, 'center'),         // 5: Row 3 header
    xf(0, 0, 2, 'center'),         // 6: Row 4 header
    xf(0, 0, 5, 'center'),         // 7: Row 3 header right-med
    xf(0, 0, 3, 'center'),         // 8: Row 4 header right-med
    xf(0, 0, 6, 'center'),         // 9: Data center
    xf(0, 0, 6, 'left'),           // 10: Data left (name)
    xf(0, 0, 6, 'right'),          // 11: Data right (code)
    xf(1, 0, 6, 'center'),         // 12: Data center bold (ČID/PID)
    xf(0, 0, 7, 'center'),         // 13: Data center right-med (D, H, I, N)
    xf(0, 0, 8, 'right'),          // 14: Tracked bottom-med right (A)
    xf(0, 0, 8, 'left'),           // 15: Tracked bottom-med left (B)
    xf(0, 0, 8, 'center'),         // 16: Tracked bottom-med center
    xf(0, 0, 9, 'center'),         // 17: Tracked bottom-med + right-med
    xf(1, 2, 10, 'left'),          // 18: Total left bold
    xf(1, 2, 10, 'center'),        // 19: Total center bold
    xf(1, 2, 11, 'center')         // 20: Total center bold right-med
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
 * Vygeneruje bajty (.xlsx Uint8Array) pro výstupní výkaz v přesném formátu z fotky.
 */
function buildReportXlsxBytes(monthData, orderedEmployees, stats, settings) {
  const rowsXml = [];
  const merges = [
    'A1:E1',
    'F1:M1',
    'A2:C2',
    'E2:G2',
    'H2:J2',
    'K2:N2',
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

  const h1 = (settings.excelHeader1 || '').trim();
  const h2 = (settings.excelHeader2 || '').trim();
  const h3 = (settings.excelHeader3 || '').trim();
  const billing = (settings.monthlyBilling || '').trim();
  const objectName = (settings.objectName || '').trim();
  const periodLabel = stats.cal.label;

  // Řádek 1: hlavička agentury / firmy (volitelné z Nastavení)
  const r1 = [];
  for (let c = 1; c <= 14; c++) {
    let val = '';
    let st = 2;
    if (c === 1) { val = h1; st = 1; }
    else if (c <= 5) { st = 1; }
    else if (c === 6) { val = h2; st = 2; }
    else if (c === 14) { val = h3; st = 2; }
    r1.push(cellXml(c, 1, val, st));
  }
  rowsXml.push(makeRow(1, 20, r1));

  // Řádek 2: objekt | název objektu | měsíční fakturace v Kč | hodnota
  const r2 = [];
  for (let c = 1; c <= 14; c++) {
    let val = '';
    let st = 4;
    if (c === 1) { val = periodLabel; st = 3; }
    else if (c <= 3) { st = 4; }
    else if (c === 4) { val = 'objekt'; st = 3; }
    else if (c === 5) { val = objectName; st = 4; }
    else if (c === 8) { val = 'měsíční fakturace v Kč'; st = 3; }
    else if (c >= 9 && c <= 10) { st = 3; }
    else if (c === 11) { val = billing; st = 4; }
    r2.push(cellXml(c, 2, val, st));
  }
  rowsXml.push(makeRow(2, 19, r2));

  // Řádek 3: horní řádek hlavičky sloupců
  const r3Texts = {
    1: 'osobní', 2: 'jméno', 3: 'ČID', 4: 'poměr', 5: 'hodiny',
    6: 'hodiny', 9: '', 10: 'dny'
  };
  const r3 = [];
  for (let c = 1; c <= 14; c++) {
    const rightMed = c === 4 || c === 8 || c === 9 || c === 14;
    r3.push(cellXml(c, 3, r3Texts[c] || '', rightMed ? 7 : 5));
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
    const rightMed = c === 4 || c === 8 || c === 9 || c === 14;
    r4.push(cellXml(c, 4, r4Texts[c] || '', rightMed ? 8 : 6));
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
      codeNum,                                // A: osobní číslo
      emp.name || '',                         // B: jméno příjmení
      cidPid,                                 // C: ČID / PID
      pomer,                                  // D: poměr
      st.hoursTotal,                          // E: hodiny celkem
      st.hoursNight,                          // F: hodiny noční
      st.hoursWeekend,                        // G: hodiny SO+NE
      st.hoursHoliday,                        // H: hodiny svátek
      premie,                                 // I: prémie
      st.vacationDays > 0 ? st.vacationDays : '', // J: dovolená (dny)
      st.sickDays > 0 ? st.sickDays : '',     // K: PND (nemoc dny)
      '',                                     // L: §
      '',                                     // M: NV
      ''                                      // N: A
    ];

    const cells = [];
    for (let c = 1; c <= 14; c++) {
      const rightMed = c === 4 || c === 8 || c === 9 || c === 14;
      let styleId = 9;
      if (isLastTracked) {
        if (c === 1) styleId = 14;
        else if (c === 2) styleId = 15;
        else if (rightMed) styleId = 17;
        else styleId = 16;
      } else {
        if (c === 1) styleId = 11;
        else if (c === 2) styleId = 10;
        else if (c === 3 && cidPid) styleId = 12;
        else if (rightMed) styleId = 13;
        else styleId = 9;
      }
      cells.push(cellXml(c, rowNum, vals[c - 1], styleId));
    }
    rowsXml.push(makeRow(rowNum, 18, cells));
  });

  // 4 prázdné řádky pod zaměstnanci pro případné ruční dopsání (jako na vzoru)
  const extraBlankRows = 4;
  const lastEmployeeRow = firstDataRow + orderedEmployees.length - 1;
  const lastGridRow = lastEmployeeRow + extraBlankRows;

  for (let r = lastEmployeeRow + 1; r <= lastGridRow; r++) {
    const cells = [];
    for (let c = 1; c <= 14; c++) {
      const rightMed = c === 4 || c === 8 || c === 9 || c === 14;
      cells.push(cellXml(c, r, '', rightMed ? 13 : 9));
    }
    rowsXml.push(makeRow(r, 18, cells));
  }

  // Součtový řádek CELKEM s živými Excel vzorci SUM
  const totalRow = lastGridRow + 1;
  const sumCols = [5, 6, 7, 8, 10, 11, 12, 13, 14];
  const totalCells = [];
  for (let c = 1; c <= 14; c++) {
    const rightMed = c === 4 || c === 8 || c === 9 || c === 14;
    if (c === 2) {
      totalCells.push(cellXml(c, totalRow, 'CELKEM', 18));
    } else if (sumCols.includes(c)) {
      const colL = colLetter(c);
      totalCells.push(cellXml(c, totalRow, '', rightMed ? 20 : 19, {
        formula: `SUM(${colL}${firstDataRow}:${colL}${lastGridRow})`
      }));
    } else {
      totalCells.push(cellXml(c, totalRow, '', rightMed ? 20 : 19));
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
  module.exports = { buildReportXlsxBytes, buildZip, colLetter };
}
