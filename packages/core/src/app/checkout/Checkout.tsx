// @ts-nocheck
import {
    Address,
    Cart,
    CartChangedError,
    CheckoutParams,
    CheckoutSelectors,
    Consignment,
    ConsignmentAssignmentRequestBody,
    EmbeddedCheckoutMessenger,
    EmbeddedCheckoutMessengerOptions,
    ExtensionRegion,
    FlashMessage,
    PaymentMethod,
    Promotion,
 RequestOptions } from '@bigcommerce/checkout-sdk';
import classNames from 'classnames';
import { find, findIndex } from 'lodash';
import React, { Component, lazy, ReactNode } from 'react';

import { AnalyticsContextProps } from '@bigcommerce/checkout/analytics';
import { Extension, ExtensionContextProps, withExtension } from '@bigcommerce/checkout/checkout-extension';
import { ErrorLogger } from '@bigcommerce/checkout/error-handling-utils';
import { TranslatedString, withLanguage, WithLanguageProps } from '@bigcommerce/checkout/locale';
import { AddressFormSkeleton, ChecklistSkeleton } from '@bigcommerce/checkout/ui';

import { withAnalytics } from '../analytics';
import { StaticBillingAddress } from '../billing';
import { EmptyCartMessage } from '../cart';
import { withCheckout } from '../checkout';
import { CustomError, ErrorModal, isCustomError } from '../common/error';
import { retry } from '../common/utility';
import {
    CheckoutButtonContainer,
    CheckoutSuggestion,
    Customer,
    CustomerInfo,
    CustomerSignOutEvent,
    CustomerViewType,
} from '../customer';
import { getSupportedMethodIds } from '../customer/getSupportedMethods';
import { SubscribeSessionStorage } from '../customer/SubscribeSessionStorage';
import { EmbeddedCheckoutStylesheet, isEmbedded } from '../embeddedCheckout';
import { PromotionBannerList } from '../promotion';
import { hasSelectedShippingOptions, isUsingMultiShipping, StaticConsignment } from '../shipping';
import { ShippingOptionExpiredError } from '../shipping/shippingOption';
import { LazyContainer, LoadingNotification, LoadingOverlay } from '../ui/loading';
import { MobileView } from '../ui/responsive';

import getFflLineItems from '../shipping/getFflLineItems';
import CheckoutStep from './CheckoutStep';
import CheckoutStepStatus from './CheckoutStepStatus';
import CheckoutStepType from './CheckoutStepType';
import getCheckoutStepStatuses from './getCheckoutStepStatuses';
import CheckoutSupport from './CheckoutSupport';
import mapToCheckoutProps from './mapToCheckoutProps';
import navigateToOrderConfirmation from './navigateToOrderConfirmation';
import withCheckout from './withCheckout';
import DealerShipping from './dealer/DealerShipping';
import { createCheckoutHandoffClient } from './dealer/checkoutHandoff';
import {
    createFflConsignmentCoordinator,
    FflConsignmentCoordinator,
    synchronizeCheckoutHandoffPresence,
} from './dealer/fflConsignmentCoordinator';
import {
    FflShippingConfirmation,
    fflShippingCompanyErrorMessage,
    getCustomerIdentityKey,
    isFflShippingConfirmed,
} from './dealer/fflShippingCompany';
import { ConfirmedAmmoRoutingSession, FflProductRestriction } from './dealer/utils';
import PickupController, { initialPickupState, PickupState } from './pickup/PickupController';
import loadCheckoutStoreSettings from './loadCheckoutStoreSettings';
import loadCategoryEligibility from './pickup/loadCategoryEligibility';
import resolvePickupZip from './pickup/resolvePickupZip';
import PickupShipping, { FulfillmentChoice } from './pickup/PickupShipping';
import { hasNativePickup, pickupAddress, pickupCartSignature } from './pickup/pickup';
import { SUPPORTED_METHODS } from '../customer';

const Billing = lazy(() =>
    retry(
        () =>
            import(
                /* webpackChunkName: "billing" */
                '../billing/Billing'
            ),
    ),
);

const CartSummary = lazy(() =>
    retry(
        () =>
            import(
                /* webpackChunkName: "cart-summary" */
                '../cart/CartSummary'
            ),
    ),
);

const CartSummaryDrawer = lazy(() =>
    retry(
        () =>
            import(
                /* webpackChunkName: "cart-summary-drawer" */
                '../cart/CartSummaryDrawer'
            ),
    ),
);

const Payment = lazy(() =>
    retry(
        () =>
            import(
                /* webpackChunkName: "payment" */
                '../payment/Payment'
            ),
    ),
);

const Shipping = lazy(() =>
    retry(
        () =>
            import(
                /* webpackChunkName: "shipping" */
                '../shipping/Shipping'
            ),
    ),
);

export const shouldForceFreshFflShippingStep = (
    steps: CheckoutStepStatus[],
): boolean => {
    const customerStep = find(steps, { type: CheckoutStepType.Customer });

    return Boolean(customerStep?.isComplete);
};

export const shouldRequireFreshFflSelection = (
    steps: CheckoutStepStatus[],
    hasFflRelatedItems: boolean,
    selectedFFL: any,
): boolean => {
    return (
        hasFflRelatedItems &&
        !selectedFFL &&
        shouldForceFreshFflShippingStep(steps)
    );
};

export { getCustomerIdentityKey } from './dealer/fflShippingCompany';

export const shouldResetGuestFflShipping = (
    customer: { isGuest: boolean } | undefined,
    hasFflRelatedItems: boolean,
    consignments: Consignment[] = [],
): boolean => Boolean(customer?.isGuest && hasFflRelatedItems && consignments.length > 0);

export interface CheckoutProps {
    checkoutId: string;
    containerId: string;
    embeddedStylesheet: EmbeddedCheckoutStylesheet;
    embeddedSupport: CheckoutSupport;
    errorLogger: ErrorLogger;
    createEmbeddedMessenger(options: EmbeddedCheckoutMessengerOptions): EmbeddedCheckoutMessenger;
}

