import {
    type Address,
    type Cart,
    type CheckoutParams,
    type CheckoutSelectors,
    type CheckoutStoreSelector,
    type Consignment,
    type EmbeddedCheckoutMessenger,
    type EmbeddedCheckoutMessengerOptions,
    type FlashMessage,
    type PaymentMethod,
    type Promotion,
    type RequestOptions,
} from '@bigcommerce/checkout-sdk/essential';
import classNames from 'classnames';
import { find, findIndex } from 'lodash';
import React, {
    type ReactElement,
    type ReactNode,
    useCallback,
    useEffect,
    useRef,
    useState,
} from 'react';

import {
    type AnalyticsContextProps,
    type ExtensionContextProps,
    useCapabilities,
    useCheckout,
    withExtension,
} from '@bigcommerce/checkout/contexts';
import {
    assignTopLocation,
    reloadLocation,
    replaceLocation,
    replaceTopLocation,
    setTopLocationHref,
} from '@bigcommerce/checkout/dom-utils';
import { type ErrorLogger } from '@bigcommerce/checkout/error-handling-utils';
import { withLanguage, type WithLanguageProps } from '@bigcommerce/checkout/locale';
import { CheckoutPageSkeleton, OrderConfirmationPageSkeleton } from '@bigcommerce/checkout/ui';
import {
    CannotCreatePersonalAccountSessionStorage,
    isExperimentEnabledWithOptIn,
    navigateToOrderConfirmation as navigateToOrderConfirmationUtility,
} from '@bigcommerce/checkout/utility';

import { withAnalytics } from '../analytics';
import { EmptyCartMessage } from '../cart';
import { withCheckout } from '../checkout';
import { CustomError, ErrorModal, isCustomError, isErrorWithType } from '../common/error';
import { type CustomerSignOutEvent, CustomerViewType } from '../customer';
import { getSupportedMethodIds } from '../customer/getSupportedMethods';
import { SubscribeSessionStorage } from '../customer/SubscribeSessionStorage';
import { useCreateAccount } from '../customer/useCreateAccount';
import { type EmbeddedCheckoutStylesheet, isEmbedded } from '../embeddedCheckout';
import { hasSelectedShippingOptions, isUsingMultiShipping } from '../shipping';
import { ShippingOptionExpiredError } from '../shipping/shippingOption';

import { BillingDestinationContext, getBillingDestinations } from './billingDestinations';
import { BillingDraftProvider } from './BillingDraftProvider';
import type CheckoutStepStatus from './CheckoutStepStatus';
import CheckoutStepType from './CheckoutStepType';
import type CheckoutSupport from './CheckoutSupport';
import {
    BillingStep,
    CartSummary,
    CheckoutHeader,
    CustomerStep,
    PaymentStep,
    ShippingStep,
} from './components';
import {
    fflShippingCompanyErrorMessage,
    type FflShippingConfirmation,
    isFflShippingConfirmed,
} from './dealer/fflShippingCompany';
import { deleteCartOnExit } from './deleteCartOnExit';
import { getInitialBillingSameAsShipping } from './getInitialBillingSameAsShipping';
import useB2BToken from './hooks/useB2BToken';
import { useDeliverySession } from './hooks/useDeliverySession';
import { hasExpressSession, usePickup } from './hooks/usePickup';
import { mapCheckoutComponentErrorMessage } from './mapErrorMessage';
import mapToCheckoutProps from './mapToCheckoutProps';
import { checkPaymentDelivery, deliveryReview, needsShippingReview } from './paymentDelivery';
import { hasNativePickup } from './pickup/pickup';
import { shouldShowShippingOptionExpiredError } from './shouldShowShippingOptionExpiredError';

const BUYER_PORTAL_RECEIPT_URL_TEMPLATE = '/#/invoice?receiptId={receiptId}';

export interface CheckoutProps {
    checkoutId: string;
    containerId: string;
    data?: CheckoutStoreSelector;
    embeddedStylesheet: EmbeddedCheckoutStylesheet;
    embeddedSupport: CheckoutSupport;
    errorLogger: ErrorLogger;
    enhancedThemeV1?: boolean;
    createEmbeddedMessenger(options: EmbeddedCheckoutMessengerOptions): EmbeddedCheckoutMessenger;
}

