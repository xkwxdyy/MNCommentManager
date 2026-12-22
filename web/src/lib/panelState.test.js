import { expect, test } from "vitest";
import { workflowDraftSignature, routeWorkflowDraftTransition } from "./workflowDraft";
import { getVisibleComments, sameFoldProjection, updateRichClipboard } from "./commentProjection";

test("draft signatures ignore option insertion order and dirty exits queue", () => {
  const signature = options => workflowDraftSignature({ steps: [{ actionId: "edit", options }] });
  expect(signature({ a: 1, b: 2 })).toBe(signature({ b: 2, a: 1 }));
  expect(signature({ a: 1 })).not.toBe(signature({ a: 2 }));
  const queued = [];
  expect(routeWorkflowDraftTransition(true, "exit", x => queued.push(x), () => { throw Error(); })).toBe(false);
  expect(queued).toEqual(["exit"]);
});

test("a late clipboard receipt keeps the active note's undo state", () => {
  const old = { noteId: "B", richText: { undo: "B" } };
  const next = updateRichClipboard(old, "A", { undo: "A", clipboard: "copy" });
  expect(next.richText).toEqual({ undo: "B", clipboard: "copy" });
  expect(old.richText).toEqual({ undo: "B" });
});

test("fold projections require matching note and revision", () => {
  const snapshot = { noteId: "A", commentFold: { supported: true, revision: "1" } };
  expect(sameFoldProjection({ snapshot }, snapshot)).toBe(true);
  expect(sameFoldProjection({ snapshot }, { ...snapshot, noteId: "B" })).toBe(false);
  expect(sameFoldProjection({ snapshot }, { ...snapshot, commentFold: { supported: true, revision: "2" } })).toBe(false);
});

test("hidden modules use full comment positions even in filtered results", () => {
  const comments = [2, 4, 8].map(index => ({ index }));
  const tree = { flat: [{ id: "a", start: 1, end: 2 }] };
  expect(getVisibleComments(comments.slice(1), comments, tree, new Set(["a"]))).toEqual([comments[2]]);
});
