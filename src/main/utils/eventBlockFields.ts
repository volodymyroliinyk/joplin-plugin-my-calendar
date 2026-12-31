// src/main/utils/eventBlockFields.ts

/** Keys that the ```mycalendar-event``` parser treats as event fields. */
export const EVENT_BLOCK_FIELD_KEYS = [
    'title', 'description', 'location', 'color', 'start', 'end', 'tz',
    'repeat', 'repeat_interval', 'repeat_until', 'byweekday', 'bymonthday',
    'all_day', 'valarm', 'exdate', 'uid', 'recurrence_id',
] as const;

const FIELD_KEYS = new Set<string>(EVENT_BLOCK_FIELD_KEYS);
const FIELD_LIKE_LINE_RE = new RegExp(`^([ \\t]*)(\\\\*)(?:${EVENT_BLOCK_FIELD_KEYS.join('|')})[ \\t]*:`, 'i');

export function isEventBlockFieldKey(key: string): boolean {
    return FIELD_KEYS.has(key);
}

/**
 * Prefixes description lines that look like event fields ("Location: Room 5") with a backslash,
 * so free text from an invitation cannot override the real fields of the event.
 * The first line needs no escaping because it follows the "description:" key.
 */
export function escapeDescriptionLines(text: string): string {
    return text
        .split('\n')
        .map((line, index) => (index > 0 && FIELD_LIKE_LINE_RE.test(line) ? line.replace(/^([ \t]*)/, '$1\\') : line))
        .join('\n');
}

/** Reverts escapeDescriptionLines() for a single continuation line. */
export function unescapeDescriptionLine(line: string): string {
    const match = line.match(FIELD_LIKE_LINE_RE);
    return match?.[2] ? match[1] + line.slice(match[1].length + 1) : line;
}
