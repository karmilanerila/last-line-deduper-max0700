// Last-Line Deduper: keep each line's last occurrence, byte-exact, LF only.
// Backward byte walk over the input buffer; kept lines are compacted in
// place toward the end of the same buffer, so the answer is one subarray.
// Lines of 1-2 bytes use direct seen tables, 3-6 bytes an exact packed-key
// open-addressing table, longer lines a chunk-hash table with byte-exact
// verification on every hash hit (stored starts track the compacted copy).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const name = readdirSync("/input")[0];
const buf = readFileSync("/input/" + name);
const n = buf.length;
const a = new Uint8Array(buf.buffer, buf.byteOffset, n);

let dest = n;
if (buf.indexOf(10) === n - 1) {
  dest = 0;
} else {
  let slots = n < 262144 ? 1 << 15 : 1 << 19;
  let mask = slots - 1;
  let kcount = 0;
  let keyA = new Int32Array(slots);
  let keyB = new Int32Array(slots);
  const seen1 = new Uint8Array(256);
  const seen2 = new Uint8Array(65536);
  let seenEmpty = 0;
  let lslots = n < 1048576 ? 1 << 14 : 1 << 17;
  let lmask = lslots - 1;
  let lcount = 0;
  let hashes = new Int32Array(lslots);
  let starts = new Int32Array(lslots);
  let lens = new Int32Array(lslots);
  let len = 0;
  let lo = 0;
  let hi = 0;
  for (let i = n - 2; i >= -1; i--) {
    const b = i >= 0 ? a[i] : 10;
    if (b !== 10) {
      len++;
      if (len <= 3) lo = (lo << 8) | b;
      else if (len <= 6) hi = (hi << 8) | b;
      continue;
    }
    const s = i + 1;
    let dup = false;
    let slot = -1;
    if (len <= 2) {
      if (len === 2) {
        if (seen2[lo]) dup = true;
        else seen2[lo] = 1;
      } else if (len === 1) {
        if (seen1[lo]) dup = true;
        else seen1[lo] = 1;
      } else {
        if (seenEmpty) dup = true;
        else seenEmpty = 1;
      }
    } else if (len <= 6) {
      const ka = lo | (len << 24);
      let x = Math.imul(ka ^ Math.imul(hi, 0x9e3779b1), 2654435761);
      x ^= x >>> 13;
      let idx = x & mask;
      while (true) {
        const k = keyA[idx];
        if (k === 0) {
          keyA[idx] = ka;
          keyB[idx] = hi;
          kcount++;
          break;
        }
        if (k === ka && keyB[idx] === hi) {
          dup = true;
          break;
        }
        idx = (idx + 1) & mask;
      }
      if (kcount * 10 > slots * 7) {
        const oA = keyA;
        const oB = keyB;
        slots *= 2;
        mask = slots - 1;
        keyA = new Int32Array(slots);
        keyB = new Int32Array(slots);
        for (let j = 0; j < oA.length; j++) {
          const ka2 = oA[j];
          if (ka2 !== 0) {
            let y = Math.imul(ka2 ^ Math.imul(oB[j], 0x9e3779b1), 2654435761);
            y ^= y >>> 13;
            let ix = y & mask;
            while (keyA[ix] !== 0) ix = (ix + 1) & mask;
            keyA[ix] = ka2;
            keyB[ix] = oB[j];
          }
        }
      }
      } else {
      const e = s + len;
      let h = len ^ 0x9e3779b1;
      if (len <= 40) {
        for (let p = s; p < e - 3; p += 4)
          h = Math.imul(h ^ (a[p] | (a[p + 1] << 8) | (a[p + 2] << 16) | (a[p + 3] << 24)), 2246822519);
        h = Math.imul(h ^ (a[e - 4] | (a[e - 3] << 8) | (a[e - 2] << 16) | (a[e - 1] << 24)), 3266489917);
      } else {
        const step = (len - 4) >> 3;
        for (let p = s, k = 0; k < 8; k++, p += step)
          h = Math.imul(h ^ (a[p] | (a[p + 1] << 8) | (a[p + 2] << 16) | (a[p + 3] << 24)), 2246822519);
        h = Math.imul(h ^ (a[e - 4] | (a[e - 3] << 8) | (a[e - 2] << 16) | (a[e - 1] << 24)), 3266489917);
      }
      h ^= h >>> 16;
      h = Math.imul(h, 0x21f0aaad);
      h ^= h >>> 15;
      h |= 1;
      let idx = h & lmask;
      while (true) {
        const x = hashes[idx];
        if (x === 0) {
          hashes[idx] = h;
          starts[idx] = s;
          lens[idx] = len;
          slot = idx;
          lcount++;
          break;
        }
        if (x === h && lens[idx] === len) {
          const st = starts[idx];
          let eq = true;
          if (len >= 32) {
            eq = buf.compare(buf, st, st + len, s, e) === 0;
          } else {
            let j = 0;
            for (; j + 4 <= len; j += 4) {
              if (
                (a[st + j] | (a[st + j + 1] << 8) | (a[st + j + 2] << 16) | (a[st + j + 3] << 24)) !==
                (a[s + j] | (a[s + j + 1] << 8) | (a[s + j + 2] << 16) | (a[s + j + 3] << 24))
              ) {
                eq = false;
                break;
              }
            }
            if (eq) {
              for (; j < len; j++) {
                if (a[st + j] !== a[s + j]) {
                  eq = false;
                  break;
                }
              }
            }
          }
          if (eq) {
            dup = true;
            break;
          }
        }
        idx = (idx + 1) & lmask;
      }
      if (lcount * 10 > lslots * 7) {
        const oh = hashes;
        const os = starts;
        const ol = lens;
        lslots *= 2;
        lmask = lslots - 1;
        hashes = new Int32Array(lslots);
        starts = new Int32Array(lslots);
        lens = new Int32Array(lslots);
        for (let j = 0; j < oh.length; j++) {
          if (oh[j] !== 0) {
            let ix = oh[j] & lmask;
            while (hashes[ix] !== 0) ix = (ix + 1) & lmask;
            hashes[ix] = oh[j];
            starts[ix] = os[j];
            lens[ix] = ol[j];
          }
        }
        if (slot >= 0) slot = -2;
      }
    }
    if (!dup) {
      dest -= len + 1;
      if (dest !== s) {
        if (len >= 24) buf.copyWithin(dest, s, s + len + 1);
        else for (let j = len; j >= 0; j--) a[dest + j] = a[s + j];
      }
      if (slot >= 0) starts[slot] = dest;
      else if (slot === -2) {
        for (let j = 0; j < lslots; j++) {
          if (starts[j] === s && lens[j] === len) {
            starts[j] = dest;
            break;
          }
        }
      }
    }
    len = 0;
    lo = 0;
    hi = 0;
  }
}
writeFileSync("/output/" + name.replace(/\.in$/, ".out"), buf.subarray(dest));
