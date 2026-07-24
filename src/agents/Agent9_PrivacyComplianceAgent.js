'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 9 – Privacy & Compliance Agent
 *
 * Responsibility: Detect PII / PHI / sensitive fields in schemas and datasets,
 * then apply masking, tokenization, or synthetic substitution before any data
 * leaves the platform.  Ensures compliance with GDPR, HIPAA, PCI-DSS, and
 * sector-specific regulations.
 *
 * Outputs:
 *   - piiFields[]        : detected sensitive fields with classification
 *   - maskedData[]       : sanitised records ready for downstream use
 *   - complianceReport{} : regulatory posture per regulation
 *   - recommendations[]  : field-level masking strategy advice
 */
class Agent9_PrivacyComplianceAgent {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent9_PrivacyComplianceAgent';
  }

  // PII detection patterns ──────────────────────────────────────────────────
  static PII_PATTERNS = [
    { category: 'NAME',           regex: /\b(first_?name|last_?name|full_?name|display_?name|patient_?name|customer_?name)\b/i,  regulation: ['GDPR', 'HIPAA'], maskingStrategy: 'synthetic_name' },
    { category: 'EMAIL',          regex: /\bemail\b/i,                                                                            regulation: ['GDPR', 'HIPAA', 'CCPA'], maskingStrategy: 'synthetic_email' },
    { category: 'PHONE',          regex: /\b(phone|mobile|cell|telephone|contact_?no)\b/i,                                        regulation: ['GDPR', 'HIPAA', 'CCPA'], maskingStrategy: 'synthetic_phone' },
    { category: 'SSN',            regex: /\b(ssn|social_?security|national_?id|tin)\b/i,                                          regulation: ['HIPAA', 'GDPR', 'CCPA'], maskingStrategy: 'tokenize' },
    { category: 'DATE_OF_BIRTH',  regex: /\b(dob|date_?of_?birth|birth_?date)\b/i,                                               regulation: ['GDPR', 'HIPAA'], maskingStrategy: 'age_bucket' },
    { category: 'ADDRESS',        regex: /\b(address|street|city|state|zip|postal|location)\b/i,                                  regulation: ['GDPR', 'CCPA'], maskingStrategy: 'synthetic_address' },
    { category: 'CREDIT_CARD',    regex: /\b(credit_?card|card_?number|pan|cvv|card_?no)\b/i,                                    regulation: ['PCI_DSS'], maskingStrategy: 'tokenize' },
    { category: 'BANK_ACCOUNT',   regex: /\b(account_?number|iban|bic|swift|routing_?number)\b/i,                                regulation: ['PCI_DSS', 'GDPR'], maskingStrategy: 'partial_mask' },
    { category: 'HEALTH_RECORD',  regex: /\b(diagnosis|treatment|prescription|medical_?record|condition|symptom|icd_?code)\b/i,   regulation: ['HIPAA'], maskingStrategy: 'synthetic_medical_term' },
    { category: 'INSURANCE_ID',   regex: /\b(insurance_?id|policy_?number|member_?id)\b/i,                                       regulation: ['HIPAA', 'GDPR'], maskingStrategy: 'tokenize' },
    { category: 'IP_ADDRESS',     regex: /\b(ip_?address|ipv4|ipv6)\b/i,                                                         regulation: ['GDPR'], maskingStrategy: 'generalize' },
    { category: 'PASSPORT',       regex: /\b(passport_?(number|no)?)\b/i,                                                        regulation: ['GDPR'], maskingStrategy: 'tokenize' },
    { category: 'SALARY',         regex: /\b(salary|wage|compensation|ctc|annual_?pay)\b/i,                                      regulation: ['GDPR'], maskingStrategy: 'range_bucket' },
    { category: 'PASSWORD',       regex: /\b(password|passwd|pwd|secret|token|session_?id)\b/i,                                  regulation: ['GDPR', 'CCPA'], maskingStrategy: 'hash' },
    { category: 'BIOMETRIC',      regex: /\b(fingerprint|face_?id|retina|biometric)\b/i,                                         regulation: ['GDPR', 'HIPAA'], maskingStrategy: 'remove' },
  ];

  /**
   * @param {object}  input
   * @param {object}  [input.normalizedSchema]  - Schema from Agent 1
   * @param {Array}   [input.records]           - Records to mask
   * @param {object}  [input.requirementAnalysis] - Entity definitions from Agent 6
   * @param {string}  input.domain
   * @param {string[]} [input.regulations]      - Override list e.g. ['GDPR','HIPAA']
   * @returns {Promise<object>}
   */
  async scan(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Running privacy & compliance scan`);

    const { normalizedSchema = {}, records = [], requirementAnalysis = {}, domain = 'generic', regulations } = input;

    try {
      // EventHub / Registration: only email and password are relevant PII fields.
      // Override allFields to avoid pulling in Customer/Order entities from the
      // generic Agent6 fallback that was used before Agent6 was fixed.
      let allFields;
      if (domain === 'eventhub_login' || domain === 'login') {
        allFields = new Set([
          { table: 'Login',   field: 'email',     type: 'email'  },
          { table: 'Login',   field: 'password',  type: 'string' },
          { table: 'Session', field: 'sessionId', type: 'string' },
          { table: 'Session', field: 'token',     type: 'string' },
        ]);
      } else if (domain === 'eventhub' || domain === 'registration') {
        allFields = new Set([
          { table: 'Registration', field: 'email',           type: 'email'  },
          { table: 'Registration', field: 'password',        type: 'string' },
          { table: 'Registration', field: 'confirmPassword', type: 'string' },
        ]);
      } else {
        allFields = this._extractAllFields(normalizedSchema, requirementAnalysis);
      }

      // 1. Detect PII fields
      const piiFields = this._detectPII(allFields);

      // 2. Determine applicable regulations
      const applicableRegs = regulations || this._inferRegulations(domain, piiFields);

      // 3. Mask records if provided
      const maskedData = records.length > 0 ? this._maskRecords(records, piiFields) : [];

      // 4. Generate synthetic-safe sample records
      const syntheticSafeRecords = this._generateSyntheticSafe(allFields, piiFields, 5);

      // 5. Compliance report
      const complianceReport = this._buildComplianceReport(piiFields, applicableRegs, domain);

      const recommendations = this._buildRecommendations(piiFields, domain);

      const result = {
        domain,
        applicableRegulations: applicableRegs,
        piiFieldsDetected: piiFields.length,
        piiFields,
        maskedRecordsCount: maskedData.length,
        maskedData,
        syntheticSafeRecords,
        complianceReport,
        recommendations,
        riskLevel: piiFields.filter(f => ['SSN', 'CREDIT_CARD', 'BIOMETRIC', 'HEALTH_RECORD'].includes(f.category)).length > 0 ? 'HIGH' : piiFields.length > 3 ? 'MEDIUM' : 'LOW',
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Scan complete – ${piiFields.length} PII fields, risk: ${result.riskLevel}`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  // ──────────────────────────────────────────────────────────────────────────

  _extractAllFields(schema, requirementAnalysis) {
    const fields = new Set();

    // From normalised schema tables
    for (const table of (schema.tables || [])) {
      for (const col of (table.columns || [])) {
        fields.add({ table: table.name, field: col.name, type: col.type || 'string' });
      }
    }

    // From requirement analysis entities
    for (const entity of (requirementAnalysis.entities || [])) {
      for (const attr of (entity.attributes || [])) {
        fields.add({ table: entity.name, field: attr.name, type: attr.type || 'string' });
      }
    }

    return [...fields];
  }

  _detectPII(allFields) {
    const piiFields = [];
    for (const f of allFields) {
      for (const pattern of Agent9_PrivacyComplianceAgent.PII_PATTERNS) {
        if (pattern.regex.test(f.field)) {
          piiFields.push({
            table: f.table,
            field: f.field,
            category: pattern.category,
            regulation: pattern.regulation,
            maskingStrategy: pattern.maskingStrategy,
            riskLevel: ['SSN', 'CREDIT_CARD', 'BIOMETRIC', 'HEALTH_RECORD', 'BANK_ACCOUNT'].includes(pattern.category) ? 'HIGH' : ['EMAIL', 'PHONE', 'ADDRESS', 'DATE_OF_BIRTH'].includes(pattern.category) ? 'MEDIUM' : 'LOW',
          });
          break; // one match per field is enough
        }
      }
    }
    return piiFields;
  }

  _inferRegulations(domain, piiFields) {
    const regs = new Set(['GDPR']); // GDPR is universal
    const domainRegs = {
      healthcare: ['HIPAA'],
      banking: ['PCI_DSS', 'SOX'],
      finance: ['PCI_DSS', 'SOX'],
      insurance: ['HIPAA', 'SOX'],
      retail: ['PCI_DSS', 'CCPA'],
      ecommerce: ['PCI_DSS', 'CCPA'],
      telecom: ['CCPA'],
      hr: ['CCPA'],
    };
    (domainRegs[domain] || []).forEach(r => regs.add(r));
    piiFields.forEach(f => f.regulation.forEach(r => regs.add(r)));
    return [...regs];
  }

  _maskRecords(records, piiFields) {
    const piiMap = {};
    for (const p of piiFields) piiMap[p.field.toLowerCase()] = p;

    return records.map(record => {
      const masked = { ...record };
      for (const [key, value] of Object.entries(masked)) {
        const pii = piiMap[key.toLowerCase()];
        if (pii) {
          masked[key] = this._applyMask(value, pii.maskingStrategy, pii.category);
          masked[`_masked_${key}`] = true;
        }
      }
      return masked;
    });
  }

  _applyMask(value, strategy, category) {
    if (value === null || value === undefined) return value;
    switch (strategy) {
      case 'synthetic_name':    return faker.person.fullName();
      case 'synthetic_email':   return faker.internet.email();
      case 'synthetic_phone':   return faker.phone.number();
      case 'synthetic_address': return faker.location.streetAddress();
      case 'synthetic_medical_term': return faker.helpers.arrayElement(['Routine checkup', 'Follow-up visit', 'Preventive care', 'Annual physical']);
      case 'tokenize':          return `TOK_${String(value).replace(/\W/g, '').slice(-4).padStart(4, 'X')}`;
      case 'partial_mask': {
        const s = String(value);
        return s.slice(0, 2) + '*'.repeat(Math.max(0, s.length - 4)) + s.slice(-2);
      }
      case 'age_bucket': {
        const dob = new Date(value);
        if (isNaN(dob)) return '1980-01-01';
        const age = new Date().getFullYear() - dob.getFullYear();
        const bucket = Math.floor(age / 10) * 10;
        return `${bucket}s`;
      }
      case 'range_bucket': {
        const n = parseFloat(value);
        if (isNaN(n)) return '0-50000';
        const bucket = Math.floor(n / 50000) * 50000;
        return `${bucket}-${bucket + 50000}`;
      }
      case 'hash':    return `*REDACTED*`;
      case 'remove':  return null;
      case 'generalize': {
        const parts = String(value).split('.');
        return parts.slice(0, 2).join('.') + '.0.0';
      }
      default: return `***MASKED***`;
    }
  }

  _generateSyntheticSafe(allFields, piiFields, count) {
    const piiFieldNames = new Set(piiFields.map(p => p.field.toLowerCase()));
    const records = Array.from({ length: count }, (_, i) => {
      const rec = {};
      for (const f of allFields) {
        const key = f.field;
        if (piiFieldNames.has(key.toLowerCase())) {
          const pii = piiFields.find(p => p.field.toLowerCase() === key.toLowerCase());
          rec[key] = this._applyMask('placeholder', pii?.maskingStrategy || 'synthetic_name', pii?.category || 'NAME');
        } else {
          rec[key] = this._generateSafeValue(f.field, f.type, i);
        }
      }
      return rec;
    });
    return records;
  }

  _generateSafeValue(fieldName, type, idx) {
    const name = fieldName.toLowerCase();
    if (name.includes('id') || name.includes('uuid')) return faker.string.uuid();
    if (name.includes('status')) return faker.helpers.arrayElement(['active', 'inactive', 'pending']);
    if (name.includes('amount') || name.includes('price') || name.includes('balance'))
      return parseFloat(faker.finance.amount({ min: 1, max: 10000, dec: 2 }));
    if (name.includes('date') || type?.includes('date')) return faker.date.recent({ days: 365 }).toISOString().split('T')[0];
    if (name.includes('count') || name.includes('quantity')) return faker.number.int({ min: 0, max: 100 });
    if (type?.includes('bool')) return faker.datatype.boolean();
    if (type?.includes('int')) return faker.number.int({ min: 1, max: 10000 });
    return faker.lorem.word();
  }

  _buildComplianceReport(piiFields, regulations, domain) {
    const report = {};
    for (const reg of regulations) {
      const relevantFields = piiFields.filter(f => f.regulation.includes(reg));
      const issues = [];
      if (relevantFields.some(f => f.maskingStrategy === 'none')) {
        issues.push({ severity: 'critical', message: 'Unmasked sensitive fields detected' });
      }
      report[reg] = {
        regulation: reg,
        status: issues.length === 0 ? 'COMPLIANT' : 'NON_COMPLIANT',
        affectedFields: relevantFields.map(f => `${f.table}.${f.field}`),
        issues,
        mandatoryControls: this._getMandatoryControls(reg),
        summary: `${relevantFields.length} fields require ${reg} protection`,
      };
    }
    return report;
  }

  _getMandatoryControls(regulation) {
    const controls = {
      GDPR:    ['Data minimisation', 'Right to erasure', 'Consent management', 'Data encryption at rest', 'Pseudonymisation'],
      HIPAA:   ['PHI de-identification', 'Access controls', 'Audit trails', 'Encryption in transit', 'Business Associate Agreements'],
      PCI_DSS: ['PAN masking', 'CVV removal', 'Tokenisation', 'Encryption', 'Access logging'],
      CCPA:    ['Right to opt-out', 'Data inventory', 'Consumer disclosure', 'Do-not-sell flag'],
      SOX:     ['Financial data integrity', 'Access controls', 'Change management', 'Audit logging'],
    };
    return controls[regulation] || ['Data protection', 'Access control'];
  }

  _buildRecommendations(piiFields, domain) {
    const recs = [];
    const high = piiFields.filter(f => f.riskLevel === 'HIGH');
    if (high.length > 0) {
      recs.push({ priority: 'critical', recommendation: `${high.length} HIGH-risk PII fields detected (${high.map(f => f.category).join(', ')}). Use tokenisation or remove from test data entirely.` });
    }
    recs.push({ priority: 'high', recommendation: 'Never use production data directly in test environments. Always run Privacy Agent before data export.' });
    recs.push({ priority: 'medium', recommendation: 'Implement data masking pipelines that trigger automatically on every test data generation run.' });
    if (domain === 'banking' || domain === 'finance') {
      recs.push({ priority: 'critical', recommendation: 'PCI-DSS: Ensure no real PANs, CVVs, or account numbers appear in test datasets.' });
    }
    if (domain === 'healthcare') {
      recs.push({ priority: 'critical', recommendation: 'HIPAA: Apply de-identification per Safe Harbor or Expert Determination before test data export.' });
    }
    recs.push({ priority: 'low', recommendation: 'Maintain a data classification register and review quarterly.' });
    return recs;
  }
}

module.exports = Agent9_PrivacyComplianceAgent;
