// src/main/utils/fencedBlocks.ts

const CLOSING_FENCE_RE = /\n[ \t]*```(?=\r?\n|$)/g;

/**
 * Returns the offset just after the last closing fence, or 0 when there is none.
 *
 * A lazy "open fence ... close fence" regex scans to the end of the text for every opening fence
 * that is never closed, which is quadratic. Limiting it to this offset keeps matching linear.
 */
export function lastClosingFenceEnd(text: string): number {
    let end = 0;
    for (const match of text.matchAll(CLOSING_FENCE_RE)) {
        end = match.index + match[0].length;
    }
    return end;
}
