import loadCheckoutStoreSettings from './loadCheckoutStoreSettings';

describe('checkout store settings', () => {
    const originalFetch = global.fetch;
    const log = jest.fn();

    beforeEach(() => {
        global.fetch = jest.fn();
        log.mockClear();
    });

    afterEach(() => {
        global.fetch = originalFetch;
    });

    it.each([true, false, undefined, null, 'true', 1])(
        'requires an explicit true setting (received %s)',
        async (value) => {
            (global.fetch as jest.Mock).mockResolvedValue({
                ok: true,
                json: async () => ({
                    enable_in_store_pickup: value,
                    append_ffl_to_company_name: value,
                }),
            });

            const settings = await loadCheckoutStoreSettings('store-hash', log);

            expect(settings.enableInStorePickup).toBe(value === true);
            expect(settings.appendFflToCompanyName).toBe(
                typeof value === 'boolean' ? value : undefined,
            );
            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('/store-front/api/stores/store-hash'),
                expect.any(Object),
            );
        },
    );

    it.each(['network', 'status', 'json'])('keeps pickup off on a %s failure', async (failure) => {
        if (failure === 'network') {
            (global.fetch as jest.Mock).mockRejectedValue(new Error('offline'));
        } else {
            (global.fetch as jest.Mock).mockResolvedValue({
                ok: failure !== 'status',
                status: 503,
                json: async () => {
                    throw new Error('Invalid JSON');
                },
            });
        }

        expect(await loadCheckoutStoreSettings('store-hash', log)).toEqual({
            enableInStorePickup: false,
        });
        expect(log).toHaveBeenCalledTimes(1);
    });

    it('releases checkout initialization when store settings never arrive', async () => {
        jest.useFakeTimers();

        try {
            (global.fetch as jest.Mock).mockImplementation(
                (_url, init?: RequestInit) =>
                    new Promise<Response>((_, reject) => {
                        init?.signal?.addEventListener('abort', () =>
                            reject(new Error('Timed out')),
                        );
                    }),
            );

            const settings = loadCheckoutStoreSettings('store-hash', log);

            jest.advanceTimersByTime(4_999);
            expect((global.fetch as jest.Mock).mock.calls[0][1].signal.aborted).toBe(false);
            jest.advanceTimersByTime(1);
            await expect(settings).resolves.toEqual({ enableInStorePickup: false });
            expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: 'Timed out' }));
        } finally {
            jest.useRealTimers();
        }
    });
});
