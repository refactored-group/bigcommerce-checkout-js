// The SDK declares string IDs. Older restored carts and fixtures can also supply numbers.
export const lineItemId = (value: number | string) => String(value);
