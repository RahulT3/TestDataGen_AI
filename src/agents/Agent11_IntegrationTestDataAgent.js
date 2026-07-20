'use strict';

const { faker } = require('@faker-js/faker');
const logger = require('../utils/logger');

/**
 * Agent 11 – Integration Test Data Agent
 *
 * Responsibility: Generate end-to-end test data that simulates complete
 * business workflows spanning multiple systems, services, and layers.
 *
 * Unlike the UI/API/DB agents which operate on individual layers,
 * this agent produces coordinated datasets that test the full integration
 * path: UI → API → Business Logic → Database → External Services.
 *
 * Outputs:
 *   - workflows[]          : end-to-end scenario chains
 *   - systemInteractions[] : service-to-service data contracts
 *   - mockServiceResponses{}: stubs for external systems
 *   - rollbackScenarios[]  : partial-failure / compensation data
 *   - endToEndRecords[]    : correlated records across all layers
 */
class Agent11_IntegrationTestDataAgent {
  constructor(llmProvider) {
    this.llm = llmProvider;
    this.name = 'Agent11_IntegrationTestDataAgent';
  }

  /**
   * @param {object} input
   * @param {object}  input.normalizedSchema
   * @param {object}  [input.requirementAnalysis]  - from Agent 6
   * @param {object}  [input.businessRules]        - from Agent 7
   * @param {number}  input.recordCount
   * @param {string}  input.domain
   * @returns {Promise<object>}
   */
  async generate(input) {
    const startTime = Date.now();
    logger.info(`[${this.name}] Generating integration test data`);

    const {
      normalizedSchema = {},
      requirementAnalysis = {},
      businessRules = {},
      recordCount = 5,
      domain = 'generic',
    } = input;

    try {
      const workflows = this._buildWorkflows(domain, recordCount, normalizedSchema, requirementAnalysis);
      const systemInteractions = this._buildSystemInteractions(domain, normalizedSchema);
      const mockServiceResponses = this._buildMockServiceResponses(domain);
      const rollbackScenarios = this._buildRollbackScenarios(domain, normalizedSchema);
      const endToEndRecords = this._buildEndToEndRecords(domain, recordCount, normalizedSchema);
      const messageQueueData = this._buildMessageQueueData(domain, recordCount);
      const eventSourcingData = this._buildEventSourcingData(domain, recordCount);

      const result = {
        testType: 'integration',
        domain,
        recordCount,
        workflows,
        systemInteractions,
        mockServiceResponses,
        rollbackScenarios,
        endToEndRecords,
        messageQueueData,
        eventSourcingData,
        _agentMeta: { agent: this.name, durationMs: Date.now() - startTime },
      };

      logger.info(`[${this.name}] Generated ${workflows.length} workflows, ${endToEndRecords.length} E2E records`);
      return result;
    } catch (err) {
      logger.error(`[${this.name}] Error: ${err.message}`);
      throw err;
    }
  }

  // ──────────────────────────────────────────────────────────────────────────

