// Independent geometry-only reader. Format references: our scripts/fixtures/handwriting.js,
// src/quick-input/HandwritingDecoder.js and MN Utils HandwritingImage.js (wire layout only).
// Accept one raw wrd v0 drawing, never a keyed archive or an image.
export const limits = Object.freeze({
  bytes: 524288, strokes: 512, points: 16384, fields: 20000, side: 2048, pixels: 2097152,
});

export const handwritingPreview = Object.freeze({
  readOnly: true, input: Object.freeze(["Uint8Array", "base64"]), format: "wrd-v0-flags7",
  output: "monochrome-svg-data-uri", limits,
});

class PreviewError extends Error {}

function requireValid(condition, code = "malformed") {
  if (!condition) throw new PreviewError(code);
}

function inputBytes(input) {
  requireValid(input != null && input !== "", "empty");
  if (typeof input === "string") {
    requireValid(input.length <= 4 * Math.ceil(limits.bytes / 3), "bytes");
    requireValid(input.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(input), "base64");
    const raw = atob(input);
    requireValid(raw.length <= limits.bytes, "bytes");
    requireValid(btoa(raw) === input, "base64");
    return Uint8Array.from(raw, ch => ch.charCodeAt(0));
  }
  requireValid(input instanceof Uint8Array && ArrayBuffer.isView(input), "format");
  requireValid(input.byteLength > 0, "empty");
  requireValid(input.byteLength <= limits.bytes, "bytes");
  return input;
}

// Fixed nesting depth. Read fields in place, with one shared budget for all messages.
function decode(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const strokes = [];
  let fields = 0, points = 0;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;

  function message(start, end, schema, repeated) {
    let pos = start;
    function uint() {
      let n = 0;
      for (let shift = 0; shift <= 28; shift += 7) {
        requireValid(pos < end, "truncated");
        const b = view.getUint8(pos++);
        n += (b & 127) * Math.pow(2, shift);
        if (b < 128) {
          requireValid(n <= 0xffffffff && (!shift || b));
          return n;
        }
      }
      requireValid(false);
    }
    const result = Object.create(null);
    while (pos < end) {
      requireValid(++fields <= limits.fields, "fields");
      const tag = uint(), key = tag >>> 3, wire = tag & 7;
      requireValid(schema[key] === wire);
      let value;
      if (wire === 0) value = uint();
      else {
        const length = wire === 2 ? uint() : 4;
        requireValid(length <= end - pos, "truncated");
        value = wire === 2 ? [pos, pos + length] : view.getFloat32(pos, true);
        pos += length;
      }
      if (repeated && (key === 4 || key === 5)) {
        const list = result[key] || (result[key] = []);
        requireValid(list.length < (key === 5 ? limits.strokes : 64), key === 5 ? "strokes" : "inks");
        list.push(value);
      } else {
        requireValid(result[key] === undefined);
        result[key] = value;
      }
    }
    return result;
  }

  requireValid(view.byteLength >= 3 && view.getUint8(0) === 119 && view.getUint8(1) === 114 && view.getUint8(2) === 100, "format");
  const root = message(3, view.byteLength, {1:0,2:2,3:2,4:2,5:2,7:2,8:2,30:0}, true);
  requireValid(root[30] === 0 && !root[1], "version");
  requireValid(root[5], "empty");
  requireValid(root[4]);
  for (const ink of root[4]) {
    const info = message(...ink, {1:2,2:2,3:0});
    requireValid(info[1] && info[2] && info[3] === 3);
    const color = message(...info[1], {1:5,2:5,3:5,4:5});
    requireValid([1,2,3,4].every(k => color[k] >= 0 && color[k] <= 1));
  }
  for (const range of root[5]) {
    const stroke = message(...range, {1:2,2:2,3:2,4:0,5:2,6:2,7:2,8:0});
    requireValid(stroke[4] < root[4].length && stroke[5] && stroke[7]);
    const t = message(...stroke[7], {1:5,2:5,3:5,4:5,5:5,6:5});
    requireValid([1,2,3,4,5,6].every(k => Number.isFinite(t[k])) && t[1]*t[4] !== t[2]*t[3]);
    const path = message(...stroke[5], {3:0,4:0,6:2,7:2});
    const count = path[3];
    requireValid(count > 0 && path[6] && path[7]);
    points += count;
    requireValid(points <= limits.points, "points");
    requireValid(path[4] === 7 && path[6][1] - path[6][0] === 18 && path[7][1] - path[7][0] === count * 16, "layout");
    const line = [];
    for (let at = path[7][0]; at < path[7][1]; at += 16) {
      const u = view.getFloat32(at, true), v = view.getFloat32(at + 4, true);
      const x = t[1]*u + t[3]*v + t[5], y = t[2]*u + t[4]*v + t[6];
      requireValid(Number.isFinite(x) && Number.isFinite(y), "coordinate");
      requireValid(Math.abs(x) <= 1e6 && Math.abs(y) <= 1e6, "pixels");
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      line.push([x, y]);
    }
    strokes.push(line);
  }
  const width = Math.ceil(right - left) + 4, height = Math.ceil(bottom - top) + 4;
  requireValid(width <= limits.side && height <= limits.side && width * height <= limits.pixels, "pixels");
  // No user strings in the SVG. Round caps also show single-point taps.
  const paths = strokes.map(line => {
    const coords = line.map(([x,y]) => Math.round((x-left+2)*100)/100 + " " + Math.round((y-top+2)*100)/100);
    if (coords.length === 1) coords.push(coords[0]);
    return "M" + coords.join("L");
  });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '"><path fill="none" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="' + paths.join("") + '"/></svg>';
  return { ok: true, width, height, points, strokes: strokes.length, src: "data:image/svg+xml;base64," + btoa(svg) };
}

export function previewHandwriting(input) {
  try {
    return decode(inputBytes(input));
  } catch (error) {
    return { ok: false, code: error instanceof PreviewError ? error.message : "malformed" };
  }
}
