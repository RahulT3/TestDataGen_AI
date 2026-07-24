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
      const isInsuranceDomain = domain === 'insurance' || domain === 'auto_insurance';
      const prompt = this._buildPrompt(normalizedSchema, recordCount, domain, constraints);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.4 });
      let parsed;
      try {
        parsed = this.llm.parseJSON(response);
      } catch {
        parsed = this._generateLocally(normalizedSchema, recordCount, domain);
      }

      // For insurance domain, always use the local POLICY_HOLDER generator so
      // that rejectedRecords / etlErrorTable are guaranteed to be populated.
      const localData = isInsuranceDomain
        ? this._generatePolicyHolderETL(recordCount)
        : null;

      const schema = normalizedSchema;
      const tableData = this._generateMultiTableData(schema, recordCount, domain);

      const result = {
        testType: 'etl_database',
        domain,
        recordCount,
        etlData: {
          pipeline: {
            name: `${domain}_ETL_Pipeline`,
            stages: ['Extract', 'Validate', 'Transform', 'Load'],
          },
          sourceData:               localData ? localData.sourceData               : (parsed.sourceData               || tableData.sourceData),
          expectedTransformedData:  localData ? localData.expectedTransformedData  : (parsed.expectedTransformedData  || tableData.transformedData),
          rejectedRecords:          localData ? localData.rejectedRecords           : (parsed.rejectedRecords          || []),
          etlErrorTable:            localData ? localData.etlErrorTable             : (parsed.etlErrorTable            || []),
          testScenarios:            localData ? (localData.testScenarios || {})     : {},
          transformationRules: this._buildTransformationRules(schema, domain),
          dataQualityChecks:   this._buildDataQualityChecks(schema, domain),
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
Generate exactly ${recordCount} records for a ${domain} ETL pipeline test.
Record count: ${recordCount} records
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
    // Insurance domain → POLICY_HOLDER-specific generation
    if (domain === 'insurance' || domain === 'auto_insurance') {
      return this._generatePolicyHolderETL(recordCount);
    }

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

  /**
   * Generate ETL test data specifically for the POLICY_HOLDER table
   * (Story ETL-POLICYHOLDER-001 + ETL-POLICYHOLDER-002).
   *
   * Covers all test categories:
   *   AC1  – valid/happy-path records (sourceData + expectedTransformedData)
   *   AC2  – missing mandatory fields (9 scenarios, one per mandatory column)
   *   AC3  – data load verification (row count reconciliation)
   *   AC4a – invalid email format (5 variants)
   *   AC4b – invalid phone format / length (5 variants)
   *   AC4c – invalid state code (3 variants)
   *   AC4d – invalid / partial ZIP codes (5 variants)
   *   AC4e – future Date_Of_Birth (3 variants)
   *   AC4f – boundary-length data (at-limit, over-limit per column)
   *   AC5a – duplicate Email_ID records (3 variants)
   *   AC5b – unicode / special-character data
   *   AC3b – data reconciliation scenarios (counts, checksums)
   *   AC6a-j – source system, intra-file dup, leap year, intl city, etc.
   *   AC7a – invalid lookup / reference data values (ERR-REF-*)
   *   AC7b – valid lookup / reference data values
   *   AC7c – reference-data reconciliation SQL checks (REC-013..015)
   */
  _generatePolicyHolderETL(recordCount) {
    const US_STATES = ['TX','CA','FL','NY','IL','PA','OH','GA','NC','MI','AZ','WA','CO','NV','OR'];
    const SRC_SYSTEMS = ['CRM_SYSTEM','PORTAL','AGENT_PORTAL','MIGRATION'];
    const MANDATORY   = ['Policy_Holder_First_Name','Policy_Holder_Last_Name','Date_Of_Birth',
                         'City','Address_Line_1','State','Primary_Contact_Number','Zip_Code','Email_ID'];

    // ─────────────────────────────────────────────────────────────────────
    // Helpers
    // ─────────────────────────────────────────────────────────────────────
    const _tc = s => s ? s.trim().replace(/\b(\w)(\w*)/g, (_,a,b) => a.toUpperCase()+b.toLowerCase()) : s;
    const _now = () => new Date().toISOString();
    const _baseRecord = (srcId, overrides = {}) => ({
      SRC_ID:                        srcId,
      RAW_FIRST_NAME:                'JOHN',
      RAW_MIDDLE_NAME:               null,
      RAW_LAST_NAME:                 'DOE',
      RAW_DATE_OF_BIRTH:             '1985-06-15T00:00:00.000Z',
      RAW_CITY:                      'AUSTIN',
      RAW_ADDRESS_LINE_1:            '123 MAIN ST',
      RAW_ADDRESS_LINE_2:            null,
      RAW_STATE:                     'TX',
      RAW_PRIMARY_CONTACT_NUMBER:    '+15125550100',
      RAW_ALTERNATE_CONTACT_NUMBER:  null,
      RAW_ZIP_CODE:                  '78701',
      RAW_EMAIL_ID:                  `test${srcId}@example.com`,
      SRC_LOAD_TIMESTAMP:            _now(),
      SRC_SYSTEM:                    'CRM_SYSTEM',
      ...overrides,
    });

    // ─────────────────────────────────────────────────────────────────────
    // AC1 – Happy-path source records (raw / messy)
    // ─────────────────────────────────────────────────────────────────────
    const sourceData = Array.from({ length: recordCount }, (_, i) => {
      const state = faker.helpers.arrayElement(US_STATES);
      return {
        SRC_ID:                        i + 1,
        RAW_FIRST_NAME:                faker.person.firstName().toUpperCase(),
        RAW_MIDDLE_NAME:               Math.random() > 0.4 ? faker.person.firstName().toUpperCase() : '',
        RAW_LAST_NAME:                 faker.person.lastName().toUpperCase(),
        RAW_DATE_OF_BIRTH:             faker.date.birthdate({ min: 18, max: 75, mode: 'age' }).toISOString(),
        RAW_CITY:                      `  ${faker.location.city().toUpperCase()}  `,
        RAW_ADDRESS_LINE_1:            faker.location.streetAddress().toUpperCase(),
        RAW_ADDRESS_LINE_2:            Math.random() > 0.5 ? `APT ${faker.number.int({min:1,max:999})}` : null,
        RAW_STATE:                     state,
        RAW_PRIMARY_CONTACT_NUMBER:    `+1${faker.string.numeric(10)}`,
        RAW_ALTERNATE_CONTACT_NUMBER:  Math.random() > 0.5 ? `+1${faker.string.numeric(10)}` : null,
        RAW_ZIP_CODE:                  faker.location.zipCode('#####'),
        RAW_EMAIL_ID:                  faker.internet.email().toUpperCase(),
        SRC_LOAD_TIMESTAMP:            _now(),
        SRC_SYSTEM:                    faker.helpers.arrayElement(SRC_SYSTEMS),
      };
    });

    // AC1 – Expected transformed records
    const expectedTransformedData = sourceData.map(r => ({
      Policy_Holder_ID:            r.SRC_ID,
      Policy_Holder_First_Name:    _tc(r.RAW_FIRST_NAME),
      Policy_Holder_Middle_Name:   r.RAW_MIDDLE_NAME ? _tc(r.RAW_MIDDLE_NAME) : null,
      Policy_Holder_Last_Name:     _tc(r.RAW_LAST_NAME),
      Date_Of_Birth:               r.RAW_DATE_OF_BIRTH.split('T')[0],
      City:                        _tc(r.RAW_CITY),
      Address_Line_1:              r.RAW_ADDRESS_LINE_1.trim(),
      Address_Line_2:              r.RAW_ADDRESS_LINE_2 || null,
      State:                       r.RAW_STATE.trim().toUpperCase(),
      Primary_Contact_Number:      r.RAW_PRIMARY_CONTACT_NUMBER.trim(),
      Alternate_Contact_Number:    r.RAW_ALTERNATE_CONTACT_NUMBER || null,
      Zip_Code:                    r.RAW_ZIP_CODE.trim(),
      Email_ID:                    r.RAW_EMAIL_ID.trim().toLowerCase(),
      ETL_LOAD_TIMESTAMP:          _now(),
      ETL_STATUS:                  'LOADED',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC2 – Missing mandatory fields (9 scenarios, one per mandatory col)
    // ─────────────────────────────────────────────────────────────────────
    const missingMandatoryRecords = MANDATORY.map((field, i) => ({
      ..._baseRecord(1000 + i + 1, {
        TEST_CATEGORY:    'AC2 – Missing Mandatory Field',
        SCENARIO_ID:      `AC2-00${i+1}`,
        SCENARIO_DESC:    `${field} is NULL/blank`,
        RAW_FIRST_NAME:   field === 'Policy_Holder_First_Name' ? ''    : 'JOHN',
        RAW_LAST_NAME:    field === 'Policy_Holder_Last_Name'  ? ''    : 'DOE',
        RAW_DATE_OF_BIRTH: field === 'Date_Of_Birth'           ? ''    : '1985-06-15T00:00:00.000Z',
        RAW_CITY:         field === 'City'                     ? ''    : 'AUSTIN',
        RAW_ADDRESS_LINE_1: field === 'Address_Line_1'         ? ''    : '123 MAIN ST',
        RAW_STATE:        field === 'State'                    ? ''    : 'TX',
        RAW_PRIMARY_CONTACT_NUMBER: field === 'Primary_Contact_Number' ? '' : '+15125550100',
        RAW_ZIP_CODE:     field === 'Zip_Code'                 ? ''    : '78701',
        RAW_EMAIL_ID:     field === 'Email_ID'                 ? ''    : `ac2test${i}@example.com`,
      }),
      REJECTION_REASON:  `${field.replace(/_/g,' ')} is NULL or blank`,
      ETL_STATUS:        'REJECTED',
      ETL_ERROR_CODE:    'ERR-MND-00' + (i+1),
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC4a – Invalid Email format (5 variants)
    // ─────────────────────────────────────────────────────────────────────
    const invalidEmailRecords = [
      { srcId: 2001, email: 'noatsign.com',          desc: 'Missing @ symbol' },
      { srcId: 2002, email: '@nodomain.com',          desc: 'Missing local part' },
      { srcId: 2003, email: 'double@@domain.com',     desc: 'Double @ symbol' },
      { srcId: 2004, email: 'spaces in@email.com',    desc: 'Spaces in email' },
      { srcId: 2005, email: 'missing.tld@domain',     desc: 'Missing TLD (no dot after domain)' },
    ].map(({srcId, email, desc}) => ({
      ..._baseRecord(srcId, { RAW_EMAIL_ID: email, RAW_ZIP_CODE: '75001' }),
      TEST_CATEGORY:  'AC4a – Invalid Email Format',
      SCENARIO_ID:    `AC4a-${String(srcId-2000).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: `Email_ID "${email}" does not match RFC 5321 format`,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: 'ERR-FMT-EMAIL',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC4b – Invalid Phone format / length (5 variants)
    // ─────────────────────────────────────────────────────────────────────
    const invalidPhoneRecords = [
      { srcId: 2011, phone: 'ABC-DEF-GHIJ',                 desc: 'Non-numeric characters' },
      { srcId: 2012, phone: '+1-512-555-0404-EXT-9999',     desc: 'Exceeds VARCHAR(15) – 25 chars' },
      { srcId: 2013, phone: '123',                          desc: 'Too short – 3 digits only' },
      { srcId: 2014, phone: '',                             desc: 'Empty phone (mandatory field)' },
      { srcId: 2015, phone: '+1 (555) 555-55555 x123456',  desc: 'Formatted with extensions – too long' },
    ].map(({srcId, phone, desc}) => ({
      ..._baseRecord(srcId, { RAW_PRIMARY_CONTACT_NUMBER: phone }),
      TEST_CATEGORY:  'AC4b – Invalid Phone Number',
      SCENARIO_ID:    `AC4b-${String(srcId-2010).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: phone === ''
        ? 'Primary_Contact_Number is NULL or blank (mandatory field)'
        : `Primary_Contact_Number "${phone.substring(0,20)}" is invalid`,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: phone === '' ? 'ERR-MND-PHONE' : 'ERR-FMT-PHONE',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC4c – Invalid State code (3 variants)
    // ─────────────────────────────────────────────────────────────────────
    const invalidStateRecords = [
      { srcId: 2021, state: 'XX',         desc: 'Non-existent US state code' },
      { srcId: 2022, state: 'TEXAS',      desc: 'Full state name instead of 2-letter code' },
      { srcId: 2023, state: '99',         desc: 'Numeric state code' },
      { srcId: 2024, state: '',           desc: 'Empty state (mandatory field)' },
    ].map(({srcId, state, desc}) => ({
      ..._baseRecord(srcId, { RAW_STATE: state }),
      TEST_CATEGORY:  'AC4c – Invalid State Code',
      SCENARIO_ID:    `AC4c-${String(srcId-2020).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: state === ''
        ? 'State is NULL or blank (mandatory field)'
        : `State "${state}" is not a valid 2-letter US state code`,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: state === '' ? 'ERR-MND-STATE' : 'ERR-FMT-STATE',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC4d – Invalid ZIP code (5 variants)
    // ─────────────────────────────────────────────────────────────────────
    const invalidZipRecords = [
      { srcId: 2031, zip: 'ABCDE',    desc: 'Non-numeric ZIP' },
      { srcId: 2032, zip: '1234',     desc: 'Only 4 digits (too short)' },
      { srcId: 2033, zip: '123456',   desc: '6 digits (too long, not ZIP+4)' },
      { srcId: 2034, zip: '78701-AB', desc: 'ZIP+4 with non-numeric extension' },
      { srcId: 2035, zip: '',         desc: 'Empty ZIP (mandatory field)' },
    ].map(({srcId, zip, desc}) => ({
      ..._baseRecord(srcId, { RAW_ZIP_CODE: zip }),
      TEST_CATEGORY:  'AC4d – Invalid ZIP Code',
      SCENARIO_ID:    `AC4d-${String(srcId-2030).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: zip === ''
        ? 'Zip_Code is NULL or blank (mandatory field)'
        : `Zip_Code "${zip}" does not match ^[0-9]{5}(-[0-9]{4})?$`,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: zip === '' ? 'ERR-MND-ZIP' : 'ERR-FMT-ZIP',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC4e – Future Date_Of_Birth (3 variants)
    // ─────────────────────────────────────────────────────────────────────
    const futureYear = new Date().getFullYear() + 5;
    const futureDobRecords = [
      { srcId: 2041, dob: `${futureYear}-01-15T00:00:00.000Z`, desc: `DOB ${futureYear} – 5 years in future` },
      { srcId: 2042, dob: '2099-12-31T00:00:00.000Z',          desc: 'DOB year 2099 – far future' },
      { srcId: 2043, dob: new Date(Date.now() + 86400000).toISOString(), desc: 'DOB tomorrow – 1 day in future' },
    ].map(({srcId, dob, desc}) => ({
      ..._baseRecord(srcId, { RAW_DATE_OF_BIRTH: dob }),
      TEST_CATEGORY:  'AC4e – Future Date_Of_Birth',
      SCENARIO_ID:    `AC4e-${String(srcId-2040).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: `Date_Of_Birth "${dob.split('T')[0]}" is a future date`,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: 'ERR-FMT-DOB-FUTURE',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC4f – Boundary-length data (at-limit and over-limit per column)
    // ─────────────────────────────────────────────────────────────────────
    const boundaryRecords = [
      // At-limit (valid – should LOAD)
      { srcId: 2051, desc: 'First Name = 100 chars (at VARCHAR(100) limit)',
        overrides: { RAW_FIRST_NAME: 'A'.repeat(100) }, status: 'LOADED', reason: null },
      { srcId: 2052, desc: 'Last Name = 100 chars (at VARCHAR(100) limit)',
        overrides: { RAW_LAST_NAME: 'B'.repeat(100) }, status: 'LOADED', reason: null },
      { srcId: 2053, desc: 'Address Line 1 = 255 chars (at VARCHAR(255) limit)',
        overrides: { RAW_ADDRESS_LINE_1: '1 ' + 'X'.repeat(253) }, status: 'LOADED', reason: null },
      { srcId: 2054, desc: 'Email = 254 chars (at VARCHAR(254) limit)',
        overrides: { RAW_EMAIL_ID: 'a'.repeat(243) + '@example.com' }, status: 'LOADED', reason: null },
      // Over-limit (invalid – should REJECT)
      { srcId: 2055, desc: 'First Name = 101 chars (exceeds VARCHAR(100))',
        overrides: { RAW_FIRST_NAME: 'C'.repeat(101) }, status: 'REJECTED',
        reason: 'Policy_Holder_First_Name exceeds VARCHAR(100) – 101 chars' },
      { srcId: 2056, desc: 'Phone = 16 chars (exceeds VARCHAR(15))',
        overrides: { RAW_PRIMARY_CONTACT_NUMBER: '+15125550100123' }, status: 'REJECTED',
        reason: 'Primary_Contact_Number exceeds VARCHAR(15) – 16 chars' },
      { srcId: 2057, desc: 'Email = 255 chars (exceeds VARCHAR(254))',
        overrides: { RAW_EMAIL_ID: 'b'.repeat(244) + '@example.com' }, status: 'REJECTED',
        reason: 'Email_ID exceeds VARCHAR(254) – 255 chars' },
      { srcId: 2058, desc: 'ZIP = 11 chars (exceeds VARCHAR(10))',
        overrides: { RAW_ZIP_CODE: '78701-12345' }, status: 'REJECTED',
        reason: 'Zip_Code exceeds VARCHAR(10) – 11 chars' },
    ].map(({srcId, desc, overrides, status, reason}) => ({
      ..._baseRecord(srcId, overrides),
      TEST_CATEGORY:  'AC4f – Boundary Length',
      SCENARIO_ID:    `AC4f-${String(srcId-2050).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     status,
      ETL_ERROR_CODE: status === 'REJECTED' ? 'ERR-LEN-OVERFLOW' : null,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC5a – Duplicate records (3 variants)
    // ─────────────────────────────────────────────────────────────────────
    const existingEmail = expectedTransformedData[0]?.Email_ID || 'existing.holder@example.com';
    const duplicateRecords = [
      { srcId: 3001, email: existingEmail,
        desc: `Email_ID "${existingEmail}" already loaded in POLICY_HOLDER (exact duplicate)`,
        reason: `Email_ID "${existingEmail}" already exists in POLICY_HOLDER table` },
      { srcId: 3002, email: existingEmail.toUpperCase(),
        desc: 'Same email as SRC_ID 1 but uppercase – case-insensitive duplicate',
        reason: `Email_ID (case-insensitive) "${existingEmail}" already exists` },
      { srcId: 3003, email: expectedTransformedData[1]?.Email_ID || 'second.holder@example.com',
        desc: 'Duplicate of second loaded record – different name, same email',
        reason: `Email_ID already exists in POLICY_HOLDER table` },
    ].map(({srcId, email, desc, reason}) => ({
      ..._baseRecord(srcId, { RAW_EMAIL_ID: email }),
      TEST_CATEGORY:  'AC5a – Duplicate Email',
      SCENARIO_ID:    `AC5a-${String(srcId-3000).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: 'ERR-DUP-EMAIL',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC5b – Unicode / special-character data (mixed: some valid, some reject)
    // ─────────────────────────────────────────────────────────────────────
    const unicodeRecords = [
      // Valid – names with accents, hyphens, apostrophes
      { srcId: 4001, fn: "JOSÉ",       ln: "GARCÍA",          email: 'jose.garcia@example.com',   status: 'LOADED',   reason: null, desc: 'Accented characters in name (valid)' },
      { srcId: 4002, fn: "MARIE-ANNE", ln: "O'BRIEN",         email: 'marie.obrien@example.com',  status: 'LOADED',   reason: null, desc: 'Hyphen and apostrophe in name (valid)' },
      { srcId: 4003, fn: "BJÖRN",      ln: "ÅNGSTRÖM",        email: 'bjorn.angstrom@example.com',status: 'LOADED',   reason: null, desc: 'Nordic characters (valid)' },
      // Invalid – SQL injection / XSS / control characters
      { srcId: 4004, fn: "'; DROP TABLE POLICY_HOLDER;--", ln: 'HACK', email: 'sql@test.com', status: 'REJECTED',
        reason: "First name contains SQL injection pattern", desc: 'SQL injection attempt in first name' },
      { srcId: 4005, fn: '<script>alert(1)</script>', ln: 'XSS',  email: 'xss@test.com',  status: 'REJECTED',
        reason: "First name contains HTML/script injection", desc: 'XSS attempt in first name' },
      { srcId: 4006, fn: 'VALID',  ln: 'USER', email: 'valid\ttab@example.com', status: 'REJECTED',
        reason: "Email_ID contains control characters", desc: 'Tab character in email' },
    ].map(({srcId, fn, ln, email, status, reason, desc}) => ({
      ..._baseRecord(srcId, { RAW_FIRST_NAME: fn, RAW_LAST_NAME: ln, RAW_EMAIL_ID: email }),
      TEST_CATEGORY:  'AC5b – Unicode / Special Characters',
      SCENARIO_ID:    `AC5b-${String(srcId-4000).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     status,
      ETL_ERROR_CODE: status === 'REJECTED' ? 'ERR-SEC-INJECT' : null,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Invalid DOB formats (wrong pattern, not just future)
    // ─────────────────────────────────────────────────────────────────────
    const invalidDobFormatRecords = [
      { srcId: 2061, dob: '15-06-1985',      desc: 'DD-MM-YYYY instead of YYYY-MM-DD' },
      { srcId: 2062, dob: '06/15/1985',      desc: 'MM/DD/YYYY slash format' },
      { srcId: 2063, dob: '1985/06/15',      desc: 'YYYY/MM/DD slash format' },
      { srcId: 2064, dob: 'June 15, 1985',   desc: 'Textual month format' },
      { srcId: 2065, dob: '19850615',        desc: 'No separators YYYYMMDD' },
      { srcId: 2066, dob: '1985-13-01',      desc: 'Invalid month 13' },
      { srcId: 2067, dob: '1985-02-30',      desc: 'Invalid day 30 in February' },
      { srcId: 2068, dob: 'NOT-A-DATE',      desc: 'Completely non-date string' },
    ].map(({srcId, dob, desc}) => ({
      ..._baseRecord(srcId, { RAW_DATE_OF_BIRTH: dob }),
      TEST_CATEGORY:  'AC4g – Invalid DOB Format',
      SCENARIO_ID:    `AC4g-${String(srcId-2060).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: `Date_Of_Birth "${dob}" does not match YYYY-MM-DD format or is an invalid date`,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: 'ERR-FMT-DOB',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: City validation scenarios
    // ─────────────────────────────────────────────────────────────────────
    const cityValidationRecords = [
      { srcId: 2071, city: '',                     desc: 'Empty city (mandatory)',              status: 'REJECTED', code: 'ERR-MND-CITY',   reason: 'City is NULL or blank (mandatory field)' },
      { srcId: 2072, city: '1',                    desc: 'Single-char city – too short',        status: 'REJECTED', code: 'ERR-FMT-CITY',   reason: 'City "1" is too short (min 2 chars)' },
      { srcId: 2073, city: 'A'.repeat(101),        desc: 'City = 101 chars (exceeds VARCHAR(100))', status: 'REJECTED', code: 'ERR-LEN-CITY', reason: 'City exceeds VARCHAR(100) – 101 chars' },
      { srcId: 2074, city: '12345',                desc: 'Numeric-only city name',              status: 'REJECTED', code: 'ERR-FMT-CITY',   reason: 'City "12345" contains only numeric characters' },
      { srcId: 2075, city: '  AUSTIN  ',           desc: 'City with leading/trailing spaces – trimmed & loaded', status: 'LOADED', code: null, reason: null },
      { srcId: 2076, city: 'New York',             desc: 'Mixed-case city – valid, TitleCase applied', status: 'LOADED', code: null, reason: null },
    ].map(({srcId, city, desc, status, code, reason}) => ({
      ..._baseRecord(srcId, { RAW_CITY: city }),
      TEST_CATEGORY:  'AC4h – City Validation',
      SCENARIO_ID:    `AC4h-${String(srcId-2070).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     status,
      ETL_ERROR_CODE: code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Address validation scenarios
    // ─────────────────────────────────────────────────────────────────────
    const addressValidationRecords = [
      { srcId: 2081, addr1: '',                    addr2: null, desc: 'Empty Address_Line_1 (mandatory)', status: 'REJECTED', code: 'ERR-MND-ADDR1', reason: 'Address_Line_1 is NULL or blank (mandatory field)' },
      { srcId: 2082, addr1: 'X'.repeat(256),       addr2: null, desc: 'Address_Line_1 = 256 chars (exceeds VARCHAR(255))', status: 'REJECTED', code: 'ERR-LEN-ADDR1', reason: 'Address_Line_1 exceeds VARCHAR(255) – 256 chars' },
      { srcId: 2083, addr1: '123 MAIN ST',         addr2: 'Y'.repeat(256), desc: 'Address_Line_2 = 256 chars (exceeds VARCHAR(255))', status: 'REJECTED', code: 'ERR-LEN-ADDR2', reason: 'Address_Line_2 exceeds VARCHAR(255) – 256 chars' },
      { srcId: 2084, addr1: '  456 OAK AVE  ',     addr2: null, desc: 'Address_Line_1 with leading/trailing spaces – trimmed & loaded', status: 'LOADED', code: null, reason: null },
      { srcId: 2085, addr1: '789 elm street',      addr2: 'apt 5', desc: 'Lowercase address – ETL should uppercase or pass as-is', status: 'LOADED', code: null, reason: null },
    ].map(({srcId, addr1, addr2, desc, status, code, reason}) => ({
      ..._baseRecord(srcId, { RAW_ADDRESS_LINE_1: addr1, RAW_ADDRESS_LINE_2: addr2 }),
      TEST_CATEGORY:  'AC4i – Address Validation',
      SCENARIO_ID:    `AC4i-${String(srcId-2080).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     status,
      ETL_ERROR_CODE: code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Alternate Contact Number validation
    // ─────────────────────────────────────────────────────────────────────
    const alternatePhoneRecords = [
      { srcId: 2091, alt: null,                          desc: 'NULL alternate phone – optional, should LOAD',      status: 'LOADED',   code: null,             reason: null },
      { srcId: 2092, alt: '',                            desc: 'Empty string alternate phone – treated as NULL',    status: 'LOADED',   code: null,             reason: null },
      { srcId: 2093, alt: 'XYZ-NOT-A-PHONE',            desc: 'Non-numeric alternate phone',                       status: 'REJECTED', code: 'ERR-FMT-ALT-PH', reason: 'Alternate_Contact_Number "XYZ-NOT-A-PHO" is not a valid phone' },
      { srcId: 2094, alt: '+1-512-555-9999-EXT-12345',  desc: 'Alternate phone exceeds VARCHAR(15)',                status: 'REJECTED', code: 'ERR-LEN-ALT-PH', reason: 'Alternate_Contact_Number exceeds VARCHAR(15)' },
      { srcId: 2095, alt: '+15125550100',                desc: 'Alternate phone same as primary – duplicate phones', status: 'REJECTED', code: 'ERR-DUP-PHONE',  reason: 'Alternate_Contact_Number is same as Primary_Contact_Number' },
    ].map(({srcId, alt, desc, status, code, reason}) => ({
      ..._baseRecord(srcId, { RAW_ALTERNATE_CONTACT_NUMBER: alt }),
      TEST_CATEGORY:  'AC4j – Alternate Phone Validation',
      SCENARIO_ID:    `AC4j-${String(srcId-2090).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     status,
      ETL_ERROR_CODE: code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Whitespace / trimming transformation scenarios
    // ─────────────────────────────────────────────────────────────────────
    const whitespaceRecords = [
      {
        srcId: 5001,
        desc: 'Leading/trailing spaces in First Name – should trim & TitleCase',
        overrides: { RAW_FIRST_NAME: '   JOHN   ', RAW_LAST_NAME: 'DOE' },
        expectedFirst: 'John', status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5002,
        desc: 'Tab characters in City – should reject or sanitize',
        overrides: { RAW_CITY: '\tAUSTIN\t' },
        expectedFirst: null, status: 'REJECTED', code: 'ERR-FMT-WHITESPACE',
        reason: 'City contains tab/control characters',
      },
      {
        srcId: 5003,
        desc: 'Newline in Address_Line_1 – should reject',
        overrides: { RAW_ADDRESS_LINE_1: '123 MAIN\nST' },
        expectedFirst: null, status: 'REJECTED', code: 'ERR-FMT-WHITESPACE',
        reason: 'Address_Line_1 contains newline characters',
      },
      {
        srcId: 5004,
        desc: 'Multiple internal spaces in Last Name – should normalize to single space',
        overrides: { RAW_LAST_NAME: 'DE   LA   ROSA' },
        expectedFirst: null, status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5005,
        desc: 'Email with leading space – should trim & lowercase',
        overrides: { RAW_EMAIL_ID: '  JOHN.DOE@EXAMPLE.COM  ' },
        expectedFirst: null, status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5006,
        desc: 'ZIP with trailing space – should trim & load',
        overrides: { RAW_ZIP_CODE: '78701 ' },
        expectedFirst: null, status: 'LOADED', code: null, reason: null,
      },
    ].map(({srcId, desc, overrides, status, code, reason}) => ({
      ..._baseRecord(srcId, overrides),
      TEST_CATEGORY:  'AC5c – Whitespace Handling',
      SCENARIO_ID:    `AC5c-${String(srcId-5000).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     status,
      ETL_ERROR_CODE: code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Underage policy holder scenarios (< 18 years old)
    // ─────────────────────────────────────────────────────────────────────
    const today = new Date();
    const underage17 = new Date(today); underage17.setFullYear(today.getFullYear() - 17);
    const underage0  = new Date(today); underage0.setFullYear(today.getFullYear() - 0); underage0.setDate(today.getDate() - 1);
    const underage16 = new Date(today); underage16.setFullYear(today.getFullYear() - 16);
    const ageExact18 = new Date(today); ageExact18.setFullYear(today.getFullYear() - 18);
    const underageRecords = [
      { srcId: 5011, dob: underage17.toISOString(), desc: '17 years old – underage, must reject' },
      { srcId: 5012, dob: underage0.toISOString(),  desc: '0 years old (DOB yesterday) – must reject' },
      { srcId: 5013, dob: underage16.toISOString(), desc: '16 years old – underage, must reject' },
      { srcId: 5014, dob: ageExact18.toISOString(), desc: 'Exactly 18 today – boundary, must LOAD' },
    ].map(({srcId, dob, desc}) => {
      const dobDate = new Date(dob);
      // Use calendar-accurate age: compare year/month/day to avoid floating-point drift
      let age = today.getFullYear() - dobDate.getFullYear();
      const monthDiff = today.getMonth() - dobDate.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dobDate.getDate())) age--;
      const isUnderage = age < 18;
      return {
        ..._baseRecord(srcId, { RAW_DATE_OF_BIRTH: dob }),
        TEST_CATEGORY:  'AC4k – Underage Policy Holder',
        SCENARIO_ID:    `AC4k-${String(srcId-5010).padStart(3,'0')}`,
        SCENARIO_DESC:  desc,
        REJECTION_REASON: isUnderage ? `Policy holder is underage – age ${age} (minimum 18)` : null,
        ETL_STATUS:     isUnderage ? 'REJECTED' : 'LOADED',
        ETL_ERROR_CODE: isUnderage ? 'ERR-BUS-UNDERAGE' : null,
      };
    });

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Data transformation verification scenarios (before vs after)
    // ─────────────────────────────────────────────────────────────────────
    const transformationRecords = [
      {
        srcId: 5021,
        desc: 'Email uppercase → lowercase transformation',
        overrides: { RAW_EMAIL_ID: 'JOHN.DOE@EXAMPLE.COM' },
        EXPECTED_TRANSFORMED: 'john.doe@example.com',
        TRANSFORMATION_RULE:  'TR_012: RAW_EMAIL_ID → Email_ID (lowercase_trim)',
        status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5022,
        desc: 'First name uppercase → TitleCase transformation',
        overrides: { RAW_FIRST_NAME: 'MARY ANNE' },
        EXPECTED_TRANSFORMED: 'Mary Anne',
        TRANSFORMATION_RULE:  'TR_001: RAW_FIRST_NAME → Policy_Holder_First_Name (titlecase)',
        status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5023,
        desc: 'ISO timestamp DOB → YYYY-MM-DD date only',
        overrides: { RAW_DATE_OF_BIRTH: '1990-05-20T15:30:00.000Z' },
        EXPECTED_TRANSFORMED: '1990-05-20',
        TRANSFORMATION_RULE:  'TR_004: RAW_DATE_OF_BIRTH → Date_Of_Birth (iso_date truncate)',
        status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5024,
        desc: 'City with spaces → trimmed + TitleCase',
        overrides: { RAW_CITY: '   SAN ANTONIO   ' },
        EXPECTED_TRANSFORMED: 'San Antonio',
        TRANSFORMATION_RULE:  'TR_005: RAW_CITY → City (trim_titlecase)',
        status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5025,
        desc: 'State lowercase → uppercase',
        overrides: { RAW_STATE: 'tx' },
        EXPECTED_TRANSFORMED: 'TX',
        TRANSFORMATION_RULE:  'TR_008: RAW_STATE → State (uppercase_trim)',
        status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 5026,
        desc: 'NULL middle name → NULL in target (not empty string)',
        overrides: { RAW_MIDDLE_NAME: null },
        EXPECTED_TRANSFORMED: null,
        TRANSFORMATION_RULE:  'TR_003: RAW_MIDDLE_NAME → Policy_Holder_Middle_Name (null if blank)',
        status: 'LOADED', code: null, reason: null,
      },
    ].map(({srcId, desc, overrides, EXPECTED_TRANSFORMED, TRANSFORMATION_RULE, status, code, reason}) => ({
      ..._baseRecord(srcId, overrides),
      TEST_CATEGORY:       'AC3c – Transformation Verification',
      SCENARIO_ID:         `AC3c-${String(srcId-5020).padStart(3,'0')}`,
      SCENARIO_DESC:       desc,
      EXPECTED_TRANSFORMED,
      TRANSFORMATION_RULE,
      REJECTION_REASON:    reason,
      ETL_STATUS:          status,
      ETL_ERROR_CODE:      code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Duplicate business key (Phone + DOB combination, not just email)
    // ─────────────────────────────────────────────────────────────────────
    const existingPhone = expectedTransformedData[0]?.Primary_Contact_Number || '+15125550100';
    const existingDob   = expectedTransformedData[0]?.Date_Of_Birth           || '1985-06-15';
    const duplicateBizKeyRecords = [
      {
        srcId: 3011,
        desc: `Same Phone+DOB as SRC_ID 1 – business key duplicate (Phone: ${existingPhone}, DOB: ${existingDob})`,
        overrides: {
          RAW_FIRST_NAME: 'DIFFERENT',
          RAW_LAST_NAME:  'PERSON',
          RAW_EMAIL_ID:   'unique.new.email@example.com',
          RAW_PRIMARY_CONTACT_NUMBER: existingPhone,
          RAW_DATE_OF_BIRTH: existingDob + 'T00:00:00.000Z',
        },
        reason: `Business key duplicate: Phone ${existingPhone} + DOB ${existingDob} already exists`,
      },
      {
        srcId: 3012,
        desc: 'Same full name + DOB combination – potential duplicate person',
        overrides: {
          RAW_FIRST_NAME: sourceData[0]?.RAW_FIRST_NAME || 'JOHN',
          RAW_LAST_NAME:  sourceData[0]?.RAW_LAST_NAME  || 'DOE',
          RAW_EMAIL_ID:   'another.unique@example.com',
          RAW_DATE_OF_BIRTH: sourceData[0]?.RAW_DATE_OF_BIRTH || '1985-06-15T00:00:00.000Z',
        },
        reason: 'Business key duplicate: First Name + Last Name + DOB combination already exists',
      },
      {
        srcId: 3013,
        desc: 'Same record loaded twice from two source systems – exact duplicate',
        overrides: {
          RAW_FIRST_NAME: sourceData[0]?.RAW_FIRST_NAME || 'JOHN',
          RAW_LAST_NAME:  sourceData[0]?.RAW_LAST_NAME  || 'DOE',
          RAW_EMAIL_ID:   sourceData[0]?.RAW_EMAIL_ID   || 'john@example.com',
          SRC_SYSTEM:     'MIGRATION',
        },
        reason: 'Exact duplicate record – same Email_ID, First Name, Last Name, DOB from different source system',
      },
    ].map(({srcId, desc, overrides, reason}) => ({
      ..._baseRecord(srcId, overrides),
      TEST_CATEGORY:  'AC5d – Duplicate Business Key',
      SCENARIO_ID:    `AC5d-${String(srcId-3010).padStart(3,'0')}`,
      SCENARIO_DESC:  desc,
      REJECTION_REASON: reason,
      ETL_STATUS:     'REJECTED',
      ETL_ERROR_CODE: 'ERR-DUP-BIZ-KEY',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC3b – Data reconciliation scenarios
    // ─────────────────────────────────────────────────────────────────────
    const reconciliationScenarios = [
      {
        SCENARIO_ID:    'REC-001',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'Row count: source vs target',
        METRIC:         'ROW_COUNT',
        SOURCE_COUNT:   recordCount,
        LOADED_COUNT:   recordCount,
        REJECTED_COUNT: 0,
        EXPECTED_RESULT:'SOURCE_COUNT = LOADED_COUNT + REJECTED_COUNT',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT COUNT(*) FROM RAW_POLICY_HOLDER; SELECT COUNT(*) FROM POLICY_HOLDER WHERE ETL_STATUS='LOADED';`,
      },
      {
        SCENARIO_ID:    'REC-002',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'No NULL in mandatory fields after load',
        METRIC:         'NULL_CHECK',
        SOURCE_COUNT:   recordCount,
        LOADED_COUNT:   null,
        REJECTED_COUNT: null,
        EXPECTED_RESULT:'Zero rows returned',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT * FROM POLICY_HOLDER WHERE Policy_Holder_First_Name IS NULL OR Policy_Holder_Last_Name IS NULL OR Email_ID IS NULL OR Date_Of_Birth IS NULL OR City IS NULL OR Address_Line_1 IS NULL OR State IS NULL OR Primary_Contact_Number IS NULL OR Zip_Code IS NULL;`,
      },
      {
        SCENARIO_ID:    'REC-003',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'Email uniqueness after load',
        METRIC:         'UNIQUENESS',
        SOURCE_COUNT:   null,
        LOADED_COUNT:   null,
        REJECTED_COUNT: null,
        EXPECTED_RESULT:'Zero rows returned (no duplicates)',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT Email_ID, COUNT(*) FROM POLICY_HOLDER GROUP BY Email_ID HAVING COUNT(*)>1;`,
      },
      {
        SCENARIO_ID:    'REC-004',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'Date_Of_Birth format validation post-load',
        METRIC:         'FORMAT_CHECK',
        SOURCE_COUNT:   null,
        LOADED_COUNT:   null,
        REJECTED_COUNT: null,
        EXPECTED_RESULT:'Zero rows returned',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT * FROM POLICY_HOLDER WHERE Date_Of_Birth NOT REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';`,
      },
      {
        SCENARIO_ID:    'REC-005',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'All rejected records captured in ETL error table',
        METRIC:         'ERROR_LOG',
        SOURCE_COUNT:   null,
        LOADED_COUNT:   null,
        REJECTED_COUNT: null,
        EXPECTED_RESULT:'ETL_ERROR_TABLE row count = total rejected count',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT COUNT(*) FROM ETL_ERROR_TABLE WHERE ETL_RUN_ID = :runId;`,
      },
      {
        SCENARIO_ID:    'REC-006',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'Whitespace trimmed – no leading/trailing spaces in target',
        METRIC:         'TRANSFORM_CHECK',
        SOURCE_COUNT:   null,
        LOADED_COUNT:   null,
        REJECTED_COUNT: null,
        EXPECTED_RESULT:'Zero rows returned',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT * FROM POLICY_HOLDER WHERE Policy_Holder_First_Name != TRIM(Policy_Holder_First_Name) OR City != TRIM(City) OR Email_ID != TRIM(Email_ID);`,
      },
      {
        SCENARIO_ID:    'REC-007',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'Email lowercased – no uppercase in target Email_ID',
        METRIC:         'TRANSFORM_CHECK',
        SOURCE_COUNT:   null,
        LOADED_COUNT:   null,
        REJECTED_COUNT: null,
        EXPECTED_RESULT:'Zero rows returned',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT * FROM POLICY_HOLDER WHERE Email_ID != LOWER(Email_ID);`,
      },
      {
        SCENARIO_ID:    'REC-008',
        TEST_CATEGORY:  'AC3b – Data Reconciliation',
        SCENARIO_DESC:  'No underage policy holders in target table',
        METRIC:         'BUSINESS_RULE',
        SOURCE_COUNT:   null,
        LOADED_COUNT:   null,
        REJECTED_COUNT: null,
        EXPECTED_RESULT:'Zero rows returned',
        ETL_STATUS:     'PASS',
        SQL_VERIFY:     `SELECT * FROM POLICY_HOLDER WHERE DATEDIFF(CURDATE(), Date_Of_Birth) / 365.25 < 18;`,
      },
    ];

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Invalid Source System (AC6a) – ERR-FMT-SRCSYS
    // ─────────────────────────────────────────────────────────────────────
    const invalidSrcSystemRecords = [
      { srcId: 6001, sys: 'UNKNOWN_SYSTEM', desc: 'Unknown source system string' },
      { srcId: 6002, sys: '',               desc: 'Empty source system string' },
      { srcId: 6003, sys: null,             desc: 'NULL source system' },
      { srcId: 6004, sys: '12345',          desc: 'Numeric source system code' },
      { srcId: 6005, sys: 'crm_system',     desc: 'Lowercase source system – case-sensitive reject' },
    ].map(({srcId, sys, desc}) => ({
      ..._baseRecord(srcId, { SRC_SYSTEM: sys }),
      TEST_CATEGORY:    'AC6a – Invalid Source System',
      SCENARIO_ID:      `AC6a-${String(srcId-6000).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: `SRC_SYSTEM "${sys}" is not a valid source system`,
      ETL_STATUS:       'REJECTED',
      ETL_ERROR_CODE:   'ERR-FMT-SRCSYS',
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Intra-file duplicate (AC6b) – same email appearing twice in the
    //      same inbound batch file (before hitting the target table)
    // ─────────────────────────────────────────────────────────────────────
    const intraFileDuplicateRecords = [
      {
        srcId: 6011,
        desc: 'Row 1 of intra-file duplicate pair – first occurrence (loaded)',
        email: 'john.intrafile@test.com',
        status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 6012,
        desc: 'Row 2 of intra-file duplicate pair – second occurrence (rejected)',
        email: 'john.intrafile@test.com',
        status: 'REJECTED', code: 'ERR-DUP-INTRAFILE',
        reason: 'Email_ID "john.intrafile@test.com" appears more than once in the same load file',
      },
      {
        srcId: 6013,
        desc: 'Row 1 of second intra-file pair – first occurrence (loaded)',
        email: 'jane.intrafile@test.com',
        status: 'LOADED', code: null, reason: null,
      },
      {
        srcId: 6014,
        desc: 'Row 2 of second intra-file pair – second occurrence (rejected)',
        email: 'jane.intrafile@test.com',
        status: 'REJECTED', code: 'ERR-DUP-INTRAFILE',
        reason: 'Email_ID "jane.intrafile@test.com" appears more than once in the same load file',
      },
    ].map(({srcId, desc, email, status, code, reason}) => ({
      ..._baseRecord(srcId, { RAW_EMAIL_ID: email }),
      TEST_CATEGORY:    'AC6b – Intra-File Duplicate',
      SCENARIO_ID:      `AC6b-${String(srcId-6010).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: reason,
      ETL_STATUS:       status,
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Leap-year DOB validation (AC6c)
    //   2000-02-29 → valid (divisible by 400)
    //   1900-02-29 → invalid (divisible by 100 but not 400)
    //   2024-02-29 → valid (divisible by 4, not 100)
    //   2023-02-29 → invalid (non-leap year)
    // ─────────────────────────────────────────────────────────────────────
    const leapYearDobRecords = [
      { srcId: 6021, dob: '2000-02-29', desc: '2000-02-29 → valid leap year (÷400)', status: 'LOADED',   code: null,         reason: null },
      { srcId: 6022, dob: '1900-02-29', desc: '1900-02-29 → invalid, 1900 not a leap year (÷100, not ÷400)', status: 'REJECTED', code: 'ERR-FMT-DOB', reason: 'Date_Of_Birth "1900-02-29" is not a valid calendar date (1900 is not a leap year)' },
      { srcId: 6023, dob: '2024-02-29', desc: '2024-02-29 → valid leap year (÷4)', status: 'LOADED',   code: null,         reason: null },
      { srcId: 6024, dob: '2023-02-29', desc: '2023-02-29 → invalid, non-leap year', status: 'REJECTED', code: 'ERR-FMT-DOB', reason: 'Date_Of_Birth "2023-02-29" is not a valid calendar date (2023 is not a leap year)' },
    ].map(({srcId, dob, desc, status, code, reason}) => ({
      ..._baseRecord(srcId, { RAW_DATE_OF_BIRTH: dob }),
      TEST_CATEGORY:    'AC6c – Leap Year DOB',
      SCENARIO_ID:      `AC6c-${String(srcId-6020).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: reason,
      ETL_STATUS:       status,
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: International characters in City (AC6d)
    // ─────────────────────────────────────────────────────────────────────
    const intlCityRecords = [
      { srcId: 6031, city: 'São Paulo',  desc: 'Portuguese city with tilde – valid, transformation verified' },
      { srcId: 6032, city: 'Québec',     desc: 'French city with accent – valid, transformation verified' },
      { srcId: 6033, city: 'München',    desc: 'German city with umlaut – valid, transformation verified' },
      { srcId: 6034, city: 'Zürich',     desc: 'Swiss city with umlaut – valid, transformation verified' },
      { srcId: 6035, city: 'Kraków',     desc: 'Polish city with diacritics – valid, transformation verified' },
    ].map(({srcId, city, desc}) => ({
      ..._baseRecord(srcId, { RAW_CITY: city }),
      TEST_CATEGORY:    'AC6d – International City Characters',
      SCENARIO_ID:      `AC6d-${String(srcId-6030).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: null,
      ETL_STATUS:       'LOADED',
      ETL_ERROR_CODE:   null,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Whitespace-only mandatory fields (AC6e) – " " not NULL
    //   Many ETLs fail to trim before NULL-check
    // ─────────────────────────────────────────────────────────────────────
    const whitespaceOnlyRecords = [
      { srcId: 6041, field: 'RAW_FIRST_NAME',   val: '   ', desc: 'Spaces-only First Name – must reject after trim', code: 'ERR-MND-001' },
      { srcId: 6042, field: 'RAW_LAST_NAME',    val: '   ', desc: 'Spaces-only Last Name – must reject after trim',  code: 'ERR-MND-002' },
      { srcId: 6043, field: 'RAW_CITY',         val: '   ', desc: 'Spaces-only City – must reject after trim',       code: 'ERR-MND-004' },
      { srcId: 6044, field: 'RAW_EMAIL_ID',     val: '   ', desc: 'Spaces-only Email – must reject after trim',      code: 'ERR-MND-009' },
      { srcId: 6045, field: 'RAW_ZIP_CODE',     val: '   ', desc: 'Spaces-only ZIP – must reject after trim',        code: 'ERR-MND-008' },
    ].map(({srcId, field, val, desc, code}) => ({
      ..._baseRecord(srcId, { [field]: val }),
      TEST_CATEGORY:    'AC6e – Whitespace-Only Mandatory Field',
      SCENARIO_ID:      `AC6e-${String(srcId-6040).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: `Field contains only whitespace characters – treated as NULL after trim`,
      ETL_STATUS:       'REJECTED',
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Email edge cases (AC6f) – valid complex addresses often rejected
    // ─────────────────────────────────────────────────────────────────────
    const emailEdgeCaseRecords = [
      { srcId: 6051, email: 'john+test@gmail.com',         desc: 'Plus-tag addressing – valid per RFC 5321',       status: 'LOADED',   reason: null,                                                  code: null },
      { srcId: 6052, email: 'john.doe@sub.domain.com',      desc: 'Sub-domain email – valid per RFC 5321',          status: 'LOADED',   reason: null,                                                  code: null },
      { srcId: 6053, email: 'john-doe@test.co.uk',          desc: 'Hyphen local part + multi-part TLD – valid',     status: 'LOADED',   reason: null,                                                  code: null },
      { srcId: 6054, email: 'JOHN+TEST@GMAIL.COM',          desc: 'Plus-tag uppercase – valid after lowercase transform', status: 'LOADED', reason: null,                                              code: null },
      { srcId: 6055, email: 'user@[192.168.1.1]',           desc: 'IP-address domain literal – implementation-specific', status: 'REJECTED', reason: 'Email_ID uses IP literal domain – not accepted', code: 'ERR-FMT-EMAIL' },
    ].map(({srcId, email, desc, status, reason, code}) => ({
      ..._baseRecord(srcId, { RAW_EMAIL_ID: email }),
      TEST_CATEGORY:    'AC6f – Email Edge Cases',
      SCENARIO_ID:      `AC6f-${String(srcId-6050).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: reason,
      ETL_STATUS:       status,
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Phone edge cases (AC6g) – international / E.164 formats
    // ─────────────────────────────────────────────────────────────────────
    const phoneEdgeCaseRecords = [
      { srcId: 6061, phone: '+15125550100',   desc: '+E.164 format with country code – clarify accept/reject',   status: 'LOADED',   reason: null,                                             code: null },
      { srcId: 6062, phone: '0015125550100',  desc: '00-prefixed IDD format – clarify accept/reject',            status: 'LOADED',   reason: null,                                             code: null },
      { srcId: 6063, phone: '+44 20 7946 0958', desc: 'UK format with spaces – exceeds VARCHAR(15)',             status: 'REJECTED', reason: 'Primary_Contact_Number "+44 20 7946 0958" exceeds VARCHAR(15)', code: 'ERR-FMT-PHONE' },
      { srcId: 6064, phone: '5125550100',     desc: '10-digit no country code – valid domestic US',              status: 'LOADED',   reason: null,                                             code: null },
    ].map(({srcId, phone, desc, status, reason, code}) => ({
      ..._baseRecord(srcId, { RAW_PRIMARY_CONTACT_NUMBER: phone }),
      TEST_CATEGORY:    'AC6g – Phone Edge Cases',
      SCENARIO_ID:      `AC6g-${String(srcId-6060).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: reason,
      ETL_STATUS:       status,
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: ETL Restart / Re-run scenarios (AC6h)
    //   Simulates running the ETL a second time on already-loaded data
    // ─────────────────────────────────────────────────────────────────────
    const etlRestartRecords = [
      {
        srcId: 6071,
        desc: 'Re-run ETL – record already loaded (Run 1 email) → must not create duplicate',
        email: sourceData[0]?.RAW_EMAIL_ID?.toLowerCase() || 'rerun.test@example.com',
        status: 'REJECTED',
        reason: 'Record already exists from previous ETL run – idempotent load prevents duplicate',
        code:   'ERR-DUP-RERUN',
      },
      {
        srcId: 6072,
        desc: 'Re-run ETL – new record not previously loaded → must load',
        email: 'new.record.run2@example.com',
        status: 'LOADED',
        reason: null,
        code:   null,
      },
      {
        srcId: 6073,
        desc: 'Re-run ETL – previously rejected record corrected → must load on second run',
        email: 'corrected.rerun@example.com',
        status: 'LOADED',
        reason: null,
        code:   null,
      },
    ].map(({srcId, desc, email, status, reason, code}) => ({
      ..._baseRecord(srcId, { RAW_EMAIL_ID: email }),
      TEST_CATEGORY:    'AC6h – ETL Restart / Re-run',
      SCENARIO_ID:      `AC6h-${String(srcId-6070).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: reason,
      ETL_STATUS:       status,
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Timestamp validation (AC6i) – SRC_LOAD_TIMESTAMP edge cases
    // ─────────────────────────────────────────────────────────────────────
    const futureTomorrow = new Date(today); futureTomorrow.setDate(today.getDate() + 1);
    const timestampValidationRecords = [
      { srcId: 6081, ts: null,                            desc: 'NULL SRC_LOAD_TIMESTAMP – must reject',         status: 'REJECTED', reason: 'SRC_LOAD_TIMESTAMP is NULL',                             code: 'ERR-MND-TIMESTAMP' },
      { srcId: 6082, ts: 'NOT-A-TIMESTAMP',               desc: 'Invalid timestamp string – must reject',        status: 'REJECTED', reason: 'SRC_LOAD_TIMESTAMP "NOT-A-TIMESTAMP" is not a valid ISO timestamp', code: 'ERR-FMT-TIMESTAMP' },
      { srcId: 6083, ts: futureTomorrow.toISOString(),    desc: 'Future SRC_LOAD_TIMESTAMP – must reject',       status: 'REJECTED', reason: `SRC_LOAD_TIMESTAMP "${futureTomorrow.toISOString().split('T')[0]}" is a future date`, code: 'ERR-FMT-TIMESTAMP-FUTURE' },
      { srcId: 6084, ts: '1970-01-01T00:00:00.000Z',     desc: 'Unix epoch timestamp – boundary, implementation-specific', status: 'LOADED', reason: null, code: null },
      { srcId: 6085, ts: new Date().toISOString(),        desc: 'Current valid timestamp – must load',           status: 'LOADED',   reason: null,                                                     code: null },
    ].map(({srcId, ts, desc, status, reason, code}) => ({
      ..._baseRecord(srcId, { SRC_LOAD_TIMESTAMP: ts }),
      TEST_CATEGORY:    'AC6i – Timestamp Validation',
      SCENARIO_ID:      `AC6i-${String(srcId-6080).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: reason,
      ETL_STATUS:       status,
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Audit column validation (AC6j)
    //   Policy_Holder_ID generation, ETL_LOAD_TIMESTAMP population,
    //   ETL_STATUS defaulting
    // ─────────────────────────────────────────────────────────────────────
    const auditColumnRecords = [
      {
        srcId: 6091,
        desc: 'Policy_Holder_ID auto-generated – must be non-NULL positive integer after load',
        AUDIT_RULE: 'Policy_Holder_ID IS NOT NULL AND Policy_Holder_ID > 0',
        ETL_STATUS: 'LOADED', ETL_ERROR_CODE: null, REJECTION_REASON: null,
        SQL_VERIFY: 'SELECT * FROM POLICY_HOLDER WHERE Policy_Holder_ID IS NULL OR Policy_Holder_ID <= 0;',
      },
      {
        srcId: 6092,
        desc: 'ETL_LOAD_TIMESTAMP populated automatically – must not be NULL after load',
        AUDIT_RULE: 'ETL_LOAD_TIMESTAMP IS NOT NULL',
        ETL_STATUS: 'LOADED', ETL_ERROR_CODE: null, REJECTION_REASON: null,
        SQL_VERIFY: 'SELECT * FROM POLICY_HOLDER WHERE ETL_LOAD_TIMESTAMP IS NULL;',
      },
      {
        srcId: 6093,
        desc: 'ETL_STATUS defaults to LOADED for valid records – no manual override required',
        AUDIT_RULE: "ETL_STATUS IN ('LOADED','REJECTED')",
        ETL_STATUS: 'LOADED', ETL_ERROR_CODE: null, REJECTION_REASON: null,
        SQL_VERIFY: "SELECT * FROM POLICY_HOLDER WHERE ETL_STATUS NOT IN ('LOADED','REJECTED','PENDING');",
      },
      {
        srcId: 6094,
        desc: 'No duplicate Policy_Holder_ID in target table (PK uniqueness)',
        AUDIT_RULE: 'COUNT(Policy_Holder_ID) = COUNT(DISTINCT Policy_Holder_ID)',
        ETL_STATUS: 'LOADED', ETL_ERROR_CODE: null, REJECTION_REASON: null,
        SQL_VERIFY: 'SELECT Policy_Holder_ID, COUNT(*) FROM POLICY_HOLDER GROUP BY Policy_Holder_ID HAVING COUNT(*) > 1;',
      },
    ].map(({srcId, desc, AUDIT_RULE, ETL_STATUS, ETL_ERROR_CODE, REJECTION_REASON, SQL_VERIFY}) => ({
      ..._baseRecord(srcId, {}),
      TEST_CATEGORY:    'AC6j – Audit Column Validation',
      SCENARIO_ID:      `AC6j-${String(srcId-6090).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      AUDIT_RULE,
      SQL_VERIFY,
      REJECTION_REASON,
      ETL_STATUS,
      ETL_ERROR_CODE,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // NEW: Additional reconciliation SQL checks (AC6k)
    // ─────────────────────────────────────────────────────────────────────
    const additionalReconciliationChecks = [
      {
        SCENARIO_ID:     'REC-009',
        TEST_CATEGORY:   'AC3b – Data Reconciliation',
        SCENARIO_DESC:   'No duplicate business key (First_Name + Last_Name + Date_Of_Birth)',
        METRIC:          'BIZ_KEY_UNIQUENESS',
        EXPECTED_RESULT: 'Zero rows returned (no duplicate persons)',
        ETL_STATUS:      'PASS',
        SQL_VERIFY:      `SELECT First_Name, Last_Name, Date_Of_Birth, COUNT(*) FROM POLICY_HOLDER GROUP BY 1,2,3 HAVING COUNT(*) > 1;`,
      },
      {
        SCENARIO_ID:     'REC-010',
        TEST_CATEGORY:   'AC3b – Data Reconciliation',
        SCENARIO_DESC:   'No invalid US state codes in target table',
        METRIC:          'STATE_VALIDITY',
        EXPECTED_RESULT: 'Zero rows returned',
        ETL_STATUS:      'PASS',
        SQL_VERIFY:      `SELECT * FROM POLICY_HOLDER WHERE State NOT IN ('AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY');`,
      },
      {
        SCENARIO_ID:     'REC-011',
        TEST_CATEGORY:   'AC3b – Data Reconciliation',
        SCENARIO_DESC:   'Email_ID lowercased validation post-load',
        METRIC:          'TRANSFORM_CHECK',
        EXPECTED_RESULT: 'Zero rows returned',
        ETL_STATUS:      'PASS',
        SQL_VERIFY:      `SELECT * FROM POLICY_HOLDER WHERE Email_ID <> LOWER(Email_ID);`,
      },
      {
        SCENARIO_ID:     'REC-012',
        TEST_CATEGORY:   'AC3b – Data Reconciliation',
        SCENARIO_DESC:   'Age validation – no underage policy holders (calendar-accurate)',
        METRIC:          'BUSINESS_RULE',
        EXPECTED_RESULT: 'Zero rows returned',
        ETL_STATUS:      'PASS',
        SQL_VERIFY:      `SELECT * FROM POLICY_HOLDER WHERE TIMESTAMPDIFF(YEAR, Date_Of_Birth, CURDATE()) < 18;`,
      },
    ];

    // ─────────────────────────────────────────────────────────────────────
    // AC7a – Invalid Lookup / Reference Data (ETL-POLICYHOLDER-002)
    // Validates incoming values against approved lookup tables before load.
    //   ERR-REF-STATE   – State not in DIM_STATE
    //   ERR-REF-SRC     – SRC_SYSTEM not in DIM_SOURCE_SYSTEM
    //   ERR-REF-ZIP     – ZIP/State mismatch in business lookup
    //   ERR-REF-MISSING – Lookup key is NULL / blank
    // ─────────────────────────────────────────────────────────────────────
    const lookupInvalidRecords = [
      {
        srcId: 7001, state: 'ZZ', zip: '78701', sys: 'CRM_SYSTEM',
        desc: 'State not found in lookup table',
        reason: 'State "ZZ" not found in DIM_STATE',
        code: 'ERR-REF-STATE',
      },
      {
        srcId: 7002, state: 'TX', zip: '78701', sys: 'LEGACY_SYS',
        desc: 'Invalid source system',
        reason: 'Source System "LEGACY_SYS" not found in DIM_SOURCE_SYSTEM',
        code: 'ERR-REF-SRC',
      },
      {
        srcId: 7003, state: 'TX', zip: '10001', sys: 'CRM_SYSTEM',
        desc: 'State/ZIP mismatch',
        reason: 'ZIP Code 10001 does not belong to TX (expected NY-range ZIP)',
        code: 'ERR-REF-ZIP',
      },
      {
        srcId: 7004, state: 'TX', zip: '78701', sys: 'DECOMMISSIONED',
        desc: 'Obsolete source system',
        reason: 'Source System "DECOMMISSIONED" is retired from DIM_SOURCE_SYSTEM',
        code: 'ERR-REF-SRC',
      },
      {
        srcId: 7005, state: null, zip: null, sys: 'CRM_SYSTEM',
        desc: 'Null lookup key',
        reason: 'Lookup value missing – State and ZIP_Code are both NULL',
        code: 'ERR-REF-MISSING',
      },
    ].map(({srcId, state, zip, sys, desc, reason, code}) => ({
      ..._baseRecord(srcId, {
        RAW_STATE:      state,
        RAW_ZIP_CODE:   zip,
        SRC_SYSTEM:     sys,
        RAW_EMAIL_ID:   `lookup.test${srcId}@example.com`,
      }),
      TEST_CATEGORY:    'AC7a – Lookup Validation',
      SCENARIO_ID:      `AC7a-${String(srcId-7000).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: reason,
      ETL_STATUS:       'REJECTED',
      ETL_ERROR_CODE:   code,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC7b – Valid Lookup / Reference Data (all values exist in lookup tables)
    // ─────────────────────────────────────────────────────────────────────
    const lookupValidRecords = [
      { srcId: 7011, state: 'TX', zip: '78701', sys: 'CRM_SYSTEM',   desc: 'State exists in DIM_STATE lookup table' },
      { srcId: 7012, state: 'CA', zip: '90210', sys: 'PORTAL',        desc: 'Source system exists in DIM_SOURCE_SYSTEM' },
      { srcId: 7013, state: 'NY', zip: '10001', sys: 'AGENT_PORTAL',  desc: 'State and ZIP match (NY + 10001 ZIP range)' },
      { srcId: 7014, state: 'FL', zip: '33101', sys: 'MIGRATION',     desc: 'All reference values valid – State, ZIP, SRC_SYSTEM' },
    ].map(({srcId, state, zip, sys, desc}) => ({
      ..._baseRecord(srcId, {
        RAW_STATE:    state,
        RAW_ZIP_CODE: zip,
        SRC_SYSTEM:   sys,
        RAW_EMAIL_ID: `lookup.valid${srcId}@example.com`,
      }),
      TEST_CATEGORY:    'AC7b – Lookup Validation',
      SCENARIO_ID:      `AC7b-${String(srcId-7010).padStart(3,'0')}`,
      SCENARIO_DESC:    desc,
      REJECTION_REASON: null,
      ETL_STATUS:       'LOADED',
      ETL_ERROR_CODE:   null,
    }));

    // ─────────────────────────────────────────────────────────────────────
    // AC7c – Reference-Data Reconciliation SQL checks (REC-013..015)
    // ─────────────────────────────────────────────────────────────────────
    const referenceDataReconciliationChecks = [
      {
        SCENARIO_ID:     'REC-013',
        TEST_CATEGORY:   'AC3b – Data Reconciliation',
        SCENARIO_DESC:   'All loaded states exist in DIM_STATE lookup',
        METRIC:          'REF_INTEGRITY',
        EXPECTED_RESULT: 'Zero rows returned',
        ETL_STATUS:      'PASS',
        SQL_VERIFY: [
          'SELECT *',
          'FROM POLICY_HOLDER P',
          'LEFT JOIN DIM_STATE S ON P.State = S.STATE_CODE',
          'WHERE S.STATE_CODE IS NULL;',
        ].join(' '),
      },
      {
        SCENARIO_ID:     'REC-014',
        TEST_CATEGORY:   'AC3b – Data Reconciliation',
        SCENARIO_DESC:   'All loaded source systems exist in DIM_SOURCE_SYSTEM',
        METRIC:          'REF_INTEGRITY',
        EXPECTED_RESULT: 'Zero rows returned',
        ETL_STATUS:      'PASS',
        SQL_VERIFY: [
          "SELECT * FROM POLICY_HOLDER",
          "WHERE SRC_SYSTEM NOT IN ('CRM_SYSTEM','PORTAL','MIGRATION','AGENT_PORTAL');",
        ].join(' '),
      },
      {
        SCENARIO_ID:     'REC-015',
        TEST_CATEGORY:   'AC3b – Data Reconciliation',
        SCENARIO_DESC:   'No ZIP/State mismatch (TX records must not carry NY-range ZIPs)',
        METRIC:          'REF_INTEGRITY',
        EXPECTED_RESULT: 'Zero rows returned',
        ETL_STATUS:      'PASS',
        SQL_VERIFY:      "SELECT * FROM POLICY_HOLDER WHERE State='TX' AND Zip_Code LIKE '100%';",
      },
    ];

    // ─────────────────────────────────────────────────────────────────────
    // ETL Error Table – aggregated from all rejection scenarios
    // ─────────────────────────────────────────────────────────────────────
    const allRejected = [
      ...missingMandatoryRecords,
      ...invalidEmailRecords,
      ...invalidPhoneRecords,
      ...invalidStateRecords,
      ...invalidZipRecords,
      ...futureDobRecords,
      ...invalidDobFormatRecords,
      ...boundaryRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...duplicateRecords,
      ...unicodeRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...cityValidationRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...addressValidationRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...alternatePhoneRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...whitespaceRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...underageRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...duplicateBizKeyRecords,
      ...invalidSrcSystemRecords,
      ...intraFileDuplicateRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...leapYearDobRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...whitespaceOnlyRecords,
      ...emailEdgeCaseRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...phoneEdgeCaseRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...etlRestartRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...timestampValidationRecords.filter(r => r.ETL_STATUS === 'REJECTED'),
      ...lookupInvalidRecords,
    ];

    const etlErrorTable = allRejected.map(r => ({
      ERROR_ID:        `${r.ETL_ERROR_CODE}-${r.SRC_ID}`,
      SRC_ID:          r.SRC_ID,
      SCENARIO_ID:     r.SCENARIO_ID || null,
      TEST_CATEGORY:   r.TEST_CATEGORY || null,
      ERROR_TYPE:      r.ETL_ERROR_CODE,
      ERROR_MESSAGE:   r.REJECTION_REASON,
      ETL_RUN_ID:      `ETL-RUN-${Date.now()}`,
      ERROR_TIMESTAMP: _now(),
    }));

    return {
      sourceData,
      expectedTransformedData,
      rejectedRecords: allRejected,
      testScenarios: {
        ac1_valid_records:             sourceData,
        ac1_transformed_records:       expectedTransformedData,
        ac2_missing_mandatory:         missingMandatoryRecords,
        ac3c_transformation:           transformationRecords,
        ac4a_invalid_email:            invalidEmailRecords,
        ac4b_invalid_phone:            invalidPhoneRecords,
        ac4c_invalid_state:            invalidStateRecords,
        ac4d_invalid_zip:              invalidZipRecords,
        ac4e_future_dob:               futureDobRecords,
        ac4f_boundary_length:          boundaryRecords,
        ac4g_invalid_dob_format:       invalidDobFormatRecords,
        ac4h_city_validation:          cityValidationRecords,
        ac4i_address_validation:       addressValidationRecords,
        ac4j_alternate_phone:          alternatePhoneRecords,
        ac4k_underage:                 underageRecords,
        ac5a_duplicate_email:          duplicateRecords,
        ac5b_unicode_special:          unicodeRecords,
        ac5c_whitespace:               whitespaceRecords,
        ac5d_duplicate_biz_key:        duplicateBizKeyRecords,
        ac3b_reconciliation:           [...reconciliationScenarios, ...additionalReconciliationChecks, ...referenceDataReconciliationChecks],
        etl_error_table:               etlErrorTable,
        // New AC6 scenario categories
        ac6a_invalid_src_system:       invalidSrcSystemRecords,
        ac6b_intrafile_duplicate:      intraFileDuplicateRecords,
        ac6c_leap_year_dob:            leapYearDobRecords,
        ac6d_intl_city:                intlCityRecords,
        ac6e_whitespace_only:          whitespaceOnlyRecords,
        ac6f_email_edge:               emailEdgeCaseRecords,
        ac6g_phone_edge:               phoneEdgeCaseRecords,
        ac6h_etl_restart:              etlRestartRecords,
        ac6i_timestamp:                timestampValidationRecords,
        ac6j_audit_columns:            auditColumnRecords,
        // AC7 – Reference data / lookup validation (ETL-POLICYHOLDER-002)
        ac7a_lookup_invalid:           lookupInvalidRecords,
        ac7b_lookup_valid:             lookupValidRecords,
      },
      etlErrorTable,
    };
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

  /**
   * Generate POLICY_HOLDER multi-table data for the insurance domain.
   * Produces SQL INSERT statements with realistic POLICY_HOLDER column names.
   */
  _generatePolicyHolderMultiTableData(recordCount) {
    const US_STATES = ['TX','CA','FL','NY','IL','PA','OH','GA','NC','MI','AZ','WA','CO','NV','OR'];
    const phData = this._generatePolicyHolderETL(recordCount);
    const records = phData.expectedTransformedData;   // use clean/transformed records

    const cols = [
      'Policy_Holder_ID','Policy_Holder_First_Name','Policy_Holder_Middle_Name',
      'Policy_Holder_Last_Name','Date_Of_Birth','City','Address_Line_1','Address_Line_2',
      'State','Primary_Contact_Number','Alternate_Contact_Number','Zip_Code','Email_ID',
      'ETL_LOAD_TIMESTAMP','ETL_STATUS',
    ];

    const insertStatements = records.map(r => {
      const vals = cols.map(c => {
        const v = r[c];
        if (v === null || v === undefined) return 'NULL';
        if (typeof v === 'number') return String(v);
        return `'${String(v).replace(/'/g, "''")}'`;
      }).join(', ');
      return `INSERT INTO POLICY_HOLDER (${cols.join(', ')}) VALUES (${vals});`;
    });

    const cleanupStatements = [
      `DELETE FROM POLICY_HOLDER WHERE Policy_Holder_ID BETWEEN 1 AND ${recordCount};`,
    ];
    const verificationQueries = [
      `SELECT COUNT(*) AS loaded_count FROM POLICY_HOLDER WHERE ETL_STATUS = 'LOADED';`,
      `SELECT * FROM POLICY_HOLDER WHERE Email_ID IS NULL;`,
      `SELECT Email_ID, COUNT(*) AS cnt FROM POLICY_HOLDER GROUP BY Email_ID HAVING COUNT(*) > 1;`,
    ];

    return {
      tables: { POLICY_HOLDER: records },
      sourceData: phData.sourceData,
      transformedData: records,
      insertStatements,
      cleanupStatements,
      verificationQueries,
    };
  }

  _generateMultiTableData(schema, recordCount, domain = 'generic') {
    // Insurance domain → build POLICY_HOLDER-specific multi-table data
    if (domain === 'insurance' || domain === 'auto_insurance') {
      return this._generatePolicyHolderMultiTableData(recordCount);
    }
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

  _buildTransformationRules(schema, domain = 'generic') {
    // Insurance / POLICY_HOLDER-specific transformation rules
    if (domain === 'insurance' || domain === 'auto_insurance') {
      return [
        { ruleId: 'TR_001', sourceField: 'RAW_FIRST_NAME',           targetField: 'Policy_Holder_First_Name',    transformation: 'titlecase',      description: 'Convert RAW_FIRST_NAME (UPPERCASE) to TitleCase', severity: 'required' },
        { ruleId: 'TR_002', sourceField: 'RAW_LAST_NAME',            targetField: 'Policy_Holder_Last_Name',     transformation: 'titlecase',      description: 'Convert RAW_LAST_NAME (UPPERCASE) to TitleCase', severity: 'required' },
        { ruleId: 'TR_003', sourceField: 'RAW_MIDDLE_NAME',          targetField: 'Policy_Holder_Middle_Name',   transformation: 'titlecase_null', description: 'TitleCase or NULL if blank', severity: 'optional' },
        { ruleId: 'TR_004', sourceField: 'RAW_DATE_OF_BIRTH',        targetField: 'Date_Of_Birth',               transformation: 'iso_date',       description: 'Truncate ISO timestamp to YYYY-MM-DD', severity: 'required' },
        { ruleId: 'TR_005', sourceField: 'RAW_CITY',                 targetField: 'City',                        transformation: 'trim_titlecase', description: 'Trim whitespace then TitleCase', severity: 'required' },
        { ruleId: 'TR_006', sourceField: 'RAW_ADDRESS_LINE_1',       targetField: 'Address_Line_1',              transformation: 'trim',           description: 'Trim leading/trailing whitespace', severity: 'required' },
        { ruleId: 'TR_007', sourceField: 'RAW_ADDRESS_LINE_2',       targetField: 'Address_Line_2',              transformation: 'trim_null',      description: 'Trim or NULL if absent', severity: 'optional' },
        { ruleId: 'TR_008', sourceField: 'RAW_STATE',                targetField: 'State',                       transformation: 'uppercase_trim', description: 'Trim and uppercase 2-letter state code', severity: 'required' },
        { ruleId: 'TR_009', sourceField: 'RAW_PRIMARY_CONTACT_NUMBER', targetField: 'Primary_Contact_Number',   transformation: 'trim',           description: 'Trim contact number string', severity: 'required' },
        { ruleId: 'TR_010', sourceField: 'RAW_ALTERNATE_CONTACT_NUMBER', targetField: 'Alternate_Contact_Number', transformation: 'trim_null',   description: 'Trim or NULL if absent', severity: 'optional' },
        { ruleId: 'TR_011', sourceField: 'RAW_ZIP_CODE',             targetField: 'Zip_Code',                    transformation: 'trim',           description: 'Trim zip code string', severity: 'required' },
        { ruleId: 'TR_012', sourceField: 'RAW_EMAIL_ID',             targetField: 'Email_ID',                    transformation: 'lowercase_trim', description: 'Trim and lowercase email address', severity: 'required' },
        { ruleId: 'TR_013', sourceField: 'SRC_LOAD_TIMESTAMP',       targetField: 'ETL_LOAD_TIMESTAMP',          transformation: 'passthrough',    description: 'Copy source load timestamp', severity: 'required' },
        { ruleId: 'TR_014', sourceField: null,                        targetField: 'ETL_STATUS',                  transformation: 'set_value',      description: "Set to 'LOADED' for successfully processed records", severity: 'required' },
      ];
    }

    // Generic fallback
    return [
      { ruleId: 'TR_001', field: 'email',        transformation: 'lowercase',       description: 'Convert email to lowercase', severity: 'required' },
      { ruleId: 'TR_002', field: 'full_name',    transformation: 'titlecase',       description: 'Convert name to TitleCase', severity: 'required' },
      { ruleId: 'TR_003', field: 'phone',        transformation: 'normalize_e164',  description: 'Normalize phone to E.164 format', severity: 'recommended' },
      { ruleId: 'TR_004', field: 'status',       transformation: 'uppercase',       description: 'Convert status to uppercase', severity: 'required' },
      { ruleId: 'TR_005', field: 'amount',       transformation: 'parse_decimal',   description: 'Parse amount string to decimal', severity: 'required' },
      { ruleId: 'TR_006', field: 'date_fields',  transformation: 'iso8601',         description: 'Normalize dates to ISO 8601', severity: 'required' },
      { ruleId: 'TR_007', field: 'all_strings',  transformation: 'trim_whitespace', description: 'Trim leading/trailing whitespace', severity: 'required' },
      { ruleId: 'TR_008', field: 'null_handling', transformation: 'default_values', description: 'Replace NULLs with domain defaults', severity: 'recommended' },
    ];
  }

  _buildDataQualityChecks(schema, domain = 'generic') {
    // Insurance / POLICY_HOLDER-specific DQ checks
    if (domain === 'insurance' || domain === 'auto_insurance') {
      return [
        { checkId: 'DQ_001', type: 'completeness', field: 'Policy_Holder_First_Name',    description: 'Policy_Holder_First_Name must not be NULL or blank',  query: "SELECT * FROM POLICY_HOLDER WHERE Policy_Holder_First_Name IS NULL OR Policy_Holder_First_Name = ''" },
        { checkId: 'DQ_002', type: 'completeness', field: 'Policy_Holder_Last_Name',     description: 'Policy_Holder_Last_Name must not be NULL or blank',   query: "SELECT * FROM POLICY_HOLDER WHERE Policy_Holder_Last_Name IS NULL OR Policy_Holder_Last_Name = ''" },
        { checkId: 'DQ_003', type: 'completeness', field: 'Date_Of_Birth',               description: 'Date_Of_Birth must not be NULL or blank',             query: "SELECT * FROM POLICY_HOLDER WHERE Date_Of_Birth IS NULL OR Date_Of_Birth = ''" },
        { checkId: 'DQ_004', type: 'completeness', field: 'City',                        description: 'City must not be NULL or blank',                      query: "SELECT * FROM POLICY_HOLDER WHERE City IS NULL OR City = ''" },
        { checkId: 'DQ_005', type: 'completeness', field: 'Address_Line_1',              description: 'Address_Line_1 must not be NULL or blank',            query: "SELECT * FROM POLICY_HOLDER WHERE Address_Line_1 IS NULL OR Address_Line_1 = ''" },
        { checkId: 'DQ_006', type: 'completeness', field: 'State',                       description: 'State must not be NULL or blank',                     query: "SELECT * FROM POLICY_HOLDER WHERE State IS NULL OR State = ''" },
        { checkId: 'DQ_007', type: 'completeness', field: 'Primary_Contact_Number',      description: 'Primary_Contact_Number must not be NULL or blank',    query: "SELECT * FROM POLICY_HOLDER WHERE Primary_Contact_Number IS NULL OR Primary_Contact_Number = ''" },
        { checkId: 'DQ_008', type: 'completeness', field: 'Zip_Code',                   description: 'Zip_Code must not be NULL or blank',                  query: "SELECT * FROM POLICY_HOLDER WHERE Zip_Code IS NULL OR Zip_Code = ''" },
        { checkId: 'DQ_009', type: 'completeness', field: 'Email_ID',                   description: 'Email_ID must not be NULL or blank',                  query: "SELECT * FROM POLICY_HOLDER WHERE Email_ID IS NULL OR Email_ID = ''" },
        { checkId: 'DQ_010', type: 'format_validation', field: 'Email_ID',              description: 'Email_ID must match RFC 5321 format',                 regex: '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$' },
        { checkId: 'DQ_011', type: 'format_validation', field: 'Zip_Code',              description: 'Zip_Code must match ^[0-9]{5}(-[0-9]{4})?$',          regex: '^[0-9]{5}(-[0-9]{4})?$' },
        { checkId: 'DQ_012', type: 'format_validation', field: 'Date_Of_Birth',         description: 'Date_Of_Birth must match YYYY-MM-DD',                 regex: '^\\d{4}-\\d{2}-\\d{2}$' },
        { checkId: 'DQ_013', type: 'format_validation', field: 'Primary_Contact_Number', description: 'Phone must be ≤ 15 chars (VARCHAR(15))',             query: 'SELECT * FROM POLICY_HOLDER WHERE LENGTH(Primary_Contact_Number) > 15' },
        { checkId: 'DQ_014', type: 'uniqueness',  field: 'Email_ID',                   description: 'Email_ID must be unique in POLICY_HOLDER',             query: 'SELECT Email_ID, COUNT(*) FROM POLICY_HOLDER GROUP BY Email_ID HAVING COUNT(*) > 1' },
        { checkId: 'DQ_015', type: 'row_count',   field: null,                          description: 'Source and target record counts must match',           query: 'SELECT COUNT(*) FROM RAW_POLICY_HOLDER; SELECT COUNT(*) FROM POLICY_HOLDER WHERE ETL_STATUS = \'LOADED\'' },
      ];
    }

    // Generic fallback
    return [
      { checkId: 'DQ_001', type: 'completeness',         description: 'No NULL values in NOT NULL columns',            query: 'SELECT * FROM {table} WHERE {col} IS NULL' },
      { checkId: 'DQ_002', type: 'uniqueness',           description: 'No duplicate values in UNIQUE columns',         query: 'SELECT {col}, COUNT(*) FROM {table} GROUP BY {col} HAVING COUNT(*) > 1' },
      { checkId: 'DQ_003', type: 'referential_integrity', description: 'All FK values exist in referenced table',      query: 'SELECT a.* FROM {table} a LEFT JOIN {ref_table} b ON a.{fk_col} = b.{ref_col} WHERE b.{ref_col} IS NULL' },
      { checkId: 'DQ_004', type: 'format_validation',   description: 'Email format matches RFC 5321',                  regex: '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$' },
      { checkId: 'DQ_005', type: 'range_check',          description: 'Numeric values within expected range',          query: 'SELECT * FROM {table} WHERE {col} < {min} OR {col} > {max}' },
      { checkId: 'DQ_006', type: 'row_count',            description: 'Source and target record counts match',         query: 'SELECT COUNT(*) FROM {source_table}; SELECT COUNT(*) FROM {target_table}' },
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
