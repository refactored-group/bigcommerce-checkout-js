import configurePublicPath from './configurePublicPath';
import getCurrentScriptPath from './getCurrentScriptPath';

// `document.currentScript` is a readonly property that can only be read at the
// top level (outside of any function). Therefore, I need this workaround in
// order to mock it.
jest.mock('./getCurrentScriptPath');

describe('configurePublicPath()', () => {
    const initialValue = (global as any).__webpack_public_path__;

    afterEach(() => {
        jest.mocked(getCurrentScriptPath).mockReset();
        (global as any).__webpack_public_path__ = initialValue;
    });

    it('sets public path for Webpack if path is provided', () => {
        configurePublicPath('https://foobar.com/assets/');

        expect((global as any).__webpack_public_path__).toBe('https://foobar.com/assets/');
    });

    it('adds trailing slash if it is not included in provided path', () => {
        configurePublicPath('https://foobar.com/assets');

        expect((global as any).__webpack_public_path__).toBe('https://foobar.com/assets/');
    });

    it('sets public path for Webpack using current script path if path is not provided', () => {
        jest.mocked(getCurrentScriptPath).mockReturnValue('https://helloworld.com/assets/app.js');
        configurePublicPath();

        expect((global as any).__webpack_public_path__).toBe('https://helloworld.com/assets/');
    });

    it.each([
        ['app', 'static', 'auto-loader.js'],
        ['app', 'static', 'loader.js?version=2#/checkout/'],
        ['app-stage', 'static-stage', 'auto-loader.js?cache=a/b'],
        ['app-stage', 'static-stage', 'loader-1.940.1.js'],
    ])(
        'loads dependencies directly from the matching static host for %s (%s, %s)',
        (app, cdn, file) => {
            jest.mocked(getCurrentScriptPath).mockReturnValue(
                `https://${app}.automaticffl.com/big_commerce/checkout/${file}`,
            );

            const expected = `https://${cdn}.automaticffl.com/big-commerce-checkout/`;

            expect(configurePublicPath()).toBe(expected);
            expect((global as any).__webpack_public_path__).toBe(expected);
        },
    );

    it.each([
        [
            'https://app.automaticffl.com/big_commerce/checkout',
            'https://static.automaticffl.com/big-commerce-checkout/',
        ],
        [
            'https://app-stage.automaticffl.com/big_commerce/checkout/',
            'https://static-stage.automaticffl.com/big-commerce-checkout/',
        ],
    ])('corrects the explicit legacy directory %s', (directory, expected) => {
        expect(configurePublicPath(directory)).toBe(expected);
        expect((global as any).__webpack_public_path__).toBe(expected);
        expect(configurePublicPath(expected)).toBe(expected);
    });

    it.each([
        'https://static.automaticffl.com/big-commerce-checkout/',
        'https://static-stage.automaticffl.com/big-commerce-checkout/',
        'https://static.automaticffl.com/big-commerce-checkout/releases/pilot/',
        'https://app.automaticffl.com/big_commerce/checkout/releases/pilot/',
        'https://app.automaticffl.com/big_commerce/checkout-preview/',
        'https://app.automaticffl.com.example.org/big_commerce/checkout/',
        'https://app.automaticffl.com:8443/big_commerce/checkout/',
        'http://app.automaticffl.com/big_commerce/checkout/',
        'https://cdn.example.com/big_commerce/checkout/',
        '/local/assets/',
    ])('respects an explicit override of %s even on the original loader', (directory) => {
        jest.mocked(getCurrentScriptPath).mockReturnValue(
            'https://app.automaticffl.com/big_commerce/checkout/auto-loader.js',
        );

        expect(configurePublicPath(directory)).toBe(directory);
        expect((global as any).__webpack_public_path__).toBe(directory);
    });

    it('keeps the inferred pilot directory when the query contains slashes', () => {
        const pilot = 'https://static.automaticffl.com/big-commerce-checkout/releases/pilot/';

        jest.mocked(getCurrentScriptPath).mockReturnValue(`${pilot}auto-loader.js?v=1/2`);

        expect(configurePublicPath()).toBe(pilot);
    });

    it('still rejects a missing directory and script URL', () => {
        expect(() => configurePublicPath()).toThrow('Unable to configure the public path');
    });
});
