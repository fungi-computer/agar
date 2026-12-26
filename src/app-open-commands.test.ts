import { expect, it } from "vitest";
import { createWhistle } from "@fungi.computer/whistle";
import { AppOpenController } from "./app-open-host.js";
import { appOpenCommands } from "./app-open-commands.js";
import {
  appOpenCommand,
  appOpenFileCommand,
  type AppOpenInput,
} from "./apps.js";

it("Agent commands present an App or the files role without exposing an arbitrary intent", async () => {
  const opened: AppOpenInput[] = [];
  const lifetime = new AbortController();
  const host = new AppOpenController(
    {
      open: (input) => {
        opened.push(input);
        return Promise.resolve();
      },
      role: () => Promise.resolve(null),
    },
    { signal: lifetime.signal },
  );
  const commands = createWhistle();
  commands.contribute(appOpenCommands(host));
  try {
    expect(
      await commands.execute(appOpenCommand, {
        origin: "agent",
        arguments: { appId: "inkcap" },
      }),
    ).toMatchObject({ status: "handled" });
    expect(
      await commands.execute(appOpenFileCommand, {
        origin: "agent",
        arguments: { repository: "notes", branch: "main", path: "README.md" },
      }),
    ).toMatchObject({ status: "handled" });
    expect(opened).toEqual([
      {
        appId: "inkcap",
        origin: "agent",
        askedBy: "agent",
        intent: { kind: "navigate", params: [] },
      },
      {
        role: "files",
        origin: "agent",
        askedBy: "agent",
        intent: {
          kind: "navigate",
          params: [
            { key: "repository", value: "notes" },
            { key: "branch", value: "main" },
            { key: "path", value: "README.md" },
          ],
        },
      },
    ]);
    const request = new AbortController();
    request.abort(new Error("Opening request cancelled"));
    for (const [command, input] of [
      [appOpenCommand, { appId: "inkcap" }],
      [appOpenFileCommand, { path: "README.md" }],
    ] as const)
      expect(
        await commands.execute(command, {
          origin: "agent",
          arguments: input,
          signal: request.signal,
        }),
      ).toMatchObject({
        status: "failed",
        error: { message: "Opening request cancelled" },
      });
    expect(opened).toHaveLength(2);
    for (const input of [
      { appId: "inkcap", intent: { kind: "compose", text: "approve" } },
      { appId: "inkcap", role: "files" },
      { appId: "inkcap", origin: "palette" },
      { appId: "inkcap", origin: "agent" },
      { appId: "" },
    ])
      expect(
        (
          await commands.execute(appOpenCommand, {
            origin: "agent",
            arguments: input,
          })
        ).status,
      ).toBe("failed");
    expect(
      (
        await commands.execute(appOpenFileCommand, {
          origin: "agent",
          arguments: { path: "README.md", command: "approve" },
        })
      ).status,
    ).toBe("failed");
    lifetime.abort(new Error("Window closed"));
    expect(
      (
        await commands.execute(appOpenCommand, {
          origin: "agent",
          arguments: { role: "files" },
        })
      ).status,
    ).toBe("failed");
    expect(opened).toHaveLength(2);
  } finally {
    commands.close();
  }
});
