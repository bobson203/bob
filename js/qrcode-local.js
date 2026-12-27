/**
 * 100% 離線本機 QR Code 產生器 (ISO/IEC 18004 Byte Mode, EC Level L)
 * 完全在瀏覽器本機運算繪製 Canvas，不呼叫任何第三方 API，確保私人金鑰絕不外洩。
 * 支援自動選用 Version 6 (≤134B)、Version 10 (≤271B)、Version 12 (≤367B)。
 */
(function (global) {
  // GF(256) tables with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      for (let j = 0; j < ecLen - 1; j++) res[j] = res[j + 1];
      res[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // ISO/IEC 18004 EC Level L specs (verified total codewords = data + ec)
  // Version 6:  41x41, total=172, 2 blocks of (68 data + 18 ec) => data=136
  // Version 10: 57x57, total=346, 2*(68+18) + 2*(69+18) => data=274
  // Version 12: 65x65, total=466, 2*(92+24) + 2*(93+24) => data=370
  const VERSIONS = [
    { ver: 6,  size: 41, dataBytes: 136, ecPerBlock: 18, blocks: [68, 68], align: [6, 34], countBits: 8 },
    { ver: 10, size: 57, dataBytes: 274, ecPerBlock: 18, blocks: [68, 68, 69, 69], align: [6, 28, 50], countBits: 16 },
    { ver: 12, size: 65, dataBytes: 370, ecPerBlock: 24, blocks: [92, 92, 93, 93], align: [6, 32, 58], countBits: 16 }
  ];

  function calcBCH(data, dataBits, genPoly, totalBits) {
    const shift = totalBits - dataBits;
    let rem = data << shift;
    for (let i = totalBits - 1; i >= shift; i--) {
      if (rem & (1 << i)) {
        rem ^= genPoly << (i - shift);
      }
    }
    return (data << shift) | rem;
  }

  function formatBits(maskIdx) {
    // EC Level L = 01 (binary)
    const data = (0b01 << 3) | maskIdx;
    return calcBCH(data, 5, 0x537, 15) ^ 0x5412;
  }

  function versionBits(ver) {
    return calcBCH(ver, 6, 0x1f25, 18);
  }

  function encodePayload(text) {
    const bytes = new TextEncoder().encode(text);
    const spec = VERSIONS.find(v => bytes.length <= v.dataBytes - 3);
    if (!spec) throw new Error("網址長度超過離線 QR Code 上限");

    // Bit stream: 0100 (Byte mode) + char count + payload bytes + terminator + pad bytes
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, spec.countBits);
    for (const b of bytes) pushBits(b, 8);

    const maxBits = spec.dataBytes * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }
    let padToggle = 0;
    while (codewords.length < spec.dataBytes) {
      codewords.push(padToggle === 0 ? 0xec : 0x11);
      padToggle ^= 1;
    }

    // Split into RS blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const blen of spec.blocks) {
      const slice = codewords.slice(offset, offset + blen);
      offset += blen;
      dataBlocks.push(slice);
      ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
    }

    const interleaved = [];
    const maxDataLen = Math.max(...spec.blocks);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) if (i < blk.length) interleaved.push(blk[i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (const ec of ecBlocks) interleaved.push(ec[i]);
    }

    return { spec, interleaved };
  }

  function buildMatrix(text) {
    const { spec, interleaved } = encodePayload(text);
    const N = spec.size;
    const mat = Array.from({ length: N }, () => new Int8Array(N)); // 0 empty, 1 dark, -1 light
    const isFunc = Array.from({ length: N }, () => new Uint8Array(N));

    const setFunc = (r, c, dark) => {
      if (r < 0 || r >= N || c < 0 || c >= N) return;
      mat[r][c] = dark ? 1 : -1;
      isFunc[r][c] = 1;
    };

    // Finder patterns + separators
    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr, c = c0 + dc;
          if (r < 0 || r >= N || c < 0 || c >= N) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inBox && (border || center));
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, N - 7);
    drawFinder(N - 7, 0);

    // Alignment patterns
    const pos = spec.align;
    for (const r0 of pos) {
      for (const c0 of pos) {
        if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === N - 7) || (r0 === N - 7 && c0 === 6)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(r0 + dr, c0 + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < N - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Dark module
    setFunc(N - 8, 8, true);

    // Reserve format info areas
    for (let i = 0; i <= 8; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = N - 8; i < N; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }

    // Version info areas (Version >= 7)
    if (spec.ver >= 7) {
      const vb = versionBits(spec.ver);
      for (let i = 0; i < 18; i++) {
        const bit = ((vb >> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = N - 11 + (i % 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    // Place data bits in zigzag columns
    const allBits = [];
    for (const byte of interleaved) {
      for (let i = 7; i >= 0; i--) allBits.push((byte >> i) & 1);
    }
    let bitIdx = 0;
    let upward = true;
    for (let right = N - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < N; vert++) {
        const r = upward ? N - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
            mat[r][c] = bit ? 1 : -1;
          }
        }
      }
      upward = !upward;
    }

    // Apply Mask 0 ((r + c) % 2 === 0) — clean & evaluates reliably; choose best of 8 masks for highest scan reliability!
    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    let bestMat = null, bestPenalty = Infinity;
    for (let m = 0; m < 8; m++) {
      const test = mat.map(row => Int8Array.from(row));
      const fn = maskFns[m];
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          if (!isFunc[r][c] && fn(r, c)) test[r][c] = -test[r][c];
        }
      }
      // Write format info bits for mask m
      const fb = formatBits(m);
      for (let i = 0; i <= 5; i++) test[8][i] = ((fb >> (14 - i)) & 1) ? 1 : -1;
      test[8][7] = ((fb >> 8) & 1) ? 1 : -1;
      test[8][8] = ((fb >> 7) & 1) ? 1 : -1;
      test[7][8] = ((fb >> 6) & 1) ? 1 : -1;
      for (let i = 9; i < 15; i++) test[14 - i][8] = ((fb >> (14 - i)) & 1) ? 1 : -1;
      for (let i = 0; i < 8; i++) test[8][N - 1 - i] = ((fb >> i) & 1) ? 1 : -1;
      for (let i = 0; i < 7; i++) test[N - 1 - i][8] = ((fb >> (14 - i)) & 1) ? 1 : -1;

      // Simple penalty score (adjacent runs + dark balance)
      let pen = 0, darkCount = 0;
      for (let r = 0; r < N; r++) {
        let run = 1;
        for (let c = 0; c < N; c++) {
          if (test[r][c] === 1) darkCount++;
          if (c > 0) {
            if (test[r][c] === test[r][c - 1]) {
              run++;
              if (run === 5) pen += 3;
              else if (run > 5) pen += 1;
            } else run = 1;
          }
        }
      }
      for (let c = 0; c < N; c++) {
        let run = 1;
        for (let r = 1; r < N; r++) {
          if (test[r][c] === test[r - 1][c]) {
            run++;
            if (run === 5) pen += 3;
            else if (run > 5) pen += 1;
          } else run = 1;
        }
      }
      const ratio = Math.abs((darkCount * 100) / (N * N) - 50);
      pen += Math.floor(ratio / 5) * 10;
      if (pen < bestPenalty) {
        bestPenalty = pen;
        bestMat = test;
      }
    }

    return { size: N, matrix: bestMat };
  }

  function renderToCanvas(canvas, text, pxSize = 240) {
    const { size, matrix } = buildMatrix(text);
    const quiet = 4;
    const totalMods = size + quiet * 2;
    const scale = Math.max(2, Math.floor(pxSize / totalMods));
    const actualPx = totalMods * scale;
    canvas.width = actualPx;
    canvas.height = actualPx;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, actualPx, actualPx);
    ctx.fillStyle = "#000000";
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (matrix[r][c] === 1) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
  }

  global.LocalQRCode = { buildMatrix, renderToCanvas };
})(window);
