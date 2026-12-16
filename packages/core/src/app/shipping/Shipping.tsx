import { type CustomerAddress } from '@bigcommerce/checkout-sdk';
import { noop } from 'lodash';
import React, { useCallback, useEffect, useState } from 'react';

import { useCapabilities } from '@bigcommerce/checkout/contexts';
import { TranslatedString } from '@bigcommerce/checkout/locale';
import { AddressFormSkeleton, ConfirmationModal } from '@bigcommerce/checkout/ui';

import {
    AddressType,
    decodeAddressLabel,
    getShouldSaveAddress,
    isEqualAddress,
    mapAddressFromFormValues,
    setDefaultAddress,
} from '../address';
import { useBillingDestinations } from '../checkout/billingDestinations';
import type CheckoutStepStatus from '../checkout/CheckoutStepStatus';

import { useShipping } from './hooks/useShipping';
import { useShippingSubmit } from './hooks/useShippingSubmit';
import { type MultiShippingFormValues } from './MultiShippingForm';
import ShippingForm from './ShippingForm';
import ShippingHeader from './ShippingHeader';
import { type SingleShippingFormValues } from './SingleShippingForm';
import StripeShipping from './stripeUPE/StripeShipping';

export interface ShippingProps {
    orderCommentDraft?: string;
    onOrderCommentChange?(value: string): void;
    isBillingSameAsShipping: boolean;
    cartHasChanged: boolean;
    isMultiShippingMode: boolean;
    step: CheckoutStepStatus;
    onCreateAccount(): void;
    onToggleMultiShipping(): void;
    onReady?(): void;
    onUnhandledError(error: Error): void;
    onSignIn(): void;
    navigateNextStep(isBillingSameAsShipping: boolean): void;
    setIsMultishippingMode(isMultiShippingMode: boolean): void;
}

