import { createCheckoutService } from '@bigcommerce/checkout-sdk';
import { act, renderHook, waitFor } from '@testing-library/react';

import { getCart } from '../../cart/carts.mock';
import { getStoreConfig } from '../../config/config.mock';
import { getCustomer, getGuestCustomer } from '../../customer/customers.mock';
import { getConsignment } from '../../shipping/consignment.mock';
import getFflLineItems from '../../shipping/getFflLineItems';
import { createFflConsignmentCoordinator } from '../dealer/fflConsignmentCoordinator';
import { getCustomerIdentityKey } from '../dealer/fflShippingCompany';
import { fetchCheckoutStoreSettings } from '../loadCheckoutStoreSettings';

import { deliveryKey, useDeliverySession } from './useDeliverySession';

jest.mock('../../shipping/getFflLineItems');
jest.mock('../loadCheckoutStoreSettings');
jest.mock('../dealer/fflConsignmentCoordinator', () => ({
    ...jest.requireActual('../dealer/fflConsignmentCoordinator'),
    createFflConsignmentCoordinator: jest.fn(),
}));

describe('delivery session ownership', () => {
    const setup = () => {
        const service = createCheckoutService();
        const { data } = service.getState();
        const cart = getCart();
        const config = getStoreConfig();
        const state = service.getState();
        const reset = jest.fn().mockResolvedValue({ status: 'fulfilled', checkoutState: state });
        const coordinator = {
            clearAll: reset,
            suspendShipping: jest.fn(),
            resumeShipping: jest.fn(),
            supersedePendingShipping: jest.fn(),
            dispose: jest.fn(),
            configureHandoff: jest.fn(),
            reconcile: jest.fn(),
            deactivateHandoff: jest.fn(),
            selectPickup: jest.fn(),
        };

        jest.mocked(createFflConsignmentCoordinator).mockReturnValue(coordinator);
        jest.mocked(getFflLineItems).mockResolvedValue([[], cart.lineItems.physicalItems, []]);
        jest.mocked(fetchCheckoutStoreSettings).mockResolvedValue({ enable_in_store_pickup: true });
        jest.spyOn(data, 'getCart').mockReturnValue(cart);
        jest.spyOn(data, 'getConfig').mockReturnValue(config);
        jest.spyOn(data, 'getConsignments').mockReturnValue([getConsignment()]);

        const customer = jest.spyOn(data, 'getCustomer').mockReturnValue(getGuestCustomer());

        jest.spyOn(service, 'loadShippingOptions').mockResolvedValue(state);
        jest.spyOn(service, 'loadShippingAddressFields').mockResolvedValue(state);

        const log = jest.fn();
        const renderSession = () =>
            renderHook(() =>
                useDeliverySession(
                    service,
                    deliveryKey(
                        config.storeProfile.storeHash,
                        data.getCart(),
                        getCustomerIdentityKey(data.getCustomer()),
                    ),
                    log,
                ),
            );

        return { customer, cart, coordinator, reset, renderSession, log, service };
    };

    afterEach(() => jest.resetAllMocks());

    it.each([true, false])(
        'cleans a stale delivery before exposing checkout and retries a failed delete (guest=%s)',
        async (guest) => {
            const { customer, coordinator, service, renderSession } = setup();
            const { data } = service.getState();
            const shipment = getConsignment();
            let message =
                'Call |FFL#0-00-000-01-8A-00001|Expiration:01/01/2028|EZcheck:https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?licsRegn=0&licsDis=00&licsSeq=00001';

            if (!guest) customer.mockReturnValue(getCustomer());
            jest.mocked(getFflLineItems).mockResolvedValue([[], [], []]);
            jest.spyOn(data, 'getCheckout').mockImplementation(
                () => ({ customerMessage: message }) as ReturnType<typeof data.getCheckout>,
            );
            jest.spyOn(service, 'updateCheckout').mockImplementation(async (body) => {
                message = body.customerMessage || '';

                return service.getState();
            });
            jest.spyOn(service, 'deleteConsignment')
                .mockResolvedValueOnce(service.getState())
                .mockImplementation(async () => {
                    jest.mocked(data.getConsignments).mockReturnValue([]);

                    return service.getState();
                });

            const { result } = renderSession();

            await waitFor(() => expect(result.current.failed).toBe(true));
            expect(result.current.session).toBeUndefined();
            act(() => result.current.retry());
            await waitFor(() => expect(result.current.session?.addressReviewPending).toBe(true));
            expect(service.deleteConsignment).toHaveBeenCalledWith(shipment.id);
            expect(message).toBe('Call ');
            expect(coordinator.clearAll).not.toHaveBeenCalled();
            sessionStorage.clear();
        },
    );

    it('serializes restored guest cleanup, resets on login and ignores the old selection', async () => {
        const { customer, reset, renderSession, coordinator } = setup();
        const { result, rerender, unmount } = renderSession();

        await waitFor(() => expect(result.current.session?.managed).toBe(true));
        expect(reset).toHaveBeenCalledTimes(1);

        const guest = result.current.session;

        act(() => guest?.change({ draft: 'guest draft', confirmed: true }));
        customer.mockReturnValue({ ...getGuestCustomer(), email: 'updated@example.com' });
        rerender();
        expect(result.current.session?.draft).toBe('guest draft');
        customer.mockReturnValue(getCustomer());
        rerender();
        expect(result.current.session).toBeUndefined();
        await waitFor(() => expect(result.current.session?.managed).toBe(true));
        expect(reset).toHaveBeenCalledTimes(2);
        expect(result.current.session?.coordinator).toBe(coordinator);
        act(() => guest?.change({ draft: 'stale' }));
        expect(result.current.session?.draft).toBeUndefined();
        expect(result.current.session?.confirmed).toBe(false);
        unmount();
        expect(coordinator.dispose).toHaveBeenCalledTimes(1);
        expect(guest?.current()).toBe(false);
    });

    it('blocks a failed reset until retry completes', async () => {
        const { reset, renderSession } = setup();

        reset.mockResolvedValueOnce({ status: 'failed', error: new Error('failed cleanup') });

        const { result } = renderSession();

        await waitFor(() => expect(result.current.failed).toBe(true));
        expect(result.current.session).toBeUndefined();
        act(() => result.current.retry());
        await waitFor(() => expect(result.current.session?.managed).toBe(true));
        expect(reset).toHaveBeenCalledTimes(2);
    });

    it('discards delayed classification when the cart changes to digital only', async () => {
        const { cart, renderSession, reset } = setup();
        let resolve = () => {};
        const physical = cart.lineItems.physicalItems;

        jest.mocked(getFflLineItems).mockImplementationOnce(
            () =>
                new Promise((done) => {
                    resolve = () => done([[], physical, []]);
                }),
        );

        const { result, rerender } = renderSession();

        cart.lineItems.physicalItems = [];
        rerender();
        await waitFor(() => expect(result.current.session?.managed).toBe(false));
        await act(async () => {
            resolve();
        });
        expect(result.current.session?.managed).toBe(false);
        expect(reset).not.toHaveBeenCalled();
        expect(getFflLineItems).toHaveBeenCalledTimes(1);
    });
});
