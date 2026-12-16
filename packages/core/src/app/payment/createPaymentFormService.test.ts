import { type FormikContextType } from 'formik';

import { type PaymentFormValues } from '@bigcommerce/checkout/payment-integration-api';
import { type FormContextType } from '@bigcommerce/checkout/ui';

import createPaymentFormService from './createPaymentFormService';
import { type PaymentContextProps } from './PaymentContext';

describe('createPaymentFormService', () => {
    const formikContext = {
        setFieldTouched: jest.fn(),
        setFieldValue: jest.fn(),
        submitForm: jest.fn(),
        validateForm: jest.fn(),
        values: { paymentProviderRadio: 'braintreepaypal', terms: true },
    } as unknown as FormikContextType<PaymentFormValues>;

    const formContext: FormContextType = {
        isSubmitted: false,
        setSubmitted: jest.fn(),
    };

    const paymentContext: PaymentContextProps = {
        disableSubmit: jest.fn(),
        ensureBillingAddressSaved: jest.fn().mockResolvedValue(false),
        hidePaymentSubmitButton: jest.fn(),
        setSubmit: jest.fn(),
        setValidationSchema: jest.fn(),
    };

    it('exposes billing address validation from payment context', async () => {
        const paymentForm = createPaymentFormService(formikContext, formContext, paymentContext);

        expect(await paymentForm.ensureBillingAddressSaved?.()).toBe(false);
        expect(paymentContext.ensureBillingAddressSaved).toHaveBeenCalledWith('braintreepaypal');
    });

    it('forwards each wallet check without submitting the order', async () => {
        const check = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const form = createPaymentFormService(formikContext, formContext, {
            ...paymentContext,
            ensureBillingAddressSaved: check,
        });

        expect(await form.ensureBillingAddressSaved?.()).toBe(false);
        expect(await form.ensureBillingAddressSaved?.()).toBe(true);
        expect(formikContext.submitForm).not.toHaveBeenCalled();
        form.submitForm();
        expect(formikContext.submitForm).toHaveBeenCalledTimes(1);
    });

    it('reads field values from formik context', () => {
        const paymentForm = createPaymentFormService(formikContext, formContext, paymentContext);

        expect(paymentForm.getFieldValue('terms')).toBe(true);
        expect(paymentForm.getFormValues()).toBe(formikContext.values);
    });
});
