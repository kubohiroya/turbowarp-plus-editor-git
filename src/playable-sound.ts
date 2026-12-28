/** The type of a sound asset's file name, or `undefined` for anything that is not a sound. */
export function soundType(name: string): string | undefined {
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    return ({wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac'} as Record<string, string>)[extension];
}

const stepTable = [
    7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157,
    173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707,
    1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635,
    13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const indexTable = [-1, -1, -1, -1, 2, 4, 6, 8];
const text = (view: DataView, offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));

/**
 * Scratch saves some sounds as WAV with mono 4-bit IMA ADPCM, which browsers do not play. Returns such a file as
 * 16-bit PCM, and any other bytes as they are.
 */
export function playableWave(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.byteLength < 12 || text(view, 0) !== 'RIFF' || text(view, 8) !== 'WAVE') return bytes;
    let rate = 0, align = 0, samples: number | undefined, data: [number, number] | undefined;
    for (let offset = 12; offset + 8 <= view.byteLength;) {
        const id = text(view, offset), start = offset + 8;
        const size = Math.min(view.getUint32(offset + 4, true), view.byteLength - start);
        if (id === 'fmt ' && size >= 16) {
            if (view.getUint16(start, true) !== 0x11 || view.getUint16(start + 2, true) !== 1 || view.getUint16(start + 14, true) !== 4) return bytes;
            rate = view.getUint32(start + 4, true);
            align = view.getUint16(start + 12, true);
        } else if (id === 'fact' && size >= 4) samples = view.getUint32(start, true);
        else if (id === 'data') data = [start, size];
        offset = start + size + size % 2;
    }
    if (!data || !rate || align <= 4) return bytes;
    const [start, size] = data;
    let count = 0;
    for (let at = 0; at + 4 <= size; at += align) count += 1 + (Math.min(align, size - at) - 4) * 2;
    const output = new Int16Array(count);
    let written = 0;
    for (let at = 0; at + 4 <= size; at += align) {
        let sample = view.getInt16(start + at, true);
        let step = Math.min(view.getUint8(start + at + 2), 88);
        output[written++] = sample;
        for (let index = at + 4; index < Math.min(at + align, size); index++) {
            const pair = view.getUint8(start + index);
            for (const code of [pair & 15, pair >> 4]) {
                const scale = stepTable[step];
                let change = scale >> 3;
                if (code & 1) change += scale >> 2;
                if (code & 2) change += scale >> 1;
                if (code & 4) change += scale;
                sample = Math.max(-32768, Math.min(32767, code & 8 ? sample - change : sample + change));
                step = Math.max(0, Math.min(88, step + indexTable[code & 7]));
                output[written++] = sample;
            }
        }
    }
    const length = Math.min(samples || count, count) * 2;
    const wave = new Uint8Array(44 + length);
    const header = new DataView(wave.buffer);
    const put = (offset: number, value: string) => {for (let i = 0; i < 4; i++) header.setUint8(offset + i, value.charCodeAt(i));};
    put(0, 'RIFF'); header.setUint32(4, 36 + length, true); put(8, 'WAVE'); put(12, 'fmt ');
    header.setUint32(16, 16, true); header.setUint16(20, 1, true); header.setUint16(22, 1, true); header.setUint32(24, rate, true);
    header.setUint32(28, rate * 2, true); header.setUint16(32, 2, true); header.setUint16(34, 16, true);
    put(36, 'data'); header.setUint32(40, length, true);
    for (let i = 0; i < length / 2; i++) header.setInt16(44 + i * 2, output[i], true);
    return wave;
}
