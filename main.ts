// Fastest Bulk IBAN Checksum Validator — make.fun bounty
// "Fastest Bulk IBAN Checksum Validator in Node"
// https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9
//
// Single file, zero dependencies, Node.js 22 stdlib only.
// Graded mode (per competition.yaml rules): reads the single test file from
// /input/<id>.in (MAKEFUN_INPUT_DIR) and writes one answer line per input
// line to /output/<id>.out (MAKEFUN_OUTPUT_DIR). stdin is closed during
// grading and nothing printed is read, so file I/O is mandatory.
// Local mode: when /input has no .in file (e.g. trying the brief's sample),
// reads stdin and writes stdout instead, so
//   node main.ts < sample.txt | python3 check_sample.py
// still works.
//
// Answers: "<CC> VALID" / "<CC> INVALID" per line, in order, one line per
// input line including empty / spaces-only lines ("XX INVALID" when fewer
// than 2 leading ASCII letters).
//
// Spec (bounty brief, followed literally): strip spaces, uppercase; an IBAN is
// valid iff length is 15..34, matches /^[A-Z]{2}\d{2}[A-Z0-9]+$/, and moving the
// first 4 chars to the end and replacing A-Z with 10..35 gives an integer
// congruent to 1 mod 97. No country list is checked.
//
// Speed notes:
// - One Buffer read of the whole input file (fs.readFileSync).
// - Line ends found with Buffer.indexOf (C++ memchr).
// - Two phases per line: the first 4 cleaned chars are collected/validated
//   separately (only 4 chars), the rest are fed through TAB, a 97x256 mod-97
//   transition table — one table lookup per char replaces the char-class
//   lookup, the digit expansion, the digit counter and the % operation.
// - Output is written straight into a growable Buffer (one TypedArray.set per
//   line, from precomputed byte strings); a single write at the end.
//   No per-line allocation, no join.

import * as fs from 'node:fs';
import * as path from 'node:path';

// VAL[byte]: -1 = invalid char, -2 = space (strip), 0..9 = digit,
//            110..135 = letter (A=110 .. Z=135, i.e. 100 + value 10..35).
// UP[byte]: uppercased byte (a-z -> A-Z, else identity).
const VAL = new Int16Array(256).fill(-1);
const UP = new Uint8Array(256);
for (let b = 0; b < 256; b++) UP[b] = b;
for (let c = 48; c <= 57; c++) VAL[c] = c - 48; // '0'..'9'
for (let c = 65; c <= 90; c++) VAL[c] = 100 + (c - 55); // 'A'..'Z' -> 110..135
for (let c = 97; c <= 122; c++) {
  VAL[c] = 100 + (c - 97 + 10); // 'a'..'z' -> 110..135
  UP[c] = c - 32;
}
VAL[32] = -2; // space

// TAB[r*256 + byte] = (r*mult + value) % 97 for alphanumerics, 255 = invalid.
// r is always < 97, so the table stays exact.
const TAB = new Uint8Array(97 * 256).fill(255);
for (let r = 0; r < 97; r++) {
  for (let b = 0; b < 256; b++) {
    const v = VAL[b];
    if (v < 0) continue;
    TAB[r * 256 + b] = v >= 100 ? (r * 100 + (v - 100)) % 97 : (r * 10 + v) % 97;
  }
}

// Precomputed output lines for every two-letter country code.
const VALID_B = new Array(676);
const INVALID_B = new Array(676);
for (let a = 0; a < 26; a++) {
  for (let b = 0; b < 26; b++) {
    const cc = String.fromCharCode(65 + a) + String.fromCharCode(65 + b);
    VALID_B[a * 26 + b] = Buffer.from(cc + ' VALID\n', 'latin1');
    INVALID_B[a * 26 + b] = Buffer.from(cc + ' INVALID\n', 'latin1');
  }
}
const XX_B = Buffer.from('XX INVALID\n', 'latin1');

function validate(buf) {
  const n = buf.length;
  let obuf = Buffer.allocUnsafe(Math.max(1 << 20, buf.length));
  let off = 0;
  const grow = () => {
    const nb = Buffer.allocUnsafe(obuf.length * 2);
    obuf.copy(nb);
    obuf = nb;
  };
  let i = 0;
  while (i < n) {
    let e = buf.indexOf(10, i); // '\n'
    if (e === -1) e = n;
    let end = e;
    if (end > i && buf[end - 1] === 13) end--; // tolerate a trailing CR
    let c0 = -1;
    let c1 = -1; // first two cleaned bytes, uppercased (for the CC)
    let f0 = 0;
    let f1 = 0;
    let f2 = 0;
    let f3 = 0; // first 4 cleaned bytes (fed last)
    let ok = true;
    let k = i;
    let p = 0;
    // Phase 1: first 4 cleaned chars (letters, letters, digits, digits).
    while (k < end && p < 4) {
      const b = buf[k++];
      if (b === 32) continue; // space
      const v = VAL[b];
      if (v < 0) {
        ok = false;
        break;
      }
      if (p < 2) {
        if (v < 100) {
          ok = false;
          break;
        }
        if (p === 0) {
          c0 = UP[b];
          f0 = b;
        } else {
          c1 = UP[b];
          f1 = b;
        }
      } else {
        if (v >= 100) {
          ok = false;
          break;
        }
        if (p === 2) f2 = b;
        else f3 = b;
      }
      p++;
    }
    let len = p; // cleaned length so far
    let r = 0; // mod-97 accumulator
    if (ok && p === 4) {
      // Phase 2: remaining chars through the transition table.
      for (; k < end; k++) {
        const b = buf[k];
        if (b === 32) continue; // space
        r = TAB[(r << 8) + b];
        if (r === 255) {
          ok = false;
          break;
        }
        len++;
        if (len > 34) {
          ok = false;
          break;
        }
      }
    }
    let valid = false;
    if (ok && len >= 15 && len <= 34) {
      // Feed the first 4 chars last (rearrangement).
      r = TAB[(r << 8) + f0];
      r = TAB[(r << 8) + f1];
      r = TAB[(r << 8) + f2];
      r = TAB[(r << 8) + f3];
      valid = r === 1;
    }
    if (off + 11 > obuf.length) grow();
    if (c0 >= 65 && c1 >= 65) {
      const cc = (c0 - 65) * 26 + (c1 - 65);
      const b = valid ? VALID_B[cc] : INVALID_B[cc];
      obuf.set(b, off);
      off += b.length;
    } else {
      obuf.set(XX_B, off);
      off += 11;
    }
    i = e + 1;
  }
  return obuf.subarray(0, off);
}

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

let inFile = null;
try {
  const names = fs.readdirSync(INPUT_DIR).filter((f) => f.endsWith('.in'));
  if (names.length > 0) inFile = names[0];
} catch {
  inFile = null; // no /input dir: fall back to stdin/stdout (local sample check)
}

if (inFile) {
  const id = inFile.slice(0, -3); // strip '.in'
  const buf = fs.readFileSync(path.join(INPUT_DIR, inFile));
  const out = validate(buf);
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUTPUT_DIR, id + '.out'), out);
} else {
  const chunks = [];
  process.stdin.on('data', (c) => chunks.push(c));
  process.stdin.on('end', () => {
    process.stdout.write(validate(Buffer.concat(chunks)));
  });
}
