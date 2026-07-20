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
}

module.exports = Agent7_BusinessRuleAnalysisAgent;
