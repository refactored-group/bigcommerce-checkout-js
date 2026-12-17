import React, { createContext, type MutableRefObject, type ReactNode, useRef } from 'react';

import { type AddressFormValues } from '../address';

interface BillingDraft {
    source: AddressFormValues;
    edited: AddressFormValues;
}

export const BillingDraftContext = createContext<MutableRefObject<BillingDraft | undefined> | null>(
    null,
);

// The checkout keeps this mounted while the shopper reviews Shipping.
export function BillingDraftProvider({ children }: { children: ReactNode }) {
    const draft = useRef<BillingDraft>();

    return <BillingDraftContext.Provider value={draft}>{children}</BillingDraftContext.Provider>;
}
