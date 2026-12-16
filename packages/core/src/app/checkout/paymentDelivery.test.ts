import { type Cart, type CheckoutSelectors, type Consignment } from '@bigcommerce/checkout-sdk';

import { getBillingDestinations } from './billingDestinations';
import { type DeliverySession } from './hooks/useDeliverySession';
import { checkPaymentDelivery, deliveryReview } from './paymentDelivery';
import { pickupCartSignature } from './pickup/pickup';
import type PickupController from './pickup/PickupController';

describe('delivery at payment', () => {
    const cart = { id: 'a', lineItems: { physicalItems: [{ id: 'a', quantity: 1 }] } };
    const license = '6-04-123-01-5F-03791';
    const address = { address1: 'Test street', company: `Example - ${license}` };
    const shipment = {
        lineItemIds: ['a'],
        shippingAddress: address,
        selectedShippingOption: { id: 'ground' },
    };
    const note = `Reception|FFL#${license}`;
    const state = (extra = {}, message = note) =>
        ({
            data: {
                getCart: () => cart,
                getCustomer: () => ({ id: 4, isGuest: false }),
                getCheckout: () => ({ id: 'a', customerMessage: message }),
                getConsignments: () => [{ ...shipment, ...extra }],
            },
        }) as unknown as CheckoutSelectors;
    const delivery = {
        items: [[], [{ id: 'a' }], []],
        current: () => true,
        confirmed: true,
        selectedFFL: { ...address, fflID: license },
        confirmation: {
            cartId: 'a',
            cartSignature: pickupCartSignature(cart as unknown as Cart),
            customerIdentityKey: 'customer:4',
            address,
            license,
            itemIds: ['a'],
        },
        review: deliveryReview(state()),
    } as unknown as DeliverySession;
    const validate = (snapshot: CheckoutSelectors, session = delivery) =>
        checkPaymentDelivery(snapshot, session, true, false, undefined);

    it('rejects an ordinary checkout that restores the dealer or generated notes after review', () => {
        const guest = (street: string, message = '') => {
            const snapshot = state({ shippingAddress: { address1: street, company: '' } }, message);

            return {
                ...snapshot,
                data: { ...snapshot.data, getCustomer: () => ({ isGuest: true, id: 0 }) },
            } as CheckoutSelectors;
        };
        const home = guest('Home');
        const old = guest('Dealer');
        const restored = guest(
            'Home',
            'Call|FFL#0-00-000-01-8A-00001|Expiration:01/01/2028|EZcheck:https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?licsRegn=0&licsDis=00&licsSeq=00001',
        );
        const formerDealer = (value?: { address1?: string }) => value?.address1 === 'Dealer';
        const ordinary = {
            items: [[], [], []],
            current: () => true,
            confirmed: false,
            formerDealer,
        } as unknown as DeliverySession;

        expect(checkPaymentDelivery(old, ordinary, false, false)).toBe(false);
        expect(checkPaymentDelivery(restored, ordinary, false, false)).toBe(false);
        expect(
            checkPaymentDelivery(home, { ...ordinary, addressReviewPending: true }, false, false),
        ).toBe(false);
        expect(
            checkPaymentDelivery(
                home,
                { ...ordinary, confirmed: true, review: deliveryReview(home) },
                false,
                false,
            ),
        ).toBe(true);
        expect(
            getBillingDestinations({ formerDealer }).isDeliveryOnly({ address1: 'Dealer' }),
        ).toBe(true);
        expect(getBillingDestinations({ formerDealer }).isDeliveryOnly({ address1: 'Home' })).toBe(
            false,
        );
    });

    it('never reuses an earlier dealer as billing on an ordinary cart', () => {
        const destinations = getBillingDestinations({
            consignments: [{ ...shipment, id: '1' } as unknown as Consignment],
        });

        expect(destinations.allowReuse).toBe(false);
        expect(destinations.isDeliveryOnly(address)).toBe(true);
        expect(getBillingDestinations({}).isDeliveryOnly({ company: license })).toBe(true);
        expect(getBillingDestinations({}).isDeliveryOnly({ company: 'Ordinary - Shipping' })).toBe(
            false,
        );
    });

    it('refuses a prior dealer default at payment on an ordinary cart', () => {
        const ordinary = {
            ...delivery,
            items: [[], [], []] as DeliverySession['items'],
            confirmation: undefined,
            selectedFFL: undefined,
        };

        expect(checkPaymentDelivery(state(), ordinary, false, false)).toBe(false);
    });

    it('withholds a legacy guest business default until explicit entry without treating it as a dealer', () => {
        const office = { ...address, company: 'Sample Office' };
        const initial = getBillingDestinations({});

        expect(initial.canPrefillShipping(office, true)).toBe(false);
        expect(initial.canPrefillShipping({ address1: 'Home' }, true)).toBe(true);
        expect(initial.isDealer(office)).toBe(false);
        expect(getBillingDestinations({ reviewed: true }).canPrefillShipping(office, true)).toBe(
            true,
        );
        expect(getBillingDestinations({ reviewed: true }).canPrefillShipping(address, true)).toBe(
            false,
        );
    });

    it('requires guests to review a restored business even if the older cart lost every dealer marker', () => {
        const business = state({ shippingAddress: { ...address, company: 'Sample Office' } }, '');
        const guest = {
            ...business,
            data: { ...business.data, getCustomer: () => ({ isGuest: true, id: 0 }) },
        } as CheckoutSelectors;
        const ordinary = {
            items: [[], [], []],
            current: () => true,
            confirmed: false,
        } as unknown as DeliverySession;

        expect(checkPaymentDelivery(guest, ordinary, false, false)).toBe(false);
        expect(
            checkPaymentDelivery(
                guest,
                { ...ordinary, confirmed: true, review: deliveryReview(guest) },
                false,
                false,
            ),
        ).toBe(true);
    });

    it('requires a fresh review of an unmarked business and binds it to that address', () => {
        const business = state({ shippingAddress: { ...address, company: 'Sample Office' } });
        const ordinary = {
            ...delivery,
            items: [[], [], []] as DeliverySession['items'],
            confirmation: undefined,
            selectedFFL: undefined,
            confirmed: false,
            review: undefined,
        };

        expect(checkPaymentDelivery(business, ordinary, false, false)).toBe(false);
        expect(
            checkPaymentDelivery(
                state({ shippingAddress: { address1: 'Home' } }),
                ordinary,
                false,
                false,
            ),
        ).toBe(true);

        expect(
            checkPaymentDelivery(
                state({ shippingAddress: { address1: 'Home' } }),
                { ...ordinary, addressReviewPending: true },
                false,
                false,
            ),
        ).toBe(false);

        const reviewed = { ...ordinary, confirmed: true, review: deliveryReview(business) };

        expect(checkPaymentDelivery(business, reviewed, false, false)).toBe(true);
        expect(
            checkPaymentDelivery(
                state({ shippingAddress: { ...address, company: 'Changed' } }),
                reviewed,
                false,
                false,
            ),
        ).toBe(false);
    });

    it('rejects an express return without a current selection covering the required items even with a rate and no company marker', () => {
        const snapshot = state({ shippingAddress: { ...address, company: 'Example' } });
        const reviewed = {
            ...delivery,
            confirmation: undefined,
            dealerItemIds: ['a'],
            review: deliveryReview(snapshot),
        };

        expect(validate(snapshot, reviewed)).toBe(true);
        expect(validate(snapshot, { ...reviewed, confirmed: false })).toBe(false);
        expect(validate(snapshot, { ...reviewed, selectedFFL: undefined })).toBe(false);
        expect(validate(snapshot, { ...reviewed, dealerItemIds: ['other'] })).toBe(false);
        expect(validate(snapshot, { ...reviewed, dealerItemIds: undefined })).toBe(false);

        const replaced = state({ shippingAddress: { ...address, address1: 'Wallet address' } });

        expect(validate(replaced, { ...reviewed, review: deliveryReview(replaced) })).toBe(false);
        expect(validate(snapshot, { ...reviewed, dealerItemIds: [] })).toBe(false);

        const manual = {
            ...reviewed,
            selectedFFL: undefined,
            dealerItemIds: [],
            manualShipping: true,
        };

        expect(validate(snapshot, manual)).toBe(true);
        expect(
            validate(snapshot, { ...manual, items: [[{ ffl_type: 'nfa' }], manual.items[1], []] }),
        ).toBe(false);
        expect(checkPaymentDelivery(snapshot, reviewed, false, false)).toBe(false);
    });

    it('accepts the exact saved assignment and comment', () => {
        expect(validate(state())).toBe(true);
    });

    it('rejects missing rates, changed licenses, replaced notes, and expired sessions', () => {
        expect(validate(state({ selectedShippingOption: undefined }))).toBe(false);
        expect(validate(state({ shippingAddress: { ...address, company: 'Example' } }))).toBe(
            false,
        );
        expect(validate(state({}, 'Reception'))).toBe(false);
        expect(validate(state(), { ...delivery, current: () => false })).toBe(false);
        expect(validate(state(), { ...delivery, confirmed: false })).toBe(false);
    });

    it('requires the same pickup location to remain eligible', () => {
        const snapshot = state({ selectedPickupOption: { pickupMethodId: 5 } }, 'Reception');
        const controller = {
            isReady: jest.fn().mockReturnValueOnce(true).mockReturnValue(false),
        } as unknown as PickupController;
        const session = { ...delivery, confirmation: undefined, review: deliveryReview(snapshot) };

        expect(checkPaymentDelivery(snapshot, session, true, true, controller)).toBe(true);
        expect(checkPaymentDelivery(snapshot, session, true, true, controller)).toBe(false);
        expect(checkPaymentDelivery(snapshot, session, true, false, controller)).toBe(false);
    });
});
