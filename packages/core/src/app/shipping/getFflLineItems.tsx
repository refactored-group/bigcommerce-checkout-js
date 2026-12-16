import { type Cart, type LineItem } from '@bigcommerce/checkout-sdk';

import { type FflProductRestriction } from '../checkout/dealer/utils';

export default async function getFflLineItems(
    storeHash: string,
    cart: Cart,
): Promise<[FflProductRestriction[], LineItem[], LineItem[]]> {
    const items = cart.lineItems.physicalItems;
    const productIds = Array.from(new Set(items.map((item) => item.productId)));
    const data = await loadProductsWithCustomFields(storeHash, productIds);
    const dealerProductIds = new Set(
        data.filter((item) => !item.conditions).map((item) => item.id),
    );
    const ammoProductIds = new Set(data.filter((item) => item.conditions).map((item) => item.id));
    const nfaProductIds = new Set(
        data.filter((item) => item.ffl_type === 'nfa').map((item) => item.id),
    );

    return [
        data,
        items.filter((item) => dealerProductIds.has(item.productId)),
        items.filter(
            (item) => ammoProductIds.has(item.productId) && !nfaProductIds.has(item.productId),
        ),
    ];
}

async function loadProductsWithCustomFields(
    storeHash: string,
    productIds: number[],
): Promise<Array<FflProductRestriction & { id: number }>> {
    const response = await fetch(
        `https://${process.env.HOST}/store-front/api/stores/${storeHash}/products/restrictions`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ schema_version: 2, product_ids: productIds }),
        },
    );
    const data = response.ok ? await response.json() : null;
    const restrictions: unknown = data?.restrictions;

    if (
        data?.schema_version !== 2 ||
        !Array.isArray(restrictions) ||
        !restrictions.every(
            (item) =>
                item &&
                productIds.includes(item.id) &&
                (item.ffl_type === 'nfa'
                    ? item.conditions === undefined
                    : item.ffl_type === undefined &&
                      (item.conditions === undefined || Array.isArray(item.conditions))),
        )
    ) {
        throw new Error('Automatic FFL could not classify the cart.');
    }

    return restrictions;
}
