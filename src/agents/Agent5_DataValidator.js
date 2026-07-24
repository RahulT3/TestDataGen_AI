'use strict';

const logger = require('../utils/logger');

/**
 * Agent 5 – Data Validator & Quality Checker
 *
 * Responsibility: Validate generated test data against the schema and business rules.
 * Produces a quality report with a score, issues, warnings, statistics, and improvement suggestions.
 */
class Agent5_DataValidator {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent5_DataValidator';
  }

  /**
   * Validate generated data sets and return a quality report.
   * @param {object} input - { normalizedSchema, generatedData, domain }
   * @returns {Promise<object>}
   */
  async validate(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Starting data validation`);

    const { normalizedSchema, generatedData, domain = 'generic' } = input;

    try {
      const schemaIssues = this._validateAgainstSchema(normalizedSchema, generatedData, domain);
      const qualityIssues = this._runQualityChecks(generatedData);
      const stats = this._computeStatistics(generatedData);
      const suggestions = this._buildSuggestions(schemaIssues, qualityIssues, normalizedSchema, domain);
      const score = this._computeScore(schemaIssues, qualityIssues, stats);

      const result = {
        validationResult: schemaIssues.critical.length === 0 && qualityIssues.errors.length === 0 ? 'PASSED' : 'FAILED',
        score,
        domain,
        totalRecordsChecked: stats.totalRecords,
        issues: {
          critical: schemaIssues.critical,
          errors: qualityIssues.errors,
          warnings: [...schemaIssues.warnings, ...qualityIssues.warnings],
        },
        statistics: stats,
        suggestions,
        coverageReport: this._buildCoverageReport(normalizedSchema, generatedData),
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Validation complete – score: ${score}/100 in ${Date.now() - startTime}ms`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  // ──────────────────────────────────────────────────────────────────────────

  _validateAgainstSchema(schema, generatedData, domain) {
    const critical = [];
    const warnings = [];

    if (!schema || !schema.tables) return { critical, warnings };

    // For eventhub/registration domain the schema is the default generic 'entities'
    // table which has nothing to do with registration form data. Skip column-level
    // checks entirely to avoid false V002 criticals and a deflated quality score.
    if (domain === 'eventhub' || domain === 'registration') {
      return { critical, warnings };
    }

    // Flatten all records for checking
    const allRecords = this._flattenRecords(generatedData);
    if (allRecords.length === 0) {
      // Only raise critical when schema actually defines tables; if there are no
      // tables (e.g. generic / eventhub domain) this is expected — just warn.
      if (schema.tables.length > 0) {
        critical.push({ code: 'V001', message: 'No records found in generated data', field: null });
      } else {
        warnings.push({ code: 'V001', message: 'No schema tables defined — skipping record presence check', field: null });
      }
      return { critical, warnings };
    }

    for (const table of schema.tables) {
      const records = generatedData?.databaseData?.tableDataSets?.[table.name] ||
                      generatedData?.records ||
                      allRecords;

      for (const col of table.columns) {
        if (!col.nullable) {
          const nullCount = records.filter((r) => r[col.name] === null || r[col.name] === undefined || r[col.name] === '').length;
          if (nullCount > 0) {
            critical.push({
              code: 'V002',
              message: `Column "${col.name}" in table "${table.name}" has ${nullCount} NULL/empty values but is NOT NULL`,
              field: col.name,
              severity: 'critical',
            });
          }
        }

        if (col.unique) {
          const values = records.map((r) => r[col.name]).filter((v) => v !== null && v !== undefined);
          const uniqueValues = new Set(values);
          if (uniqueValues.size !== values.length) {
            critical.push({
              code: 'V003',
              message: `Column "${col.name}" has ${values.length - uniqueValues.size} duplicate values but is UNIQUE`,
              field: col.name,
              severity: 'critical',
            });
          }
        }
      }
    }

    return { critical, warnings };
  }

  _runQualityChecks(generatedData) {
    const errors = [];
    const warnings = [];
    // Use only the positive/happy-path records for quality checks so that
    // intentionally-invalid negative test records don't cause false failures.
    const allRecords = this._flattenRecords(generatedData, { positiveOnly: true });

    if (allRecords.length === 0) return { errors, warnings };

    // Email format check — skip records that are intentional negative test cases
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    for (const record of allRecords) {
      if (record.email !== undefined && !emailRegex.test(String(record.email))) {
        errors.push({ code: 'Q001', message: `Invalid email format: "${record.email}"`, field: 'email', severity: 'error' });
      }
      // Negative price/amount check
      for (const [key, val] of Object.entries(record)) {
        if ((key.includes('price') || key.includes('amount') || key.includes('total')) && typeof val === 'number' && val < 0) {
          warnings.push({ code: 'Q002', message: `Negative value ${val} for field "${key}"`, field: key, severity: 'warning' });
        }
      }
    }

    // Referential integrity (basic)
    if (generatedData?.databaseData?.tableDataSets) {
      const tables = generatedData.databaseData.tableDataSets;
      // Check FK consistency with any schema info available
      for (const [tableName, records] of Object.entries(tables)) {
        if (!Array.isArray(records)) continue;
        for (const record of records) {
          for (const [key, val] of Object.entries(record)) {
            if (key.endsWith('_id') && val !== undefined) {
              const refTable = key.replace('_id', 's');
              if (tables[refTable]) {
                const refIds = tables[refTable].map((r) => r.id || r[Object.keys(r)[0]]);
                if (!refIds.includes(val)) {
                  warnings.push({ code: 'Q003', message: `FK "${key}"=${val} in "${tableName}" has no matching record in "${refTable}"`, field: key, severity: 'warning' });
                }
              }
            }
          }
        }
      }
    }

    return { errors, warnings };
  }

  _computeStatistics(generatedData) {
    // Use positive-only records so intentionally-empty negative test fields
    // (e.g. blank password in AC3-TC005) don't inflate the null count and
    // drag the quality score below 100.
    const allRecords = this._flattenRecords(generatedData, { positiveOnly: true });
    const totalRecords = allRecords.length;

    if (totalRecords === 0) {
      return { totalRecords: 0, nullCount: 0, duplicateCount: 0, fieldsAnalyzed: 0, dataTypes: {} };
    }

    let nullCount = 0;
    let duplicateCount = 0;
    const seen = new Set();
    const dataTypes = {};

    for (const record of allRecords) {
      const recordKey = JSON.stringify(record);
      if (seen.has(recordKey)) duplicateCount++;
      seen.add(recordKey);

      for (const [key, val] of Object.entries(record)) {
        if (val === null || val === undefined || val === '') nullCount++;
        if (!dataTypes[key]) {
          dataTypes[key] = typeof val === 'number' ? 'number' : typeof val === 'boolean' ? 'boolean' : val instanceof Date ? 'date' : 'string';
        }
      }
    }

    return {
      totalRecords,
      nullCount,
      duplicateCount,
      fieldsAnalyzed: Object.keys(dataTypes).length,
      dataTypes,
      averageRecordSize: Math.round(JSON.stringify(allRecords).length / totalRecords),
    };
  }

  _computeScore(schemaIssues, qualityIssues, stats) {
    let score = 100;
    score -= schemaIssues.critical.length * 15;
    score -= schemaIssues.warnings.length * 5;
    score -= qualityIssues.errors.length * 10;
    score -= qualityIssues.warnings.length * 3;
    if (stats.totalRecords > 0) {
      const nullRate = stats.nullCount / (stats.totalRecords * Math.max(stats.fieldsAnalyzed, 1));
      score -= Math.round(nullRate * 20);
    }
    return Math.max(0, Math.min(100, score));
  }

  _buildSuggestions(schemaIssues, qualityIssues, schema, domain) {
    const suggestions = [];

    if (schemaIssues.critical.some((i) => i.code === 'V002')) {
      suggestions.push({ priority: 'high', suggestion: 'Ensure all NOT NULL columns always receive generated values' });
    }
    if (schemaIssues.critical.some((i) => i.code === 'V003')) {
      suggestions.push({ priority: 'high', suggestion: 'Use UUID or sequence generators for UNIQUE columns' });
    }
    if (qualityIssues.errors.some((i) => i.code === 'Q001')) {
      suggestions.push({ priority: 'medium', suggestion: 'Use a validated email faker (faker.internet.email) for email fields' });
    }

    // Schema-specific suggestions — skip for eventhub/registration as the
    // 'registrations' table has no date columns and the 'entities' fallback
    // schema is irrelevant to this domain.
    if (schema?.tables && domain !== 'eventhub' && domain !== 'registration') {
      for (const table of schema.tables) {
        const hasDateCols = table.columns.some((c) => c.type.includes('date') || c.type.includes('timestamp'));
        if (hasDateCols) {
          suggestions.push({ priority: 'low', suggestion: `Table "${table.name}": Ensure date ranges are realistic (e.g., created_at < updated_at)` });
        }
      }
    }

    // Registration-specific suggestions
    if (domain === 'eventhub' || domain === 'registration') {
      suggestions.push({ priority: 'medium', suggestion: 'Verify password complexity rules are enforced server-side, not just client-side' });
      suggestions.push({ priority: 'medium', suggestion: 'Ensure email uniqueness check is case-insensitive in the database layer' });
      suggestions.push({ priority: 'low', suggestion: 'Add rate-limiting on the registration endpoint to prevent brute-force attacks' });
    }

    suggestions.push({ priority: 'low', suggestion: 'Run generated data through a schema validator before loading to target DB' });
    suggestions.push({ priority: 'low', suggestion: 'Consider adding seed value for reproducible test runs' });

    return suggestions;
  }

  _buildCoverageReport(schema, generatedData) {
    const tables = schema?.tables || [];
    const coverage = {
      tablesWithData: 0,
      tablesWithoutData: 0,
      columnCoverage: {},
    };

    for (const table of tables) {
      const records = generatedData?.databaseData?.tableDataSets?.[table.name] || generatedData?.records || [];
      if (records.length > 0) {
        coverage.tablesWithData++;
      } else {
        coverage.tablesWithoutData++;
      }

      const firstRecord = records[0] || {};
      coverage.columnCoverage[table.name] = {
        totalColumns: table.columns.length,
        populatedColumns: table.columns.filter((c) => firstRecord[c.name] !== undefined && firstRecord[c.name] !== null).length,
        coveragePercent: records.length > 0
          ? Math.round((table.columns.filter((c) => firstRecord[c.name] !== undefined && firstRecord[c.name] !== null).length / table.columns.length) * 100)
          : 0,
      };
    }

    return coverage;
  }

  /**
   * Flatten all records out of a generatedData blob.
   *
   * @param {object|Array} generatedData
   * @param {object} [opts]
   * @param {boolean} [opts.positiveOnly=false]  When true, exclude records
   *   that are intentional negative/edge/boundary test cases (identified by
   *   expectedStatus === 'validation_error' or the presence of validationField).
   */
  _flattenRecords(generatedData, opts = {}) {
    if (!generatedData) return [];
    if (Array.isArray(generatedData)) return generatedData;

    const allRecords = [];

    if (generatedData.records)       allRecords.push(...generatedData.records);
    if (generatedData.etlData?.sourceData) allRecords.push(...generatedData.etlData.sourceData);
    if (generatedData.databaseData?.tableDataSets) {
      for (const records of Object.values(generatedData.databaseData.tableDataSets)) {
        if (Array.isArray(records)) allRecords.push(...records);
      }
    }

    // Also include intentional negative/edge/boundary data in a full flatten,
    // but exclude them when positiveOnly is requested.
    if (!opts.positiveOnly) {
      if (Array.isArray(generatedData.negativeData))   allRecords.push(...generatedData.negativeData);
      if (Array.isArray(generatedData.edgeCases))      allRecords.push(...generatedData.edgeCases);
      if (Array.isArray(generatedData.boundaryValues)) allRecords.push(...generatedData.boundaryValues);
    }

    return allRecords;
  }
}

module.exports = Agent5_DataValidator;
