import composeFFLCheckoutNotes, {
    CHECKOUT_CUSTOMER_MESSAGE_MAX_LENGTH,
} from './composeFFLCheckoutNotes';

const dealer = {
    fflID: '6-04-123-01-5F-03791',
    expirationDate: '2025-06-01',
};
const block =
    '|FFL#6-04-123-01-5F-03791|Expiration:06/01/2025|EZcheck:https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?licsRegn=6&licsDis=04&licsSeq=03791';

describe('composeFFLCheckoutNotes', () => {
    describe('when the full expiration is unavailable', () => {
        beforeEach(() => {
            jest.useFakeTimers({ now: new Date('2026-12-30T17:00:00Z') });
        });

        afterEach(() => {
            jest.useRealTimers();
        });

        it.each([2027, 2028, 2029, 2030, 2031])('resolves all month codes for %i', (year) => {
            Array.from('ABCDEFGHJKLM').forEach((letter, index) => {
                const fflID = `1-23-456-01-${year % 10}${letter}-00001`;
                const month = String(index + 1).padStart(2, '0');

                expect(composeFFLCheckoutNotes('', { fflID })).toContain(
                    `|Expiration:${month}/01/${year}|EZcheck:`,
                );
            });
        });

        it.each([
            ['2026-12-30', '0A', '01/01/2030'],
            ['2030-01-01', '9M', '12/01/2029'],
            ['2035-01-01', '0A', '01/01/2030'],
            ['2035-01-02', '0A', '01/01/2040'],
            ['2036-12-30', '0A', '01/01/2040'],
            ['2040-01-01', '9M', '12/01/2039'],
            ['2040-01-01', '1B', '02/01/2041'],
        ])('on %s resolves %s to %s by UTC day', (today, code, expected) => {
            jest.setSystemTime(new Date(`${today}T23:59:59Z`));

            const fflID = `1-23-456-01-${code}-00001`;

            expect(composeFFLCheckoutNotes('', { fflID })).toContain(
                `|Expiration:${expected}|EZcheck:`,
            );
        });

        it.each([null, '', '2030-02-29', '2030-13-01', '2030-02-01|extra'])(
            'falls back to the code for an unusable full date (%s)',
            (expirationDate) => {
                const selected = { fflID: '1-59-127-07-0B-15559', expirationDate };

                expect(composeFFLCheckoutNotes('', selected)).toContain('|Expiration:02/01/2030|');
            },
        );

        it.each(['0I', 'XA', '0', '0AB'])('keeps an unrecognized code %s removable', (code) => {
            const selected = { fflID: `1-23-456-01-${code}-00001` };
            const note = composeFFLCheckoutNotes('Call first', selected);

            expect(note).toContain('|Expiration:|EZcheck:');
            expect(composeFFLCheckoutNotes(note, selected)).toBe(note);
            expect(composeFFLCheckoutNotes(note)).toBe('Call first');
        });
    });

    it('corrects a stale expiration exactly once, preserving shopper text and links', () => {
        const renewed = { fflID: '5-74-313-01-0A-11413', expirationDate: '2030-01-01' };
        const stale =
            'Call first|FFL#5-74-313-01-0A-11413|Expiration:01/01/2020|EZcheck:https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?licsRegn=5&licsDis=74&licsSeq=11413';
        const corrected = composeFFLCheckoutNotes(stale, renewed);

        expect(corrected).toBe(stale.replace('01/01/2020', '01/01/2030'));
        expect(composeFFLCheckoutNotes(corrected, renewed)).toBe(corrected);
        expect(composeFFLCheckoutNotes(corrected, dealer)).toBe(`Call first${block}`);
    });

    it.each([
        ['2030-02-01', '02/01/2030'],
        ['2040-02-01', '02/01/2040'],
        ['2040-02-29', '02/29/2040'],
    ])(
        'uses the exact calendar date %s regardless of the current decade',
        (expirationDate, expected) => {
            const message = composeFFLCheckoutNotes('', {
                fflID: '1-59-127-07-0B-15559',
                expirationDate,
            });

            expect(message).toContain(`|Expiration:${expected}|EZcheck:`);
        },
    );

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
