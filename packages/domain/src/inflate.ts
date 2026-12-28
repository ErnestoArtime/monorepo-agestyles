/**
 * Raw DEFLATE (RFC 1951) in plain JavaScript, for the phone app: Hermes has no
 * `DecompressionStream`, so an Excel file could only be read in a browser (AG-209).
 */
const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DISTANCE_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const MAX_BITS = 15;

type Codes = { counts: number[]; symbols: number[] };

/** Canonical Huffman codes from the length of each symbol's code. */
function codesOf(lengths: number[]): Codes {
  const counts = new Array<number>(MAX_BITS + 1).fill(0);
  for (const length of lengths) counts[length]++;
  counts[0] = 0;
  const offsets = [0, 0];
  for (let bits = 1; bits < MAX_BITS; bits++) offsets[bits + 1] = offsets[bits] + counts[bits];
  const symbols: number[] = [];
  lengths.forEach((length, symbol) => {
    if (length) symbols[offsets[length]++] = symbol;
  });
  return { counts, symbols };
}

const FIXED_LENGTHS = codesOf(
  Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)),
);
const FIXED_DISTANCES = codesOf(new Array<number>(30).fill(5));

/** Throws when the data is broken or the result would not fit in `limit` bytes. */
export function inflateRaw(input: Uint8Array, limit: number): Uint8Array {
  let output = new Uint8Array(Math.min(limit, Math.max(1024, input.length * 4)));
  let written = 0;
  let position = 0;
  let held = 0;
  let heldBits = 0;

  const bits = (count: number) => {
    while (heldBits < count) {
      if (position >= input.length) throw new Error("Unexpected end of compressed data.");
      held |= input[position++] << heldBits;
      heldBits += 8;
    }
    const value = held & ((1 << count) - 1);
    held >>>= count;
    heldBits -= count;
    return value;
  };
  const room = (count: number) => {
    if (written + count > limit) throw new Error("The compressed data is too large.");
    if (written + count <= output.length) return;
    const larger = new Uint8Array(Math.min(limit, Math.max(output.length * 2, written + count)));
    larger.set(output.subarray(0, written));
    output = larger;
  };
  const symbol = ({ counts, symbols }: Codes) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let length = 1; length <= MAX_BITS; length++) {
      code |= bits(1);
      const count = counts[length];
      if (code - count < first) return symbols[index + (code - first)];
      index += count;
      first = (first + count) << 1;
      code <<= 1;
    }
    throw new Error("Invalid compressed data.");
  };
  const block = (lengths: Codes, distances: Codes) => {
    for (;;) {
      const value = symbol(lengths);
      if (value === 256) return;
      if (value < 256) {
        room(1);
        output[written++] = value;
        continue;
      }
      const at = value - 257;
      if (at >= LENGTH_BASE.length) throw new Error("Invalid compressed data.");
      const length = LENGTH_BASE[at] + bits(LENGTH_EXTRA[at]);
      const far = symbol(distances);
      if (far >= DISTANCE_BASE.length) throw new Error("Invalid compressed data.");
      const distance = DISTANCE_BASE[far] + bits(DISTANCE_EXTRA[far]);
      if (distance > written) throw new Error("Invalid compressed data.");
      room(length);
      // Byte by byte: the copy may overlap what it is writing.
      for (let i = 0; i < length; i++, written++) output[written] = output[written - distance];
    }
  };

  let last = false;
  while (!last) {
    last = bits(1) === 1;
    const type = bits(2);
    if (type === 0) {
      held = 0;
      heldBits = 0;
      const length = input[position] | (input[position + 1] << 8);
      position += 4;
      if (!(position + length <= input.length)) throw new Error("Invalid compressed data.");
      room(length);
      output.set(input.subarray(position, position + length), written);
      written += length;
      position += length;
    } else if (type === 1) {
      block(FIXED_LENGTHS, FIXED_DISTANCES);
    } else if (type === 2) {
      const literals = bits(5) + 257;
      const distances = bits(5) + 1;
      const known = bits(4) + 4;
      const order = new Array<number>(19).fill(0);
      for (let i = 0; i < known; i++) order[CODE_ORDER[i]] = bits(3);
      const codes = codesOf(order);
      const lengths: number[] = [];
      while (lengths.length < literals + distances) {
        const value = symbol(codes);
        if (value < 16) lengths.push(value);
        else {
          const repeated = value === 16 ? lengths[lengths.length - 1] : 0;
          if (repeated === undefined) throw new Error("Invalid compressed data.");
          const times = value === 16 ? 3 + bits(2) : value === 17 ? 3 + bits(3) : 11 + bits(7);
          for (let i = 0; i < times; i++) lengths.push(repeated);
        }
      }
      block(codesOf(lengths.slice(0, literals)), codesOf(lengths.slice(literals)));
    } else {
      throw new Error("Invalid compressed data.");
    }
  }
  return output.subarray(0, written);
}
