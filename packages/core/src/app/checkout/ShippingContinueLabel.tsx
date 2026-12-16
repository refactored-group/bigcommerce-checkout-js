import React from 'react';

import { useThemeContext } from '@bigcommerce/checkout/contexts';
import { TranslatedString } from '@bigcommerce/checkout/locale';

export default function ShippingContinueLabel() {
    const { enhancedThemeV1 } = useThemeContext();

    return (
        <TranslatedString
            id={enhancedThemeV1 ? 'common.continue_to_payment_action' : 'common.continue_action'}
        />
    );
}
