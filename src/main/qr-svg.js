// Lightweight pure-JS ISO 18004 QR Code SVG generator (Byte mode, ECC Level M, Versions 1..6)
// Zero external dependencies (no Python/qrcode needed).

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (const b of data) {
    const factor = b ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

// Version specs for ECC Level M: [totalDataBytes, ecBytesPerBlock, numBlocks, alignmentCoords]
const VERSION_M = {
  1: { dataBytes: 16, ecPerBlock: 10, blocks: 1, align: [] },
  2: { dataBytes: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
  3: { dataBytes: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
  4: { dataBytes: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
  5: { dataBytes: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
  6: { dataBytes: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] }
};

function chooseVersion(byteLen) {
  // Byte mode overhead: 4 bits mode + 8 bits len = 12 bits -> 2 bytes minimum
  for (let v = 1; v <= 6; v++) {
    if (byteLen + 2 <= VERSION_M[v].dataBytes) return v;
  }
  return 6;
}

function encodeDataCodewords(bytes, version) {
  const spec = VERSION_M[version];
  const maxBits = spec.dataBytes * 8;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  // Terminator (up to 4 zero bits)
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    out.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let pi = 0;
  while (out.length < spec.dataBytes) {
    out.push(padBytes[pi % 2]);
    pi++;
  }
  return out;
}

function buildFinalCodewords(dataCodewords, version) {
  const spec = VERSION_M[version];
  const blockSize = Math.floor(spec.dataBytes / spec.blocks);
  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataCodewords.slice(offset, offset + blockSize);
    offset += blockSize;
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
  }
  const finalBytes = [];
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < spec.blocks; b++) finalBytes.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) finalBytes.push(eccBlocks[b][i]);
  }
  return finalBytes;
}

function makeMatrix(version, codewords) {
  const size = 17 + version * 4;
  const grid = Array.from({ length: size }, () => new Int8Array(size)); // 0=unset, 1=light, 2=dark
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setMod = (r, c, dark, func = true) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    grid[r][c] = dark ? 2 : 1;
    if (func) isFunc[r][c] = 1;
  };

  const drawFinder = (tr, tc) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = tr + dr;
        const c = tc + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setMod(r, c, inOuter && (onBorder || inCore), true);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setMod(6, i, i % 2 === 0, true);
    setMod(i, 6, i % 2 === 0, true);
  }

  // Alignment patterns
  const align = VERSION_M[version].align;
  for (const r0 of align) {
    for (const c0 of align) {
      if (isFunc[r0][c0]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setMod(r0 + dr, c0 + dc, dist !== 1, true);
        }
      }
    }
  }

  // Reserve format info areas & dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setMod(8, i, false, true);
    if (!isFunc[i][8]) setMod(i, 8, false, true);
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunc[8][i]) setMod(8, i, false, true);
    if (!isFunc[i][8]) setMod(i, 8, false, true);
  }
  setMod(size - 8, 8, true, true);

  // Place data bits (right-to-left 2-col zigzag)
  const bits = [];
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i--) bits.push((byte >>> i) & 1);
  }
  let bi = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (!isFunc[r][c]) {
          const bit = bi < bits.length ? bits[bi++] : 0;
          grid[r][c] = bit ? 2 : 1;
        }
      }
    }
    upward = !upward;
  }

  // Apply Mask 0 ((r + c) % 2 === 0) with ECC-M format string
  // ECC M = 00, Mask 0 = 000 -> format bits = 00000 -> BCH + XOR 0x5412 = 0x5412
  const maskBit = (r, c) => ((r + c) % 2) === 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunc[r][c] && maskBit(r, c)) {
        grid[r][c] = grid[r][c] === 2 ? 1 : 2;
      }
    }
  }

  // Compute exact 15-bit format info for ECC-M (00) + Mask 0 (000)
  const fmtData = (0b00 << 3) | 0b000;
  let rem = fmtData << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10);
  }
  const fmt = ((fmtData << 10) | rem) ^ 0b101010000010010;

  const fmtBit = (i) => ((fmt >>> i) & 1) === 1;
  // Around top-left finder
  const tlCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = tlCoords[i];
    grid[r][c] = fmtBit(14 - i) ? 2 : 1;
  }
  // Split across bottom-left (bits 0..6 bottom-up) & top-right (bits 7..14 left-to-right)
  for (let i = 0; i < 7; i++) {
    grid[size - 1 - i][8] = fmtBit(i) ? 2 : 1;
  }
  for (let i = 0; i < 8; i++) {
    grid[8][size - 8 + i] = fmtBit(7 + i) ? 2 : 1;
  }

  return grid;
}

function generateQrSvg(text) {
  try {
    const bytes = Buffer.from(String(text || ''), 'utf8');
    if (bytes.length === 0 || bytes.length > 106) return '';
    const version = chooseVersion(bytes.length);
    const dataCw = encodeDataCodewords(bytes, version);
    const finalCw = buildFinalCodewords(dataCw, version);
    const grid = makeMatrix(version, finalCw);
    const size = grid.length;
    const quiet = 3;
    const dim = size + quiet * 2;
    let d = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] === 2) {
          d += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${d}" fill="#000000"/></svg>`;
  } catch {
    return '';
  }
}

module.exports = { generateQrSvg };
