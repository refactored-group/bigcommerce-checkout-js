import classNames from 'classnames';
import React, { type FunctionComponent } from 'react';

import { Label, TextInput } from '@bigcommerce/checkout/ui';

interface CustomerNameFieldsProps {
    firstName: string;
    firstNameError: boolean;
    isFloatingLabelEnabled: boolean;
    lastName: string;
    lastNameError: boolean;
    onChange(value: string, fieldId: string): void;
}

// DealerShipping controls these values separately from the address dialog's Formik fields.
const CustomerNameFields: FunctionComponent<CustomerNameFieldsProps> = ({
    firstName,
    firstNameError,
    isFloatingLabelEnabled: floating,
    lastName,
    lastNameError,
    onChange,
}) => {
    const renderName = (name: 'firstName' | 'lastName', value: string, error: boolean) => {
        const first = name === 'firstName';
        const id = first ? 'recipientFirstNameInput' : 'recipientLastNameInput';
        const title = first ? 'First Name' : 'Last Name';
        const label = (
            <Label htmlFor={id} id={`${id}-label`} isFloatingLabelEnabled={floating}>
                {title}
            </Label>
        );
        const input = (
            <TextInput
                aria-labelledby={`${id}-label ${id}-field-error-message`}
                autoComplete={first ? 'given-name' : 'family-name'}
                id={id}
                isFloatingLabelEnabled={floating}
                name={name}
                onChange={(event) => onChange(event.target.value, `${name}Input`)}
                value={value}
            />
        );

        return (
            <div
                className={classNames('dynamic-form-field', `dynamic-form-field--${name}`, {
                    'floating-form-field': floating,
                    'form-field--error': error,
                })}
            >
                {/* BigCommerce floats the label immediately following a focused or filled input. */}
                <div className="form-field">
                    {!floating && label}
                    {input}
                    {floating && label}
                    {error && (
                        <ul className="form-field-errors">
                            <li className="form-field-error">
                                <label
                                    aria-live="polite"
                                    className="form-inlineMessage"
                                    htmlFor={id}
                                    id={`${id}-field-error-message`}
                                    role="alert"
                                >
                                    {title} is required
                                </label>
                            </li>
                        </ul>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="checkout-address recipient-name-fields form-fieldset">
            {renderName('firstName', firstName, firstNameError)}
            {renderName('lastName', lastName, lastNameError)}
        </div>
    );
};

export default CustomerNameFields;
