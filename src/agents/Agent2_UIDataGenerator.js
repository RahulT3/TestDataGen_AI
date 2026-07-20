'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 2 – UI Test Data Generator
 *
 * Responsibility: Generate realistic, form-ready test data for front-end / UI testing.
 * Produces happy-path data, edge-case data, negative/invalid data, and boundary values.
 */
class Agent2_UIDataGenerator {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent2_UIDataGenerator';
  }

  /**
   * Generate UI test data sets.
   * @param {object} input - { normalizedSchema, recordCount, domain, constraints, includeEdgeCases, includeNegativeData }
   * @returns {Promise<object>}
   */
  async generate(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Generating UI test data`);

    const {
      normalizedSchema,
      recordCount = 10,
      domain = 'generic',
      constraints = {},
      includeEdgeCases = true,
      includeNegativeData = false,
    } = input;

    try {
      const prompt = this._buildPrompt(normalizedSchema, recordCount, domain, constraints);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.8 });
      let parsed;
      try {
        parsed = this.llm.parseJSON(response);
      } catch {
        // Fallback to local generation
        parsed = this._generateLocally(normalizedSchema, recordCount, domain);
      }

      const result = {
        testType: 'ui',
        domain,
        recordCount,
        records: parsed.records || parsed,
        edgeCases: includeEdgeCases ? this._generateEdgeCases(normalizedSchema) : [],
        negativeData: includeNegativeData ? this._generateNegativeData(normalizedSchema) : [],
        boundaryValues: this._generateBoundaryValues(normalizedSchema),
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Generated ${result.records.length} UI records in ${Date.now() - startTime}ms`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  _buildPrompt(schema, recordCount, domain, constraints) {
    return `You are a UI test data specialist. Generate ${recordCount} realistic form field test records for a ${domain} application.
Schema tables: ${JSON.stringify(schema.tables?.map((t) => t.name) || [], null, 2)}
Constraints: ${JSON.stringify(constraints, null, 2)}

Generate realistic data that covers:
- Valid happy-path scenarios
- Locale-appropriate values (names, addresses, phone numbers)
- Mix of optional and required field values

Respond with JSON: { "records": [ { ...fieldName: value } ] }
Use ${recordCount} records total.`;
  }

  _generateLocally(schema, recordCount, domain) {
    faker.seed(Date.now());
    const tables = schema?.tables || [];
    const primaryTable = tables[0] || { columns: [] };
    const records = Array.from({ length: recordCount }, (_, i) => {
      const row = { id: i + 1 };
      for (const col of primaryTable.columns) {
        if (col.primaryKey) continue;
        row[col.name] = this._fakeValue(col, domain);
      }
      return row;
    });
    return { records };
  }

  _fakeValue(col, domain) {
    const name = col.name.toLowerCase();
    const type = (col.type || '').toLowerCase();

    if (name.includes('email')) return faker.internet.email();
    if (name.includes('phone')) return faker.phone.number();
    if (name.includes('first_name') || name === 'firstname') return faker.person.firstName();
    if (name.includes('last_name') || name === 'lastname') return faker.person.lastName();
    if (name.includes('full_name') || name === 'fullname') return faker.person.fullName();
    if (name.includes('username')) return faker.internet.userName();
    if (name.includes('password')) return faker.internet.password({ length: 12 });
    if (name.includes('address') || name.includes('street')) return faker.location.streetAddress();
    if (name.includes('city')) return faker.location.city();
    if (name.includes('zip') || name.includes('postal')) return faker.location.zipCode();
    if (name.includes('country')) return faker.location.country();
    if (name.includes('state')) return faker.location.state();
    if (name.includes('dob') || name.includes('birth') || name.includes('date_of_birth'))
      return faker.date.birthdate({ min: 18, max: 80, mode: 'age' }).toISOString().split('T')[0];
    if (name.includes('date') || type.includes('date') || type.includes('timestamp'))
      return faker.date.recent({ days: 365 }).toISOString();
    if (name.includes('price') || name.includes('amount') || name.includes('total') || name.includes('balance'))
      return parseFloat(faker.finance.amount({ min: 1, max: 10000, dec: 2 }));
    if (name.includes('status'))
      return faker.helpers.arrayElement(['active', 'inactive', 'pending', 'closed']);
    if (name.includes('category'))
      return domain === 'ecommerce' ? faker.commerce.department() : faker.word.noun();
    if (type.includes('int') || type.includes('integer') || type.includes('number'))
      return faker.number.int({ min: 1, max: 1000 });
    if (type.includes('bool')) return faker.datatype.boolean();
    if (type.includes('decimal') || type.includes('float') || type.includes('double'))
      return parseFloat(faker.finance.amount({ min: 1, max: 10000, dec: 2 }));
    if (type.includes('text')) return faker.lorem.paragraph();
    return faker.lorem.word();
  }

  _generateEdgeCases(schema) {
    const cols = schema?.tables?.[0]?.columns?.map((c) => c.name) || ['name', 'email'];
    return [
      { scenario: 'all_empty_fields', severity: 'high', data: Object.fromEntries(cols.map((c) => [c, ''])) },
      { scenario: 'max_length_strings', severity: 'medium', data: Object.fromEntries(cols.map((c) => [c, 'A'.repeat(255)])) },
      { scenario: 'unicode_characters', severity: 'medium', data: { name: '日本語テスト', city: 'Ñoño', description: '中文测试数据' } },
      { scenario: 'special_characters', severity: 'medium', data: { name: "O'Brien-Müller", email: 'test+alias@sub.domain.co.uk' } },
      { scenario: 'whitespace_only', severity: 'low', data: Object.fromEntries(cols.map((c) => [c, '   '])) },
      { scenario: 'leading_trailing_spaces', severity: 'low', data: { name: '  John Doe  ', email: ' test@example.com ' } },
      { scenario: 'very_long_email', severity: 'medium', data: { email: `${'a'.repeat(50)}@${'b'.repeat(50)}.com` } },
      { scenario: 'numeric_string_fields', severity: 'low', data: { name: '1234567890', phone: 'not-a-number' } },
    ];
  }

  _generateNegativeData(schema) {
    return [
      { scenario: 'sql_injection', severity: 'critical', data: { name: "'; DROP TABLE users;--", email: "' OR '1'='1" } },
      { scenario: 'xss_attack', severity: 'critical', data: { name: '<script>alert("XSS")</script>', description: '<img src=x onerror=alert(1)>' } },
      { scenario: 'path_traversal', severity: 'high', data: { filename: '../../../etc/passwd', path: '..\\Windows\\System32' } },
      { scenario: 'null_byte_injection', severity: 'high', data: { name: 'test\x00admin', email: 'test\x00@example.com' } },
      { scenario: 'invalid_email_format', severity: 'medium', data: { email: 'not-an-email', email2: '@domain.com', email3: 'user@' } },
      { scenario: 'future_birth_date', severity: 'medium', data: { dateOfBirth: '2099-12-31' } },
      { scenario: 'negative_price', severity: 'medium', data: { price: -999.99, quantity: -1 } },
      { scenario: 'overflow_integer', severity: 'low', data: { quantity: 2147483648, id: -2147483649 } },
    ];
  }

  _generateBoundaryValues(schema) {
    return [
      { field: 'string_fields', minBoundary: '', maxBoundary: 'A'.repeat(255), description: '0 and 255 char strings' },
      { field: 'integer_fields', minBoundary: -2147483648, maxBoundary: 2147483647, description: 'int32 boundaries' },
      { field: 'decimal_fields', minBoundary: 0.01, maxBoundary: 99999999.99, description: 'decimal boundaries' },
      { field: 'date_fields', minBoundary: '1900-01-01', maxBoundary: '2099-12-31', description: 'date range boundaries' },
      { field: 'age_field', minBoundary: 0, maxBoundary: 150, description: 'age range boundaries' },
    ];
  }
}

module.exports = Agent2_UIDataGenerator;
