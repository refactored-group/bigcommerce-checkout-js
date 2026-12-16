import { type Address } from '@bigcommerce/checkout-sdk';
import React, { useEffect, useState } from 'react';

import { useCapabilities, useExtensions } from '@bigcommerce/checkout/contexts';
import { getLanguageService } from '@bigcommerce/checkout/locale';

import { isEqualAddress } from '../address';
import { needsBusinessAddressChoice } from '../checkout/paymentDelivery';
import { CustomError } from '../common/error';

import { useShipping } from './hooks/useShipping';
import isUsingMultiShipping from './isUsingMultiShipping';
import MultiShippingForm, { type MultiShippingFormValues } from './MultiShippingForm';
import SingleShippingForm, { type SingleShippingFormValues } from './SingleShippingForm';

export interface ShippingFormProps {
    orderCommentDraft?: string;
    onOrderCommentChange?(value: string): void;
    cartHasChanged: boolean;
    isBillingSameAsShipping: boolean;
    isMultiShippingMode: boolean;
    isInitialValueLoaded: boolean;
    onCreateAccount(): void;
    onMultiShippingSubmit(values: MultiShippingFormValues): void;
    onSignIn(): void;
    onSingleShippingSubmit(values: SingleShippingFormValues): void;
    onUnhandledError(error: Error): void;
    setIsMultishippingMode(isMultiShippingMode: boolean): void;
}

const ShippingForm = ({
    cartHasChanged,
    isBillingSameAsShipping,
    isMultiShippingMode,
    onMultiShippingSubmit,
    onOrderCommentChange,
    orderCommentDraft,
    onSingleShippingSubmit,
    onUnhandledError,
    isInitialValueLoaded,
    setIsMultishippingMode,
}: ShippingFormProps) => {
    const {
        cart,
        consignments,
        countries,
        customer,
        customerMessage,
        getFields,
        hasMultiShippingEnabled,
        isNoCountriesErrorOnCheckoutEnabled,
        methodId,
        shippingAddress,
    } = useShipping();
    const [chosen, setChosen] = useState<Address>();
    const unreviewed =
        needsBusinessAddressChoice(customer, shippingAddress) &&
        !isEqualAddress(shippingAddress, chosen);

    const {
        extensionState: { shippingFormRenderTimestamp },
    } = useExtensions();
    const {
        userJourney: { hasAddressLabel },
    } = useCapabilities();

    useEffect(() => {
        if (shippingFormRenderTimestamp) {
            const isMultiShippingMode =
                !!cart &&
                !!consignments &&
                hasMultiShippingEnabled &&
                isUsingMultiShipping(consignments, cart.lineItems);

            setIsMultishippingMode(isMultiShippingMode);
        }
    }, [shippingFormRenderTimestamp]);

    useEffect(() => {
        if (isInitialValueLoaded && countries.length === 0 && isNoCountriesErrorOnCheckoutEnabled) {
            onUnhandledError(
                new CustomError({
                    name: 'no_countries_available',
                    message: getLanguageService().translate(
                        'shipping.no_countries_available_message',
                    ),
                    title: getLanguageService().translate(
                        'shipping.no_countries_available_heading',
                    ),
                }),
            );
        }
    }, [isInitialValueLoaded, countries.length]);

    const getMultiShippingForm = () => {
        return (
            <MultiShippingForm
                cartHasChanged={cartHasChanged}
                customerMessage={customerMessage}
                defaultCountryCode={shippingAddress?.countryCode}
                onOrderCommentChange={onOrderCommentChange}
                onSubmit={onMultiShippingSubmit}
                onUnhandledError={onUnhandledError}
                orderCommentDraft={orderCommentDraft}
            />
        );
    };

    if (isInitialValueLoaded && countries.length === 0 && isNoCountriesErrorOnCheckoutEnabled) {
        return null;
    }

    return isMultiShippingMode ? (
        getMultiShippingForm()
    ) : (
        <SingleShippingForm
            cartHasChanged={cartHasChanged}
            customerMessage={customerMessage}
            getFields={getFields}
            hasAddressLabel={hasAddressLabel}
            isBillingSameAsShipping={isBillingSameAsShipping}
            isInitialValueLoaded={isInitialValueLoaded}
            methodId={methodId}
            onOrderCommentChange={onOrderCommentChange}
            onSavedAddressSelect={setChosen}
            onSubmit={onSingleShippingSubmit}
            onUnhandledError={onUnhandledError}
            orderCommentDraft={orderCommentDraft}
            shippingAddress={unreviewed ? undefined : shippingAddress}
            shippingFormRenderTimestamp={shippingFormRenderTimestamp}
        />
    );
};

export default ShippingForm;
