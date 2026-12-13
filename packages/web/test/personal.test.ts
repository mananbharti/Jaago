import { describe, it, expect } from 'vitest';
import { accentOf, firstName, greeting, tint } from '../src/lib/personal';
import { encodeWav, normalize } from '../src/lib/wav';

describe('personal touches', () => {
  it('greets by first name, and without one when none is known', () => {
    expect(greeting(7, firstName('', 'Manan Bharti'))).toBe('Good morning, Manan');
    expect(greeting(14, firstName('Mannu', 'Manan Bharti'))).toBe('Good afternoon, Mannu');
    expect(greeting(21, firstName('  ', undefined))).toBe('Good evening');
    expect(greeting(2, '')).toBe('Up late');
  });
  it('falls back to the default accent for unknown ids', () => {
    expect(accentOf('mint').id).toBe('mint');
    expect(accentOf('nope').id).toBe('ember');
    expect(tint('#f2a65a', 0.14)).toBe('rgba(242, 166, 90, 0.14)');
  });
});

describe('voice clips', () => {
  it('writes a valid 16-bit mono WAV', () => {
    const b = encodeWav(new Float32Array([0, 1, -1, 0.5]), 22050);
    const v = new DataView(b);
    const s = (o: number, n: number) => String.fromCharCode(...new Uint8Array(b, o, n));
    expect(s(0, 4)).toBe('RIFF');
    expect(s(8, 4)).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(22050);
    expect(v.getUint32(40, true)).toBe(8);
    expect(b.byteLength).toBe(52);
    expect(v.getInt16(46, true)).toBe(32767);
    expect(v.getInt16(48, true)).toBe(-32768);
  });
  it('makes a quiet clip loud but leaves silence alone', () => {
    const n = normalize(new Float32Array([0.1, -0.2]));
    expect(Math.max(...n.map(Math.abs))).toBeCloseTo(0.95);
    expect([...normalize(new Float32Array([0, 0]))]).toEqual([0, 0]);
  });
});
