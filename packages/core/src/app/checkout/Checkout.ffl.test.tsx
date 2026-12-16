import { createCheckoutService, createEmbeddedCheckoutMessenger } from '@bigcommerce/checkout-sdk';
import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import React from 'react';

import { ExtensionService } from '@bigcommerce/checkout/checkout-extension';
import {
    AnalyticsProviderMock,
    CheckoutProvider,
    ExtensionProvider,
    LocaleProvider,
    ThemeProvider,
} from '@bigcommerce/checkout/contexts';
import { getLanguageService } from '@bigcommerce/checkout/locale';
import { CHECKOUT_ROOT_NODE_ID } from '@bigcommerce/checkout/payment-integration-api';
import {
    CheckoutPageNodeObject,
    CheckoutPreset,
    checkoutSettings,
    checkoutWithDigitalCart,
    checkoutWithShipping,
} from '@bigcommerce/checkout/test-framework';
import { renderWithoutWrapper, screen } from '@bigcommerce/checkout/test-utils';

import { createErrorLogger } from '../common/error';
import {
    createEmbeddedCheckoutStylesheet,
    createEmbeddedCheckoutSupport,
} from '../embeddedCheckout';

import Checkout from './Checkout';
import { pickupCartSignature } from './pickup/pickup';

let mockUseRealDealer = false;
const mockLicense = '0-00-000-00-0A-00000';
const mockDestination = {
    ...checkoutWithShipping.consignments[0].shippingAddress,
    company: `Fixture - ${mockLicense}`,
};
const mockConfirmation = {
    address: mockDestination,
    cartId: checkoutWithShipping.cart.id,
    cartSignature: pickupCartSignature(checkoutWithShipping.cart),
    customerIdentityKey: 'customer:99',
    itemIds: checkoutWithShipping.consignments[0].lineItemIds,
    license: mockLicense,
};

// Isolate navigation from the map. The checkout validates the saved assignment itself.
jest.mock('./dealer/DealerShipping', () => ({
    __esModule: true,
    default: (props: {
        navigateNextStep(same: boolean, confirmation: unknown): void;
        selectedFFL?: { fflID: string };
        setSelectedFFL(selection: { fflID: string }): void;
    }) => {
        if (mockUseRealDealer) {
            const RealDealer = jest.requireActual('./dealer/DealerShipping').default;

            return <RealDealer {...props} />;
        }

        const { navigateNextStep, setSelectedFFL, selectedFFL } = props;

        return (
            <>
                <button onClick={() => setSelectedFFL({ fflID: mockLicense })} type="button">
                    Select dealer
                </button>
                <button
                    disabled={!selectedFFL}
                    onClick={() => navigateNextStep(false, mockConfirmation)}
                    type="button"
                >
                    Continue
                </button>
            </>
        );
    },
}));

