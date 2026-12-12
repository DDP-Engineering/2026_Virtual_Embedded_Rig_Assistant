import { Text } from "@earendil-works/pi-tui";
import { expect, it } from "vitest";
import { TerminalHistory } from "./terminal-history.js";

it("keeps a wrapped passage on screen through reflow and streaming until the reader returns", () => {
  const view = new TerminalHistory();
  const text = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, "0") + "abcdefgh").join("");
  const message = new Text(text, 0, 0);
  view.addChild(message);
  view.viewport(10, 10, "jump");
  for (let i = 0; i < 4; i++) view.navigate("\x1b[5~");
  const passage = view.viewport(10, 10, "jump")[0];
  expect(passage).toBe("58abcdefgh");
  message.setText(text + "more output");
  const wider = view.viewport(20, 10, "jump");
  expect(wider[0]).toContain(passage);
  expect(wider.at(-1)).toBe("jump");
  expect(view.viewport(10, 10, "jump")[0]).toBe(passage);
  view.navigate("\x1b[1;5F");
  expect(view.viewport(20, 10, "jump").join("")).toContain("more output");
});
