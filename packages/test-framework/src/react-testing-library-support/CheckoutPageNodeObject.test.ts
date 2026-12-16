import { CheckoutPageNodeObject } from './CheckoutPageNodeObject';
import {
    CheckoutPreset,
    checkoutSettings,
    checkoutWithShippingAndBilling,
    customer,
} from './mocks';

describe('payment checkout fixture', () => {
    const page = new CheckoutPageNodeObject();

    beforeAll(() => page.goto());
    afterEach(() => page.resetHandlers());
    afterAll(() => page.close());

    it.each([false, true])(
        'keeps the reviewed cart and layout on refresh (enhanced=%s)',
        async (enhanced) => {
            const config = structuredClone(checkoutSettings);
            const settings = config.storeConfig.checkoutSettings;

            settings.checkoutUserExperienceSettings = {
                ...settings.checkoutUserExperienceSettings,
                enhancedCheckoutThemeV1: enhanced,
            };

            const checkout = {
                ...checkoutWithShippingAndBilling,
                customer,
                customerMessage: 'Leave with reception',
                outstandingBalance: 0,
                grandTotal: 0,
            };
            const service = page.use(CheckoutPreset.CheckoutWithShippingAndBilling, {
                checkout,
                config,
            });
            const { data } = await service.loadCheckout(checkout.id);

            expect(data.getCustomer()?.id).toBe(customer.id);
            expect(data.getCheckout()).toMatchObject({
                customerMessage: checkout.customerMessage,
                outstandingBalance: 0,
                grandTotal: 0,
            });
            expect(
                data.getConfig()?.checkoutSettings.checkoutUserExperienceSettings
                    .enhancedCheckoutThemeV1,
            ).toBe(enhanced);
        },
    );
});
