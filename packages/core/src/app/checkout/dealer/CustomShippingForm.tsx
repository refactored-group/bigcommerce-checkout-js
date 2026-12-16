import React from 'react';
import './CustomShippingForm.scss';

interface CustomShippingFormProps {
    companyInput: string;
    companyInputError: boolean;
    phoneInput: string;
    phoneInputError: boolean;
    fieldRequirements: Record<string, boolean>;
    addressLine1Input: string;
    addressLine1InputError: boolean;
    addressLine2Input: string;
    addressLine2InputError: boolean;
    cityInput: string;
    cityInputError: boolean;
    postCodeInput: string;
    postCodeInputError: boolean;
    onChangeCustomShippingField: any;
    countryDropdown?: React.ReactNode;
}

export default class CustomShippingForm extends React.PureComponent<CustomShippingFormProps> {
    constructor(props: any) {
        super(props);

        this.onChangeField = this.onChangeField.bind(this);
    }

    onChangeField(event: any): void {
        const value = event.target.value;
        const fieldId = event.target.id;

        this.props.onChangeCustomShippingField(value, fieldId);
    }

    private isFieldRequired(stateKey: string): boolean {
        return this.props.fieldRequirements[stateKey] ?? false;
    }

    render() {
        return (
            <div className="checkout-address">
                <div
                    className={`dynamic-form-field dynamic-form-field--company ${
                        this.props.companyInputError ? 'form-field--error' : ''
                    }`}
                >
                    <div className="form-field">
                        <label
                            className="form-label optimizedCheckout-form-label"
                            htmlFor="companyInput"
                            id="companyInput-label"
                        >
                            Company Name{' '}
                            {!this.isFieldRequired('customCompanyInput') && (
                                <small className="optimizedCheckout-contentSecondary">
                                    (Optional)
                                </small>
                            )}
                        </label>
                        <input
                            aria-labelledby="companyInput-label companyInput-field-error-message"
                            autoComplete="organization"
                            className="form-input optimizedCheckout-form-input"
                            id="companyInput"
                            name="company"
                            onChange={this.onChangeField}
                            type="text"
                            value={this.props.companyInput}
                        />
                        <ul
                            className={`form-field-errors ${this.props.companyInputError ? '' : 'hide'}`}
                        >
                            <li className="form-field-error">
                                <label
                                    aria-live="polite"
                                    className="form-inlineMessage"
                                    htmlFor="companyInput"
                                    id="companyInput-field-error-message"
                                    role="alert"
                                >
                                    Company Name is required
                                </label>
                            </li>
                        </ul>
                    </div>
                </div>
                <div
                    className={`dynamic-form-field dynamic-form-field--phone ${
                        this.props.phoneInputError ? 'form-field--error' : ''
                    }`}
                >
                    <div className="form-field">
                        <label
                            className="form-label optimizedCheckout-form-label"
                            htmlFor="phoneInput"
                            id="phoneInput-label"
                        >
                            Phone Number{' '}
                            {!this.isFieldRequired('customPhoneInput') && (
                                <small className="optimizedCheckout-contentSecondary">
                                    (Optional)
                                </small>
                            )}
                        </label>
                        <input
                            aria-labelledby="phoneInput-label phoneInput-field-error-message"
                            autoComplete="tel"
                            className="form-input optimizedCheckout-form-input"
                            id="phoneInput"
                            name="phone"
                            onChange={this.onChangeField}
                            type="tel"
                            value={this.props.phoneInput}
                        />
                        <ul
                            className={`form-field-errors ${this.props.phoneInputError ? '' : 'hide'}`}
                        >
                            <li className="form-field-error">
                                <label
                                    aria-live="polite"
                                    className="form-inlineMessage"
                                    htmlFor="phoneInput"
                                    id="phoneInput-field-error-message"
                                    role="alert"
                                >
                                    Phone Number is required
                                </label>
                            </li>
                        </ul>
                    </div>
                </div>
                <div
                    className={`dynamic-form-field dynamic-form-field--addressLine1 ${
                        this.props.addressLine1InputError ? 'form-field--error' : ''
                    }`}
                >
                    <div className="form-field">
                        <label
                            className="form-label optimizedCheckout-form-label"
                            htmlFor="addressLine1Input"
                            id="addressLine1Input-label"
                        >
                            Address{' '}
                            {!this.isFieldRequired('customAddressLine1Input') && (
                                <small className="optimizedCheckout-contentSecondary">
                                    (Optional)
                                </small>
                            )}
                        </label>
                        <input
                            aria-labelledby="addressLine1Input-label addressLine1Input-field-error-message"
                            autoComplete="address-line1"
                            className="form-input optimizedCheckout-form-input"
                            id="addressLine1Input"
                            name="address1"
                            onChange={this.onChangeField}
                            type="text"
                            value={this.props.addressLine1Input}
                        />
                        <ul
                            className={`form-field-errors ${
                                this.props.addressLine1InputError ? '' : 'hide'
                            }`}
                        >
                            <li className="form-field-error">
                                <label
                                    aria-live="polite"
                                    className="form-inlineMessage"
                                    htmlFor="addressLine1Input"
                                    id="addressLine1Input-field-error-message"
                                    role="alert"
                                >
                                    Address is required
                                </label>
                            </li>
                        </ul>
                    </div>
                </div>
                <div
                    className={`dynamic-form-field dynamic-form-field--addressLine2 ${
                        this.props.addressLine2InputError ? 'form-field--error' : ''
                    }`}
                >
                    <div className="form-field">
                        <label
                            className="form-label optimizedCheckout-form-label"
                            htmlFor="addressLine2Input"
                            id="addressLine2Input-label"
                        >
                            Apartment/Suite/Building{' '}
                            {!this.isFieldRequired('customAddressLine2Input') && (
                                <small className="optimizedCheckout-contentSecondary">
                                    (Optional)
                                </small>
                            )}
                        </label>
                        <input
                            aria-labelledby="addressLine2Input-label addressLine2Input-field-error-message"
                            autoComplete="address-line2"
                            className="form-input optimizedCheckout-form-input"
                            id="addressLine2Input"
                            name="address2"
                            onChange={this.onChangeField}
                            type="text"
                            value={this.props.addressLine2Input}
                        />
                        <ul
                            className={`form-field-errors ${
                                this.props.addressLine2InputError ? '' : 'hide'
                            }`}
                        >
                            <li className="form-field-error">
                                <label
                                    aria-live="polite"
                                    className="form-inlineMessage"
                                    htmlFor="addressLine2Input"
                                    id="addressLine2Input-field-error-message"
                                    role="alert"
                                >
                                    Apartment/Suite/Building is required
                                </label>
                            </li>
                        </ul>
                    </div>
                </div>

                {/* Render the country dropdown */}
                {this.props.countryDropdown}

                <div
                    className={`dynamic-form-field dynamic-form-field--city ${
                        this.props.cityInputError ? 'form-field--error' : ''
                    }`}
                >
                    <div className="form-field">
                        <label
                            className="form-label optimizedCheckout-form-label"
                            htmlFor="cityInput"
                            id="cityInput-label"
                        >
                            City{' '}
                            {!this.isFieldRequired('customCityInput') && (
                                <small className="optimizedCheckout-contentSecondary">
                                    (Optional)
                                </small>
                            )}
                        </label>
                        <input
                            aria-labelledby="cityInput-label cityInput-field-error-message"
                            autoComplete="address-level2"
                            className="form-input optimizedCheckout-form-input"
                            id="cityInput"
                            name="city"
                            onChange={this.onChangeField}
                            type="text"
                            value={this.props.cityInput}
                        />
                        <ul
                            className={`form-field-errors ${this.props.cityInputError ? '' : 'hide'}`}
                        >
                            <li className="form-field-error">
                                <label
                                    aria-live="polite"
                                    className="form-inlineMessage"
                                    htmlFor="cityInput"
                                    id="cityInput-field-error-message"
                                    role="alert"
                                >
                                    City required
                                </label>
                            </li>
                        </ul>
                    </div>
                </div>
                <div
                    className={`dynamic-form-field dynamic-form-field--postCode ${
                        this.props.postCodeInputError ? 'form-field--error' : ''
                    }`}
                >
                    <div className="form-field">
                        <label
                            className="form-label optimizedCheckout-form-label"
                            htmlFor="postCodeInput"
                            id="postCodeInput-label"
                        >
                            Postal Code{' '}
                            {!this.isFieldRequired('customPostCodeInput') && (
                                <small className="optimizedCheckout-contentSecondary">
                                    (Optional)
                                </small>
                            )}
                        </label>
                        <input
                            aria-labelledby="postCodeInput-label postCodeInput-field-error-message"
                            autoComplete="postal-code"
                            className="form-input optimizedCheckout-form-input"
                            id="postCodeInput"
                            name="postalCode"
                            onChange={this.onChangeField}
                            type="text"
                            value={this.props.postCodeInput}
                        />
                        <ul
                            className={`form-field-errors ${this.props.postCodeInputError ? '' : 'hide'}`}
                        >
                            <li className="form-field-error">
                                <label
                                    aria-live="polite"
                                    className="form-inlineMessage"
                                    htmlFor="postCodeInput"
                                    id="postCodeInput-field-error-message"
                                    role="alert"
                                >
                                    Postal Code is required
                                </label>
                            </li>
                        </ul>
                    </div>
                </div>
            </div>
        );
    }
}
