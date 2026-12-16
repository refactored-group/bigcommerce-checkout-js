import { act, renderHook, waitFor } from '@testing-library/react';

import { useCheckout, useExtensions } from '@bigcommerce/checkout/contexts';

import { getCheckout } from '../checkouts.mock';

import { useLoadCheckout } from './useLoadCheckout';

jest.mock('@bigcommerce/checkout/contexts');

describe('useLoadCheckout', () => {
    const mockCheckoutService = {
        loadCheckout: jest.fn(),
        hydrateInitialState: jest.fn(),
    };
    const mockExtensionService = {
        loadExtensions: jest.fn(),
    };
    const checkoutId = 'xxxx-xxxx-xxxx-xxxx';

    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();

        (useCheckout as jest.Mock).mockReturnValue({
            checkoutService: mockCheckoutService,
            checkoutState: {
                data: {
                    getCheckout: () => undefined,
                },
            },
        });

        (useExtensions as jest.Mock).mockReturnValue({
            extensionService: mockExtensionService,
        });

        mockCheckoutService.loadCheckout.mockResolvedValue(getCheckout());
        mockExtensionService.loadExtensions.mockResolvedValue([]);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('should initialize with isLoadingCheckout as true', async () => {
        const { result } = renderHook(() => useLoadCheckout(checkoutId));

        await act(async () => {
            await waitFor(() => {
                expect(mockExtensionService.loadExtensions).toHaveBeenCalled();
            });

            expect(result.current.isLoadingCheckout).toBe(true);
        });
    });

    it('reports a recoverable error after three failed attempts and retries on demand', async () => {
        mockCheckoutService.loadCheckout.mockRejectedValue(new Error('Network error'));

        const { result } = renderHook(() => useLoadCheckout(checkoutId));

        await act(async () => {
            await jest.advanceTimersByTimeAsync(6000);
        });
        expect(mockCheckoutService.loadCheckout).toHaveBeenCalledTimes(3);
        expect(result.current.loadError).toBeInstanceOf(Error);
        mockCheckoutService.loadCheckout.mockResolvedValue(getCheckout());
        await act(async () => {
            result.current.retry();
        });
        expect(result.current.isLoadingCheckout).toBe(false);
        expect(result.current.loadError).toBeUndefined();
    });

    it('hydrates preloaded data without fetching the cart twice', async () => {
        const initial = { checkout: getCheckout() };
        const { result } = renderHook(() => useLoadCheckout(checkoutId, initial));

        await act(async () => {
            await jest.advanceTimersByTimeAsync(100);
        });
        expect(mockCheckoutService.hydrateInitialState).toHaveBeenCalledWith(initial);
        expect(mockCheckoutService.loadCheckout).not.toHaveBeenCalled();
        expect(result.current.isLoadingCheckout).toBe(false);
    });

    it('ignores completion and cancels retries after the checkout changes', async () => {
        let complete = () => {};

        mockCheckoutService.loadCheckout
            .mockImplementationOnce(
                () =>
                    new Promise<void>((resolve) => {
                        complete = resolve;
                    }),
            )
            .mockRejectedValue(new Error('unavailable'));

        const { result, rerender, unmount } = renderHook((id: string) => useLoadCheckout(id), {
            initialProps: checkoutId,
        });

        rerender('replacement');
        await act(async () => {
            complete();
        });
        expect(result.current.isLoadingCheckout).toBe(true);
        unmount();
        await act(async () => {
            await jest.advanceTimersByTimeAsync(6000);
        });
        expect(mockCheckoutService.loadCheckout).toHaveBeenCalledTimes(2);
    });

    it('does not load checkout if initial state is already loaded', async () => {
        const mockCheckoutState = {
            data: {
                getCheckout,
            },
        };

        (useCheckout as jest.Mock).mockReturnValue({
            checkoutService: mockCheckoutService,
            checkoutState: mockCheckoutState,
        });

        renderHook(() => useLoadCheckout(checkoutId));

        await act(async () => {
            expect(mockCheckoutService.loadCheckout).not.toHaveBeenCalled();
            expect(mockExtensionService.loadExtensions).not.toHaveBeenCalled();
        });
    });
});
