import {normalizeColorIfHex, normalizeHexColor} from '../../src/main/utils/colorUtils';

describe('colorUtils', () => {
    test('normalizeHexColor lowercases valid 3/6-digit hex', () => {
        expect(normalizeHexColor('#ABC', {allowShort: true})).toBe('#abc');
        expect(normalizeHexColor('#A1B2C3', {allowShort: true})).toBe('#a1b2c3');
    });

    test('normalizeHexColor rejects invalid values and 3-digit when disallowed', () => {
        expect(normalizeHexColor('red', {allowShort: true})).toBe('');
        expect(normalizeHexColor('#abc', {allowShort: false})).toBe('');
    });

    test('normalizeColorIfHex lowercases hex but preserves non-hex text', () => {
        expect(normalizeColorIfHex('#AABBCC', {allowShort: true})).toBe('#aabbcc');
        expect(normalizeColorIfHex('DodgerBlue', {allowShort: true})).toBe('DodgerBlue');
    });

    test.each(['rgb(1, 2, 3)', 'rgba(1,2,3,.5)', 'hsl(120deg, 50%, 50%)', 'hsl(120 50% 50% / 0.5)'])(
        'normalizeColorIfHex keeps the CSS color function %s', (value) => {
            expect(normalizeColorIfHex(value)).toBe(value);
        });

    test.each(['url(https://example.com/t.png)', 'red url(x)', 'var(--x)', 'image-set("x")', '#12', 'red;x:y'])(
        'normalizeColorIfHex drops the unsafe value %s', (value) => {
            expect(normalizeColorIfHex(value)).toBe('');
        });
});
