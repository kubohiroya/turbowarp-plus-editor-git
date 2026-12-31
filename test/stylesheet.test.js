// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {test} from 'node:test';

// The panel shares the page with the editor. A rule that styles another element after `:has()` makes the browser check
// every block of a large project each time anything is added anywhere. Hand a custom property on instead.
test('no rule reaches another element through :has()', async () => {
    const source = new URL('../src/', import.meta.url);
    for (const file of (await readdir(source)).filter(name => name.endsWith('.css'))) {
        const css = (await readFile(new URL(file, source), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
        for (let at = css.indexOf(':has('); at >= 0; at = css.indexOf(':has(', at + 1)) {
            let end = at + 4, depth = 0;
            do depth += css[end] === '(' ? 1 : css[end] === ')' ? -1 : 0; while (depth && ++end);
            assert.match(css.slice(end + 1), /^(?:::?[\w-]+)*\s*[,{]/, `${file}: ${css.slice(css.lastIndexOf('}', at) + 1, end + 40).trim()}`);
        }
    }
});
