# Agar (`@fungi.computer/agar`)

Agar lets app developers write one set of methods for both their interface and
AI agents to call.

```mermaid
flowchart LR
  UI[Your app's interface] --> Host[Fungi or Oyster]
  Agent[AI agent] --> Host
  Host --> Methods[Your Agar methods]
  Methods --> Data[Your app's data]
```

## Quick start

With Node 24 or newer, install `@fungi.computer/agar` and `zod`:

```sh
npm install @fungi.computer/agar zod
```

Save this as `hello.ts` and run `node hello.ts`. It prints `Hello, Fern`. This
calls a real method in Node without a host.

```ts
import * as z from "zod";
import { defineAppMethod } from "@fungi.computer/agar/backend-definition";

const hello = defineAppMethod({
  description: "Say hello",
  effect: "read",
  requires: [],
  input: z.string(),
  output: z.string(),
  handler: (name) => `Hello, ${name}`,
});
const actor = { kind: "member" as const, memberId: "fern" };
const caller = {
  scope: { kind: "standalone" as const, tenant: "default" },
  computerId: null,
  actor,
};
console.log(await hello.call("Fern", undefined, caller));
```

## Common tasks

### Give your App a backend

Group methods with `defineAppBackend` and point `fungi.backendDefinition` at
that module. The notes backend example further down defines a method, builds its
API and calls it. [Backend methods](#backend-methods) covers the manifest.

### Connect your React interface

Browser connections live in `@fungi.computer/agar-browser`. Install that
package, import `connectApp` from `@fungi.computer/agar-browser`, and import
`mountApp` from `@fungi.computer/agar-browser/react`.

Use [`mountApp`](#connect-the-frontend) to connect to the host, apply its theme
and clean up on unmount. An ordinary top-level page has no host to connect to.

### Ask for access to files or tools

[Request the permission first](#ask-for-a-capability), then use the granted
handle. A refusal is an ordinary outcome, not an empty successful result.

### Save settings

Declare bounded storage keys, then use [`app.storage`](#store-an-apps-own-data).
On a revision conflict, read again and let the member decide.

## Reference

### Overview

Agar is the contract for building an App that runs on Fungi or on your own
[Oyster](https://github.com/fungi-computer/oyster). You define the App's backend
methods once with Zod; the same methods back the App's own UI and become the
typed tools a host offers to Agents. The App's frontend connects to its host and
asks for what it needs, such as files on a Computer, Agents or image generation,
and the host grants, denies or revokes each capability.

To run Apps rather than build them, start with
[Oyster](https://docs.fungi.computer/oyster/). To run Agents, start with
[Shiitake](https://docs.fungi.computer/shiitake/).

## Install

```sh
npm install @fungi.computer/agar zod
```

Agar is ESM and needs Node 24 or newer to build an App. The React entrypoint
takes `react`, `react-dom` and `@tanstack/react-query` as optional peers; the
core SDK and backend entrypoints need none of them.

## Notes backend example

Define an App backend once. Its Zod schemas give the handler its TypeScript
contract and produce the JSON Schema API a host shows to Agents as tools. This
example runs in plain Node; no host is needed to define or call a method.

```ts
import * as z from "zod";
import {
  defineAppBackend,
  defineAppMethod,
} from "@fungi.computer/agar/backend-definition";
import { buildAppApi } from "@fungi.computer/agar/backend-declaration";

const notes = new Map<string, string>();
const appBackend = defineAppBackend({
  methods: {
    saveNote: defineAppMethod({
      description: "Save a note under a title",
      effect: "write",
      requires: [],
      input: z.object({ title: z.string().min(1), text: z.string() }),
      output: z.object({ saved: z.boolean() }),
      handler: ({ title, text }) => {
        notes.set(title, text);
        return { saved: true };
      },
    }),
  },
});

const api = buildAppApi(appBackend);
console.log(Object.keys(api.methods)); // ["saveNote"]

const result = await appBackend.call(
  "saveNote",
  { title: "hello", text: "from Agar" },
  undefined,
  {
    scope: { kind: "standalone", tenant: "default" },
    computerId: null,
    actor: { kind: "member", memberId: "member_example" },
  },
);
console.log(result); // { saved: true }
```

To turn this into an installable App, copy the
[Notes example App](https://github.com/fungi-computer/oyster/tree/main/examples/notes-app)
or run `npm create fungi-app@latest my-app`, and install it on an Oyster.

## Backend methods

Point `fungi.backendDefinition` in the App's `package.json` at a runtime-neutral
module such as `backend/methods.ts` that exports
`appBackend = defineAppBackend({ methods })`. The build derives the App's API
and declaration from that definition and the manifest's `fungi.app`
(capabilities, commands, storage and `backend.bindings`); you write no
declaration module and no `fungi.app.api` table. A method that requires a
capability the App does not declare is refused at build time.

Each method declares Zod `input` and `output`, a `description`, an `effect`, the
capabilities it `requires` and a typed `handler`. Calls parse both input and
output, so a handler cannot return data its schema rejects. Other options:

- `hidden: true` keeps a maintenance method out of Workflow and Agent discovery;
  direct calls still need their permissions.
- `pending: true` lets a long-running method return `pending(5000)` from
  `@fungi.computer/agar/backend-definition` while it works, so a host polls it
  with the same idempotency key. The delay is 1,000 to 60,000 ms.
- `precheck` on a write names the hidden read that describes it on an approval
  card; see [below](#say-what-an-approval-card-shows).
- `events` on `defineAppBackend` names the events the App emits through
  `EVENTS.emit`, each with a `description` and a Zod schema of the whole
  `{ type, timestamp, data }` payload.

Export the backend's Durable Object facet class through
`appBackend.implement(YourFacetClass)`, which generates the declared methods.
Hand-written or undeclared methods are refused. Keep `cloudflare:workers`, Node
built-ins and network calls at evaluation time out of the definition module;
network work belongs inside handlers.

### Say what an approval card shows

When an Agent calls a `write` method, a person may be asked to approve it first.
Without help, their card lists the input's plain fields. To say it in your own
words, give the write a `precheck`: a `hidden` read of the same App, with the
same input, that answers with `appApproval(sentence, facts)`.

```ts
checkDelete: defineAppMethod({
  description: "Say what a delete removes, before anyone is asked.",
  effect: "read",
  hidden: true,
  requires: [],
  input: z.strictObject({ noteId: z.string() }),
  output: appPrecheckResultSchema,
  handler: ({ noteId }) =>
    appApproval("Deletes one note. This can't be undone.", [
      { label: "Note", value: titleOf(noteId) },
    ]),
}),
delete: defineAppMethod({
  // ...the write, with the same input
  precheck: "checkDelete",
}),
```

- The sentence has at most 200 characters. At most four facts, each with a label
  of up to 32 characters and a value of up to 160. `appApproval` makes longer or
  multi-line text fit. More than four combining marks on one letter is refused.
- Write plain everyday words. Say what will happen, and what it costs if your
  App knows. Name things as a person knows them, not by id.
- The card shows your sentence and facts together as your App's
  (`The App <name> says: …`), as plain text. Under them it shows the first four
  plain fields of the real input, one group of fields down, in the order your
  input schema declares them, and the complete input under Details, so your
  words cannot replace what is being approved.
- The same method can refuse a call that cannot work, with
  `{ ok: false, reason }`. A precheck that fails, takes more than 3 seconds or
  answers out of bounds never blocks the call: the card is shown without words.
- A host from before this feature ignores the words.

## Observe a run

`@fungi.computer/agar/run-observation` exports `runObservationSchema`, the one
shape an owner reports a run in: a `state` (`completed` is not `verified`), a
`reason`, times, a log position `{ cursor, size, eof }`, `outputs` and a `cost`
that is `null` until the owner meters it. The owner maps its own records into it
and keeps no copy, so a caller re-reads a run by id after a lost connection.

## Connect the frontend

Install `@fungi.computer/agar-browser` alongside Agar for the frontend. A React
page also supplies React, ReactDOM and TanStack React Query as shared peers.
Backend-only Node consumers keep using Agar on its own.

`connectApp({ host: "parent", signal })` from `@fungi.computer/agar-browser`
connects an App page to its host through the parent frame's handshake. It
returns an AppRoot:

| Surface                         | Purpose                                                 |
| ------------------------------- | ------------------------------------------------------- |
| `identity`                      | Host-issued App, Release and Surface IDs.               |
| `context`, `theme`, `lifecycle` | Current snapshots and subscriptions to host facts.      |
| `capabilities`                  | Handles to currently admitted operations.               |
| `ui`                            | Host-rendered consent, navigation, billing and notices. |
| `commands`, `window`            | Command registration, close consultation and Back.      |
| `dispose()`                     | Release the mount connection and its handles.           |

A React App mounts with `mountApp` from `@fungi.computer/agar-browser/react`,
which runs the handshake, applies the host's theme and cleans up on unmount:

```tsx
import { mountApp } from "@fungi.computer/agar-browser/react";

const dispose = mountApp(root, { name: "Bazaar" }, ({ app }) => (
  <MarketplaceApp app={app} />
));
import.meta.hot?.dispose(dispose);
```

Its render callback receives `connecting`, `live`, `standalone` (a top-level
launch), `not-hosted` (an initial connection failure) or `ended`; only `live`
carries an AppRoot. Pass `queryClient` to wrap the App in `QueryClientProvider`.
`useAppContext(app)`, `useComputerId(app)`, `useStore(store)` and
`useAppCommandCatalog`, all from `@fungi.computer/agar/react`, read host state
and register commands.

Serve the App document with a CSP `frame-ancestors` pinned to its host; Fungi
and Oyster do this on their App routes. A plain top-level page has no host to
connect to. To exercise an App in an integration test or a standalone iframe
page, `connectAppHost` from `@fungi.computer/agar/host` is the counterpart: you
pass the child window, its origin, a launch context and only the capabilities
your page can grant.

## Ask for a capability

First ask the member, then use the handle:

```ts
import { listComputerFiles } from "@fungi.computer/agar/computer";

const outcome = await root.ui.requestAppPermissions({
  computers: ["computer.list"],
});
if (outcome === "granted") {
  const files = await listComputerFiles(root.capabilities, {
    path: "/workspace",
    limit: 50,
    offset: 0,
  });
}
```

A request can name rights in six groups: `agents` (`agent.list`, `agent.read`,
`agent.send`, `agent.manage`), `computers` (`computer.list`,
`computer.readFile`, `computer.writeFile`, `computer.execute`,
`computer.create`), `git` (`git.repository`), `workflows` (`workflow.publish`,
`workflow.arm`, `workflow.run`), `events` (`app.events.emit`) and `generation`
(`llm.generation`, `media.generation`, `media.share`).

`declined` and `customize` are ordinary outcomes. The host bounds consent by the
App's Release declaration, and the resource rechecks authority on every request.
The browser gets capability handles, never Team cookies, namespace bindings or
provider keys.

Capability clients live in their own subpaths: `./computer` (files, terminal,
processes and ports on the host-selected Computer), `./agents`, `./apps`,
`./media`, `./media-library`, `./inference`, `./channels`, `./billing`,
`./pages`, `./inbox`, `./marketplace`, `./game-servers` and `./world`. They only
work against a host that grants them, such as a Fungi Team. `appBackend` from
`./backend` calls the App's own admitted backend.

## Check setup first

A host that knows what is installed publishes `context.setup` (`models`,
`media`, `git`: `ready | missing | unknown`; `terminal`:
`ready | exec-only | missing | unknown`) and updates it live. A host that does
not publish it omits the field, so treat absence as `unknown` and still try.
When something is `missing`, call
`root.ui.openSetup("model" | "media" | "git" | "computer")`. It resolves
`opened` or `unavailable` (a host with no such surface); the App keeps its own
plain explanation in the second case.

`context.permissions` says which of its declared rights this App holds now
(`granted` or `missing`, keyed by the catalog's own names such as
`git.repository`), so it can offer "Approve access" up front. A host updates it
after `requestAppPermissions`; a right the App does not declare, or a host that
does not publish it, leaves the key absent (treat as unknown).

An App may mark a status item `priority: "low"`; the host drops those first when
the window is too narrow for the whole bar.

## Store an App's own data

Declare bounded `storage` keys in the App Release, and the host offers
`app.storage` without a permission prompt. Each key resolves to the calling
member's private override, otherwise the Team default, otherwise
`source: "none"`.

```ts
import { appStorage } from "@fungi.computer/agar/storage";

const storage = root.capabilities.require(appStorage);
const desktop = await storage.watch("desktop");
const initial = desktop.get();
```

`watch` resolves after reading a real snapshot and follows later changes,
including writes in other windows; close it with `desktop.close()`. `read(key)`
returns both layers with their revisions, and `write` and `reset` compare the
layer's revision (`basedOn`). Only the Team owner writes the Team layer.
`AppStorageError.code` is `invalid`, `undeclared_key`, `scope_not_declared`,
`owner_required`, `too_large`, `quota_exceeded`, `conflict` or `unavailable`. On
a conflict, read again and let the member decide; never retry with an invented
revision. `AppStorageError.message` is a sentence you can show the member when
the host sent one, such as how much is saved when a Team without credit has used
its free space.

## Back in the window chrome

A host shows several App windows at once, so an App routes on memory history and
reports Back to the host, which shows it in the window's title bar.
`useHostNavigation` from `./react` does this for a React App. With TanStack
Router:

```ts
const router = useRouter();
const canGoBack = useCanGoBack();
useHostNavigation(app?.window.navigation, {
  canGoBack,
  title: currentPageTitle,
  onBack: () => {
    if (!router.history.canGoBack()) return false;
    router.history.back();
    return true;
  },
});
```

Without React, call `root.window.navigation.publish({ canGoBack, title })` and
`root.window.navigation.onBack(handler)`. The connection also turns the
browser's back keys and mouse button inside the App into App Back, so a stray
press never navigates the workspace page away.

## Desktop Gills

Gills are an App's compact views for the desktop and terminal. Define them with
`defineAppGill` from `@fungi.computer/agar/gills` next to the `defineAppMethod`
they read, and pass them as `gills` to `defineAppBackend`; the build generates
their Release metadata. Each Gill names a declared read method and a page
`limit` from 1 to 200, forwards that limit to the method, and projects its rows
without dropping any. While a mounted App is focused,
`await app.ui.openDesktopSettings()` asks the host to suggest adding one; only
the member's click changes the desktop.

## Errors

Capability operations fail with `AppError`, which carries a typed `code` and an
explicit `retryable` flag. Handle denial, revocation, selection change and
disconnect beside the affected operation, and never turn a failed request into
an empty success. `describeAppError` turns a failure into approved UI copy:

```ts
import { describeAppError } from "@fungi.computer/agar/errors";

const description = describeAppError(cause);
// Render description.title and description.message beside the failed operation.
// Keep the original cause for diagnostics; it is never included in the copy.
```

The result has a `title`, `message`, `retryable` and an optional `action`:
`grant`, `retry`, `reconnect`, `billing` or `setup`. Your App performs the
action; Agar only names it. Only SDK-decoded `AppError` instances select typed
copy. `INSUFFICIENT_CREDIT` offers `billing`, which opens
`app.ui.openTeamBilling()`.

### The billing rail

An App that shows the Team's credit asks for `billing.read` and imports
`billingRead` from `@fungi.computer/agar/billing`. Its one method, `read()`,
returns the credit available and on hold, the plan with its end or renewal date,
and the last 20 transactions, as dollar amounts in plain decimals. It never
returns a card, an email address or a payment provider's identifier. The host
checks the App's grant and the person's own right on every call. Nothing on this
rail pays or changes a plan: `app.ui.openTeamBilling()` opens Fungi's own screen
for that. A host without billing, such as Oyster, does not offer it.

### The pages rails

An App that shows the Team's pages asks for `pages.read`, and for `pages.manage`
to change them. Both come from `@fungi.computer/agar/pages`. `pagesRead` lists
the pages, reads one, lists its versions and says what changed between two of
them. `pagesManage` goes back to an older version, changes who may open a page,
replaces its share link and deletes it. Version numbers start at 1 and never
repeat: going back adds a version. The host checks the App's grant and the
person's own right on every call. A host without Sites, such as Oyster, does not
offer them.

`pagesView` from `@fungi.computer/agar/page-view` shows a page inside the App's
own window. The App names a page and a version and leaves empty room for it; the
host checks the person's right, finds the address and lays the page over that
room. The App never learns the address and cannot talk to the page. There are
two places, `first` and `second`, so two versions can stand side by side. A host
gives this only to an App with `pages.read`, and one without published pages
does not give it at all: check `capabilities.has(pagesView)` and offer the
page's link instead. `ended(pane)` answers with the reason when the host takes a
page away.

## API reference

The generated [API reference](docs/api/README.md) ships in the package. It
covers the App author's surface: the root connection and shared types,
`./react`, `./query`, `./errors`, `./rpc`, `./backend`, `./backend-definition`,
`./backend-declaration`, `./files` and `./storage`, and documents the host side
of the contract: git pushes and git helpers, Media JSON transport, Agent
metadata and Computer outcomes. The capability clients do not yet have generated
reference pages; treat them as unstable.

## Examples

The notes backend example defines a backend, builds its App API and calls a
method without a host. The
[Notes example App](https://github.com/fungi-computer/oyster/tree/main/examples/notes-app)
is a complete App with a UI, backend methods and SQLite.

## Limits and errors

A plain top-level page has no host to connect to; `connectApp` needs a
host-mounted iframe. Capability operations fail with typed `AppError` codes when
the host denies, revokes or lacks the capability. Method schemas validate input
and output on every call. Stored values must be JSON within the declared byte
bound and depth 32.

## Agent commands

An Agent cannot run commands in an App that holds a permission needing a
person's confirmation. A person still can.

## Contribute and license

Run `pnpm --filter @fungi.computer/agar test` for the SDK suites and
`pnpm --filter @fungi.computer/agar build` to compile the package. The package
uses the MIT license in [`LICENSE`](LICENSE).