  _buildWorkflows(domain, count, schema, requirementAnalysis) {
    const domainWorkflows = {
      banking: [
        {
          workflowId: 'WF_BNK_001',
          name: 'Customer Onboarding → Account Opening → Initial Deposit',
          description: 'Full KYC verification, account creation, and first deposit flow',
          steps: [
            { step: 1, service: 'Identity Service', action: 'KYC_VERIFY', endpoint: 'POST /identity/verify', payload: { nationalId: faker.string.alphanumeric(10).toUpperCase(), fullName: faker.person.fullName(), dateOfBirth: faker.date.birthdate({ min: 18, max: 70, mode: 'age' }).toISOString().split('T')[0] }, expectedStatus: 200, output: { verified: true, kycReference: faker.string.uuid() } },
            { step: 2, service: 'Customer Service', action: 'CREATE_CUSTOMER', endpoint: 'POST /customers', payload: { firstName: faker.person.firstName(), lastName: faker.person.lastName(), email: faker.internet.email(), phone: faker.phone.number() }, expectedStatus: 201, output: { customerId: faker.string.uuid() } },
            { step: 3, service: 'Account Service', action: 'OPEN_ACCOUNT', endpoint: 'POST /accounts', payload: { accountType: 'SAVINGS', currency: 'USD', customerId: '{{step2.customerId}}' }, expectedStatus: 201, output: { accountNumber: faker.finance.accountNumber() } },
            { step: 4, service: 'Transaction Service', action: 'INITIAL_DEPOSIT', endpoint: 'POST /transactions', payload: { accountNumber: '{{step3.accountNumber}}', amount: 1000.00, type: 'CREDIT', description: 'Initial deposit' }, expectedStatus: 201, output: { transactionId: faker.string.uuid(), newBalance: 1000.00 } },
            { step: 5, service: 'Notification Service', action: 'SEND_WELCOME_EMAIL', endpoint: 'POST /notifications/email', payload: { to: '{{step2.email}}', templateId: 'WELCOME_BANKING', data: { accountNumber: '{{step3.accountNumber}}' } }, expectedStatus: 202, output: { messageId: faker.string.uuid() } },
          ],
          rollbackSteps: [
            { trigger: 'step3_failure', compensate: 'DELETE /customers/{{step2.customerId}}' },
            { trigger: 'step4_failure', compensate: 'POST /accounts/{{step3.accountNumber}}/close' },
          ],
        },
        {
          workflowId: 'WF_BNK_002',
          name: 'Fund Transfer → Fraud Check → Settlement',
          description: 'Initiate transfer, pass fraud screening, settle to beneficiary',
          steps: [
            { step: 1, service: 'Transfer Service', action: 'INITIATE_TRANSFER', endpoint: 'POST /transfers', payload: { fromAccount: faker.finance.accountNumber(), toAccount: faker.finance.accountNumber(), amount: parseFloat(faker.finance.amount({ min: 100, max: 50000, dec: 2 })), currency: 'USD', purpose: 'PERSONAL' }, expectedStatus: 202, output: { transferId: faker.string.uuid(), status: 'PENDING' } },
            { step: 2, service: 'Fraud Service', action: 'FRAUD_SCREEN', endpoint: 'POST /fraud/screen', payload: { transferId: '{{step1.transferId}}', amount: '{{step1.amount}}', fromAccount: '{{step1.fromAccount}}' }, expectedStatus: 200, output: { riskScore: 15, decision: 'APPROVE' } },
            { step: 3, service: 'Settlement Service', action: 'SETTLE', endpoint: 'POST /settlements', payload: { transferId: '{{step1.transferId}}' }, expectedStatus: 200, output: { settlementId: faker.string.uuid(), settledAt: new Date().toISOString() } },
          ],
          rollbackSteps: [
            { trigger: 'fraud_detected', compensate: 'POST /transfers/{{step1.transferId}}/reverse' },
          ],
        },
      ],
      healthcare: [
        {
          workflowId: 'WF_HLT_001',
          name: 'Patient Registration → Appointment → Prescription',
          description: 'Register patient, book appointment, doctor creates prescription',
          steps: [
            { step: 1, service: 'Patient Service', action: 'REGISTER_PATIENT', endpoint: 'POST /patients', payload: { firstName: faker.person.firstName(), lastName: faker.person.lastName(), dateOfBirth: faker.date.birthdate({ min: 0, max: 90, mode: 'age' }).toISOString().split('T')[0], gender: faker.helpers.arrayElement(['M', 'F', 'X']), insuranceId: `INS${faker.string.numeric(8)}` }, expectedStatus: 201, output: { patientId: faker.string.uuid() } },
            { step: 2, service: 'Scheduling Service', action: 'BOOK_APPOINTMENT', endpoint: 'POST /appointments', payload: { patientId: '{{step1.patientId}}', doctorId: faker.string.uuid(), scheduledDate: faker.date.future({ years: 0.1 }).toISOString(), reason: 'Routine checkup' }, expectedStatus: 201, output: { appointmentId: faker.string.uuid() } },
            { step: 3, service: 'Clinical Service', action: 'COMPLETE_APPOINTMENT', endpoint: 'PUT /appointments/{{step2.appointmentId}}/complete', payload: { diagnosis: 'Routine health check', notes: 'Patient in good health', followUpRequired: false }, expectedStatus: 200, output: { status: 'COMPLETED' } },
            { step: 4, service: 'Pharmacy Service', action: 'ISSUE_PRESCRIPTION', endpoint: 'POST /prescriptions', payload: { patientId: '{{step1.patientId}}', appointmentId: '{{step2.appointmentId}}', medications: [{ name: 'Vitamin D', dosage: '1000 IU', frequency: 'daily', days: 30 }] }, expectedStatus: 201, output: { prescriptionId: faker.string.uuid() } },
            { step: 5, service: 'Billing Service', action: 'GENERATE_INVOICE', endpoint: 'POST /invoices', payload: { patientId: '{{step1.patientId}}', appointmentId: '{{step2.appointmentId}}', insuranceId: '{{step1.insuranceId}}' }, expectedStatus: 201, output: { invoiceId: faker.string.uuid(), amount: parseFloat(faker.finance.amount({ min: 50, max: 500 })) } },
          ],
          rollbackSteps: [
            { trigger: 'step3_failure', compensate: 'PUT /appointments/{{step2.appointmentId}}/cancel' },
          ],
        },
      ],
      ecommerce: [
        {
          workflowId: 'WF_ECM_001',
          name: 'Browse → Add to Cart → Checkout → Payment → Fulfillment',
          description: 'Complete e-commerce purchase journey',
          steps: [
            { step: 1, service: 'Catalogue Service', action: 'SEARCH_PRODUCT', endpoint: 'GET /products?q=laptop&limit=10', payload: null, expectedStatus: 200, output: { products: [{ productId: faker.string.uuid(), name: 'Laptop Pro', price: 1299.99, stock: 50 }] } },
            { step: 2, service: 'Cart Service', action: 'ADD_TO_CART', endpoint: 'POST /cart/items', payload: { customerId: faker.string.uuid(), productId: '{{step1.products[0].productId}}', quantity: 1 }, expectedStatus: 200, output: { cartId: faker.string.uuid(), totalAmount: 1299.99 } },
            { step: 3, service: 'Order Service', action: 'PLACE_ORDER', endpoint: 'POST /orders', payload: { cartId: '{{step2.cartId}}', shippingAddress: faker.location.streetAddress(), paymentMethod: 'CREDIT_CARD' }, expectedStatus: 201, output: { orderId: faker.string.uuid(), status: 'PENDING_PAYMENT' } },
            { step: 4, service: 'Payment Service', action: 'PROCESS_PAYMENT', endpoint: 'POST /payments', payload: { orderId: '{{step3.orderId}}', amount: 1299.99, cardToken: `TOK_${faker.string.alphanumeric(16)}` }, expectedStatus: 200, output: { paymentId: faker.string.uuid(), status: 'SUCCESS' } },
            { step: 5, service: 'Inventory Service', action: 'RESERVE_STOCK', endpoint: 'POST /inventory/reserve', payload: { productId: '{{step1.products[0].productId}}', quantity: 1, orderId: '{{step3.orderId}}' }, expectedStatus: 200, output: { reservationId: faker.string.uuid() } },
            { step: 6, service: 'Fulfillment Service', action: 'CREATE_SHIPMENT', endpoint: 'POST /shipments', payload: { orderId: '{{step3.orderId}}', shippingAddress: '{{step3.shippingAddress}}' }, expectedStatus: 201, output: { shipmentId: faker.string.uuid(), trackingNumber: faker.string.alphanumeric(12).toUpperCase() } },
          ],
          rollbackSteps: [
            { trigger: 'payment_failed', compensate: 'PUT /orders/{{step3.orderId}}/cancel' },
            { trigger: 'stock_unavailable', compensate: 'POST /payments/{{step4.paymentId}}/refund' },
          ],
        },
      ],
    };

    const templates = domainWorkflows[domain] || [{
      workflowId: 'WF_GEN_001',
      name: 'Generic CRUD Workflow',
      description: 'Create → Read → Update → Delete entity lifecycle',
      steps: [
        { step: 1, service: 'API Service', action: 'CREATE', endpoint: 'POST /api/v1/entities', payload: { name: faker.lorem.word(), description: faker.lorem.sentence() }, expectedStatus: 201, output: { id: faker.string.uuid() } },
        { step: 2, service: 'API Service', action: 'READ', endpoint: 'GET /api/v1/entities/{{step1.id}}', payload: null, expectedStatus: 200, output: { id: '{{step1.id}}', name: '{{step1.name}}' } },
        { step: 3, service: 'API Service', action: 'UPDATE', endpoint: 'PUT /api/v1/entities/{{step1.id}}', payload: { name: faker.lorem.word(), description: faker.lorem.sentence() }, expectedStatus: 200, output: { updated: true } },
        { step: 4, service: 'API Service', action: 'DELETE', endpoint: 'DELETE /api/v1/entities/{{step1.id}}', payload: null, expectedStatus: 204, output: null },
      ],
      rollbackSteps: [],
    }];

    return templates;
  }

