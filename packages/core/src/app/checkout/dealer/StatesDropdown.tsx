import { type Country } from '@bigcommerce/checkout-sdk';
import React from 'react';

interface StatesDropdownProps {
    selectedState: string;
    subdivisions: Country['subdivisions'];
    validateSelectedState: any;
}

export default class StatesDropdown extends React.PureComponent<StatesDropdownProps> {
    render() {
        return (
            <div className="dynamic-form-field form-fieldset">
                <div className="form-field">
                    <label
                        className="form-label optimizedCheckout-form-label"
                        htmlFor="provinceCodeInput"
                    >
                        State/Province
                    </label>
                    <div className="dropdown-chevron">
                        <div className="icon">
                            <svg
                                height="24"
                                viewBox="0 0 24 24"
                                width="24"
                                xmlns="http://www.w3.org/2000/svg"
                            >
                                <path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z" />
                            </svg>
                        </div>
                    </div>
                    <select
                        className="form-select optimizedCheckout-form-select"
                        disabled={this.props.subdivisions.length === 0}
                        id="provinceCodeInput"
                        onChange={this.props.validateSelectedState}
                        value={this.props.selectedState}
                    >
                        <option value="">Select a state</option>
                        {this.props.subdivisions.map(({ code, name }) => (
                            <option key={code} value={code}>
                                {name}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
        );
    }
}
