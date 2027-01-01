// tests/services/downloadIcs.test.ts
//
// src/main/services/scheduledIcsImportService.ts (downloadIcsFromUrl)
//
// TZ=UTC npx jest tests/services/downloadIcs.test.ts --runInBand --no-cache;
//
import {EventEmitter} from 'events';

jest.mock('https', () => ({get: jest.fn()}));

import * as https from 'https';
import {downloadIcsFromUrl} from '../../src/main/services/scheduledIcsImportService';

type FakeResponse = EventEmitter & {
    statusCode: number;
    headers: Record<string, string>;
    resume: jest.Mock;
};

function mockResponse(statusCode: number, headers: Record<string, string>, script: (res: FakeResponse) => void) {
    const req = Object.assign(new EventEmitter(), {setTimeout: jest.fn(), destroy: jest.fn()});
    (https.get as unknown as jest.Mock).mockImplementationOnce((_url, _options, onResponse) => {
        const res: FakeResponse = Object.assign(new EventEmitter(), {statusCode, headers, resume: jest.fn()});
        setImmediate(() => {
            onResponse(res);
            script(res);
        });
        return req;
    });
    return req;
}

describe('downloadIcsFromUrl', () => {
    test('resolves with the trimmed body', async () => {
        mockResponse(200, {}, (res) => {
            res.emit('data', Buffer.from('BEGIN:VCALENDAR\n'));
            res.emit('end');
        });

        await expect(downloadIcsFromUrl('https://example.com/a.ics')).resolves.toBe('BEGIN:VCALENDAR');
    });

    test('follows a relative redirect', async () => {
        mockResponse(302, {location: '/b.ics'}, () => undefined);
        mockResponse(200, {}, (res) => {
            res.emit('data', 'ICS');
            res.emit('end');
        });

        await expect(downloadIcsFromUrl('https://example.com/a.ics')).resolves.toBe('ICS');
        const nextUrl = (https.get as unknown as jest.Mock).mock.calls[1][0];
        expect(String(nextUrl)).toBe('https://example.com/b.ics');
    });

    test('rejects a malformed redirect instead of throwing inside the response callback', async () => {
        mockResponse(302, {location: 'https://['}, () => undefined);

        await expect(downloadIcsFromUrl('https://example.com/a.ics'))
            .rejects.toThrow('Invalid redirect while downloading ICS');
    });

    test('rejects when the connection is dropped mid-body', async () => {
        mockResponse(200, {}, (res) => {
            res.emit('data', Buffer.from('BEGIN'));
            res.emit('aborted');
        });

        await expect(downloadIcsFromUrl('https://example.com/a.ics'))
            .rejects.toThrow('ICS download was interrupted');
    });

    test('rejects and destroys the request when the body is too large', async () => {
        const req = mockResponse(200, {}, (res) => {
            res.emit('data', Buffer.alloc(5 * 1024 * 1024 + 1));
        });

        await expect(downloadIcsFromUrl('https://example.com/a.ics')).rejects.toThrow('ICS response is too large');
        expect(req.destroy).toHaveBeenCalled();
    });

    test('rejects a server that keeps the request open past the overall deadline', async () => {
        jest.useFakeTimers({doNotFake: ['setImmediate']});
        try {
            const req = mockResponse(200, {}, () => undefined);
            const result = expect(downloadIcsFromUrl('https://example.com/a.ics')).rejects.toThrow('ICS request timed out');
            await new Promise((resolve) => setImmediate(resolve));
            await jest.advanceTimersByTimeAsync(120_000);
            await result;
            expect(req.destroy).toHaveBeenCalled();
        } finally {
            jest.useRealTimers();
        }
    });
});