function Shipping({
    cartHasChanged,
    orderCommentDraft,
    onOrderCommentChange,
    navigateNextStep,
    onCreateAccount,
    onReady = noop,
    onSignIn,
    onUnhandledError = noop,
    onToggleMultiShipping = noop,
    isMultiShippingMode,
    isBillingSameAsShipping,
    setIsMultishippingMode,
    step,
}: ShippingProps) {
    const [isInitializing, setIsInitializing] = useState(true);
    const [isMultiShippingUnavailableModalOpen, setIsMultiShippingUnavailableModalOpen] =
        useState(false);

    const {
        billingAddress,
        customerMessage,
        cartHasPromotionalItems,
        consignments,
        countries,
        customer,
        deleteConsignments,
        loadShippingAddressFields,
        loadBillingAddressFields,
        loadShippingOptions,
        methodId,
        shippingAddress,
        shouldRenderStripeForm,
        shouldShowMultiShipping,
        updateCheckout,
        updateShippingAddress,
        updateBillingAddress,
    } = useShipping();
    const destinations = useBillingDestinations();
    const {
        shipping: { restrictManualAddressEntry },
        userJourney: { hasCompanyAddressBook, hasAddressLabel },
    } = useCapabilities();
    const decode = (address: CustomerAddress) => decodeAddressLabel(address, hasAddressLabel);

    useEffect(() => {
        const initializeShipping = async () => {
            try {
                await Promise.all([
                    loadShippingAddressFields(),
                    loadShippingOptions(),
                    loadBillingAddressFields(),
                ]);

                if (hasCompanyAddressBook) {
                    await setDefaultAddress({
                        type: AddressType.Shipping,
                        currentAddress: shippingAddress,
                        addresses: customer.addresses,
                        decode,
                        updateAddress: updateShippingAddress,
                    });
                }

                if (cartHasPromotionalItems && isMultiShippingMode) {
                    setIsMultiShippingUnavailableModalOpen(true);
                }

                onReady();
            } catch (error) {
                if (error instanceof Error) {
                    onUnhandledError(error);
                }
            } finally {
                setIsInitializing(false);
            }
        };

        void initializeShipping();
    }, []);

    const handleMultiShippingModeSwitch = useCallback(async () => {
        try {
            setIsInitializing(true);

            if (isMultiShippingMode && consignments.length) {
                await updateShippingAddress(consignments[0].shippingAddress);

                if (hasCompanyAddressBook) {
                    await setDefaultAddress({
                        type: AddressType.Shipping,
                        currentAddress: consignments[0].shippingAddress,
                        addresses: customer.addresses,
                        decode,
                        updateAddress: updateShippingAddress,
                    });
                }
            } else {
                await deleteConsignments();
            }
        } catch (error) {
            if (error instanceof Error) {
                onUnhandledError(error);
            }
        } finally {
            setIsInitializing(false);
        }

        onToggleMultiShipping();
    }, [
        isMultiShippingMode,
        consignments,
        hasCompanyAddressBook,
        customer,
        decode,
        updateShippingAddress,
        deleteConsignments,
        onUnhandledError,
        onToggleMultiShipping,
    ]);

    const handleSwitchToSingleShipping = useCallback(async () => {
        setIsMultiShippingUnavailableModalOpen(false);
        await handleMultiShippingModeSwitch();
    }, []);

    const submit = useShippingSubmit({
        customerMessage,
        orderCommentDraft,
        updateCheckout,
        navigateNextStep,
        onUnhandledError,
    });
    const handleSingleShippingSubmit = (values: SingleShippingFormValues) =>
        submit(values.orderComment, async (current) => {
            const updated =
                values.shippingAddress && mapAddressFromFormValues(values.shippingAddress);

            if (
                !isEqualAddress(updated, shippingAddress) ||
                getShouldSaveAddress(shippingAddress) !== getShouldSaveAddress(updated)
            ) {
                await updateShippingAddress(updated || {});
            }

            const reuse =
                current() && values.billingSameAsShipping && destinations.latest.current.allowReuse;

            if (
                reuse &&
                updated &&
                !hasRemoteBillingFn(methodId) &&
                !isEqualAddress(updated, billingAddress)
            ) {
                await updateBillingAddress(updated);
            }

            return reuse && destinations.latest.current.allowReuse;
        });
    const handleMultiShippingSubmit = (values: MultiShippingFormValues) =>
        submit(values.orderComment);

    function hasRemoteBillingFn(methodId?: string) {
        const PAYMENT_METHOD_VALID = ['amazonpay'];

        return PAYMENT_METHOD_VALID.some((method) => method === methodId);
    }

    if (shouldRenderStripeForm && !customer.email && countries.length > 0) {
        return (
            <StripeShipping
                cartHasChanged={cartHasChanged}
                isBillingSameAsShipping={isBillingSameAsShipping}
                isInitialValueLoaded={!isInitializing}
                isInitializing={isInitializing}
                isLoading={isInitializing}
                isMultiShippingMode={isMultiShippingMode}
                onMultiShippingChange={handleMultiShippingModeSwitch}
                onOrderCommentChange={onOrderCommentChange}
                onSubmit={handleSingleShippingSubmit}
                onUnhandledError={onUnhandledError}
                orderCommentDraft={orderCommentDraft}
                step={step}
            />
        );
    }

    // Show warning message when restrictManualAddressEntry is true and no addresses are available
    const hasAddresses = customer?.addresses && customer?.addresses.length > 0;
    const showWarningMessage = restrictManualAddressEntry && !hasAddresses;

    if (showWarningMessage) {
        return (
            <div className="no-addresses-warning body-regular">
                <TranslatedString id="shipping.no_shipping_addresses_warning" />
            </div>
        );
    }

    return (
        // An offscreen form can accept autofill before Formik resets its initial values.
        <AddressFormSkeleton isLoading={isInitializing}>
            <div className="checkout-form">
                <ConfirmationModal
                    action={handleSwitchToSingleShipping}
                    actionButtonLabel={<TranslatedString id="common.ok_action" />}
                    headerId="shipping.multishipping_unavailable_action"
                    isModalOpen={isMultiShippingUnavailableModalOpen}
                    messageId="shipping.checkout_switched_to_single_shipping"
                    shouldShowCloseButton={false}
                />
                <ShippingHeader
                    cartHasPromotionalItems={cartHasPromotionalItems}
                    isMultiShippingMode={isMultiShippingMode}
                    onMultiShippingChange={handleMultiShippingModeSwitch}
                    shouldShowMultiShipping={shouldShowMultiShipping}
                />
                <ShippingForm
                    cartHasChanged={cartHasChanged}
                    isBillingSameAsShipping={isBillingSameAsShipping}
                    isInitialValueLoaded={!isInitializing}
                    isMultiShippingMode={isMultiShippingMode}
                    onCreateAccount={onCreateAccount}
                    onMultiShippingSubmit={handleMultiShippingSubmit}
                    onOrderCommentChange={onOrderCommentChange}
                    onSignIn={onSignIn}
                    onSingleShippingSubmit={handleSingleShippingSubmit}
                    onUnhandledError={onUnhandledError}
                    orderCommentDraft={orderCommentDraft}
                    setIsMultishippingMode={setIsMultishippingMode}
                />
            </div>
        </AddressFormSkeleton>
    );
}

export default Shipping;
