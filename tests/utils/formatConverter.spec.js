'use strict';

const {
  toJSON,
  toCSV,
  toTSV,
  toSQL,
  toXML,
  toExcel,
  toParquet,
  toAvro,
  convert,
  FORMAT_METADATA,
  SUPPORTED_FORMATS,
} = require('../../src/utils/formatConverter');

// ── Test fixtures ─────────────────────────────────────────────────────────────

const SIMPLE_ROWS = [
  { id: 1, name: 'Alice',   email: 'alice@test.com', active: true,  score: 95.5 },
  { id: 2, name: 'Bob',     email: 'bob@test.com',   active: false, score: 72.0 },
  { id: 3, name: 'Charlie', email: null,              active: true,  score: 88.3 },
];

const SINGLE_OBJ = { id: 99, name: 'Solo', value: 42 };

const SPARSE_ROWS = [
  { id: 1, name: 'X' },
  { id: 2, city: 'London' },        // 'name' missing, extra 'city'
];

const NESTED_OBJ = [
  { id: 1, meta: { created: '2024-01-01', tags: ['a', 'b'] }, count: 3 },
];

const EMPTY = [];

// ── FORMAT_METADATA & SUPPORTED_FORMATS ───────────────────────────────────────

describe('FORMAT_METADATA & SUPPORTED_FORMATS', () => {
  const EXPECTED_FORMATS = ['json', 'csv', 'tsv', 'sql', 'xml', 'excel', 'parquet', 'avro'];

  test('SUPPORTED_FORMATS contains all 8 formats', () => {
    expect(SUPPORTED_FORMATS).toEqual(expect.arrayContaining(EXPECTED_FORMATS));
    expect(SUPPORTED_FORMATS).toHaveLength(EXPECTED_FORMATS.length);
  });

  test.each(EXPECTED_FORMATS)('%s has ext, mimeType, binary, description', (fmt) => {
    const meta = FORMAT_METADATA[fmt];
    expect(meta).toBeDefined();
    expect(typeof meta.ext).toBe('string');
    expect(meta.ext).toMatch(/^\./);
    expect(typeof meta.mimeType).toBe('string');
    expect(typeof meta.binary).toBe('boolean');
    expect(typeof meta.description).toBe('string');
  });

  test('binary formats are excel, parquet, avro', () => {
    expect(FORMAT_METADATA.excel.binary).toBe(true);
    expect(FORMAT_METADATA.parquet.binary).toBe(true);
    expect(FORMAT_METADATA.avro.binary).toBe(true);
  });

  test('text formats are json, csv, tsv, sql, xml', () => {
    ['json', 'csv', 'tsv', 'sql', 'xml'].forEach(f => {
      expect(FORMAT_METADATA[f].binary).toBe(false);
    });
  });
});

// ── toJSON ────────────────────────────────────────────────────────────────────

describe('toJSON', () => {
  test('returns valid JSON string for array', () => {
    const out = toJSON(SIMPLE_ROWS);
    expect(() => JSON.parse(out)).not.toThrow();
    const parsed = JSON.parse(out);
    expect(parsed).toHaveLength(3);
    expect(parsed[0].name).toBe('Alice');
  });

  test('is pretty-printed (indented)', () => {
    const out = toJSON([{ a: 1 }]);
    expect(out).toContain('\n');
    expect(out).toContain('  ');
  });

  test('handles null values', () => {
    const out = toJSON([{ x: null }]);
    expect(JSON.parse(out)[0].x).toBeNull();
  });

  test('handles empty array', () => {
    const out = toJSON(EMPTY);
    expect(JSON.parse(out)).toEqual([]);
  });
});

// ── toCSV ─────────────────────────────────────────────────────────────────────

