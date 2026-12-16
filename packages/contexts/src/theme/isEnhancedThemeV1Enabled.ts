import { type StoreConfig } from '@bigcommerce/checkout-sdk/essential';

export const isEnhancedThemeV1Enabled = (config?: StoreConfig): boolean => {
    return (
        config?.checkoutSettings?.checkoutUserExperienceSettings?.enhancedCheckoutThemeV1 ?? false
    );
};
