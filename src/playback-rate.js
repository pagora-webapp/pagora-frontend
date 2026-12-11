export const MIN_RATE = 0.5;
export const MAX_RATE = 3;
export const RATE_STEP = 0.05;
export const RATE_MARKS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3];

export function snapPlaybackRate(value) {
    const bounded = Math.max(MIN_RATE, Math.min(MAX_RATE, value));
    const mark = RATE_MARKS.find(rate => Math.abs(rate - bounded) <= 0.08);
    return mark ?? Number((Math.round(bounded / RATE_STEP) * RATE_STEP).toFixed(2));
}

export function playbackRateLabel(rate) {
    return rate.toFixed(2).replace(/0$/, "") + "×";
}
