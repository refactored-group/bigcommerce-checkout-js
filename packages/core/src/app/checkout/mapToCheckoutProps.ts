import { type CheckoutSelectors, type CustomError } from '@bigcommerce/checkout-sdk/essential';
import { createSelector } from 'reselect';

import { type CheckoutContextProps } from '@bigcommerce/checkout/contexts';

import { EMPTY_ARRAY } from '../common/utility';

import { type WithCheckoutProps } from './Checkout';
import { getCustomerIdentityKey } from './dealer/fflShippingCompany';
import getCheckoutStepStatuses from './getCheckoutStepStatuses';
import { deliveryKey } from './hooks/useDeliverySession';

export default function mapToCheckoutProps({
    checkoutService,
    checkoutState,
}: CheckoutContextProps): WithCheckoutProps {
    const { data, errors, statuses } = checkoutState;
    const { promotions = EMPTY_ARRAY } = data.getCheckout() || {};
    const submitOrderError = errors.getSubmitOrderError() as CustomError;
    const {
        checkoutSettings: {
            guestCheckoutEnabled: isGuestEnabled = false,
            checkoutUserExperienceSettings = {
                walletButtonsOnTop: false,
                floatingLabelEnabled: false,
            },
        } = {},
        links: {
            loginLink: loginUrl = '',
            createAccountLink: createAccountUrl = '',
            cartLink: cartUrl = '',
        } = {},
        displaySettings: { hidePriceFromGuests: isPriceHiddenFromGuests = false } = {},
    } = data.getConfig() || {};

    const subscribeToConsignmentsSelector = createSelector(
        ({ checkoutService: { subscribe } }: CheckoutContextProps) => subscribe,
        (subscribe) => (subscriber: (state: CheckoutSelectors) => void) => {
            return subscribe(subscriber, ({ data: { getConsignments } }) => getConsignments());
        },
    );

    const walletButtonsOnTopFlag = checkoutUserExperienceSettings?.walletButtonsOnTop ?? false;

    return {
        deliverySessionKey: deliveryKey(
            data.getConfig()?.storeProfile.storeHash || '',
            data.getCart(),
            getCustomerIdentityKey(data.getCustomer()),
        ),
        billingAddress: data.getBillingAddress(),
        cart: data.getCart(),
        clearError: checkoutService.clearError,
        data,
        consignments: data.getConsignments(),
        hasCartChanged: submitOrderError && submitOrderError.type === 'cart_changed', // TODO: Need to clear the error once it's displayed
        isGuestEnabled,
        isLoadingCheckout: statuses.isLoadingCheckout(),
        isPending: statuses.isPending(),
        isPersistingB2BMetadata: statuses.isPersistingB2BMetadata(),
        isPriceHiddenFromGuests,
        isShowingWalletButtonsOnTop: walletButtonsOnTopFlag,
        loadCheckout: checkoutService.loadCheckout,
        loadPaymentMethodByIds: checkoutService.loadPaymentMethodByIds,
        loginUrl,
        cartUrl,
        createAccountUrl,
        promotions,
        subscribeToConsignments: subscribeToConsignmentsSelector({
            checkoutService,
            checkoutState,
        }),
        subscribeToLogin: (subscriber) =>
            checkoutService.subscribe(subscriber, ({ data: { getCustomer } }) => {
                const customer = getCustomer();

                return customer
                    ? `${customer.isGuest ? 'guest' : 'customer'}:${customer.id}`
                    : 'customer:none';
            }),
        steps: data.getCheckout() ? getCheckoutStepStatuses(checkoutState) : EMPTY_ARRAY,
    };
}
