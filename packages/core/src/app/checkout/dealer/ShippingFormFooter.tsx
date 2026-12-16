// @ts-nocheck
import { withFormik } from 'formik';
import React, { PureComponent, type ReactNode } from 'react';

import {
    TranslatedString,
    withLanguage,
    type WithLanguageProps,
} from '@bigcommerce/checkout/locale';
import {
    Alert,
    AlertType,
    Button,
    ButtonVariant,
    Fieldset,
    Legend,
} from '@bigcommerce/checkout/ui';

import stripFFLFromCheckoutNotes from '../../order/stripFFLFromCheckoutNotes';
import { OrderComments } from '../../orderComments';
import { ShippingOptions } from '../../shipping/shippingOption';
import ShippingContinueLabel from '../ShippingContinueLabel';

export interface ShippingFormFooterProps {
    cartHasChanged: boolean;
    shouldShowOrderComments: boolean;
    shouldShowShippingOptions?: boolean;
    shouldDisableSubmit: boolean;
    isLoading: boolean;
    customerMessage: string;
    onSubmit: any;
    handleSubmit?: any;
    onOrderCommentChange?(value: string): void;
    readonly orderCommentDraft?: string;
    readonly orderCommentErrorLimit?: number;
}

class ShippingFormFooter extends PureComponent<ShippingFormFooterProps> {
    componentDidUpdate(previousProps: ShippingFormFooterProps): void {
        const previousSeed =
            previousProps.orderCommentDraft ??
            stripFFLFromCheckoutNotes(previousProps.customerMessage);
        const nextSeed =
            this.props.orderCommentDraft ?? stripFFLFromCheckoutNotes(this.props.customerMessage);

        if (previousSeed !== nextSeed && this.props.values.orderComment === previousSeed) {
            this.props.setFieldValue('orderComment', nextSeed, false);
        }
    }

    render(): ReactNode {
        const {
            cartHasChanged,
            shouldShowOrderComments,
            shouldShowShippingOptions = true,
            shouldDisableSubmit,
            isLoading,
            onOrderCommentChange,
            orderCommentErrorLimit,
        } = this.props;

        return (
            <>
                <Fieldset
                    id="checkout-shipping-options"
                    legend={
                        <>
                            <Legend>
                                <TranslatedString id="shipping.shipping_method_label" />
                            </Legend>

                            {cartHasChanged && (
                                <Alert type={AlertType.Error}>
                                    <strong>
                                        <TranslatedString id="shipping.cart_change_error" />
                                    </strong>
                                </Alert>
                            )}
                        </>
                    }
                >
                    <ShippingOptions
                        isMultiShippingMode={true}
                        isUpdatingAddress={isLoading}
                        shouldShowShippingOptions={shouldShowShippingOptions}
                    />
                </Fieldset>

                {shouldShowOrderComments && (
                    <OrderComments disabled={isLoading} onChange={onOrderCommentChange} />
                )}

                {orderCommentErrorLimit !== undefined && (
                    <Alert type={AlertType.Error}>
                        <TranslatedString
                            data={{ count: orderCommentErrorLimit }}
                            id={
                                shouldShowOrderComments && orderCommentErrorLimit > 0
                                    ? 'shipping.order_comment_too_long_error'
                                    : 'shipping.order_comment_too_long_hidden_error'
                            }
                        />
                    </Alert>
                )}

                <div className="form-actions">
                    <Button
                        disabled={shouldDisableSubmit}
                        id="checkout-shipping-continue"
                        isLoading={isLoading}
                        onClick={(e) => {
                            e.preventDefault();
                            this.props.handleSubmit(e);
                        }}
                        type="submit"
                        variant={ButtonVariant.Primary}
                    >
                        <ShippingContinueLabel />
                    </Button>
                </div>
            </>
        );
    }
}

export interface MultiShippingFormValues {
    orderComment: string;
}

export default withLanguage(
    withFormik<ShippingFormFooterProps & WithLanguageProps, MultiShippingFormValues>({
        handleSubmit: async (values, { props: { onSubmit } }) => {
            await onSubmit(values);
        },
        mapPropsToValues: ({ customerMessage, orderCommentDraft }) => ({
            orderComment: orderCommentDraft ?? stripFFLFromCheckoutNotes(customerMessage),
        }),
        enableReinitialize: false,
    })(ShippingFormFooter),
);
