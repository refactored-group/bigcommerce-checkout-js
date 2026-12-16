import { useFormikContext } from 'formik';
import { useEffect, useRef } from 'react';

// A server refresh may replace a pristine comment, but must preserve an unsaved edit.
export function useShippingComment(seed: string): void {
    const { setFieldValue, values } = useFormikContext<{ orderComment: string }>();
    const previousSeed = useRef(seed);

    useEffect(() => {
        const previous = previousSeed.current;

        previousSeed.current = seed;

        if (previous !== seed && values.orderComment === previous) {
            void setFieldValue('orderComment', seed, false);
        }
    }, [seed, setFieldValue, values.orderComment]);
}
