import composeFFLCheckoutNotes, {
    CHECKOUT_CUSTOMER_MESSAGE_MAX_LENGTH,
} from './composeFFLCheckoutNotes';

const dealer = {
    fflID: '6-04-123-01-5F-03791',
};
const block =
    '|FFL#6-04-123-01-5F-03791|Expiration:06/01/2025|EZcheck:https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?licsRegn=6&licsDis=04&licsSeq=03791';

describe('composeFFLCheckoutNotes', () => {
    it('appends the existing generated format with and without a certificate', () => {
        expect(composeFFLCheckoutNotes('Call first', dealer)).toBe(`Call first${block}`);
        expect(composeFFLCheckoutNotes('', { ...dealer, uuid: 'certificate-uuid' })).toBe(
            `${block}|Certificate:https://certificate.automaticffl.com/certificate-uuid`,
        );
    });

    it.each([
        ['app-stage.automaticffl.com', 'https://app-stage.automaticffl.com/big_commerce/sot'],
        ['app.automaticffl.com', 'https://certificate.automaticffl.com/sot'],
    ])(
        'places the optional SOT after EZcheck or Certificate and replaces it on %s',
        (host, sotBase) => {
            const reference = 'a'.repeat(64);
            const sot = `|SOT:${sotBase}/${reference}`;
            const certificate =
                '|Certificate:https://certificate.automaticffl.com/certificate-uuid';
            const previousHost = process.env.HOST;

            process.env.HOST = host;

            try {
                for (const [ffl, cert] of [
                    [dealer, ''],
                    [{ ...dealer, uuid: 'certificate-uuid' }, certificate],
                ] as const) {
                    const note = composeFFLCheckoutNotes('Call first', ffl, reference);

                    expect(note).toBe(`Call first${block}${cert}${sot}`);
                    expect(composeFFLCheckoutNotes(note, ffl, reference)).toBe(note);
                    expect(composeFFLCheckoutNotes(note, dealer)).toBe(`Call first${block}`);
                    expect(composeFFLCheckoutNotes(`${note} suffix`)).toBe('Call first suffix');
                }
            } finally {
                if (previousHost === undefined) delete process.env.HOST;
                else process.env.HOST = previousHost;
            }
        },
    );

    it('replaces repeated old blocks and is idempotent', () => {
        const oldBlock =
            '|FFL#1-23-456-01-7A-00001|Expiration:01/01/2027|EZcheck:https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?licsRegn=1&licsDis=23&licsSeq=00001';
        const composed = composeFFLCheckoutNotes(`Keep this${oldBlock}${oldBlock}`, dealer);

        expect(composed).toBe(`Keep this${block}`);
        expect(composeFFLCheckoutNotes(composed, dealer)).toBe(composed);
    });

    it('returns customer text alone when no dealer is applicable', () => {
        expect(composeFFLCheckoutNotes(`${block}|customer suffix`)).toBe('|customer suffix');
        expect(composeFFLCheckoutNotes()).toBe('');
    });

    it('preserves partial blocks and ordinary customer references exactly', () => {
        const note = '  Ask my FFL first |FFL#partial\n';

        expect(composeFFLCheckoutNotes(note, dealer)).toBe(`${note}${block}`);
    });

    it('exports the BigCommerce customer-message limit', () => {
        expect(CHECKOUT_CUSTOMER_MESSAGE_MAX_LENGTH).toBe(2000);
    });
});
