'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 6 – Requirement Understanding Agent
 *
 * Responsibility: Ingest user stories, acceptance criteria, and free-text
 * requirements and extract structured entities, attributes, relationships,
 * and testable scenarios that all downstream agents consume.
 *
 * Outputs:
 *   - entities[]           : domain objects with attributes
 *   - relationships[]      : entity-to-entity links
 *   - acceptanceCriteria[] : structured AC items
 *   - testScenarios[]      : positive / negative / boundary scenario seeds
 *   - dataHints{}          : field-level generation hints
 */
class Agent6_RequirementUnderstandingAgent {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent6_RequirementUnderstandingAgent';
  }

  /**
   * @param {object} input
   * @param {string}  input.requirements   - Free-text user stories / AC
   * @param {string}  input.domain         - e.g. 'banking', 'healthcare'
   * @param {string}  [input.testType]     - target test type(s)
   * @returns {Promise<object>}
   */
  async analyze(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Analysing requirements`);

    const { requirements = '', domain = 'generic', testType = 'all' } = input;

    try {
      // EventHub Login domain – bypass LLM entirely (same pattern as Agents 2, 3, 7)
      if (domain === 'eventhub_login' || domain === 'login') {
        const parsed = this._fallback(domain, testType);
        const result = { ...parsed, domain, testType, _agentMeta: { agent: this.name, durationMs: Date.now() - startTime } };
        logger.info(`[${this.name}] Login domain – ${result.entities.length} entities, ${result.testScenarios.length} scenarios`);
        return result;
      }

      // EventHub Registration domain – bypass LLM entirely
      if (domain === 'eventhub' || domain === 'registration') {
        const parsed = this._fallback(domain, testType);
        const result = { ...parsed, domain, testType, _agentMeta: { agent: this.name, durationMs: Date.now() - startTime } };
        logger.info(`[${this.name}] Registration domain – ${result.entities.length} entities, ${result.testScenarios.length} scenarios`);
        return result;
      }

      const prompt = this._buildPrompt(requirements, domain, testType);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.3 });
      let parsed;
      try {
        parsed = this.llm.parseJSON(response);
      } catch {
        parsed = this._fallback(domain, testType);
      }

      const result = {
        ...parsed,
        domain,
        testType,
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };
      logger.info(`[${this.name}] Extracted ${result.entities?.length || 0} entities, ${result.testScenarios?.length || 0} scenarios`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  _buildPrompt(requirements, domain, testType) {
    return `You are a senior business analyst and QA architect.
Analyse the following requirements for a ${domain} application.
Target test type: ${testType}.

REQUIREMENTS:
${requirements || '(none provided – infer a realistic set for the domain)'}

Return JSON:
{
  "entities": [
    { "name": "<Entity>", "attributes": [{ "name": "<attr>", "type": "<string|number|date|boolean|email|phone|uuid>", "required": true, "unique": false, "notes": "" }] }
  ],
  "relationships": [
    { "from": "<Entity>", "to": "<Entity>", "type": "one-to-many|many-to-many|one-to-one", "description": "" }
  ],
  "acceptanceCriteria": [
    { "id": "AC_001", "story": "<user story>", "given": "", "when": "", "then": "", "priority": "high|medium|low" }
  ],
  "testScenarios": [
    { "id": "TS_001", "type": "positive|negative|boundary|edge", "description": "", "fields": {}, "expectedOutcome": "" }
  ],
  "dataHints": { "<fieldName>": "<faker_type_or_pattern>" }
}`;
  }

  _fallback(domain, testType) {
    // ── EventHub / Registration: return story-accurate QA-AUTH-001 analysis ──
    if (domain === 'eventhub_login' || domain === 'login') {
      return {
        entities: [
          {
            name: 'Login',
            attributes: [
              { name: 'email',     type: 'email',  required: true,  unique: false, notes: 'Registered email address; must be valid RFC 5321 format' },
              { name: 'password',  type: 'string', required: true,  unique: false, notes: 'Case-sensitive; system must not reveal whether email or password is incorrect' },
              { name: 'rememberMe', type: 'boolean', required: false, unique: false, notes: 'Extends session to 30 days if true; defaults to false' },
            ],
          },
          {
            name: 'Session',
            attributes: [
              { name: 'sessionId', type: 'uuid',   required: true, unique: true, notes: 'Server-generated on successful login' },
              { name: 'token',     type: 'string', required: true, unique: true, notes: 'JWT Bearer token' },
              { name: 'expiresIn', type: 'number', required: true, unique: false, notes: '1800 seconds (30 min) or 2592000 seconds (30 days) when rememberMe=true' },
            ],
          },
        ],
        relationships: [
          { from: 'Login', to: 'Session', type: 'one-to-one', description: 'Successful login creates one session' },
        ],
        acceptanceCriteria: [
          { id: 'AC1', story: 'As a registered user I want to log in with valid credentials', given: 'User is on the Login page', when: 'Registered email and correct password are entered', then: 'Login succeeds and session token is returned', priority: 'high' },
          { id: 'AC2', story: 'Email validation on login', given: 'User is on the Login page', when: 'Blank or invalid email is entered', then: 'Appropriate error message is displayed', priority: 'high' },
          { id: 'AC3', story: 'Password validation on login', given: 'Correct email but wrong password entered', when: 'Login is clicked', then: 'Error: Invalid credentials shown (no specifics to prevent enumeration)', priority: 'high' },
          { id: 'AC4', story: 'Account lockout after 5 failed attempts', given: '5 consecutive invalid-credential attempts', when: 'Login is clicked on 5th attempt', then: 'Account locked – user informed to reset password or wait 30 min', priority: 'high' },
          { id: 'AC5', story: 'Session management', given: 'User is logged in', when: 'Session is inactive for 30 minutes', then: 'Session expires and user is redirected to login', priority: 'high' },
          { id: 'AC6', story: 'Remember Me functionality', given: '"Remember Me" checkbox is checked', when: 'User logs in successfully', then: 'Session persists for 30 days across browser restarts', priority: 'medium' },
        ],
        testScenarios: [
          { id: 'TS_001', type: 'positive',  description: 'Valid email + correct password → login succeeds, session token returned', fields: { email: 'user@eventhub.com', password: 'ValidPass1@', rememberMe: false }, expectedOutcome: '200 Login successful' },
          { id: 'TS_002', type: 'negative',  description: 'Blank email', fields: { email: '' }, expectedOutcome: 'Error: Email ID cannot be blank' },
          { id: 'TS_003', type: 'negative',  description: 'Invalid email format', fields: { email: 'notvalid.com' }, expectedOutcome: 'Error: Invalid email format' },
          { id: 'TS_004', type: 'negative',  description: 'Unregistered email', fields: { email: 'ghost@eventhub.com' }, expectedOutcome: 'Error: Invalid credentials' },
          { id: 'TS_005', type: 'negative',  description: 'Blank password', fields: { password: '' }, expectedOutcome: 'Error: Password cannot be blank' },
          { id: 'TS_006', type: 'negative',  description: 'Wrong password', fields: { email: 'user@eventhub.com', password: 'WrongPass1@' }, expectedOutcome: 'Error: Invalid credentials' },
          { id: 'TS_007', type: 'negative',  description: '5th consecutive failed login → account locked', fields: { email: 'locked@eventhub.com', password: 'WrongPass5@' }, expectedOutcome: 'Account locked – try after 30 min' },
          { id: 'TS_008', type: 'boundary',  description: '4th failed attempt (not yet locked)', fields: { email: 'user@eventhub.com', password: 'WrongPass4@' }, expectedOutcome: 'Error: Invalid credentials, 1 more attempt before lock' },
          { id: 'TS_009', type: 'positive',  description: 'Remember Me checked → 30-day session', fields: { email: 'user@eventhub.com', password: 'ValidPass1@', rememberMe: true }, expectedOutcome: '200 Login successful, expiresIn=2592000' },
          { id: 'TS_010', type: 'boundary',  description: 'Session accessed at 30-min inactivity boundary', fields: {}, expectedOutcome: 'Session expired – redirect to login' },
        ],
        dataHints: {
          email:      'internet.email',
          password:   'internet.password',
          rememberMe: 'datatype.boolean',
          sessionId:  'string.uuid',
        },
      };
    }

    if (domain === 'eventhub' || domain === 'registration') {
      return {
        entities: [
          {
            name: 'Registration',
            attributes: [
              { name: 'email',           type: 'email',  required: true,  unique: true,  notes: 'Must be valid RFC 5321 format; cannot be blank; must not already be registered' },
              { name: 'password',        type: 'string', required: true,  unique: false, notes: 'Min 8 chars; must contain uppercase, digit, and special character' },
              { name: 'confirmPassword', type: 'string', required: true,  unique: false, notes: 'Must exactly match password field (case-sensitive)' },
            ],
          },
        ],
        relationships: [],
        acceptanceCriteria: [
          { id: 'AC1', story: 'As a new user I want to create an EventHub account using a valid email and password', given: 'User is on the Create Account page', when: 'Valid Email ID, Password, and Confirm Password are entered and Create Account is clicked', then: 'Account is created successfully', priority: 'high' },
          { id: 'AC2', story: 'Email validation', given: 'User is on the Create Account page', when: 'Blank or invalid email is entered', then: 'Appropriate error message is displayed', priority: 'high' },
          { id: 'AC3', story: 'Password validation', given: 'User enters a password that violates any complexity rule', when: 'Create Account is clicked', then: 'Validation error for violated rule is shown', priority: 'high' },
          { id: 'AC4', story: 'Confirm password validation', given: 'Password and Confirm Password do not match', when: 'Create Account is clicked', then: 'Error: Password and Confirm Password do not match', priority: 'high' },
          { id: 'AC5', story: 'Duplicate email prevention', given: 'Email is already registered', when: 'Create Account is clicked', then: 'Error: Email already registered', priority: 'high' },
        ],
        testScenarios: [
          { id: 'TS_001', type: 'positive',  description: 'Valid email + valid password + matching confirmPassword → account created', fields: { email: 'user@example.com', password: 'ValidPass1@', confirmPassword: 'ValidPass1@' }, expectedOutcome: '201 Account created successfully' },
          { id: 'TS_002', type: 'negative',  description: 'Blank email', fields: { email: '' }, expectedOutcome: 'Error: Email ID cannot be blank' },
          { id: 'TS_003', type: 'negative',  description: 'Invalid email format (missing @)', fields: { email: 'notanemail.com' }, expectedOutcome: 'Error: Invalid email format' },
          { id: 'TS_004', type: 'negative',  description: 'Password too short (7 chars)', fields: { password: 'Abc1@xy' }, expectedOutcome: 'Error: Password must be at least 8 characters' },
          { id: 'TS_005', type: 'negative',  description: 'Password has no uppercase letter', fields: { password: 'abc123@xyz' }, expectedOutcome: 'Error: Must contain uppercase letter' },
          { id: 'TS_006', type: 'negative',  description: 'Password has no digit', fields: { password: 'Abcdefg@' }, expectedOutcome: 'Error: Must contain a number' },
          { id: 'TS_007', type: 'negative',  description: 'Password has no special character', fields: { password: 'Abcdefg1' }, expectedOutcome: 'Error: Must contain a special character' },
          { id: 'TS_008', type: 'negative',  description: 'Confirm password does not match', fields: { password: 'ValidPass1@', confirmPassword: 'Different1@' }, expectedOutcome: 'Error: Passwords do not match' },
          { id: 'TS_009', type: 'negative',  description: 'Duplicate email already registered', fields: { email: 'existing@eventhub.com' }, expectedOutcome: 'Error: Email already registered' },
          { id: 'TS_010', type: 'boundary',  description: 'Password exactly 8 characters (minimum boundary)', fields: { password: 'Abc1@xyz' }, expectedOutcome: 'Account created successfully' },
          { id: 'TS_011', type: 'boundary',  description: 'Password exactly 7 characters (one below minimum)', fields: { password: 'Abc1@xy' }, expectedOutcome: 'Error: Password must be at least 8 characters' },
        ],
        dataHints: {
          email:           'internet.email',
          password:        'internet.password',
          confirmPassword: 'internet.password',
        },
      };
    }

    const domainEntities = {
      banking: [
        { name: 'Customer', attributes: [
          { name: 'customerId', type: 'uuid', required: true, unique: true },
          { name: 'firstName', type: 'string', required: true, unique: false },
          { name: 'lastName', type: 'string', required: true, unique: false },
          { name: 'email', type: 'email', required: true, unique: true },
          { name: 'dateOfBirth', type: 'date', required: true, unique: false },
          { name: 'nationalId', type: 'string', required: true, unique: true },
        ]},
        { name: 'Account', attributes: [
          { name: 'accountNumber', type: 'string', required: true, unique: true },
          { name: 'accountType', type: 'string', required: true, unique: false, notes: 'SAVINGS|CURRENT|FIXED_DEPOSIT' },
          { name: 'balance', type: 'number', required: true, unique: false },
          { name: 'currency', type: 'string', required: true, unique: false },
          { name: 'openedDate', type: 'date', required: true, unique: false },
          { name: 'status', type: 'string', required: true, unique: false, notes: 'ACTIVE|DORMANT|CLOSED' },
        ]},
        { name: 'Transaction', attributes: [
          { name: 'transactionId', type: 'uuid', required: true, unique: true },
          { name: 'amount', type: 'number', required: true, unique: false },
          { name: 'type', type: 'string', required: true, unique: false, notes: 'CREDIT|DEBIT|TRANSFER' },
          { name: 'timestamp', type: 'date', required: true, unique: false },
          { name: 'referenceNumber', type: 'string', required: true, unique: true },
        ]},
      ],
      healthcare: [
        { name: 'Patient', attributes: [
          { name: 'patientId', type: 'uuid', required: true, unique: true },
          { name: 'firstName', type: 'string', required: true, unique: false },
          { name: 'lastName', type: 'string', required: true, unique: false },
          { name: 'dateOfBirth', type: 'date', required: true, unique: false },
          { name: 'gender', type: 'string', required: true, unique: false },
          { name: 'bloodType', type: 'string', required: false, unique: false },
          { name: 'ssn', type: 'string', required: false, unique: true, notes: 'PII - mask in non-prod' },
        ]},
        { name: 'Appointment', attributes: [
          { name: 'appointmentId', type: 'uuid', required: true, unique: true },
          { name: 'scheduledDate', type: 'date', required: true, unique: false },
          { name: 'status', type: 'string', required: true, unique: false, notes: 'SCHEDULED|COMPLETED|CANCELLED' },
          { name: 'diagnosis', type: 'string', required: false, unique: false, notes: 'PHI - mask in non-prod' },
        ]},
      ],
      ecommerce: [
        { name: 'Customer', attributes: [
          { name: 'customerId', type: 'uuid', required: true, unique: true },
          { name: 'email', type: 'email', required: true, unique: true },
          { name: 'fullName', type: 'string', required: true, unique: false },
        ]},
        { name: 'Product', attributes: [
          { name: 'productId', type: 'uuid', required: true, unique: true },
          { name: 'name', type: 'string', required: true, unique: false },
          { name: 'price', type: 'number', required: true, unique: false },
          { name: 'stock', type: 'number', required: true, unique: false },
          { name: 'category', type: 'string', required: true, unique: false },
        ]},
        { name: 'Order', attributes: [
          { name: 'orderId', type: 'uuid', required: true, unique: true },
          { name: 'totalAmount', type: 'number', required: true, unique: false },
          { name: 'status', type: 'string', required: true, unique: false },
          { name: 'createdAt', type: 'date', required: true, unique: false },
        ]},
      ],
    };

    const entities = domainEntities[domain] || [
      { name: 'Entity', attributes: [
        { name: 'id', type: 'uuid', required: true, unique: true },
        { name: 'name', type: 'string', required: true, unique: false },
        { name: 'createdAt', type: 'date', required: true, unique: false },
      ]},
    ];

    return {
      entities,
      relationships: [
        { from: entities[0]?.name || 'Entity', to: entities[1]?.name || 'Entity', type: 'one-to-many', description: `One ${entities[0]?.name} can have many ${entities[1]?.name}s` },
      ],
      acceptanceCriteria: [
        { id: 'AC_001', story: `As a ${domain} user, I want to manage ${entities[0]?.name || 'records'} so that I can track business data`, given: `A valid ${entities[0]?.name || 'entity'} payload`, when: 'I submit the create request', then: 'A new record is created with a unique ID', priority: 'high' },
        { id: 'AC_002', story: `As a ${domain} user, I want validation on mandatory fields`, given: 'A payload with missing required fields', when: 'I submit the create request', then: 'The system returns a 422 validation error', priority: 'high' },
        { id: 'AC_003', story: 'As an admin, I want to retrieve paginated lists', given: 'Records exist in the system', when: 'I call the list endpoint with pagination params', then: 'Paginated results are returned', priority: 'medium' },
      ],
      testScenarios: [
        { id: 'TS_001', type: 'positive', description: 'Create record with all valid fields', fields: {}, expectedOutcome: '201 Created with new record ID' },
        { id: 'TS_002', type: 'negative', description: 'Create record with missing required field', fields: {}, expectedOutcome: '422 Unprocessable Entity' },
        { id: 'TS_003', type: 'boundary', description: 'String field at maximum allowed length (255 chars)', fields: {}, expectedOutcome: 'Record created successfully' },
        { id: 'TS_004', type: 'boundary', description: 'Numeric field at minimum value (0)', fields: {}, expectedOutcome: 'Record created or validation error per business rule' },
        { id: 'TS_005', type: 'edge', description: 'Unicode characters in string fields', fields: {}, expectedOutcome: 'Stored and retrieved correctly' },
        { id: 'TS_006', type: 'negative', description: 'Duplicate unique field submission', fields: {}, expectedOutcome: '409 Conflict' },
      ],
      dataHints: {
        email: 'internet.email',
        phone: 'phone.number',
        firstName: 'person.firstName',
        lastName: 'person.lastName',
        date: 'date.recent',
        amount: 'finance.amount',
        uuid: 'string.uuid',
      },
    };
  }
}

module.exports = Agent6_RequirementUnderstandingAgent;