export interface CheckoutState {
    activeStepType?: CheckoutStepType;
    isBillingSameAsShipping: boolean;
    customerViewType?: CustomerViewType;
    defaultStepType?: CheckoutStepType;
    error?: Error;
    flashMessages?: FlashMessage[];
    isMultiShippingMode: boolean;
    isCartEmpty: boolean;
    isRedirecting: boolean;
    hasSelectedShippingOptions: boolean;
    isSubscribed: boolean;
    buttonConfigs: PaymentMethod[];
}

export interface WithCheckoutProps {
    deliverySessionKey: string;
    billingAddress?: Address;
    cart?: Cart;
    consignments?: Consignment[];
    data: CheckoutStoreSelector;
    error?: Error;
    hasCartChanged: boolean;
    flashMessages?: FlashMessage[];
    isGuestEnabled: boolean;
    isLoadingCheckout: boolean;
    isPending: boolean;
    isPersistingB2BMetadata: boolean;
    isPriceHiddenFromGuests: boolean;
    isShowingWalletButtonsOnTop: boolean;
    loginUrl: string;
    cartUrl: string;
    createAccountUrl: string;
    promotions?: Promotion[];
    steps: CheckoutStepStatus[];
    clearError(error?: Error): void;
    loadCheckout(id: string, options?: RequestOptions<CheckoutParams>): Promise<CheckoutSelectors>;
    loadPaymentMethodByIds(methodIds: string[]): Promise<CheckoutSelectors>;
    subscribeToLogin(subscriber: (state: CheckoutSelectors) => void): () => void;
    subscribeToConsignments(subscriber: (state: CheckoutSelectors) => void): () => void;
}

type CheckoutPageProps = CheckoutProps &
    WithCheckoutProps &
    WithLanguageProps &
    AnalyticsContextProps &
    ExtensionContextProps;

