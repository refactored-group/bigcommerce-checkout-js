import stripFFLFromCheckoutNotes from './stripFFLFromCheckoutNotes';

const block =
    '|FFL#6-04-123-01-5F-03791|Expiration:06/01/2025|EZcheck:https://fflezcheck.atf.gov/FFLEzCheck/fflSearch?licsRegn=6&licsDis=04&licsSeq=03791';
const certificate = '|Certificate:https://certificate.automaticffl.com/12345678-abcd';

it('removes repeated generated dealer blocks and preserves shopper text on both sides', () => {
    expect(stripFFLFromCheckoutNotes(`Call me${block}${certificate}${block}|Leave at desk`)).toBe(
        'Call me|Leave at desk',
    );
    expect(stripFFLFromCheckoutNotes(stripFFLFromCheckoutNotes(`Call me${block}`))).toBe('Call me');
});

it('strips empty expirations only in a complete generated block with the known host', () => {
    const empty = block.replace('06/01/2025', '');
    const unknown = empty.replace('fflezcheck.atf.gov', 'example.com');

    expect(stripFFLFromCheckoutNotes(`Keep${empty}${certificate} this`)).toBe('Keep this');
    expect(stripFFLFromCheckoutNotes(unknown)).toBe(unknown);
});

it('does not remove ordinary FFL mentions, unknown URLs, or partial notes', () => {
    for (const text of [
        'Ask my FFL first',
        '|FFL#123',
        '|FFL#123|Expiration:soon|EZcheck:https://example.com',
    ]) {
        expect(stripFFLFromCheckoutNotes(text)).toBe(text);
    }

    expect(stripFFLFromCheckoutNotes()).toBe('');
});

it('preserves every non-generated character around multiple complete blocks', () => {
    const message = `  before |${block} middle${block}${certificate}\n after  `;

    expect(stripFFLFromCheckoutNotes(message)).toBe('  before | middle\n after  ');
});

it('requires the known certificate host when removing the optional segment', () => {
    const unknownCertificate = '|Certificate:https://example.com/certificate';

    expect(stripFFLFromCheckoutNotes(`${block}${unknownCertificate}`)).toBe(unknownCertificate);
});

it('recognizes the SOT field only inside the dealer block at the Automatic FFL download route', () => {
    const token = 'a'.repeat(64);
    const sot = `|SOT:https://certificate.automaticffl.com/sot/${token}`;
    const staging = `|SOT:https://app-stage.automaticffl.com/big_commerce/sot/${token}`;
    const unknown = sot.replace('certificate.automaticffl.com', 'example.com');
    const wrongPath = sot.replace('/sot/', '/documents/');

    expect(stripFFLFromCheckoutNotes(sot)).toBe(sot);
    expect(stripFFLFromCheckoutNotes(`${block}${certificate}${sot}${block}${staging}`)).toBe('');
    expect(stripFFLFromCheckoutNotes(`${block}${certificate}${unknown}`)).toBe(unknown);
    expect(stripFFLFromCheckoutNotes(`${block}${wrongPath}`)).toBe(wrongPath);
});
