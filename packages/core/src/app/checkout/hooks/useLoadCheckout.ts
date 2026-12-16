import { type CheckoutInitialState } from '@bigcommerce/checkout-sdk';
import { useEffect, useRef, useState } from 'react';

import { useCheckout, useExtensions } from '@bigcommerce/checkout/contexts';

import { yieldToMain } from '../../common/utility';

export const useLoadCheckout = (checkoutId: string, initialState?: CheckoutInitialState) => {
    const {
        checkoutService,
        checkoutState: { data },
    } = useCheckout(() => undefined);
    const { extensionService } = useExtensions();
    const [loadedId, setLoadedId] = useState(() => (data.getCheckout() ? checkoutId : undefined));
    const [attempt, setAttempt] = useState(0);
    const [loadError, setError] = useState<Error>();
    const firstId = useRef(checkoutId);
    const isLoadingCheckout = loadedId !== checkoutId;

    useEffect(() => {
        if (!isLoadingCheckout) {
            return;
        }

        let active = true;
        let timer: number | undefined;

        setError(undefined);
        setLoadedId(undefined);

        const load = async (number: number): Promise<void> => {
            try {
                if (initialState && checkoutId === firstId.current && !attempt) {
                    await yieldToMain();

                    if (!active) {
                        return;
                    }

                    await checkoutService.hydrateInitialState(initialState);
                } else {
                    await Promise.all([
                        checkoutService.loadCheckout(checkoutId, {
                            params: {
                                include: [
                                    'cart.lineItems.physicalItems.categoryNames',
                                    'cart.lineItems.digitalItems.categoryNames',
                                ] as any, // The SDK does not export its include enum.
                            },
                        }),
                        extensionService.loadExtensions(),
                    ]);
                }

                if (active) {
                    setLoadedId(checkoutId);
                }
            } catch {
                if (!active) {
                    return;
                }

                if (number >= 3 || (initialState && !attempt)) {
                    setError(new Error('Checkout could not load. Please try again.'));

                    return;
                }

                timer = window.setTimeout(
                    () => {
                        void load(number + 1);
                    },
                    number ** 2 * 1000,
                );
            }
        };

        void load(1);

        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [checkoutId, attempt, isLoadingCheckout]);

    return { isLoadingCheckout, loadError, retry: () => setAttempt((value) => value + 1) };
};
