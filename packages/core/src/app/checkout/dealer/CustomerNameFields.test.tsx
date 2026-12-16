import userEvent from '@testing-library/user-event';
import React from 'react';

import { render, screen } from '@bigcommerce/checkout/test-utils';

import CustomerNameFields from './CustomerNameFields';

describe('Recipient names', () => {
    it.each([false, true])(
        'keeps label targets, errors and change handlers with floating labels=%s',
        async (floating) => {
            const onChange = jest.fn();

            render(
                <CustomerNameFields
                    firstName=""
                    firstNameError
                    isFloatingLabelEnabled={floating}
                    lastName=""
                    lastNameError
                    onChange={onChange}
                />,
            );

            const verifyField = async (label: string, name: string, autocomplete: string) => {
                const input = screen.getByLabelText(label);
                const caption = screen.getByText(label);

                expect(input).toHaveAccessibleName(`${label} ${label} is required`);
                expect(input).toHaveAttribute('autocomplete', autocomplete);

                if (floating) {
                    expect(input).toHaveClass('floating-input');
                    expect(input).toHaveAttribute('placeholder', ' ');
                    expect(caption).toHaveClass('floating-label');
                } else {
                    expect(input).not.toHaveClass('floating-input');
                    expect(input).not.toHaveAttribute('placeholder');
                    expect(caption).not.toHaveClass('floating-label');
                }

                await userEvent.click(caption);
                expect(input).toHaveFocus();
                await userEvent.keyboard('A');
                expect(onChange).toHaveBeenLastCalledWith('A', `${name}Input`);
            };

            await verifyField('First Name', 'firstName', 'given-name');
            await verifyField('Last Name', 'lastName', 'family-name');
        },
    );
});
