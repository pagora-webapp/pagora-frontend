export function spokenCharacter(start, end, startTime, endTime, time) {
    if (!(end > start && endTime > startTime)) return start;
    const elapsed = Math.max(0, Math.min(1, (time - startTime) / (endTime - startTime)));
    return Math.min(end - 1, start + Math.floor(elapsed * (end - start) + 1e-8));
}