  _buildSystemInteractions(domain, schema) {
    const tables = schema?.tables || [];
    const services = this._inferServices(domain, tables);
    const interactions = [];

    for (let i = 0; i < services.length - 1; i++) {
      interactions.push({
        interactionId: `INT_${String(i + 1).padStart(3, '0')}`,
        from: services[i],
        to: services[i + 1],
        protocol: faker.helpers.arrayElement(['REST', 'gRPC', 'Kafka', 'REST']),
        dataContract: {
          requestSchema: { type: 'object', properties: { id: { type: 'string' }, data: { type: 'object' } } },
          responseSchema: { type: 'object', properties: { success: { type: 'boolean' }, result: { type: 'object' } } },
        },
        testData: {
          happyPath: { request: { id: faker.string.uuid(), data: {} }, expectedResponse: { success: true } },
          errorPath: { request: { id: 'invalid-id', data: null }, expectedResponse: { success: false, error: 'Not found' } },
        },
      });
    }
    return interactions;
  }

  _inferServices(domain, tables) {
    const domainServices = {
      banking: ['API Gateway', 'Identity Service', 'Customer Service', 'Account Service', 'Transaction Service', 'Fraud Service', 'Notification Service'],
      healthcare: ['API Gateway', 'Patient Service', 'Scheduling Service', 'Clinical Service', 'Pharmacy Service', 'Billing Service', 'Notification Service'],
      ecommerce: ['API Gateway', 'Catalogue Service', 'Cart Service', 'Order Service', 'Payment Service', 'Inventory Service', 'Fulfillment Service', 'Notification Service'],
    };
    return domainServices[domain] || ['API Gateway', 'Business Service', 'Data Service', 'Notification Service'];
  }

