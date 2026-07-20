'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 4 – ETL & Database Test Data Generator
 *
 * Responsibility: Generate test data for ETL pipeline validation and database seeding.
 * Produces:
 *   - Source records (raw/messy/un-transformed data)
 *   - Expected transformed records
 *   - Transformation rules
 *   - SQL INSERT statements for DB seeding
 *   - Referential-integrity-safe multi-table data sets
 *   - Cleanup & verification scripts
 */
class Agent4_ETLDatabaseGenerator {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent4_ETLDatabaseGenerator';
  }

  /**
   * Generate ETL & database test data.
   * @param {object} input - { normalizedSchema, recordCount, domain, constraints }
   * @returns {Promise<object>}
   */
  async generate(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Generating ETL & Database test data`);

    const {
      normalizedSchema,
      recordCount = 10,
      domain = 'generic',
      constraints = {},
    } = input;

    try {
      const prompt = this._buildPrompt(normalizedSchema, recordCount, domain, constraints);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.4 });
      let parsed;
      try {
        parsed = this.llm.parseJSON(response);
      } catch {
        parsed = this._generateLocally(normalizedSchema, recordCount, domain);
      }

      const schema = normalizedSchema;
      const tableData = this._generateMultiTableData(schema, recordCount);

      const result = {
        testType: 'etl_database',
        domain,
        recordCount,
        etlData: {
          pipeline: {
            name: `${domain}_ETL_Pipeline`,
            stages: ['Extract', 'Validate', 'Transform', 'Load'],
          },
          sourceData: parsed.sourceData || tableData.sourceData,
          expectedTransformedData: parsed.expectedTransformedData || tableData.transformedData,
          transformationRules: this._buildTransformationRules(schema),
          dataQualityChecks: this._buildDataQualityChecks(schema),
        },
        databaseData: {
          tableDataSets: tableData.tables,
          insertStatements: tableData.insertStatements,
          cleanupStatements: tableData.cleanupStatements,
          verificationQueries: tableData.verificationQueries,
          transactionScripts: this._buildTransactionScripts(schema, recordCount),
        },
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Generated ETL+DB data in ${Date.now() - startTime}ms`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  _buildPrompt(schema, recordCount, domain, constraints) {
    return `You are a senior data engineer specializing in ETL testing and database validation.
Generate ${recordCount} ETL test records for a ${domain} domain.
Schema tables: ${JSON.stringify(schema.tables?.map((t) => t.name) || [])}
Constraints: ${JSON.stringify(constraints)}

Provide messy source data (mixed case, raw strings) and clean expected output.
Respond with JSON:
{
  "sourceData": [ { ...raw fields } ],
  "expectedTransformedData": [ { ...clean fields } ]
}`;
  }

  _generateLocally(schema, recordCount, domain) {
    const sourceData = Array.from({ length: recordCount }, (_, i) => {
      const table = schema?.tables?.[0] || { columns: [] };
      const row = { src_id: i + 1 };
      for (const col of table.columns.filter((c) => !c.primaryKey)) {
        row[`raw_${col.name}`] = this._rawValue(col, domain);
      }
      return row;
    });

    const expectedTransformedData = sourceData.map((r) => {
      const clean = { id: r.src_id };
      for (const [key, val] of Object.entries(r)) {
        if (key === 'src_id') continue;
        const cleanKey = key.replace(/^raw_/, '');
        clean[cleanKey] = typeof val === 'string' ? val.trim().toLowerCase() : val;
      }
      return clean;
    });

    return { sourceData, expectedTransformedData };
  }

  _rawValue(col, domain) {
    const name = col.name.toLowerCase();
    const type = (col.type || '').toLowerCase();

    if (name.includes('email')) return faker.internet.email().toUpperCase();
    if (name.includes('name')) return faker.person.fullName().toUpperCase();
    if (name.includes('phone')) return faker.phone.number();
    if (name.includes('date') || type.includes('date') || type.includes('timestamp'))
      return faker.date.recent({ days: 365 }).toISOString();
    if (name.includes('amount') || name.includes('price') || name.includes('total'))
      return faker.finance.amount({ min: 1, max: 10000, dec: 2 });
    if (name.includes('status'))
      return faker.helpers.arrayElement(['ACTIVE', 'INACTIVE', 'PENDING', 'CLOSED']);
    if (type.includes('int') || type.includes('integer'))
      return faker.number.int({ min: 1, max: 1000 });
    return faker.lorem.word().toUpperCase();
  }

  _generateMultiTableData(schema, recordCount) {
    const tables = schema?.tables || [];
    const generatedIds = {};
    const tableRecords = {};
    const insertStatements = [];
    const cleanupStatements = [];
    const verificationQueries = [];

    // Follow generation order for FK integrity
    const order = schema.generationOrder || tables.map((t) => t.name);

    for (const tableName of order) {
      const table = tables.find((t) => t.name === tableName);
      if (!table) continue;

      const records = [];
      generatedIds[tableName] = [];

      for (let i = 0; i < recordCount; i++) {
        const row = {};
        for (const col of table.columns) {
          if (col.primaryKey && col.type.includes('int')) {
            row[col.name] = i + 1;
            generatedIds[tableName].push(i + 1);
          } else if (col.primaryKey && col.type.includes('varchar')) {
            const id = faker.string.alphanumeric(10).toUpperCase();
            row[col.name] = id;
            generatedIds[tableName].push(id);
          } else {
            // Check FK
            const fk = table.foreignKeys?.find((f) => f.column === col.name);
            if (fk && generatedIds[fk.referencedTable]?.length) {
              row[col.name] = faker.helpers.arrayElement(generatedIds[fk.referencedTable]);
            } else {
              row[col.name] = this._rawValue(col, schema.domain || 'generic');
            }
          }
        }
        records.push(row);

        // Build INSERT
        const cols = table.columns.map((c) => c.name).join(', ');
        const vals = table.columns
          .map((c) => {
            const v = row[c.name];
            if (v === null || v === undefined) return 'NULL';
            if (typeof v === 'number' || typeof v === 'boolean') return String(v);
            return `'${String(v).replace(/'/g, "''")}'`;
          })
          .join(', ');
        insertStatements.push(`INSERT INTO ${tableName} (${cols}) VALUES (${vals});`);
      }

      tableRecords[tableName] = records;
      cleanupStatements.push(`DELETE FROM ${tableName} WHERE ${table.columns.find((c) => c.primaryKey)?.name || 'id'} BETWEEN 1 AND ${recordCount};`);
      verificationQueries.push(`SELECT COUNT(*) AS count FROM ${tableName};`);
      verificationQueries.push(`SELECT * FROM ${tableName} WHERE ${table.columns.find((c) => !c.nullable && !c.primaryKey)?.name || 'id'} IS NULL;`);
    }

    return {
      tables: tableRecords,
      sourceData: Object.values(tableRecords)[0] || [],
      transformedData: Object.values(tableRecords)[0]?.map((r) => ({ ...r, _transformed: true })) || [],
      insertStatements,
      cleanupStatements,
      verificationQueries,
    };
  }

  _buildTransformationRules(schema) {
    const rules = [
      { ruleId: 'TR_001', field: 'email', transformation: 'lowercase', description: 'Convert email to lowercase', severity: 'required' },
      { ruleId: 'TR_002', field: 'full_name', transformation: 'titlecase', description: 'Convert name to TitleCase', severity: 'required' },
      { ruleId: 'TR_003', field: 'phone', transformation: 'normalize_e164', description: 'Normalize phone to E.164 format', severity: 'recommended' },
      { ruleId: 'TR_004', field: 'status', transformation: 'uppercase', description: 'Convert status to uppercase', severity: 'required' },
      { ruleId: 'TR_005', field: 'amount', transformation: 'parse_decimal', description: 'Parse amount string to decimal', severity: 'required' },
      { ruleId: 'TR_006', field: 'date_fields', transformation: 'iso8601', description: 'Normalize dates to ISO 8601', severity: 'required' },
      { ruleId: 'TR_007', field: 'all_strings', transformation: 'trim_whitespace', description: 'Trim leading/trailing whitespace', severity: 'required' },
      { ruleId: 'TR_008', field: 'null_handling', transformation: 'default_values', description: 'Replace NULLs with domain defaults', severity: 'recommended' },
    ];
    return rules;
  }

  _buildDataQualityChecks(schema) {
    return [
      { checkId: 'DQ_001', type: 'completeness', description: 'No NULL values in NOT NULL columns', query: 'SELECT * FROM {table} WHERE {col} IS NULL' },
      { checkId: 'DQ_002', type: 'uniqueness', description: 'No duplicate values in UNIQUE columns', query: 'SELECT {col}, COUNT(*) FROM {table} GROUP BY {col} HAVING COUNT(*) > 1' },
      { checkId: 'DQ_003', type: 'referential_integrity', description: 'All FK values exist in referenced table', query: 'SELECT a.* FROM {table} a LEFT JOIN {ref_table} b ON a.{fk_col} = b.{ref_col} WHERE b.{ref_col} IS NULL' },
      { checkId: 'DQ_004', type: 'format_validation', description: 'Email format matches RFC 5321', regex: '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$' },
      { checkId: 'DQ_005', type: 'range_check', description: 'Numeric values within expected range', query: 'SELECT * FROM {table} WHERE {col} < {min} OR {col} > {max}' },
      { checkId: 'DQ_006', type: 'row_count', description: 'Source and target record counts match', query: 'SELECT COUNT(*) FROM {source_table}; SELECT COUNT(*) FROM {target_table}' },
    ];
  }

  _buildTransactionScripts(schema, recordCount) {
    const table = schema?.tables?.[0] || { name: 'entities', columns: [] };
    return [
      {
        name: 'bulk_insert_transaction',
        description: 'Wrap all INSERTs in a single transaction',
        script: `BEGIN TRANSACTION;\n-- INSERT statements here\nCOMMIT;`,
      },
      {
        name: 'rollback_test',
        description: 'Test transaction rollback on constraint violation',
        script: `BEGIN TRANSACTION;\n-- Intentionally violate constraint\nROLLBACK;`,
      },
      {
        name: 'savepoint_test',
        description: 'Test savepoints within a transaction',
        script: `BEGIN TRANSACTION;\nSAVEPOINT sp1;\n-- partial inserts\nROLLBACK TO SAVEPOINT sp1;\nCOMMIT;`,
      },
      {
        name: 'cleanup_script',
        description: 'Full test data cleanup',
        script: schema.generationOrder
          ? [...schema.generationOrder].reverse().map((t) => `DELETE FROM ${t};`).join('\n')
          : `DELETE FROM ${table.name};`,
      },
    ];
  }
}

module.exports = Agent4_ETLDatabaseGenerator;
