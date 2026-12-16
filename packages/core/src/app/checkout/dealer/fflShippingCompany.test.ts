import { type Address, type CheckoutSelectors, type Consignment } from '@bigcommerce/checkout-sdk';

import { pickupCartSignature } from '../pickup/pickup';

import { formatFflShippingCompany, isFflShippingConfirmed } from './fflShippingCompany';

const license = '6-04-123-01-5F-03791';
const company = `Example Dealer - ${license}`;
const address: Partial<Address> = { address1: '200 Dealer Road', company };
const customer = { id: 4, isGuest: false };
const cart = { id: 'cart-1', lineItems: { physicalItems: [{ id: 'dealer-item', quantity: 1 }] } };

const confirmation = {
    address,
    cartId: cart.id,
    cartSignature: pickupCartSignature(cart as any),
    customerIdentityKey: 'customer:4',
    itemIds: ['dealer-item'],
    license,
};

const consignment = { lineItemIds: ['dealer-item'], shippingAddress: address };

type SavedConsignment = Pick<Consignment, 'lineItemIds'> & { shippingAddress: Partial<Address> };

const checkout = (consignments: SavedConsignment[], id = cart.id, customerId = 4) =>
    ({
        data: {
            getCart: () => cart,
            getCheckout: () => ({ id }),
            getConsignments: () => consignments,
            getCustomer: () => ({ ...customer, id: customerId }),
        },
    }) as unknown as CheckoutSelectors;

describe('FFL shipping company', () => {
    it.each([
        'Example Dealer',
        company,
        `${company} - ${license}`,
        'Example Dealer - 1-01-001-01-1A-00001',
    ])('formats %s with one license suffix', (value) =>
        expect(formatFflShippingCompany(value, license)).toBe(company),
    );

    it('uses the selected license when the resolved company is empty', () => {
        expect(formatFflShippingCompany('', license)).toBe(license);
    });

    it('accepts the saved destination and ignores the direct shipment', () => {
        const direct = { lineItemIds: ['regular-item'], shippingAddress: { company: '' } };

        expect(isFflShippingConfirmed(checkout([consignment, direct]), confirmation)).toBe(true);
    });

    it.each(['Example Dealer', `Example Dealer - ${license.slice(0, -1)}`, `${company}0`])(
        'rejects %s even when a different shipment has the correct company',
        (value) => {
            const bad = { ...consignment, shippingAddress: { ...address, company: value } };
            const unrelated = { ...consignment, lineItemIds: ['regular-item'] };

            expect(isFflShippingConfirmed(checkout([bad, unrelated]), confirmation)).toBe(false);
        },
    );

    it('rejects conflicting owners, a different premise, or a different checkout or customer', () => {
        const moved = {
            ...consignment,
            shippingAddress: { ...address, address1: 'Other Address' },
        };

        expect(isFflShippingConfirmed(checkout([consignment, moved]), confirmation)).toBe(false);
        expect(isFflShippingConfirmed(checkout([moved]), confirmation)).toBe(false);
        expect(isFflShippingConfirmed(checkout([consignment], 'other-cart'), confirmation)).toBe(
            false,
        );
        expect(isFflShippingConfirmed(checkout([consignment], cart.id, 5), confirmation)).toBe(
            false,
        );
    });
});