  _buildMockServiceResponses(domain) {
    const mocks = {};
    const services = this._inferServices(domain, []);
    for (const service of services) {
      mocks[service] = {
        successResponse: { status: 200, body: { success: true, data: { id: faker.string.uuid(), timestamp: new Date().toISOString() } } },
        notFoundResponse: { status: 404, body: { success: false, error: 'Resource not found', code: 'NOT_FOUND' } },
        serverErrorResponse: { status: 500, body: { success: false, error: 'Internal server error', code: 'INTERNAL_ERROR' } },
        timeoutSimulation: { delayMs: 5000, status: 408, body: { success: false, error: 'Request timeout' } },
        rateLimitResponse: { status: 429, body: { success: false, error: 'Rate limit exceeded', retryAfter: 60 } },
      };
    }
    return mocks;
  }

  _buildRollbackScenarios(domain, schema) {
    return [
      { scenarioId: 'RB_001', name: 'Partial workflow failure at step 3', trigger: 'Service B returns 500 during step 3', compensatingActions: ['Undo step 2 write', 'Release step 1 locks', 'Send failure notification'], testData: { failAt: 3, errorCode: 'SERVICE_UNAVAILABLE' }, expectedFinalState: 'All data rolled back, no orphan records' },
      { scenarioId: 'RB_002', name: 'Payment service timeout during checkout', trigger: 'Payment service takes > 30s', compensatingActions: ['Cancel pending order', 'Release inventory reservation', 'Notify customer'], testData: { failAt: 4, errorCode: 'TIMEOUT' }, expectedFinalState: 'Order cancelled, stock restored, customer notified' },
      { scenarioId: 'RB_003', name: 'Database constraint violation mid-transaction', trigger: 'FK constraint fails on step 2', compensatingActions: ['Rollback entire DB transaction', 'Return 409 to caller'], testData: { failAt: 2, errorCode: 'CONSTRAINT_VIOLATION' }, expectedFinalState: 'No records persisted, 409 returned' },
      { scenarioId: 'RB_004', name: 'Network partition between services', trigger: 'Inter-service network unreachable', compensatingActions: ['Queue message for retry', 'Implement idempotency key', 'Dead-letter queue after 3 attempts'], testData: { failAt: 'network', errorCode: 'NETWORK_ERROR' }, expectedFinalState: 'Message queued, retried, or dead-lettered' },
    ];
  }

