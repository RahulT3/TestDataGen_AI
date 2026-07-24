'use strict';

const logger = require('../utils/logger');

/**
 * Agent 7 – Business Rule Analysis Agent
 *
 * Responsibility: Analyse entity definitions and acceptance criteria from Agent 6
 * to extract validation rules, mandatory-field constraints, and generate a full
 * positive / negative / boundary / edge-case scenario matrix.
 *
 * Outputs:
 *   - validationRules[]   : field-level rules with rule type and threshold
 *   - mandatoryFields[]   : fields that must always be present
 *   - scenarioMatrix[]    : expanded test scenario objects ready for data generation
 *   - ruleViolationCases[]: pre-built negative payloads that break each rule
 */
class Agent7_BusinessRuleAnalysisAgent {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent7_BusinessRuleAnalysisAgent';
  }

  /**
   * @param {object} input
   * @param {object}  input.requirementAnalysis  - Output from Agent 6
   * @param {string}  input.domain
   * @returns {Promise<object>}
   */
  async analyze(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Analysing business rules`);

    const { requirementAnalysis = {}, domain = 'generic' } = input;

    // EventHub Login (QA-AUTH-002): bypass entity-derived rules and return story-accurate rule set.
    if (domain === 'eventhub_login' || domain === 'login') {
      const result = {
        ...this._loginBusinessRules(domain),
        domain,
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };
      logger.info(`[${this.name}] Login domain – returning QA-AUTH-002 rule set (${result.validationRules.length} rules, ${result.scenarioMatrix.length} scenarios)`);
      return result;
    }

    // EventHub / registration: bypass entity-derived rules entirely and return
    // the story-accurate QA-AUTH-001 rule set directly.
    if (domain === 'eventhub' || domain === 'registration') {
      const result = {
        ...this._registrationBusinessRules(domain),
        domain,
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };
      logger.info(`[${this.name}] Registration domain – returning QA-AUTH-001 rule set (${result.validationRules.length} rules, ${result.scenarioMatrix.length} scenarios)`);
      return result;
    }

    try {
      const prompt = this._buildPrompt(requirementAnalysis, domain);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.2 });
      let parsed;
      try {
        parsed = this.llm.parseJSON(response);
      } catch {
        parsed = this._fallback(requirementAnalysis, domain);
      }

      const result = {
        ...parsed,
        domain,
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Extracted ${result.validationRules?.length || 0} rules, ${result.scenarioMatrix?.length || 0} scenarios`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  _buildPrompt(requirementAnalysis, domain) {
    const entities = requirementAnalysis.entities || [];
    const ac = requirementAnalysis.acceptanceCriteria || [];
    return `You are a QA architect specialising in business rule extraction.
Domain: ${domain}
Entities: ${JSON.stringify(entities.map(e => ({ name: e.name, attributes: e.attributes })), null, 2)}
Acceptance Criteria: ${JSON.stringify(ac, null, 2)}

Extract all validation rules and return JSON:
{
  "validationRules": [
    {
      "ruleId": "BR_001",
      "entity": "<EntityName>",
      "field": "<fieldName>",
      "ruleType": "mandatory|unique|format|range|enum|length|regex|referential",
      "constraint": "<description or value>",
      "errorMessage": "<user-facing error>",
      "severity": "critical|high|medium|low"
    }
  ],
  "mandatoryFields": { "<EntityName>": ["<field1>", "<field2>"] },
  "scenarioMatrix": [
    {
      "scenarioId": "SC_001",
      "type": "positive|negative|boundary|edge",
      "rule": "BR_001",
      "description": "",
      "inputData": {},
      "expectedResult": { "status": 200, "message": "" }
    }
  ],
  "ruleViolationCases": [
    {
      "ruleId": "BR_001",
      "violationType": "missing|invalid|overflow|underflow|duplicate|wrong_format",
      "payload": {},
      "expectedHttpStatus": 422
    }
  ]
}`;
  }

  _fallback(requirementAnalysis, domain) {
    const entities = requirementAnalysis.entities || [];
    const validationRules = [];
    const mandatoryFields = {};
    const scenarioMatrix = [];
    const ruleViolationCases = [];
    let ruleIdx = 1;
    let scenarioIdx = 1;

    for (const entity of entities) {
      mandatoryFields[entity.name] = [];
      for (const attr of (entity.attributes || [])) {
        // Mandatory rule
        if (attr.required) {
          mandatoryFields[entity.name].push(attr.name);
          const ruleId = `BR_${String(ruleIdx++).padStart(3, '0')}`;
          validationRules.push({
            ruleId,
            entity: entity.name,
            field: attr.name,
            ruleType: 'mandatory',
            constraint: 'Field must not be null or empty',
            errorMessage: `${attr.name} is required`,
            severity: 'critical',
          });
          scenarioMatrix.push({
            scenarioId: `SC_${String(scenarioIdx++).padStart(3, '0')}`,
            type: 'negative',
            rule: ruleId,
            description: `Submit ${entity.name} without ${attr.name}`,
            inputData: { [attr.name]: null },
            expectedResult: { status: 422, message: `${attr.name} is required` },
          });
          ruleViolationCases.push({
            ruleId,
            violationType: 'missing',
            payload: { [attr.name]: null },
            expectedHttpStatus: 422,
          });
        }

        // Unique rule
        if (attr.unique) {
          const ruleId = `BR_${String(ruleIdx++).padStart(3, '0')}`;
          validationRules.push({
            ruleId,
            entity: entity.name,
            field: attr.name,
            ruleType: 'unique',
            constraint: 'Value must be unique across all records',
            errorMessage: `${attr.name} already exists`,
            severity: 'critical',
          });
          ruleViolationCases.push({
            ruleId,
            violationType: 'duplicate',
            payload: { [attr.name]: 'DUPLICATE_VALUE' },
            expectedHttpStatus: 409,
          });
        }

        // Format rules by type
        if (attr.type === 'email') {
          const ruleId = `BR_${String(ruleIdx++).padStart(3, '0')}`;
          validationRules.push({ ruleId, entity: entity.name, field: attr.name, ruleType: 'format', constraint: 'Must match RFC 5321 email format', errorMessage: 'Invalid email format', severity: 'high' });
          ruleViolationCases.push({ ruleId, violationType: 'wrong_format', payload: { [attr.name]: 'not-an-email' }, expectedHttpStatus: 422 });
        }
        if (attr.type === 'number') {
          const ruleId = `BR_${String(ruleIdx++).padStart(3, '0')}`;
          validationRules.push({ ruleId, entity: entity.name, field: attr.name, ruleType: 'range', constraint: 'Must be a finite non-negative number', errorMessage: `${attr.name} must be a valid number`, severity: 'high' });
          scenarioMatrix.push({ scenarioId: `SC_${String(scenarioIdx++).padStart(3, '0')}`, type: 'boundary', rule: ruleId, description: `${attr.name} = 0 (minimum boundary)`, inputData: { [attr.name]: 0 }, expectedResult: { status: 200, message: 'OK' } });
          scenarioMatrix.push({ scenarioId: `SC_${String(scenarioIdx++).padStart(3, '0')}`, type: 'negative', rule: ruleId, description: `${attr.name} = -1 (below minimum)`, inputData: { [attr.name]: -1 }, expectedResult: { status: 422, message: 'Value out of range' } });
          ruleViolationCases.push({ ruleId, violationType: 'underflow', payload: { [attr.name]: -9999999 }, expectedHttpStatus: 422 });
        }
        if (attr.type === 'string' && !attr.type.includes('uuid')) {
          const ruleId = `BR_${String(ruleIdx++).padStart(3, '0')}`;
          validationRules.push({ ruleId, entity: entity.name, field: attr.name, ruleType: 'length', constraint: 'Max 255 characters', errorMessage: `${attr.name} must not exceed 255 characters`, severity: 'medium' });
          scenarioMatrix.push({ scenarioId: `SC_${String(scenarioIdx++).padStart(3, '0')}`, type: 'boundary', rule: ruleId, description: `${attr.name} = 255 chars (max boundary)`, inputData: { [attr.name]: 'A'.repeat(255) }, expectedResult: { status: 200, message: 'OK' } });
          scenarioMatrix.push({ scenarioId: `SC_${String(scenarioIdx++).padStart(3, '0')}`, type: 'negative', rule: ruleId, description: `${attr.name} = 256 chars (overflow)`, inputData: { [attr.name]: 'A'.repeat(256) }, expectedResult: { status: 422, message: 'Value too long' } });
        }
      }
    }

    // Add positive scenario
    scenarioMatrix.unshift({
      scenarioId: `SC_${String(scenarioIdx++).padStart(3, '0')}`,
      type: 'positive',
      rule: null,
      description: 'Happy-path: all valid data, all required fields present',
      inputData: {},
      expectedResult: { status: 201, message: 'Record created successfully' },
    });

    // Domain-specific rules
    const domainRules = this._domainSpecificRules(domain, ruleIdx);
    validationRules.push(...domainRules);

    return { validationRules, mandatoryFields, scenarioMatrix, ruleViolationCases };
  }

  _domainSpecificRules(domain, startIdx) {
    let i = startIdx;
    const id = () => `BR_${String(i++).padStart(3, '0')}`;
    const rules = {
      // ── EventHub / Registration (Story QA-AUTH-001) ──────────────────────
      eventhub: null,    // handled below via full override
      registration: null,
      banking: [
        { ruleId: id(), entity: 'Account', field: 'balance', ruleType: 'range', constraint: 'Balance must be >= 0 for savings accounts', errorMessage: 'Insufficient balance', severity: 'critical' },
        { ruleId: id(), entity: 'Transaction', field: 'amount', ruleType: 'range', constraint: 'Transaction amount must be > 0', errorMessage: 'Transaction amount must be positive', severity: 'critical' },
        { ruleId: id(), entity: 'Customer', field: 'dateOfBirth', ruleType: 'range', constraint: 'Customer must be at least 18 years old', errorMessage: 'Customer must be 18+', severity: 'high' },
      ],
      healthcare: [
        { ruleId: id(), entity: 'Patient', field: 'dateOfBirth', ruleType: 'range', constraint: 'Patient DOB must be in the past', errorMessage: 'Invalid date of birth', severity: 'critical' },
        { ruleId: id(), entity: 'Appointment', field: 'scheduledDate', ruleType: 'range', constraint: 'Appointment date must be in the future', errorMessage: 'Cannot schedule past appointment', severity: 'high' },
      ],
      ecommerce: [
        { ruleId: id(), entity: 'Product', field: 'price', ruleType: 'range', constraint: 'Price must be > 0', errorMessage: 'Product price must be positive', severity: 'critical' },
        { ruleId: id(), entity: 'Product', field: 'stock', ruleType: 'range', constraint: 'Stock must be >= 0', errorMessage: 'Invalid stock quantity', severity: 'high' },
        { ruleId: id(), entity: 'Order', field: 'totalAmount', ruleType: 'range', constraint: 'Total must be > 0', errorMessage: 'Order total must be positive', severity: 'critical' },
      ],
    };
    return rules[domain] || [
      { ruleId: id(), entity: 'Entity', field: 'name', ruleType: 'mandatory', constraint: 'Name must not be empty', errorMessage: 'Name is required', severity: 'high' },
    ];
  }

  /**
   * Return the complete, story-accurate business rule set for Story QA-AUTH-001
   * (EventHub Create Account). This completely replaces the entity-derived fallback
   * so the Business Rules tab shows only registration-relevant rules.
   */
  _registrationBusinessRules(domain) {
    return {
      validationRules: [
        // AC2 – Email mandatory
        { ruleId: 'BR_001', entity: 'Registration', field: 'email', ruleType: 'mandatory',
          constraint: 'Email ID cannot be blank', errorMessage: 'Error: Email ID cannot be blank', severity: 'critical' },
        // AC2 – Email format
        { ruleId: 'BR_002', entity: 'Registration', field: 'email', ruleType: 'format',
          constraint: 'Must be a valid RFC 5321 email address', errorMessage: 'Error: Invalid email format', severity: 'critical' },
        // AC5 – Email unique
        { ruleId: 'BR_003', entity: 'Registration', field: 'email', ruleType: 'unique',
          constraint: 'Email must not already be registered', errorMessage: 'Error: Email already registered', severity: 'critical' },
        // AC3 – Password mandatory
        { ruleId: 'BR_004', entity: 'Registration', field: 'password', ruleType: 'mandatory',
          constraint: 'Password cannot be blank', errorMessage: 'Error: Password cannot be blank', severity: 'critical' },
        // AC3 – Password minimum length
        { ruleId: 'BR_005', entity: 'Registration', field: 'password', ruleType: 'length',
          constraint: 'Password must be at least 8 characters', errorMessage: 'Error: Password must be at least 8 characters', severity: 'critical' },
        // AC3 – Password uppercase
        { ruleId: 'BR_006', entity: 'Registration', field: 'password', ruleType: 'regex',
          constraint: 'Must contain at least one uppercase letter (A–Z)', errorMessage: 'Error: Password must contain at least one uppercase letter', severity: 'high' },
        // AC3 – Password number
        { ruleId: 'BR_007', entity: 'Registration', field: 'password', ruleType: 'regex',
          constraint: 'Must contain at least one number (0–9)', errorMessage: 'Error: Password must contain at least one number', severity: 'high' },
        // AC3 – Password special char
        { ruleId: 'BR_008', entity: 'Registration', field: 'password', ruleType: 'regex',
          constraint: 'Must contain at least one special character (!@#$%^&*…)', errorMessage: 'Error: Password must contain at least one special character', severity: 'high' },
        // AC4 – Confirm password match
        { ruleId: 'BR_009', entity: 'Registration', field: 'confirmPassword', ruleType: 'match',
          constraint: 'Confirm Password must exactly match Password (case-sensitive, no whitespace trimming)', errorMessage: 'Error: Password and Confirm Password do not match', severity: 'critical' },
        // AC4 – Confirm password mandatory
        { ruleId: 'BR_010', entity: 'Registration', field: 'confirmPassword', ruleType: 'mandatory',
          constraint: 'Confirm Password cannot be blank when Password is provided', errorMessage: 'Error: Please confirm your password', severity: 'critical' },
      ],
      mandatoryFields: {
        Registration: ['email', 'password', 'confirmPassword'],
      },
      scenarioMatrix: [
        // AC1 – positive
        { scenarioId: 'SC_001', type: 'positive', rule: null, ac: 'AC1',
          description: 'Valid email + valid password + matching confirmPassword → account created',
          inputData: { email: 'user@example.com', password: 'ValidPass1@', confirmPassword: 'ValidPass1@' },
          expectedResult: { status: 201, message: 'Account created successfully' } },
        // AC2 – negatives
        { scenarioId: 'SC_002', type: 'negative', rule: 'BR_001', ac: 'AC2',
          description: 'Blank email field',
          inputData: { email: '' },
          expectedResult: { status: 422, message: 'Error: Email ID cannot be blank' } },
        { scenarioId: 'SC_003', type: 'negative', rule: 'BR_002', ac: 'AC2',
          description: 'Invalid email format – missing @',
          inputData: { email: 'invalidemailformat.com' },
          expectedResult: { status: 422, message: 'Error: Invalid email format' } },
        { scenarioId: 'SC_004', type: 'negative', rule: 'BR_002', ac: 'AC2',
          description: 'Invalid email format – missing domain',
          inputData: { email: 'user@' },
          expectedResult: { status: 422, message: 'Error: Invalid email format' } },
        { scenarioId: 'SC_005', type: 'negative', rule: 'BR_002', ac: 'AC2',
          description: 'Invalid email format – spaces in email',
          inputData: { email: 'user name@domain.com' },
          expectedResult: { status: 422, message: 'Error: Invalid email format' } },
        { scenarioId: 'SC_006', type: 'negative', rule: 'BR_003', ac: 'AC5',
          description: 'Duplicate email – already registered',
          inputData: { email: 'existing.user@eventhub.com' },
          expectedResult: { status: 409, message: 'Error: Email already registered' } },
        // AC3 – negatives
        { scenarioId: 'SC_007', type: 'negative', rule: 'BR_004', ac: 'AC3',
          description: 'Blank password',
          inputData: { password: '' },
          expectedResult: { status: 422, message: 'Error: Password cannot be blank' } },
        { scenarioId: 'SC_008', type: 'negative', rule: 'BR_005', ac: 'AC3',
          description: 'Password too short – 7 characters',
          inputData: { password: 'Abc1@xy' },
          expectedResult: { status: 422, message: 'Error: Password must be at least 8 characters' } },
        { scenarioId: 'SC_009', type: 'negative', rule: 'BR_006', ac: 'AC3',
          description: 'Password has no uppercase letter',
          inputData: { password: 'abc123@xyz' },
          expectedResult: { status: 422, message: 'Error: Password must contain at least one uppercase letter' } },
        { scenarioId: 'SC_010', type: 'negative', rule: 'BR_007', ac: 'AC3',
          description: 'Password has no number',
          inputData: { password: 'Abcdefg@' },
          expectedResult: { status: 422, message: 'Error: Password must contain at least one number' } },
        { scenarioId: 'SC_011', type: 'negative', rule: 'BR_008', ac: 'AC3',
          description: 'Password has no special character',
          inputData: { password: 'Abcdefg1' },
          expectedResult: { status: 422, message: 'Error: Password must contain at least one special character' } },
        // AC4 – negatives
        { scenarioId: 'SC_012', type: 'negative', rule: 'BR_009', ac: 'AC4',
          description: 'Confirm password does not match password',
          inputData: { password: 'ValidPass1@', confirmPassword: 'DifferentPass1@' },
          expectedResult: { status: 422, message: 'Error: Password and Confirm Password do not match' } },
        { scenarioId: 'SC_013', type: 'negative', rule: 'BR_009', ac: 'AC4',
          description: 'Confirm password differs by case only',
          inputData: { password: 'ValidPass1@', confirmPassword: 'validpass1@' },
          expectedResult: { status: 422, message: 'Error: Password and Confirm Password do not match' } },
        { scenarioId: 'SC_014', type: 'negative', rule: 'BR_010', ac: 'AC4',
          description: 'Confirm password is blank',
          inputData: { confirmPassword: '' },
          expectedResult: { status: 422, message: 'Error: Please confirm your password' } },
        // Boundary
        { scenarioId: 'SC_015', type: 'boundary', rule: 'BR_005', ac: 'AC3',
          description: 'Password exactly 8 characters (at minimum boundary)',
          inputData: { password: 'Abc1@xyz', confirmPassword: 'Abc1@xyz' },
          expectedResult: { status: 201, message: 'Account created successfully' } },
        { scenarioId: 'SC_016', type: 'boundary', rule: 'BR_005', ac: 'AC3',
          description: 'Password exactly 7 characters (one below minimum)',
          inputData: { password: 'Abc1@xy' },
          expectedResult: { status: 422, message: 'Error: Password must be at least 8 characters' } },
      ],
      ruleViolationCases: [
        { ruleId: 'BR_001', violationType: 'missing',      payload: { email: '' },                              expectedHttpStatus: 422 },
        { ruleId: 'BR_002', violationType: 'wrong_format', payload: { email: 'notanemail' },                    expectedHttpStatus: 422 },
        { ruleId: 'BR_003', violationType: 'duplicate',    payload: { email: 'existing.user@eventhub.com' },    expectedHttpStatus: 409 },
        { ruleId: 'BR_004', violationType: 'missing',      payload: { password: '' },                           expectedHttpStatus: 422 },
        { ruleId: 'BR_005', violationType: 'underflow',    payload: { password: 'Abc1@xy' },                    expectedHttpStatus: 422 },
        { ruleId: 'BR_006', violationType: 'wrong_format', payload: { password: 'abc123@xyz' },                 expectedHttpStatus: 422 },
        { ruleId: 'BR_007', violationType: 'wrong_format', payload: { password: 'Abcdefg@' },                   expectedHttpStatus: 422 },
        { ruleId: 'BR_008', violationType: 'wrong_format', payload: { password: 'Abcdefg1' },                   expectedHttpStatus: 422 },
        { ruleId: 'BR_009', violationType: 'mismatch',     payload: { password: 'ValidPass1@', confirmPassword: 'Wrong1@' }, expectedHttpStatus: 422 },
        { ruleId: 'BR_010', violationType: 'missing',      payload: { confirmPassword: '' },                    expectedHttpStatus: 422 },
      ],
    };
  }

  /**
   * Return the complete, story-accurate business rule set for Story QA-AUTH-002
   * (EventHub User Login). This replaces the entity-derived fallback entirely.
   */
  _loginBusinessRules(domain) {
    return {
      validationRules: [
        // AC2 – Email mandatory
        { ruleId: 'BR_L01', entity: 'Login', field: 'email', ruleType: 'mandatory',
          constraint: 'Email cannot be blank', errorMessage: 'Error: Email ID cannot be blank', severity: 'critical' },
        // AC2 – Email format
        { ruleId: 'BR_L02', entity: 'Login', field: 'email', ruleType: 'format',
          constraint: 'Must be a valid RFC 5321 email address', errorMessage: 'Error: Invalid email format', severity: 'critical' },
        // AC2 – Email must be registered
        { ruleId: 'BR_L03', entity: 'Login', field: 'email', ruleType: 'referential',
          constraint: 'Email must correspond to a registered account', errorMessage: 'Error: Invalid credentials', severity: 'critical' },
        // AC3 – Password mandatory
        { ruleId: 'BR_L04', entity: 'Login', field: 'password', ruleType: 'mandatory',
          constraint: 'Password cannot be blank', errorMessage: 'Error: Password cannot be blank', severity: 'critical' },
        // AC3 – Password must match (case-sensitive)
        { ruleId: 'BR_L05', entity: 'Login', field: 'password', ruleType: 'match',
          constraint: 'Password must match the stored hashed value (case-sensitive)', errorMessage: 'Error: Invalid credentials', severity: 'critical' },
        // AC4 – Account lockout
        { ruleId: 'BR_L06', entity: 'Login', field: 'account', ruleType: 'enum',
          constraint: 'After 5 consecutive failed attempts the account is locked for 30 minutes', errorMessage: 'Error: Account locked – too many failed attempts', severity: 'critical' },
        // AC4 – Lockout counter resets on success
        { ruleId: 'BR_L07', entity: 'Login', field: 'account', ruleType: 'mandatory',
          constraint: 'Failed-attempt counter resets to 0 after a successful login', errorMessage: 'N/A', severity: 'high' },
        // AC5 – Session expiry
        { ruleId: 'BR_L08', entity: 'Session', field: 'expiresIn', ruleType: 'range',
          constraint: 'Default session expires after 30 minutes of inactivity (1800 seconds)', errorMessage: 'Error: Session expired – please log in again', severity: 'high' },
        // AC5 – Token invalidated on logout
        { ruleId: 'BR_L09', entity: 'Session', field: 'token', ruleType: 'mandatory',
          constraint: 'Session token must be server-side revoked on logout', errorMessage: 'Error: Authorization required', severity: 'high' },
        // AC6 – Remember Me lifetime
        { ruleId: 'BR_L10', entity: 'Session', field: 'expiresIn', ruleType: 'range',
          constraint: 'When rememberMe=true session must persist 30 days (2592000 seconds)', errorMessage: 'N/A', severity: 'medium' },
      ],
      mandatoryFields: {
        Login:   ['email', 'password'],
        Session: ['sessionId', 'token', 'expiresIn'],
      },
      scenarioMatrix: [
        { scenarioId: 'LSC_001', type: 'positive', rule: null, ac: 'AC1',
          description: 'Valid email + correct password + no rememberMe → login succeeds',
          inputData: { email: 'user@eventhub.com', password: 'ValidPass1@', rememberMe: false },
          expectedResult: { status: 200, message: 'Login successful' } },
        { scenarioId: 'LSC_002', type: 'positive', rule: 'BR_L10', ac: 'AC6',
          description: 'Valid email + correct password + rememberMe=true → 30-day session',
          inputData: { email: 'user@eventhub.com', password: 'ValidPass1@', rememberMe: true },
          expectedResult: { status: 200, expiresIn: 2592000 } },
        { scenarioId: 'LSC_003', type: 'negative', rule: 'BR_L01', ac: 'AC2',
          description: 'Blank email',
          inputData: { email: '' },
          expectedResult: { status: 400, message: 'Error: Email ID cannot be blank' } },
        { scenarioId: 'LSC_004', type: 'negative', rule: 'BR_L02', ac: 'AC2',
          description: 'Invalid email format',
          inputData: { email: 'notvalid.com' },
          expectedResult: { status: 400, message: 'Error: Invalid email format' } },
        { scenarioId: 'LSC_005', type: 'negative', rule: 'BR_L03', ac: 'AC2',
          description: 'Unregistered email',
          inputData: { email: 'ghost@eventhub.com' },
          expectedResult: { status: 401, message: 'Error: Invalid credentials' } },
        { scenarioId: 'LSC_006', type: 'negative', rule: 'BR_L04', ac: 'AC3',
          description: 'Blank password',
          inputData: { password: '' },
          expectedResult: { status: 400, message: 'Error: Password cannot be blank' } },
        { scenarioId: 'LSC_007', type: 'negative', rule: 'BR_L05', ac: 'AC3',
          description: 'Wrong password (correct email)',
          inputData: { email: 'user@eventhub.com', password: 'WrongPass1@' },
          expectedResult: { status: 401, message: 'Error: Invalid credentials' } },
        { scenarioId: 'LSC_008', type: 'negative', rule: 'BR_L06', ac: 'AC4',
          description: '5th consecutive failed attempt – account locked',
          inputData: { email: 'locked@eventhub.com', password: 'WrongPass5@' },
          expectedResult: { status: 423, message: 'Error: Account locked – too many failed attempts' } },
        { scenarioId: 'LSC_009', type: 'negative', rule: 'BR_L08', ac: 'AC5',
          description: 'Expired session token used on protected route',
          inputData: { token: 'expired_token_xyz' },
          expectedResult: { status: 401, message: 'Error: Session expired – please log in again' } },
        { scenarioId: 'LSC_010', type: 'boundary', rule: 'BR_L06', ac: 'AC4',
          description: '4th failed attempt (one short of lockout)',
          inputData: { email: 'user@eventhub.com', password: 'WrongPass4@' },
          expectedResult: { status: 401, message: 'Error: Invalid credentials, 1 more attempt before lock' } },
        { scenarioId: 'LSC_011', type: 'boundary', rule: 'BR_L08', ac: 'AC5',
          description: 'Session accessed at exactly 30-min inactivity boundary',
          inputData: { inactivitySeconds: 1800 },
          expectedResult: { status: 401, message: 'Error: Session expired – please log in again' } },
        { scenarioId: 'LSC_012', type: 'boundary', rule: 'BR_L08', ac: 'AC5',
          description: 'Session accessed at 29:59 (one second before expiry)',
          inputData: { inactivitySeconds: 1799 },
          expectedResult: { status: 200, message: 'OK – session still valid' } },
      ],
      ruleViolationCases: [
        { ruleId: 'BR_L01', violationType: 'missing',      payload: { email: '' },                           expectedHttpStatus: 400 },
        { ruleId: 'BR_L02', violationType: 'wrong_format', payload: { email: 'notvalid.com' },               expectedHttpStatus: 400 },
        { ruleId: 'BR_L03', violationType: 'referential',  payload: { email: 'ghost@eventhub.com' },         expectedHttpStatus: 401 },
        { ruleId: 'BR_L04', violationType: 'missing',      payload: { password: '' },                        expectedHttpStatus: 400 },
        { ruleId: 'BR_L05', violationType: 'mismatch',     payload: { password: 'WrongPassword1@' },         expectedHttpStatus: 401 },
        { ruleId: 'BR_L06', violationType: 'enum',         payload: { email: 'locked@eventhub.com' },        expectedHttpStatus: 423 },
        { ruleId: 'BR_L08', violationType: 'underflow',    payload: { token: 'expired_token_xyz' },          expectedHttpStatus: 401 },
        { ruleId: 'BR_L09', violationType: 'referential',  payload: { token: 'revoked_after_logout_token' }, expectedHttpStatus: 401 },
      ],
    };
  }
}

module.exports = Agent7_BusinessRuleAnalysisAgent;
