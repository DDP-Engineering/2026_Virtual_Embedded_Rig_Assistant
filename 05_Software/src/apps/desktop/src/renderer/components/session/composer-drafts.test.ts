import { beforeEach, expect, it } from "vitest";
import { draftKeyOf, drafts, draftUpdates, restoreDraft } from "./composer-drafts.js";

const key = draftKeyOf("wb", "ses");
beforeEach(() => drafts.clear());

it("puts a withdrawn message into an empty message box and announces it", () => {
  let announced = 0;
  draftUpdates.addEventListener(key, () => announced++, { once: true });
  restoreDraft("wb", "ses", "queued");
  expect(drafts.get(key)).toEqual({ text: "queued", revision: 1 });
  expect(announced).toBe(1);
});

it("keeps what the user wrote since and adds the withdrawn message once", () => {
  drafts.set(key, { text: "newer draft", revision: 3 });
  restoreDraft("wb", "ses", "queued");
  restoreDraft("wb", "ses", "queued");
  expect(drafts.get(key)).toEqual({ text: "queued\n\nnewer draft", revision: 4 });
});

it("ignores a blank text", () => {
  restoreDraft("wb", "ses", "  ");
  expect(drafts.has(key)).toBe(false);
});
