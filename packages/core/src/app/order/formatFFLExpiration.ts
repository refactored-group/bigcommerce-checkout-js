function formatCalendarDate(date?: string | null): string | undefined {
    const parts = typeof date === 'string' && /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(date);

    if (!parts) {
        return undefined;
    }

    const [, year, month, day] = parts;
    const calendarDate = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));

    // Reject dates that roll over (e.g. February 30) without shifting the day to local time.
    return calendarDate.toISOString().slice(0, 10) === date ? `${month}/${day}/${year}` : undefined;
}

export default function formatFFLExpiration(
    date: string | null | undefined,
    code: string | undefined,
): string {
    const fullDate = formatCalendarDate(date);

    if (fullDate) {
        return fullDate;
    }

    if (!code || !/^\d[A-Z]$/.test(code)) {
        return '';
    }

    const monthIndex = 'ABCDEFGHJKLM'.indexOf(code[1]);

    if (monthIndex < 0) {
        return '';
    }

    // Older selections only have a year digit. Match Dealer.license_expiration_date
    // using the UTC checkout day because the import date isn't in the selection.
    const now = new Date();
    const year = now.getUTCFullYear();
    const today = Date.UTC(year, now.getUTCMonth(), now.getUTCDate());
    const baseYear = year - (year % 10) + Number(code[0]);
    const distance = (candidate: number) => Math.abs(Date.UTC(candidate, monthIndex, 1) - today);
    const nearest = [baseYear - 10, baseYear, baseYear + 10].reduce((best, candidate) =>
        distance(candidate) < distance(best) ? candidate : best,
    );

    return `${String(monthIndex + 1).padStart(2, '0')}/01/${nearest}`;
}
