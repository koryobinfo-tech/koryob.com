class SmartPayNotConfiguredError extends Error {
    constructor() {
        super('SmartPay integration requires the provider API contract before it can be enabled.');
        this.name = 'SmartPayNotConfiguredError';
        this.code = 'PAYMENT_PROVIDER_NOT_CONFIGURED';
    }
}

function createSmartPayProvider(environment) {
    if (!['sandbox', 'production'].includes(environment)) {
        throw new Error('PAYMENT_ENV must be either "sandbox" or "production".');
    }

    return Object.freeze({
        name: 'smartpay',
        environment,
        configured: false,
        async createInvoice() {
            throw new SmartPayNotConfiguredError();
        },
        async getInvoiceStatus() {
            throw new SmartPayNotConfiguredError();
        }
    });
}

module.exports = { createSmartPayProvider, SmartPayNotConfiguredError };
