import getCurrentScriptPath from './getCurrentScriptPath';

export default function configurePublicPath(publicPath?: string): string {
    if (!publicPath) {
        const scriptPath = getCurrentScriptPath();

        if (!scriptPath) {
            throw new Error(
                'Unable to configure the public path of the application because it is not specified and it cannot be inferred using the path of the current script.',
            );
        }

        const [scriptUrl] = scriptPath.split(/[?#]/, 1);

        publicPath = scriptUrl.slice(0, scriptUrl.lastIndexOf('/') + 1);
    }

    const directory = publicPath.endsWith('/') ? publicPath : `${publicPath}/`;

    // The script element keeps its original URL after a redirect. Send integrity-checked
    // assets directly to the matching static host, even with a cached legacy redirect.
    __webpack_public_path__ = directory.replace(
        /^https:\/\/app(-stage)?\.automaticffl\.com\/big_commerce\/checkout\/$/,
        'https://static$1.automaticffl.com/big-commerce-checkout/',
    );

    return __webpack_public_path__;
}
