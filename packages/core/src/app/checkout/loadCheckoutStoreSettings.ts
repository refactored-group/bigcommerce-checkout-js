export async function fetchCheckoutStoreSettings(storeHash: string) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);

    try {
        const response = await fetch(
            `https://${process.env.HOST}/store-front/api/stores/${storeHash}`,
            {
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
            },
        );

        if (!response.ok) {
            throw new Error(`Store settings request failed with status ${response.status}`);
        }

        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

export default async function loadCheckoutStoreSettings(
    storeHash: string,
    log: (error: Error) => void,
): Promise<{ appendFflToCompanyName?: boolean; enableInStorePickup: boolean }> {
    try {
        const settings = await fetchCheckoutStoreSettings(storeHash);

        return {
            appendFflToCompanyName:
                typeof settings?.append_ffl_to_company_name === 'boolean'
                    ? settings.append_ffl_to_company_name
                    : undefined,
            enableInStorePickup: settings?.enable_in_store_pickup === true,
        };
    } catch (error) {
        log(error instanceof Error ? error : new Error(String(error)));

        return { enableInStorePickup: false };
    }
}
