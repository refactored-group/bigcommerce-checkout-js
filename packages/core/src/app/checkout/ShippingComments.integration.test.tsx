import { renderHook } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { act, type FunctionComponent, useState } from 'react';

import { render, screen, waitFor } from '@bigcommerce/checkout/test-utils';

import composeFFLCheckoutNotes from '../order/composeFFLCheckoutNotes';
import { useShippingSubmit } from '../shipping/hooks/useShippingSubmit';

import ShippingFormFooter from './dealer/ShippingFormFooter';

const dealer = {
    fflID: '6-04-123-01-5F-03791',
    uuid: 'certificate-uuid',
};

const Harness: FunctionComponent<{
    readonly mode: 'normal' | 'custom';
    save(message: { customerMessage: string }): Promise<void>;
    handoff(mode: 'normal' | 'custom'): void;
}> = ({ mode, save, handoff }) => {
    const [confirmed, setConfirmed] = useState(false);

    return (
        <>
            <ShippingFormFooter
                cartHasChanged={false}
                customerMessage=""
                isLoading={false}
                onSubmit={async ({ orderComment }: { orderComment: string }) => {
                    try {
                        await save({
                            customerMessage: composeFFLCheckoutNotes(orderComment, dealer),
                        });
                        setConfirmed(true);
                    } catch {
                        setConfirmed(false);
                    }
                }}
                shouldDisableSubmit={false}
                shouldShowOrderComments
                shouldShowShippingOptions={false}
            />
            {confirmed && (
                <button id="stub-payment-handoff" onClick={() => handoff(mode)}>
                    Continue to payment
                </button>
            )}
        </>
    );
};

describe('shipping comment confirmation to payment handoff', () => {
    it.each(['normal', 'custom'] as const)(
        'saves the complete optional-certificate block before the %s handoff',
        async (mode) => {
            let releaseSave: (() => void) | undefined;
            const gate = new Promise<void>((resolve) => {
                releaseSave = resolve;
            });
            const save = jest.fn().mockReturnValue(gate);
            const handoff = jest.fn();

            render(<Harness handoff={handoff} mode={mode} save={save} />);
            await userEvent.type(screen.getByRole('textbox'), 'Customer note');
            await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
            await waitFor(() => expect(save).toHaveBeenCalledTimes(1));

            expect(save).toHaveBeenCalledWith({
                customerMessage: composeFFLCheckoutNotes('Customer note', dealer),
            });
            expect(save.mock.calls[0][0].customerMessage).toContain(
                '|Certificate:https://certificate.automaticffl.com/certificate-uuid',
            );
            expect(
                screen.queryByRole('button', { name: 'Continue to payment' }),
            ).not.toBeInTheDocument();

            await act(async () => {
                releaseSave?.();
                await gate;
            });
            await userEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));

            expect(handoff).toHaveBeenCalledWith(mode);
        },
    );

    it('does not expose a payment handoff when confirmation fails', async () => {
        const save = jest.fn().mockRejectedValue(new Error('save failed'));
        const handoff = jest.fn();

        render(<Harness handoff={handoff} mode="custom" save={save} />);
        await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        expect(
            screen.queryByRole('button', { name: 'Continue to payment' }),
        ).not.toBeInTheDocument();
        expect(handoff).not.toHaveBeenCalled();
    });
});

describe('native Shipping submit', () => {
    const setup = (draft?: string) => {
        const save = jest.fn().mockResolvedValue(undefined);
        const next = jest.fn();
        const error = jest.fn();
        const addresses = jest.fn().mockResolvedValue(false);
        const customerMessage = composeFFLCheckoutNotes('Shopper note', dealer);
        const view = renderHook(
            (current?: string) =>
                useShippingSubmit({
                    customerMessage,
                    orderCommentDraft: current,
                    updateCheckout: save,
                    navigateNextStep: next,
                    onUnhandledError: error,
                }),
            { initialProps: draft },
        );

        return { ...view, addresses, error, save, next, customerMessage };
    };

    it('removes the old generated block without discarding shopper text', async () => {
        const { result, customerMessage, save, next } = setup();

        await result.current(customerMessage);
        expect(save).toHaveBeenCalledWith({ customerMessage: 'Shopper note' });
        expect(next).toHaveBeenCalledWith(false);
    });

    it('ignores a double click and waits for a fresh confirmation after a draft is cleared', async () => {
        const { result, addresses, rerender, save, next } = setup('Draft');
        let release = () => {};

        save.mockImplementationOnce(
            () =>
                new Promise((done) => {
                    release = () => done(undefined);
                }),
        );

        const pending = result.current('Draft', addresses);

        await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        await result.current('Draft', addresses);
        expect(addresses).toHaveBeenCalledTimes(1);
        rerender('');
        release();
        await pending;
        expect(next).not.toHaveBeenCalled();
        await result.current('', addresses);
        expect(save).toHaveBeenLastCalledWith({ customerMessage: '' });
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('stays on Shipping when saving fails, then retries the exact 2,000-character message', async () => {
        const { result, save, next, error, addresses } = setup();
        const value = 'x'.repeat(2000);

        await result.current(`${value}x`, addresses);
        expect(addresses).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
        save.mockRejectedValueOnce(new Error('offline'));
        await result.current(value);
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledTimes(2);
        await result.current(value);
        expect(save).toHaveBeenLastCalledWith({ customerMessage: value });
        expect(next).toHaveBeenCalledTimes(1);
    });

    it('does not save a note or advance after leaving Shipping during address work', async () => {
        const { result, unmount, save, next, addresses } = setup();
        const pending = result.current('Draft', addresses);

        unmount();
        await pending;
        expect(save).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });
});
