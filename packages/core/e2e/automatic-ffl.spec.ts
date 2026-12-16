/* eslint-disable testing-library/prefer-screen-queries -- Playwright scopes selectors to its own page. */
import { expect, type Locator, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    checkoutSettings,
    checkoutWithShipping,
    countries,
    formFields,
    payments,
} from '@bigcommerce/checkout/test-framework';

const assets = 'https://assets.fixture.invalid';
const storefront = 'https://fixture.invalid';
const dist = process.env.CHECKOUT_DIST || join(process.cwd(), 'dist');

// Serve the built checkout and synthetic data entirely in the browser's intercepted routes.
// The map stays isolated, and accepting an order is never a valid request in this suite.
const cases = [false, true].flatMap((enhanced) =>
    [390, 1440].map((width) => ({ enhanced, width, tamper: '', mixed: '' })),
);

cases.push(
    { enhanced: true, width: 1440, tamper: 'checkout', mixed: '' },
    { enhanced: true, width: 1440, tamper: 'dealer-shipping', mixed: '' },
);

for (const enhanced of [false, true]) {
    cases.push(
        { enhanced, width: 1440, tamper: '', mixed: 'split' },
        { enhanced, width: 390, tamper: '', mixed: 'split' },
        { enhanced, width: 1440, tamper: '', mixed: 'together' },
        { enhanced, width: 390, tamper: '', mixed: 'together' },
    );
}

for (const scenario of cases) {
    registerCase(scenario);

    if (scenario.mixed === 'split') {
        registerCase(scenario, undefined, true);
    }
}

test.describe('Store settings on touch devices', () => {
    test.use({ hasTouch: true });

    for (const enhanced of [false, true]) {
        for (const customRecipient of [false, true]) {
            registerCase({ enhanced, width: 390, tamper: '', mixed: '' }, customRecipient);
        }
    }
});

// Measure the text itself because a floating label's line box spans the input.
async function checkRecipientLabel(
    recipient: Locator,
    label: string,
    floating: boolean,
    value: string,
) {
    const input = recipient.getByLabel(label);
    const labelPosition = () =>
        input.evaluate((element: HTMLInputElement) => {
            const field = element.getBoundingClientRect();
            const range = document.createRange();

            const caption = element.labels?.[0];

            if (!caption) {
                throw new Error('Recipient field is missing its label');
            }

            range.selectNodeContents(caption);

            const text = range.getBoundingClientRect();

            return (text.top + text.height / 2 - field.top) / field.height;
        });

    const idlePosition = await labelPosition();

    if (floating) {
        expect(idlePosition).toBeGreaterThan(0.35);
        expect(idlePosition).toBeLessThan(0.65);
    } else {
        expect(idlePosition).toBeLessThan(0);
    }

    await recipient.getByText(label, { exact: true }).click();

    await expect(input).toBeFocused();

    if (floating) {
        await expect.poll(labelPosition).toBeLessThan(0.35);
    }

    await input.fill(value);
    await input.blur();

    if (floating) {
        await expect.poll(labelPosition).toBeLessThan(0.35);
        expect(await labelPosition()).toBeGreaterThan(0);
    } else {
        expect(await labelPosition()).toBeLessThan(0);
    }

    await input.clear();
    await input.blur();

    await expect.poll(labelPosition).toBeCloseTo(idlePosition, 1);

    await input.fill(value);
}

