import { expect, it } from 'vitest';
import { decodeRigName } from '../src/capture';

it.each([[0, 0], [2, 0x7f], [2, 4]])('reads the Rig name with product %i and device %i', (product, device) => {
  expect(decodeRigName([0xf0, 0, 0x20, 0x33, product, device, 3, 0, 0, 1, 67, 108, 101, 97, 110, 0, 0xf7])).toBe('Clean');
});

it('ignores a Kemper string for another parameter', () => {
  expect(decodeRigName([0xf0, 0, 0x20, 0x33, 2, 0, 3, 0, 0, 3, 67, 0, 0xf7])).toBeUndefined();
});