export interface CheckoutState {
    pickup: PickupState;
    enableInStorePickup: boolean;
    appendFflToCompanyName?: boolean;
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
    fflLineItems: LineItem[];
    fflProducts: FflProductRestriction[];
    storeHash: string;
    selectedFFL: any;
    fflToOrderComments: boolean;
    requiresFreshFflSelection: boolean;
    requiresShippingCommentConfirmation: boolean;
    shippingOrderCommentDraft?: string;
    withAmmoSubscription: boolean;
    buttonConfigs: PaymentMethod[];
    confirmedAmmoRoutingSession?: ConfirmedAmmoRoutingSession;
    customerAddressSelection?: Address;
    hasFflRelatedItems: boolean;
    isResolvingFflShipping: boolean;
}

export interface WithCheckoutProps {
    billingAddress?: Address;
    cart?: Cart;
    consignments?: Consignment[];
    error?: Error;
    hasCartChanged: boolean;
    flashMessages?: FlashMessage[];
    isGuestEnabled: boolean;
    isLoadingCheckout: boolean;
    isPending: boolean;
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
    subscribeToConsignments(subscriber: (state: CheckoutSelectors) => void): () => void;
    subscribeToLogin(subscriber: (state: CheckoutSelectors) => void): () => void;
    assignItemsToAddress(
        consignment: ConsignmentAssignmentRequestBody,
    ): Promise<CheckoutSelectors>;
    loadShippingAddressFields(): Promise<CheckoutSelectors>;
    loadShippingOptions(): Promise<CheckoutSelectors>;
    deleteConsignment(id: string): Promise<CheckoutSelectors>;
    getCheckoutState(): CheckoutSelectors;
    unassignItemsToAddress(
        consignment: ConsignmentAssignmentRequestBody,
    ): Promise<CheckoutSelectors>;
}

export class Checkout extends Component<
    CheckoutProps &
        WithCheckoutProps &
        WithLanguageProps &
        AnalyticsContextProps &
        ExtensionContextProps,
    CheckoutState