  _buildEndToEndRecords(domain, count, schema) {
    faker.seed(Date.now());
    const records = Array.from({ length: count }, (_, i) => {
      const baseId = faker.string.uuid();
      const correlationId = faker.string.uuid();
      const timestamp = faker.date.recent({ days: 7 }).toISOString();
      return {
        correlationId,
        runSequence: i + 1,
        layer: {
          ui: { sessionId: faker.string.uuid(), userId: faker.string.uuid(), userAction: faker.helpers.arrayElement(['form_submit', 'button_click', 'page_load']), inputData: { field1: faker.lorem.word(), field2: faker.number.int({ min: 1, max: 100 }) } },
          api: { requestId: faker.string.uuid(), method: 'POST', endpoint: '/api/v1/entities', headers: { 'X-Correlation-ID': correlationId, Authorization: `Bearer ${faker.string.alphanumeric(32)}` }, payload: { id: baseId, name: faker.commerce.productName(), value: parseFloat(faker.finance.amount()) } },
          business: { processId: faker.string.uuid(), rulesApplied: ['BR_001', 'BR_003'], transformations: ['normalize_email', 'validate_range'], outcome: 'PASS' },
          database: { table: schema?.tables?.[0]?.name || 'entities', operation: 'INSERT', id: baseId, rowsAffected: 1, executionMs: faker.number.int({ min: 1, max: 50 }) },
          audit: { eventType: 'RECORD_CREATED', entityId: baseId, userId: faker.string.uuid(), timestamp, ipAddress: faker.internet.ip(), success: true },
        },
      };
    });
    return records;
  }

  _buildMessageQueueData(domain, count) {
    const topics = {
      banking: ['customer.created', 'account.opened', 'transaction.completed', 'fraud.detected'],
      healthcare: ['patient.registered', 'appointment.scheduled', 'prescription.issued', 'claim.submitted'],
      ecommerce: ['order.created', 'payment.processed', 'shipment.dispatched', 'review.submitted'],
      generic: ['entity.created', 'entity.updated', 'entity.deleted', 'event.triggered'],
    };

    const domainTopics = topics[domain] || topics.generic;
    return Array.from({ length: count }, (_, i) => ({
      messageId: faker.string.uuid(),
      topic: domainTopics[i % domainTopics.length],
      partition: faker.number.int({ min: 0, max: 5 }),
      offset: faker.number.int({ min: 1000, max: 99999 }),
      timestamp: faker.date.recent({ days: 1 }).toISOString(),
      key: faker.string.uuid(),
      payload: { eventId: faker.string.uuid(), entityId: faker.string.uuid(), eventType: domainTopics[i % domainTopics.length].toUpperCase().replace('.', '_'), data: {}, metadata: { source: `${domain}-service`, version: '1.0' } },
      headers: { 'content-type': 'application/json', 'correlation-id': faker.string.uuid() },
    }));
  }

  _buildEventSourcingData(domain, count) {
    const eventTypes = {
      banking: ['CustomerCreated', 'AccountOpened', 'MoneyDeposited', 'MoneyWithdrawn', 'TransferInitiated', 'TransferCompleted'],
      healthcare: ['PatientRegistered', 'AppointmentBooked', 'DiagnosisRecorded', 'PrescriptionIssued', 'ClaimSubmitted'],
      ecommerce: ['ProductAdded', 'CartUpdated', 'OrderPlaced', 'PaymentProcessed', 'ShipmentCreated'],
      generic: ['EntityCreated', 'EntityUpdated', 'EntityDeleted', 'StatusChanged'],
    };

    const domainEvents = eventTypes[domain] || eventTypes.generic;
    return Array.from({ length: count }, (_, i) => ({
      eventId: faker.string.uuid(),
      aggregateId: faker.string.uuid(),
      aggregateType: domain.charAt(0).toUpperCase() + domain.slice(1),
      eventType: domainEvents[i % domainEvents.length],
      version: i + 1,
      timestamp: new Date(Date.now() - (count - i) * 60000).toISOString(),
      payload: { before: { status: 'PENDING' }, after: { status: 'ACTIVE' }, changedBy: faker.string.uuid() },
      metadata: { correlationId: faker.string.uuid(), causationId: faker.string.uuid(), source: `${domain}-service` },
    }));
  }
}

module.exports = Agent11_IntegrationTestDataAgent;
