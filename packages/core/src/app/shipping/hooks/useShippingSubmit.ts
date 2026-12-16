import { useLayoutEffect, useRef } from 'react';

import { CHECKOUT_CUSTOMER_MESSAGE_MAX_LENGTH } from '../../order/composeFFLCheckoutNotes';
import stripFFLFromCheckoutNotes from '../../order/stripFFLFromCheckoutNotes';

interface ShippingSubmission {
    customerMessage: string;
    orderCommentDraft?: string;
    updateCheckout(body: { customerMessage: string }): Promise<unknown>;
    navigateNextStep(same: boolean): void;
    onUnhandledError(error: Error): void;
}

// Single, multiple and provider-driven shipping share the same Continue action.
export function useShippingSubmit(options: ShippingSubmission) {
    const pending = useRef(false);
    const active = useRef(false);
    const latest = useRef(options);

    latest.current = options;

    useLayoutEffect(() => {
        active.current = true;

        return () => {
            active.current = false;
        };
    }, []);

    return async (value: string, saveAddresses?: (current: () => boolean) => Promise<boolean>) => {
        if (pending.current || !active.current) {
            return;
        }

        const message = stripFFLFromCheckoutNotes(value);
        const current = () =>
            active.current &&
            (latest.current.orderCommentDraft === undefined ||
                latest.current.orderCommentDraft === value);

        pending.current = true;

        try {
            if (message.length > CHECKOUT_CUSTOMER_MESSAGE_MAX_LENGTH) {
                throw new Error(
                    `Shorten your order comment to ${CHECKOUT_CUSTOMER_MESSAGE_MAX_LENGTH} characters or fewer.`,
                );
            }

            if (!current()) {
                return;
            }

            const same = saveAddresses ? await saveAddresses(current) : false;

            if (current() && latest.current.customerMessage !== message) {
                await latest.current.updateCheckout({ customerMessage: message });
            }

            if (current()) {
                latest.current.navigateNextStep(same);
            }
        } catch (error) {
            if (active.current) {
                latest.current.onUnhandledError(
                    error instanceof Error ? error : new Error('Could not save shipping details.'),
                );
            }
        } finally {
            pending.current = false;
        }
    };
}
