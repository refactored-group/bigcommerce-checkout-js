import {
    type Capabilities,
    type CheckoutSelectors,
    type CheckoutService,
    type PaymentMethod,
} from '@bigcommerce/checkout-sdk';
import { useCallback, useLayoutEffect, useRef } from 'react';

import { isEnhancedThemeV1Enabled } from '@bigcommerce/checkout/contexts';

import { isEqualAddress } from '../address';
import { useBillingDestinations } from '../checkout/billingDestinations';
import { deliveryReview } from '../checkout/paymentDelivery';

import type { EnsureBillingAddressSaved } from './PaymentContext';
import {
    getUniquePaymentMethodId,
    hasPaymentMethodWithId,
    isSamePaymentMethod,
} from './paymentMethod';
import { getFilteredPaymentMethodsWithDefault } from './paymentMethodFilters';

export interface DeliveryChecks {
    checkDelivery?(state: CheckoutSelectors): boolean;
    pickupPreflight?(state: CheckoutSelectors): Promise<void> | undefined;
}

interface Options extends DeliveryChecks {
    service: CheckoutService;
    capabilities: Capabilities;
    ready: boolean;
    enhanced: boolean;
    method?: PaymentMethod;
    customSubmit?: unknown;
    billing: { current: EnsureBillingAddressSaved | null };
    refreshBusinessMethods?: () => Promise<unknown>;
    onReviewPrice(changed: boolean): void;
    onReviewMethod(method: PaymentMethod, state: CheckoutSelectors, methods: PaymentMethod[]): void;
    onError(error: Error): void;
    onRecovered(orderId: number): void;
}

// Keep an uncertain result across step edits in the same checkout. A lost connection is
// not a decline. The next click may only recover the prior order, never create another one.
const unresolved = new WeakMap<CheckoutService, string>();

function knownRejection(error: unknown, method?: PaymentMethod) {
    if (!error || typeof error !== 'object') {
        return false;
    }

    const { type, status, body } = error as {
        type?: string;
        status?: number;
        body?: { type?: string };
    };

    // SDK 1.1010.0 strips Stripe's card_error code in throwDisplayableStripeError.
    // Only accept definite declines from this strategy. Never infer failure from an
    // arbitrary provider message, transport error, or pending confirmation.
    if (
        method?.gateway === 'stripeocs' &&
        ['optimized_checkout', 'checkout_session'].includes(method.id) &&
        error instanceof Error &&
        error.name === 'Error' &&
        type === undefined &&
        status === undefined &&
        body === undefined &&
        [
            'Your card has been declined.',
            'Your card was declined.',
            'Your card has insufficient funds.',
        ].includes(error.message)
    ) {
        return true;
    }

    return Boolean(
        (status === 400 && body?.type === 'payment_invalid') ||
            (type &&
                [
                    'payment_cancelled',
                    'payment_method_invalid',
                    'bank_declined_authentication',
                    'payment_invalid_form',
                    'payment_invalid',
                    'cart_changed',
                    'cart_consistency',
                    'cart_stock_positions_changed',
                    'spam_protection_not_completed',
                    'invalid_hosted_form_value',
                ].includes(type)),
    );
}

// The legacy Test Gateway can create an incomplete order even when it rejects
// the test card number. Reconcile that order before a shopper-initiated retry.
// Other provider errors can include redirects or an unknown authorization.
async function reconcileTestCard(error: unknown, service: CheckoutService, cartId: string) {
    const response = error as {
        status?: number;
        body?: { type?: string; errors?: unknown[] };
        headers?: { location?: string };
    };
    const errors = response?.body?.errors;

    if (
        response?.status !== 400 ||
        response.body?.type !== 'provider_error' ||
        response.headers?.location ||
        !Array.isArray(errors) ||
        errors.length !== 1 ||
        typeof errors[0] !== 'string' ||
        !errors[0].startsWith('This test payment gateway only accepts test card number ')
    ) {
        return;
    }

    const previous = service.getState().data.getCheckout()?.orderId;
    const order = await loadMatchingOrder(service, cartId);

    if (
        order?.isComplete === false &&
        (!previous || previous === order.orderId) &&
        unresolved.get(service) === cartId
    ) {
        unresolved.delete(service);
    }
}

