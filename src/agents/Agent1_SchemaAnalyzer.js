'use strict';

const logger = require('../utils/logger');

/**
 * Agent 1 – Schema Analyzer
 *
 * Responsibility: Receive an input schema (JSON, SQL DDL, or OpenAPI spec) and
 * produce a normalized internal schema description that all other agents consume.
 * It also infers data types, relationships, constraints, and recommended generation order.
 */
class Agent1_SchemaAnalyzer {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent1_SchemaAnalyzer';
  }

  /**
   * Analyze the input schema and return a normalized schema descriptor.
   * @param {object} input - { schemaType, rawSchema, domain, testType }
   * @returns {Promise<object>} normalizedSchema
   */
  async analyze(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Starting schema analysis`);

    try {
      const { schemaType = 'json', rawSchema, domain = 'generic', testType = 'all' } = input;

      // If no schema is provided, generate a default schema for the domain
      if (!rawSchema) {
        return this._buildDefaultSchema(domain, testType);
      }

      const prompt = this._buildPrompt(schemaType, rawSchema, domain, testType);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.2 });
      const result = this.llm.parseJSON(response);

      logger.info(`[${this.name}] Schema analyzed in ${Date.now() - startTime}ms`);
      return { ...result, _agentMeta: { agent: this.name, durationMs: Date.now() - startTime } };
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  _buildPrompt(schemaType, rawSchema, domain, testType) {
    const schemaStr = typeof rawSchema === 'string' ? rawSchema : JSON.stringify(rawSchema, null, 2);
    return `You are a senior database architect and test data engineer.
Analyze the following ${schemaType.toUpperCase()} schema for a ${domain} application.
The target test type is: ${testType}.

SCHEMA:
${schemaStr}

Return a JSON object with EXACTLY this structure:
{
  "schemaName": "<name>",
  "tables": [
    {
      "name": "<table_name>",
      "columns": [
        {
          "name": "<col>",
          "type": "<data_type>",
          "nullable": <bool>,
          "unique": <bool>,
          "primaryKey": <bool>,
          "defaultValue": <value_or_null>,
          "constraints": []
        }
      ],
      "foreignKeys": [
        { "column": "<col>", "referencedTable": "<table>", "referencedColumn": "<col>" }
      ]
    }
  ],
  "suggestedDataTypes": { "<column_name>": "<faker_type>" },
  "generationOrder": ["<table1>", "<table2>"],
  "domain": "${domain}",
  "testType": "${testType}"
}`;
  }

  _buildDefaultSchema(domain, testType) {
    const schemas = {
      ecommerce: {
        schemaName: 'Ecommerce',
        tables: [
          {
            name: 'users',
            columns: [
              { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
              { name: 'email', type: 'varchar(120)', nullable: false, unique: true },
              { name: 'full_name', type: 'varchar(100)', nullable: false, unique: false },
              { name: 'phone', type: 'varchar(20)', nullable: true, unique: false },
              { name: 'created_at', type: 'timestamp', nullable: false, unique: false },
            ],
            foreignKeys: [],
          },
          {
            name: 'products',
            columns: [
              { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
              { name: 'name', type: 'varchar(200)', nullable: false, unique: false },
              { name: 'price', type: 'decimal(10,2)', nullable: false, unique: false },
              { name: 'stock', type: 'integer', nullable: false, unique: false },
              { name: 'category', type: 'varchar(50)', nullable: false, unique: false },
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
              { name: 'created_at', type: 'timestamp', nullable: false, unique: false },
            ],
            foreignKeys: [{ column: 'user_id', referencedTable: 'users', referencedColumn: 'id' }],
          },
        ],
        suggestedDataTypes: { email: 'email', full_name: 'fullName', phone: 'phone', price: 'price', stock: 'integer' },
        generationOrder: ['users', 'products', 'orders'],
        domain,
        testType,
      },
      healthcare: {
        schemaName: 'Healthcare',
        tables: [
          {
            name: 'patients',
            columns: [
              { name: 'patient_id', type: 'varchar(20)', nullable: false, unique: true, primaryKey: true },
              { name: 'first_name', type: 'varchar(50)', nullable: false, unique: false },
              { name: 'last_name', type: 'varchar(50)', nullable: false, unique: false },
              { name: 'date_of_birth', type: 'date', nullable: false, unique: false },
              { name: 'gender', type: 'varchar(10)', nullable: false, unique: false },
              { name: 'blood_type', type: 'varchar(5)', nullable: true, unique: false },
            ],
            foreignKeys: [],
          },
          {
            name: 'appointments',
            columns: [
              { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
              { name: 'patient_id', type: 'varchar(20)', nullable: false, unique: false },
              { name: 'doctor_name', type: 'varchar(100)', nullable: false, unique: false },
              { name: 'appointment_date', type: 'datetime', nullable: false, unique: false },
              { name: 'diagnosis', type: 'text', nullable: true, unique: false },
            ],
            foreignKeys: [{ column: 'patient_id', referencedTable: 'patients', referencedColumn: 'patient_id' }],
          },
        ],
        suggestedDataTypes: { first_name: 'firstName', last_name: 'lastName', date_of_birth: 'birthdate' },
        generationOrder: ['patients', 'appointments'],
        domain,
        testType,
      },
      finance: {
        schemaName: 'Finance',
        tables: [
          {
            name: 'accounts',
            columns: [
              { name: 'account_id', type: 'varchar(20)', nullable: false, unique: true, primaryKey: true },
              { name: 'account_holder', type: 'varchar(100)', nullable: false, unique: false },
              { name: 'account_type', type: 'varchar(20)', nullable: false, unique: false },
              { name: 'balance', type: 'decimal(15,2)', nullable: false, unique: false },
              { name: 'currency', type: 'varchar(3)', nullable: false, unique: false },
            ],
            foreignKeys: [],
          },
          {
            name: 'transactions',
            columns: [
              { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
              { name: 'account_id', type: 'varchar(20)', nullable: false, unique: false },
              { name: 'amount', type: 'decimal(15,2)', nullable: false, unique: false },
              { name: 'type', type: 'varchar(20)', nullable: false, unique: false },
              { name: 'timestamp', type: 'timestamp', nullable: false, unique: false },
            ],
            foreignKeys: [{ column: 'account_id', referencedTable: 'accounts', referencedColumn: 'account_id' }],
          },
        ],
        suggestedDataTypes: { balance: 'amount', amount: 'amount', currency: 'currencyCode' },
        generationOrder: ['accounts', 'transactions'],
        domain,
        testType,
      },
    };

    const schema = schemas[domain] || {
      schemaName: 'Generic',
      tables: [
        {
          name: 'entities',
          columns: [
            { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
            { name: 'name', type: 'varchar(100)', nullable: false, unique: false },
            { name: 'description', type: 'text', nullable: true, unique: false },
            { name: 'created_at', type: 'timestamp', nullable: false, unique: false },
          ],
          foreignKeys: [],
        },
      ],
      suggestedDataTypes: { name: 'word', description: 'sentence' },
      generationOrder: ['entities'],
      domain,
      testType,
    };

    schema._agentMeta = { agent: this.name, durationMs: 0, defaultSchema: true };
    return schema;
  }
}

module.exports = Agent1_SchemaAnalyzer;
