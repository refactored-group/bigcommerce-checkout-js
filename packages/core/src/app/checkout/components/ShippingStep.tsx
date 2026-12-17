import type { Cart, Consignment } from '@bigcommerce/checkout-sdk/essential';
import React, { lazy } from 'react';

import { useCheckout, useThemeContext } from '@bigcommerce/checkout/contexts';
import { TranslatedString } from '@bigcommerce/checkout/locale';
import { AddressFormSkeleton, LazyContainer } from '@bigcommerce/checkout/ui';

import { retry } from '../../common/utility';
import { type ShippingProps, ShippingSummary } from '../../shipping';
import { shouldShowMultiShippingToggle } from '../../shipping/utils';
import CheckoutStep from '../CheckoutStep';
import type CheckoutStepType from '../CheckoutStepType';
import { type DeliverySession } from '../hooks/useDeliverySession';
import { pickupAddress } from '../pickup/pickup';
import { type default as PickupController } from '../pickup/PickupController';
import PickupShipping, { FulfillmentChoice } from '../pickup/PickupShipping';

const DealerShipping = lazy(() =>
    retry(() => import(/* webpackChunkName: "dealer-shipping" */ '../dealer/DealerShipping')),
);

const Shipping = lazy(() =>
    retry(
        () =>
            import(
                /* webpackChunkName: "shipping" */
                '../../shipping/Shipping'
            ),
    ),
);

export interface ShippingStepProps extends ShippingProps {
    cart?: Cart;
    delivery?: DeliverySession;
    pickupController?: PickupController;
    offerPickup?: boolean;
    consignments: Consignment[];
    onEdit(type: CheckoutStepType): void;
    onExpanded(type: CheckoutStepType): void;
}

