'use strict';

const LLMProvider = require('./LLMProvider');
const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * MockProvider – produces deterministic, schema-aware test data without any
 * real LLM API call. Used for offline / CI / testing scenarios.
 */
class MockProvider extends LLMProvider {
  constructor() {
    super('mock');
  }

  async generateCompletion(prompt, options = {}) {
    logger.debug('[MockProvider] Generating mock response for prompt type');

    // Detect intent from prompt keywords – ordered most-specific first
    if (prompt.includes('business analyst') && prompt.includes('requirements')) {
      return this._mockRequirementAnalysis(prompt);
    }
    if (prompt.includes('business rule') || prompt.includes('validationRules')) {
      return this._mockBusinessRules(prompt);
    }
    if (prompt.includes('data profil') || prompt.includes('null rate') || prompt.includes('distributions')) {
      return this._mockDataProfile(prompt);
    }
    if (prompt.includes('privacy') || prompt.includes('PII') || prompt.includes('GDPR')) {
      return this._mockPrivacyScan(prompt);
    }
    if (prompt.includes('coverage') || prompt.includes('gap analysis')) {
      return this._mockCoverageReport(prompt);
    }
    if (prompt.includes('schema') && prompt.includes('analyze')) {
      return this._mockSchemaAnalysis(prompt);
    }
    if (prompt.includes('UI test data') || prompt.includes('form fields')) {
      return this._mockUIData(prompt);
    }
    if (prompt.includes('API test data') || prompt.includes('request payload')) {
      return this._mockAPIData(prompt);
    }
    if (prompt.includes('ETL') || prompt.includes('pipeline')) {
      return this._mockETLData(prompt);
    }
    if (prompt.includes('database') || prompt.includes('SQL') || prompt.includes('INSERT')) {
      return this._mockDatabaseData(prompt);
    }
    if (prompt.includes('validate') || prompt.includes('quality')) {
      return this._mockValidationReport(prompt);
    }

    return JSON.stringify({ generated: true, provider: 'mock', timestamp: new Date().toISOString() });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Mock response builders
  // ──────────────────────────────────────────────────────────────────────────

  _mockSchemaAnalysis() {
    return JSON.stringify({
      schemaName: 'MockSchema',
      tables: [
        {
          name: 'users',
          columns: [
            { name: 'id', type: 'integer', nullable: false, unique: true, primaryKey: true },
            { name: 'username', type: 'varchar(50)', nullable: false, unique: true },
            { name: 'email', type: 'varchar(120)', nullable: false, unique: true },
            { name: 'created_at', type: 'timestamp', nullable: false },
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
          ],
          foreignKeys: [{ column: 'user_id', referencedTable: 'users', referencedColumn: 'id' }],
        },
      ],
      suggestedDataTypes: { id: 'autoincrement', email: 'email', username: 'username' },
      generationOrder: ['users', 'orders'],
    });
  }

  _mockUIData(prompt) {
    const count = this._extractCount(prompt, 5);

    // Detect EventHub / registration domain
    const isRegistration = /eventhub|registration|create.?account|register/i.test(prompt);
    if (isRegistration) {
      // Delegate to Agent2's dedicated generator via local require to avoid circular deps
      const Agent2 = require('../agents/Agent2_UIDataGenerator');
      const agent  = new Agent2({ generateCompletion: async () => '{}', parseJSON: () => ({}) });
      const data   = agent._generateRegistrationData(count);
      return JSON.stringify({ testType: 'ui', domain: 'eventhub', ...data });
    }

    // Detect insurance / auto-insurance domain
    const isInsurance = /insurance|auto.?insurance|p&c|property.*casualt/i.test(prompt);
    if (isInsurance) {
      const US_STATES = ['TX','CA','FL','NY','IL','PA','OH','GA','NC','MI'];
      const MAKES = ['Toyota','Honda','Ford','Chevrolet','Hyundai','Nissan','BMW','Mercedes','Tesla','Subaru'];
      const MODELS = { Toyota:['Camry','Corolla','RAV4'], Honda:['Civic','Accord','CR-V'],
        Ford:['F-150','Explorer','Mustang'], Chevrolet:['Silverado','Equinox','Malibu'],
        Hyundai:['Elantra','Tucson','Santa Fe'], Nissan:['Altima','Rogue','Sentra'],
        BMW:['3 Series','5 Series','X5'], Mercedes:['C-Class','E-Class','GLE'],
        Tesla:['Model 3','Model Y','Model S'], Subaru:['Outback','Forester','Impreza'] };
      const BI_LIMITS  = ['25000/50000','50000/100000','100000/300000','250000/500000'];
      const DEDUCTIBLES = [250, 500, 1000, 2500];
      const COV_TYPES  = ['Liability Only','Full Coverage','Comprehensive Only'];

      const records = Array.from({ length: count }, (_, i) => {
        const state   = faker.helpers.arrayElement(US_STATES);
        const make    = faker.helpers.arrayElement(MAKES);
        const model   = faker.helpers.arrayElement(MODELS[make]);
        const year    = faker.number.int({ min: 2015, max: 2025 });
        const dob     = faker.date.birthdate({ min: 18, max: 75, mode: 'age' }).toISOString().split('T')[0];
        const ded     = faker.helpers.arrayElement(DEDUCTIBLES);
        const covType = faker.helpers.arrayElement(COV_TYPES);
        const premium = parseFloat(faker.number.float({ min: 600, max: 3500, fractionDigits: 2 }).toFixed(2));
        const eff     = new Date(); eff.setDate(eff.getDate() + 1);
        const exp     = new Date(eff.getTime() + 365*24*60*60*1000);
        const vinChars = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
        const vin = Array.from({length:17}, () => vinChars[Math.floor(Math.random()*vinChars.length)]).join('');

        return {
          driver: {
            firstName:            faker.person.firstName(),
            lastName:             faker.person.lastName(),
            dateOfBirth:          dob,
            gender:               faker.helpers.arrayElement(['Male','Female','Non-Binary']),
            maritalStatus:        faker.helpers.arrayElement(['Single','Married','Divorced','Widowed']),
            driverLicenseNumber:  `${state}${faker.string.numeric(8)}`,
            licenseState:         state,
            yearsLicensed:        faker.number.int({ min: 1, max: 40 }),
            sr22Required:         false,
            violationHistory:     faker.helpers.arrayElement(['None','1 Minor','2 Minor','1 Major']),
            goodStudentDiscount:  false,
            defensiveDrivingCert: faker.datatype.boolean(),
          },
          vehicle: {
            vehicleYear:      year,
            vehicleMake:      make,
            vehicleModel:     model,
            vin,
            vehicleType:      faker.helpers.arrayElement(['Sedan','SUV','Truck','Van']),
            usage:            faker.helpers.arrayElement(['Personal','Commute','Business']),
            annualMileage:    faker.number.int({ min: 3000, max: 25000 }),
            garageZipCode:    faker.location.zipCode('#####'),
            ownershipType:    faker.helpers.arrayElement(['Owned','Financed','Leased']),
            antiTheftDevice:  faker.datatype.boolean(),
            statedValue:      parseFloat((year >= 2020 ? faker.number.float({ min: 20000, max: 60000 }) : faker.number.float({ min: 5000, max: 20000 })).toFixed(2)),
          },
          coverage: {
            coverageType:              covType,
            bodilyInjuryLimit:         faker.helpers.arrayElement(BI_LIMITS),
            propertyDamageLimit:       faker.helpers.arrayElement([25000, 50000, 100000]),
            collisionDeductible:       covType === 'Liability Only' ? null : ded,
            comprehensiveDeductible:   covType === 'Liability Only' ? null : ded,
            uninsuredMotoristCoverage: faker.datatype.boolean(),
            medicalPaymentsLimit:      faker.helpers.arrayElement([null, 1000, 2000, 5000, 10000]),
            rentalReimbursement:       faker.datatype.boolean(),
            roadsideAssistance:        faker.datatype.boolean(),
          },
          quote: {
            quoteNumber:          `QT-${state}-${String(100001 + i).padStart(6,'0')}`,
            premium,
            effectiveDate:        eff.toISOString().split('T')[0],
            expirationDate:       exp.toISOString().split('T')[0],
            status:               'Generated',
            underwritingDecision: faker.helpers.arrayElement(['Approved','Approved with Conditions','Referred']),
            paymentFrequency:     faker.helpers.arrayElement(['Annual','Semi-Annual','Quarterly','Monthly']),
          },
        };
      });
      return JSON.stringify({ testType: 'ui', domain: 'insurance', records, edgeCases: this._uiEdgeCases() });
    }

    // Generic fallback
    const rows = Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      firstName: faker.person.firstName(),
      lastName: faker.person.lastName(),
      email: faker.internet.email(),
      phone: faker.phone.number(),
      address: faker.location.streetAddress(),
      city: faker.location.city(),
      zipCode: faker.location.zipCode(),
      country: faker.location.country(),
      username: faker.internet.userName(),
      password: faker.internet.password({ length: 12 }),
      dateOfBirth: faker.date.birthdate({ min: 18, max: 80, mode: 'age' }).toISOString().split('T')[0],
    }));
    return JSON.stringify({ testType: 'ui', records: rows, edgeCases: this._uiEdgeCases() });
  }

  _mockAPIData(prompt) {
    const count = this._extractCount(prompt, 5);
    const scenarios = Array.from({ length: count }, (_, i) => ({
      scenarioId: `API_TC_${String(i + 1).padStart(3, '0')}`,
      method: faker.helpers.arrayElement(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      endpoint: `/api/v1/${faker.helpers.arrayElement(['users', 'orders', 'products', 'payments'])}${i % 2 === 0 ? '' : `/${faker.string.uuid()}`}`,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${faker.string.alphanumeric(32)}` },
      requestBody: {
        name: faker.commerce.productName(),
        price: parseFloat(faker.commerce.price()),
        quantity: faker.number.int({ min: 1, max: 100 }),
        category: faker.commerce.department(),
      },
      expectedStatus: faker.helpers.arrayElement([200, 201, 204, 400, 401, 404, 422, 500]),
      expectedResponseSchema: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' } } },
    }));
    return JSON.stringify({ testType: 'api', scenarios, negativeScenarios: this._apiNegativeScenarios() });
  }

  _mockETLData(prompt) {
    const count = this._extractCount(prompt, 10);

    // ── Insurance / POLICY_HOLDER domain ────────────────────────────────────
    const isInsurance = /insurance|auto.?insurance|p&c|property.*casualt|POLICY_HOLDER/i.test(prompt);
    if (isInsurance) {
      const US_STATES = ['TX','CA','FL','NY','IL','PA','OH','GA','NC','MI','AZ','WA','CO','NV','OR'];
      const SOURCES   = ['CRM_SYSTEM','PORTAL','AGENT_PORTAL','MIGRATION'];
      const MANDATORY = ['Policy_Holder_First_Name','Policy_Holder_Last_Name','Date_Of_Birth',
                         'City','Address_Line_1','State','Primary_Contact_Number','Zip_Code','Email_ID'];

      // Happy-path source records (raw/messy)
      const sourceData = Array.from({ length: count }, (_, i) => ({
        SRC_ID:                        i + 1,
        RAW_FIRST_NAME:                faker.person.firstName().toUpperCase(),
        RAW_MIDDLE_NAME:               Math.random() > 0.4 ? faker.person.firstName().toUpperCase() : '',
        RAW_LAST_NAME:                 faker.person.lastName().toUpperCase(),
        RAW_DATE_OF_BIRTH:             faker.date.birthdate({ min: 18, max: 75, mode: 'age' }).toISOString(),
        RAW_CITY:                      `  ${faker.location.city().toUpperCase()}  `,
        RAW_ADDRESS_LINE_1:            faker.location.streetAddress().toUpperCase(),
        RAW_ADDRESS_LINE_2:            Math.random() > 0.5 ? `APT ${faker.number.int({min:1,max:999})}` : null,
        RAW_STATE:                     faker.helpers.arrayElement(US_STATES),
        RAW_PRIMARY_CONTACT_NUMBER:    `+1${faker.string.numeric(10)}`,
        RAW_ALTERNATE_CONTACT_NUMBER:  Math.random() > 0.5 ? `+1${faker.string.numeric(10)}` : null,
        RAW_ZIP_CODE:                  faker.location.zipCode('#####'),
        RAW_EMAIL_ID:                  faker.internet.email().toUpperCase(),
        SRC_LOAD_TIMESTAMP:            new Date().toISOString(),
        SRC_SYSTEM:                    faker.helpers.arrayElement(SOURCES),
      }));

      // Clean expected records
      const expectedTransformedData = sourceData.map(r => ({
        Policy_Holder_ID:            r.SRC_ID,
        Policy_Holder_First_Name:    r.RAW_FIRST_NAME.trim().replace(/\b(\w)(\w*)/g, (_,a,b) => a.toUpperCase()+b.toLowerCase()),
        Policy_Holder_Middle_Name:   r.RAW_MIDDLE_NAME ? r.RAW_MIDDLE_NAME.trim().replace(/\b(\w)(\w*)/g, (_,a,b) => a.toUpperCase()+b.toLowerCase()) : null,
        Policy_Holder_Last_Name:     r.RAW_LAST_NAME.trim().replace(/\b(\w)(\w*)/g, (_,a,b) => a.toUpperCase()+b.toLowerCase()),
        Date_Of_Birth:               r.RAW_DATE_OF_BIRTH.split('T')[0],
        City:                        r.RAW_CITY.trim().replace(/\b(\w)(\w*)/g, (_,a,b) => a.toUpperCase()+b.toLowerCase()),
        Address_Line_1:              r.RAW_ADDRESS_LINE_1.trim(),
        Address_Line_2:              r.RAW_ADDRESS_LINE_2 || null,
        State:                       r.RAW_STATE.trim().toUpperCase(),
        Primary_Contact_Number:      r.RAW_PRIMARY_CONTACT_NUMBER.trim(),
        Alternate_Contact_Number:    r.RAW_ALTERNATE_CONTACT_NUMBER || null,
        Zip_Code:                    r.RAW_ZIP_CODE.trim(),
        Email_ID:                    r.RAW_EMAIL_ID.trim().toLowerCase(),
        ETL_LOAD_TIMESTAMP:          new Date().toISOString(),
        ETL_STATUS:                  'LOADED',
      }));

      // AC2: Mandatory-field rejection records (9 scenarios)
      const rejectedRecords = MANDATORY.map((field, i) => ({
        SRC_ID:          1000 + i + 1,
        RAW_FIRST_NAME:  field === 'Policy_Holder_First_Name' ? '' : 'JOHN',
        RAW_LAST_NAME:   field === 'Policy_Holder_Last_Name'  ? '' : 'DOE',
        RAW_DATE_OF_BIRTH: field === 'Date_Of_Birth'          ? '' : '1985-06-15T00:00:00.000Z',
        RAW_CITY:        field === 'City'                     ? '' : 'AUSTIN',
        RAW_ADDRESS_LINE_1: field === 'Address_Line_1'        ? '' : '123 MAIN ST',
        RAW_STATE:       field === 'State'                    ? '' : 'TX',
        RAW_PRIMARY_CONTACT_NUMBER: field === 'Primary_Contact_Number' ? '' : '+15125550100',
        RAW_ZIP_CODE:    field === 'Zip_Code'                 ? '' : '78701',
        RAW_EMAIL_ID:    field === 'Email_ID'                 ? '' : 'john.doe@test.com',
        REJECTION_REASON: `${field.replace(/_/g,' ')} is NULL or blank`,
        ETL_STATUS:      'REJECTED',
        ETL_ERROR_CODE:  'MANDATORY_FIELD_VIOLATION',
      }));

      // AC4 + AC5 format / duplicate violations
      const invalidFormatRecords = [
        { SRC_ID: 2001, RAW_DATE_OF_BIRTH: '15-06-1985', REJECTION_REASON: 'Date_Of_Birth does not match YYYY-MM-DD format',        ETL_ERROR_CODE: 'DATATYPE_VALIDATION_FAILURE', ETL_STATUS: 'REJECTED' },
        { SRC_ID: 2002, RAW_EMAIL_ID: 'not-an-email',    REJECTION_REASON: 'Email_ID does not match RFC 5321 format',               ETL_ERROR_CODE: 'FORMAT_VALIDATION_FAILURE',   ETL_STATUS: 'REJECTED' },
        { SRC_ID: 2003, RAW_ZIP_CODE: 'ABCDE',           REJECTION_REASON: 'Zip_Code does not match pattern ^[0-9]{5}(-[0-9]{4})?$', ETL_ERROR_CODE: 'FORMAT_VALIDATION_FAILURE',  ETL_STATUS: 'REJECTED' },
        { SRC_ID: 2004, RAW_PRIMARY_CONTACT_NUMBER: '+1-512-555-0404-EXT-9999', REJECTION_REASON: 'Primary_Contact_Number exceeds VARCHAR(15) length', ETL_ERROR_CODE: 'DATATYPE_VALIDATION_FAILURE', ETL_STATUS: 'REJECTED' },
        { SRC_ID: 3001, RAW_EMAIL_ID: expectedTransformedData[0]?.Email_ID || 'existing@test.com', REJECTION_REASON: 'Email_ID already exists in POLICY_HOLDER table', ETL_ERROR_CODE: 'UNIQUE_CONSTRAINT_VIOLATION', ETL_STATUS: 'REJECTED' },
      ];

      // ETL error table
      const etlErrorTable = [
        ...rejectedRecords.map(r => ({
          ERROR_ID: `ERR-MND-${r.SRC_ID}`, SRC_ID: r.SRC_ID,
          ERROR_TYPE: r.ETL_ERROR_CODE, ERROR_MESSAGE: r.REJECTION_REASON,
          FIELD_NAME: MANDATORY[r.SRC_ID - 1001], FIELD_VALUE: '',
          ETL_RUN_ID: `ETL-RUN-${Date.now()}`, ERROR_TIMESTAMP: new Date().toISOString(),
        })),
        ...invalidFormatRecords.map(r => ({
          ERROR_ID: r.SRC_ID >= 3000 ? `ERR-DUP-${r.SRC_ID}` : `ERR-FMT-${r.SRC_ID}`, SRC_ID: r.SRC_ID,
          ERROR_TYPE: r.ETL_ERROR_CODE, ERROR_MESSAGE: r.REJECTION_REASON,
          FIELD_NAME: r.REJECTION_REASON.split(' ')[0], FIELD_VALUE: 'INVALID',
          ETL_RUN_ID: `ETL-RUN-${Date.now()}`, ERROR_TIMESTAMP: new Date().toISOString(),
        })),
      ];

      return JSON.stringify({
        testType: 'etl',
        domain: 'insurance',
        pipeline: { name: 'POLICY_HOLDER_ETL_Pipeline', stages: ['Extract', 'Validate', 'Transform', 'Load'] },
        sourceData,
        expectedTransformedData,
        rejectedRecords: [...rejectedRecords, ...invalidFormatRecords],
        etlErrorTable,
        validationRules: [
          { field: 'Email_ID',                rule: 'lowercase',  description: 'Email_ID must be lowercase' },
          { field: 'Policy_Holder_First_Name', rule: 'titlecase',  description: 'First name must be TitleCase' },
          { field: 'Date_Of_Birth',            rule: 'iso_date',   description: 'Date_Of_Birth must be YYYY-MM-DD' },
          { field: 'State',                    rule: 'uppercase',  description: 'State code must be uppercase' },
        ],
      });
    }

    // ── Generic fallback ─────────────────────────────────────────────────────
    const sourceRecords = Array.from({ length: count }, (_, i) => ({
      src_id: i + 1,
      raw_name: `${faker.person.firstName().toUpperCase()} ${faker.person.lastName().toUpperCase()}`,
      raw_email: faker.internet.email().toUpperCase(),
      raw_amount: faker.finance.amount({ min: 10, max: 10000, dec: 2 }),
      raw_date: faker.date.past({ years: 2 }).toISOString(),
      raw_status: faker.helpers.arrayElement(['ACTIVE', 'INACTIVE', 'PENDING', 'CLOSED']),
    }));
    const transformedRecords = sourceRecords.map((r) => ({
      id: r.src_id,
      full_name: r.raw_name.split(' ').map((w) => w[0] + w.slice(1).toLowerCase()).join(' '),
      email: r.raw_email.toLowerCase(),
      amount: parseFloat(r.raw_amount),
      transaction_date: new Date(r.raw_date).toISOString().split('T')[0],
      status: r.raw_status.charAt(0) + r.raw_status.slice(1).toLowerCase(),
    }));
    return JSON.stringify({
      testType: 'etl',
      pipeline: { name: 'MockETLPipeline', stages: ['Extract', 'Transform', 'Load'] },
      sourceData: sourceRecords,
      expectedTransformedData: transformedRecords,
      validationRules: [
        { field: 'email', rule: 'lowercase', description: 'Email must be lowercase' },
        { field: 'amount', rule: 'numeric', description: 'Amount must be a number' },
        { field: 'status', rule: 'titlecase', description: 'Status must be TitleCase' },
      ],
    });
  }

  _mockDatabaseData(prompt) {
    const count = this._extractCount(prompt, 5);
    const users = Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      username: faker.internet.userName(),
      email: faker.internet.email(),
      full_name: faker.person.fullName(),
      created_at: faker.date.past({ years: 1 }).toISOString(),
      is_active: faker.datatype.boolean(),
    }));
    const insertStatements = users.map(
      (u) =>
        `INSERT INTO users (id, username, email, full_name, created_at, is_active) VALUES (${u.id}, '${u.username}', '${u.email}', '${u.full_name}', '${u.created_at}', ${u.is_active});`
    );
    return JSON.stringify({
      testType: 'database',
      tableName: 'users',
      records: users,
      insertStatements,
      cleanupStatements: [`DELETE FROM users WHERE id BETWEEN 1 AND ${count};`],
      verificationQueries: [
        `SELECT COUNT(*) FROM users WHERE id BETWEEN 1 AND ${count};`,
        `SELECT * FROM users WHERE email IS NULL;`,
      ],
    });
  }

  _mockValidationReport(prompt) {
    return JSON.stringify({
      validationResult: 'PASSED',
      score: 97,
      totalRecords: 10,
      issues: [],
      warnings: [{ field: 'phone', message: 'Phone format varies across records', severity: 'low' }],
      statistics: {
        nullCount: 0,
        duplicateCount: 0,
        outOfRangeCount: 0,
        formatViolations: 1,
      },
      suggestions: [
        'Standardize phone number format to E.164 (+1XXXXXXXXXX)',
        'Add future date validation for dateOfBirth field',
      ],
    });
  }

  _uiEdgeCases() {
    return [
      { scenario: 'empty_required_field', data: { firstName: '', lastName: '', email: '' } },
      { scenario: 'max_length_string', data: { username: 'A'.repeat(255) } },
      { scenario: 'special_characters', data: { firstName: "O'Brien-Smith", email: 'test+tag@example.co.uk' } },
      { scenario: 'sql_injection_attempt', data: { username: "'; DROP TABLE users;--" } },
      { scenario: 'xss_attempt', data: { firstName: '<script>alert(1)</script>' } },
    ];
  }

  _apiNegativeScenarios() {
    return [
      { scenario: 'missing_auth_header', expectedStatus: 401, description: 'No Authorization header' },
      { scenario: 'invalid_token', expectedStatus: 403, description: 'Malformed JWT token' },
      { scenario: 'missing_required_field', expectedStatus: 422, description: 'Payload missing required field' },
      { scenario: 'invalid_content_type', expectedStatus: 415, description: 'Content-Type not application/json' },
      { scenario: 'payload_too_large', expectedStatus: 413, description: 'Payload exceeds 1MB limit' },
    ];
  }

  _extractCount(prompt, defaultVal = 5) {
    // Match "50 records", "50 ETL test records", "Generate 50 …", "50 UI records", etc.
    const m1 = prompt.match(/\b(\d+)\s+\w+\s+\w+\s+record/i);   // "50 ETL test records"
    if (m1) return parseInt(m1[1], 10);
    const m2 = prompt.match(/\b(\d+)\s+\w+\s+record/i);          // "50 test records"
    if (m2) return parseInt(m2[1], 10);
    const m3 = prompt.match(/\b(\d+)\s+record/i);                 // "50 records"
    if (m3) return parseInt(m3[1], 10);
    const m4 = prompt.match(/\bGenerate\s+(\d+)\b/i);             // "Generate 50"
    if (m4) return parseInt(m4[1], 10);
    const m5 = prompt.match(/\b(\d+)\b/);                         // first number in prompt
    if (m5) return parseInt(m5[1], 10);
    return defaultVal;
  }

  // ── New agent mock responses ─────────────────────────────────────────────

  _mockRequirementAnalysis(prompt) {
    const domain = prompt.match(/for a (\w+) application/i)?.[1]?.toLowerCase() || 'generic';
    return JSON.stringify({
      entities: [
        { name: 'Customer', attributes: [
          { name: 'customerId', type: 'uuid', required: true, unique: true },
          { name: 'email', type: 'email', required: true, unique: true },
          { name: 'fullName', type: 'string', required: true, unique: false },
          { name: 'createdAt', type: 'date', required: true, unique: false },
        ]},
        { name: 'Order', attributes: [
          { name: 'orderId', type: 'uuid', required: true, unique: true },
          { name: 'totalAmount', type: 'number', required: true, unique: false },
          { name: 'status', type: 'string', required: true, unique: false },
        ]},
      ],
      relationships: [{ from: 'Customer', to: 'Order', type: 'one-to-many', description: 'One customer can have many orders' }],
      acceptanceCriteria: [
        { id: 'AC_001', story: `As a ${domain} user I want to manage customers`, given: 'Valid payload', when: 'I POST /customers', then: '201 Created', priority: 'high' },
        { id: 'AC_002', story: 'As a user I want validation on required fields', given: 'Missing fields', when: 'I POST with empty body', then: '422 Unprocessable Entity', priority: 'high' },
      ],
      testScenarios: [
        { id: 'TS_001', type: 'positive', description: 'Create customer with all valid fields', fields: {}, expectedOutcome: '201 Created' },
        { id: 'TS_002', type: 'negative', description: 'Create customer with missing email', fields: { email: null }, expectedOutcome: '422' },
        { id: 'TS_003', type: 'boundary', description: 'Name field at 255 chars', fields: { fullName: 'A'.repeat(255) }, expectedOutcome: '201' },
        { id: 'TS_004', type: 'edge', description: 'Unicode chars in name', fields: { fullName: '日本語テスト' }, expectedOutcome: '201' },
      ],
      dataHints: { email: 'internet.email', fullName: 'person.fullName', customerId: 'string.uuid', createdAt: 'date.recent' },
      domain,
    });
  }

  _mockBusinessRules(prompt) {
    return JSON.stringify({
      validationRules: [
        { ruleId: 'BR_001', entity: 'Customer', field: 'email', ruleType: 'mandatory', constraint: 'Email is required', errorMessage: 'email is required', severity: 'critical' },
        { ruleId: 'BR_002', entity: 'Customer', field: 'email', ruleType: 'format', constraint: 'RFC 5321 email format', errorMessage: 'Invalid email format', severity: 'high' },
        { ruleId: 'BR_003', entity: 'Customer', field: 'fullName', ruleType: 'mandatory', constraint: 'fullName is required', errorMessage: 'fullName is required', severity: 'critical' },
        { ruleId: 'BR_004', entity: 'Customer', field: 'email', ruleType: 'unique', constraint: 'Email must be unique', errorMessage: 'email already exists', severity: 'critical' },
        { ruleId: 'BR_005', entity: 'Order', field: 'totalAmount', ruleType: 'range', constraint: 'totalAmount > 0', errorMessage: 'Total must be positive', severity: 'critical' },
      ],
      mandatoryFields: { Customer: ['email', 'fullName', 'customerId'], Order: ['orderId', 'totalAmount', 'status'] },
      scenarioMatrix: [
        { scenarioId: 'SC_001', type: 'positive', rule: null, description: 'Happy path all valid', inputData: {}, expectedResult: { status: 201, message: 'Created' } },
        { scenarioId: 'SC_002', type: 'negative', rule: 'BR_001', description: 'Missing email', inputData: { email: null }, expectedResult: { status: 422, message: 'email is required' } },
        { scenarioId: 'SC_003', type: 'negative', rule: 'BR_002', description: 'Invalid email format', inputData: { email: 'not-an-email' }, expectedResult: { status: 422, message: 'Invalid email format' } },
        { scenarioId: 'SC_004', type: 'boundary', rule: 'BR_003', description: 'Name = 255 chars', inputData: { fullName: 'A'.repeat(255) }, expectedResult: { status: 200 } },
        { scenarioId: 'SC_005', type: 'boundary', rule: 'BR_005', description: 'Total = 0.01 (min)', inputData: { totalAmount: 0.01 }, expectedResult: { status: 201 } },
      ],
      ruleViolationCases: [
        { ruleId: 'BR_001', violationType: 'missing', payload: { email: null }, expectedHttpStatus: 422 },
        { ruleId: 'BR_002', violationType: 'wrong_format', payload: { email: 'not-an-email' }, expectedHttpStatus: 422 },
        { ruleId: 'BR_004', violationType: 'duplicate', payload: { email: 'existing@test.com' }, expectedHttpStatus: 409 },
        { ruleId: 'BR_005', violationType: 'underflow', payload: { totalAmount: -1 }, expectedHttpStatus: 422 },
      ],
    });
  }

  _mockDataProfile(prompt) {
    return JSON.stringify({
      sampleSize: 100,
      fieldProfiles: [
        { field: 'email', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 100, uniquenessRate: 1.0, inferredType: 'email' },
        { field: 'amount', totalCount: 100, nullCount: 5, nullRate: 0.05, uniqueCount: 95, uniquenessRate: 0.95, inferredType: 'number', min: 0.01, max: 9999, mean: 500, stdDev: 300 },
        { field: 'status', totalCount: 100, nullCount: 0, nullRate: 0, uniqueCount: 3, uniquenessRate: 0.03, inferredType: 'string', enumValues: ['active', 'inactive', 'pending'] },
      ],
      dataQualityScore: 92,
      anomalies: [],
      distributions: { status: { active: 65, inactive: 20, pending: 15 } },
      recommendations: [{ priority: 'low', field: '*', recommendation: 'Run privacy scan on all fields' }],
    });
  }

  _mockPrivacyScan(prompt) {
    return JSON.stringify({
      piiFieldsDetected: 3,
      piiFields: [
        { table: 'customers', field: 'email', category: 'EMAIL', regulation: ['GDPR', 'HIPAA', 'CCPA'], maskingStrategy: 'synthetic_email', riskLevel: 'MEDIUM' },
        { table: 'customers', field: 'full_name', category: 'NAME', regulation: ['GDPR', 'HIPAA'], maskingStrategy: 'synthetic_name', riskLevel: 'MEDIUM' },
        { table: 'customers', field: 'ssn', category: 'SSN', regulation: ['HIPAA', 'GDPR', 'CCPA'], maskingStrategy: 'tokenize', riskLevel: 'HIGH' },
      ],
      riskLevel: 'HIGH',
      applicableRegulations: ['GDPR', 'HIPAA', 'PCI_DSS'],
      maskedData: [],
      syntheticSafeRecords: [],
      complianceReport: {
        GDPR: { regulation: 'GDPR', status: 'ACTION_REQUIRED', affectedFields: ['customers.email', 'customers.full_name'], issues: [], mandatoryControls: [], summary: '2 fields' },
        HIPAA: { regulation: 'HIPAA', status: 'ACTION_REQUIRED', affectedFields: ['customers.ssn'], issues: [], mandatoryControls: [], summary: '1 field' },
      },
      recommendations: [{ priority: 'critical', recommendation: 'Tokenise SSN field immediately' }],
    });
  }

  _mockCoverageReport(prompt) {
    return JSON.stringify({
      coverageScore: 75,
      coverageMetrics: {
        positive: { planned: 5, generated: 5, coveragePercent: 100 },
        negative: { planned: 5, generated: 3, coveragePercent: 60 },
        boundary: { planned: 4, generated: 2, coveragePercent: 50 },
        edge: { planned: 2, generated: 2, coveragePercent: 100 },
      },
      gapAnalysis: [
        { gapId: 'GAP_001', type: 'missing_negative_scenarios', severity: 'high', description: 'Missing negative scenarios for email field', suggestedAction: 'Add negative email format tests' },
        { gapId: 'GAP_002', type: 'insufficient_boundary_scenarios', severity: 'medium', description: 'Boundary tests incomplete', suggestedAction: 'Add min/max boundary for amount' },
      ],
      additionalScenarios: [
        { scenarioId: 'ADD_001', type: 'negative', description: 'Email without @', recommendedData: { email: 'noatsign.com' }, expectedStatus: 422, priority: 'high' },
      ],
      coverageMatrix: [],
      prioritizedActions: [{ rank: 1, gapId: 'GAP_001', action: 'Add negative email format tests', severity: 'high' }],
    });
  }
}

module.exports = MockProvider;
