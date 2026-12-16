import { type Address, type Consignment } from '@bigcommerce/checkout-sdk';
import { createContext, useContext, useRef } from 'react';

import { isSameConsignmentDestination } from './dealer/fflConsignmentCoordinator';
import { hasDealerCompany } from './dealer/fflShippingCompany';

interface Destinations {
    managed?: boolean;
    reviewed?: boolean;
    pickup?: boolean;
    consignments?: Consignment[];
    dealerItemIds?: string[];
    shopper?: Address;
    formerDealer?(address?: Partial<Address>): boolean;
}

export function getBillingDestinations({
    managed = false,
    reviewed = false,
    pickup = false,
    consignments = [],
    dealerItemIds,
    shopper,
    formerDealer,
}: Destinations) {
    const isDealer = (address?: Partial<Address>) =>
        hasDealerCompany(address) || Boolean(formerDealer?.(address));

    // An older guest cart can have only an unmarked business left. Give it
    // the same blank start as an unchosen saved address. A company alone
    // never warrants deleting a shipment or rejecting a typed destination.
    const canPrefillShipping = (address: Partial<Address> | undefined, guest: boolean) =>
        !isDealer(address) &&
        (managed || pickup || reviewed || !guest || !address?.company?.trim());

    const canOffer = (shipment: Consignment) => {
        if (pickup || shipment.selectedPickupOption || isDealer(shipment.shippingAddress)) {
            return false;
        }

        if (!managed) {
            return true;
        }

        // A restored or unallocated consignment does not establish shopper ownership.
        return Boolean(
            dealerItemIds &&
                shipment.lineItemIds.length &&
                shipment.lineItemIds.every((id) => !dealerItemIds.includes(id)) &&
                isSameConsignmentDestination(shipment.shippingAddress, shopper),
        );
    };
    const blocked = consignments.filter((shipment) => !canOffer(shipment));
    const isDeliveryOnly = (address?: Partial<Address>) =>
        isDealer(address) ||
        Boolean(
            address?.address1 &&
                blocked.some((shipment) =>
                    isSameConsignmentDestination(shipment.shippingAddress, address),
                ),
        );

    return {
        allowReuse: !managed && !pickup && !blocked.length && consignments.length < 2,
        canOffer,
        canPrefillShipping,
        isDealer,
        isDeliveryOnly,
    };
}

export const BillingDestinationContext = createContext(getBillingDestinations({}));

export function useBillingDestinations() {
    const policy = useContext(BillingDestinationContext);
    const latest = useRef(policy);

    latest.current = policy;

    return { ...policy, latest };
}
