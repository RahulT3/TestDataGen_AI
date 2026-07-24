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

    // EventHub / Registration API story – bypass generic CRUD generation entirely
    if (domain === 'eventhub' || domain === 'registration') {
      faker.seed(Date.now());
      const data = this._generateRegistrationApiData(recordCount);
      logger.info(`[${this.name}] Registration API domain – generated ${data.scenarios.length} scenarios in ${Date.now() - startTime}ms`);
      return {
        testType: 'api',
        domain,
        recordCount,
        ...data,
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };
    }

    // EventHub Login API story (QA-AUTH-002)
    if (domain === 'eventhub_login' || domain === 'login') {
      faker.seed(Date.now());
      const data = this._generateLoginApiData(recordCount);
      logger.info(`[${this.name}] Login API domain – generated ${data.scenarios.length} scenarios in ${Date.now() - startTime}ms`);
      return {
        testType: 'api',
        domain,
        recordCount,
        ...data,
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };
    }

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

  // ── Customer Registration API (Story: Validate Customer Registration API) ──
  /**
   * Generates all API test data for POST /api/v1/customers/register.
   * Covers AC1–AC10: happy-path, email/password/confirm validation, duplicate,
   * missing fields, security injection, contract, performance, rate-limiting.
   */
  _generateRegistrationApiData(recordCount) {
    const ENDPOINT  = '/api/v1/customers/register';
    const BASE_HEADERS = { 'Content-Type': 'application/json' };
    const AUTH_HDR  = { ...BASE_HEADERS, Authorization: `Bearer ${faker.string.alphanumeric(40)}` };

    const _validPassword = () => {
      const s = '!@#$%^&*';
      return faker.string.alpha({ length: 2, casing: 'upper' }) +
             faker.string.numeric(2) +
             faker.helpers.arrayElement(s.split('')) +
             faker.string.alphanumeric(4);
    };

    // ── AC1: Happy-path positive scenarios ────────────────────────────────────
    const CUST_BASE = 10001;
    const scenarios = Array.from({ length: Math.max(recordCount, 1) }, (_, i) => {
      const pw         = _validPassword();
      const customerId = `CUST${CUST_BASE + i}`;   // CUST10001, CUST10002, …
      return {
        scenarioId:  `API_TC_${String(i + 1).padStart(3, '0')}`,
        ac:          'AC1',
        type:        'positive',
        name:        `AC1 – Successful Registration (record ${i + 1})`,
        method:      'POST',
        endpoint:    ENDPOINT,
        headers:     BASE_HEADERS,
        requestBody: {
          email:           faker.internet.email().toLowerCase(),
          password:        pw,
          confirmPassword: pw,
        },
        expectedStatus:   201,
        expectedResponse: {
          customerId,                               // unique per record
          message: 'Account created successfully',
        },
        expectedResponseSchema: {
          type: 'object',
          required: ['customerId', 'message'],
          properties: {
            customerId: { type: 'string', pattern: '^CUST\\d+$', description: 'Unique customer ID assigned by server' },
            message:    { type: 'string', enum: ['Account created successfully'] },
          },
          description: 'AC8 – Response must always contain customerId (non-empty string) and message',
        },
        tags: ['smoke', 'regression', 'AC1'],
      };
    });

    // ── Helper: build a paired {password, confirmPassword} for scenarios where
    //   the password itself is invalid (AC3). confirmPassword mirrors the same
    //   intentionally-bad password so AC4 is never triggered first.
    // ── Helper: for negative email/AC5/AC6/AC7/AC10 scenarios, generate a single
    //   valid password and use it for BOTH fields – ensuring only the target rule fires.
    const _pairedPw = () => { const pw = _validPassword(); return { password: pw, confirmPassword: pw }; };

    // ── AC2: Email validation negatives ───────────────────────────────────────
    const negativeScenarios = [
      // AC2 – blank email
      { scenarioId: 'API_NEG_001', ac: 'AC2', type: 'negative', name: 'AC2 – Blank email field',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: '', ..._pairedPw() },
        expectedStatus: 400,
        expectedResponse: { error: 'Email ID cannot be blank' },
        tags: ['negative', 'AC2'] },
      // AC2 – missing @
      { scenarioId: 'API_NEG_002', ac: 'AC2', type: 'negative', name: 'AC2 – Email missing @',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'invalidemailformat.com', ..._pairedPw() },
        expectedStatus: 400,
        expectedResponse: { error: 'Invalid email format' },
        tags: ['negative', 'AC2'] },
      // AC2 – missing domain
      { scenarioId: 'API_NEG_003', ac: 'AC2', type: 'negative', name: 'AC2 – Email missing domain',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'user@', ..._pairedPw() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' }, tags: ['negative', 'AC2'] },
      // AC2 – invalid format (spaces)
      { scenarioId: 'API_NEG_004', ac: 'AC2', type: 'negative', name: 'AC2 – Email contains spaces',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'user name@domain.com', ..._pairedPw() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' }, tags: ['negative', 'AC2'] },
      // AC2 – email exceeds 254 chars (246 'a's + '@test.com' = 255 chars total)
      { scenarioId: 'API_NEG_005', ac: 'AC2', type: 'negative', name: 'AC2 – Email exceeds 254 characters',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'a'.repeat(246) + '@test.com', ..._pairedPw() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' },
        metadata: { emailLength: 255, rule: 'Max 254 chars (RFC 5321)' },
        tags: ['negative', 'AC2'] },

      // AC3 – password < 8 chars (confirmPassword mirrors intentionally-bad password)
      { scenarioId: 'API_NEG_006', ac: 'AC3', type: 'negative', name: 'AC3 – Password too short (7 chars)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'Abc1@xy', confirmPassword: 'Abc1@xy' },
        expectedStatus: 400, expectedResponse: { error: 'Password must be at least 8 characters' }, tags: ['negative', 'AC3'] },
      // AC3 – no uppercase
      { scenarioId: 'API_NEG_007', ac: 'AC3', type: 'negative', name: 'AC3 – Password no uppercase',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'abc123@xyz', confirmPassword: 'abc123@xyz' },
        expectedStatus: 400, expectedResponse: { error: 'Password must contain at least one uppercase letter' }, tags: ['negative', 'AC3'] },
      // AC3 – no digit
      { scenarioId: 'API_NEG_008', ac: 'AC3', type: 'negative', name: 'AC3 – Password no digit',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'Abcdefg@', confirmPassword: 'Abcdefg@' },
        expectedStatus: 400, expectedResponse: { error: 'Password must contain at least one number' }, tags: ['negative', 'AC3'] },
      // AC3 – no special char
      { scenarioId: 'API_NEG_009', ac: 'AC3', type: 'negative', name: 'AC3 – Password no special character',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'Abcdefg1', confirmPassword: 'Abcdefg1' },
        expectedStatus: 400, expectedResponse: { error: 'Password must contain at least one special character' }, tags: ['negative', 'AC3'] },

      // AC4 – confirm password mismatch (only rule intentionally violated)
      { scenarioId: 'API_NEG_010', ac: 'AC4', type: 'negative', name: 'AC4 – Confirm password mismatch',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'ValidPass1@', confirmPassword: 'DifferentPass1@' },
        expectedStatus: 400, expectedResponse: { error: 'Password and Confirm Password do not match' }, tags: ['negative', 'AC4'] },
      // AC4 – confirm password blank
      { scenarioId: 'API_NEG_011', ac: 'AC4', type: 'negative', name: 'AC4 – Confirm password blank',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'ValidPass1@', confirmPassword: '' },
        expectedStatus: 400, expectedResponse: { error: 'Please confirm your password' }, tags: ['negative', 'AC4'] },

      // AC5 – duplicate email (password = confirmPassword so only uniqueness rule fires)
      { scenarioId: 'API_NEG_012', ac: 'AC5', type: 'negative', name: 'AC5 – Duplicate email (already registered)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'existing.customer@example.com', password: 'ValidPass1@', confirmPassword: 'ValidPass1@' },
        expectedStatus: 409, expectedResponse: { error: 'Email already registered' }, tags: ['negative', 'AC5'] },

      // AC6 – missing mandatory field (email)
      { scenarioId: 'API_NEG_013', ac: 'AC6', type: 'negative', name: 'AC6 – Missing email field',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { password: 'ValidPass1@', confirmPassword: 'ValidPass1@' },
        expectedStatus: 400, expectedResponse: { error: 'email is required' }, tags: ['negative', 'AC6'] },
      // AC6 – missing password
      { scenarioId: 'API_NEG_014', ac: 'AC6', type: 'negative', name: 'AC6 – Missing password field',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), confirmPassword: 'ValidPass1@' },
        expectedStatus: 400, expectedResponse: { error: 'password is required' }, tags: ['negative', 'AC6'] },
      // AC6 – empty body
      { scenarioId: 'API_NEG_015', ac: 'AC6', type: 'negative', name: 'AC6 – Empty request body',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: {},
        expectedStatus: 400, expectedResponse: { error: 'email is required' }, tags: ['negative', 'AC6'] },

      // AC7 – SQL injection in email (paired valid pw so only email rule fires)
      { scenarioId: 'API_NEG_016', ac: 'AC7', type: 'negative', name: 'AC7 – SQL injection in email',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: "'; DROP TABLE users;--", ..._pairedPw() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' }, tags: ['negative', 'security', 'AC7'] },
      // AC7 – XSS payload in email
      { scenarioId: 'API_NEG_017', ac: 'AC7', type: 'negative', name: 'AC7 – XSS payload in email',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: '<script>alert(1)</script>@test.com', ..._pairedPw() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' }, tags: ['negative', 'security', 'AC7'] },
      // AC7 – script injection in password (confirmPassword mirrors so only password rule fires)
      { scenarioId: 'API_NEG_018', ac: 'AC7', type: 'negative', name: 'AC7 – Script injection in password',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: '<script>alert(1)</script>', confirmPassword: '<script>alert(1)</script>' },
        expectedStatus: 400, expectedResponse: { error: 'Invalid input' }, tags: ['negative', 'security', 'AC7'] },
      // AC7 – malformed JSON body (note: tool sends as raw string, not object)
      { scenarioId: 'API_NEG_020', ac: 'AC7', type: 'negative', name: 'AC7 – Malformed JSON body',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: null,
        rawBody: '{"email":"abc@test.com"',   // deliberately unclosed
        expectedStatus: 400, expectedResponse: { error: 'Bad Request – malformed JSON' },
        description: 'Unclosed JSON object must return 400, not 500', tags: ['negative', 'security', 'AC7'] },

      // AC10 – rate limiting (paired valid pw so only rate rule fires)
      { scenarioId: 'API_NEG_019', ac: 'AC10', type: 'negative', name: 'AC10 – Rate limit exceeded (>100 req/min)',
        method: 'POST', endpoint: ENDPOINT, headers: { ...BASE_HEADERS, 'X-RateLimit-Override': 'exceed' },
        requestBody: { email: faker.internet.email().toLowerCase(), ..._pairedPw() },
        expectedStatus: 429, expectedResponse: { error: 'Too Many Requests' },
        description: 'Simulate >100 requests/minute from same client',
        tags: ['negative', 'performance', 'AC10'] },
    ];

    // ── Boundary scenarios ─────────────────────────────────────────────────────
    // Rule: all 201-expected records MUST have password === confirmPassword.
    // Rule: all 400-expected records with a bad password MUST still have
    //       confirmPassword mirror the same bad value (so AC4 is not triggered).
    const bv_email254 = 'a'.repeat(245) + '@test.com';  // 245 + 9 = 254 chars ✓
    const bv_email255 = 'a'.repeat(246) + '@test.com';  // 246 + 9 = 255 chars ✗
    const _bvPw = () => { const p = _validPassword(); return { password: p, confirmPassword: p }; };
    const boundaryCases = [
      // Password min boundary: exactly 8 chars, password === confirmPassword
      { scenarioId: 'API_BV_001', ac: 'AC3', type: 'boundary', name: 'BV – Password exactly 8 chars (min boundary)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'Abc1@xyz', confirmPassword: 'Abc1@xyz' },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Boundary: password at minimum valid length (8)', tags: ['boundary', 'AC3'] },
      // Password just below min: 7 chars, confirmPassword mirrors bad value
      { scenarioId: 'API_BV_002', ac: 'AC3', type: 'boundary', name: 'BV – Password 7 chars (below min)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'Abc1@xy', confirmPassword: 'Abc1@xy' },
        expectedStatus: 400, expectedResponse: { error: 'Password must be at least 8 characters' },
        description: 'Boundary: one char below minimum length (7)', tags: ['boundary', 'AC3'] },
      // Email max length: exactly 254 chars → must be accepted (201)
      { scenarioId: 'API_BV_003', ac: 'AC2', type: 'boundary', name: 'BV – Email exactly 254 characters (max boundary)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: bv_email254, ..._bvPw() },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Boundary: email at maximum valid length (254 chars)',
        metadata: { emailLength: bv_email254.length },
        tags: ['boundary', 'AC2'] },
      // Email at 255 chars (one over max) → must be rejected (400)
      { scenarioId: 'API_BV_004', ac: 'AC2', type: 'boundary', name: 'BV – Email 255 characters (one over max)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: bv_email255, ..._bvPw() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' },
        description: 'Boundary: email one character over max length (255 chars)',
        metadata: { emailLength: bv_email255.length },
        tags: ['boundary', 'AC2'] },
      // Password = 9 chars (one above minimum) → must be accepted
      { scenarioId: 'API_BV_005', ac: 'AC3', type: 'boundary', name: 'BV – Password 9 chars (one above min)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'Abc1@xyz9', confirmPassword: 'Abc1@xyz9' },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Boundary: one char above minimum (9) – must be accepted', tags: ['boundary', 'AC3'] },
      // Email = 1 char local part (minimum non-blank) → must be accepted
      { scenarioId: 'API_BV_006', ac: 'AC2', type: 'boundary', name: 'BV – Email with 1-char local part (minimum)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'a@test.com', ..._bvPw() },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Boundary: minimum-length local part (single char) – RFC 5321 compliant', tags: ['boundary', 'AC2'] },
    ];

    // ── Edge cases ─────────────────────────────────────────────────────────────
    // Rule: all 201-expected edge scenarios have password === confirmPassword.
    const _ecPw = () => { const p = _validPassword(); return { password: p, confirmPassword: p }; };
    const edgeCases = [
      // AC2 – positive RFC-valid email variants (Issue #5)
      { scenarioId: 'API_EC_P01', ac: 'AC2', type: 'edge', name: 'AC2-POS-001 – Plus-tag email (RFC 5321)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'user+tag@gmail.com', ..._ecPw() },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Plus-tag addressing must be accepted per RFC 5321', tags: ['edge', 'positive', 'AC2'] },
      { scenarioId: 'API_EC_P02', ac: 'AC2', type: 'edge', name: 'AC2-POS-002 – Subdomain email',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'user@mail.company.com', ..._ecPw() },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Subdomain email address is RFC 5321 compliant', tags: ['edge', 'positive', 'AC2'] },
      { scenarioId: 'API_EC_P03', ac: 'AC2', type: 'edge', name: 'AC2-POS-003 – Uppercase email (case-insensitive)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'User.Name@Domain.COM', ..._ecPw() },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Email comparison must be case-insensitive per RFC 5321', tags: ['edge', 'positive', 'AC2'] },
      { scenarioId: 'API_EC_P04', ac: 'AC2', type: 'edge', name: 'AC2-POS-004 – Underscore in local part',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'user_name@test.com', ..._ecPw() },
        expectedStatus: 201, expectedResponse: { message: 'Account created successfully' },
        description: 'Underscore is a valid local-part character per RFC 5321', tags: ['edge', 'positive', 'AC2'] },

      // AC1 – extremely long password (password === confirmPassword)
      { scenarioId: 'API_EC_001', ac: 'AC7', type: 'edge', name: 'Edge – Extremely long password (1000 chars)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'A1@' + 'x'.repeat(997), confirmPassword: 'A1@' + 'x'.repeat(997) },
        expectedStatus: 201,
        description: 'System must handle very long passwords without crashing', tags: ['edge', 'AC7'] },

      // AC8 – response contract (password === confirmPassword → 201)
      { scenarioId: 'API_EC_002', ac: 'AC8', type: 'edge', name: 'AC8 – Response contract: customerId + message present',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 201,
        expectedResponseSchema: {
          type: 'object', required: ['customerId', 'message'],
          properties: {
            customerId: { type: 'string', pattern: '^CUST\\d+$' },
            message:    { type: 'string', enum: ['Account created successfully'] },
          },
        },
        description: 'Response must always contain customerId (string) and message', tags: ['contract', 'AC8'] },

      // AC8 – contract violation: missing customerId
      { scenarioId: 'API_EC_003', ac: 'AC8', type: 'edge', name: 'AC8 – Contract violation: customerId missing',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 201,
        contractAssertion: 'response.customerId must be present and match /^CUST\\d+$/',
        description: 'Verify server never returns 201 without customerId', tags: ['contract', 'AC8'] },

      // AC8 – contract violation: customerId as number instead of string
      { scenarioId: 'API_EC_004', ac: 'AC8', type: 'edge', name: 'AC8 – Contract violation: customerId must be string not number',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 201,
        contractAssertion: 'typeof response.customerId === "string"',
        description: 'customerId must be a string (e.g. "CUST10001"), never a numeric type', tags: ['contract', 'AC8'] },

      // AC9 – performance (valid payload: password === confirmPassword)
      { scenarioId: 'API_EC_005', ac: 'AC9', type: 'edge', name: 'AC9 – Response time < 2 seconds',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 201,
        performanceThresholdMs: 2000,
        description: 'Valid registration must respond within 2 seconds under normal load', tags: ['performance', 'AC9'] },

      // Authorization tests
      { scenarioId: 'API_EC_006', ac: 'AC1', type: 'edge', name: 'Auth – Missing Authorization header (public endpoint)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 201,
        description: 'Register endpoint is public; no token required', tags: ['edge', 'auth'] },
      { scenarioId: 'API_EC_007', ac: 'AC1', type: 'edge', name: 'Auth – Expired JWT token',
        method: 'POST', endpoint: ENDPOINT,
        headers: { ...BASE_HEADERS, Authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.expired.sig' },
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 401,
        description: 'Expired token should return 401 if auth is enforced', tags: ['edge', 'auth'] },
      { scenarioId: 'API_EC_008', ac: 'AC1', type: 'edge', name: 'Auth – Invalid / malformed token',
        method: 'POST', endpoint: ENDPOINT,
        headers: { ...BASE_HEADERS, Authorization: 'Bearer notavalidtoken' },
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 401,
        description: 'Malformed token should return 401', tags: ['edge', 'auth'] },

      // Content-Type tests
      { scenarioId: 'API_EC_009', ac: 'AC7', type: 'edge', name: 'Content-Type – text/plain should return 415',
        method: 'POST', endpoint: ENDPOINT,
        headers: { 'Content-Type': 'text/plain' },
        requestBody: 'email=user@test.com&password=ValidPass1@&confirmPassword=ValidPass1@',
        expectedStatus: 415, expectedResponse: { error: 'Unsupported Media Type' },
        description: 'Non-JSON Content-Type must return 415', tags: ['edge', 'content-type', 'AC7'] },
      { scenarioId: 'API_EC_010', ac: 'AC7', type: 'edge', name: 'Content-Type – application/xml should return 415',
        method: 'POST', endpoint: ENDPOINT,
        headers: { 'Content-Type': 'application/xml' },
        requestBody: '<registration><email>user@test.com</email></registration>',
        expectedStatus: 415, expectedResponse: { error: 'Unsupported Media Type' },
        description: 'XML Content-Type must return 415', tags: ['edge', 'content-type', 'AC7'] },
      { scenarioId: 'API_EC_011', ac: 'AC7', type: 'edge', name: 'Content-Type – missing Content-Type header',
        method: 'POST', endpoint: ENDPOINT,
        headers: {},
        requestBody: { email: faker.internet.email().toLowerCase(), ..._ecPw() },
        expectedStatus: 415,
        description: 'Missing Content-Type should return 415', tags: ['edge', 'content-type', 'AC7'] },
    ];

    // ── Auth scenarios ────────────────────────────────────────────────────────
    const authScenarios = [
      { type: 'no_auth',    description: 'No Authorization header (optional for public register endpoint)', header: null, expectedNote: 'Register endpoint is typically public – 401 only if token is explicitly required' },
      { type: 'bearer_token', description: 'Valid Bearer token (if auth is enforced)', header: `Bearer ${faker.string.alphanumeric(40)}`, expectedStatus: 201 },
      { type: 'invalid_token', description: 'Invalid Bearer token', header: 'Bearer invalid_token_xyz', expectedStatus: 401 },
    ];

    // ── Contract tests ────────────────────────────────────────────────────────
    const contractTests = [
      {
        resource: 'POST /api/v1/customers/register',
        description: 'AC8 – Full request/response contract schema',
        requestContract: {
          type: 'object',
          required: ['email', 'password', 'confirmPassword'],
          properties: {
            email:           { type: 'string', format: 'email', maxLength: 254, description: 'Registered email; must be unique' },
            password:        { type: 'string', minLength: 8,    description: 'Must contain uppercase, digit, special char' },
            confirmPassword: { type: 'string', minLength: 8,    description: 'Must exactly match password' },
          },
          additionalProperties: false,
        },
        responseContract: {
          '201': {
            type: 'object',
            required: ['customerId', 'message'],
            properties: {
              customerId: { type: 'string', pattern: '^CUST\\d+$', description: 'Server-generated unique customer ID' },
              message:    { type: 'string', enum: ['Account created successfully'] },
            },
            additionalProperties: false,
            violations: [
              { case: 'missing customerId',          assertion: 'customerId must be present', expectedBehaviour: 'Fail – customerId is required per AC8' },
              { case: 'customerId as number',        assertion: 'typeof customerId === "string"', expectedBehaviour: 'Fail – must be string not integer' },
              { case: 'message missing',             assertion: 'message must be present', expectedBehaviour: 'Fail – message is required per AC8' },
              { case: 'extra unexpected field',      assertion: 'no extra top-level keys', expectedBehaviour: 'Warn – strictness depends on API policy; document decision' },
            ],
          },
          '400': {
            type: 'object', required: ['error'],
            properties: { error: { type: 'string' } },
          },
          '409': {
            type: 'object', required: ['error'],
            properties: { error: { type: 'string', enum: ['Email already registered'] } },
          },
          '415': {
            type: 'object', required: ['error'],
            properties: { error: { type: 'string' } },
          },
          '429': {
            type: 'object', required: ['error'],
            properties: { error: { type: 'string' } },
          },
        },
      },
    ];

    return { scenarios, negativeScenarios, boundaryCases, edgeCases, authScenarios, contractTests };
  }

  // ── EventHub Login API (Story: QA-AUTH-002) ─────────────────────────────────
  /**
   * Generates all API test data for POST /api/v1/auth/login.
   * Covers AC1–AC6: happy-path, invalid credentials, account lockout,
   * session management, remember-me, security.
   */
  _generateLoginApiData(recordCount) {
    const ENDPOINT     = '/api/v1/auth/login';
    const BASE_HEADERS = { 'Content-Type': 'application/json' };

    const _validPassword = () =>
      faker.string.alpha({ length: 2, casing: 'upper' }) +
      faker.string.numeric(2) +
      '!' +
      faker.string.alphanumeric(4);

    // ── AC1: Happy-path positive scenarios ────────────────────────────────────
    const scenarios = Array.from({ length: Math.max(recordCount, 1) }, (_, i) => {
      const sessionId = faker.string.uuid();
      return {
        scenarioId:  `LGN_TC_${String(i + 1).padStart(3, '0')}`,
        ac:          'AC1',
        type:        'positive',
        name:        `AC1 – Successful Login (record ${i + 1})`,
        method:      'POST',
        endpoint:    ENDPOINT,
        headers:     BASE_HEADERS,
        requestBody: {
          email:      faker.internet.email().toLowerCase(),
          password:   _validPassword(),
          rememberMe: i % 2 === 0,
        },
        expectedStatus:   200,
        expectedResponse: {
          sessionId,
          token:   `Bearer ${faker.string.alphanumeric(40)}`,
          message: 'Login successful',
          expiresIn: 1800,
        },
        tags: ['smoke', 'regression', 'AC1'],
      };
    });

    // ── Negative scenarios ────────────────────────────────────────────────────
    const negativeScenarios = [
      // AC2 – Email validation
      { scenarioId: 'LGN_NEG_001', ac: 'AC2', type: 'negative', name: 'AC2 – Blank email',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: '', password: _validPassword() },
        expectedStatus: 400, expectedResponse: { error: 'Email ID cannot be blank' }, tags: ['negative', 'AC2'] },
      { scenarioId: 'LGN_NEG_002', ac: 'AC2', type: 'negative', name: 'AC2 – Invalid email format',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'notvalid.com', password: _validPassword() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' }, tags: ['negative', 'AC2'] },
      { scenarioId: 'LGN_NEG_003', ac: 'AC2', type: 'negative', name: 'AC2 – Unregistered email',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'ghost@eventhub.com', password: _validPassword() },
        expectedStatus: 401, expectedResponse: { error: 'Invalid credentials' }, tags: ['negative', 'AC2'] },

      // AC3 – Password validation
      { scenarioId: 'LGN_NEG_004', ac: 'AC3', type: 'negative', name: 'AC3 – Blank password',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: '' },
        expectedStatus: 400, expectedResponse: { error: 'Password cannot be blank' }, tags: ['negative', 'AC3'] },
      { scenarioId: 'LGN_NEG_005', ac: 'AC3', type: 'negative', name: 'AC3 – Wrong password',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'registered@eventhub.com', password: 'WrongPass1@' },
        expectedStatus: 401, expectedResponse: { error: 'Invalid credentials' }, tags: ['negative', 'AC3'] },
      { scenarioId: 'LGN_NEG_006', ac: 'AC3', type: 'negative', name: 'AC3 – Password wrong case',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'registered@eventhub.com', password: 'CORRECTPASSWORD1@' },
        expectedStatus: 401, expectedResponse: { error: 'Invalid credentials' }, tags: ['negative', 'AC3'] },

      // AC4 – Account lockout
      { scenarioId: 'LGN_NEG_007', ac: 'AC4', type: 'negative', name: 'AC4 – 5th failed attempt triggers lockout',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'locked.user@eventhub.com', password: 'WrongPass5@' },
        expectedStatus: 423, expectedResponse: { error: 'Account locked. Too many failed attempts.' },
        description: 'Simulate 5th consecutive failed login – account locks',
        tags: ['negative', 'security', 'AC4'] },
      { scenarioId: 'LGN_NEG_008', ac: 'AC4', type: 'negative', name: 'AC4 – Login on locked account',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'already.locked@eventhub.com', password: _validPassword() },
        expectedStatus: 423, expectedResponse: { error: 'Account locked. Reset password or try after 30 minutes.' },
        tags: ['negative', 'AC4'] },

      // AC5 – Session expired / invalid token
      { scenarioId: 'LGN_NEG_009', ac: 'AC5', type: 'negative', name: 'AC5 – Expired JWT token on protected route',
        method: 'GET', endpoint: '/api/v1/events',
        headers: { ...BASE_HEADERS, Authorization: 'Bearer expired_token_xyz_000' },
        requestBody: null,
        expectedStatus: 401, expectedResponse: { error: 'Session expired. Please log in again.' },
        tags: ['negative', 'session', 'AC5'] },
      { scenarioId: 'LGN_NEG_010', ac: 'AC5', type: 'negative', name: 'AC5 – No auth token on protected route',
        method: 'GET', endpoint: '/api/v1/events',
        headers: BASE_HEADERS, requestBody: null,
        expectedStatus: 401, expectedResponse: { error: 'Authorization required' },
        tags: ['negative', 'session', 'AC5'] },

      // Security
      { scenarioId: 'LGN_NEG_011', ac: 'AC3', type: 'negative', name: 'Security – SQL injection in email',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: "admin'--@test.com", password: _validPassword() },
        expectedStatus: 400, expectedResponse: { error: 'Invalid email format' }, tags: ['negative', 'security'] },
      { scenarioId: 'LGN_NEG_012', ac: 'AC3', type: 'negative', name: 'Security – XSS in password',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: '<script>alert(1)</script>' },
        expectedStatus: 401, expectedResponse: { error: 'Invalid credentials' }, tags: ['negative', 'security'] },
    ];

    // ── Boundary cases ────────────────────────────────────────────────────────
    const boundaryCases = [
      { scenarioId: 'LGN_BV_001', ac: 'AC4', type: 'boundary', name: 'BV – 1st failed attempt (no lock)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: 'Wrong1@' },
        expectedStatus: 401, expectedResponse: { error: 'Invalid credentials', attemptsRemaining: 4 },
        description: 'First failure – no lockout, counter starts', tags: ['boundary', 'AC4'] },
      { scenarioId: 'LGN_BV_002', ac: 'AC4', type: 'boundary', name: 'BV – 4th failed attempt (1 remaining)',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'almost.locked@eventhub.com', password: 'WrongPass4@' },
        expectedStatus: 401, expectedResponse: { error: 'Invalid credentials', attemptsRemaining: 1 },
        description: 'Fourth failure – warn user 1 attempt left', tags: ['boundary', 'AC4'] },
      { scenarioId: 'LGN_BV_003', ac: 'AC5', type: 'boundary', name: 'BV – Token accessed at exactly 30 min (expire boundary)',
        method: 'GET', endpoint: '/api/v1/events',
        headers: { ...BASE_HEADERS, Authorization: 'Bearer boundary_token_30min' },
        requestBody: null,
        expectedStatus: 401, expectedResponse: { error: 'Session expired' },
        description: 'Boundary: token expires at exactly 30 min', tags: ['boundary', 'AC5'] },
      { scenarioId: 'LGN_BV_004', ac: 'AC5', type: 'boundary', name: 'BV – Token accessed at 29:59 (still valid)',
        method: 'GET', endpoint: '/api/v1/events',
        headers: { ...BASE_HEADERS, Authorization: 'Bearer boundary_token_2999' },
        requestBody: null,
        expectedStatus: 200, expectedResponse: { message: 'OK' },
        description: 'Boundary: token 1 second before expiry – should still be valid', tags: ['boundary', 'AC5'] },
    ];

    // ── Edge cases ────────────────────────────────────────────────────────────
    const edgeCases = [
      { scenarioId: 'LGN_EC_001', ac: 'AC1', type: 'edge', name: 'Edge – Login with email in uppercase',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'USER@EVENTHUB.COM', password: _validPassword() },
        expectedStatus: 200, expectedResponse: { message: 'Login successful' },
        description: 'Email comparison must be case-insensitive', tags: ['edge', 'AC1'] },
      { scenarioId: 'LGN_EC_002', ac: 'AC6', type: 'edge', name: 'Edge – Remember Me token lifetime check',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: faker.internet.email().toLowerCase(), password: _validPassword(), rememberMe: true },
        expectedStatus: 200, expectedResponse: { expiresIn: 2592000 },
        description: 'rememberMe=true must return token with 30-day expiry (2592000 seconds)', tags: ['edge', 'AC6'] },
      { scenarioId: 'LGN_EC_003', ac: 'AC4', type: 'edge', name: 'Edge – Unlock after lockout window',
        method: 'POST', endpoint: ENDPOINT, headers: BASE_HEADERS,
        requestBody: { email: 'post.lockout@eventhub.com', password: _validPassword() },
        expectedStatus: 200, expectedResponse: { message: 'Login successful' },
        description: 'Account must auto-unlock 30 min after lockout', tags: ['edge', 'AC4'] },
      { scenarioId: 'LGN_EC_004', ac: 'AC5', type: 'edge', name: 'Edge – Logout invalidates token immediately',
        method: 'POST', endpoint: '/api/v1/auth/logout',
        headers: { ...BASE_HEADERS, Authorization: `Bearer ${faker.string.alphanumeric(40)}` },
        requestBody: null,
        expectedStatus: 200, expectedResponse: { message: 'Logged out successfully' },
        description: 'Logout endpoint must revoke token on server-side', tags: ['edge', 'AC5'] },
    ];

    // ── Auth scenarios ────────────────────────────────────────────────────────
    const authScenarios = [
      { type: 'no_auth',       description: 'Login endpoint itself is public – no token needed',        header: null,                                    expectedNote: 'POST /login is unauthenticated' },
      { type: 'bearer_token',  description: 'Protected route with valid Bearer token post-login',        header: `Bearer ${faker.string.alphanumeric(40)}`, expectedStatus: 200 },
      { type: 'invalid_token', description: 'Protected route with invalid Bearer token',                 header: 'Bearer invalid_xyz_token',               expectedStatus: 401 },
    ];

    // ── Contract tests ────────────────────────────────────────────────────────
    const contractTests = [
      {
        resource: 'POST /api/v1/auth/login',
        description: 'AC1 – Login success response contract',
        requestContract: {
          type: 'object', required: ['email', 'password'],
          properties: {
            email:      { type: 'string', format: 'email' },
            password:   { type: 'string', minLength: 1 },
            rememberMe: { type: 'boolean' },
          },
        },
        responseContract: {
          '200': { type: 'object', required: ['sessionId', 'token', 'message', 'expiresIn'],
                   properties: { sessionId: { type: 'string' }, token: { type: 'string' }, message: { type: 'string' }, expiresIn: { type: 'number' } } },
          '400': { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
          '401': { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
          '423': { type: 'object', required: ['error'], properties: { error: { type: 'string' } } },
        },
      },
    ];

    return { scenarios, negativeScenarios, boundaryCases, edgeCases, authScenarios, contractTests };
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
