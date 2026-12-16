import { type CheckoutService } from '@bigcommerce/checkout-sdk';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { SUPPORTED_METHODS } from '../../customer';
import loadCategoryEligibility from '../pickup/loadCategoryEligibility';
import PickupController from '../pickup/PickupController';
import resolvePickupZip from '../pickup/resolvePickupZip';

import { type DeliverySession } from './useDeliverySession';

export const hasExpressSession = (service: CheckoutService) => {
    const { data } = service.getState();

    return Boolean(
        data
            .getCheckout()
            ?.payments?.some(({ providerId }) => SUPPORTED_METHODS.includes(providerId)) ||
            data.getPaymentProviderCustomer()?.stripeLinkAuthenticationState,
    );
};

export function usePickup(
    service: CheckoutService,
    session: DeliverySession | undefined,
    onConfirmed: () => void,
) {
    const [controller, setController] = useState<PickupController>();
    const [change, setChange] = useState(0);
    const callbacks = useRef<Array<() => void>>([]);
    const confirm = useRef(onConfirmed);

    confirm.current = onConfirmed;

    // The old Shipping form must unmount and cancel debounced writes before pickup takes over.
    useLayoutEffect(() => {
        callbacks.current.splice(0).forEach((resolve) => resolve());
    }, [change]);

    const sessionToken = session?.current;

    useEffect(() => {
        if (!session) {
            setController(undefined);

            return;
        }

        const { current, storeHash, change: patch, coordinator, settings, log } = session;
        let cancelWait: (() => void) | undefined;
        const pickup = new PickupController({
            isEnabled: () =>
                settings?.enable_in_store_pickup === true && !hasExpressSession(service),
            resolveZip: (zip, signal) => resolvePickupZip(storeHash, zip, signal),
            eligibility: (cart, signal) => loadCategoryEligibility(storeHash, cart, signal),
            coordinator,
            getState: () => service.getState(),
            updateCheckout: (body) =>
                current()
                    ? service.updateCheckout(body)
                    : Promise.reject(new Error('Delivery changed.')),
            log,
            onChange: () =>
                new Promise<void>((resolve) => {
                    if (!current()) {
                        resolve();

                        return;
                    }

                    callbacks.current.push(resolve);
                    setChange((n) => n + 1);
                }),
            onRequireDelivery: () => patch({ confirmed: false, confirmation: undefined }),
            onConfirmed: () => {
                if (current() && pickup.isReady()) {
                    patch({
                        confirmed: true,
                        selectedFFL: null,
                        routing: undefined,
                        shopper: undefined,
                        confirmation: undefined,
                        dealerItemIds: undefined,
                    });
                    confirm.current();
                }
            },
            onShipping: () =>
                patch({
                    confirmed: false,
                    selectedFFL: null,
                    routing: undefined,
                    shopper: undefined,
                    confirmation: undefined,
                    dealerItemIds: undefined,
                }),
            settleShipping: () =>
                new Promise<void>((resolve, reject) => {
                    const finish = (error?: Error) => {
                        window.clearTimeout(timer);
                        unsubscribe();
                        cancelWait = undefined;

                        if (error) {
                            reject(error);
                        } else {
                            resolve();
                        }
                    };
                    const check = () => {
                        if (!current()) {
                            finish(new Error('Delivery changed.'));
                        } else if (!service.getState().statuses.isPending()) {
                            finish();
                        }
                    };
                    // SDK subscribe can notify synchronously, before it returns its disposer.
                    let subscribed = false;
                    const unsubscribe = service.subscribe(() => {
                        if (subscribed) {
                            check();
                        }
                    });

                    subscribed = true;

                    const timer = window.setTimeout(
                        () => finish(new Error('Shipping is still updating. Please try again.')),
                        15000,
                    );

                    cancelWait = () => finish(new Error('Delivery changed.'));
                    check();
                }),
        });

        setController(pickup);
        pickup.observe(false);

        return () => {
            pickup.dispose();
            cancelWait?.();
            callbacks.current.splice(0).forEach((resolve) => resolve());
        };
    }, [service, sessionToken]);

    useEffect(() => {
        controller?.observe(false);
    });

    return controller;
}