describe('Custom checkout with Automatic FFL', () => {
    const checkout = new CheckoutPageNodeObject();

    beforeAll(() => {
        jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
        checkout.goto();
    });
    afterEach(() => {
        mockUseRealDealer = false;
        checkout.resetHandlers();
    });
    afterAll(() => {
        checkout.close();
        jest.restoreAllMocks();
    });

    const renderCheckout = (
        enhanced: boolean | undefined,
        restored = false,
        managed = false,
        digital = false,
        savedBusiness = false,
    ) => {
        const settings = checkoutSettings.storeConfig.checkoutSettings;
        const config = {
            ...checkoutSettings,
            storeConfig: {
                ...checkoutSettings.storeConfig,
                checkoutSettings: {
                    ...settings,
                    isCustomCheckout: true,
                    checkoutUserExperienceSettings: {
                        ...settings.checkoutUserExperienceSettings,
                        enhancedCheckoutThemeV1: enhanced ?? false,
                    },
                },
            },
        };

        if (enhanced === undefined) {
            Reflect.deleteProperty(
                config.storeConfig.checkoutSettings.checkoutUserExperienceSettings,
                'enhancedCheckoutThemeV1',
            );
        }

        if (managed) {
            checkout.setRequestHandler(
                http.post('*/store-front/api/stores/:store/products/restrictions', () =>
                    HttpResponse.json({
                        schema_version: 2,
                        restrictions: [
                            { id: checkoutWithShipping.cart.lineItems.physicalItems[0].productId },
                        ],
                    }),
                ),
            );
        }

        const office = { ...mockDestination, company: 'Sample Office' };
        const home = { ...office, address1: '101 Home Street', company: '' };
        const activeCheckout = savedBusiness
            ? {
                  ...checkoutWithShipping,
                  consignments: [
                      {
                          ...checkoutWithShipping.consignments[0],
                          address: office,
                          shippingAddress: office,
                      },
                  ],
                  customer: {
                      ...checkoutWithShipping.customer,
                      isGuest: false,
                      id: 99,
                      email: 'shopper@example.com',
                      addresses: [
                          { ...office, id: 88, type: 'commercial' as const },
                          { ...home, id: 89, type: 'residential' as const },
                      ],
                  },
              }
            : managed
              ? {
                    ...checkoutWithShipping,
                    consignments: [
                        {
                            ...checkoutWithShipping.consignments[0],
                            shippingAddress: mockDestination,
                            address: mockDestination,
                        },
                    ],
                    customer: {
                        ...checkoutWithShipping.customer,
                        isGuest: false,
                        id: 99,
                        email: 'shopper@example.com',
                    },
                }
              : digital
                ? {
                      ...checkoutWithDigitalCart,
                      billingAddress: checkoutWithShipping.billingAddress,
                      outstandingBalance: 0,
                      grandTotal: 0,
                      balanceDue: 0,
                  }
                : checkoutWithShipping;
        const service = restored
            ? checkout.use(CheckoutPreset.CheckoutWithShipping, {
                  config,
                  checkout: activeCheckout,
              })
            : createCheckoutService();

        if (savedBusiness) {
            checkout.updateCheckout('get', '/checkout/*', activeCheckout);
            checkout.updateCheckout('put', '/checkouts/*/consignments/*', {
                ...activeCheckout,
                consignments: [
                    { ...activeCheckout.consignments[0], shippingAddress: home, address: home },
                ],
            });
        }

        const logger = createErrorLogger();
        const language = getLanguageService();

        checkout.setRequestHandler(
            http.get('/api/storefront/checkout-settings', () => HttpResponse.json(config)),
        );

        const billingWrites: unknown[] = [];

        checkout.setRequestHandler(
            http.put(
                '/api/storefront/checkouts/:id/billing-address/:billingId',
                async ({ request }) => {
                    const changes = await request.json();

                    billingWrites.push(changes);

                    return HttpResponse.json({
                        ...activeCheckout,
                        billingAddress: {
                            ...checkoutWithShipping.billingAddress,
                            ...(typeof changes === 'object' ? changes : {}),
                        },
                    });
                },
            ),
        );

        renderWithoutWrapper(
            <CheckoutProvider checkoutService={service}>
                <LocaleProvider checkoutService={service} languageService={language}>
                    <AnalyticsProviderMock>
                        <ExtensionProvider extensionService={new ExtensionService(service, logger)}>
                            <ThemeProvider>
                                <Checkout
                                    checkoutId="x"
                                    containerId={CHECKOUT_ROOT_NODE_ID}
                                    createEmbeddedMessenger={createEmbeddedCheckoutMessenger}
                                    embeddedStylesheet={createEmbeddedCheckoutStylesheet()}
                                    embeddedSupport={createEmbeddedCheckoutSupport(language)}
                                    errorLogger={logger}
                                />
                            </ThemeProvider>
                        </ExtensionProvider>
                    </AnalyticsProviderMock>
                </LocaleProvider>
            </CheckoutProvider>,
        );

        return { billingWrites, service };
    };

    it.each([true, false])(
        'requires a fresh choice for a restored company, keeping it available in Shipping (enhanced=%s)',
        async (enhanced) => {
            const { billingWrites } = renderCheckout(enhanced, true, false, false, true);

            const picker = await screen.findByTestId(
                'address-select-button',
                {},
                { timeout: 6000 },
            );

            expect(screen.queryByRole('button', { name: /place order/i })).not.toBeInTheDocument();
            expect(picker).not.toHaveTextContent('Sample Office');
            await userEvent.click(picker);
            expect(await screen.findByText('Sample Office')).toBeInTheDocument();
            await userEvent.click(screen.getByText('101 Home Street'));
            expect(await within(picker).findByText('101 Home Street')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /^Continue/i })).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /place order/i })).not.toBeInTheDocument();
            expect(billingWrites).toHaveLength(0);
        },
    );

    it.each([true, false])(
        'shows the actual dealer picker for a restored managed cart (enhanced=%s)',
        async (enhanced) => {
            mockUseRealDealer = true;
            renderCheckout(enhanced, true, true);
            expect(
                await screen.findByRole('button', { name: /select your dealer/i }),
            ).toBeEnabled();
            expect(screen.queryByRole('button', { name: /place order/i })).not.toBeInTheDocument();
            expect(screen.queryByTestId('shipping-mode-toggle')).not.toBeInTheDocument();
        },
    );

    it.each([true, false])(
        'omits Shipping on a digital order with no balance (enhanced=%s)',
        async (enhanced) => {
            renderCheckout(enhanced, true, false, true);
            await screen.findByRole('heading', { name: 'Payment' });
            await checkout.waitForBillingStep();
            expect(screen.queryByRole('heading', { name: 'Shipping' })).not.toBeInTheDocument();
            expect(Boolean(screen.queryByRole('heading', { name: 'Billing' }))).toBe(!enhanced);
        },
    );

    it('keeps payment unavailable until classification succeeds on retry', async () => {
        let calls = 0;

        checkout.setRequestHandler(
            http.post('*/store-front/api/stores/:store/products/restrictions', () =>
                ++calls === 1
                    ? HttpResponse.error()
                    : HttpResponse.json({ schema_version: 2, restrictions: [] }),
            ),
        );
        renderCheckout(true, true);
        expect(await screen.findByRole('alert')).toHaveTextContent(
            /delivery options could not load/i,
        );
        expect(screen.queryByRole('button', { name: /place order/i })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /retry/i }));
        await checkout.waitForPaymentStep();
        expect(calls).toBe(2);
    });

    it.each([false, true, undefined])(
        'renders the reachable steps for a guest with enhanced checkout set to %s',
        async (enhanced) => {
            renderCheckout(enhanced);
            await checkout.waitForCustomerStep();

            const steps = screen
                .getAllByRole('heading', { level: 2 })
                .map((heading) => heading.textContent)
                .filter((label) =>
                    ['Customer', 'Shipping', 'Billing', 'Payment'].includes(label || ''),
                );

            expect(steps).toEqual(
                enhanced
                    ? ['Customer', 'Shipping', 'Payment']
                    : ['Customer', 'Shipping', 'Billing', 'Payment'],
            );
        },
    );

    it.each([true, false])(
        'lets a shopper choose pickup and return to Shipping (enhanced=%s)',
        async (enhanced) => {
            checkout.setRequestHandler(
                http.get('*/store-front/api/stores/:store', () =>
                    HttpResponse.json({ enable_in_store_pickup: true }),
                ),
            );
            renderCheckout(enhanced, true);

            if (enhanced) {
                await checkout.waitForPaymentStep();
            } else {
                await checkout.waitForBillingStep();
            }

            const heading = screen.getByRole('heading', { name: 'Shipping' });
            const shipping = screen
                .getAllByRole('listitem')
                .find(
                    (item) => within(item).queryByRole('heading', { name: 'Shipping' }) === heading,
                );

            if (!shipping) {
                throw new Error('Missing Shipping step');
            }

            await userEvent.click(within(shipping).getByRole('button', { name: /edit/i }));
            await userEvent.click(await screen.findByLabelText('Pick up in store'));
            expect(await screen.findByTestId('pickup-shipping-form')).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /place order/i })).not.toBeInTheDocument();
            await userEvent.click(await screen.findByLabelText('Ship my order'));
            await checkout.waitForShippingStep();
            expect(screen.queryByTestId('pickup-shipping-form')).not.toBeInTheDocument();
        },
    );

    it.each([true, false, undefined])(
        'keeps restored dealer shipping active until Continue and opens the reachable step (enhanced=%s)',
        async (enhanced) => {
            const { billingWrites } = renderCheckout(enhanced, true, true);

            await userEvent.click(await screen.findByRole('button', { name: 'Select dealer' }));
            expect(screen.queryByRole('button', { name: /place order/i })).not.toBeInTheDocument();
            await userEvent.click(screen.getByRole('button', { name: 'Continue' }));

            if (enhanced) {
                await checkout.waitForPaymentStep();
                expect(screen.queryByRole('heading', { name: 'Billing' })).not.toBeInTheDocument();
                expect(
                    screen.queryByLabelText(/same as shipping address/i),
                ).not.toBeInTheDocument();
            } else {
                await checkout.waitForBillingStep();
            }

            // The SDK may initialize tax country and retain the shopper email.
            for (const update of billingWrites) {
                expect(update).not.toHaveProperty('address1');
                expect(update).not.toHaveProperty('company');
                expect(update).not.toHaveProperty('email', '');
            }
        },
    );

    it.each([true, false])(
        'returns to the right step after editing a restored shipment (enhanced=%s)',
        async (enhanced) => {
            const { billingWrites } = renderCheckout(enhanced, true);

            if (enhanced) {
                await checkout.waitForPaymentStep();
                await userEvent.click(screen.getByLabelText(/same as shipping address/i));
            } else {
                await checkout.waitForBillingStep();
            }

            const shipping = screen
                .getAllByRole('listitem')
                .find((item) => within(item).queryByRole('heading', { name: 'Shipping' }));

            if (!shipping) {
                throw new Error('Shipping step missing');
            }

            await userEvent.click(within(shipping).getByRole('button', { name: /edit/i }));
            await checkout.waitForShippingStep();

            if (!enhanced) {
                const checkbox = screen.getByLabelText(/billing address is the same/i);

                if (checkbox instanceof HTMLInputElement && checkbox.checked) {
                    await userEvent.click(checkbox);
                }
            }

            await userEvent.click(
                screen.getByRole('button', {
                    name: enhanced ? /continue to payment/i : /^continue$/i,
                }),
            );

            if (enhanced) {
                await checkout.waitForPaymentStep();
                expect(screen.queryByRole('heading', { name: 'Billing' })).not.toBeInTheDocument();
                expect(screen.getByLabelText(/same as shipping address/i)).not.toBeChecked();
            } else {
                await checkout.waitForBillingStep();
                expect(screen.getByRole('heading', { name: 'Billing' })).toBeInTheDocument();
                expect(
                    screen.queryByRole('button', { name: /place order/i }),
                ).not.toBeInTheDocument();
            }

            for (const update of billingWrites) {
                expect(update).not.toHaveProperty('address1');
                expect(update).not.toHaveProperty('email', '');
            }
        },
    );
});
