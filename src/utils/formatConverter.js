'use strict';

/**
 * formatConverter.js
 * ──────────────────
 * Central format-conversion module for TestDataGen AI.
 *
 * Supported output formats
 * ────────────────────────
 *  json     – JSON text (pretty-printed)
 *  csv      – Comma-Separated Values (RFC 4180)
 *  tsv      – Tab-Separated Values
 *  sql      – SQL INSERT statements (pass-through if already a string)
 *  xml      – Simple XML document
 *  excel    – Excel .xlsx binary buffer (via exceljs)
 *  parquet  – Apache Parquet binary buffer (via parquetjs-lite)
 *  avro     – Apache Avro binary buffer (via avsc)
 *
 * Every `toXxx(data)` function accepts:
 *   • an array of plain objects   – the normal generated-data shape
 *   • a single plain object       – wrapped into a 1-element array
 *   • a string                    – returned as-is (sql pass-through)
 *
 * Async functions return a Buffer; sync functions return a string.
 */

const avsc   = require('avsc');
const parquet = require('parquetjs-lite');
const ExcelJS = require('exceljs');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');

// ── helpers ───────────────────────────────────────────────────────────────────

/**
 * Normalise input into a flat array of plain objects.
 * Nested objects / arrays within a row are serialised to JSON strings so
 * columnar formats (CSV, Parquet, Avro …) can represent them.
 */
function flattenRows(data) {
  const rows = Array.isArray(data) ? data : (typeof data === 'object' && data !== null ? [data] : []);
  return rows.map(row => {
    const flat = {};
    for (const [k, v] of Object.entries(row)) {
      flat[k] = (v !== null && typeof v === 'object') ? JSON.stringify(v) : v;
    }
    return flat;
  });
}

/** Return the union of all keys across all rows (handles sparse rows). */
function allHeaders(rows) {
  const seen = new Set();
  for (const row of rows) Object.keys(row).forEach(k => seen.add(k));
  return [...seen];
}

/** Escape a single CSV/TSV cell value. */
function escapeDelimited(value, delimiter) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  const needsQuote = str.includes(delimiter) || str.includes('"') || str.includes('\n') || str.includes('\r');
  return needsQuote ? `"${str.replace(/"/g, '""')}"` : str;
}

// ── Sync converters ───────────────────────────────────────────────────────────

/** JSON – pretty-printed UTF-8 string. */
function toJSON(data) {
  return JSON.stringify(data, null, 2);
}