async function loadMatchingOrder(service: CheckoutService, cartId: string) {
    const { data } = await service.loadCheckout(cartId);
    const checkout = data.getCheckout();

    if (checkout?.id !== cartId || !checkout.orderId) {
        return;
    }

    const result = await service.loadOrder(checkout.orderId);
    const order = result.data.getOrder();

    return order?.cartId === cartId && order.orderId === checkout.orderId ? order : undefined;
}

async function recover(start: Options, cartId: string) {
    const { service } = start;
    const order = await loadMatchingOrder(service, cartId);

    if (order?.isComplete) {
        unresolved.delete(service);
        start.onRecovered(order.orderId);

        return;
    }

    throw new Error(
        'We could not confirm the previous payment. Please check the order status before trying again.',
    );
}

function busy({ statuses }: CheckoutSelectors) {
    return (
        statuses.isLoadingBillingCountries() ||
        statuses.isUpdatingBillingAddress() ||
        statuses.isLoadingPaymentMethods() ||
        statuses.isUpdatingCheckout() ||
        statuses.isLoadingCheckout()
    );
}

function price({ data }: CheckoutSelectors) {
    const checkout = data.getCheckout();

    return JSON.stringify([
        checkout?.grandTotal,
        checkout?.outstandingBalance,
        data.getCart()?.currency.code,
        data.isPaymentDataRequired(),
    ]);
}

