import { CheckoutSelectors, PaymentMethod } from '@bigcommerce/checkout-sdk';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React, { ComponentProps, useContext, useEffect } from 'react';

import { PaymentFormValues } from '@bigcommerce/checkout/payment-integration-api';

import { Payment } from './Payment';
import PaymentContext from './PaymentContext';

const mockCustomSubmit = jest.fn();
let mockUsesCustomSubmit = false;

jest.mock('./PaymentForm', () => {
  function Form(props: {
    selectedMethod: PaymentMethod;
    onSubmit(values: Partial<PaymentFormValues>): void;
  }) {
    const context = useContext(PaymentContext);

    useEffect(() => {
      if (mockUsesCustomSubmit) {
        context?.setSubmit(props.selectedMethod, mockCustomSubmit);
      }
    }, [context, props.selectedMethod]);

    return <button onClick={() => props.onSubmit({})}>Pay</button>;
  }

  return { __esModule: true, default: Form };
});

function setup(isPickup: boolean) {
  const checkoutState = {
    data: {
      getCheckout: () => ({}),
      getConsignments: () => (isPickup ? [{ selectedPickupOption: { pickupMethodId: 7 } }] : []),
      getOrder: () => ({ orderId: 123 }),
    },
  } as unknown as CheckoutSelectors;
  const method = { id: 'test-method', type: 'online', config: {} };
  const onSubmitError = jest.fn();
  const onSubmit = jest.fn();
  const submitOrder = jest.fn(async () => checkoutState);
  const pickupPreflight = jest
    .fn<Promise<void>, [CheckoutSelectors]>()
    .mockResolvedValue(undefined);
  const props = {
    methods: [method],
    defaultMethod: method,
    loadPaymentMethods: jest.fn(async () => checkoutState),
    finalizeOrderIfNeeded: jest.fn(async () => checkoutState),
    checkoutServiceSubscribe: jest.fn(() => jest.fn()),
    analyticsTracker: {
      clickPayButton: jest.fn(),
      paymentComplete: jest.fn(),
      paymentRejected: jest.fn(),
      selectedPaymentMethod: jest.fn(),
    },
    loadCheckout: jest.fn(async () => checkoutState),
    isPaymentDataRequired: () => false,
    onSubmit,
    onSubmitError,
    pickupPreflight,
    submitOrder,
  } as unknown as ComponentProps<typeof Payment>;

  return { checkoutState, onSubmit, onSubmitError, pickupPreflight, props, submitOrder };
}

afterEach(() => {
  mockUsesCustomSubmit = false;
  mockCustomSubmit.mockReset();
});

it.each([false, true])(
  'waits for pickup validation before order submission (custom=%s)',
  async (custom) => {
    mockUsesCustomSubmit = custom;
    const { checkoutState, onSubmitError, pickupPreflight, props, submitOrder } = setup(true);
    const rejected = new Error('Pickup location is no longer allowed');
    let rejectPreflight!: (error: Error) => void;
    pickupPreflight.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectPreflight = reject;
        }),
    );

    await act(async () => {
      render(<Payment {...props} />);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pay' }));

    await waitFor(() => expect(pickupPreflight).toHaveBeenCalledWith(checkoutState));
    expect(submitOrder).not.toHaveBeenCalled();
    expect(mockCustomSubmit).not.toHaveBeenCalled();

    await act(async () => {
      rejectPreflight(rejected);
    });
    expect(onSubmitError).toHaveBeenCalledWith(rejected);
    expect(submitOrder).not.toHaveBeenCalled();
    expect(mockCustomSubmit).not.toHaveBeenCalled();
  },
);

it('submits an ordinary shipping order after a successful preflight', async () => {
  const { checkoutState, onSubmit, pickupPreflight, props, submitOrder } = setup(false);
  await act(async () => {
    render(<Payment {...props} />);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Pay' }));

  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(123));
  expect(pickupPreflight).toHaveBeenCalledWith(checkoutState);
  expect(submitOrder).toHaveBeenCalledWith({});
});

it('uses the registered custom handler after a successful pickup preflight', async () => {
  mockUsesCustomSubmit = true;
  const { checkoutState, pickupPreflight, props, submitOrder } = setup(true);
  await act(async () => {
    render(<Payment {...props} />);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Pay' }));

  await waitFor(() => expect(mockCustomSubmit).toHaveBeenCalledTimes(1));
  expect(pickupPreflight).toHaveBeenCalledWith(checkoutState);
  expect(submitOrder).not.toHaveBeenCalled();
});
