import { type Cart } from '@bigcommerce/checkout-sdk';

import getFflLineItems from './getFflLineItems';

const cart = {
    lineItems: {
        physicalItems: [
            { id: 'nfa', productId: 10 },
            { id: 'firearm', productId: 11 },
            { id: 'ammo', productId: 12 },
            { id: 'regular', productId: 13 },
        ],
    },
} as Cart;

const originalFetch = global.fetch;

afterEach(() => {
    global.fetch = originalFetch;
});

test('keeps the NFA item unconditional and leaves the other product types intact', async () => {
    const conditional = [{ type: 'ship_state', states: ['CA'] }];
    const restrictions = [
        { id: 10, ffl_type: 'nfa' },
        { id: 11 },
        { id: 10, conditions: conditional },
        { id: 12, conditions: conditional },
    ];

    global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ schema_version: 2, restrictions }),
    });

    const [rules, dealerItems, ammoItems] = await getFflLineItems('store', cart);

    expect(rules).toEqual(restrictions);
    expect(dealerItems.map((item) => item.id)).toEqual(['nfa', 'firearm']);
    expect(ammoItems.map((item) => item.id)).toEqual(['ammo']);
    expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/products/restrictions'),
        expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ schema_version: 2, product_ids: [10, 11, 12, 13] }),
        }),
    );
});

test.each([
    { ok: false, status: 403 },
    { ok: true, json: async () => [{ id: 10 }] },
    {
        ok: true,
        json: async () => ({
            schema_version: 2,
            restrictions: [{ id: 10, ffl_type: 'nfa', conditions: [] }],
        }),
    },
])('stops on entitlement errors or legacy responses without downgrading', async (response) => {
    global.fetch = jest.fn().mockResolvedValue(response);

    await expect(getFflLineItems('store', cart)).rejects.toThrow('could not classify');
    expect(global.fetch).toHaveBeenCalledTimes(1);
});
