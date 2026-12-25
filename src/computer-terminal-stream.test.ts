import { expect, it } from "vitest";
import { createCapabilityRegistry } from "./capabilities.js";
import { computerTerminal, openComputerTerminal } from "./computer.js";

it("restores an App error that ends the terminal output later", async () => {
  // What a host's stream error keeps after crossing to the App: the fields,
  // not the class.
  const crossed = Object.assign(new Error("Lost."), {
    code: "DISCONNECTED",
    retryable: true,
  });
  let end: ReadableStreamDefaultController<Uint8Array> | undefined;
  const capabilities = createCapabilityRegistry();
  capabilities.provide(computerTerminal, {
    open: () =>
      Promise.resolve({
        output: () =>
          Promise.resolve(
            new ReadableStream<Uint8Array>({
              start: (controller) => {
                end = controller;
              },
            }),
          ),
        input: () => Promise.resolve(new WritableStream<Uint8Array>()),
        information: () =>
          Promise.resolve({
            computerName: "Box",
            teamName: "Team",
            modelDoor: "door",
            uptimeSeconds: 1,
            version: "1",
          }),
        resize: () => Promise.resolve(),
        close: () => Promise.resolve(),
        [Symbol.dispose]: () => undefined,
      }),
  });
  const terminal = await openComputerTerminal(capabilities, {
    cols: 80,
    rows: 24,
  });
  const reader = terminal.output.getReader();
  end?.enqueue(Uint8Array.of(1));
  await expect(reader.read()).resolves.toMatchObject({ done: false });
  end?.error(crossed);
  await expect(reader.read()).rejects.toMatchObject({
    name: "AppError",
    code: "DISCONNECTED",
    retryable: true,
  });
});
