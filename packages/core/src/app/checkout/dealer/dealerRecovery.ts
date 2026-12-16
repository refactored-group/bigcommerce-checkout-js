import { type Address, type CheckoutService, type Consignment } from '@bigcommerce/checkout-sdk';
import hash from 'object-hash';

import stripFFLFromCheckoutNotes from '../../order/stripFFLFromCheckoutNotes';

import { type CheckoutHandoffContext, normalizeHandoffDestination } from './checkoutHandoff';
import { hasDealerCompany } from './fflShippingCompany';

type Destination = Partial<Address>;

interface Marker {
    fingerprint: string;
    pending: boolean;
}

const storageKey = ({ storeHash, cartId }: CheckoutHandoffContext) =>
    `automaticffl.dealer.${storeHash}.${cartId}`;

const fingerprint = (context: CheckoutHandoffContext, address: Destination) =>
    hash([context.cartId, normalizeHandoffDestination(address)]);

function readMarker(context: CheckoutHandoffContext): Marker | undefined {
    try {
        const value = JSON.parse(sessionStorage.getItem(storageKey(context)) || 'null');

        if (typeof value?.fingerprint === 'string' && typeof value.pending === 'boolean') {
            return value;
        }
    } catch {
        // Storage can be unavailable in embedded or private checkouts.
    }
}

function saveMarker(context: CheckoutHandoffContext, marker: Marker) {
    try {
        sessionStorage.setItem(storageKey(context), JSON.stringify(marker));
    } catch {
        // The saved checkout and handoff remain available for recovery.
    }
}

// The shopper can leave checkout before clicking Continue. Record the verified
// assignment itself, without retaining the recipient, street or contact data.
export function rememberDealer(context: CheckoutHandoffContext, address: Destination) {
    if (address.address1) {
        saveMarker(context, { fingerprint: fingerprint(context, address), pending: true });
    }
}

export function reviewedDealer(context: CheckoutHandoffContext, marker: Marker) {
    if (marker.fingerprint && readMarker(context)?.fingerprint === marker.fingerprint) {
        saveMarker(context, { fingerprint: marker.fingerprint, pending: false });
    }
}

// Reuse the publisher's first read for older checkouts. Attribution outages
// must not stall unrelated carts or generate another network request.
async function wasActive(prior: Promise<boolean> | void) {
    if (!prior) {
        return false;
    }

    let timer: number | undefined;

    try {
        return await Promise.race([
            prior,
            new Promise<boolean>((resolve) => {
                timer = window.setTimeout(() => resolve(false), 1500);
            }),
        ]);
    } finally {
        window.clearTimeout(timer);
    }
}

export async function getDealerRecovery(
    context: CheckoutHandoffContext,
    shipments: Consignment[],
    message: string,
    prior: Promise<boolean> | void,
) {
    const marker = readMarker(context);
    const deliveries = shipments.filter((shipment) => !shipment.selectedPickupOption);
    const marked = deliveries.find(({ shippingAddress }) => hasDealerCompany(shippingAddress));
    const hasNote = stripFFLFromCheckoutNotes(message) !== message;
    const legacy =
        !marker && !marked && deliveries.length > 0 && (hasNote || (await wasActive(prior)));
    // A cart-level signal cannot identify which half of a split shipment was the dealer.
    const inferred = marked || (legacy && deliveries.length === 1 ? deliveries[0] : undefined);
    const id = inferred
        ? fingerprint(context, inferred.shippingAddress)
        : marker?.fingerprint || '';
    const matches = (address?: Destination) =>
        hasDealerCompany(address) ||
        Boolean(id && address?.address1 && fingerprint(context, address) === id);
    const pending =
        marker?.pending ||
        legacy ||
        hasNote ||
        deliveries.some(({ shippingAddress }) => matches(shippingAddress));

    return { fingerprint: id, matches, pending };
}

export async function recoverOrdinaryShipping(
    service: CheckoutService,
    context: CheckoutHandoffContext,
    prior: Promise<boolean> | void,
    current: () => boolean,
) {
    const shipments = () => service.getState().data.getConsignments() || [];
    const message = () => service.getState().data.getCheckout()?.customerMessage || '';
    const recovery = await getDealerRecovery(context, shipments(), message(), prior);
    const stale = (shipment: Consignment) =>
        !shipment.selectedPickupOption && recovery.matches(shipment.shippingAddress);

    if (!current() || !recovery.pending) {
        return recovery;
    }

    if (recovery.fingerprint) {
        saveMarker(context, { fingerprint: recovery.fingerprint, pending: true });
    }

    for (const { id } of shipments().filter(stale)) {
        if (!current()) {
            return recovery;
        }

        if (shipments().some((shipment) => shipment.id === id && stale(shipment))) {
            // eslint-disable-next-line no-await-in-loop -- Each deletion changes the next checkout version.
            await service.deleteConsignment(id);
        }
    }

    if (!current()) {
        return recovery;
    }

    const customerMessage = stripFFLFromCheckoutNotes(message());

    if (shipments().some(stale)) {
        throw new Error('Could not remove the former dealer shipment.');
    }

    if (customerMessage !== message()) {
        await service.updateCheckout({ customerMessage });
    }

    if (current() && (message() !== customerMessage || shipments().some(stale))) {
        throw new Error('Could not verify the updated shipping details.');
    }

    return recovery;
}
