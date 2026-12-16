import { getConsignment } from '../../shipping/consignment.mock';

import { getDealerRecovery, rememberDealer, reviewedDealer } from './dealerRecovery';

describe('former dealer destination', () => {
    const shipment = getConsignment();
    const address = { ...shipment.shippingAddress, address1: '77 Main St.', company: 'Test' };
    const other = { ...shipment, id: 'home' };
    const dealer = {
        ...shipment,
        shippingAddress: { ...address, address1: '77 MAIN ST', company: '' },
    };
    const key = { storeHash: 'store', cartId: 'cart' };

    afterEach(() => sessionStorage.clear());

    it('recognizes a changed company and recipient without storing an address or losing a split shipment', async () => {
        rememberDealer(key, address);
        expect(JSON.stringify(sessionStorage)).not.toContain('Main');

        const recovery = await getDealerRecovery(key, [other, dealer], '', undefined);

        expect(recovery.pending).toBe(true);
        expect(recovery.matches({ ...dealer.shippingAddress, firstName: 'New' })).toBe(true);
        expect(recovery.matches(other.shippingAddress)).toBe(false);
        expect(
            (await getDealerRecovery({ ...key, cartId: 'other' }, [dealer], '', undefined)).pending,
        ).toBe(false);
        expect(
            (await getDealerRecovery({ ...key, storeHash: 'other' }, [dealer], '', undefined))
                .pending,
        ).toBe(false);
        reviewedDealer(key, recovery);
        expect((await getDealerRecovery(key, [other], '', undefined)).pending).toBe(false);
        expect((await getDealerRecovery(key, [dealer], '', undefined)).pending).toBe(true);
    });

    it('recognizes the prior handoff if storage and notes are empty', async () => {
        const recovery = await getDealerRecovery(key, [dealer], '', Promise.resolve(true));

        expect(recovery.matches(dealer.shippingAddress)).toBe(true);
        expect(recovery.pending).toBe(true);
    });

    it('does not treat an ordinary business or a pickup as the former dealer', async () => {
        const office = { ...dealer, shippingAddress: address };

        expect(
            (await getDealerRecovery(key, [office], 'Call me', Promise.resolve(false))).matches(
                address,
            ),
        ).toBe(false);
        expect(
            (
                await getDealerRecovery(
                    key,
                    [{ ...office, selectedPickupOption: { pickupMethodId: 1 } }],
                    '',
                    Promise.resolve(true),
                )
            ).matches(address),
        ).toBe(false);
    });
});
