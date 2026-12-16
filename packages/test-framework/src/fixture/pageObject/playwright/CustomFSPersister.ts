import { type Har } from '@pollyjs/persister';
import FSPersister from '@pollyjs/persister-fs';
import { includes } from 'lodash';

import { sensitiveHeaders } from './senstiveDataConfig';

/**
 * @internal
 * PollyJS (PollyObject) utilises this to process HAR data before writing it to a file.
 */
export class CustomFSPersister extends FSPersister {
    // eslint-disable-next-line @typescript-eslint/class-literal-property-style
    static get id(): string {
        return 'CustomFSPersister';
    }

    // Old payment recordings contain one read of checkout and methods. The upgraded
    // pre-submit review repeats those GETs. Reuse the last identical response once,
    // in memory, while retaining exact ordering for every recorded write and order.
    async onFindRecording(recordingId: string): Promise<Har | null> {
        const recording = await super.onFindRecording(recordingId);

        if (this.polly.mode !== 'replay' || !recording) {
            return recording;
        }

        const { entries } = recording.log;
        const last = new Map<string, (typeof entries)[number]>();

        for (const entry of entries) {
            const { method, url } = entry.request;
            const { pathname, searchParams } = new URL(url);

            if (
                method === 'GET' &&
                (pathname === '/api/storefront/payments' ||
                    (pathname.startsWith('/api/storefront/checkout/') &&
                        searchParams.get('include')?.includes('categoryNames')))
            ) {
                const { _id: requestId } = entry;

                last.set(requestId, entry);
            }
        }

        for (const entry of last.values()) {
            const { _order: recordedOrder } = entry;

            entries.push({ ...structuredClone(entry), _order: recordedOrder + 1 });
        }

        return recording;
    }

    async onSaveRecording(recordingId: string, data: Har): Promise<void> {
        const dummyData = '*';

        data.log.entries.forEach((entry) => {
            if (includes(entry.request.url, 'api/storefront/checkout-settings')) {
                if (entry.response.content.text) {
                    const response = JSON.parse(entry.response.content.text);

                    response.storeConfig.paymentSettings.bigpayBaseUrl = '*';
                    entry.response.content.text = JSON.stringify(response);
                }
            }

            entry.response.headers = entry.response.headers.map(
                (header: { name: string; value: string }) => {
                    if (includes(sensitiveHeaders, header.name)) {
                        return { ...header, value: dummyData };
                    }

                    return header;
                },
            );
            entry.response.cookies = [];
        });

        return super.onSaveRecording(recordingId, data);
    }
}