describe('toCSV', () => {
  test('returns header row + data rows', () => {
    const out = toCSV(SIMPLE_ROWS);
    // Strip UTF-8 BOM (\uFEFF) before splitting so line assertions are BOM-agnostic
    const lines = out.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toBe('id,name,email,active,score');
    expect(lines).toHaveLength(4); // header + 3 rows
  });

  test('null values become empty cells', () => {
    const out = toCSV(SIMPLE_ROWS);
    const row3 = out.split('\r\n')[3];
    expect(row3).toContain(',,'); // email is null → empty cell between two commas
  });

  test('values containing commas are quoted', () => {
    const out = toCSV([{ name: 'Smith, John', city: 'NY' }]);
    expect(out).toContain('"Smith, John"');
  });

  test('values containing double-quotes are escaped', () => {
    const out = toCSV([{ desc: 'He said "hello"' }]);
    expect(out).toContain('"He said ""hello"""');
  });

  test('accepts a single object (not array)', () => {
    const out = toCSV(SINGLE_OBJ);
    const lines = out.split('\r\n');
    expect(lines[0]).toContain('id');
    expect(lines[1]).toContain('99');
  });

  test('handles sparse rows – union of all headers', () => {
    const out = toCSV(SPARSE_ROWS);
    const header = out.split('\r\n')[0];
    expect(header).toContain('id');
    expect(header).toContain('name');
    expect(header).toContain('city');
  });

  test('nested objects are serialised to JSON string', () => {
    const out = toCSV(NESTED_OBJ);
    expect(out).toContain('"{"'); // nested object → JSON-stringified, then quoted
  });

  test('empty array returns BOM-only string', () => {
    expect(toCSV(EMPTY)).toBe('\uFEFF');
  });
});

// ── toTSV ─────────────────────────────────────────────────────────────────────

describe('toTSV', () => {
  test('columns are tab-separated', () => {
    const out = toTSV(SIMPLE_ROWS);
    // Strip UTF-8 BOM before checking header content
    const headerLine = out.replace(/^\uFEFF/, '').split('\r\n')[0];
    expect(headerLine).toBe('id\tname\temail\tactive\tscore');
  });

  test('produces correct row count', () => {
    const lines = toTSV(SIMPLE_ROWS).split('\r\n');
    expect(lines).toHaveLength(4); // header + 3 rows
  });

  test('values containing tabs are quoted', () => {
    const out = toTSV([{ note: 'col1\tcol2' }]);
    expect(out).toContain('"col1\tcol2"');
  });

  test('empty array returns BOM-only string', () => {
    expect(toTSV(EMPTY)).toBe('\uFEFF');
  });
});

// ── toSQL ─────────────────────────────────────────────────────────────────────

describe('toSQL', () => {
  test('string input is returned as-is', () => {
    const sql = 'INSERT INTO t VALUES (1);';
    expect(toSQL(sql)).toBe(sql);
  });

  test('object input is JSON-stringified', () => {
    const out = toSQL({ tables: ['accounts'] });
    expect(() => JSON.parse(out)).not.toThrow();
  });

  test('array input is JSON-stringified', () => {
    const out = toSQL(SIMPLE_ROWS);
    const parsed = JSON.parse(out);
    expect(Array.isArray(parsed)).toBe(true);
  });
});

// ── toXML ─────────────────────────────────────────────────────────────────────

describe('toXML', () => {
  test('wraps output in <records> root element', () => {
    const out = toXML(SIMPLE_ROWS);
    expect(out).toMatch(/^<\?xml/);
    expect(out).toContain('<records>');
    expect(out).toContain('</records>');
  });

  test('each row becomes a <record> element', () => {
    const out = toXML(SIMPLE_ROWS);
    const matches = out.match(/<record>/g);
    expect(matches).toHaveLength(3);
  });

  test('field values appear inside element tags', () => {
    const out = toXML([{ id: 1, name: 'Alice' }]);
    expect(out).toContain('<name>Alice</name>');
    expect(out).toContain('<id>1</id>');
  });

  test('special XML chars are escaped', () => {
    const out = toXML([{ note: '<script>&"\'</script>' }]);
    expect(out).not.toContain('<script>');
    expect(out).toContain('&lt;script&gt;');
    expect(out).toContain('&amp;');
    expect(out).toContain('&quot;');
  });

  test('accepts single object input', () => {
    const out = toXML(SINGLE_OBJ);
    expect(out).toContain('<id>99</id>');
  });
});

// ── toExcel ───────────────────────────────────────────────────────────────────

describe('toExcel', () => {
  test('returns a Buffer', async () => {
    const buf = await toExcel(SIMPLE_ROWS);
    expect(Buffer.isBuffer(buf)).toBe(true);
  });

  test('buffer starts with XLSX magic bytes (PK zip)', async () => {
    const buf = await toExcel(SIMPLE_ROWS);
    // XLSX files are ZIP archives, magic: 50 4B 03 04
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });

  test('non-empty buffer for non-empty data', async () => {
    const buf = await toExcel(SIMPLE_ROWS);
    expect(buf.length).toBeGreaterThan(100);
  });

  test('accepts empty array', async () => {
    const buf = await toExcel(EMPTY);
    expect(Buffer.isBuffer(buf)).toBe(true);
  });

  test('accepts single object', async () => {
    const buf = await toExcel(SINGLE_OBJ);
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(100);
  });

  test('multi-sheet: object with array values creates multiple sheets', async () => {
    const data = { users: SIMPLE_ROWS, config: [{ key: 'maxRows', value: 100 }] };
    const buf = await toExcel(data);
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(500);
  });
});

