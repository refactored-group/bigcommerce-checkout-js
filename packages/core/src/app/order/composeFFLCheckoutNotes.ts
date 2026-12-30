import formatFFLExpiration from './formatFFLExpiration';
import stripFFLFromCheckoutNotes from './stripFFLFromCheckoutNotes';

export const CHECKOUT_CUSTOMER_MESSAGE_MAX_LENGTH = 2000;

export interface FFLCheckoutDealer {
    fflID: string;
    expirationDate?: string | null;
    uuid?: string;
}

/**
 * Produces the single BigCommerce customerMessage value owned by checkout.
 * Customer text is preserved byte-for-byte except for generated Automatic FFL
 * blocks, which are replaced with the currently confirmed dealer when present.
 */
export default function composeFFLCheckoutNotes(
    message = '',
    selectedFFL?: FFLCheckoutDealer | null,
    sotOrderReference?: string,
): string {
    const customerMessage = stripFFLFromCheckoutNotes(message);

    if (!selectedFFL) {
        return customerMessage;
    }

    const fflParts = selectedFFL.fflID.split('-');
    const expiration = formatFFLExpiration(selectedFFL.expirationDate, fflParts[4]);
    const licsRegn = fflParts[0];
    const licsDis = fflParts[1];
    const licsSeq = fflParts[5];
    const atfLink =
        `https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?` +
        `licsRegn=${licsRegn}&licsDis=${licsDis}&licsSeq=${licsSeq}`;
    const certificateURL = selectedFFL.uuid
        ? `|Certificate:https://certificate.automaticffl.com/${selectedFFL.uuid}`
        : '';

    const sotDownloadBase =
        process.env.HOST === 'app.automaticffl.com'
            ? 'https://certificate.automaticffl.com/sot'
            : `https://${process.env.HOST}/big_commerce/sot`;
    const sotField =
        sotOrderReference && /^[a-f0-9]{64}$/.test(sotOrderReference)
            ? `|SOT:${sotDownloadBase}/${sotOrderReference}`
            : '';

    return (
        `${customerMessage}|FFL#${selectedFFL.fflID}` +
        `|Expiration:${expiration}|EZcheck:${atfLink}${certificateURL}${sotField}`
    );
}