/** CSV – RFC 4180 with header row. Prefixed with UTF-8 BOM so Excel auto-detects encoding. */
function toCSV(data) {
  const rows = flattenRows(data);
  if (rows.length === 0) return '\uFEFF';
  const headers = allHeaders(rows);
  const lines = [headers.map(h => escapeDelimited(h, ',')).join(',')];
  for (const row of rows) {
    lines.push(headers.map(h => escapeDelimited(row[h], ',')).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

/** TSV – Tab-Separated Values with header row. Prefixed with UTF-8 BOM so Excel auto-detects encoding. */
function toTSV(data) {
  const rows = flattenRows(data);
  if (rows.length === 0) return '\uFEFF';
  const headers = allHeaders(rows);
  const lines = [headers.map(h => escapeDelimited(h, '\t')).join('\t')];
  for (const row of rows) {
    lines.push(headers.map(h => escapeDelimited(row[h], '\t')).join('\t'));
  }
  return '\uFEFF' + lines.join('\r\n');
}

/** SQL – pass-through string or fallback JSON serialisation. */
function toSQL(data) {
  return typeof data === 'string' ? data : JSON.stringify(data, null, 2);
}

/** XML – simple <records><record>…</record></records> document. */
function toXML(data) {
  const rows = Array.isArray(data) ? data : [data];

  function escapeXML(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function toTag(key, value) {
    const safeKey = String(key).replace(/[^a-zA-Z0-9_\-:.]/g, '_');
    if (typeof value === 'object' && value !== null) {
      const inner = Object.entries(value).map(([k, v]) => toTag(k, v)).join('');
      return `<${safeKey}>${inner}</${safeKey}>`;
    }
    return `<${safeKey}>${escapeXML(value)}</${safeKey}>`;
  }

  const records = rows.map(r => `  ${toTag('record', r)}`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<records>\n${records}\n</records>`;
}

// ── Async converters ──────────────────────────────────────────────────────────

/**
 * Excel – returns a Buffer containing a valid .xlsx workbook.
 * Each top-level key of the generated data becomes a separate sheet.
 * If data is a plain array/object it is written as a single "Data" sheet.
 */
async function toExcel(data) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'TestDataGen AI';
  workbook.created = new Date();

  // Build a map of sheetName → rows
  const sheets = {};
  if (Array.isArray(data)) {
    sheets['Data'] = data;
  } else if (typeof data === 'object' && data !== null) {
    // If top-level values are arrays, use them as sheets
    const hasArrayValues = Object.values(data).some(v => Array.isArray(v));
    if (hasArrayValues) {
      for (const [k, v] of Object.entries(data)) {
        sheets[k.slice(0, 31)] = Array.isArray(v) ? v : [v];  // Excel sheet name max 31 chars
      }
    } else {
      sheets['Data'] = [data];
    }
  } else {
    sheets['Data'] = [];
  }

  for (const [sheetName, rows] of Object.entries(sheets)) {
    const flatRows = flattenRows(rows);
    const sheet = workbook.addWorksheet(sheetName);

    if (flatRows.length > 0) {
      const headers = allHeaders(flatRows);
      // Header row – bold
      sheet.addRow(headers);
      sheet.getRow(1).font = { bold: true };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
      // Data rows
      for (const row of flatRows) {
        sheet.addRow(headers.map(h => (row[h] !== null && row[h] !== undefined) ? row[h] : ''));
      }
      // Auto-fit columns (approximate)
      headers.forEach((h, i) => {
        const maxLen = Math.max(h.length, ...flatRows.map(r => String(r[h] ?? '').length));
        sheet.getColumn(i + 1).width = Math.min(Math.max(maxLen + 2, 10), 50);
      });
    }
  }

  return workbook.xlsx.writeBuffer();
}

/**
 * Parquet – returns a Buffer containing a valid Parquet file.
 * Uses parquetjs-lite which writes to a temp file then reads it back.
 *
 * Field type mapping:
 *   boolean  → BOOLEAN
 *   number   → DOUBLE
 *   string   → UTF8  (also null/undefined → empty string)
 */
async function toParquet(data) {
  const rows = flattenRows(data);
  if (rows.length === 0) {
    // Return a minimal valid buffer for empty data
    return Buffer.alloc(0);
  }

  const headers = allHeaders(rows);

  // Infer Parquet schema from first non-null value for each column
  const schemaFields = {};
  for (const h of headers) {
    let type = 'UTF8';
    for (const row of rows) {
      const v = row[h];
      if (v === null || v === undefined) continue;
      if (typeof v === 'boolean') { type = 'BOOLEAN'; break; }
      if (typeof v === 'number')  { type = 'DOUBLE';  break; }
      break; // default UTF8
    }
    schemaFields[h] = { type };
  }

  const schema = new parquet.ParquetSchema(schemaFields);
  const tmpFile = path.join(os.tmpdir(), `testdatagen_${Date.now()}_${Math.random().toString(36).slice(2)}.parquet`);

  const writer = await parquet.ParquetWriter.openFile(schema, tmpFile);
  for (const row of rows) {
    const record = {};
    for (const h of headers) {
      const v = row[h];
      if (schemaFields[h].type === 'BOOLEAN') record[h] = Boolean(v);
      else if (schemaFields[h].type === 'DOUBLE') record[h] = Number(v) || 0;
      else record[h] = (v === null || v === undefined) ? '' : String(v);
    }
    await writer.appendRow(record);
  }
  await writer.close();

  const buf = fs.readFileSync(tmpFile);
  fs.unlinkSync(tmpFile);
  return buf;
}

/**
 * Avro – returns a Promise<Buffer> containing a valid Avro OCF (Object Container File).
 * Uses avsc BlockEncoder (async writable stream) – must be awaited.
 *
 * Field type mapping:
 *   boolean  → ["null","boolean"]
 *   number   → ["null","double"]
 *   string   → ["null","string"]  (union allows null values)
 */
function toAvro(data) {
  const rows = flattenRows(data);
  if (rows.length === 0) {
    return Promise.resolve(Buffer.alloc(0));
  }

  const headers = allHeaders(rows);

  // Infer Avro field types (nullable unions)
  const fields = headers.map(h => {
    let type = ['null', 'string'];
    for (const row of rows) {
      const v = row[h];
      if (v === null || v === undefined) continue;
      if (typeof v === 'boolean') { type = ['null', 'boolean']; break; }
      if (typeof v === 'number')  { type = ['null', 'double'];  break; }
      break;
    }
    return { name: h.replace(/[^a-zA-Z0-9_]/g, '_'), type, default: null };
  });

  const avroSchema = avsc.Type.forSchema({
    type: 'record',
    name: 'TestDataRecord',
    namespace: 'ai.testdatagen',
    fields,
  });

  return new Promise((resolve, reject) => {
    const buffers = [];
    const encoder = new avsc.streams.BlockEncoder(avroSchema);
    encoder.on('data',   chunk => buffers.push(chunk));
    encoder.on('error',  reject);
    encoder.on('finish', () => resolve(Buffer.concat(buffers)));

    for (const row of rows) {
      const record = {};
      fields.forEach((f, i) => {
        const orig = headers[i];
        const v = row[orig];
        if (f.type[1] === 'boolean') record[f.name] = v != null ? Boolean(v) : null;
        else if (f.type[1] === 'double') record[f.name] = v != null ? Number(v) : null;
        else record[f.name] = v != null ? String(v) : null;
      });
      encoder.write(record);
    }
    encoder.end();
  });
}

// ── Content-type & extension metadata ────────────────────────────────────────

const FORMAT_METADATA = {
  json:    { ext: '.json',    mimeType: 'application/json',               binary: false,  description: 'JSON (JavaScript Object Notation)'       },
  csv:     { ext: '.csv',     mimeType: 'text/csv',                       binary: false,  description: 'CSV (Comma-Separated Values)'             },
  tsv:     { ext: '.tsv',     mimeType: 'text/tab-separated-values',      binary: false,  description: 'TSV (Tab-Separated Values)'               },
  sql:     { ext: '.sql',     mimeType: 'application/sql',                binary: false,  description: 'SQL INSERT statements'                    },
  xml:     { ext: '.xml',     mimeType: 'application/xml',                binary: false,  description: 'XML document'                             },
  excel:   { ext: '.xlsx',    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', binary: true, description: 'Excel Workbook (.xlsx)' },
  parquet: { ext: '.parquet', mimeType: 'application/vnd.apache.parquet', binary: true,  description: 'Apache Parquet columnar format'            },
  avro:    { ext: '.avro',    mimeType: 'application/vnd.apache.avro',    binary: true,  description: 'Apache Avro serialisation format'          },
};

/**
 * Convert data to the requested format.
 * Returns { content, binary } where content is a string or Buffer.
 *
 * @param {*}      data         – generated data (array, object, or string)
 * @param {string} format       – one of the supported format keys
 * @returns {Promise<{content: string|Buffer, binary: boolean, mimeType: string, ext: string}>}
 */
async function convert(data, format) {
  const meta = FORMAT_METADATA[format];
  if (!meta) throw new Error(`Unsupported output format: "${format}". Supported: ${Object.keys(FORMAT_METADATA).join(', ')}`);

  let content;
  switch (format) {
    case 'json':    content = toJSON(data);    break;
    case 'csv':     content = toCSV(data);     break;
    case 'tsv':     content = toTSV(data);     break;
    case 'sql':     content = toSQL(data);     break;
    case 'xml':     content = toXML(data);     break;
    case 'excel':   content = await toExcel(data);   break;
    case 'parquet': content = await toParquet(data); break;
    case 'avro':    content = await toAvro(data); break;
    default:        content = toJSON(data);
  }

  return { content, binary: meta.binary, mimeType: meta.mimeType, ext: meta.ext };
}

module.exports = {
  convert,
  toJSON,
  toCSV,
  toTSV,
  toSQL,
  toXML,
  toExcel,
  toParquet,
  toAvro,
  FORMAT_METADATA,
  SUPPORTED_FORMATS: Object.keys(FORMAT_METADATA),
};