// ── toParquet ─────────────────────────────────────────────────────────────────

describe('toParquet', () => {
  test('returns a Buffer', async () => {
    const buf = await toParquet(SIMPLE_ROWS);
    expect(Buffer.isBuffer(buf)).toBe(true);
  });

  test('buffer starts with Parquet magic bytes (PAR1)', async () => {
    const buf = await toParquet(SIMPLE_ROWS);
    expect(buf.slice(0, 4).toString('ascii')).toBe('PAR1');
  });

  test('non-empty buffer for non-empty data', async () => {
    const buf = await toParquet(SIMPLE_ROWS);
    expect(buf.length).toBeGreaterThan(50);
  });

  test('returns empty Buffer for empty data', async () => {
    const buf = await toParquet(EMPTY);
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBe(0);
  });

  test('handles boolean column type', async () => {
    const data = [{ flag: true, name: 'x' }, { flag: false, name: 'y' }];
    const buf = await toParquet(data);
    expect(buf.slice(0, 4).toString('ascii')).toBe('PAR1');
  });

  test('handles numeric column type', async () => {
    const data = [{ amount: 100.5 }, { amount: 200.0 }];
    const buf = await toParquet(data);
    expect(buf.slice(0, 4).toString('ascii')).toBe('PAR1');
  });
});

// ── toAvro ────────────────────────────────────────────────────────────────────

describe('toAvro', () => {
  test('returns a Buffer (resolved Promise)', async () => {
    const buf = await toAvro(SIMPLE_ROWS);
    expect(Buffer.isBuffer(buf)).toBe(true);
  });

  test('buffer starts with Avro magic bytes (Obj\\x01)', async () => {
    const buf = await toAvro(SIMPLE_ROWS);
    // Avro OCF magic: 4f 62 6a 01 = "Obj\x01"
    expect(buf.slice(0, 3).toString('ascii')).toBe('Obj');
  });

  test('non-empty buffer for non-empty data', async () => {
    const buf = await toAvro(SIMPLE_ROWS);
    expect(buf.length).toBeGreaterThan(50);
  });

  test('returns empty Buffer for empty data', async () => {
    const buf = await toAvro(EMPTY);
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBe(0);
  });

  test('handles boolean fields', async () => {
    const buf = await toAvro([{ active: true }, { active: false }]);
    expect(buf.slice(0, 3).toString('ascii')).toBe('Obj');
  });

  test('handles numeric fields', async () => {
    const buf = await toAvro([{ score: 42.5 }, { score: 99.0 }]);
    expect(buf.slice(0, 3).toString('ascii')).toBe('Obj');
  });

  test('special chars in field names are sanitised to underscores', async () => {
    // Should not throw even with weird key names
    const buf = await toAvro([{ 'my-field': 'val', 'has space': 1 }]);
    expect(buf.slice(0, 3).toString('ascii')).toBe('Obj');
  });
});

// ── convert (dispatcher) ──────────────────────────────────────────────────────

describe('convert()', () => {
  test.each(['json', 'csv', 'tsv', 'sql', 'xml'])(
    '%s format: content is a non-empty string',
    async (fmt) => {
      const { content, binary, ext } = await convert(SIMPLE_ROWS, fmt);
      expect(typeof content).toBe('string');
      expect(binary).toBe(false);
      expect(ext).toBe(FORMAT_METADATA[fmt].ext);
    }
  );

  test.each(['excel', 'parquet', 'avro'])(
    '%s format: content is a Buffer',
    async (fmt) => {
      const { content, binary, ext } = await convert(SIMPLE_ROWS, fmt);
      expect(Buffer.isBuffer(content)).toBe(true);
      expect(binary).toBe(true);
      expect(ext).toBe(FORMAT_METADATA[fmt].ext);
    }
  );

  test('throws on unknown format', async () => {
    await expect(convert(SIMPLE_ROWS, 'xlsx_invalid')).rejects.toThrow(/Unsupported output format/);
  });

  test('returns correct mimeType for each format', async () => {
    for (const fmt of SUPPORTED_FORMATS) {
      const { mimeType } = await convert([{ x: 1 }], fmt);
      expect(mimeType).toBe(FORMAT_METADATA[fmt].mimeType);
    }
  });
});
