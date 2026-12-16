import { type CheckoutService } from '@bigcommerce/checkout-sdk';
import { act, renderHook } from '@testing-library/react';

import { usePaymentAttempt } from './usePaymentAttempt';

jest.mock('./paymentMethodFilters', () => ({
    getFilteredPaymentMethodsWithDefault: ({ methods }: { methods: unknown[] }) => ({
        filteredMethods: methods,
    }),
}));
jest.mock('@bigcommerce/checkout/contexts', () => ({
    isEnhancedThemeV1Enabled: (config: { enhanced: boolean }) => config.enhanced,
}));

const invalidTestCard = Object.assign(new Error('Payment provider error'), {
    status: 400,
    body: {
        type: 'provider_error',
        errors: [
            'This test payment gateway only accepts test card number [fixture]. Please retry your transaction with updated card details.',
        ],
    },
});

describe.each([false, true])('retry after payment submission, enhanced=%s', (enhanced) => {
    it.each([
        ['stripeocs', 'optimized_checkout', new Error('Your card has been declined.'), 2],
        ['stripeocs', 'checkout_session', new Error('Your card was declined.'), 2],
        ['other', 'optimized_checkout', new Error('Your card has been declined.'), 1],
        ['', 'testgateway', invalidTestCard, 2],
        ['', 'testgateway', invalidTestCard, 1, 'other-cart'],
        ['', 'testgateway', invalidTestCard, 1, 'other-order'],
        [
            '',
            'testgateway',
            Object.assign(new Error('Pending'), {
                status: 400,
                body: { type: 'provider_error', errors: ['Payment pending'] },
            }),
            1,
        ],
        [
            '',
            'testgateway',
            Object.assign(new Error('Redirect'), invalidTestCard, {
                headers: { location: '/redirect' },
            }),
            1,
        ],
        ['', 'other', invalidTestCard, 1],
        [
            'stripeocs',
            'optimized_checkout',
            Object.assign(new Error('Your card has been declined.'), { status: 503 }),
            1,
        ],
        ['stripeocs', 'optimized_checkout', new Error('Payment confirmation pending'), 1],
        ['stripeocs', 'optimized_checkout', new Error('Timeout'), 1],
    ] as const)('%s %s %s', async (...[gateway, id, error, count, mismatch]) => {
        const method = { gateway, id };
        const cart = { id: 'cart', currency: { code: 'USD' }, lineItems: { physicalItems: [] } };
        const checkout = {
            id: cart.id,
            grandTotal: 53.46,
            outstandingBalance: 53.46,
            orderId: undefined as number | undefined,
        };
        const data = {
            getCart: () => cart,
            getCheckout: () => checkout,
            getOrder: () =>
                checkout.orderId
                    ? {
                          orderId: mismatch === 'other-order' ? 99 : checkout.orderId,
                          cartId: mismatch === 'other-cart' ? 'other' : cart.id,
                          isComplete: false,
                      }
                    : undefined,
            getConfig: () => ({ enhanced }),
            getPaymentMethods: () => [method],
            getBillingAddress: () => undefined,
            getPaymentProviderCustomer: () => undefined,
            isPaymentDataRequired: () => true,
        };
        const state = { data, statuses: new Proxy({}, { get: () => () => false }) };
        const service = {
            getState: () => state,
            loadCheckout: jest.fn().mockResolvedValue(state),
            loadOrder: jest.fn().mockResolvedValue(state),
            loadPaymentMethods: jest.fn().mockResolvedValue(state),
        } as unknown as CheckoutService;
        const onError = jest.fn();
        const dispatch = jest
            .fn()
            .mockImplementationOnce(async () => {
                checkout.orderId = 42;
                throw error;
            })
            .mockResolvedValue(undefined);
        const { result } = renderHook(() =>
            usePaymentAttempt({
                capabilities: {},
                onRecovered: jest.fn(),
                method,
                ready: true,
                enhanced,
                service,
                billing: { current: async () => true },
                onReviewPrice: jest.fn(),
                onReviewMethod: jest.fn(),
                onError,
            } as unknown as Parameters<typeof usePaymentAttempt>[0]),
        );

        await act(async () => {
            await expect(result.current(dispatch)).rejects.toBe(error);
            expect(dispatch).toHaveBeenCalledTimes(1);
            await result.current(dispatch);
        });
        expect(dispatch).toHaveBeenCalledTimes(count);

        if (count === 1) {
            expect(onError.mock.calls[0][0].message).toMatch(
                /could not confirm the previous payment/,
            );
        }
    });
});
