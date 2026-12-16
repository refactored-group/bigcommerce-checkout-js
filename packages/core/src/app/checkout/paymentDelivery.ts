import { type Address, type CheckoutSelectors, type Customer } from '@bigcommerce/checkout-sdk';

import stripFFLFromCheckoutNotes from '../order/stripFFLFromCheckoutNotes';
import hasSelectedShippingOptions from '../shipping/hasSelectedShippingOptions';

import { isSameCheckoutHandoffDestination } from './dealer/checkoutHandoff';
import { hasDealerCompany, isFflShippingConfirmed } from './dealer/fflShippingCompany';
import { lineItemId } from './dealer/lineItemId';
import { type DeliverySession } from './hooks/useDeliverySession';
import { hasNativePickup } from './pickup/pickup';
import type PickupController from './pickup/PickupController';

// A guest order converted to an account can leave an unmarked business in
// the address book. It is still a valid choice, but never proof of intent.
export function needsBusinessAddressChoice(
    customer?: Pick<Customer, 'isGuest'>,
    address?: Pick<Address, 'company'>,
) {
    return customer?.isGuest === false && Boolean(address?.company?.trim());
}

export function needsShippingReview(state: CheckoutSelectors) {
    // Older guest carts can retain an unmarked business after the handoff
    // expires. Require Continue, but keep legitimate business addresses editable.
    return Boolean(
        state.data
            .getConsignments()
            ?.some(({ shippingAddress }) => shippingAddress?.company?.trim()),
    );
}

// Keep the reviewed shipping details in memory only. Never rewrite the note at payment.
export function deliveryReview({ data }: CheckoutSelectors): string {
    const shipments = (data.getConsignments() || []).map((shipment) => {
        const {
            shippingAddress: address,
            selectedShippingOption: rate,
            selectedPickupOption: pickup,
        } = shipment;

        return JSON.stringify([
            shipment.lineItemIds.map(String).sort(),
            rate?.id,
            rate?.type,
            pickup?.pickupMethodId,
            address?.firstName,
            address?.lastName,
            address?.company,
            address?.address1,
            address?.address2,
            address?.city,
            address?.stateOrProvinceCode || address?.stateOrProvince,
            address?.countryCode,
            address?.postalCode,
            address?.phone,
        ]);
    });

    return JSON.stringify([shipments.sort(), data.getCheckout()?.customerMessage || '']);
}

export function checkPaymentDelivery(
    state: CheckoutSelectors,
    session: DeliverySession | undefined,
    managed: boolean,
    pickup: boolean,
    controller?: PickupController,
): boolean {
    if (!session?.current()) {
        return false;
    }

    const shipments = state.data.getConsignments() || [];

    const cart = state.data.getCart();

    if (!cart) {
        return false;
    }

    if (!cart.lineItems.physicalItems.length) {
        return !managed && !pickup;
    }

    if (!hasSelectedShippingOptions(shipments) || pickup !== hasNativePickup(shipments)) {
        return false;
    }

    if (!managed && !pickup) {
        const message = state.data.getCheckout()?.customerMessage || '';

        if (
            stripFFLFromCheckoutNotes(message) !== message ||
            shipments.some(
                ({ shippingAddress }) =>
                    hasDealerCompany(shippingAddress) || session.formerDealer?.(shippingAddress),
            )
        ) {
            return false;
        }
    }

    if (
        (managed || pickup || session.addressReviewPending || needsShippingReview(state)) &&
        !session.confirmed
    ) {
        return false;
    }

    if (session.confirmed && session.review !== deliveryReview(state)) {
        return false;
    }

    if (pickup) {
        return Boolean(controller?.isReady(state));
    }

    // Express returns can have a rate and a complete-looking address. Require
    // the items confirmed in Shipping even when company suffixes are disabled.
    const required = session.items[1];
    const assigned = session.confirmation?.itemIds ?? session.dealerItemIds;
    const selected = session.selectedFFL;

    // An explicit empty assignment is emitted by Shipping for permitted manual
    // routes. A wallet return with no Shipping decision has no assignment at all.
    if (
        required.length &&
        (!managed ||
            !assigned ||
            (!assigned.length &&
                (!session.manualShipping ||
                    session.items[0].some((item) => item.ffl_type === 'nfa'))))
    ) {
        return false;
    }

    if (assigned?.length) {
        if (
            !managed ||
            !selected?.fflID ||
            !required.every(({ id }) => assigned.includes(lineItemId(id)))
        ) {
            return false;
        }

        for (const id of assigned) {
            const owners = shipments.filter(({ lineItemIds }) =>
                lineItemIds.some((item) => lineItemId(item) === id),
            );

            if (
                owners.length !== 1 ||
                !isSameCheckoutHandoffDestination(owners[0].shippingAddress, selected)
            ) {
                return false;
            }
        }
    }

    return (
        !session.confirmation ||
        (session.selectedFFL?.fflID === session.confirmation.license &&
            isFflShippingConfirmed(state, session.confirmation))
    );
}
