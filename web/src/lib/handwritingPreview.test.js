import { describe, expect, it } from "vitest";
import fixtures from "../../../scripts/fixtures/handwriting.js";
import { previewHandwriting, limits } from "./handwritingPreview.mjs";
import { getCommentMediaSources } from "./commentProjection.js";

const { drawing, field } = fixtures;
const sample = drawing();
const encoded = sample.toString("base64");

describe("bounded wrd preview", () => {
  it("renders translated geometry, accepts offset views and base64 without modifying input", () => {
    const result = previewHandwriting(sample);
    expect(result).toMatchObject({ ok: true, width: 6, height: 6, points: 2, strokes: 1 });
    expect(atob(result.src.split(",")[1])).toContain('d="M2 2L4 4"');
    expect(previewHandwriting(encoded)).toEqual(result);
    expect(sample.toString("base64")).toBe(encoded);
    expect(previewHandwriting(drawing({ points: [[1,2,3]] })).ok).toBe(true);
  });

  it("uses only explicit drawing input and preserves the native preview", () => {
    const comment = { type: "drawingComment", drawingWrdBase64: encoded };
    expect(getCommentMediaSources(comment)[0].src).toBe(previewHandwriting(encoded).src);
    expect(getCommentMediaSources({ ...comment, drawingPreviewDataURI: "native" })[0].src).toBe("native");
    expect(getCommentMediaSources({ ...comment, drawingWrdBase64: "?" })).toEqual([]);
  });

  it.each([
    [null, "empty"], [new Uint8Array(), "empty"], ["?", "base64"],
    [Buffer.from("bplist00"), "format"], [sample.subarray(0,-1), "truncated"],
    [new Uint8Array(limits.bytes+1), "bytes"], ["A".repeat(800000), "bytes"],
    [drawing({ version: 1 }), "version"], [drawing({ flags: 3 }), "layout"],
    [drawing({ points: [[NaN,1,2]] }), "coordinate"],
    [drawing({ declaredPoints: limits.points+1 }), "points"],
    [drawing({ rootFields: Array(limits.strokes).fill(field(5,2,Buffer.alloc(0))) }), "strokes"],
    [drawing({ points: [[0,0,1],[2045,1,1]] }), "pixels"],
    [drawing({ points: [[0,0,1],[1500,1500,1]] }), "pixels"],
    [Buffer.from([119,114,100,128,128,128,128,128,128]), "malformed"],
  ])("rejects case %#", (input, code) => {
    expect(previewHandwriting(input)).toEqual({ ok: false, code });
  });

  it("accepts exact canvas and point boundaries", () => {
    expect(previewHandwriting(drawing({ points: [[0,0,1],[2044,1020,1]] })).ok).toBe(true);
    expect(previewHandwriting(drawing({ points: Array(limits.points).fill([1,2,3]) })).ok).toBe(true);
  });

  it("rejects every incomplete prefix without throwing", () => {
    for (let i = 0; i < sample.length; i++) expect(previewHandwriting(sample.subarray(0,i)).ok).toBe(false);
  });
});