const Checkout = ({
    createAccountUrl,
    deliverySessionKey,
    createEmbeddedMessenger,
    embeddedSupport,
    billingAddress,
    consignments,
    cart,
    data,
    errorLogger,
    isGuestEnabled,
    isShowingWalletButtonsOnTop,
    hasCartChanged,
    clearError,
    error,
    steps,
    analyticsTracker,
    loginUrl,
    language,
    cartUrl,
    isPending,
    isPersistingB2BMetadata,
    isPriceHiddenFromGuests,
    containerId,
    embeddedStylesheet,
    loadPaymentMethodByIds,
    subscribeToConsignments,
    enhancedThemeV1,
}: CheckoutPageProps): ReactElement => {
    const capabilities = useCapabilities();
    const {
        userJourney: { requiresB2BToken, quoteConfig, invoiceConfig },
        orderConfirmation: { cannotCreatePersonalAccount, invoiceRedirect },
    } = capabilities;
    const { fetchB2BToken } = useB2BToken();
    const { checkoutService } = useCheckout(() => undefined);

    const [state, setState] = useState<CheckoutState>({
        isBillingSameAsShipping: true,
        isCartEmpty: false,
        isRedirecting: false,
        isMultiShippingMode: false,
        hasSelectedShippingOptions: false,
        isSubscribed: false,
        buttonConfigs: [],
    });

    useEffect(() => {
        if (quoteConfig?.id || invoiceRedirect) {
            return deleteCartOnExit(checkoutService);
        }
    }, []);

    const {
        session: delivery,
        failed,
        retry,
    } = useDeliverySession(checkoutService, deliverySessionKey, (error) => errorLogger.log(error));
    const pickupController = usePickup(checkoutService, delivery, () => {
        delivery?.change({ review: deliveryReview(checkoutService.getState()) });
        setState((prev) => ({ ...prev, isBillingSameAsShipping: false }));
        navigateToStep(enhancedThemeV1 ? CheckoutStepType.Payment : CheckoutStepType.Billing);
    });
    const pickup = pickupController?.isPickup() || hasNativePickup(consignments);
    const managed = Boolean(
        delivery?.managed && (delivery.items[1].length || delivery.subscription),
    );
    const destinations = getBillingDestinations({
        managed,
        pickup,
        consignments,
        shopper: delivery?.shopper,
        formerDealer: delivery?.formerDealer,
        reviewed: delivery?.confirmed,
        dealerItemIds: delivery?.confirmation?.itemIds ?? delivery?.dealerItemIds,
    });
    const reviewBusiness =
        !managed &&
        !pickup &&
        !delivery?.confirmed &&
        (delivery?.addressReviewPending || needsShippingReview(checkoutService.getState()));

    // Choosing a home address can immediately restore a rate. Keep the form
    // open until the shopper has reviewed it and clicked Continue.
    useEffect(() => {
        if (reviewBusiness && delivery && !delivery.addressReviewPending) {
            delivery.change({ addressReviewPending: true });
        }
    }, [delivery, reviewBusiness]);

    const requiresShipping =
        reviewBusiness ||
        (!managed &&
            !pickup &&
            consignments?.some(({ shippingAddress }) => destinations.isDealer(shippingAddress))) ||
        ((managed || pickup) && !delivery?.confirmed) ||
        (pickup && !pickupController?.isReady());
    const blockEarlyWallets = !delivery || managed || pickup || requiresShipping;
    const shippingRequired = steps.some(
        (step) => step.type === CheckoutStepType.Shipping && step.isRequired,
    );
    const forceShipping = requiresShipping && shippingRequired;

    // Initialize refs 1/2
    const stepsRef = useRef<CheckoutStepStatus[]>(steps);
    const embeddedMessenger = useRef<EmbeddedCheckoutMessenger>();
    const stateRef = useRef<{
        hasSelectedShippingOptions: boolean;
        activeStepType?: CheckoutStepType;
        defaultStepType?: CheckoutStepType;
    }>({
        hasSelectedShippingOptions: state.hasSelectedShippingOptions,
    });

    const navigateToStep = useCallback(
        (type: CheckoutStepType, options?: { isDefault?: boolean }): void => {
            const target =
                type === CheckoutStepType.Billing && enhancedThemeV1
                    ? CheckoutStepType.Payment
                    : type;
            const step = find(stepsRef.current, { type: target });

            if (!step) {
                return;
            }

            if (state.activeStepType === step.type) {
                return;
            }

            if (options && options.isDefault) {
                setState((prevState) => ({
                    ...prevState,
                    defaultStepType: step.type,
                }));
            } else {
                // TODO: setting activeStepType here is causing significant delay in rendering guest shopper form
                // When converting functional component, we should set activeStepType before rendering <CheckoutPage />
                // This would be done in the next ticket
                setState((prevState) => ({
                    ...prevState,
                    activeStepType: step.type,
                }));
            }

            if (error) {
                clearError(error);
            }
        },
        [state.activeStepType, error, clearError, enhancedThemeV1],
    );

    const navigateToNextIncompleteStep = useCallback(
        (options?: { isDefault?: boolean }): void => {
            const activeStepIndex = findIndex(stepsRef.current, { isActive: true });
            const activeStep = activeStepIndex >= 0 && stepsRef.current[activeStepIndex];

            if (!activeStep) {
                return;
            }

            const previousStep = stepsRef.current[Math.max(activeStepIndex - 1, 0)];

            if (previousStep) {
                analyticsTracker.trackStepCompleted(previousStep.type);
            }

            navigateToStep(activeStep.type, options);
        },
        [analyticsTracker, navigateToStep],
    );

    const handleToggleMultiShipping = useCallback((): void => {
        setState((prevState) => ({
            ...prevState,
            isMultiShippingMode: !prevState.isMultiShippingMode,
        }));
    }, []);

    const navigateToOrderConfirmation = useCallback((orderId?: number): void => {
        analyticsTracker.trackStepCompleted(stepsRef.current[stepsRef.current.length - 1].type);

        if (embeddedMessenger.current) {
            embeddedMessenger.current.postComplete();
        }

        SubscribeSessionStorage.removeSubscribeStatus();

        setState((prevState) => ({ ...prevState, isRedirecting: true }));

        const b2bContext = checkoutService.getState().data.getB2BContext();

        if (invoiceRedirect && b2bContext?.receiptId) {
            const { links: { siteLink = '' } = {} } = data.getConfig() || {};
            const receiptUrlTemplate =
                invoiceConfig?.receiptUrlTemplate ?? BUYER_PORTAL_RECEIPT_URL_TEMPLATE;

            replaceLocation(
                `${siteLink}${receiptUrlTemplate.replace('{receiptId}', b2bContext.receiptId)}`,
            );

            return;
        }

        CannotCreatePersonalAccountSessionStorage.setCannotCreatePersonalAccount(
            cannotCreatePersonalAccount,
        );

        void navigateToOrderConfirmationUtility(orderId);
    }, []);

    const checkEmbeddedSupport = useCallback(
        (methodIds: string[]): boolean => {
            return embeddedSupport.isSupported(...methodIds);
        },
        [embeddedSupport],
    );

    const setCustomerViewType = useCallback(
        (customerViewType: CustomerViewType): void => {
            if (customerViewType === CustomerViewType.CreateAccount && isEmbedded()) {
                if (window.top) {
                    replaceTopLocation(createAccountUrl);
                }

                return;
            }

            navigateToStep(CheckoutStepType.Customer);
            setState((prevState) => ({ ...prevState, customerViewType }));
        },
        [createAccountUrl, navigateToStep],
    );

    const handleCartChangedError = useCallback((): void => {
        navigateToStep(CheckoutStepType.Shipping);
    }, [navigateToStep]);

    const handleConsignmentsUpdated = ({ data, statuses }: CheckoutSelectors): void => {
        const {
            hasSelectedShippingOptions: prevHasSelectedShippingOptions,
            activeStepType,
            defaultStepType,
        } = stateRef.current;

        const newHasSelectedShippingOptions = hasSelectedShippingOptions(
            data.getConsignments() || [],
        );

        const isDefaultStepPaymentOrBilling =
            !activeStepType &&
            (defaultStepType === CheckoutStepType.Payment ||
                defaultStepType === CheckoutStepType.Billing);

        const isShippingStepFinished =
            findIndex(stepsRef.current, { type: CheckoutStepType.Shipping }) <
                findIndex(stepsRef.current, { type: activeStepType }) ||
            isDefaultStepPaymentOrBilling;

        // During initialization we may intentionally delete the old dealer
        // shipment. No shopper quote has been accepted in this session yet.
        if (
            delivery?.current() &&
            !forceShipping &&
            shouldShowShippingOptionExpiredError({
                prevHasSelectedShippingOptions,
                newHasSelectedShippingOptions,
                isShippingStepFinished,
                isSigningOut: statuses.isSigningOut(),
            })
        ) {
            navigateToStep(CheckoutStepType.Shipping);
            setState((prevState) => ({ ...prevState, error: new ShippingOptionExpiredError() }));
        }

        setState((prevState) => ({
            ...prevState,
            hasSelectedShippingOptions: newHasSelectedShippingOptions,
        }));
    };

    const handleCloseErrorModal = useCallback((): void => {
        setState((prevState) => ({ ...prevState, error: undefined }));
    }, []);

    const handleExpanded = useCallback((type: CheckoutStepType): void => {
        analyticsTracker.trackStepViewed(type);
    }, []);

    const handleError = useCallback((error: Error): void => {
        if (isErrorWithType(error) && error.type === 'empty_cart') {
            setState((prevState) => ({ ...prevState, error }));

            return;
        }

        errorLogger.log(error);

        if (embeddedMessenger.current) {
            embeddedMessenger.current.postError(error);
        }
    }, []);

    const handleSignInError = useCallback(
        (error: Error): void => {
            const checkoutSettings = checkoutService.getState().data.getConfig()?.checkoutSettings;

            if (
                isExperimentEnabledWithOptIn(
                    checkoutSettings,
                    'CHECKOUT-10495.login_without_cart_on_checkout',
                ) &&
                isErrorWithType(error) &&
                error.type === 'checkout_not_available'
            ) {
                checkoutService.clearError(error);
                setState((prevState) => ({
                    ...prevState,
                    error: Object.assign(new Error(error.message), {
                        type: 'sign_in_cart_unavailable',
                    }),
                }));

                return;
            }

            handleError(error);
        },
        [handleError],
    );

    const getCloseErrorModalHandler = (action: string) => {
        switch (action) {
            case 'reload':
                return reloadWindow;

            case 'cart_page':
                return () => setTopLocationHref(cartUrl);

            default:
                return handleCloseErrorModal;
        }
    };

    const handleUnhandledError = useCallback((error: Error): void => {
        handleError(error);

        // For errors that are not caught and handled by child components, we
        // handle them here by displaying a generic error modal to the shopper.
        setState((prevState) => ({ ...prevState, error }));
    }, []);

    const handleEditStep = useCallback(
        (type: CheckoutStepType): void => {
            if (type === CheckoutStepType.Shipping) {
                delivery?.change({
                    confirmed: false,
                    confirmation: undefined,
                    dealerItemIds: undefined,
                    manualShipping: false,
                });
            }

            navigateToStep(type);
        },
        [delivery, navigateToStep],
    );

    const handleReady = useCallback((): void => {
        navigateToNextIncompleteStep({ isDefault: true });
    }, [navigateToNextIncompleteStep]);

    const handleNewsletterSubscription = useCallback((subscribed: boolean): void => {
        setState((prevState) => ({ ...prevState, isSubscribed: subscribed }));
    }, []);

    const handleSignOut = useCallback(
        ({ isCartEmpty }: CustomerSignOutEvent): void => {
            if (isPriceHiddenFromGuests && window.top) {
                setTopLocationHref(cartUrl);

                return;
            }

            if (embeddedMessenger.current) {
                embeddedMessenger.current.postSignedOut();
            }

            if (isGuestEnabled) {
                setCustomerViewType(CustomerViewType.Guest);
            }

            if (isCartEmpty) {
                setState((prevState) => ({ ...prevState, isCartEmpty: true }));

                if (!isEmbedded() && window.top) {
                    assignTopLocation(loginUrl);

                    return;
                }
            } else if (capabilities.customer.reloadPageAfterSignIn) {
                reloadLocation();

                return;
            }

            navigateToStep(CheckoutStepType.Customer);
        },
        [
            loginUrl,
            cartUrl,
            isPriceHiddenFromGuests,
            isGuestEnabled,
            setCustomerViewType,
            navigateToStep,
        ],
    );

    const handleShippingNextStep = (same: boolean, confirmation?: FflShippingConfirmation) => {
        if (!delivery?.current() || pickup) {
            return;
        }

        if (
            confirmation &&
            (delivery.selectedFFL?.fflID !== confirmation.license ||
                !isFflShippingConfirmed(checkoutService.getState(), confirmation))
        ) {
            handleUnhandledError(new Error(fflShippingCompanyErrorMessage));

            return;
        }

        if (
            !managed &&
            checkoutService
                .getState()
                .data.getConsignments()
                ?.some(({ shippingAddress }) => destinations.isDealer(shippingAddress))
        ) {
            handleUnhandledError(new Error('Please enter your own shipping address to continue.'));

            return;
        }

        delivery.finishRecovery?.();

        const isBillingSameAsShipping = destinations.allowReuse && same;

        delivery.change({
            confirmed: true,
            addressReviewPending: false,
            confirmation,
            review: deliveryReview(checkoutService.getState()),
        });
        setState((prev) => ({ ...prev, isBillingSameAsShipping }));

        if (isBillingSameAsShipping) {
            navigateToNextIncompleteStep();
        } else {
            navigateToStep(enhancedThemeV1 ? CheckoutStepType.Payment : CheckoutStepType.Billing);
        }
    };

    const handleBillingSameAsShippingChange = useCallback(
        (isBillingSameAsShipping: boolean): void => {
            setState((prev) => ({ ...prev, isBillingSameAsShipping }));
        },
        [],
    );

    // The billing step has no same-as-shipping checkbox, so re-derive the flag
    // from the just-saved addresses; read them at call time as the props
    // captured before the billing update are stale.
    const handleBillingNextStep = useCallback((): void => {
        const { data: currentData } = checkoutService.getState();

        setState((prev) => ({
            ...prev,
            isBillingSameAsShipping: getInitialBillingSameAsShipping({
                allowReuse: destinations.allowReuse,
                billingAddress: currentData.getBillingAddress(),
                shippingAddress: currentData.getShippingAddress(),
                defaultValue: prev.isBillingSameAsShipping,
            }),
        }));

        navigateToNextIncompleteStep();
    }, [checkoutService, navigateToNextIncompleteStep, destinations.allowReuse]);

    const handleCustomerAuthenticated = useCallback((): void => {
        if (capabilities.customer.reloadPageAfterSignIn) {
            reloadLocation();

            return;
        }

        navigateToNextIncompleteStep();
    }, [navigateToNextIncompleteStep]);

    const handleShippingSignIn = useCallback((): void => {
        setCustomerViewType(CustomerViewType.Login);
    }, [setCustomerViewType]);

    const showCreateAccountForm = useCallback((): void => {
        setCustomerViewType(CustomerViewType.CreateAccount);
    }, [setCustomerViewType]);

    const handleShippingCreateAccount = useCreateAccount(showCreateAccountForm);

    const handleBeforeExit = useCallback((): void => {
        analyticsTracker.exitCheckout();
    }, []);

    const reloadWindow = useCallback((): void => {
        setState((prevState) => ({ ...prevState, error: undefined }));

        window.location.reload();
    }, []);

    const handleSetIsMultishippingMode = useCallback((value: boolean): void => {
        setState((prevState) => ({ ...prevState, isMultiShippingMode: value }));
    }, []);

    const renderStep = (step: CheckoutStepStatus): ReactNode => {
        const {
            customerViewType = isGuestEnabled ? CustomerViewType.Guest : CustomerViewType.Login,
            isSubscribed,
            isBillingSameAsShipping: sameAddress,
            isMultiShippingMode,
        } = state;

        const isBillingSameAsShipping = destinations.allowReuse && sameAddress;

        switch (step.type) {
            case CheckoutStepType.Customer:
                return (
                    <CustomerStep
                        checkEmbeddedSupport={checkEmbeddedSupport}
                        isSubscribed={isSubscribed}
                        isWalletButtonsOnTop={isShowingWalletButtonsOnTop || blockEarlyWallets}
                        key={step.type}
                        onAccountCreated={handleCustomerAuthenticated}
                        onChangeViewType={setCustomerViewType}
                        onContinueAsGuest={navigateToNextIncompleteStep}
                        onContinueAsGuestError={handleError}
                        onEdit={handleEditStep}
                        onExpanded={handleExpanded}
                        onReady={handleReady}
                        onSignIn={handleCustomerAuthenticated}
                        onSignInError={handleSignInError}
                        onSignOut={handleSignOut}
                        onSignOutError={handleError}
                        onSubscribeToNewsletter={handleNewsletterSubscription}
                        onUnhandledError={handleUnhandledError}
                        step={step}
                        viewType={customerViewType}
                    />
                );

            case CheckoutStepType.Shipping:
                return (
                    <ShippingStep
                        cart={cart}
                        cartHasChanged={hasCartChanged}
                        consignments={consignments || []}
                        delivery={delivery}
                        isBillingSameAsShipping={!reviewBusiness && isBillingSameAsShipping}
                        isMultiShippingMode={isMultiShippingMode}
                        key={step.type}
                        navigateNextStep={handleShippingNextStep}
                        offerPickup={
                            delivery?.settings?.enable_in_store_pickup === true &&
                            !hasExpressSession(checkoutService) &&
                            (managed || !isMultiShippingMode)
                        }
                        onCreateAccount={handleShippingCreateAccount}
                        onEdit={handleEditStep}
                        onExpanded={handleExpanded}
                        onReady={handleReady}
                        onSignIn={handleShippingSignIn}
                        onToggleMultiShipping={handleToggleMultiShipping}
                        onUnhandledError={handleUnhandledError}
                        pickupController={pickupController}
                        setIsMultishippingMode={handleSetIsMultishippingMode}
                        step={step}
                    />
                );

            case CheckoutStepType.Billing:
                return (
                    <BillingStep
                        billingAddress={
                            destinations.isDeliveryOnly(billingAddress) ? undefined : billingAddress
                        }
                        key={step.type}
                        navigateNextStep={handleBillingNextStep}
                        onEdit={handleEditStep}
                        onExpanded={handleExpanded}
                        onReady={handleReady}
                        onUnhandledError={handleUnhandledError}
                        step={step}
                    />
                );

            case CheckoutStepType.Payment: {
                const payment = (
                    <PaymentStep
                        capabilities={capabilities}
                        cart={cart}
                        checkDelivery={(snapshot) => {
                            if (
                                !checkPaymentDelivery(
                                    snapshot,
                                    delivery,
                                    managed,
                                    pickup,
                                    pickupController,
                                )
                            ) {
                                if (delivery?.current()) {
                                    handleEditStep(CheckoutStepType.Shipping);
                                }

                                return false;
                            }

                            return true;
                        }}
                        checkEmbeddedSupport={checkEmbeddedSupport}
                        consignments={consignments}
                        errorLogger={errorLogger}
                        isBillingSameAsShipping={isBillingSameAsShipping}
                        isEmbedded={isEmbedded()}
                        isUsingMultiShipping={
                            cart && consignments
                                ? isUsingMultiShipping(consignments, cart.lineItems)
                                : false
                        }
                        key={step.type}
                        onBillingSameAsShippingChange={handleBillingSameAsShippingChange}
                        onCartChangedError={handleCartChangedError}
                        onEdit={handleEditStep}
                        onExpanded={handleExpanded}
                        onFinalize={navigateToOrderConfirmation}
                        onReady={handleReady}
                        onSubmit={navigateToOrderConfirmation}
                        onSubmitError={handleError}
                        onUnhandledError={handleUnhandledError}
                        pickupPreflight={
                            pickup ? (snapshot) => pickupController?.preflight(snapshot) : undefined
                        }
                        step={step}
                    />
                );

                return enhancedThemeV1 ? (
                    <BillingDraftProvider key={deliverySessionKey}>{payment}</BillingDraftProvider>
                ) : (
                    payment
                );
            }

            default:
                return null;
        }
    };

    // Initialize refs 2/2
    const handleConsignmentsUpdatedRef =
        useRef<(selectors: CheckoutSelectors) => void>(handleConsignmentsUpdated);
    const handleBeforeExitRef = useRef<() => void>(handleBeforeExit);

    // Update refs
    stepsRef.current = steps;
    stateRef.current = {
        hasSelectedShippingOptions: state.hasSelectedShippingOptions,
        activeStepType: state.activeStepType,
        defaultStepType: state.defaultStepType,
    };
    handleConsignmentsUpdatedRef.current = handleConsignmentsUpdated;
    handleBeforeExitRef.current = handleBeforeExit;

    useEffect(() => {
        const unsubscribeFromConsignments = subscribeToConsignments((selectors) =>
            handleConsignmentsUpdatedRef.current(selectors),
        );

        const init = async () => {
            try {
                const providers = data.getConfig()?.checkoutSettings?.remoteCheckoutProviders || [];

                const supportedProviders = getSupportedMethodIds(providers);

                if (providers.length > 0) {
                    const configs = await loadPaymentMethodByIds(supportedProviders);

                    setState((prevState) => ({
                        ...prevState,
                        buttonConfigs: configs.data.getPaymentMethods() || [],
                    }));
                }

                const errorFlashMessages = data.getFlashMessages('error') || [];

                if (errorFlashMessages.length) {
                    setState((prevState) => ({
                        ...prevState,
                        error: new CustomError({
                            title:
                                errorFlashMessages[0].title ||
                                language.translate('common.error_heading'),
                            message: errorFlashMessages[0].message,
                            data: {},
                            name: 'default',
                        }),
                    }));
                }

                const { links: { siteLink = '' } = {} } = data.getConfig() || {};
                const messenger = createEmbeddedMessenger({ parentOrigin: siteLink });

                messenger.receiveStyles((styles) => embeddedStylesheet.append(styles));
                messenger.postFrameLoaded({ contentId: containerId });
                messenger.postLoaded();

                embeddedMessenger.current = messenger;

                if (document.prerendering) {
                    document.addEventListener(
                        'prerenderingchange',
                        () => {
                            analyticsTracker.checkoutBegin();
                        },
                        { once: true },
                    );
                } else {
                    analyticsTracker.checkoutBegin();
                }

                const consignments = data.getConsignments();
                const cart = data.getCart();
                const initialBillingAddress = data.getBillingAddress();
                const initialShippingAddress = data.getShippingAddress();

                const hasMultiShippingEnabled =
                    data.getConfig()?.checkoutSettings.hasMultiShippingEnabled;
                const checkoutBillingSameAsShippingEnabled =
                    data.getConfig()?.checkoutSettings.checkoutBillingSameAsShippingEnabled ?? true;
                const defaultNewsletterSignupOption =
                    data.getConfig()?.shopperConfig.defaultNewsletterSignup ?? false;
                const isMultiShippingMode =
                    !!cart &&
                    !!consignments &&
                    hasMultiShippingEnabled &&
                    isUsingMultiShipping(consignments, cart.lineItems);

                setState((prevState) => ({
                    ...prevState,
                    isBillingSameAsShipping: getInitialBillingSameAsShipping({
                        billingAddress: initialBillingAddress,
                        shippingAddress: initialShippingAddress,
                        defaultValue: checkoutBillingSameAsShippingEnabled,
                    }),
                    isSubscribed: defaultNewsletterSignupOption,
                }));

                if (isMultiShippingMode) {
                    setState((prevState) => ({
                        ...prevState,
                        isMultiShippingMode,
                    }));
                }

                window.addEventListener('beforeunload', handleBeforeExitRef.current);

                if (requiresB2BToken && !data.getCustomer()?.isGuest) {
                    await fetchB2BToken();
                }

                handleReady();
            } catch (error) {
                if (error instanceof Error) {
                    handleUnhandledError(error);
                }
            }
        };

        void init();

        return (): void => {
            const deInit = () => {
                if (unsubscribeFromConsignments) {
                    unsubscribeFromConsignments();
                }

                window.removeEventListener('beforeunload', handleBeforeExitRef.current);

                handleBeforeExitRef.current();
            };

            deInit();
        };
    }, []);

    useEffect(() => {
        if (
            delivery?.confirmation &&
            delivery.confirmed &&
            !isFflShippingConfirmed(checkoutService.getState(), delivery.confirmation)
        ) {
            delivery.change({ confirmed: false, confirmation: undefined });
            navigateToStep(CheckoutStepType.Shipping);
        }
    }, [consignments, delivery?.confirmation, delivery?.confirmed]);

    // The payment step unmounts once the order is placed, so show the confirmation skeleton
    // while B2B metadata persists to avoid a blank page.
    if (state.isRedirecting || isPersistingB2BMetadata) {
        return <OrderConfirmationPageSkeleton />;
    }

    if (failed) {
        return (
            <div role="alert">
                Delivery options could not load.{' '}
                <button onClick={retry} type="button">
                    Retry
                </button>
            </div>
        );
    }

    if (cart && !delivery && !state.isCartEmpty) {
        return <CheckoutPageSkeleton />;
    }

    const requested = state.activeStepType ?? state.defaultStepType;
    const activeStep =
        forceShipping && requested && requested !== CheckoutStepType.Customer
            ? CheckoutStepType.Shipping
            : requested;

    let errorModal = null;

    if (state.error) {
        if (isCustomError(state.error)) {
            errorModal = (
                <ErrorModal
                    error={state.error}
                    onClose={handleCloseErrorModal}
                    title={state.error.title}
                />
            );
        } else {
            const { message, action } = mapCheckoutComponentErrorMessage(
                state.error,
                language.translate.bind(language),
            );

            errorModal = (
                <ErrorModal
                    error={state.error}
                    message={message}
                    onClose={getCloseErrorModalHandler(action)}
                />
            );
        }
    }

    return (
        <BillingDestinationContext.Provider value={destinations}>
            <div
                className={classNames(
                    'remove-checkout-step-numbers',
                    { 'is-embedded': isEmbedded() },
                    { enhancedThemeV1 },
                )}
                data-test="checkout-page-container"
                id="checkout-page-container"
            >
                <div className="layout optimizedCheckout-contentPrimary">
                    {state.isCartEmpty ? (
                        <EmptyCartMessage loginUrl={loginUrl} waitInterval={3000} />
                    ) : (
                        <>
                            <div className="layout-main">
                                <CheckoutHeader
                                    activeStepType={activeStep}
                                    buttonConfigs={blockEarlyWallets ? [] : state.buttonConfigs}
                                    checkEmbeddedSupport={checkEmbeddedSupport}
                                    defaultStepType={state.defaultStepType}
                                    onUnhandledError={handleUnhandledError}
                                />

                                <ol className="checkout-steps">
                                    {stepsRef.current
                                        .filter((step) => step.isRequired)
                                        .map((step) =>
                                            renderStep({
                                                ...step,
                                                isActive: activeStep === step.type,
                                                isComplete:
                                                    step.type === CheckoutStepType.Shipping &&
                                                    forceShipping
                                                        ? false
                                                        : step.isComplete,
                                                isEditable:
                                                    forceShipping &&
                                                    (step.type === CheckoutStepType.Payment ||
                                                        step.type === CheckoutStepType.Billing)
                                                        ? false
                                                        : step.isEditable,
                                                isBusy: isPending,
                                            }),
                                        )}
                                </ol>
                            </div>

                            <CartSummary isMultiShippingMode={state.isMultiShippingMode} />
                        </>
                    )}
                </div>
                {errorModal}
            </div>
        </BillingDestinationContext.Provider>
    );
};

export default withExtension(
    withAnalytics(withLanguage(withCheckout(mapToCheckoutProps)(Checkout))),
);
