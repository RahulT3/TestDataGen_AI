'use strict';

const { test, expect } = require('@playwright/test');

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

// Shared fixture data
const SAMPLE_DATA = [
  { id: 1, name: 'Alice', email: 'alice@test.com', active: true,  score: 95.5 },
  { id: 2, name: 'Bob',   email: 'bob@test.com',   active: false, score: 72.0 },
  { id: 3, name: 'Carol', email: null,              active: true,  score: 88.3 },
];

test.describe('TestDataGen AI – Format Conversion API Tests', () => {

  // ── GET /api/formats ─────────────────────────────────────────────────────

  test('GET /api/formats should return all 8 supported formats', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/formats`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.totalFormats).toBe(8);
    expect(Array.isArray(body.formats)).toBe(true);
  });

  test('GET /api/formats – each entry has format, extension, mimeType, binary, description', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/formats`);
    const { formats } = await res.json();
    for (const f of formats) {
      expect(f.format).toBeDefined();
      expect(f.extension).toMatch(/^\./);
      expect(f.mimeType).toBeDefined();
      expect(typeof f.binary).toBe('boolean');
      expect(f.description).toBeDefined();
    }
  });

  test('GET /api/formats – includes parquet, avro, tsv as new formats', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/formats`);
    const { formats } = await res.json();
    const keys = formats.map(f => f.format);
    expect(keys).toContain('parquet');
    expect(keys).toContain('avro');
    expect(keys).toContain('tsv');
  });

  test('GET /api/formats – parquet and avro are binary formats', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/formats`);
    const { formats } = await res.json();
    const parquet = formats.find(f => f.format === 'parquet');
    const avro    = formats.find(f => f.format === 'avro');
    const excel   = formats.find(f => f.format === 'excel');
    expect(parquet.binary).toBe(true);
    expect(avro.binary).toBe(true);
    expect(excel.binary).toBe(true);
  });

  test('GET /api/formats – text formats are not binary', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/formats`);
    const { formats } = await res.json();
    for (const fmt of ['json', 'csv', 'tsv', 'sql', 'xml']) {
      const entry = formats.find(f => f.format === fmt);
      expect(entry.binary).toBe(false);
    }
  });

  // ── GET /api/domains – formats list updated ───────────────────────────────

  test('GET /api/domains – outputFormats includes parquet, avro, tsv', async ({ request }) => {
    const res = await request.get(`${BASE_URL}/api/domains`);
    const body = await res.json();
    expect(body.outputFormats).toContain('parquet');
    expect(body.outputFormats).toContain('avro');
    expect(body.outputFormats).toContain('tsv');
  });

  // ── POST /api/convert – text formats ─────────────────────────────────────

  test('POST /api/convert – json format returns application/json', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'json' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/json');
    const text = await res.text();
    expect(() => JSON.parse(text)).not.toThrow();
  });

  test('POST /api/convert – csv format returns text/csv with header row', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'csv' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    const text = await res.text();
    const firstLine = text.split('\r\n')[0];
    expect(firstLine).toContain('id');
    expect(firstLine).toContain('name');
    expect(firstLine).toContain('email');
  });

  test('POST /api/convert – tsv format returns tab-separated values', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'tsv' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('tab-separated-values');
    const text = await res.text();
    const firstLine = text.split('\r\n')[0];
    expect(firstLine).toContain('\t');  // tabs as delimiter
    expect(firstLine).not.toContain(','); // no commas
  });

  test('POST /api/convert – xml format returns application/xml', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'xml' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('xml');
    const text = await res.text();
    expect(text).toMatch(/^<\?xml/);
    expect(text).toContain('<records>');
  });

  test('POST /api/convert – sql format returns application/sql', async ({ request }) => {
    const sqlString = 'INSERT INTO users VALUES (1, "Alice");';
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: sqlString, format: 'sql' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('sql');
    const text = await res.text();
    expect(text).toBe(sqlString);
  });

  // ── POST /api/convert – binary formats ───────────────────────────────────

  test('POST /api/convert – excel format returns xlsx binary', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'excel' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('spreadsheetml');
    expect(res.headers()['content-disposition']).toContain('.xlsx');
    const buf = Buffer.from(await res.body());
    // XLSX is a ZIP – magic bytes PK (0x50 0x4B)
    expect(buf[0]).toBe(0x50);
    expect(buf[1]).toBe(0x4b);
  });

  test('POST /api/convert – parquet format returns parquet binary', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'parquet' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('parquet');
    expect(res.headers()['content-disposition']).toContain('.parquet');
    const buf = Buffer.from(await res.body());
    // Parquet magic: PAR1
    expect(buf.slice(0, 4).toString('ascii')).toBe('PAR1');
  });

  test('POST /api/convert – avro format returns avro binary', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'avro' },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('avro');
    expect(res.headers()['content-disposition']).toContain('.avro');
    const buf = Buffer.from(await res.body());
    // Avro OCF magic: Obj\x01
    expect(buf.slice(0, 3).toString('ascii')).toBe('Obj');
  });

  test('POST /api/convert – inline=true sets inline disposition', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'csv', inline: true },
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-disposition']).toContain('inline');
  });

  // ── POST /api/convert – validation errors ────────────────────────────────

  test('POST /api/convert – missing data returns 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { format: 'csv' },
    });
    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('"data"');
  });

  test('POST /api/convert – missing format returns 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA },
    });
    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('"format"');
  });

  test('POST /api/convert – unknown format returns 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/convert`, {
      data: { data: SAMPLE_DATA, format: 'docx' },
    });
    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('Unsupported format');
  });

  // ── POST /api/generate – new outputFormats accepted ──────────────────────

  test('POST /api/generate – outputFormat=tsv is accepted (200)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'ui', domain: 'generic', recordCount: 3, outputFormat: 'tsv' },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/generate – outputFormat=parquet is accepted (200)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'api', domain: 'finance', recordCount: 3, outputFormat: 'parquet' },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/generate – outputFormat=avro is accepted (200)', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'etl', domain: 'healthcare', recordCount: 3, outputFormat: 'avro' },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  test('POST /api/generate – outputFormat=unknown_format returns 422', async ({ request }) => {
    const res = await request.post(`${BASE_URL}/api/generate`, {
      data: { testType: 'ui', domain: 'generic', recordCount: 3, outputFormat: 'docx' },
    });
    expect(res.status()).toBe(422);
  });

});
