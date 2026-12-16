import { type Address, type Cart, type CheckoutService } from '@bigcommerce/checkout-sdk';
import { useEffect, useRef, useState } from 'react';

import getFflLineItems from '../../shipping/getFflLineItems';
import { createCheckoutHandoffClient } from '../dealer/checkoutHandoff';
import { recoverOrdinaryShipping, rememberDealer, reviewedDealer } from '../dealer/dealerRecovery';
import {
    createFflConsignmentCoordinator,
    type FflConsignmentCoordinator,
    synchronizeCheckoutHandoffPresence,
} from '../dealer/fflConsignmentCoordinator';
import { type FflShippingConfirmation, getCustomerIdentityKey } from '../dealer/fflShippingCompany';
import { type DealerSelectionData } from '../dealer/types';
import { type ConfirmedAmmoRoutingSession } from '../dealer/utils';
import { fetchCheckoutStoreSettings } from '../loadCheckoutStoreSettings';
import { hasNativePickup, pickupCartSignature } from '../pickup/pickup';

interface Selection {
    confirmed: boolean;
    review?: string;
    confirmation?: FflShippingConfirmation;
    selectedFFL?: DealerSelectionData | null;
    shopper?: Address;
    routing?: ConfirmedAmmoRoutingSession;
    draft?: string;
    includeDealer: boolean;
    subscription: boolean;
    addressReviewPending?: boolean;
    manualShipping?: boolean;
    dealerItemIds?: string[];
}

export interface DeliverySession extends Selection {
    key: string;
    storeHash: string;
    items: Awaited<ReturnType<typeof getFflLineItems>>;
    managed: boolean;
    coordinator: FflConsignmentCoordinator;
    settings?: Awaited<ReturnType<typeof fetchCheckoutStoreSettings>>;
    formerDealer?(address?: Partial<Address>): boolean;
    finishRecovery?(): void;
    current(): boolean;
    change(patch: Partial<Selection>): void;
    log(error: Error): void;
}

export const deliveryKey = (store: string, cart: Cart | undefined, identity: string) =>
    JSON.stringify([store, pickupCartSignature(cart), identity]);

function createCoordinator(service: CheckoutService, log: (error: Error) => void) {
    return createFflConsignmentCoordinator({
        createConsignments: service.createConsignments,
        updateConsignment: service.updateConsignment,
        assignItemsToAddress: service.assignItemsToAddress,
        deleteConsignment: service.deleteConsignment,
        unassignItemsToAddress: service.unassignItemsToAddress,
        getState: () => service.getState(),
        handoffClient: createCheckoutHandoffClient(`https://${process.env.HOST}`),
        onHandoffError: log,
        onDealerAssignment: (cartId, address) => {
            const data = service.getState().data;
            const storeHash = data.getConfig()?.storeProfile.storeHash;

            if (storeHash && data.getCart()?.id === cartId) {
                rememberDealer({ cartId, storeHash }, address);
            }
        },
        refreshCheckout: (id) =>
            service.loadCheckout(id, {
                params: {
                    include: [
                        'cart.lineItems.physicalItems.categoryNames',
                        'cart.lineItems.digitalItems.categoryNames',
                    ] as any,
                },
            }),
    });
}

export function useDeliverySession(
    service: CheckoutService,
    key: string,
    log: (error: Error) => void,
) {
    const [session, setSession] = useState<DeliverySession>();
    const [failure, setFailure] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const coordinator = useRef<FflConsignmentCoordinator>();
    const previous = useRef<{ cart: string; identity: string }>();

    useEffect(() => {
        const queue = createCoordinator(service, log);

        coordinator.current = queue;

        return () => queue.dispose();
    }, [service]);

    useEffect(() => {
        const queue = coordinator.current;
        const { data } = service.getState();
        const cart = data.getCart();
        const identity = getCustomerIdentityKey(data.getCustomer());
        const storeHash = data.getConfig()?.storeProfile.storeHash || '';
        let active = true;
        const current = () => {
            const latest = service.getState().data;

            return (
                active &&
                key ===
                    deliveryKey(
                        latest.getConfig()?.storeProfile.storeHash || '',
                        latest.getCart(),
                        getCustomerIdentityKey(latest.getCustomer()),
                    )
            );
        };

        if (!queue || !cart) {
            return;
        }

        const changedCustomer =
            previous.current?.cart === cart.id && previous.current.identity !== identity;
        const load = async () => {
            const physical = cart.lineItems.physicalItems.length > 0;
            const [items, settings] = await Promise.all([
                physical
                    ? getFflLineItems(storeHash, cart)
                    : Promise.resolve<DeliverySession['items']>([[], [], []]),
                physical
                    ? fetchCheckoutStoreSettings(storeHash).catch((error: Error) => {
                          if (current()) {
                              log(error);
                          }

                          return undefined;
                      })
                    : undefined,
                queue.suspendShipping(),
            ]);

            if (!current()) {
                return;
            }

            const managed = Boolean(items[1].length || items[2].length);
            const consignments = service.getState().data.getConsignments();

            const context = { cartId: cart.id, storeHash };
            const prior = synchronizeCheckoutHandoffPresence(queue, cart, storeHash, managed);
            const recovery =
                !managed && physical && !hasNativePickup(consignments)
                    ? await recoverOrdinaryShipping(service, context, prior, current)
                    : undefined;

            if (
                managed &&
                !hasNativePickup(consignments) &&
                (changedCustomer || (data.getCustomer()?.isGuest && consignments?.length))
            ) {
                const result = await queue.clearAll(cart.id);

                if (!current()) {
                    return;
                }

                if (result.status !== 'fulfilled') {
                    throw new Error('Could not reset the prior delivery selection.');
                }

                await Promise.all([
                    service.loadShippingAddressFields(),
                    service.loadShippingOptions(),
                ]);
            }

            if (!current()) {
                return;
            }

            previous.current = { cart: cart.id, identity };
            queue.resumeShipping();
            setSession({
                key,
                storeHash,
                coordinator: queue,
                items,
                managed,
                settings,
                current,
                log,
                confirmed: false,
                addressReviewPending: recovery?.pending,
                formerDealer: recovery?.matches,
                finishRecovery: recovery?.pending
                    ? () => reviewedDealer(context, recovery)
                    : undefined,
                includeDealer: false,
                subscription: true,
                change: (patch) => {
                    if (current()) {
                        setSession((old) =>
                            old?.current === current ? { ...old, ...patch } : old,
                        );
                    }
                },
            });
        };

        setFailure(undefined);
        void load().catch((error: Error) => {
            if (current()) {
                log(error);
                setFailure(key);
            }
        });

        return () => {
            active = false;
            queue.supersedePendingShipping();
        };
    }, [service, key, attempt]);

    return {
        session: session?.key === key && session.current() ? session : undefined,
        failed: failure === key,
        retry: () => setAttempt((n) => n + 1),
    };
}
