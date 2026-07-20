'use strict';

const LLMProvider = require('./LLMProvider');
const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * MockProvider – produces deterministic, schema-aware test data without any
 * real LLM API call. Used for offline / CI / testing scenarios.
 */
class MockProvider extends LLMProvider {
  constructor() {
    super('mock');
  }

  async generateCompletion(prompt, options = {}) {
    logger.debug('[MockProvider] Generating mock response for prompt type');

    // Detect intent from prompt keywords – ordered most-specific first
    if (prompt.includes('business analyst') && prompt.includes('requirements')) {
      return this._mockRequirementAnalysis(prompt);
    }
    if (prompt.includes('business rule') || prompt.includes('validationRules')) {
      return this._mockBusinessRules(prompt);
    }
    if (prompt.includes('data profil') || prompt.includes('null rate') || prompt.includes('distributions')) {
      return this._mockDataProfile(prompt);
    }
    if (prompt.includes('privacy') || prompt.includes('PII') || prompt.includes('GDPR')) {
      return this._mockPrivacyScan(prompt);
    }
    if (prompt.includes('coverage') || prompt.includes('gap analysis')) {
      return this._mockCoverageReport(prompt);
    }
    if (prompt.includes('schema') && prompt.includes('analyze')) {
      return this._mockSchemaAnalysis(prompt);
    }
    if (prompt.includes('UI test data') || prompt.includes('form fields')) {
      return this._mockUIData(prompt);
    }
    if (prompt.includes('API test data') || prompt.includes('request payload')) {
      return this._mockAPIData(prompt);
    }
    if (prompt.includes('ETL') || prompt.includes('pipeline')) {
      return this._mockETLData(prompt);
    }
    if (prompt.includes('database') || prompt.includes('SQL') || prompt.includes('INSERT')) {
      return this._mockDatabaseData(prompt);
    }
    if (prompt.includes('validate') || prompt.includes('quality')) {
      return this._mockValidationReport(prompt);
    }

    return JSON.stringify({ generated: true, provider: 'mock', timestamp: new Date().toISOString() });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Mock response builders
  // ──────────────────────────────────────────────────────────────────────────

  _mockSchemaAnalysis() {
    return JSON.stringify({
      schemaName: 'MockSchema',
      tables: [
        {
          name: 'users',
          columns: [
            { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
            { name: 'username', type: 'varchar(50)', nullable: false, unique: true },
            { name: 'email', type: 'varchar(120)', nullable: false, unique: true },
            { name: 'created_at', type: 'timestamp', nullable: false },
          ],
          foreignKeys: [],
        },
        {
          name: 'orders',
          columns: [
            { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
            { name: 'user_id', type: 'integer', nullable: false, unique: false },
            { name: 'total', type: 'decimal(10,2)', nullable: false, unique: false },
            { name: 'status', type: 'varchar(20)', nullable: false, unique: false },
          ],
          foreignKeys: [{ column: 'user_id', referencedTable: 'users', referencedColumn: 'id' }],
        },
      ],
      suggestedDataTypes: { id: 'autoincrement', email: 'email', username: 'username' },
      generationOrder: ['users', 'orders'],
    });
  }

  _mockUIData(prompt) {
    const count = this._extractCount(prompt, 5);
    const rows = Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      firstName: faker.person.firstName(),
      lastName: faker.person.lastName(),
      email: faker.internet.email(),
      phone: faker.phone.number(),
      address: faker.location.streetAddress(),
      city: faker.location.city(),
      zipCode: faker.location.zipCode(),
      country: faker.location.country(),
      username: faker.internet.userName(),
      password: faker.internet.password({ length: 12 }),
      dateOfBirth: faker.date.birthdate({ min: 18, max: 80, mode: 'age' }).toISOString().split('T')[0],
    }));
    return JSON.stringify({ testType: 'ui', records: rows, edgeCases: this._uiEdgeCases() });
  }

