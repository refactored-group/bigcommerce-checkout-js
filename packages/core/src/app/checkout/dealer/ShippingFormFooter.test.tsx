import React from 'react';

import { ThemeContext } from '@bigcommerce/checkout/contexts';
import { render, screen } from '@bigcommerce/checkout/test-utils';

import composeFFLCheckoutNotes from '../../order/composeFFLCheckoutNotes';

import ShippingFormFooter, { type ShippingFormFooterProps } from './ShippingFormFooter';

const dealer = { fflID: '6-04-123-01-5F-03791', uuid: 'certificate-uuid' };

describe('dealer ShippingFormFooter comments', () => {
    const defaultProps: ShippingFormFooterProps = {
        cartHasChanged: false,
        customerMessage: composeFFLCheckoutNotes('Customer note', dealer),
        isLoading: false,
        onSubmit: jest.fn().mockResolvedValue(undefined),
        shouldDisableSubmit: false,
        shouldShowOrderComments: true,
        shouldShowShippingOptions: false,
    };

    const renderFooter = (props: Partial<ShippingFormFooterProps> = {}) =>
        render(<ShippingFormFooter {...defaultProps} {...props} />);

    it('shows only customer text and honors an intentional empty draft', () => {
        const view = renderFooter();

        expect(screen.getByRole('textbox')).toHaveValue('Customer note');
        view.unmount();
        renderFooter({ orderCommentDraft: '' });
        expect(screen.getByRole('textbox')).toHaveValue('');
    });

    it.each([true, false])('labels the next action for enhanced=%s', (enhancedThemeV1) => {
        render(
            <ThemeContext.Provider value={{ enhancedThemeV1 }}>
                <ShippingFormFooter {...defaultProps} />
            </ThemeContext.Provider>,
        );
        expect(
            screen.getByRole('button', {
                name: enhancedThemeV1 ? 'Continue to payment' : 'Continue',
            }),
        ).toBeEnabled();
    });

    it('freezes the field while saving and reports hidden-input overflow', () => {
        const view = renderFooter({ isLoading: true });

        expect(screen.getByRole('textbox')).toBeDisabled();
        view.unmount();
        renderFooter({ orderCommentErrorLimit: 1850, shouldShowOrderComments: false });
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
        expect(
            screen.getByText(
                'We could not save the shipping details for this order. Please contact the store before continuing.',
            ),
        ).toBeInTheDocument();
    });
});
