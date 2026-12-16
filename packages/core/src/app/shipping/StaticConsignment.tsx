import { type Consignment } from '@bigcommerce/checkout-sdk';
import React, { type FunctionComponent, memo } from 'react';

import { TranslatedString } from '@bigcommerce/checkout/locale';
import {
    isPayPalFastlaneAddress,
    PoweredByPayPalFastlaneLabel,
    usePayPalFastlaneAddress,
} from '@bigcommerce/checkout/paypal-fastlane-integration';

import { AddressType, StaticAddress } from '../address';

import { StaticShippingOption } from './shippingOption';
import './StaticConsignment.scss';

interface StaticConsignmentProps {
    consignment: Consignment;
}

const StaticConsignment: FunctionComponent<StaticConsignmentProps> = ({ consignment }) => {
    const { paypalFastlaneAddresses } = usePayPalFastlaneAddress();

    const {
        shippingAddress: address,
        selectedShippingOption,
        comparisonShippingCost,
    } = consignment;
    const showPayPalFastlaneAddressLabel = isPayPalFastlaneAddress(
        address,
        paypalFastlaneAddresses,
    );

    return (
        <div className="staticConsignment">
            {consignment.selectedPickupOption && (
                <strong>
                    <TranslatedString id="pickup.summary_heading" />
                </strong>
            )}
            <StaticAddress address={address} type={AddressType.Shipping} />

            {showPayPalFastlaneAddressLabel && <PoweredByPayPalFastlaneLabel />}

            {selectedShippingOption && !consignment.selectedPickupOption && (
                <div>
                    <div className="shippingOption shippingOption--alt shippingOption--selected">
                        <StaticShippingOption
                            displayAdditionalInformation={false}
                            method={selectedShippingOption}
                            shippingCostAfterDiscount={comparisonShippingCost}
                        />
                    </div>
                </div>
            )}
        </div>
    );
};

export default memo(StaticConsignment);