  _mockAPIData(prompt) {
    const count = this._extractCount(prompt, 5);
    const scenarios = Array.from({ length: count }, (_, i) => ({
      scenarioId: `API_TC_${String(i + 1).padStart(3, '0')}`,
      method: faker.helpers.arrayElement(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      endpoint: `/api/v1/${faker.helpers.arrayElement(['users', 'orders', 'products', 'payments'])}${i % 2 === 0 ? '' : `/${faker.string.uuid()}`}`,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${faker.string.alphanumeric(32)}` },
      requestBody: {
        name: faker.commerce.productName(),
        price: parseFloat(faker.commerce.price()),
        quantity: faker.number.int({ min: 1, max: 100 }),
        category: faker.commerce.department(),
      },
      expectedStatus: faker.helpers.arrayElement([200, 201, 204, 400, 401, 404, 422, 500]),
      expectedResponseSchema: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' } } },
    }));
    return JSON.stringify({ testType: 'api', scenarios, negativeScenarios: this._apiNegativeScenarios() });
  }

  _mockETLData(prompt) {
    const count = this._extractCount(prompt, 5);
    const sourceRecords = Array.from({ length: count }, (_, i) => ({
      src_id: i + 1,
      raw_name: `${faker.person.firstName().toUpperCase()} ${faker.person.lastName().toUpperCase()}`,
      raw_email: faker.internet.email().toUpperCase(),
      raw_amount: faker.finance.amount({ min: 10, max: 10000, dec: 2 }),
      raw_date: faker.date.past({ years: 2 }).toISOString(),
      raw_status: faker.helpers.arrayElement(['ACTIVE', 'INACTIVE', 'PENDING', 'CLOSED']),
    }));
    const transformedRecords = sourceRecords.map((r) => ({
      id: r.src_id,
      full_name: r.raw_name.split(' ').map((w) => w[0] + w.slice(1).toLowerCase()).join(' '),
      email: r.raw_email.toLowerCase(),
      amount: parseFloat(r.raw_amount),
      transaction_date: new Date(r.raw_date).toISOString().split('T')[0],
      status: r.raw_status.charAt(0) + r.raw_status.slice(1).toLowerCase(),
    }));
    return JSON.stringify({
      testType: 'etl',
      pipeline: { name: 'MockETLPipeline', stages: ['Extract', 'Transform', 'Load'] },
      sourceData: sourceRecords,
      expectedTransformedData: transformedRecords,
      validationRules: [
        { field: 'email', rule: 'lowercase', description: 'Email must be lowercase' },
        { field: 'amount', rule: 'numeric', description: 'Amount must be a number' },
        { field: 'status', rule: 'titlecase', description: 'Status must be TitleCase' },
      ],
    });
  }

  _mockDatabaseData(prompt) {
    const count = this._extractCount(prompt, 5);
    const users = Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      username: faker.internet.userName(),
      email: faker.internet.email(),
      full_name: faker.person.fullName(),
      created_at: faker.date.past({ years: 1 }).toISOString(),
      is_active: faker.datatype.boolean(),
    }));
    const insertStatements = users.map(
      (u) =>
        `INSERT INTO users (id, username, email, full_name, created_at, is_active) VALUES (${u.id}, '${u.username}', '${u.email}', '${u.full_name}', '${u.created_at}', ${u.is_active});`
    );
    return JSON.stringify({
      testType: 'database',
      tableName: 'users',
      records: users,
      insertStatements,
      cleanupStatements: [`DELETE FROM users WHERE id BETWEEN 1 AND ${count};`],
      verificationQueries: [
        `SELECT COUNT(*) FROM users WHERE id BETWEEN 1 AND ${count};`,
        `SELECT * FROM users WHERE email IS NULL;`,
      ],
    });
  }

  _mockValidationReport(prompt) {
    return JSON.stringify({
      validationResult: 'PASSED',
      score: 97,
      totalRecords: 10,
      issues: [],
      warnings: [{ field: 'phone', message: 'Phone format varies across records', severity: 'low' }],
      statistics: {
        nullCount: 0,
        duplicateCount: 0,
        outOfRangeCount: 0,
        formatViolations: 1,
      },
      suggestions: [
        'Standardize phone number format to E.164 (+1XXXXXXXXXX)',
        'Add future date validation for dateOfBirth field',
      ],
    });
  }

  _uiEdgeCases() {
    return [
      { scenario: 'empty_required_field', data: { firstName: '', lastName: '', email: '' } },
      { scenario: 'max_length_string', data: { username: 'A'.repeat(255) } },
      { scenario: 'special_characters', data: { firstName: "O'Brien-Smith", email: 'test+tag@example.co.uk' } },
      { scenario: 'sql_injection_attempt', data: { username: "'; DROP TABLE users;--" } },
      { scenario: 'xss_attempt', data: { firstName: '<script>alert(1)</script>' } },
    ];
  }

  _apiNegativeScenarios() {
    return [
      { scenario: 'missing_auth_header', expectedStatus: 401, description: 'No Authorization header' },
      { scenario: 'invalid_token', expectedStatus: 403, description: 'Malformed JWT token' },
      { scenario: 'missing_required_field', expectedStatus: 422, description: 'Payload missing required field' },
      { scenario: 'invalid_content_type', expectedStatus: 415, description: 'Content-Type not application/json' },
      { scenario: 'payload_too_large', expectedStatus: 413, description: 'Payload exceeds 1MB limit' },
    ];
  }

  _extractCount(prompt, defaultVal = 5) {
    const match = prompt.match(/\b(\d+)\s+record/i);
    return match ? parseInt(match[1], 10) : defaultVal;
  }

  // ── New agent mock responses ─────────────────────────────────────────────

  _mockRequirementAnalysis(prompt) {
    const domain = prompt.match(/for a (\w+) application/i)?.[1]?.toLowerCase() || 'generic';
    return JSON.stringify({
      entities: [
        { name: 'Customer', attributes: [
          { name: 'customerId', type: 'uuid', required: true, unique: true },
          { name: 'email', type: 'email', required: true, unique: true },
          { name: 'fullName', type: 'string', required: true, unique: false },
          { name: 'createdAt', type: 'date', required: true, unique: false },
        ]},
        { name: 'Order', attributes: [
          { name: 'orderId', type: 'uuid', required: true, unique: true },
          { name: 'totalAmount', type: 'number', required: true, unique: false },
          { name: 'status', type: 'string', required: true, unique: false },
        ]},
      ],
      relationships: [{ from: 'Customer', to: 'Order', type: 'one-to-many', description: 'One customer can have many orders' }],
      acceptanceCriteria: [
        { id: 'AC_001', story: `As a ${domain} user I want to manage customers`, given: 'Valid payload', when: 'I POST /customers', then: '201 Created', priority: 'high' },
        { id: 'AC_002', story: 'As a user I want validation on required fields', given: 'Missing fields', when: 'I POST with empty body', then: '422 Unprocessable Entity', priority: 'high' },
      ],
      testScenarios: [
        { id: 'TS_001', type: 'positive', description: 'Create customer with all valid fields', fields: {}, expectedOutcome: '201 Created' },
        { id: 'TS_002', type: 'negative', description: 'Create customer with missing email', fields: { email: null }, expectedOutcome: '422' },
        { id: 'TS_003', type: 'boundary', description: 'Name field at 255 chars', fields: { fullName: 'A'.repeat(255) }, expectedOutcome: '201' },
        { id: 'TS_004', type: 'edge', description: 'Unicode chars in name', fields: { fullName: '日本語テスト' }, expectedOutcome: '201' },
      ],
      dataHints: { email: 'internet.email', fullName: 'person.fullName', customerId: 'string.uuid', createdAt: 'date.recent' },
      domain,
    });
  }

  _mockBusinessRules(prompt) {
    return JSON.stringify({
      validationRules: [
        { ruleId: 'BR_001', entity: 'Customer', field: 'email', ruleType: 'mandatory', constraint: 'Email is required', errorMessage: 'email is required', severity: 'critical' },
        { ruleId: 'BR_002', entity: 'Customer', field: 'email', ruleType: 'format', constraint: 'RFC 5321 email format', errorMessage: 'Invalid email format', severity: 'high' },
        { ruleId: 'BR_003', entity: 'Customer', field: 'fullName', ruleType: 'mandatory', constraint: 'fullName is required', errorMessage: 'fullName is required', severity: 'critical' },
        { ruleId: 'BR_004', entity: 'Customer', field: 'email', ruleType: 'unique', constraint: 'Email must be unique', errorMessage: 'email already exists', severity: 'critical' },
        { ruleId: 'BR_005', entity: 'Order', field: 'totalAmount', ruleType: 'range', constraint: 'totalAmount > 0', errorMessage: 'Total must be positive', severity: 'critical' },
      ],
      mandatoryFields: { Customer: ['email', 'fullName', 'customerId'], Order: ['orderId', 'totalAmount', 'status'] },
      scenarioMatrix: [
        { scenarioId: 'SC_001', type: 'positive', rule: null, description: 'Happy path all valid', inputData: {}, expectedResult: { status: 201, message: 'Created' } },
        { scenarioId: 'SC_002', type: 'negative', rule: 'BR_001', description: 'Missing email', inputData: { email: null }, expectedResult: { status: 422, message: 'email is required' } },
        { scenarioId: 'SC_003', type: 'negative', rule: 'BR_002', description: 'Invalid email format', inputData: { email: 'not-an-email' }, expectedResult: { status: 422, message: 'Invalid email format' } },
        { scenarioId: 'SC_004', type: 'boundary', rule: 'BR_003', description: 'Name = 255 chars', inputData: { fullName: 'A'.repeat(255) }, expectedResult: { status: 200 } },
        { scenarioId: 'SC_005', type: 'boundary', rule: 'BR_005', description: 'Total = 0.01 (min)', inputData: { totalAmount: 0.01 }, expectedResult: { status: 201 } },
      ],
      ruleViolationCases: [
        { ruleId: 'BR_001', violationType: 'missing', payload: { email: null }, expectedHttpStatus: 422 },
        { ruleId: 'BR_002', violationType: 'wrong_format', payload: { email: 'not-an-email' }, expectedHttpStatus: 422 },
        { ruleId: 'BR_004', violationType: 'duplicate', payload: { email: 'existing@test.com' }, expectedHttpStatus: 409 },
        { ruleId: 'BR_005', violationType: 'underflow', payload: { totalAmount: -1 }, expectedHttpStatus: 422 },
      ],
    });
  }

  _mockDataProfile(prompt) {
    return JSON.stringify({
      sampleSize: 100,
      fieldProfiles: [
        { field: 'email', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 100, uniquenessRate: 1.0, inferredType: 'email' },
        { field: 'amount', totalCount: 100, nullCount: 5, nullRate: 0.05, uniqueCount: 95, uniquenessRate: 0.95, inferredType: 'number', min: 0.01, max: 9999, mean: 500, stdDev: 300 },
        { field: 'status', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 3, uniquenessRate: 0.03, inferredType: 'string', enumValues: ['active', 'inactive', 'pending'] },
      ],
      dataQualityScore: 92,
      anomalies: [],
      distributions: { status: { active: 65, inactive: 20, pending: 15 } },
      recommendations: [{ priority: 'low', field: '*', recommendation: 'Run privacy scan on all fields' }],
    });
  }

  _mockPrivacyScan(prompt) {
    return JSON.stringify({
      piiFieldsDetected: 3,
      piiFields: [
        { table: 'customers', field: 'email', category: 'EMAIL', regulation: ['GDPR', 'HIPAA', 'CCPA'], maskingStrategy: 'synthetic_email', riskLevel: 'MEDIUM' },
        { table: 'customers', field: 'full_name', category: 'NAME', regulation: ['GDPR', 'HIPAA'], maskingStrategy: 'synthetic_name', riskLevel: 'MEDIUM' },
        { table: 'customers', field: 'ssn', category: 'SSN', regulation: ['HIPAA', 'GDPR', 'CCPA'], maskingStrategy: 'tokenize', riskLevel: 'HIGH' },
      ],
      riskLevel: 'HIGH',
      applicableRegulations: ['GDPR', 'HIPAA', 'PCI_DSS'],
      maskedData: [],
      syntheticSafeRecords: [],
      complianceReport: {
        GDPR: { regulation: 'GDPR', status: 'ACTION_REQUIRED', affectedFields: ['customers.email', 'customers.full_name'], issues: [], mandatoryControls: [], summary: '2 fields' },
        HIPAA: { regulation: 'HIPAA', status: 'ACTION_REQUIRED', affectedFields: ['customers.ssn'], issues: [], mandatoryControls: [], summary: '1 field' },
      },
      recommendations: [{ priority: 'critical', recommendation: 'Tokenise SSN field immediately' }],
    });
  }

  _mockCoverageReport(prompt) {
    return JSON.stringify({
      coverageScore: 75,
      coverageMetrics: {
        positive: { planned: 5, generated: 5, coveragePercent: 100 },
        negative: { planned: 5, generated: 3, coveragePercent: 60 },
        boundary: { planned: 4, generated: 2, coveragePercent: 50 },
        edge: { planned: 2, generated: 2, coveragePercent: 100 },
      },
      gapAnalysis: [
        { gapId: 'GAP_001', type: 'missing_negative_scenarios', severity: 'high', description: 'Missing negative scenarios for email field', suggestedAction: 'Add negative email format tests' },
        { gapId: 'GAP_002', type: 'insufficient_boundary_scenarios', severity: 'medium', description: 'Boundary tests incomplete', suggestedAction: 'Add min/max boundary for amount' },
      ],
      additionalScenarios: [
        { scenarioId: 'ADD_001', type: 'negative', description: 'Email without @', recommendedData: { email: 'noatsign.com' }, expectedStatus: 422, priority: 'high' },
      ],
      coverageMatrix: [],
      prioritizedActions: [{ rank: 1, gapId: 'GAP_001', action: 'Add negative email format tests', severity: 'high' }],
    });
  }
}

module.exports = MockProvider;
