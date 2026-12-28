import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playableWave, soundType} from '../src/playable-sound.ts';

const chunk = (id, bytes) => {
    const head = Buffer.alloc(8);
    head.write(id); head.writeUInt32LE(bytes.length, 4);
    return Buffer.concat([head, bytes, Buffer.alloc(bytes.length % 2)]);
};
const wave = (format, blocks, {channels = 1, align = 8, bits = 4, samples} = {}) => {
    const fmt = Buffer.alloc(20);
    fmt.writeUInt16LE(format, 0); fmt.writeUInt16LE(channels, 2); fmt.writeUInt32LE(22050, 4); fmt.writeUInt32LE(11025, 8);
    fmt.writeUInt16LE(align, 12); fmt.writeUInt16LE(bits, 14); fmt.writeUInt16LE(2, 16);
    const fact = Buffer.alloc(4);
    fact.writeUInt32LE(samples ?? 0);
    const body = Buffer.concat([Buffer.from('WAVE'), chunk('fmt ', fmt), ...samples ? [chunk('fact', fact)] : [], chunk('LIST', Buffer.from('odd')), chunk('data', Buffer.from(blocks))]);
    return new Uint8Array(chunk('RIFF', body));
};
const pcm = bytes => {
    const buffer = Buffer.from(bytes);
    assert.deepEqual([buffer.toString('latin1', 0, 4), buffer.readUInt16LE(20), buffer.readUInt16LE(22), buffer.readUInt32LE(24), buffer.readUInt16LE(34)],
        ['RIFF', 1, 1, 22050, 16]);
    assert.equal(buffer.readUInt32LE(40), buffer.length - 44);
    return Array.from({length: (buffer.length - 44) / 2}, (_, index) => buffer.readInt16LE(44 + index * 2));
};

test('IMA ADPCM becomes 16-bit PCM, block by block', () => {
    // The first block starts at 100 with step 0; the second at -2 with the largest step, where samples are limited.
    const blocks = [100, 0, 0, 0, 0x07, 0x80, 0, 0, 0xfe, 0xff, 88, 0, 0x77, 0xff, 0xff, 0];
    const samples = pcm(playableWave(wave(0x11, blocks)));
    assert.deepEqual(samples.slice(0, 5), [100, 111, 113, 114, 113]);
    assert.deepEqual(samples.slice(9, 14), [-2, 32767, 32767, -28669, -32768]);
    assert.equal(samples.length, 18);
    assert.equal(pcm(playableWave(wave(0x11, blocks, {samples: 12}))).length, 12, 'padding after the last sample is dropped');
});

test('other sounds, damaged files and unknown types stay as they are', () => {
    for (const bytes of [wave(1, [1, 2, 3, 4], {bits: 16}), wave(0x11, [0, 0, 0, 0], {channels: 2}), wave(0x11, [], {align: 0}),
        new Uint8Array(), new TextEncoder().encode('RIFF'), new TextEncoder().encode('not a wave file at all'),
        wave(0x11, [0, 0, 0, 0, 1]).slice(0, 30)]) assert.equal(playableWave(bytes), bytes);
    assert.deepEqual(['a.WAV', 'a.mp3', 'a.svg', 'wav'].map(soundType), ['audio/wav', 'audio/mpeg', undefined, 'audio/wav']);
});