> {
    state: CheckoutState = {
        pickup: { ...initialPickupState },
        enableInStorePickup: false,
        selectedFFL: null,
        fflToOrderComments: false,
        requiresFreshFflSelection: false,
        requiresShippingCommentConfirmation: false,
        shippingOrderCommentDraft: undefined,
        fflLineItems: [],
        fflProducts: [],
        fflStateRestrictedItems: [],
        hasSelectedShippingOptions: false,
        isBillingSameAsShipping: true,
        isBuyNowCartEnabled: false,
        isCartEmpty: false,
        isMultiShippingMode: false,
        isRedirecting: false,
        isSubscribed: false,
        storeHash: "",
        withAmmoSubscription: true,
        hasSelectedShippingOptions: false,
        isSubscribed: false,
        buttonConfigs: [],
        confirmedAmmoRoutingSession: undefined,
        customerAddressSelection: undefined,
        hasFflRelatedItems: false,
        isResolvingFflShipping: true,
    };

    private embeddedMessenger?: EmbeddedCheckoutMessenger;
    private unsubscribeFromConsignments?: () => void;
    private unsubscribeFromLogin?: () => void;
    private customerIdentityKey = 'customer:none';
    private customerIdentityResetKey?: string;
    private customerIdentityResetPromise: Promise<void> = Promise.resolve();
    private fflShippingConfirmation?: FflShippingConfirmation;
    private fflConsignmentCoordinator: FflConsignmentCoordinator =
        createFflConsignmentCoordinator({
            createConsignments: this.props.createConsignments,
            updateConsignment: this.props.updateConsignment,
            assignItemsToAddress: this.props.assignItemsToAddress,
            deleteConsignment: this.props.deleteConsignment,
            getState: this.props.getCheckoutState,
            handoffClient: createCheckoutHandoffClient(`https://${process.env.HOST}`),
            onHandoffError: (error) => this.props.errorLogger.log(error),
            refreshCheckout: (cartId) =>
                this.props.loadCheckout(cartId, this.getCheckoutLoadOptions()),
            unassignItemsToAddress: this.props.unassignItemsToAddress,
        });
    private isFflRelatedCart = false;
    private pickupInitialized = false;
    private hasExplicitMultiShippingChoice = false;
    private classifiedCartSignature?: string;
    private pickupController = new PickupController({
        isEnabled: () => this.state.enableInStorePickup,
        resolveZip: (zip, signal) => resolvePickupZip(this.state.storeHash, zip, signal),
        eligibility: (cart, signal) => loadCategoryEligibility(this.state.storeHash, cart, signal),
        coordinator: this.fflConsignmentCoordinator,
        getState: () => this.props.getCheckoutState(),
        updateCheckout: (body) => this.props.updateCheckout(body),
        log: (error) => this.props.errorLogger.log(error),
        onChange: (pickup) => new Promise((resolve) => this.setState({ pickup }, resolve)),
        onRequireDelivery: () => {
            if (shouldForceFreshFflShippingStep(this.props.steps)) {
                this.navigateToStep(CheckoutStepType.Shipping);
            }
        },
        onConfirmed: () => {
            this.setState({ selectedFFL: null, confirmedAmmoRoutingSession: undefined,
                customerAddressSelection: undefined }, () => this.handleShippingNextStep(false));
        },
        onShipping: async () => {
            const cart = this.props.getCheckoutState().data.getCart();
            const signature = pickupCartSignature(cart);

            // A cart edited during pickup can acquire firearm/ammo items.
            // Reclassify before mounting its normal shipping form.
            if (cart && signature !== this.classifiedCartSignature) {
                const [fflProducts, fflLineItems, fflStateRestrictedItems] =
                    cart.lineItems.physicalItems.length ? await getFflLineItems(this.state.storeHash, cart) : [[], [], []];
                if (signature !== pickupCartSignature(this.props.getCheckoutState().data.getCart())) {
                    throw new Error('Your cart changed. Please try switching to shipping again.');
                }
                this.isFflRelatedCart = fflLineItems.length > 0 || fflStateRestrictedItems.length > 0;
                this.classifiedCartSignature = signature;
                await new Promise<void>((resolve) => this.setState({
                    fflProducts, fflLineItems, fflStateRestrictedItems, hasFflRelatedItems: this.isFflRelatedCart,
                }, resolve));
            }

            await new Promise<void>((resolve) => this.setState({
                requiresFreshFflSelection: this.isFflRelatedCart,
                requiresShippingCommentConfirmation: this.isFflRelatedCart,
                selectedFFL: null, confirmedAmmoRoutingSession: undefined, customerAddressSelection: undefined,
            }, resolve));
        },
        settleShipping: () => this.settleShippingMutations(),
    });

    private settleShippingMutations = (): Promise<void> => new Promise((resolve, reject) => {
        let unsubscribe = () => undefined;
        const timeout = window.setTimeout(() => {
            unsubscribe();
            reject(new Error('Shipping is still updating. Please try again.'));
        }, 15000);
        const check = () => {
            // The old form is already unmounted. Wait for SDK requests that
            // started before debounce cancellation, including initialization.
            if (!this.props.getCheckoutState().statuses.isPending()) {
                window.clearTimeout(timeout);
                unsubscribe();
                resolve();
            }
        };

        unsubscribe = this.props.subscribeToCheckout(check);
        check();
    });

    componentDidUpdate(): void {
        if (this.pickupInitialized) {
            const active = this.state.activeStepType || this.state.defaultStepType ||
                this.props.steps.find(({ isActive }) => isActive)?.type;
            this.pickupController.observe(active === CheckoutStepType.Shipping);
        }
    }

    private isPickupSessionBlocked = (): boolean => {
        const { data } = this.props.getCheckoutState();
        const remotePayments = data.getCheckout()?.payments || [];

        return remotePayments.some(({ providerId }) => SUPPORTED_METHODS.includes(providerId)) ||
            Boolean(data.getPaymentProviderCustomer()?.stripeLinkAuthenticationState);
    };

    private needsPickupConfirmation = (): boolean =>
        this.pickupController.isPickup() && !this.pickupController.isReady();

    private pickupPreflight = async (state: CheckoutSelectors): Promise<void> => {
        if (this.pickupController.isPickup(state) && this.isPickupSessionBlocked()) {
            this.navigateToStep(CheckoutStepType.Shipping);
            throw new Error('Exit express checkout before continuing with store pickup.');
        }

        await this.pickupController.preflight(state);
    };

    private requiresManagedFflShipping(): boolean {
        return Boolean(this.fflShippingConfirmation) || (
            this.state.hasFflRelatedItems &&
            this.state.appendFflToCompanyName !== false &&
            this.state.requiresShippingCommentConfirmation
        );
    }

    private fflShippingPreflight = (state?: CheckoutSelectors): void => {
        const confirmation = this.fflShippingConfirmation;
        if (!this.requiresManagedFflShipping()) {
            return;
        }

        if (
            !confirmation ||
            this.state.requiresShippingCommentConfirmation ||
            this.state.selectedFFL?.fflID !== confirmation.license ||
            !isFflShippingConfirmed(state, confirmation) ||
            !isFflShippingConfirmed(this.props.getCheckoutState(), confirmation)
        ) {
            const error = new Error(fflShippingCompanyErrorMessage);
            this.returnToFflShipping(error);
            throw error;
        }
    };

    private returnToFflShipping(error: Error): void {
        this.setState({ requiresShippingCommentConfirmation: true });
        this.navigateToStep(CheckoutStepType.Shipping);
        this.handleUnhandledError(error);
    }

    componentWillUnmount(): void {
        this.pickupInitialized = false;
        this.pickupController.dispose();
        if (this.unsubscribeFromConsignments) {
            this.unsubscribeFromConsignments();
            this.unsubscribeFromConsignments = undefined;
        }
        if (this.unsubscribeFromLogin) {
            this.unsubscribeFromLogin();
            this.unsubscribeFromLogin = undefined;
        }

        window.removeEventListener('beforeunload', this.handleBeforeExit);
        this.fflConsignmentCoordinator.dispose();
        this.handleBeforeExit();
    }

    private getCheckoutLoadOptions = (): RequestOptions<CheckoutParams> => ({
        params: {
            include: [
                'cart.lineItems.physicalItems.categoryNames',
                'cart.lineItems.digitalItems.categoryNames',
            ] as any,
        },
    });

    private resetFflShippingState = async (
        initialState: CheckoutSelectors,
    ): Promise<CheckoutSelectors> => {
        const {
            loadShippingAddressFields,
            loadShippingOptions,
        } = this.props;
        const cart = initialState.data.getCart();

        if (!cart) {
            throw new Error('Automatic FFL could not resolve the active cart');
        }

        // Customer identity cleanup shares the same queue as every DealerShipping
        // mutation, so it sees and clears the result of any in-flight assignment.
        const result = await this.fflConsignmentCoordinator.clearAll(cart.id);

        if (result.status !== 'fulfilled') {
            throw result.status === 'failed'
                ? result.error
                : new Error('Automatic FFL shipping cleanup was superseded');
        }

        await Promise.all([loadShippingAddressFields(), loadShippingOptions()]);

        return result.checkoutState;
    };

    private queueCustomerIdentityReset = (
        checkoutState: CheckoutSelectors,
        identityKey = getCustomerIdentityKey(checkoutState.data.getCustomer()),
    ): Promise<void> => {
        if (!this.isFflRelatedCart) {
            this.pickupController.invalidate();
            return Promise.resolve();
        }

        if (this.customerIdentityResetKey === identityKey) {
            return this.customerIdentityResetPromise;
        }

        this.customerIdentityResetKey = identityKey;
        this.pickupInitialized = false;
        this.pickupController.reset();
        this.setState({
            isResolvingFflShipping: true,
            requiresFreshFflSelection: true,
            requiresShippingCommentConfirmation: true,
            shippingOrderCommentDraft: undefined,
        });

        this.customerIdentityResetPromise = this.customerIdentityResetPromise
            .catch(() => undefined)
            .then(async () => {
                await this.resetFflShippingState(checkoutState);
                this.fflConsignmentCoordinator.resumeShipping();
                this.pickupInitialized = true;

                if (this.customerIdentityKey === identityKey) {
                    this.setState({
                        confirmedAmmoRoutingSession: undefined,
                        customerAddressSelection: undefined,
                        isResolvingFflShipping: false,
                        selectedFFL: null,
                    });
                }
            })
            .catch((error) => {
                this.handleUnhandledError(error);
            });

        return this.customerIdentityResetPromise;
    };

    private handleCustomerIdentityChanged: (state: CheckoutSelectors) => void = (state) => {
        const identityKey = getCustomerIdentityKey(state.data.getCustomer());

        if (identityKey === this.customerIdentityKey) {
            return;
        }

        this.customerIdentityKey = identityKey;
        this.setState({
            requiresShippingCommentConfirmation: this.isFflRelatedCart,
            shippingOrderCommentDraft: undefined,
        });
        void this.queueCustomerIdentityReset(state, identityKey);
    };

    async componentDidMount(): Promise<void> {
        const {
            analyticsTracker,
            checkoutId,
            containerId,
            createEmbeddedMessenger,
            embeddedStylesheet,
            extensionService,
            loadCheckout,
            loadPaymentMethodByIds,
            subscribeToConsignments,
            subscribeToLogin,
        } = this.props;

        try {
            const [loadedCheckoutState] = await Promise.all([
                loadCheckout(checkoutId, this.getCheckoutLoadOptions()),
                extensionService.loadExtensions(),
            ]);
            let checkoutState = loadedCheckoutState;
            let data = checkoutState.data;
            this.customerIdentityKey = getCustomerIdentityKey(data.getCustomer());

            const providers = data.getConfig()?.checkoutSettings?.remoteCheckoutProviders || [];
            const supportedProviders = getSupportedMethodIds(providers);

            if (providers.length > 0) {
                const configs = await loadPaymentMethodByIds(supportedProviders);

                this.setState({
                    buttonConfigs: configs.data.getPaymentMethods() || [],
                });
            }

            extensionService.preloadExtensions();

            const { links: { siteLink = '' } = {} } = data.getConfig() || {};
            const errorFlashMessages = data.getFlashMessages('error') || [];
            const storeHash = data.getConfig()?.storeProfile.storeHash || '';
            this.setState({ storeHash });
            const storeSettings = loadCheckoutStoreSettings(storeHash, (error) => this.props.errorLogger.log(error));

            if (errorFlashMessages.length) {
                const { language } = this.props;

                this.setState({
                    error: new CustomError({
                        title:
                            errorFlashMessages[0].title ||
                            language.translate('common.error_heading'),
                        message: errorFlashMessages[0].message,
                        data: {},
                        name: 'default',
                    }),
                });
            }

            const messenger = createEmbeddedMessenger({ parentOrigin: siteLink });

            this.unsubscribeFromConsignments = subscribeToConsignments(
                this.handleConsignmentsUpdated,
            );
            this.unsubscribeFromLogin = subscribeToLogin(this.handleCustomerIdentityChanged);
            this.embeddedMessenger = messenger;
            messenger.receiveStyles((styles) => embeddedStylesheet.append(styles));
            messenger.postFrameLoaded({ contentId: containerId });
            messenger.postLoaded();

            analyticsTracker.checkoutBegin();

            let consignments = data.getConsignments();
            const cart = data.getCart();

            let hasFflRelatedItems = false;

            if (cart?.lineItems.physicalItems.length > 0) {
                try {
                    const [fflProducts, fflLineItems, fflStateRestrictedItems] =
                        await getFflLineItems(storeHash, cart);
                    hasFflRelatedItems =
                        fflLineItems.length > 0 || fflStateRestrictedItems.length > 0;
                    this.setState({ fflLineItems, fflProducts, fflStateRestrictedItems });
                } catch (error) {
                    this.setState({
                        error: new CustomError({
                            title: 'Error',
                            message:
                                'Contact customer support to verify your FFL if you have firearm related products in the cart',
                            data: {},
                            name: 'default',
                        }),
                    });

                    return;
                }
            }

            this.isFflRelatedCart = hasFflRelatedItems;
            this.classifiedCartSignature = pickupCartSignature(cart);
            this.setState({ hasFflRelatedItems });

            synchronizeCheckoutHandoffPresence(
                this.fflConsignmentCoordinator,
                cart,
                storeHash,
                hasFflRelatedItems,
            );

            if (shouldResetGuestFflShipping(data.getCustomer(), hasFflRelatedItems, consignments)) {
                this.customerIdentityResetKey = this.customerIdentityKey;
                checkoutState = await this.resetFflShippingState(checkoutState);
                data = checkoutState.data;
                consignments = data.getConsignments();
            }

            const hasMultiShippingEnabled =
                data.getConfig()?.checkoutSettings.hasMultiShippingEnabled;
            const checkoutBillingSameAsShippingEnabled =
                data.getConfig()?.checkoutSettings.checkoutBillingSameAsShippingEnabled ?? true;
            const defaultNewsletterSignupOption =
                data.getConfig()?.shopperConfig.defaultNewsletterSignup ??
                false;
            const isMultiShippingMode =
                !!cart &&
                !!consignments &&
                hasMultiShippingEnabled &&
                isUsingMultiShipping(consignments, cart.lineItems);

            const fulfillmentSettings = await storeSettings;
            await new Promise<void>((resolve) => this.setState(fulfillmentSettings, resolve));
            this.pickupInitialized = true;
            this.pickupController.observe(false);

            this.setState({
                isBillingSameAsShipping: hasNativePickup(consignments) ? false : checkoutBillingSameAsShippingEnabled,
                isResolvingFflShipping: false,
                isSubscribed: defaultNewsletterSignupOption,
                requiresFreshFflSelection: hasFflRelatedItems && !this.state.selectedFFL,
                requiresShippingCommentConfirmation: hasFflRelatedItems,
            });

            const requiresFreshFflSelection = shouldRequireFreshFflSelection(
                getCheckoutStepStatuses(checkoutState),
                hasFflRelatedItems,
                this.state.selectedFFL,
            );
            const handleInitialReady = () => {
                if (requiresFreshFflSelection) {
                    this.navigateToStep(CheckoutStepType.Shipping, { isDefault: true });
                    return;
                }

                this.handleReady();
            };

            if (isMultiShippingMode) {
                this.setState({ isMultiShippingMode }, handleInitialReady);
            } else {
                handleInitialReady();
            }

            window.addEventListener('beforeunload', this.handleBeforeExit);

        } catch (error) {
            if (error instanceof Error) {
                this.handleUnhandledError(error);
            }
        }
    }

    render(): ReactNode {
        const { error } = this.state;
        let errorModal = null;

        if (error) {
            if (isCustomError(error)) {
                errorModal = (
                    <ErrorModal
                        error={error}
                        onClose={this.handleCloseErrorModal}
                        title={error.title}
                    />
                );
            } else {
                errorModal = <ErrorModal error={error} onClose={this.handleCloseErrorModal} />;
            }
        }

        return (
            <div className={classNames('remove-checkout-step-numbers', { 'is-embedded': isEmbedded() })} data-test="checkout-page-container" id="checkout-page-container">
                <div className="layout optimizedCheckout-contentPrimary">
                    {this.renderContent()}
                </div>
                {errorModal}
            </div>
        );
    }

    private hasNfaItems(): boolean {
        return this.state.fflProducts.some(product => product.ffl_type === 'nfa');
    }

    private renderContent(): ReactNode {
        const { isPending, loginUrl, promotions = [], steps, isShowingWalletButtonsOnTop, extensionState } = this.props;

        const {
            activeStepType,
            defaultStepType,
            isCartEmpty,
            isRedirecting,
            isResolvingFflShipping,
        } = this.state;

        if (isCartEmpty) {
            return <EmptyCartMessage loginUrl={loginUrl} waitInterval={3000} />;
        }

        const isPaymentStepActive = activeStepType
            ? activeStepType === CheckoutStepType.Payment
            : defaultStepType === CheckoutStepType.Payment;

        return (
            <LoadingOverlay
                hideContentWhenLoading
                isLoading={isRedirecting || isResolvingFflShipping}
                unmountContentWhenLoading
            >
                <div className="layout-main">
                    <LoadingNotification
                        isLoading={
                            (!isShowingWalletButtonsOnTop && isPending) ||
                            extensionState.isShowingLoadingIndicator
                        }
                    />

                    <PromotionBannerList promotions={promotions} />

                    {isShowingWalletButtonsOnTop && !this.pickupController.isPickup() &&
                      !this.hasNfaItems() && !this.requiresManagedFflShipping() && this.state.buttonConfigs?.length > 0 && (
                        <CheckoutButtonContainer
                            checkEmbeddedSupport={this.checkEmbeddedSupport}
                            isPaymentStepActive={isPaymentStepActive}
                            onUnhandledError={this.handleUnhandledError}
                            onWalletButtonClick={this.handleWalletButtonClick}
                        />
                    )}

                    <ol className="checkout-steps">
                        {steps
                            .filter((step) => step.isRequired ||
                                (step.type === CheckoutStepType.Shipping && this.pickupController.isPickup()))
                            .map((step) =>
                                this.renderStep({
                                    ...step,
                                    isActive: activeStepType
                                        ? activeStepType === step.type
                                        : defaultStepType === step.type,
                                    isBusy: isPending,
                                }),
                            )}
                    </ol>
                </div>

                {this.renderCartSummary()}
            </LoadingOverlay>
        );
    }

    private renderStep(step: CheckoutStepStatus): ReactNode {
        switch (step.type) {
            case CheckoutStepType.Customer:
                return this.renderCustomerStep(step);

            case CheckoutStepType.Shipping:
                return this.renderDeliveryStep(step);

            case CheckoutStepType.Billing:
                return this.renderBillingStep(step);

            case CheckoutStepType.Payment:
                return this.renderPaymentStep(step);

            default:
                return null;
        }
    }

    private renderCustomerStep(step: CheckoutStepStatus): ReactNode {
        const { isGuestEnabled, isShowingWalletButtonsOnTop } = this.props;
        const {
            customerViewType = isGuestEnabled ? CustomerViewType.Guest : CustomerViewType.Login,
            isSubscribed,
        } = this.state;

        return (
            <CheckoutStep
                {...step}
                heading={<TranslatedString id="customer.customer_heading" />}
                key={step.type}
                onEdit={this.handleEditStep}
                onExpanded={this.handleExpanded}
                suggestion={<CheckoutSuggestion />}
                summary={
                    <CustomerInfo
                        onSignOut={this.handleSignOut}
                        onSignOutError={this.handleError}
                    />
                }
            >
                <Customer
                    checkEmbeddedSupport={this.checkEmbeddedSupport}
                    isEmbedded={isEmbedded()}
                    isSubscribed={isSubscribed}
                    isWalletButtonsOnTop={isShowingWalletButtonsOnTop || this.pickupController.isPickup() ||
                        this.hasNfaItems() || this.requiresManagedFflShipping()}
                    onAccountCreated={this.navigateToNextIncompleteStep}
                    onChangeViewType={this.setCustomerViewType}
                    onContinueAsGuest={this.navigateToNextIncompleteStep}
                    onContinueAsGuestError={this.handleError}
                    onReady={this.handleReady}
                    onSignIn={this.navigateToNextIncompleteStep}
                    onSignInError={this.handleError}
                    onSubscribeToNewsletter={this.handleNewsletterSubscription}
                    onUnhandledError={this.handleUnhandledError}
                    onWalletButtonClick={this.handleWalletButtonClick}
                    step={step}
                    viewType={customerViewType}
                />
            </CheckoutStep>
        );
    }

    private renderDeliveryStep(step: CheckoutStepStatus): ReactNode {
        const { pickup } = this.state;
        const isDealer = this.state.fflLineItems.length > 0 ||
            (this.state.fflStateRestrictedItems.length > 0 && this.state.withAmmoSubscription);
        const shell = isDealer ? this.renderDealerShippingStep(step) : this.renderShippingStep(step);

        if (!shell) {
            return shell;
        }

        const active = this.pickupController.isPickup();
        // Initial multi-shipping detection also counts AutoFFL's dealer/customer
        // split. Only a shopper's explicit choice makes that dealer flow multi-shipping.
        const multiShipping = this.state.isMultiShippingMode &&
            (!isDealer || this.hasExplicitMultiShippingChoice);
        const offer = this.state.enableInStorePickup &&
            !multiShipping && !this.isPickupSessionBlocked();
        const choice = pickup.choices.find(({ id }) => id ===
            this.props.consignments?.[0]?.selectedPickupOption?.pickupMethodId);
        const summary = active && choice ? <div className="staticConsignment">
            <strong><TranslatedString id="pickup.summary_heading" /></strong>
            <div>{choice.location.label} — {choice.displayName}</div>
            <div>{pickupAddress(choice.location)}</div>
        </div> : shell.props.summary;

        return React.cloneElement(shell, {
            heading: shell.props.heading,
            isComplete: active ? this.pickupController.isReady() : step.isComplete,
            isEditable: active ? !pickup.transitioning : step.isEditable,
            summary,
        }, active ? <PickupShipping
            pickup={pickup}
            customerMessage={this.props.getCheckoutState().data.getCheckout()?.customerMessage}
            orderCommentDraft={this.state.shippingOrderCommentDraft}
            showOrderComments={Boolean(this.props.getCheckoutState().data.getConfig()?.checkoutSettings.enableOrderComments)}
            onConfirm={(message) => this.pickupController.confirm(message)}
            onOrderCommentChange={this.setShippingOrderCommentDraft}
            onShipping={(message) => this.pickupController.chooseShipping(message)}
            onSelect={(id) => this.pickupController.chooseMethod(id)}
            onZipChange={(zip) => this.pickupController.setZip(zip)}
            onSearch={() => void this.pickupController.search()}
            onRetry={() => void this.pickupController.refresh()}
        /> : <>
            {offer && <FulfillmentChoice
                intent="shipping"
                disabled={pickup.transitioning}
                onChange={(intent) => {
                    if (intent === 'pickup') {
                        this.pickupController
                            .choosePickup(this.state.shippingOrderCommentDraft)
                            .catch((error: unknown) => this.handleUnhandledError(
                                error instanceof Error ? error : new Error('Unable to select pickup'),
                            ));
                    }
                }}
            />}
            <div onChangeCapture={(event) => {
                const input = event.target as HTMLInputElement;
                if (input.name === 'orderComment') {
                    this.setShippingOrderCommentDraft(input.value);
                }
            }}>{shell.props.children}</div>
        </>);
    }

    private renderShippingStep(step: CheckoutStepStatus): ReactNode {
        const { hasCartChanged, cart, consignments = [] } = this.props;

        const { isBillingSameAsShipping, isMultiShippingMode } = this.state;

        if (!cart) {
            return;
        }

        return (
            <CheckoutStep
                {...step}
                heading={<TranslatedString id="shipping.shipping_heading" />}
                key={step.type}
                onEdit={this.handleEditStep}
                onExpanded={this.handleExpanded}
                summary={consignments.map((consignment) => (
                    <div className="staticConsignmentContainer" key={consignment.id}>
                        <StaticConsignment
                            cart={cart}
                            compactView={consignments.length < 2}
                            consignment={consignment}
                        />
                    </div>
                ))}
            >
                <LazyContainer loadingSkeleton={<AddressFormSkeleton />}>
                    <Shipping
                        cartHasChanged={hasCartChanged}
                        isBillingSameAsShipping={isBillingSameAsShipping}
                        isMultiShippingMode={isMultiShippingMode}
                        navigateNextStep={this.handleShippingNextStep}
                        onCreateAccount={this.handleShippingCreateAccount}
                        onReady={this.handleReady}
                        onSignIn={this.handleShippingSignIn}
                        onToggleMultiShipping={this.handleToggleMultiShipping}
                        onUnhandledError={this.handleUnhandledError}
                        onOrderCommentChange={this.setShippingOrderCommentDraft}
                        orderCommentDraft={this.state.shippingOrderCommentDraft}
                        step={step}
                    />
                </LazyContainer>
            </CheckoutStep>
        );
    }

    private renderDealerShippingStep(step: CheckoutStepStatus): ReactNode {
          const {
              hasCartChanged,
              cart,
              consignments,
          } = this.props;

          const fflConsignmentItems = this.state.fflLineItems.map(fflItem => ({ itemId: fflItem.id, quantity: fflItem.quantity }));
          const stateRestrictedConsignmentItems = this.state.fflStateRestrictedItems.map(fflItem => ({ itemId: fflItem.id, quantity: fflItem.quantity }));

          if (!cart) {
              return;
          }

          return (
              <CheckoutStep
                  { ...step }
                  heading={ <TranslatedString id="shipping.ffl_shipping_heading" /> }
                  key={ step.type }
                  onEdit={ this.handleEditStep }
                  onExpanded={ this.handleExpanded }
                  summary={ consignments.map(consignment =>
                      <div className="staticConsignmentContainer" key={ consignment.id }>
                          <StaticConsignment
                              cart={ cart }
                              compactView={ consignments.length < 2 }
                              consignment={ consignment }
                          />
                      </div>) }
              >
                  <LazyContainer>
                    <DealerShipping
                        cartHasChanged={ hasCartChanged }
                        confirmedAmmoRoutingSession={ this.state.confirmedAmmoRoutingSession }
                        customerAddressSelection={ this.state.customerAddressSelection }
                        fflConsignmentCoordinator={ this.fflConsignmentCoordinator }
                        fflProducts={ this.state.fflProducts }
                        fflConsignmentItems={ fflConsignmentItems }
                        isMultiShippingMode={ true }
                        navigateNextStep={ this.handleShippingNextStep }
                        onCreateAccount={ this.handleShippingCreateAccount }
                        onHandoffError={ (error) => this.props.errorLogger.log(error) }
                        onSignIn={ this.handleShippingSignIn }
                        onToggleMultiShipping={ this.handleToggleMultiShipping }
                        onUnhandledError={ this.handleUnhandledError }
                        stateRestrictedConsignmentItems={ stateRestrictedConsignmentItems }
                        storeHash={ this.state.storeHash }
                        selectedFFL={ this.state.selectedFFL }
                        fflToOrderComments={ this.state.fflToOrderComments }
                        clearConfirmedAmmoRoutingSession={ this.clearConfirmedAmmoRoutingSession }
                        confirmAmmoRoutingSession={ this.confirmAmmoRoutingSession }
                        setSelectedFFL={ this.setSelectedFFL }
                        setCustomerAddressSelection={ this.setCustomerAddressSelection }
                        setFFLtoOrderComments={ this.setFFLtoOrderComments }
                        setWithAmmoSubscription={ this.setWithAmmoSubscription }
                        onOrderCommentChange={ this.setShippingOrderCommentDraft }
                        orderCommentDraft={ this.state.shippingOrderCommentDraft }
                    />
                  </LazyContainer>
              </CheckoutStep>
          );
        }

    private renderBillingStep(step: CheckoutStepStatus): ReactNode {
        const { billingAddress } = this.props;

        return (
            <CheckoutStep
                {...step}
                heading={<TranslatedString id="billing.billing_heading" />}
                key={step.type}
                onEdit={this.handleEditStep}
                onExpanded={this.handleExpanded}
                summary={billingAddress && <StaticBillingAddress address={billingAddress} />}
            >
                <LazyContainer loadingSkeleton={<AddressFormSkeleton />}>
                    <Billing
                        navigateNextStep={this.navigateToNextIncompleteStep}
                        onReady={this.handleReady}
                        onUnhandledError={this.handleUnhandledError}
                    />
                </LazyContainer>
            </CheckoutStep>
        );
    }

    private renderPaymentStep(step: CheckoutStepStatus): ReactNode {
        const { consignments, cart, errorLogger } = this.props;

        return (
            <CheckoutStep
                {...step}
                heading={<TranslatedString id="payment.payment_heading" />}
                key={step.type}
                onEdit={this.handleEditStep}
                onExpanded={this.handleExpanded}
            >
                <LazyContainer loadingSkeleton={<ChecklistSkeleton />}>
                    <Payment
                        pickupPreflight={this.pickupPreflight}
                        fflShippingPreflight={this.fflShippingPreflight}
                        checkEmbeddedSupport={this.checkEmbeddedSupport}
                        errorLogger={errorLogger}
                        isEmbedded={isEmbedded()}
                        isUsingMultiShipping={
                            cart && consignments
                                ? isUsingMultiShipping(consignments, cart.lineItems)
                                : false
                        }
                        onCartChangedError={this.handleCartChangedError}
                        onFinalize={this.navigateToOrderConfirmation}
                        onReady={this.handleReady}
                        onSubmit={this.navigateToOrderConfirmation}
                        onSubmitError={this.handleError}
                        onUnhandledError={this.handleUnhandledError}
                        storeHash={this.state.storeHash}
                    />
                </LazyContainer>
            </CheckoutStep>
        );
    }

    private renderCartSummary(): ReactNode {
        return (
            <MobileView>
                {(matched) => {
                    if (matched) {
                        return (
                            <LazyContainer>
                                <Extension region={ExtensionRegion.SummaryAfter} />
                                <CartSummaryDrawer />
                            </LazyContainer>
                        );
                    }

                    return (
                        <aside className="layout-cart">
                            <LazyContainer>
                                <CartSummary />
                                <Extension region={ExtensionRegion.SummaryAfter} />
                            </LazyContainer>
                        </aside>
                    );
                }}
            </MobileView>
        );
    }

    private navigateToStep(type: CheckoutStepType, options?: { isDefault?: boolean }): void {
        const { clearError, error, steps } = this.props;
        const { activeStepType } = this.state;
        const step = find(steps, { type });

        if (!step) {
            return;
        }

        if (activeStepType === step.type) {
            return;
        }

        if (options && options.isDefault) {
            this.setState({ defaultStepType: step.type });
        } else {
            this.setState({ activeStepType: step.type });
        }

        if (error) {
            clearError(error);
        }
    }

    private handleToggleMultiShipping: () => void = () => {
        const { isMultiShippingMode } = this.state;

        this.hasExplicitMultiShippingChoice = true;
        this.setState({ isMultiShippingMode: !isMultiShippingMode });
    };

    private navigateToNextIncompleteStep: (options?: { isDefault?: boolean }) => void = (
        options,
    ) => {
        const { steps, analyticsTracker } = this.props;
        const { requiresFreshFflSelection, requiresShippingCommentConfirmation } = this.state;
        const activeStepIndex = findIndex(steps, { isActive: true });
        const activeStep = activeStepIndex >= 0 && steps[activeStepIndex];

        if (!activeStep) {
            return;
        }

        const previousStep = steps[Math.max(activeStepIndex - 1, 0)];

        if (previousStep) {
            analyticsTracker.trackStepCompleted(previousStep.type);
        }

        // BigCommerce can consider persisted consignments complete after a
        // refresh. Once the customer step is complete, force every FFL-related
        // checkout through Shipping until that step is successfully submitted.
        if (
            (this.needsPickupConfirmation() ||
                requiresShippingCommentConfirmation ||
                (requiresFreshFflSelection && !this.pickupController.isReady())) &&
            shouldForceFreshFflShippingStep(steps)
        ) {
            this.navigateToStep(CheckoutStepType.Shipping, options);
            return;
        }

        this.navigateToStep(activeStep.type, options);
    };

    private navigateToOrderConfirmation: (orderId?: number) => void = (orderId) => {
        const { steps, analyticsTracker } = this.props;

        analyticsTracker.trackStepCompleted(steps[steps.length - 1].type);

        if (this.embeddedMessenger) {
            this.embeddedMessenger.postComplete();
        }

        SubscribeSessionStorage.removeSubscribeStatus();

        this.setState({ isRedirecting: true }, () => {
            navigateToOrderConfirmation(orderId);
        });
    };

    private checkEmbeddedSupport: (methodIds: string[]) => boolean = (methodIds) => {
        const { embeddedSupport } = this.props;

        return embeddedSupport.isSupported(...methodIds);
    };

    private handleCartChangedError: (error: CartChangedError) => void = () => {
        this.navigateToStep(CheckoutStepType.Shipping);
    };

    private handleConsignmentsUpdated = (state: CheckoutSelectors): void => {
        const { hasSelectedShippingOptions: prevHasSelectedShippingOptions, activeStepType, defaultStepType } =
            this.state;

        const { steps } = this.props;

        const newHasSelectedShippingOptions = hasSelectedShippingOptions(
            state.data.getConsignments() || [],
        );

        const isDefaultStepPaymentOrBilling =
            !activeStepType &&
            (defaultStepType === CheckoutStepType.Payment ||
                defaultStepType === CheckoutStepType.Billing);

        const isShippingStepFinished =
            findIndex(steps, { type: CheckoutStepType.Shipping }) <
                findIndex(steps, { type: activeStepType }) || isDefaultStepPaymentOrBilling;

        if (
            isShippingStepFinished && this.fflShippingConfirmation &&
            !state.data.getOrder?.()?.orderId &&
            !isFflShippingConfirmed(state, this.fflShippingConfirmation)
        ) {
            this.returnToFflShipping(new Error(fflShippingCompanyErrorMessage));
        } else if (
            prevHasSelectedShippingOptions &&
            !newHasSelectedShippingOptions &&
            isShippingStepFinished
        ) {
            this.navigateToStep(CheckoutStepType.Shipping);
            this.setState({ error: new ShippingOptionExpiredError() });
        }

        this.setState({ hasSelectedShippingOptions: newHasSelectedShippingOptions });
    };

    private handleCloseErrorModal: () => void = () => {
        this.setState({ error: undefined });
    };

    private handleExpanded: (type: CheckoutStepType) => void = (type) => {
        const { analyticsTracker } = this.props;

        analyticsTracker.trackStepViewed(type);
    };

    private handleUnhandledError: (error: Error) => void = (error) => {
        this.handleError(error);

        // For errors that are not caught and handled by child components, we
        // handle them here by displaying a generic error modal to the shopper.
        this.setState({ error });
    };

    private handleError: (error: Error) => void = (error) => {
        const { errorLogger } = this.props;

        errorLogger.log(error);

        if (this.embeddedMessenger) {
            this.embeddedMessenger.postError(error);
        }
    };

    private handleEditStep: (type: CheckoutStepType) => void = (type) => {
        if (type === CheckoutStepType.Shipping && this.isFflRelatedCart) {
            this.setState({ requiresShippingCommentConfirmation: true }, () => {
                this.navigateToStep(type);
            });
            return;
        }

        if (
            type !== CheckoutStepType.Customer &&
            type !== CheckoutStepType.Shipping &&
            (this.needsPickupConfirmation() ||
                this.state.requiresShippingCommentConfirmation ||
                (this.state.requiresFreshFflSelection && !this.pickupController.isReady())) &&
            shouldForceFreshFflShippingStep(this.props.steps)
        ) {
            this.navigateToStep(CheckoutStepType.Shipping);
            return;
        }

        this.navigateToStep(type);
    };

    private handleReady: () => void = () => {
        this.navigateToNextIncompleteStep({ isDefault: true });
    };

    private handleNewsletterSubscription: (subscribed: boolean) => void = (subscribed) => {
        this.setState({ isSubscribed: subscribed });
    }

    private handleSignOut: (event: CustomerSignOutEvent) => Promise<void> = async ({
        checkoutState,
        isCartEmpty,
    }) => {
        const { loginUrl, cartUrl, isPriceHiddenFromGuests, isGuestEnabled } = this.props;

        if (checkoutState) {
            const identityKey = getCustomerIdentityKey(checkoutState.data.getCustomer());
            this.customerIdentityKey = identityKey;
            await this.queueCustomerIdentityReset(checkoutState, identityKey);
        } else {
            await this.customerIdentityResetPromise;
        }

        if (isPriceHiddenFromGuests) {
            if (window.top) {
                return (window.top.location.href = cartUrl);
            }
        }

        if (this.embeddedMessenger) {
            this.embeddedMessenger.postSignedOut();
        }

        if (isGuestEnabled) {
            this.setCustomerViewType(CustomerViewType.Guest);
        }

        if (isCartEmpty) {
            this.setState({ isCartEmpty: true });

            if (!isEmbedded()) {
                if (window.top) {
                    return window.top.location.assign(loginUrl);
                }
            }
        }

        this.navigateToStep(CheckoutStepType.Customer);
    };

    private handleShippingNextStep = (
        isBillingSameAsShipping: boolean,
        confirmation?: FflShippingConfirmation,
    ) => {
        if (this.needsPickupConfirmation()) { return; }
        this.fflShippingConfirmation = confirmation;
        this.setState(
            {
                isBillingSameAsShipping,
                requiresFreshFflSelection: false,
                requiresShippingCommentConfirmation: false,
            },
            () => {
                if (isBillingSameAsShipping) {
                    this.navigateToNextIncompleteStep();
                } else {
                    this.navigateToStep(CheckoutStepType.Billing);
                }
            },
        );
    };

    private handleShippingSignIn: () => void = () => {
        this.setCustomerViewType(CustomerViewType.Login);
    };

    private handleShippingCreateAccount: () => void = () => {
        this.setCustomerViewType(CustomerViewType.CreateAccount);
    };

    private setCustomerViewType: (viewType: CustomerViewType) => void = (customerViewType) => {
        const { createAccountUrl } = this.props;

        if (customerViewType === CustomerViewType.CreateAccount && isEmbedded()) {
            if (window.top) {
                window.top.location.replace(createAccountUrl);
            }

            return;
        }

        this.navigateToStep(CheckoutStepType.Customer);
        this.setState({ customerViewType });
    };

    private handleBeforeExit: () => void = () => {
        const { analyticsTracker } = this.props;

        analyticsTracker.exitCheckout();
    }

    private setShippingOrderCommentDraft = (value: string): void => {
        if (
            this.state.shippingOrderCommentDraft === value &&
            this.state.requiresShippingCommentConfirmation
        ) {
            return;
        }

        this.setState({
            shippingOrderCommentDraft: value,
            requiresShippingCommentConfirmation: this.isFflRelatedCart,
        });
    };

    private setSelectedFFL: () => void = (value) => {
        if (this.pickupController.isPickup()) { return; }
        this.setState({
            selectedFFL: value,
            requiresShippingCommentConfirmation: this.isFflRelatedCart,
        });
    }

    private setCustomerAddressSelection = (customerAddressSelection?: Address): void => {
        if (this.pickupController.isPickup()) { return; }
        this.setState({ customerAddressSelection });
    };

    private confirmAmmoRoutingSession = (
        confirmedAmmoRoutingSession: ConfirmedAmmoRoutingSession,
    ): void => {
        if (this.pickupController.isPickup()) { return; }
        const cartId = this.props.getCheckoutState()?.data?.getCart?.()?.id;

        if (
            confirmedAmmoRoutingSession.cartId !== cartId ||
            confirmedAmmoRoutingSession.customerIdentityKey !== this.customerIdentityKey
        ) {
            return;
        }

        this.setState({
            confirmedAmmoRoutingSession,
            customerAddressSelection: confirmedAmmoRoutingSession.confirmedCustomerAddress,
        });
    };

    private clearConfirmedAmmoRoutingSession = (): void => {
        this.setState({
            confirmedAmmoRoutingSession: undefined,
            customerAddressSelection: undefined,
        });
    };

    private setFFLtoOrderComments: () => void = (value) => {
        this.setState({
            fflToOrderComments: value,
            requiresShippingCommentConfirmation: this.isFflRelatedCart,
        });
    }

    private setWithAmmoSubscription: () => void = (value) => {
        this.setState({ withAmmoSubscription: value });
    }

    private handleWalletButtonClick: (methodName: string) => void = (methodName) => {
        const { analyticsTracker } = this.props;

        analyticsTracker.walletButtonClick(methodName);
    }
}

export default withExtension(
    withAnalytics(withLanguage(withCheckout(mapToCheckoutProps)(Checkout))),
);
