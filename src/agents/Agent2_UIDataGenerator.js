'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 2 – UI Test Data Generator
 *
 * Responsibility: Generate realistic, form-ready test data for front-end / UI testing.
 * Produces happy-path data, edge-case data, negative/invalid data, and boundary values.
 */
class Agent2_UIDataGenerator {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent2_UIDataGenerator';
  }

  /**
   * Generate UI test data sets.
   * @param {object} input - { normalizedSchema, recordCount, domain, constraints, includeEdgeCases, includeNegativeData }
   * @returns {Promise<object>}
   */
  async generate(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Generating UI test data`);

    const {
      normalizedSchema,
      recordCount = 10,
      domain = 'generic',
      constraints = {},
      includeEdgeCases = true,
      includeNegativeData = false,
    } = input;

    try {
      // EventHub / registration domain – bypass LLM, return structured AC1–AC5 data directly
      if (domain === 'eventhub' || domain === 'registration') {
        faker.seed(Date.now());
        const data = this._generateRegistrationData(recordCount);
        logger.info(`[${this.name}] Generated ${data.records.length} UI records in ${Date.now() - startTime}ms`);
        return {
          testType: 'ui',
          domain,
          recordCount,
          records:       data.records,
          negativeData:  data.negativeData,
          edgeCases:     data.edgeCases,
          boundaryValues: data.boundaryValues,
          _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
        };
      }

      // EventHub login domain – bypass LLM, return structured QA-AUTH-002 data
      if (domain === 'eventhub_login' || domain === 'login') {
        faker.seed(Date.now());
        const data = this._generateLoginData(recordCount);
        logger.info(`[${this.name}] Generated ${data.records.length} Login UI records in ${Date.now() - startTime}ms`);
        return {
          testType: 'ui',
          domain,
          recordCount,
          records:        data.records,
          negativeData:   data.negativeData,
          edgeCases:      data.edgeCases,
          boundaryValues: data.boundaryValues,
          _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
        };
      }

      const prompt = this._buildPrompt(normalizedSchema, recordCount, domain, constraints);
      const response = await this.llm.generateCompletion(prompt, { temperature: 0.8 });
      let parsed;
      try {
        parsed = this.llm.parseJSON(response);
      } catch {
        // Fallback to local generation
        parsed = this._generateLocally(normalizedSchema, recordCount, domain);
      }

      const result = {
        testType: 'ui',
        domain,
        recordCount,
        records: parsed.records || parsed,
        edgeCases:     includeEdgeCases    ? this._generateEdgeCases(normalizedSchema, domain)    : [],
        negativeData:  includeNegativeData ? this._generateNegativeData(normalizedSchema, domain) : [],
        boundaryValues: this._generateBoundaryValues(normalizedSchema, domain),
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Generated ${result.records.length} UI records in ${Date.now() - startTime}ms`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  _buildPrompt(schema, recordCount, domain, constraints) {
    return `You are a UI test data specialist. Generate ${recordCount} realistic form field test records for a ${domain} application.
Schema tables: ${JSON.stringify(schema.tables?.map((t) => t.name) || [], null, 2)}
Constraints: ${JSON.stringify(constraints, null, 2)}

Generate realistic data that covers:
- Valid happy-path scenarios
- Locale-appropriate values (names, addresses, phone numbers)
- Mix of optional and required field values

Respond with JSON: { "records": [ { ...fieldName: value } ] }
Use ${recordCount} records total.`;
  }

  _generateLocally(schema, recordCount, domain) {
    faker.seed(Date.now());

    // EventHub registration domain → 3-field registration form data
    if (domain === 'eventhub' || domain === 'registration') {
      return this._generateRegistrationData(recordCount);
    }

    // EventHub login domain
    if (domain === 'eventhub_login' || domain === 'login') {
      return this._generateLoginData(recordCount);
    }

    // Insurance / auto domain → return structured 4-screen data
    if (domain === 'insurance' || domain === 'auto_insurance') {
      return { records: this._generateInsuranceRecords(recordCount) };
    }

    const tables = schema?.tables || [];
    const primaryTable = tables[0] || { columns: [] };
    const records = Array.from({ length: recordCount }, (_, i) => {
      const row = { id: i + 1 };
      for (const col of primaryTable.columns) {
        if (col.primaryKey) continue;
        row[col.name] = this._fakeValue(col, domain);
      }
      return row;
    });
    return { records };
  }

  // ── EventHub: User Registration (QA-AUTH-001) ────────────────────────────
  /**
   * Generates all test data needed for Story QA-AUTH-001 – EventHub Create Account.
   *
   * Returns the same shape as other domain generators:
   *   { records, negativeData, edgeCases, boundaryValues }
   *
   * AC1 – valid happy-path records (email + password meeting all rules + confirmPassword match)
   * AC2 – email validation negatives (blank, bad formats)
   * AC3 – password validation negatives (too short, no uppercase, no number, no special char)
   * AC4 – confirm password mismatch negatives
   */
  _generateRegistrationData(recordCount) {
    // ── Helper: build a password that satisfies all rules ──────────────────
    const SPECIALS = '!@#$%^&*()_+-=[]{}|;:,.<>?';
    const _validPassword = () => {
      const base = faker.internet.password({ length: 8, memorable: false });
      // Guarantee: 1 uppercase, 1 digit, 1 special, total ≥ 8
      const upper   = faker.string.alpha({ length: 2, casing: 'upper' });
      const digit   = faker.string.numeric(2);
      const special = faker.helpers.arrayElement(SPECIALS.split('')) +
                      faker.helpers.arrayElement(SPECIALS.split(''));
      const rest    = faker.string.alphanumeric(4);
      // Shuffle together: upper + digit + special + rest
      const combined = (upper + digit + special + rest).split('');
      for (let i = combined.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [combined[i], combined[j]] = [combined[j], combined[i]];
      }
      return combined.join('');
    };

    // ── AC1: Valid happy-path records ───────────────────────────────────────
    const records = Array.from({ length: recordCount }, (_, i) => {
      const email    = faker.internet.email().toLowerCase();
      const password = _validPassword();
      return {
        testCaseId:      `AC1-TC${String(i + 1).padStart(3, '0')}`,
        ac:              'AC1',
        scenario:        'Valid Registration – Happy Path',
        url:             'https://eventhub.rahulshettyacademy.com/register',
        email,
        password,
        confirmPassword: password,           // must match
        expectedResult:  'Account created successfully',
        expectedStatus:  'success',
      };
    });

    // ── AC2: Email validation negatives ────────────────────────────────────
    const negativeData = [
      // AC2 – blank email
      {
        testCaseId: 'AC2-TC001', ac: 'AC2', scenario: 'Blank email field',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: '', password: _validPassword(), confirmPassword: '',
        expectedResult: 'Error: Email ID cannot be blank',
        expectedStatus: 'validation_error',
        validationField: 'email',
        businessRule: 'Email cannot be blank',
      },
      // AC2 – missing @ symbol
      {
        testCaseId: 'AC2-TC002', ac: 'AC2', scenario: 'Email missing @ symbol',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'invalidemailformat.com', password: _validPassword(), confirmPassword: '',
        expectedResult: 'Error: Invalid email format',
        expectedStatus: 'validation_error',
        validationField: 'email',
        businessRule: 'Must be valid email format',
      },
      // AC2 – missing domain
      {
        testCaseId: 'AC2-TC003', ac: 'AC2', scenario: 'Email missing domain',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'user@', password: _validPassword(), confirmPassword: '',
        expectedResult: 'Error: Invalid email format',
        expectedStatus: 'validation_error',
        validationField: 'email',
        businessRule: 'Must be valid email format',
      },
      // AC2 – missing TLD
      {
        testCaseId: 'AC2-TC004', ac: 'AC2', scenario: 'Email missing TLD',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'user@domain', password: _validPassword(), confirmPassword: '',
        expectedResult: 'Error: Invalid email format',
        expectedStatus: 'validation_error',
        validationField: 'email',
        businessRule: 'Must be valid email format',
      },
      // AC2 – double @ symbol
      {
        testCaseId: 'AC2-TC005', ac: 'AC2', scenario: 'Email with double @',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'user@@domain.com', password: _validPassword(), confirmPassword: '',
        expectedResult: 'Error: Invalid email format',
        expectedStatus: 'validation_error',
        validationField: 'email',
        businessRule: 'Must be valid email format',
      },
      // AC2 – spaces in email
      {
        testCaseId: 'AC2-TC006', ac: 'AC2', scenario: 'Email contains spaces',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'user name@domain.com', password: _validPassword(), confirmPassword: '',
        expectedResult: 'Error: Invalid email format',
        expectedStatus: 'validation_error',
        validationField: 'email',
        businessRule: 'Must be valid email format',
      },
      // AC2 – subdomain email (valid – must be accepted)
      {
        testCaseId: 'AC2-TC007', ac: 'AC2', scenario: 'Email with subdomain (user@mail.company.com)',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'user@mail.company.com', password: _validPassword(), confirmPassword: _validPassword(),
        expectedResult: 'Account created successfully',
        expectedStatus: 'success',
        validationField: '',
        businessRule: 'RFC 5321 – subdomain addresses are valid',
      },
      // AC2 – underscore in local part (valid – must be accepted)
      {
        testCaseId: 'AC2-TC008', ac: 'AC2', scenario: 'Email with underscore (user_name@test.com)',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'user_name@test.com', password: _validPassword(), confirmPassword: _validPassword(),
        expectedResult: 'Account created successfully',
        expectedStatus: 'success',
        validationField: '',
        businessRule: 'RFC 5321 – underscore in local part is valid',
      },
      // AC2 – uppercase letters in email (should be normalised/accepted)
      {
        testCaseId: 'AC2-TC009', ac: 'AC2', scenario: 'Email with uppercase letters (case-insensitive)',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'User.Name@Domain.COM', password: _validPassword(), confirmPassword: _validPassword(),
        expectedResult: 'Account created successfully',
        expectedStatus: 'success',
        validationField: '',
        businessRule: 'Email is case-insensitive per RFC 5321 – must be accepted',
      },
      // AC2 – leading/trailing spaces around email
      {
        testCaseId: 'AC2-TC010', ac: 'AC2', scenario: 'Email with leading/trailing spaces',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: '  user@domain.com  ', password: _validPassword(), confirmPassword: '',
        expectedResult: 'Trim whitespace and accept OR reject with clear error',
        expectedStatus: 'validation_error',
        validationField: 'email',
        businessRule: 'System must trim or explicitly reject whitespace-padded email',
      },

      // ── AC3: Password validation negatives ─────────────────────────────
      // AC3 – too short (7 chars, all rules met except length)
      {
        testCaseId: 'AC3-TC001', ac: 'AC3', scenario: 'Password too short (7 chars)',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'Abc1@xy',             // only 7 chars
        confirmPassword: 'Abc1@xy',
        expectedResult: 'Error: Password must be at least 8 characters',
        expectedStatus: 'validation_error',
        validationField: 'password',
        businessRule: 'At least 8 characters',
      },
      // AC3 – no uppercase
      {
        testCaseId: 'AC3-TC002', ac: 'AC3', scenario: 'Password – no uppercase letter',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'abc123@xyz',          // all lowercase
        confirmPassword: 'abc123@xyz',
        expectedResult: 'Error: Password must contain at least one uppercase letter',
        expectedStatus: 'validation_error',
        validationField: 'password',
        businessRule: 'One uppercase letter (A–Z)',
      },
      // AC3 – no number
      {
        testCaseId: 'AC3-TC003', ac: 'AC3', scenario: 'Password – no number',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'Abcdefg@',            // no digit
        confirmPassword: 'Abcdefg@',
        expectedResult: 'Error: Password must contain at least one number',
        expectedStatus: 'validation_error',
        validationField: 'password',
        businessRule: 'One number (0–9)',
      },
      // AC3 – no special character
      {
        testCaseId: 'AC3-TC004', ac: 'AC3', scenario: 'Password – no special character',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'Abcdefg1',            // no special char
        confirmPassword: 'Abcdefg1',
        expectedResult: 'Error: Password must contain at least one special character (!@#$%^&*…)',
        expectedStatus: 'validation_error',
        validationField: 'password',
        businessRule: 'One special character (!@#$%^&*…)',
      },
      // AC3 – empty password
      {
        testCaseId: 'AC3-TC005', ac: 'AC3', scenario: 'Password blank',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: '',
        confirmPassword: '',
        expectedResult: 'Error: Password cannot be blank',
        expectedStatus: 'validation_error',
        validationField: 'password',
        businessRule: 'At least 8 characters',
      },

      // ── AC4: Confirm password mismatch negatives ───────────────────────
      // AC4 – confirm password does not match
      {
        testCaseId: 'AC4-TC001', ac: 'AC4', scenario: 'Confirm password does not match',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: _validPassword(),
        confirmPassword: _validPassword(),  // different value
        expectedResult: 'Error: Password and Confirm Password do not match',
        expectedStatus: 'validation_error',
        validationField: 'confirmPassword',
        businessRule: 'Confirm Password must exactly match Password',
      },
      // AC4 – confirm password blank while password filled
      {
        testCaseId: 'AC4-TC002', ac: 'AC4', scenario: 'Confirm password blank',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: _validPassword(),
        confirmPassword: '',
        expectedResult: 'Error: Please confirm your password',
        expectedStatus: 'validation_error',
        validationField: 'confirmPassword',
        businessRule: 'Confirm Password must exactly match Password',
      },
      // AC4 – confirm password has extra trailing space
      {
        testCaseId: 'AC4-TC003', ac: 'AC4', scenario: 'Confirm password has trailing space',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'ValidPass1@',
        confirmPassword: 'ValidPass1@ ',   // trailing space
        expectedResult: 'Error: Password and Confirm Password do not match',
        expectedStatus: 'validation_error',
        validationField: 'confirmPassword',
        businessRule: 'Confirm Password must exactly match Password',
      },
      // AC4 – password and confirm differ only by case (e.g. "Pass" vs "pass")
      {
        testCaseId: 'AC4-TC004', ac: 'AC4', scenario: 'Confirm password differs by case only',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'ValidPass1@',
        confirmPassword: 'validpass1@',    // same chars, all lowercase
        expectedResult: 'Error: Password and Confirm Password do not match',
        expectedStatus: 'validation_error',
        validationField: 'confirmPassword',
        businessRule: 'Password comparison must be case-sensitive',
      },
      // AC4 – leading space in confirm password
      {
        testCaseId: 'AC4-TC005', ac: 'AC4', scenario: 'Confirm password has leading space',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'ValidPass1@',
        confirmPassword: ' ValidPass1@',   // leading space
        expectedResult: 'Error: Password and Confirm Password do not match',
        expectedStatus: 'validation_error',
        validationField: 'confirmPassword',
        businessRule: 'Whitespace must not be silently trimmed from password fields',
      },
      // AC4 – copy-paste exact value (positive – must succeed)
      {
        testCaseId: 'AC4-TC006', ac: 'AC4', scenario: 'Confirm password is copy-pasted exact value',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'CopyPaste1@',
        confirmPassword: 'CopyPaste1@',    // identical
        expectedResult: 'Account created successfully',
        expectedStatus: 'success',
        validationField: '',
        businessRule: 'Copy-paste of identical value must be accepted',
      },

      // ── AC5: Duplicate email registration ─────────────────────────────
      // AC5 – exact duplicate email (already registered)
      {
        testCaseId: 'AC5-TC001', ac: 'AC5', scenario: 'Duplicate email – exact match',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'existing.user@eventhub.com',
        password: _validPassword(), confirmPassword: _validPassword(),
        expectedResult: 'Error: Email already registered',
        expectedStatus: 'duplicate_error',
        validationField: 'email',
        businessRule: 'Each email address must be unique in the system',
      },
      // AC5 – duplicate email with different case
      {
        testCaseId: 'AC5-TC002', ac: 'AC5', scenario: 'Duplicate email – uppercase variant',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'Existing.User@EventHub.com',
        password: _validPassword(), confirmPassword: _validPassword(),
        expectedResult: 'Error: Email already registered',
        expectedStatus: 'duplicate_error',
        validationField: 'email',
        businessRule: 'Email uniqueness check must be case-insensitive',
      },
      // AC5 – duplicate email with leading/trailing spaces
      {
        testCaseId: 'AC5-TC003', ac: 'AC5', scenario: 'Duplicate email – with surrounding spaces',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: '  existing.user@eventhub.com  ',
        password: _validPassword(), confirmPassword: _validPassword(),
        expectedResult: 'Error: Email already registered',
        expectedStatus: 'duplicate_error',
        validationField: 'email',
        businessRule: 'System must trim whitespace before uniqueness check',
      },
      // AC5 – re-registration immediately after successful registration (session race)
      {
        testCaseId: 'AC5-TC004', ac: 'AC5', scenario: 'Re-registration with same email in same session',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'already.registered@test.com',
        password: _validPassword(), confirmPassword: _validPassword(),
        expectedResult: 'Error: Email already registered',
        expectedStatus: 'duplicate_error',
        validationField: 'email',
        businessRule: 'System must prevent re-registration within the same session',
      },
    ];

    // ── Edge cases ──────────────────────────────────────────────────────────
    const edgeCases = [
      {
        testCaseId: 'EC-REG-001', ac: 'AC1', scenario: 'Password exactly 8 characters – minimum boundary',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'Abc1@xyz',            // exactly 8 chars, all rules met
        confirmPassword: 'Abc1@xyz',
        expectedResult: 'Account created successfully',
        expectedStatus: 'success',
        description: 'Boundary: minimum valid password length (8)',
      },
      {
        testCaseId: 'EC-REG-002', ac: 'AC3', scenario: 'Password exactly 7 characters – one below minimum',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'Abc1@xy',             // 7 chars
        confirmPassword: 'Abc1@xy',
        expectedResult: 'Error: Password must be at least 8 characters',
        expectedStatus: 'validation_error',
        description: 'Boundary: one char below minimum length',
      },
      {
        testCaseId: 'EC-REG-003', ac: 'AC2', scenario: 'Already registered email',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'existing.user@eventhub.com',
        password: _validPassword(),
        confirmPassword: '',
        expectedResult: 'Error: Email already registered',
        expectedStatus: 'duplicate_error',
        description: 'Duplicate registration attempt with existing email',
      },
      {
        testCaseId: 'EC-REG-004', ac: 'AC1', scenario: 'Email with plus-tag (RFC 5321 valid)',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: 'user+tag@gmail.com',
        password: _validPassword(),
        confirmPassword: '',
        expectedResult: 'Account created successfully',
        expectedStatus: 'success',
        description: 'Plus-tag addressing must be accepted per RFC 5321',
      },
      {
        testCaseId: 'EC-REG-005', ac: 'AC3', scenario: 'Password with all special characters',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: faker.internet.email().toLowerCase(),
        password: 'Aa1!@#$%',            // all special chars variant
        confirmPassword: 'Aa1!@#$%',
        expectedResult: 'Account created successfully',
        expectedStatus: 'success',
        description: 'Password using multiple special characters – should be accepted',
      },
      {
        testCaseId: 'EC-REG-006', ac: 'AC2', scenario: 'SQL injection in email field',
        url: 'https://eventhub.rahulshettyacademy.com/register',
        email: "'; DROP TABLE users;--@test.com",
        password: _validPassword(),
        confirmPassword: '',
        expectedResult: 'Error: Invalid email format',
        expectedStatus: 'validation_error',
        description: 'Security: SQL injection attempt in email must be rejected',
      },
    ];

    // ── Boundary values ────────────────────────────────────────────────────
    const boundaryValues = [
      {
        id: 'BV-REG-001', field: 'password', category: 'length',
        description: 'Password = 7 chars (below minimum)', value: 'Abc1@xy',
        expectedBehavior: 'REJECT – must be at least 8 characters',
      },
      {
        id: 'BV-REG-002', field: 'password', category: 'length',
        description: 'Password = 8 chars (at minimum)',    value: 'Abc1@xyz',
        expectedBehavior: 'ACCEPT – meets minimum length',
      },
      {
        id: 'BV-REG-003', field: 'password', category: 'length',
        description: 'Password = 9 chars (above minimum)', value: 'Abc1@xyz9',
        expectedBehavior: 'ACCEPT – above minimum length',
      },
      {
        id: 'BV-REG-004', field: 'password', category: 'complexity',
        description: 'Password has only uppercase + special (no digit)', value: 'ABCDE@#$',
        expectedBehavior: 'REJECT – must contain at least one number',
      },
      {
        id: 'BV-REG-005', field: 'password', category: 'complexity',
        description: 'Password has only digits + special (no uppercase)', value: '12345@#$',
        expectedBehavior: 'REJECT – must contain at least one uppercase letter',
      },
      {
        id: 'BV-REG-006', field: 'email', category: 'format',
        description: 'Empty email string', value: '',
        expectedBehavior: 'REJECT – email cannot be blank',
      },
      {
        id: 'BV-REG-007', field: 'confirmPassword', category: 'match',
        description: 'Confirm password differs by one character', value: 'Abc1@xyz9x',
        expectedBehavior: 'REJECT – passwords do not match',
      },
      // ── Password complexity boundary values (PW-BV) ──────────────────
      {
        id: 'PW-BV-001', field: 'password', category: 'complexity',
        description: 'Password with exactly one uppercase letter (minimum)',
        value: 'Abc1@xyz',
        expectedBehavior: 'ACCEPT – exactly one uppercase satisfies the rule',
      },
      {
        id: 'PW-BV-002', field: 'password', category: 'complexity',
        description: 'Password with exactly one number (minimum)',
        value: 'Abcdef@1',
        expectedBehavior: 'ACCEPT – exactly one digit satisfies the rule',
      },
      {
        id: 'PW-BV-003', field: 'password', category: 'complexity',
        description: 'Password with exactly one special character (minimum)',
        value: 'Abcdef1@',
        expectedBehavior: 'ACCEPT – exactly one special character satisfies the rule',
      },
      {
        id: 'PW-BV-004', field: 'password', category: 'complexity',
        description: 'Password with multiple uppercase, numbers and special chars',
        value: 'ABCabc1!2@',
        expectedBehavior: 'ACCEPT – exceeding minimum complexity requirements is valid',
      },
      {
        id: 'PW-BV-005', field: 'password', category: 'whitespace',
        description: 'Password containing an embedded space (e.g. Abc1@ xyz)',
        value: 'Abc1@ xyz',
        expectedBehavior: 'DEFINE EXPECTED BEHAVIOR – reject or accept based on requirement; document the decision',
      },
      // ── Email format boundary values ──────────────────────────────────
      {
        id: 'BV-REG-008', field: 'email', category: 'format',
        description: 'Email with subdomain (user@mail.company.com)',
        value: 'user@mail.company.com',
        expectedBehavior: 'ACCEPT – subdomain addresses are RFC 5321 compliant',
      },
      {
        id: 'BV-REG-009', field: 'email', category: 'format',
        description: 'Email with underscore in local part (user_name@test.com)',
        value: 'user_name@test.com',
        expectedBehavior: 'ACCEPT – underscore is a valid local-part character per RFC 5321',
      },
      {
        id: 'BV-REG-010', field: 'email', category: 'whitespace',
        description: 'Email padded with leading and trailing spaces',
        value: '  user@test.com  ',
        expectedBehavior: 'DEFINE EXPECTED BEHAVIOR – system should trim whitespace before validation',
      },
    ];

    return { records, negativeData, edgeCases, boundaryValues };
  }

  // ── Insurance: 4-screen quote journey record ────────────────────────────

  // ── EventHub: User Login (QA-AUTH-002) ──────────────────────────────────────
  /**
   * Generates all test data needed for Story QA-AUTH-002 – EventHub User Login.
   *
   * AC1 – Valid login (registered email + correct password)
   * AC2 – Email validation (blank, invalid format)
   * AC3 – Password validation (blank, wrong password)
   * AC4 – Account lockout (5 consecutive failed attempts)
   * AC5 – Session management (token, auto-logout, concurrent sessions)
   * AC6 – Remember Me / Stay Signed In
   */
  _generateLoginData(recordCount) {
    const SPECIALS = '!@#$%^&*()_+-=[]{}|;:,.<>?';
    const _validPassword = () => {
      const upper   = faker.string.alpha({ length: 2, casing: 'upper' });
      const digit   = faker.string.numeric(2);
      const special = faker.helpers.arrayElement(SPECIALS.split(''));
      const rest    = faker.string.alphanumeric(4);
      const combined = (upper + digit + special + rest).split('');
      for (let i = combined.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [combined[i], combined[j]] = [combined[j], combined[i]];
      }
      return combined.join('');
    };

    const BASE_URL = 'https://eventhub.rahulshettyacademy.com/login';

    // ── AC1: Valid login – happy path ─────────────────────────────────────────
    const records = Array.from({ length: Math.max(recordCount, 5) }, (_, i) => ({
      testCaseId:      `LGN-AC1-TC${String(i + 1).padStart(3, '0')}`,
      ac:              'AC1',
      scenario:        'Valid Login – Happy Path',
      url:             BASE_URL,
      email:           faker.internet.email().toLowerCase(),
      password:        _validPassword(),
      rememberMe:      i % 2 === 0,
      expectedResult:  'User logged in – redirected to dashboard',
      expectedStatus:  'success',
    }));

    // ── Negative scenarios ────────────────────────────────────────────────────
    const negativeData = [
      // AC2 – Email blanks / format
      {
        testCaseId: 'LGN-AC2-TC001', ac: 'AC2', scenario: 'Blank email field',
        url: BASE_URL, email: '', password: _validPassword(), rememberMe: false,
        validationField: 'email', businessRule: 'Email cannot be blank',
        expectedResult: 'Error: Email ID cannot be blank', expectedStatus: 'validation_error',
      },
      {
        testCaseId: 'LGN-AC2-TC002', ac: 'AC2', scenario: 'Email missing @ symbol',
        url: BASE_URL, email: 'notavalidemail.com', password: _validPassword(), rememberMe: false,
        validationField: 'email', businessRule: 'Must be valid email format',
        expectedResult: 'Error: Invalid email format', expectedStatus: 'validation_error',
      },
      {
        testCaseId: 'LGN-AC2-TC003', ac: 'AC2', scenario: 'Email missing domain part',
        url: BASE_URL, email: 'user@', password: _validPassword(), rememberMe: false,
        validationField: 'email', businessRule: 'Must be valid email format',
        expectedResult: 'Error: Invalid email format', expectedStatus: 'validation_error',
      },
      {
        testCaseId: 'LGN-AC2-TC004', ac: 'AC2', scenario: 'Email with spaces',
        url: BASE_URL, email: 'user name@domain.com', password: _validPassword(), rememberMe: false,
        validationField: 'email', businessRule: 'Must be valid email format',
        expectedResult: 'Error: Invalid email format', expectedStatus: 'validation_error',
      },
      {
        testCaseId: 'LGN-AC2-TC005', ac: 'AC2', scenario: 'Unregistered / non-existent email',
        url: BASE_URL, email: 'notregistered@eventhub.com', password: _validPassword(), rememberMe: false,
        validationField: 'email', businessRule: 'Email must be a registered account',
        expectedResult: 'Error: Invalid credentials', expectedStatus: 'auth_error',
      },
      // AC3 – Password validation
      {
        testCaseId: 'LGN-AC3-TC001', ac: 'AC3', scenario: 'Blank password field',
        url: BASE_URL, email: faker.internet.email().toLowerCase(), password: '', rememberMe: false,
        validationField: 'password', businessRule: 'Password cannot be blank',
        expectedResult: 'Error: Password cannot be blank', expectedStatus: 'validation_error',
      },
      {
        testCaseId: 'LGN-AC3-TC002', ac: 'AC3', scenario: 'Incorrect password (wrong case)',
        url: BASE_URL, email: 'registered@eventhub.com', password: 'WRONGPASSWORD1@', rememberMe: false,
        validationField: 'password', businessRule: 'Password is case-sensitive',
        expectedResult: 'Error: Invalid credentials', expectedStatus: 'auth_error',
      },
      {
        testCaseId: 'LGN-AC3-TC003', ac: 'AC3', scenario: 'Incorrect password (completely wrong)',
        url: BASE_URL, email: 'registered@eventhub.com', password: 'CompletelyWrong9@', rememberMe: false,
        validationField: 'password', businessRule: 'Password must match registered value',
        expectedResult: 'Error: Invalid credentials', expectedStatus: 'auth_error',
      },
      {
        testCaseId: 'LGN-AC3-TC004', ac: 'AC3', scenario: 'Password with leading whitespace',
        url: BASE_URL, email: 'registered@eventhub.com', password: ' ValidPass1@', rememberMe: false,
        validationField: 'password', businessRule: 'Whitespace not trimmed from password',
        expectedResult: 'Error: Invalid credentials', expectedStatus: 'auth_error',
      },
      // AC4 – Account lockout
      {
        testCaseId: 'LGN-AC4-TC001', ac: 'AC4', scenario: 'Account locked after 5 failed attempts (attempt 5)',
        url: BASE_URL, email: 'locked.user@eventhub.com', password: 'WrongPass5@', rememberMe: false,
        validationField: 'account', businessRule: 'Account locks after 5 consecutive failures',
        expectedResult: 'Error: Account locked. Please reset your password or wait 30 minutes.',
        expectedStatus: 'account_locked',
      },
      {
        testCaseId: 'LGN-AC4-TC002', ac: 'AC4', scenario: 'Login attempt on already-locked account',
        url: BASE_URL, email: 'already.locked@eventhub.com', password: _validPassword(), rememberMe: false,
        validationField: 'account', businessRule: 'Locked account cannot log in regardless of password',
        expectedResult: 'Error: Account locked. Contact support or reset your password.',
        expectedStatus: 'account_locked',
      },
      {
        testCaseId: 'LGN-AC4-TC003', ac: 'AC4', scenario: 'Attempt 4 of 5 (not yet locked)',
        url: BASE_URL, email: 'partiallock@eventhub.com', password: 'WrongPass4@', rememberMe: false,
        validationField: 'password', businessRule: '4th failed attempt – warning shown, not yet locked',
        expectedResult: 'Error: Invalid credentials (1 more attempt before account locks)',
        expectedStatus: 'auth_error',
      },
      // AC5 – Session management
      {
        testCaseId: 'LGN-AC5-TC001', ac: 'AC5', scenario: 'Session expires after inactivity timeout',
        url: BASE_URL, email: faker.internet.email().toLowerCase(), password: _validPassword(), rememberMe: false,
        validationField: 'session', businessRule: 'Session inactive > 30 min → redirect to login',
        expectedResult: 'Session expired – user redirected to login page with message',
        expectedStatus: 'session_expired',
      },
      {
        testCaseId: 'LGN-AC5-TC002', ac: 'AC5', scenario: 'Concurrent login from different device',
        url: BASE_URL, email: faker.internet.email().toLowerCase(), password: _validPassword(), rememberMe: false,
        validationField: 'session', businessRule: 'Concurrent sessions allowed (or previous session invalidated)',
        expectedResult: 'Login succeeds – previous session invalidated OR both sessions active per policy',
        expectedStatus: 'success',
      },
      // AC6 – Remember Me
      {
        testCaseId: 'LGN-AC6-TC001', ac: 'AC6', scenario: 'Remember Me checked – session persists 30 days',
        url: BASE_URL, email: faker.internet.email().toLowerCase(), password: _validPassword(), rememberMe: true,
        validationField: '', businessRule: '"Remember Me" extends session to 30 days',
        expectedResult: 'User auto-logged in on return visit within 30 days',
        expectedStatus: 'success',
      },
      {
        testCaseId: 'LGN-AC6-TC002', ac: 'AC6', scenario: 'Remember Me NOT checked – session ends on browser close',
        url: BASE_URL, email: faker.internet.email().toLowerCase(), password: _validPassword(), rememberMe: false,
        validationField: '', businessRule: 'Without "Remember Me" – session cookie is non-persistent',
        expectedResult: 'Session cookie deleted on browser close – login required on next visit',
        expectedStatus: 'success',
      },
    ];

    // ── Edge cases ────────────────────────────────────────────────────────────
    const edgeCases = [
      {
        testCaseId: 'EC-LGN-001', ac: 'AC1', scenario: 'Login with email containing uppercase letters',
        url: BASE_URL, email: 'User@EventHub.COM', password: _validPassword(), rememberMe: false,
        expectedResult: 'Login succeeds – email matching is case-insensitive',
        expectedStatus: 'success',
        description: 'Email must be treated case-insensitively during login',
      },
      {
        testCaseId: 'EC-LGN-002', ac: 'AC1', scenario: 'Login with email padded with whitespace',
        url: BASE_URL, email: '  user@eventhub.com  ', password: _validPassword(), rememberMe: false,
        expectedResult: 'System trims whitespace and accepts OR rejects with clear error',
        expectedStatus: 'success',
        description: 'System should trim leading/trailing whitespace from email on login',
      },
      {
        testCaseId: 'EC-LGN-003', ac: 'AC2', scenario: 'SQL injection attempt in email field',
        url: BASE_URL, email: "admin'--@test.com", password: _validPassword(), rememberMe: false,
        expectedResult: 'Error: Invalid credentials',
        expectedStatus: 'auth_error',
        description: 'Security: SQL injection in login email must be sanitised',
      },
      {
        testCaseId: 'EC-LGN-004', ac: 'AC3', scenario: 'XSS payload in password field',
        url: BASE_URL, email: faker.internet.email().toLowerCase(), password: '<script>alert(1)</script>', rememberMe: false,
        expectedResult: 'Error: Invalid credentials or sanitisation applied',
        expectedStatus: 'auth_error',
        description: 'Security: XSS payload in password must not execute',
      },
      {
        testCaseId: 'EC-LGN-005', ac: 'AC4', scenario: 'Account unlocked after lockout period expires (30 min)',
        url: BASE_URL, email: 'unlocking@eventhub.com', password: _validPassword(), rememberMe: false,
        expectedResult: 'Login succeeds after lockout window has passed',
        expectedStatus: 'success',
        description: 'Account must auto-unlock after defined lockout duration',
      },
      {
        testCaseId: 'EC-LGN-006', ac: 'AC5', scenario: 'Logout clears session token',
        url: BASE_URL + '/logout', email: faker.internet.email().toLowerCase(), password: _validPassword(), rememberMe: false,
        expectedResult: 'Session token invalidated – subsequent requests return 401',
        expectedStatus: 'success',
        description: 'Logout must invalidate server-side session/token',
      },
    ];

    // ── Boundary values ───────────────────────────────────────────────────────
    const boundaryValues = [
      {
        id: 'BV-LGN-001', field: 'email', category: 'mandatory',
        description: 'Empty email string on login',
        value: '',
        expectedBehavior: 'REJECT – Email cannot be blank',
      },
      {
        id: 'BV-LGN-002', field: 'password', category: 'mandatory',
        description: 'Empty password string on login',
        value: '',
        expectedBehavior: 'REJECT – Password cannot be blank',
      },
      {
        id: 'BV-LGN-003', field: 'password', category: 'security',
        description: 'Correct email + wrong password (1 attempt)',
        value: 'WrongPass1@',
        expectedBehavior: 'REJECT with "Invalid credentials" – 4 more attempts before lock',
      },
      {
        id: 'BV-LGN-004', field: 'account', category: 'lockout',
        description: 'Correct email + wrong password (5th consecutive attempt)',
        value: 'WrongPass5@',
        expectedBehavior: 'REJECT and LOCK account – show lockout message',
      },
      {
        id: 'BV-LGN-005', field: 'account', category: 'lockout',
        description: 'Correct credentials after account lockout expires',
        value: '(correct password, post-lockout)',
        expectedBehavior: 'ACCEPT – account auto-unlocks after lockout window',
      },
      {
        id: 'BV-LGN-006', field: 'email', category: 'format',
        description: 'Email with plus-tag (user+tag@gmail.com)',
        value: 'user+tag@gmail.com',
        expectedBehavior: 'ACCEPT if email was registered with plus-tag; treated as distinct address',
      },
      {
        id: 'BV-LGN-007', field: 'session', category: 'timeout',
        description: 'Session accessed exactly at inactivity timeout threshold (30 min)',
        value: '30 min inactivity',
        expectedBehavior: 'REDIRECT to login – session has expired at boundary',
      },
      {
        id: 'BV-LGN-008', field: 'session', category: 'timeout',
        description: 'Session accessed just before inactivity timeout (29 min 59 sec)',
        value: '29:59 inactivity',
        expectedBehavior: 'ACCEPT – session still active, timeout clock resets',
      },
    ];

    return { records, negativeData, edgeCases, boundaryValues };
  }


  _generateInsuranceRecords(count) {
    const US_STATES = ['TX','CA','FL','NY','IL','PA','OH','GA','NC','MI'];
    const MAKES = ['Toyota','Honda','Ford','Chevrolet','Hyundai','Nissan','BMW','Mercedes','Tesla','Subaru'];
    const MODELS = { Toyota:['Camry','Corolla','RAV4'], Honda:['Civic','Accord','CR-V'],
                     Ford:['F-150','Explorer','Mustang'], Chevrolet:['Silverado','Equinox','Malibu'],
                     Hyundai:['Elantra','Tucson','Santa Fe'], Nissan:['Altima','Rogue','Sentra'],
                     BMW:['3 Series','5 Series','X5'], Mercedes:['C-Class','E-Class','GLE'],
                     Tesla:['Model 3','Model Y','Model S'], Subaru:['Outback','Forester','Impreza'] };
    const COVERAGE_TYPES = ['Liability Only','Full Coverage','Comprehensive Only'];
    const BI_LIMITS = ['25000/50000','50000/100000','100000/300000','250000/500000'];
    const DEDUCTIBLES = [250, 500, 1000, 2500];

    return Array.from({ length: count }, (_, i) => {
      const state = faker.helpers.arrayElement(US_STATES);
      const make  = faker.helpers.arrayElement(MAKES);
      const model = faker.helpers.arrayElement(MODELS[make]);
      const year  = faker.number.int({ min: 2015, max: 2025 });
      const dob   = faker.date.birthdate({ min: 18, max: 75, mode: 'age' }).toISOString().split('T')[0];
      const ded   = faker.helpers.arrayElement(DEDUCTIBLES);
      const covType = faker.helpers.arrayElement(COVERAGE_TYPES);
      const premium = parseFloat((faker.number.float({ min: 600, max: 3500, fractionDigits: 2 })).toFixed(2));
      const effDate = new Date(); effDate.setDate(effDate.getDate() + 1);

      return {
        // ── Screen 1: Driver Information ──
        driver: {
          firstName:           faker.person.firstName(),
          lastName:            faker.person.lastName(),
          dateOfBirth:         dob,
          gender:              faker.helpers.arrayElement(['Male','Female','Non-Binary']),
          maritalStatus:       faker.helpers.arrayElement(['Single','Married','Divorced','Widowed']),
          driverLicenseNumber: `${state}${faker.string.numeric(8)}`,
          licenseState:        state,
          yearsLicensed:       faker.number.int({ min: 1, max: 40 }),
          sr22Required:        false,
          violationHistory:    faker.helpers.arrayElement(['None','1 Minor','2 Minor','1 Major']),
          goodStudentDiscount: false,
          defensiveDrivingCert: faker.datatype.boolean(),
        },
        // ── Screen 2: Vehicle Information ──
        vehicle: {
          vehicleYear:     year,
          vehicleMake:     make,
          vehicleModel:    model,
          vin:             this._generateVIN(),
          vehicleType:     faker.helpers.arrayElement(['Sedan','SUV','Truck','Van']),
          usage:           faker.helpers.arrayElement(['Personal','Commute','Business']),
          annualMileage:   faker.number.int({ min: 3000, max: 25000 }),
          garageZipCode:   faker.location.zipCode('#####'),
          ownershipType:   faker.helpers.arrayElement(['Owned','Financed','Leased']),
          antiTheftDevice: faker.datatype.boolean(),
          safetyFeatures:  faker.helpers.arrayElements(['ABS','Airbag','ESC','Backup Camera','Lane Assist'], 2).join(', '),
          statedValue:     parseFloat((year >= 2020 ? faker.number.float({ min: 20000, max: 60000 }) : faker.number.float({ min: 5000, max: 20000 })).toFixed(2)),
        },
        // ── Screen 3: Coverage Selection ──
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
        // ── Screen 4: Quote Summary ──
        quote: {
          quoteNumber:         `QT-${state}-${String(100001 + i).padStart(6,'0')}`,
          premium:             premium,
          effectiveDate:       effDate.toISOString().split('T')[0],
          expirationDate:      new Date(effDate.getTime() + 365*24*60*60*1000).toISOString().split('T')[0],
          status:              'Generated',
          underwritingDecision: faker.helpers.arrayElement(['Approved','Approved with Conditions','Referred']),
          discountsApplied:    faker.helpers.arrayElements(['Multi-Policy','Safe Driver','Good Student','Loyalty'], faker.number.int({min:0,max:2})),
          paymentFrequency:    faker.helpers.arrayElement(['Annual','Semi-Annual','Quarterly','Monthly']),
        },
      };
    });
  }

  // Valid 17-char VIN (no I, O, Q)
  _generateVIN() {
    const chars = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
    return Array.from({ length: 17 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  }

  _fakeValue(col, domain) {
    const name = col.name.toLowerCase();
    const type = (col.type || '').toLowerCase();

    if (name.includes('email')) return faker.internet.email();
    if (name.includes('phone')) return faker.phone.number();
    if (name.includes('first_name') || name === 'firstname') return faker.person.firstName();
    if (name.includes('last_name') || name === 'lastname') return faker.person.lastName();
    if (name.includes('full_name') || name === 'fullname') return faker.person.fullName();
    if (name.includes('username')) return faker.internet.userName();
    if (name.includes('password')) return faker.internet.password({ length: 12 });
    if (name.includes('address') || name.includes('street')) return faker.location.streetAddress();
    if (name.includes('city')) return faker.location.city();
    if (name.includes('zip') || name.includes('postal')) return faker.location.zipCode();
    if (name.includes('country')) return faker.location.country();
    if (name.includes('state')) return faker.location.state();
    if (name.includes('dob') || name.includes('birth') || name.includes('date_of_birth'))
      return faker.date.birthdate({ min: 18, max: 80, mode: 'age' }).toISOString().split('T')[0];
    if (name.includes('date') || type.includes('date') || type.includes('timestamp'))
      return faker.date.recent({ days: 365 }).toISOString();
    if (name.includes('price') || name.includes('amount') || name.includes('total') || name.includes('balance'))
      return parseFloat(faker.finance.amount({ min: 1, max: 10000, dec: 2 }));
    if (name.includes('status'))
      return faker.helpers.arrayElement(['active', 'inactive', 'pending', 'closed']);
    if (name.includes('category'))
      return domain === 'ecommerce' ? faker.commerce.department() : faker.word.noun();
    if (type.includes('int') || type.includes('integer') || type.includes('number'))
      return faker.number.int({ min: 1, max: 1000 });
    if (type.includes('bool')) return faker.datatype.boolean();
    if (type.includes('decimal') || type.includes('float') || type.includes('double'))
      return parseFloat(faker.finance.amount({ min: 1, max: 10000, dec: 2 }));
    if (type.includes('text')) return faker.lorem.paragraph();
    return faker.lorem.word();
  }

  _generateEdgeCases(schema, domain) {
    const isInsurance = domain === 'insurance' || domain === 'auto_insurance';
    const cols = schema?.tables?.[0]?.columns?.map((c) => c.name) || ['name', 'email'];

    const common = [
      { id: 'EC-GEN-001', scenario: 'unicode_characters',        severity: 'medium',
        data: { firstName: 'José', lastName: 'García', city: 'Ñoño' },
        expectedBehavior: 'Unicode names accepted, stored correctly' },
      { id: 'EC-GEN-002', scenario: 'special_characters_name',   severity: 'medium',
        data: { firstName: "O'Brien", lastName: 'St. John-Smyth' },
        expectedBehavior: "Apostrophes and hyphens accepted in name fields" },
      { id: 'EC-GEN-003', scenario: 'leading_trailing_spaces',   severity: 'low',
        data: { firstName: '  John  ', lastName: '  Doe  ' },
        expectedBehavior: 'Trimmed before save' },
      { id: 'EC-GEN-004', scenario: 'max_length_name_255_chars', severity: 'medium',
        data: { firstName: 'A'.repeat(127), lastName: 'B'.repeat(128) },
        expectedBehavior: 'Accepted up to field max length' },
      { id: 'EC-GEN-005', scenario: 'whitespace_only_field',     severity: 'high',
        data: { firstName: '   ', lastName: '   ' },
        expectedBehavior: 'Rejected – treated as blank required field' },
    ];

    if (!isInsurance) return common;

    return [
      ...common,
      // ── Insurance-specific edge cases ──
      { id: 'EC-001', scenario: 'special_chars_in_name',   severity: 'medium',
        screen: 'Driver Information',
        data: { firstName: "O'Brien", lastName: 'St. John-Smyth' },
        expectedBehavior: 'Accepted – apostrophes and hyphens are valid in names' },
      { id: 'EC-002', scenario: 'unicode_name',             severity: 'medium',
        screen: 'Driver Information',
        data: { firstName: 'José', lastName: 'García', licenseState: 'TX' },
        expectedBehavior: 'Unicode characters accepted and stored correctly' },
      { id: 'EC-003', scenario: 'max_length_name_255',      severity: 'medium',
        screen: 'Driver Information',
        data: { firstName: 'A'.repeat(128), lastName: 'B'.repeat(127) },
        expectedBehavior: 'Accepted at 255-char boundary' },
      { id: 'EC-004', scenario: 'high_mileage_vehicle',     severity: 'medium',
        screen: 'Vehicle Information',
        data: { annualMileage: 150000 },
        expectedBehavior: 'Accepted – high mileage triggers rating surcharge' },
      { id: 'EC-005', scenario: 'luxury_vehicle',           severity: 'medium',
        screen: 'Vehicle Information',
        data: { vehicleMake: 'Mercedes', vehicleModel: 'S-Class', statedValue: 250000 },
        expectedBehavior: 'Accepted – premium calculated for high-value vehicle' },
      { id: 'EC-006', scenario: 'minimum_deductible',       severity: 'medium',
        screen: 'Coverage Selection',
        data: { collisionDeductible: 250, comprehensiveDeductible: 250 },
        expectedBehavior: 'Accepted – minimum deductible of $250' },
      { id: 'EC-007', scenario: 'maximum_deductible',       severity: 'medium',
        screen: 'Coverage Selection',
        data: { collisionDeductible: 5000, comprehensiveDeductible: 5000 },
        expectedBehavior: 'Accepted – maximum deductible of $5000' },
      { id: 'EC-008', scenario: 'all_optional_riders_selected', severity: 'low',
        screen: 'Coverage Selection',
        data: { rentalReimbursement: true, roadsideAssistance: true, medicalPaymentsLimit: 10000, uninsuredMotoristCoverage: true },
        expectedBehavior: 'All optional coverages accepted, premium reflects all additions' },
      { id: 'EC-009', scenario: 'sr22_driver',               severity: 'high',
        screen: 'Driver Information',
        data: { sr22Required: true, licenseState: 'TX', violationHistory: '1 Major' },
        expectedBehavior: 'SR-22 flag triggers mandatory filing fee and surcharge' },
      { id: 'EC-010', scenario: 'future_effective_date',    severity: 'medium',
        screen: 'Quote Summary',
        data: { effectiveDate: new Date(Date.now() + 60*24*60*60*1000).toISOString().split('T')[0] },
        expectedBehavior: 'Accepted – max 60 days in the future' },
      // Browser & responsive (UI-specific)
      { id: 'EC-UI-001', scenario: 'browser_chrome',        severity: 'medium', type: 'browser_compatibility',
        data: { browser: 'Chrome', version: 'latest' }, expectedBehavior: 'All screens render correctly' },
      { id: 'EC-UI-002', scenario: 'browser_edge',          severity: 'medium', type: 'browser_compatibility',
        data: { browser: 'Edge', version: 'latest' }, expectedBehavior: 'All screens render correctly' },
      { id: 'EC-UI-003', scenario: 'browser_firefox',       severity: 'medium', type: 'browser_compatibility',
        data: { browser: 'Firefox', version: 'latest' }, expectedBehavior: 'All screens render correctly' },
      { id: 'EC-UI-004', scenario: 'browser_safari',        severity: 'medium', type: 'browser_compatibility',
        data: { browser: 'Safari', version: 'latest' }, expectedBehavior: 'All screens render correctly' },
      { id: 'EC-UI-005', scenario: 'responsive_desktop',    severity: 'medium', type: 'responsive_design',
        data: { viewport: '1920x1080' }, expectedBehavior: 'Full layout, all 4 screens visible' },
      { id: 'EC-UI-006', scenario: 'responsive_tablet',     severity: 'medium', type: 'responsive_design',
        data: { viewport: '768x1024' }, expectedBehavior: 'Stacked layout, no horizontal scroll' },
      { id: 'EC-UI-007', scenario: 'responsive_mobile',     severity: 'medium', type: 'responsive_design',
        data: { viewport: '390x844' }, expectedBehavior: 'Single column, all fields accessible' },
    ];
  }

  _generateNegativeData(schema, domain) {
    const isInsurance = domain === 'insurance' || domain === 'auto_insurance';

    const common = [
      { id: 'NS-GEN-001', scenario: 'sql_injection',   severity: 'critical',
        data: { firstName: "'; DROP TABLE drivers;--" }, expectedBehavior: 'Input rejected / sanitized' },
      { id: 'NS-GEN-002', scenario: 'xss_attack',      severity: 'critical',
        data: { firstName: '<script>alert("XSS")</script>' }, expectedBehavior: 'Input escaped, no script execution' },
      { id: 'NS-GEN-003', scenario: 'invalid_email',   severity: 'medium',
        data: { email: 'not-an-email' }, expectedBehavior: 'Email validation error shown' },
    ];

    if (!isInsurance) return common;

    return [
      ...common,
      // ── Story NS-001 to NS-006 ──────────────────────────────────────────
      { id: 'NS-001', scenario: 'missing_first_name',             severity: 'high',
        screen: 'Driver Information',   type: 'mandatory_field',
        data: { firstName: '' },
        expectedError: 'First Name Required',
        validationTrigger: 'On form submit' },
      { id: 'NS-002', scenario: 'missing_driver_license',         severity: 'high',
        screen: 'Driver Information',   type: 'mandatory_field',
        data: { driverLicenseNumber: '' },
        expectedError: 'Driver License Required',
        validationTrigger: 'On form submit' },
      { id: 'NS-003', scenario: 'invalid_vin_format',             severity: 'high',
        screen: 'Vehicle Information',  type: 'format_validation',
        data: { vin: '123' },
        expectedError: 'Invalid VIN Format',
        validationTrigger: 'On field blur / submit',
        rule: 'VIN must be exactly 17 characters, no I/O/Q' },
      { id: 'NS-004', scenario: 'driver_under_minimum_age',       severity: 'high',
        screen: 'Driver Information',   type: 'business_rule',
        data: { dateOfBirth: '2012-01-01' },
        expectedError: 'Driver Not Eligible',
        validationTrigger: 'On field blur',
        rule: 'Driver must be at least 16 years old' },
      { id: 'NS-005', scenario: 'vehicle_year_in_future',         severity: 'high',
        screen: 'Vehicle Information',  type: 'business_rule',
        data: { vehicleYear: 2035 },
        expectedError: 'Invalid Vehicle Year',
        validationTrigger: 'On field blur',
        rule: 'Vehicle year cannot exceed current year + 1' },
      { id: 'NS-006', scenario: 'invalid_license_state',          severity: 'medium',
        screen: 'Driver Information',   type: 'format_validation',
        data: { licenseState: 'XYZ' },
        expectedError: 'Invalid State',
        validationTrigger: 'On field blur',
        rule: 'Must be a valid 2-letter US state code' },
      // ── Additional negative scenarios ─────────────────────────────────
      { id: 'NS-007', scenario: 'missing_vehicle_make',           severity: 'high',
        screen: 'Vehicle Information',  type: 'mandatory_field',
        data: { vehicleMake: '' },
        expectedError: 'Vehicle Make Required' },
      { id: 'NS-008', scenario: 'missing_coverage_type',          severity: 'high',
        screen: 'Coverage Selection',   type: 'mandatory_field',
        data: { coverageType: '' },
        expectedError: 'Coverage Type Required' },
      { id: 'NS-009', scenario: 'negative_annual_mileage',        severity: 'medium',
        screen: 'Vehicle Information',  type: 'range_validation',
        data: { annualMileage: -1 },
        expectedError: 'Annual Mileage must be a positive number' },
      { id: 'NS-010', scenario: 'invalid_zip_code',               severity: 'medium',
        screen: 'Vehicle Information',  type: 'format_validation',
        data: { garageZipCode: '0000' },
        expectedError: 'Invalid ZIP Code' },
      { id: 'NS-011', scenario: 'vin_with_invalid_chars',         severity: 'medium',
        screen: 'Vehicle Information',  type: 'format_validation',
        data: { vin: '1HGCM82633A12345I' },
        expectedError: 'Invalid VIN Format',
        rule: 'VIN cannot contain I, O, or Q' },
      { id: 'NS-012', scenario: 'vin_too_long',                   severity: 'medium',
        screen: 'Vehicle Information',  type: 'format_validation',
        data: { vin: '1HGCM82633A1234567890' },
        expectedError: 'Invalid VIN Format' },
      { id: 'NS-013', scenario: 'zero_deductible_full_coverage',  severity: 'medium',
        screen: 'Coverage Selection',   type: 'business_rule',
        data: { coverageType: 'Full Coverage', collisionDeductible: 0 },
        expectedError: 'Deductible must be at least $250' },
      { id: 'NS-014', scenario: 'collision_without_comprehensive', severity: 'low',
        screen: 'Coverage Selection',   type: 'business_rule',
        data: { collisionDeductible: 500, comprehensiveDeductible: null },
        expectedError: 'Comprehensive deductible required when Collision selected' },
      { id: 'NS-015', scenario: 'session_timeout',                severity: 'medium',
        type: 'session_management',
        gherkin: 'Given user enters driver details\nWhen session expires after 15 minutes\nThen entered information should be handled as per application design',
        expectedBehavior: 'Session warning shown at 14 min, data preserved or user redirected to login' },
      { id: 'NS-016', scenario: 'inline_validation_email',        severity: 'medium',
        type: 'inline_validation',
        gherkin: 'Given email field contains invalid value\nWhen user leaves the field (blur event)\nThen validation message appears immediately without form submit',
        data: { email: 'notanemail' }, expectedError: 'Invalid email format' },
    ];
  }

  _generateBoundaryValues(schema, domain) {
    const isInsurance = domain === 'insurance' || domain === 'auto_insurance';

    const common = [
      { field: 'string_fields',  minBoundary: '',          maxBoundary: 'A'.repeat(255), description: '0 and 255 char strings' },
      { field: 'integer_fields', minBoundary: -2147483648, maxBoundary: 2147483647,      description: 'int32 boundaries' },
      { field: 'decimal_fields', minBoundary: 0.01,        maxBoundary: 99999999.99,     description: 'decimal boundaries' },
      { field: 'date_fields',    minBoundary: '1900-01-01',maxBoundary: '2099-12-31',    description: 'date range boundaries' },
    ];

    if (!isInsurance) return common;

    const today     = new Date().toISOString().split('T')[0];
    const age15     = new Date(); age15.setFullYear(age15.getFullYear() - 15);
    const age16     = new Date(); age16.setFullYear(age16.getFullYear() - 16);
    const age17     = new Date(); age17.setFullYear(age17.getFullYear() - 17);
    const nextYr    = new Date().getFullYear() + 1;
    const currentYr = new Date().getFullYear();

    return [
      // ── Driver Age ─────────────────────────────────────────────────────────
      { id: 'BV-001', field: 'dateOfBirth', screen: 'Driver Information', category: 'driver_age',
        description: 'Age 15 – just below minimum',
        data: { dateOfBirth: age15.toISOString().split('T')[0] },
        expectedBehavior: 'REJECT – Driver Not Eligible (must be 16+)' },
      { id: 'BV-002', field: 'dateOfBirth', screen: 'Driver Information', category: 'driver_age',
        description: 'Age 16 – at minimum boundary',
        data: { dateOfBirth: age16.toISOString().split('T')[0] },
        expectedBehavior: 'ACCEPT – minimum eligible age' },
      { id: 'BV-003', field: 'dateOfBirth', screen: 'Driver Information', category: 'driver_age',
        description: 'Age 17 – one year above minimum',
        data: { dateOfBirth: age17.toISOString().split('T')[0] },
        expectedBehavior: 'ACCEPT' },
      // ── Deductible ─────────────────────────────────────────────────────────
      { id: 'BV-004', field: 'collisionDeductible', screen: 'Coverage Selection', category: 'deductible',
        description: 'Deductible = $0',
        data: { collisionDeductible: 0 },
        expectedBehavior: 'REJECT – minimum deductible is $250' },
      { id: 'BV-005', field: 'collisionDeductible', screen: 'Coverage Selection', category: 'deductible',
        description: 'Deductible = $250 (minimum)',
        data: { collisionDeductible: 250 },
        expectedBehavior: 'ACCEPT' },
      { id: 'BV-006', field: 'collisionDeductible', screen: 'Coverage Selection', category: 'deductible',
        description: 'Deductible = $5,000 (maximum)',
        data: { collisionDeductible: 5000 },
        expectedBehavior: 'ACCEPT' },
      { id: 'BV-007', field: 'collisionDeductible', screen: 'Coverage Selection', category: 'deductible',
        description: 'Deductible = $10,000 (above maximum)',
        data: { collisionDeductible: 10000 },
        expectedBehavior: 'REJECT – maximum deductible is $5,000' },
      // ── Premium ────────────────────────────────────────────────────────────
      { id: 'BV-008', field: 'premium', screen: 'Quote Summary', category: 'premium',
        description: 'Premium = $0',
        data: { premium: 0 },
        expectedBehavior: 'REJECT – premium must be > 0' },
      { id: 'BV-009', field: 'premium', screen: 'Quote Summary', category: 'premium',
        description: 'Premium = $0.01 (minimum valid)',
        data: { premium: 0.01 },
        expectedBehavior: 'ACCEPT – system-calculated, not user input' },
      { id: 'BV-010', field: 'premium', screen: 'Quote Summary', category: 'premium',
        description: 'Premium = $99,999.99 (maximum display)',
        data: { premium: 99999.99 },
        expectedBehavior: 'ACCEPT – high-value vehicle / high-risk driver' },
      // ── Vehicle Year ───────────────────────────────────────────────────────
      { id: 'BV-011', field: 'vehicleYear', screen: 'Vehicle Information', category: 'vehicle_year',
        description: `Vehicle year = ${currentYr} (current year)`,
        data: { vehicleYear: currentYr },
        expectedBehavior: 'ACCEPT' },
      { id: 'BV-012', field: 'vehicleYear', screen: 'Vehicle Information', category: 'vehicle_year',
        description: `Vehicle year = ${nextYr} (next year model)`,
        data: { vehicleYear: nextYr },
        expectedBehavior: 'ACCEPT – next model year allowed' },
      { id: 'BV-013', field: 'vehicleYear', screen: 'Vehicle Information', category: 'vehicle_year',
        description: `Vehicle year = ${nextYr + 1} (two years future)`,
        data: { vehicleYear: nextYr + 1 },
        expectedBehavior: 'REJECT – Invalid Vehicle Year' },
      { id: 'BV-014', field: 'vehicleYear', screen: 'Vehicle Information', category: 'vehicle_year',
        description: 'Vehicle year = 1980 (below minimum)',
        data: { vehicleYear: 1980 },
        expectedBehavior: 'REJECT – minimum vehicle year is 1981' },
      // ── Annual Mileage ─────────────────────────────────────────────────────
      { id: 'BV-015', field: 'annualMileage', screen: 'Vehicle Information', category: 'mileage',
        description: 'Annual mileage = 0',
        data: { annualMileage: 0 },
        expectedBehavior: 'REJECT – must be at least 1 mile/year' },
      { id: 'BV-016', field: 'annualMileage', screen: 'Vehicle Information', category: 'mileage',
        description: 'Annual mileage = 1 (minimum)',
        data: { annualMileage: 1 },
        expectedBehavior: 'ACCEPT' },
      { id: 'BV-017', field: 'annualMileage', screen: 'Vehicle Information', category: 'mileage',
        description: 'Annual mileage = 200,000 (maximum allowed)',
        data: { annualMileage: 200000 },
        expectedBehavior: 'ACCEPT – high mileage rating factor applied' },
    ];
  }
}

module.exports = Agent2_UIDataGenerator;