// Wallets may retain their initial callback until deinitialization. Read current state even
// when an SDK button invokes that callback after the shopper changed payment methods.
export function usePaymentAttempt(options: Options) {
    const latest = useRef(options);
    const active = useRef(false);
    const locked = useRef(false);
    const { latest: destinations } = useBillingDestinations();

    latest.current = options;

    useLayoutEffect(() => {
        active.current = true;

        return () => {
            active.current = false;
        };
    }, []);

    return useCallback(
        async (dispatch?: () => Promise<void>, formMethod?: string): Promise<boolean> => {
            const start = latest.current;
            const { service, method, enhanced, billing } = start;
            const initial = service.getState();
            const cartId = initial.data.getCheckout()?.id;
            const required = initial.data.isPaymentDataRequired();
            const methodId = method && getUniquePaymentMethodId(method.id, method.gateway);

            if (
                locked.current ||
                !active.current ||
                !start.ready ||
                !cartId ||
                initial.statuses.isSubmittingOrder() ||
                initial.data.getOrder()?.isComplete ||
                (required && (!methodId || (formMethod && methodId !== formMethod)))
            ) {
                return false;
            }

            locked.current = true;

            const reviewed = price(initial);
            let dispatching = false;

            try {
                if (unresolved.get(service) === cartId) {
                    await recover(start, cartId);

                    return false;
                }

                const shippable = initial.data.getCart()?.lineItems.physicalItems.length;
                const reviewedDelivery =
                    shippable && !start.pickupPreflight ? deliveryReview(initial) : undefined;

                start.onReviewPrice(false);

                if (busy(initial) || (enhanced && !billing.current)) {
                    throw new Error(
                        'Billing is still loading. Please review your address and try again.',
                    );
                }

                if (enhanced && billing.current && !(await billing.current())) {
                    return false;
                }

                const savedBilling = service.getState().data.getBillingAddress();
                const current = () => {
                    const now = latest.current;
                    const snapshot = service.getState();

                    if (
                        !active.current ||
                        !now.ready ||
                        snapshot.data.getCheckout()?.id !== cartId ||
                        snapshot.data.getOrder()?.isComplete ||
                        isEnhancedThemeV1Enabled(snapshot.data.getConfig()) !== enhanced ||
                        (enhanced && !billing.current)
                    ) {
                        return false;
                    }

                    if (price(snapshot) !== reviewed) {
                        now.onReviewPrice(true);

                        return false;
                    }

                    return (
                        !required ||
                        Boolean(
                            method &&
                                now.method &&
                                isSamePaymentMethod(method, now.method) &&
                                now.customSubmit === start.customSubmit,
                        )
                    );
                };

                if (!current()) {
                    return false;
                }

                const refreshed = await service.loadCheckout(cartId, {
                    params: {
                        include: [
                            'cart.lineItems.physicalItems.categoryNames',
                            'cart.lineItems.digitalItems.categoryNames',
                        ] as any,
                    },
                });
                const checkout = refreshed.data.getCheckout();

                if (!checkout || checkout.id !== cartId || !refreshed.data.getCart()) {
                    throw new Error('Unable to verify your checkout. Please try again.');
                }

                if (checkout.orderId && checkout.orderId !== initial.data.getCheckout()?.orderId) {
                    unresolved.set(service, cartId);
                    await recover(start, cartId);

                    return false;
                }

                if (price(refreshed) !== reviewed) {
                    start.onReviewPrice(true);

                    return false;
                }

                if (!current()) {
                    return false;
                }

                await start.refreshBusinessMethods?.();

                if (!current()) {
                    return false;
                }

                if (required && method && methodId) {
                    const { data } = await service.loadPaymentMethods();
                    const config = data.getConfig();
                    const updated = data.getCheckout();

                    if (!updated || !config) {
                        throw new Error('Unable to verify payment methods. Please try again.');
                    }

                    const { filteredMethods } = getFilteredPaymentMethodsWithDefault({
                        checkout: updated,
                        checkoutSettings: config.checkoutSettings,
                        getPaymentMethod: data.getPaymentMethod,
                        methods: data.getPaymentMethods() || [],
                        paymentProviderCustomer: data.getPaymentProviderCustomer(),
                        capabilities: start.capabilities,
                    });

                    if (!hasPaymentMethodWithId(filteredMethods, methodId)) {
                        start.onReviewMethod(method, service.getState(), filteredMethods);

                        return false;
                    }
                }

                if (!current()) {
                    return false;
                }

                await start.pickupPreflight?.(refreshed);

                const final = service.getState();

                if (!current() || final.statuses.isSubmittingOrder()) {
                    return false;
                }

                if (busy(final)) {
                    throw new Error(
                        'Checkout is updating. Please review the changes and try again.',
                    );
                }

                if (
                    !final.data.getCart() ||
                    final.data.getCart()?.id !== initial.data.getCart()?.id
                ) {
                    return false;
                }

                if (!start.pickupPreflight && start.checkDelivery?.(refreshed) === false) {
                    return false;
                }

                if (latest.current.checkDelivery?.(final) === false) {
                    return false;
                }

                if (
                    reviewedDelivery &&
                    (deliveryReview(refreshed) !== reviewedDelivery ||
                        deliveryReview(final) !== reviewedDelivery)
                ) {
                    throw new Error(
                        'Your shipping information changed. Please review Shipping before placing your order.',
                    );
                }

                if (
                    savedBilling &&
                    (!isEqualAddress(savedBilling, refreshed.data.getBillingAddress()) ||
                        !isEqualAddress(savedBilling, final.data.getBillingAddress()))
                ) {
                    throw new Error(
                        'Your billing address changed. Please review it before placing your order.',
                    );
                }

                if (destinations.current.isDeliveryOnly(final.data.getBillingAddress())) {
                    throw new Error(
                        'Please enter your own billing address before placing the order.',
                    );
                }

                if (dispatch) {
                    dispatching = true;
                    await dispatch();
                }

                return true;
            } catch (error) {
                if (dispatching) {
                    if (!knownRejection(error, method)) {
                        unresolved.set(service, cartId);

                        if (method?.id === 'testgateway') {
                            // Keep the lock and the original error if status lookup fails.
                            await reconcileTestCard(error, service, cartId).catch(() => undefined);
                        }
                    }

                    throw error;
                }

                if (active.current) {
                    latest.current.onError(
                        error instanceof Error
                            ? error
                            : new Error('Please review your checkout and try again.'),
                    );
                }

                return false;
            } finally {
                locked.current = false;
            }
        },
        [],
    );
}