function registerCase(
    { enhanced, width, tamper, mixed }: (typeof cases)[number],
    customRecipient?: boolean,
    floatingLabels = false,
) {
    const preferences =
        customRecipient === undefined
            ? undefined
            : {
                  enable_in_store_pickup: !customRecipient,
                  announcement: 'Test message & #á',
                  use_generic_ffl_recipient_name: customRecipient,
                  bypass_option: !customRecipient,
                  bypass_text: 'Manual address for test',
              };
    const name = preferences
        ? `custom recipient=${customRecipient}, enhanced=${enhanced}`
        : tamper
          ? `rejects altered ${tamper} script on a separate origin`
          : mixed
            ? `mixed cart ${mixed}, enhanced=${enhanced}, width=${width}, floating=${floatingLabels}`
            : `dealer and pickup controls, enhanced=${enhanced}, width=${width}`;

    test(name, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });

        const config = structuredClone(checkoutSettings);
        const settings = config.storeConfig.checkoutSettings;

        settings.isCustomCheckout = true;
        settings.checkoutUserExperienceSettings = {
            ...settings.checkoutUserExperienceSettings,
            enhancedCheckoutThemeV1: enhanced,
            floatingLabelEnabled: floatingLabels,
        };

        const shopper = {
            ...checkoutWithShipping.customer,
            isGuest: mixed === 'split',
            id: mixed === 'split' ? 0 : 99,
            email: 'fixture@example.com',
        };
        const cart = { ...structuredClone(checkoutWithShipping), customer: shopper };

        if (mixed) {
            const { physicalItems } = cart.cart.lineItems;

            physicalItems.push({
                ...physicalItems[0],
                id: 'ordinary',
                productId: 504,
                variantId: 505,
                sku: 'sample',
                name: 'Ordinary sample',
            });
        }

        if (mixed || preferences) {
            cart.consignments = [];
        }

        const errors: string[] = [];
        const integrityErrors: string[] = [];

        page.on('console', (message) => {
            if (message.type() === 'error' && /digest|integrity/i.test(message.text())) {
                integrityErrors.push(message.text());
            }
        });

        let orders = 0;

        page.on('pageerror', (error) => errors.push(error.message));

        await page.route('**/*', async (route) => {
            const request = route.request();
            const { origin, pathname } = new URL(request.url());
            const headers = {
                'access-control-allow-origin': storefront,
                'access-control-allow-headers': '*',
                'access-control-allow-methods': 'GET, OPTIONS, POST, PUT',
            };

            if (request.method() === 'OPTIONS') {
                return route.fulfill({ status: 204, headers });
            }

            if (pathname === '/checkout') {
                const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
                    <body><div id="micro-app-ng-checkout"></div>
                    <script>window.checkoutConfig={checkoutId:"${cart.id}",containerId:"micro-app-ng-checkout"};</script>
                    <script src="${assets}/auto-loader.js"></script>
                    </body></html>`;

                return route.fulfill({ contentType: 'text/html', body: html });
            }

            if (
                origin === assets &&
                /^\/[a-z0-9_.-]+\.(js|css)$/i.test(pathname) &&
                existsSync(join(dist, pathname))
            ) {
                if (tamper && pathname.startsWith(`/${tamper}-`) && pathname.endsWith('.js')) {
                    return route.fulfill({
                        contentType: 'application/javascript',
                        headers,
                        body: `${readFileSync(
                            join(dist, pathname),
                            'utf8',
                        )}\n/* deliberately changed test bytes */`,
                    });
                }

                return route.fulfill({ path: join(dist, pathname), headers });
            }

            if (request.isNavigationRequest() && request.frame() !== page.mainFrame()) {
                return route.fulfill({ contentType: 'text/html', body: '<p>Map fixture</p>' });
            }

            const json = (value: unknown) => route.fulfill({ json: value, headers });

            if (pathname.endsWith('/products/restrictions')) {
                return json({
                    schema_version: 2,
                    restrictions: [{ id: cart.cart.lineItems.physicalItems[0].productId }],
                });
            }

            if (pathname.includes('/store-front/api/stores/')) {
                return json({
                    enable_in_store_pickup: true,
                    append_ffl_to_company_name: false,
                    with_ammo_subscription: true,
                    multi_shipment: mixed !== 'split',
                    ...preferences,
                });
            }

            if (pathname.endsWith('/handoff')) {
                return json({ active: false, consumed: false, revision: 0 });
            }

            if (pathname.endsWith('/checkout-settings')) {
                return json(config);
            }

            if (pathname.includes('/checkout/') && pathname.endsWith('/order')) {
                orders++;

                return route.abort();
            }

            if (pathname.includes('/api/storefront/checkout/')) {
                return json(cart);
            }

            if (pathname.endsWith('/form-fields')) {
                return json(formFields);
            }

            if (pathname.endsWith('/countries')) {
                return json(countries);
            }

            if (pathname.endsWith('/payments')) {
                return json(payments);
            }

            if (pathname.endsWith('/checkout-extensions')) {
                return json([]);
            }

            if (request.resourceType() === 'image') {
                return route.fulfill({
                    path: join(process.cwd(), 'packages/test-framework/src/support/product.png'),
                });
            }

            return route.abort();
        });
        await page.goto(`${storefront}/checkout`);

        const dealer = page.getByRole('button', { name: /select your dealer/i });

        if (tamper) {
            await expect
                .poll(() => integrityErrors.some((message) => message.includes(`/${tamper}-`)))
                .toBe(true);
            await expect(dealer).toHaveCount(0);
            expect(orders).toBe(0);

            return;
        }

        if (preferences) {
            const pickup = page.getByText('Pick up in store', { exact: true });
            const manual = page.getByText(preferences.bypass_text, { exact: true });

            await expect(dealer).toBeEnabled();
            await expect(page.locator('.recipient-name-fields')).toHaveCount(
                customRecipient ? 0 : 1,
            );
            await expect(pickup).toHaveCount(preferences.enable_in_store_pickup ? 1 : 0);
            await expect(manual).toHaveCount(preferences.bypass_option ? 1 : 0);

            await dealer.tap();

            const locatorDialog = page.getByRole('dialog', { name: 'Dealer locator' });

            await expect(locatorDialog).toBeInViewport({ ratio: 0.95 });

            const source = await locatorDialog.locator('iframe').getAttribute('src');
            const query = new URLSearchParams(new URL(source || '', storefront).hash.slice(1));

            expect(query.get('announcement')).toBe(preferences.announcement);

            await page.keyboard.press('Escape');

            await expect(locatorDialog).toHaveCount(0);

            if (preferences.enable_in_store_pickup) {
                await pickup.tap();

                await expect(page.getByRole('textbox', { name: 'ZIP code' })).toBeVisible();

                await page.getByText('Ship my order', { exact: true }).tap();
            }

            if (preferences.bypass_option) {
                await manual.tap();

                await expect(dealer).toHaveCount(0);
                await expect(page.locator('#checkoutShippingAddress')).toBeVisible();
            }

            expect(orders).toBe(0);
            expect(errors).toEqual([]);
            expect(integrityErrors).toEqual([]);

            return;
        }

        if (mixed) {
            const group = page.locator('.non-ffl-consignment-area');
            const selector = group.locator('[data-test="address-select-button"]');

            await expect(group.getByText('1 x Ordinary sample', { exact: true })).toBeVisible();
            await expect(dealer).toBeEnabled();

            // Both layouts use the original dealer and other product widths on desktop.
            const photos = page.locator('.ffl-section .consignment-product-figure img:visible');

            await expect(photos).toHaveCount(2);

            const widths = await photos.evaluateAll((images) =>
                images.map((image) => Math.round(image.getBoundingClientRect().width)),
            );

            if (width === 1440) {
                expect(widths).toEqual([97, 88]);
            } else {
                expect(Math.min(...widths)).toBeGreaterThanOrEqual(39);
                expect(Math.max(...widths)).toBeLessThan(88);
            }

            if (mixed === 'split') {
                await expect(selector).toBeVisible();

                // Use BigCommerce’s own fieldset spacing as the reference at this viewport.
                const method = page.locator('#checkout-shipping-options');
                const { top, spacing } = await method.evaluate((field) => ({
                    top: field.getBoundingClientRect().top,
                    spacing: parseFloat(getComputedStyle(field).marginBottom),
                }));
                const bottom = await selector.evaluate(
                    (element) => element.getBoundingClientRect().bottom,
                );

                expect(spacing).toBeGreaterThan(0);
                expect(top - bottom).toBeCloseTo(spacing, 0);

                const recipient = page.locator('.recipient-name-fields');

                await checkRecipientLabel(recipient, 'First Name', floatingLabels, 'Sample');
                await checkRecipientLabel(recipient, 'Last Name', floatingLabels, 'Recipient');
                await selector.click();

                await expect(page.locator('#addressDropdown')).toBeVisible();

                await page.locator('[data-test="add-new-address"]').click();

                const modal = page.getByRole('dialog');

                await expect(modal.locator('#firstNameInput')).toBeVisible();
                await expect(page.locator('#firstNameInput')).toHaveCount(1);
                await expect(page.locator('#lastNameInput')).toHaveCount(1);

                await modal.locator('label[for="firstNameInput"]').click();

                await expect(modal.locator('#firstNameInput')).toBeFocused();

                await modal.locator('#firstNameInput').fill('Different');
                await modal.locator('label[for="lastNameInput"]').click();

                await expect(modal.locator('#lastNameInput')).toBeFocused();

                await modal.getByRole('button', { name: /cancel/i }).click();

                await expect(modal).toHaveCount(0);
                await expect(recipient.locator('input[name="firstName"]')).toHaveValue('Sample');
                await expect(recipient.locator('input[name="lastName"]')).toHaveValue('Recipient');
                await expect(dealer).toBeEnabled();
            } else {
                await expect(selector).toHaveCount(0);
                await expect(
                    group.getByText('Other items in cart will also ship to FFL'),
                ).toBeVisible();
            }

            expect(orders).toBe(0);
            expect(errors).toEqual([]);
            expect(integrityErrors).toEqual([]);

            return;
        }

        await expect(dealer, errors.join(', ')).toBeEnabled();
        await expect(page.getByRole('heading', { name: 'Billing', exact: true })).toHaveCount(
            enhanced ? 0 : 1,
        );
        await expect(page.locator('[data-test="shipping-mode-toggle"]')).toHaveCount(0);

        await dealer.click();

        const dialog = page.getByRole('dialog', { name: 'Dealer locator' });

        await expect(dialog).toBeVisible();
        await expect(dialog.locator('iframe[title="Dealer locator"]')).toBeVisible();
        await expect(dialog).toBeInViewport({ ratio: 0.95 });
        await expect(dialog).toBeFocused();

        await page.keyboard.press('Escape');

        await expect(dialog).toHaveCount(0);

        await page.getByText('Pick up in store', { exact: true }).click();

        await expect(page.getByRole('textbox', { name: 'ZIP code' })).toBeVisible();
        await expect(
            page.getByRole('button', {
                name: enhanced ? 'Continue to payment' : 'Continue',
                exact: true,
            }),
        ).toBeDisabled();

        await page.getByText('Ship my order', { exact: true }).click();

        await expect(dealer).toBeEnabled();
        expect(orders).toBe(0);
        expect(errors).toEqual([]);
        expect(integrityErrors).toEqual([]);
    });
}
