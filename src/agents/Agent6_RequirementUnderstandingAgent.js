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
