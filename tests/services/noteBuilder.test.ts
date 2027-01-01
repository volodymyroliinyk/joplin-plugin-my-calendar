// tests/services/noteBuilder.test.ts
//
// src/main/services/noteBuilder.ts
//
// TZ=UTC npx jest tests/services/noteBuilder.test.ts --runInBand --no-cache;

import {
    buildMyCalBlock,
    buildAlarmBody,
    sanitizeForMarkdownBlock,
    isValidHexColor,
    isValidJoplinNoteId,
} from '../../src/main/services/noteBuilder';
import {parseEventsFromBody} from '../../src/main/parsers/eventParser';
import {extractAllEventKeysFromBody} from '../../src/main/utils/joplinUtils';

describe('noteBuilder', () => {

    describe('sanitizeForMarkdownBlock', () => {
        test('removes backticks', () => {
            expect(sanitizeForMarkdownBlock('Hello ``` world')).toBe("Hello ''' world");
        });

        test('collapses newlines for single-line fields', () => {
            expect(sanitizeForMarkdownBlock('Line 1\nLine 2', true)).toBe('Line 1 Line 2');
            expect(sanitizeForMarkdownBlock('Line 1\r\nLine 2', true)).toBe('Line 1 Line 2');
        });

        test('keeps newlines if not single-line', () => {
            expect(sanitizeForMarkdownBlock('Line 1\nLine 2', false)).toBe('Line 1\nLine 2');
        });

        test('stringifies and trims non-string input', () => {
            expect(sanitizeForMarkdownBlock(123)).toBe('123');
            expect(sanitizeForMarkdownBlock('  a  ')).toBe('a');
            expect(sanitizeForMarkdownBlock(null)).toBe('');
            expect(sanitizeForMarkdownBlock(undefined)).toBe('');
        });
    });

    describe('isValidHexColor', () => {
        test('validates correctly', () => {
            expect(isValidHexColor("#fff")).toBe(true);
            expect(isValidHexColor("#AABBCC")).toBe(true);
            expect(isValidHexColor("red")).toBe(false);
            expect(isValidHexColor("#GGGGGG")).toBe(false);
            expect(isValidHexColor(undefined)).toBe(false);
        });
    });

    describe('isValidJoplinNoteId', () => {
        test('validates 32-char hex ids', () => {
            expect(isValidJoplinNoteId('0123456789abcdef0123456789ABCDEF')).toBe(true);
            expect(isValidJoplinNoteId('not-an-id')).toBe(false);
            expect(isValidJoplinNoteId(undefined)).toBe(false);
        });
    });

    describe('buildMyCalBlock', () => {
        test('generates basic block', () => {
            const ev = {
                title: "Test Event",
                start: "2025-01-15 10:00:00+00:00",
                uid: "u1"
            };
            const block = buildMyCalBlock(ev);
            expect(block).toContain("```mycalendar-event");
            expect(block).toContain("title: Test Event");
            expect(block).toContain("start: 2025-01-15 10:00:00+00:00");
            expect(block).toContain("\nuid: u1\n");
            expect(block).toContain("```");
        });

        test('includes valid color only', () => {
            const withColor = buildMyCalBlock({
                title: 'Color',
                start: '2025-01-15 10:00',
                color: '#AABBCC',
            });
            expect(withColor).toContain('color: #aabbcc');
            const badColor = buildMyCalBlock({
                title: 'BadColor',
                start: '2025-01-15 10:00',
                color: 'red',
            });
            expect(badColor).not.toContain('color:');
        });

        test('includes repeats and alarms; normalizes repeat_interval', () => {
            const ev = {
                title: "Weekly Repeat",
                start: "2025-01-15 10:00",
                repeat: "weekly" as const,
                repeat_interval: "2" as any,
                valarms: [{trigger: "-PT15M"}]
            };
            const block = buildMyCalBlock(ev);
            expect(block).toContain("repeat: weekly");
            expect(block).toContain("repeat_interval: 2");
            expect(block).toContain("valarm: {\"trigger\":\"-PT15M\"}");
        });

        test('omits repeat block when repeat is none', () => {
            const block = buildMyCalBlock({
                title: 'None',
                start: '2025-01-15 10:00',
                repeat: 'none' as const,
            });
            expect(block).not.toContain('\nrepeat:');
            expect(block).not.toContain('repeat_interval:');
        });

        test('allows multiline description but prevents fence breakout', () => {
            const block = buildMyCalBlock({
                title: 'Desc',
                start: '2025-01-15 10:00',
                description: 'Line 1\n```\nLine 2',
            });
            expect(block).toContain("description: Line 1\n'''\nLine 2");
            expect(block.trimEnd().endsWith('```')).toBe(true);
        });

        test('description text cannot override event fields and survives a round trip', () => {
            const description = [
                'Invitation', 'Title: Fake', '  Location: Zoom', 'Start: 2030-05-05 10:00', 'UID: other',
                '\\uid: literal backslash', 'Agenda: demo', 'https://example.com/join', 'Bye',
            ].join('\n');
            const block = buildMyCalBlock({
                title: 'Real', location: 'Room 1', start: '2026-01-10 10:00:00+00:00', uid: 'u1', description,
            });

            const [event] = parseEventsFromBody('n1', '', block);

            expect(event).toMatchObject({
                title: 'Real', location: 'Room 1', startText: '2026-01-10 10:00:00+00:00', uid: 'u1',
            });
            expect(event.description?.trimEnd()).toBe(description);
            expect(extractAllEventKeysFromBody(block)).toEqual(['u1|']);
        });

        test('includes recurrence_id only when uid is present', () => {
            const withUid = buildMyCalBlock({
                title: 'Rec',
                start: '2025-01-15 10:00',
                uid: 'u1',
                recurrence_id: '2025-01-15T10:00:00Z',
            });
            expect(withUid).toContain('uid: u1');
            expect(withUid).toContain('recurrence_id: 2025-01-15T10:00:00Z');

            const withoutUid = buildMyCalBlock({
                title: 'Rec2',
                start: '2025-01-15 10:00',
                recurrence_id: '2025-01-15T10:00:00Z',
            });
            expect(withoutUid).not.toContain('recurrence_id:');
        });

        test('canonicalizes repeat-related collections into stable order', () => {
            const block = buildMyCalBlock({
                title: 'Canonical',
                start: '2025-01-15 10:00',
                repeat: 'weekly',
                byweekday: 'FR,MO,WE,MO',
                exdates: [
                    '2025-01-29 10:00:00',
                    '2025-01-22 10:00:00',
                    '2025-01-29 10:00:00',
                ],
            });

            expect(block).toContain('byweekday: MO,WE,FR');
            expect(block).toContain('exdate: 2025-01-22 10:00:00');
            expect(block).toContain('exdate: 2025-01-29 10:00:00');
            expect(block.match(/exdate:/g)?.length).toBe(2);
        });

        test('canonicalizes valarm lines into stable order', () => {
            const block = buildMyCalBlock({
                title: 'Alarm order',
                start: '2025-01-15 10:00',
                valarms: [
                    {trigger: '-PT30M', action: 'DISPLAY'},
                    {trigger: '-PT15M', action: 'DISPLAY'},
                    {trigger: '-PT15M', action: 'DISPLAY'},
                ],
            });

            const lines = block.split('\n').filter((line) => line.startsWith('valarm: '));
            expect(lines).toEqual([
                'valarm: {"trigger":"-PT15M","action":"DISPLAY"}',
                'valarm: {"trigger":"-PT15M","action":"DISPLAY"}',
                'valarm: {"trigger":"-PT30M","action":"DISPLAY"}',
            ]);
        });

        test('produces identical output for semantically equivalent recurring events', () => {
            const first = buildMyCalBlock({
                title: 'Stable',
                start: '2025-01-15 10:00',
                uid: 'u1',
                repeat: 'weekly',
                byweekday: 'WE,MO',
                exdates: ['2025-01-29 10:00:00', '2025-01-22 10:00:00'],
                valarms: [
                    {trigger: '-PT30M', action: 'DISPLAY'},
                    {trigger: '-PT15M', action: 'DISPLAY'},
                ],
            });

            const second = buildMyCalBlock({
                title: 'Stable',
                start: '2025-01-15 10:00',
                uid: 'u1',
                repeat: 'weekly',
                byweekday: 'MO,WE,MO',
                exdates: ['2025-01-22 10:00:00', '2025-01-29 10:00:00', '2025-01-22 10:00:00'],
                valarms: [
                    {trigger: '-PT15M', action: 'DISPLAY'},
                    {trigger: '-PT30M', action: 'DISPLAY'},
                ],
            });

            expect(second).toBe(first);
        });
    });

    describe('buildAlarmBody', () => {
        test('generates alarm body with sanitized fields', () => {
            const body = buildAlarmBody(
                'My ``` Event',
                '2025-01-15 10:00\nUTC',
                '0123456789abcdef0123456789abcdef',
                'Todo ``` title',
                'uid```',
                'rid```',
                '2025-01-15 09:45\nUTC',
                'Trigger ``` desc\nX'
            );

            expect(body).toContain("[My ''' Event](:/0123456789abcdef0123456789abcdef)");
            expect(body).toContain('```mycalendar-alarm');
            expect(body).toContain("trigger_desc: Trigger ''' desc X");
            expect(body).toContain('alarm_at: 2025-01-15 09:45 UTC');
            expect(body).toContain("uid: uid'''");
            expect(body).toContain("recurrence_id: rid'''");
            expect(body.trimEnd().endsWith('```')).toBe(true);
        });

        test('event title cannot inject links, images, or HTML into the reminder note', () => {
            const id = '0123456789abcdef0123456789abcdef';
            const body = buildAlarmBody(
                'x](https://evil.example) ![](https://evil.example/p.png) <img src=x>', '', id, '', 'u', '', '', '',
            );

            expect(body.trimStart().split('\n')[0]).toBe(
                `[x\\](https://evil.example) !\\[\\](https://evil.example/p.png) \\<img src=x\\>](:/${id})`,
            );
        });

        test('falls back to sanitizing invalid note id', () => {
            const body = buildAlarmBody(
                'Event',
                'Time',
                'bad```id',
                'Todo',
                'uid',
                'rid',
                'alarm at',
                'desc'
            );
            expect(body).toContain("](:/bad'''id)");
        });
    });
});
