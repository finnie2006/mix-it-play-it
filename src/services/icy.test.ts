import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript module of the Electron main process
import { IcyStripper, parseStreamTitle } from '../../electron/icy.js';

const bytes = (text: string) => new TextEncoder().encode(text);

/** A metadata block as a server sends it: length byte (× 16), text, zero padding. */
const metaBlock = (text: string) => {
  const data = bytes(text);
  const length = Math.ceil(data.length / 16);
  const block = new Uint8Array(1 + length * 16);
  block[0] = length;
  block.set(data, 1);
  return block;
};

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

describe('ICY stream metadata', () => {
  it('reads the title, also with quotes inside it', () => {
    expect(parseStreamTitle(bytes("StreamTitle='Artist - Title';StreamUrl='';"))).toBe('Artist - Title');
    expect(parseStreamTitle(bytes("StreamTitle='Guns N' Roses - Don't Cry';"))).toBe("Guns N' Roses - Don't Cry");
    expect(parseStreamTitle(bytes("StreamUrl='x';"))).toBeNull();
  });

  it('takes the metadata out of the audio, however the bytes arrive', () => {
    const audio1 = new Uint8Array(8).fill(1);
    const audio2 = new Uint8Array(8).fill(2);
    const audio3 = new Uint8Array(5).fill(3);
    const stream = concat(audio1, metaBlock("StreamTitle='One';"), audio2, new Uint8Array([0]), audio3);
    for (const size of [1, 3, 7, stream.length]) {
      const titles: string[] = [];
      const stripper = new IcyStripper(8, (title: string) => titles.push(title));
      const out: Uint8Array[] = [];
      for (let i = 0; i < stream.length; i += size) out.push(...stripper.push(stream.subarray(i, i + size)));
      expect(Array.from(concat(...out))).toEqual([...audio1, ...audio2, ...audio3]);
      expect(titles).toEqual(['One']);
    }
  });

  it('only reports a title when it changes', () => {
    const titles: string[] = [];
    const stripper = new IcyStripper(2, (title: string) => titles.push(title));
    const audio = new Uint8Array([9, 9]);
    stripper.push(concat(audio, metaBlock("StreamTitle='A';"), audio, metaBlock("StreamTitle='A';"), audio, metaBlock("StreamTitle='B';")));
    expect(titles).toEqual(['A', 'B']);
  });
});
