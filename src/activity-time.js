const zone = "Asia/Shanghai";
const calendar = new Intl.DateTimeFormat("zh-CN", {timeZone: zone, year: "numeric", month: "numeric", day: "numeric"});
const weekday = new Intl.DateTimeFormat("zh-CN", {timeZone: zone, weekday: "long"});
const timestamp = new Intl.DateTimeFormat("zh-CN", {
    timeZone: zone, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23",
});

function dateParts(date) {
    const parts = Object.fromEntries(calendar.formatToParts(date).map(({type, value}) => [type, Number(value)]));
    const {year, month, day} = parts;
    return {year, month, day, index: Date.UTC(year, month - 1, day) / 86_400_000};
}

export function activityTime(value, now = Date.now()) {
    const date = new Date(value);
    const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000));
    if (!Number.isFinite(minutes)) return "";
    if (minutes < 1) return "刚刚";
    if (minutes < 60) return `${minutes}分钟前`;
    const today = dateParts(now);
    const event = dateParts(date);
    const days = today.index - event.index;
    if (days <= 0) return `${Math.floor(minutes / 60)}小时前`;
    if (days === 1) return "昨天";
    if (days < 7) return weekday.format(date);
    const day = `${event.month}月${event.day}日`;
    return event.year === today.year ? day : `${event.year}年${day}`;
}

export const activityTimestamp = value => timestamp.format(new Date(value));
