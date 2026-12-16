import { type Address, type CheckoutSelectors } from '@bigcommerce/checkout-sdk';

import { pickupCartSignature } from '../pickup/pickup';

import { isSameConsignmentDestination } from './fflConsignmentCoordinator';
import { lineItemId as normalizeLineItemId } from './lineItemId';

export interface FflShippingConfirmation {
    address: Partial<Address>;
    cartId: string;
    cartSignature: string;
    customerIdentityKey: string;
    itemIds: string[];
    license: string;
}

export const fflShippingCompanyErrorMessage =
    'We could not confirm the FFL number in your shipping address. Please reselect your dealer in Shipping and try again.';

export const getCustomerIdentityKey = (customer?: { id: number; isGuest: boolean }): string =>
    customer ? `${customer.isGuest ? 'guest' : 'customer'}:${customer.id}` : 'customer:none';

const fflLicensePattern = /\d-\d{2}-\d{3}-\d{2}-[A-Z0-9]{2}-\d{5}/i;
const fullFflLicense = new RegExp(`^${fflLicensePattern.source}$`, 'i');
const companyLicenseSuffix = new RegExp(`(?: - ${fflLicensePattern.source})+$`, 'i');

export const isFullFflLicense = (license: unknown): license is string =>
    typeof license === 'string' && fullFflLicense.test(license);

// BigCommerce can add a prior order's destinations to a newly created customer account.
// Match only the company formats we emit, including a license without a company name.
export const hasDealerCompany = (address?: { company?: string }): boolean => {
    const company = address?.company?.trim();

    return !!company && (isFullFflLicense(company) || companyLicenseSuffix.test(company));
};

export const formatFflShippingCompany = (company: string | undefined, license: string): string => {
    const name = company?.trim().replace(companyLicenseSuffix, '').trim() || '';

    return !name || isFullFflLicense(name) ? license : `${name} - ${license}`;
};

export const isFflShippingConfirmed = (
    state: CheckoutSelectors | undefined,
    confirmation: FflShippingConfirmation,
): boolean => {
    const data = state?.data;
    const cart = data?.getCart();
    const customer = data?.getCustomer();
    const consignments = data?.getConsignments() || [];
    const { address, cartId, cartSignature, customerIdentityKey, itemIds, license } = confirmation;

    if (
        !cart ||
        !customer ||
        cart.id !== cartId ||
        data?.getCheckout()?.id !== cartId ||
        pickupCartSignature(cart) !== cartSignature ||
        getCustomerIdentityKey(customer) !== customerIdentityKey ||
        itemIds.length === 0 ||
        !isFullFflLicense(license)
    ) {
        return false;
    }

    const activeIds = new Set(
        cart.lineItems.physicalItems.map(({ id }) => normalizeLineItemId(id)),
    );

    return itemIds.every((itemId) => {
        const owners = consignments.filter(({ lineItemIds }) =>
            lineItemIds.some((id) => normalizeLineItemId(id) === itemId),
        );
        const [owner] = owners;
        const company = owner?.shippingAddress?.company;

        return (
            activeIds.has(itemId) &&
            owners.length === 1 &&
            !owner.selectedPickupOption &&
            !!company &&
            company === formatFflShippingCompany(company, license) &&
            isSameConsignmentDestination(owner.shippingAddress, address)
        );
    });
};
