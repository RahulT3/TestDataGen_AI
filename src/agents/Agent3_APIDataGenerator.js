'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 3 – API Test Data Generator
 *
 * Responsibility: Generate test scenarios for REST/GraphQL API testing.
 * Produces request payloads, headers, expected responses, positive & negative cases,
 * auth scenarios, and contract-test fixtures.
 */
class Agent3_APIDataGenerator {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent3_APIDataGenerator';
  }

  /**
   * Generate API test scenarios.
   * @param {object} input - { normalizedSchema, recordCount, domain, constraints }
   * @returns {Promise<object>}
   */
  async generate(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Generating API test data`);

    const {
      normalizedSchema,
      recordCount = 10,
      domain = 'generic',
      constraints = {},
    } = input;

    try {
      const prompt = this._buildPrompt(normalizedSchema, recordCount, domain, constraints);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.6 });
      let parsed;
      try {
        parsed = this.llm.parseJSON(response);
      } catch {
        parsed = this._generateLocally(normalizedSchema, recordCount, domain);
      }

      const result = {
        testType: 'api',
        domain,
        recordCount,
        scenarios: parsed.scenarios || parsed,
        negativeScenarios: this._buildNegativeScenarios(normalizedSchema),
        authScenarios: this._buildAuthScenarios(),
        contractTests: this._buildContractTests(normalizedSchema),
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Generated ${result.scenarios.length} API scenarios in ${Date.now() - startTime}ms`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  _buildPrompt(schema, recordCount, domain, constraints) {
    const tables = schema?.tables?.map((t) => ({ name: t.name, columns: t.columns.map((c) => c.name) })) || [];
    return `You are an API test automation expert. Generate ${recordCount} API test scenarios for a ${domain} REST API.
Available resources (from DB schema): ${JSON.stringify(tables)}
Constraints: ${JSON.stringify(constraints)}

Generate diverse scenarios including:
- CRUD operations (GET, POST, PUT, PATCH, DELETE)
- Different resource paths
- Realistic request payloads
- Expected HTTP status codes

Respond with JSON:
{
  "scenarios": [
    {
      "scenarioId": "API_TC_001",
      "name": "<descriptive name>",
      "method": "POST",
      "endpoint": "/api/v1/resource",
      "headers": {},
      "requestBody": {},
      "queryParams": {},
      "expectedStatus": 201,
      "expectedResponseSchema": {},
      "tags": ["smoke", "regression"]
    }
  ]
}`;
  }

  _generateLocally(schema, recordCount, domain) {
    faker.seed(Date.now());
    const tables = schema?.tables || [{ name: 'resources', columns: [] }];
    const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
    const methodStatusMap = { GET: 200, POST: 201, PUT: 200, PATCH: 200, DELETE: 204 };

    const scenarios = Array.from({ length: recordCount }, (_, i) => {
      const table = tables[i % tables.length];
      const method = methods[i % methods.length];
      const hasId = ['GET', 'PUT', 'PATCH', 'DELETE'].includes(method);
      const resourceId = faker.string.uuid();
      const endpoint = `/api/v1/${table.name}${hasId ? `/${resourceId}` : ''}`;

      const payload = {};
      for (const col of (table.columns || []).filter((c) => !c.primaryKey)) {
        payload[col.name] = this._fakeApiValue(col, domain);
      }

      return {
        scenarioId: `API_TC_${String(i + 1).padStart(3, '0')}`,
        name: `${method} ${table.name} – ${i % 2 === 0 ? 'positive' : 'boundary'}`,
        method,
        endpoint,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${faker.string.alphanumeric(40)}`,
          'X-Request-ID': faker.string.uuid(),
        },
        requestBody: ['POST', 'PUT', 'PATCH'].includes(method) ? payload : null,
        queryParams: method === 'GET' ? { page: 1, limit: 20, sort: 'created_at:desc' } : null,
        expectedStatus: methodStatusMap[method],
        expectedResponseSchema: this._buildResponseSchema(table, method),
        tags: ['regression', i % 3 === 0 ? 'smoke' : 'extended'],
      };
    });

    return { scenarios };
  }

  _fakeApiValue(col, domain) {
    const name = col.name.toLowerCase();
    const type = (col.type || '').toLowerCase();

    if (name.includes('email')) return faker.internet.email();
    if (name.includes('phone')) return faker.phone.number();
    if (name.includes('name')) return faker.person.fullName();
    if (name.includes('price') || name.includes('amount') || name.includes('total'))
      return parseFloat(faker.finance.amount({ min: 1, max: 10000, dec: 2 }));
    if (name.includes('status')) return faker.helpers.arrayElement(['active', 'inactive', 'pending']);
    if (name.includes('date') || type.includes('date') || type.includes('timestamp'))
      return faker.date.recent({ days: 30 }).toISOString();
    if (type.includes('int') || type.includes('integer'))
      return faker.number.int({ min: 1, max: 1000 });
    if (type.includes('bool')) return faker.datatype.boolean();
    return faker.lorem.word();
  }

  _buildResponseSchema(table, method) {
    if (method === 'DELETE') return null;
    const props = {};
    for (const col of (table.columns || [])) {
      const type = (col.type || '').toLowerCase();
      props[col.name] = {
        type: type.includes('int') ? 'integer' : type.includes('decimal') ? 'number' : type.includes('bool') ? 'boolean' : 'string',
      };
    }
    if (method === 'GET' && !props.id) props.id = { type: 'string' };
    return { type: 'object', properties: props, required: Object.keys(props).filter((k) => !k.includes('nullable')) };
  }

  _buildNegativeScenarios(schema) {
    const resource = schema?.tables?.[0]?.name || 'resources';
    return [
      { scenario: 'missing_auth', method: 'GET', endpoint: `/api/v1/${resource}`, headers: {}, expectedStatus: 401, description: 'No Authorization header' },
      { scenario: 'expired_token', method: 'GET', endpoint: `/api/v1/${resource}`, headers: { Authorization: 'Bearer expired_token_here' }, expectedStatus: 401 },
      { scenario: 'forbidden_resource', method: 'DELETE', endpoint: `/api/v1/${resource}/admin-only`, headers: { Authorization: 'Bearer user_token' }, expectedStatus: 403 },
      { scenario: 'resource_not_found', method: 'GET', endpoint: `/api/v1/${resource}/nonexistent-id-99999`, expectedStatus: 404 },
      { scenario: 'invalid_content_type', method: 'POST', endpoint: `/api/v1/${resource}`, headers: { 'Content-Type': 'text/plain' }, requestBody: 'plain text', expectedStatus: 415 },
      { scenario: 'missing_required_fields', method: 'POST', endpoint: `/api/v1/${resource}`, requestBody: {}, expectedStatus: 422, description: 'Empty payload' },
      { scenario: 'invalid_field_types', method: 'POST', endpoint: `/api/v1/${resource}`, requestBody: { price: 'not-a-number', quantity: 'abc' }, expectedStatus: 422 },
      { scenario: 'duplicate_unique_field', method: 'POST', endpoint: `/api/v1/${resource}`, requestBody: { email: 'duplicate@existing.com' }, expectedStatus: 409 },
      { scenario: 'method_not_allowed', method: 'PATCH', endpoint: `/api/v1/${resource}`, expectedStatus: 405 },
      { scenario: 'rate_limit_exceeded', method: 'GET', endpoint: `/api/v1/${resource}`, headers: { 'X-RateLimit-Override': 'exceed' }, expectedStatus: 429 },
    ];
  }

  _buildAuthScenarios() {
    return [
      { type: 'bearer_token', description: 'Valid JWT Bearer token', header: `Bearer ${faker.string.alphanumeric(40)}` },
      { type: 'api_key', description: 'API Key in header', header: faker.string.alphanumeric(32) },
      { type: 'basic_auth', description: 'Basic Auth', header: `Basic ${Buffer.from('user:pass').toString('base64')}` },
      { type: 'oauth2_client_credentials', description: 'OAuth2 client credentials flow token', header: `Bearer ${faker.string.alphanumeric(64)}` },
      { type: 'no_auth', description: 'No authentication header – should return 401', header: null },
    ];
  }

  _buildContractTests(schema) {
    const tables = schema?.tables || [];
    return tables.map((table) => ({
      resource: table.name,
      contract: {
        type: 'object',
        required: table.columns.filter((c) => !c.nullable).map((c) => c.name),
        properties: Object.fromEntries(
          table.columns.map((c) => {
            const t = (c.type || '').toLowerCase();
            return [c.name, { type: t.includes('int') ? 'integer' : t.includes('decimal') ? 'number' : t.includes('bool') ? 'boolean' : 'string' }];
          })
        ),
      },
    }));
  }
}

module.exports = Agent3_APIDataGenerator;
