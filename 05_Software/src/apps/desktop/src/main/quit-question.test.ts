import { expect, it, vi } from "vitest";
import { QuitGate, quitQuestion, quitStopsWork } from "./quit-question.js";

function gate() {
  let answer: (quit: boolean) => void = () => {};
  let refuse: (error: Error) => void = () => {};
  const host = {
    ask: vi.fn(
      () =>
        new Promise<boolean>((resolve, reject) => {
          answer = resolve;
          refuse = reject;
        }),
    ),
    failed: vi.fn(),
  };
  const proceed = vi.fn();
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  return {
    host,
    proceed,
    gate: new QuitGate(host),
    answer: async (quit: boolean) => {
      answer(quit);
      await settle();
    },
    refuse: async (error: Error) => {
      refuse(error);
      await settle();
    },
    settle,
  };
}

it("asks in the interface language, with Cancel as the default and the Escape answer", () => {
  expect(quitQuestion("en")).toEqual({
    type: "question",
    message: "Quit VERA and stop the work in progress?",
    detail: "A turn or a program is still running, or an approval is waiting. Quitting stops it.",
    buttons: ["Cancel", "Quit VERA"],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  expect(quitQuestion("ro")).toMatchObject({
    message: "Închizi VERA și oprești lucrul în curs?",
    detail: "O execuție sau un program este încă în curs, ori o aprobare așteaptă. Închiderea le oprește.",
    buttons: ["Anulează", "Închide VERA"],
    defaultId: 0,
    cancelId: 0,
  });
  expect(quitQuestion("de")).toMatchObject({
    message: "VERA beenden und die laufende Arbeit stoppen?",
    detail:
      "Ein Durchlauf oder ein Programm läuft noch, oder eine Freigabe wartet. Beim Beenden wird das gestoppt.",
    buttons: ["Abbrechen", "VERA beenden"],
    defaultId: 0,
    cancelId: 0,
  });
  expect(quitQuestion("fr")).toMatchObject({
    message: "Quitter VERA et arrêter le travail en cours ?",
    detail: "Un tour ou un programme est encore en cours, ou une approbation attend. Quitter VERA l’arrête.",
    buttons: ["Annuler", "Quitter VERA"],
    defaultId: 0,
    cancelId: 0,
  });
});

it("counts a program always, and a turn or approval only while no update makes the quit wait for it", () => {
  const idle = { sessions: false, programs: false, updateWaits: false };
  expect(quitStopsWork(idle)).toBe(false);
  expect(quitStopsWork({ ...idle, updateWaits: true })).toBe(false);
  expect(quitStopsWork({ ...idle, sessions: true })).toBe(true);
  expect(quitStopsWork({ ...idle, programs: true })).toBe(true);
  // The update's quit waits for the turn, so nothing is stopped; it does not wait for a program.
  expect(quitStopsWork({ sessions: true, programs: false, updateWaits: true })).toBe(false);
  expect(quitStopsWork({ sessions: false, programs: true, updateWaits: true })).toBe(true);
  expect(quitStopsWork({ sessions: true, programs: true, updateWaits: true })).toBe(true);
});

it("opens one question for two requests and runs nothing before the answer", () => {
  const held = gate();
  held.gate.ask(held.proceed);
  held.gate.ask(held.proceed);
  expect(held.host.ask).toHaveBeenCalledTimes(1);
  expect(held.proceed).not.toHaveBeenCalled();
});

it("runs nothing after Cancel and asks again at the next request", async () => {
  const held = gate();
  held.gate.ask(held.proceed);
  await held.answer(false);
  expect(held.proceed).not.toHaveBeenCalled();
  expect(held.host.failed).not.toHaveBeenCalled();
  held.gate.ask(held.proceed);
  expect(held.host.ask).toHaveBeenCalledTimes(2);
});

it("runs the held quit once after Quit VERA", async () => {
  const held = gate();
  held.gate.ask(held.proceed);
  await held.answer(true);
  expect(held.proceed).toHaveBeenCalledTimes(1);
  expect(held.host.failed).not.toHaveBeenCalled();
});

it("lets the quit go on and reports it when the question cannot be shown", async () => {
  const held = gate();
  held.gate.ask(held.proceed);
  const failure = new Error("no display");
  await held.refuse(failure);
  expect(held.host.failed).toHaveBeenCalledWith(failure);
  expect(held.proceed).toHaveBeenCalledTimes(1);

  // A question that throws at once, with a log that fails too: the quit still goes on, and the gate asks again.
  const broken = gate();
  broken.host.ask.mockImplementation(() => {
    throw failure;
  });
  broken.host.failed.mockImplementation(() => {
    throw new Error("log closed");
  });
  broken.gate.ask(broken.proceed);
  await broken.settle();
  expect(broken.proceed).toHaveBeenCalledTimes(1);
  broken.gate.ask(broken.proceed);
  expect(broken.host.ask).toHaveBeenCalledTimes(2);
});