const ShippingStep: React.FC<ShippingStepProps> = ({
    step,
    cartHasChanged,
    delivery,
    pickupController,
    offerPickup,
    cart,
    consignments,
    isBillingSameAsShipping,
    isMultiShippingMode,
    onEdit,
    onExpanded,
    navigateNextStep,
    onCreateAccount,
    onReady,
    onSignIn,
    onToggleMultiShipping,
    onUnhandledError,
    setIsMultishippingMode,
}) => {
    const { enhancedThemeV1 } = useThemeContext();
    const {
        selectedState: { checkout, config },
    } = useCheckout(({ data }) => ({
        checkout: data.getCheckout(),
        config: data.getConfig(),
    }));

    if (!cart || !checkout || !config) {
        return null;
    }

    const dealer = delivery?.managed && (delivery.items[1].length > 0 || delivery.subscription);
    const activePickup = pickupController?.isPickup();
    const choice = pickupController?.state.choices.find(
        ({ id }) => id === consignments[0]?.selectedPickupOption?.pickupMethodId,
    );
    const shouldShowHeaderAction =
        !activePickup &&
        !dealer &&
        enhancedThemeV1 &&
        checkout &&
        config &&
        shouldShowMultiShippingToggle(checkout, config, cart);

    const headerAction = shouldShowHeaderAction ? (
        <span className="body-cta" data-test="shipping-mode-toggle">
            <TranslatedString
                id={isMultiShippingMode ? 'shipping.ship_to_single' : 'shipping.ship_to_multi'}
            />
        </span>
    ) : null;

    return (
        <CheckoutStep
            {...step}
            headerAction={headerAction}
            heading={<TranslatedString id="shipping.shipping_heading" />}
            key={step.type}
            onEdit={onEdit}
            onExpanded={onExpanded}
            summary={
                activePickup && choice ? (
                    <div className="staticConsignment">
                        <strong>
                            <TranslatedString id="pickup.summary_heading" />
                        </strong>
                        <div>
                            {choice.location.label} — {choice.displayName}
                        </div>
                        <div>{pickupAddress(choice.location)}</div>
                    </div>
                ) : (
                    <ShippingSummary
                        cart={cart}
                        consignments={consignments}
                        isMultiShippingMode={isMultiShippingMode}
                    />
                )
            }
        >
            <LazyContainer loadingSkeleton={<AddressFormSkeleton />}>
                {activePickup && pickupController && delivery ? (
                    <PickupShipping
                        customerMessage={checkout.customerMessage}
                        onConfirm={(message) => pickupController.confirm(message)}
                        onOrderCommentChange={(draft) => delivery.change({ draft })}
                        onRetry={() => {
                            void pickupController.refresh();
                        }}
                        onSearch={() => {
                            void pickupController.search();
                        }}
                        onSelect={(id) => pickupController.chooseMethod(id)}
                        onShipping={(message) => pickupController.chooseShipping(message)}
                        onZipChange={(zip) => pickupController.setZip(zip)}
                        orderCommentDraft={delivery.draft}
                        pickup={pickupController.state}
                        showOrderComments={config.checkoutSettings.enableOrderComments}
                    />
                ) : (
                    <>
                        {offerPickup && pickupController && (
                            <FulfillmentChoice
                                disabled={pickupController.state.transitioning}
                                intent="shipping"
                                onChange={(intent) => {
                                    if (intent === 'pickup') {
                                        void pickupController
                                            .choosePickup(delivery?.draft)
                                            .catch(onUnhandledError);
                                    }
                                }}
                            />
                        )}
                        {dealer && delivery ? (
                            <DealerShipping
                                cartHasChanged={cartHasChanged}
                                clearConfirmedAmmoRoutingSession={() =>
                                    delivery.change({ routing: undefined, shopper: undefined })
                                }
                                confirmAmmoRoutingSession={(routing) =>
                                    delivery.change({
                                        routing,
                                        shopper: routing.confirmedCustomerAddress,
                                    })
                                }
                                confirmedAmmoRoutingSession={delivery.routing}
                                customerAddressSelection={delivery.shopper}
                                fflConsignmentCoordinator={delivery.coordinator}
                                fflConsignmentItems={delivery.items[1].map(({ id, quantity }) => ({
                                    itemId: id,
                                    quantity,
                                }))}
                                fflProducts={delivery.items[0]}
                                fflToOrderComments={delivery.includeDealer}
                                isMultiShippingMode={true}
                                navigateNextStep={navigateNextStep}
                                onConfirmedItems={(
                                    dealerItemIds,
                                    manualShipping = false,
                                    restoredShopper,
                                ) =>
                                    delivery.change({
                                        dealerItemIds,
                                        manualShipping,
                                        ...(enhancedThemeV1 &&
                                            restoredShopper && { shopper: restoredShopper }),
                                    })
                                }
                                onCreateAccount={onCreateAccount}
                                onHandoffError={delivery.log}
                                onOrderCommentChange={(draft) => delivery.change({ draft })}
                                onReady={onReady}
                                onSignIn={onSignIn}
                                onToggleMultiShipping={onToggleMultiShipping}
                                onUnhandledError={onUnhandledError}
                                orderCommentDraft={delivery.draft}
                                selectedFFL={delivery.selectedFFL}
                                setCustomerAddressSelection={(shopper) =>
                                    delivery.change({ shopper })
                                }
                                setFFLtoOrderComments={(includeDealer) =>
                                    delivery.change({ includeDealer })
                                }
                                setIsMultishippingMode={setIsMultishippingMode}
                                setSelectedFFL={(selectedFFL) =>
                                    delivery.change({
                                        selectedFFL,
                                        confirmed: false,
                                        confirmation: undefined,
                                    })
                                }
                                setWithAmmoSubscription={(subscription) =>
                                    delivery.change({ subscription })
                                }
                                settings={delivery.settings}
                                stateRestrictedConsignmentItems={delivery.items[2].map(
                                    ({ id, quantity }) => ({ itemId: id, quantity }),
                                )}
                                step={step}
                                storeHash={delivery.storeHash}
                            />
                        ) : (
                            <Shipping
                                cartHasChanged={cartHasChanged}
                                isBillingSameAsShipping={isBillingSameAsShipping}
                                isMultiShippingMode={isMultiShippingMode}
                                navigateNextStep={navigateNextStep}
                                onCreateAccount={onCreateAccount}
                                onOrderCommentChange={(draft) => delivery?.change({ draft })}
                                onReady={onReady}
                                onSignIn={onSignIn}
                                onToggleMultiShipping={onToggleMultiShipping}
                                onUnhandledError={onUnhandledError}
                                orderCommentDraft={delivery?.draft}
                                setIsMultishippingMode={setIsMultishippingMode}
                                step={step}
                            />
                        )}
                    </>
                )}
            </LazyContainer>
        </CheckoutStep>
    );
};

export default ShippingStep;
