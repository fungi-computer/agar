# @fungi.computer/agar

## 0.69.4

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.31.3

## 0.69.3

### Patch Changes

- Changes since 0.69.2:

  - fix: preserve credit refusal recovery across existing cards
  - perf(prints): omit unused contract constructors from backends
  - fix: keep credit refusals truthful and explicitly retryable

- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.10.3
  - @fungi.computer/cairn@0.1.4
  - @fungi.computer/puffball@0.31.2
  - @fungi.computer/sprite@0.2.8

## 0.69.2

### Patch Changes

- Changes since 0.69.1:

  - fix(hub): end ordinary file answer waits on current Integration

- @fungi.computer/approvals@0.10.2
  - @fungi.computer/puffball@0.31.1

## 0.69.1

### Patch Changes

- Changes since 0.69.0:

  - fix(prints): admit picture reads and preserve pending windows
  - fix(prints): end silent picture reads with Retry

## 0.69.0

### Minor Changes

- Changes since 0.68.1:

  - fix(bonsai)!: preserve the qualified local display candidate

## 0.68.1

### Patch Changes

- Changes since 0.68.0:

  - fix(grove): keep automatic conversations on hosted Agents

## 0.68.0

### Minor Changes

- Changes since 0.67.1:

  - fix(discord): let channel managers block people
  - fix(billing): preserve owner intent and readable return history
  - feat(billing): return the latest paid month of a Site pack

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.31.0

## 0.67.1

### Patch Changes

- Changes since 0.67.0:

  - fix(discord): remove the daily answer-count cap
  - fix(discord): keep connection lifecycle changes silent

## 0.67.0

### Minor Changes

- Changes since 0.66.0:

  - fix(agents): accept optional conversation-host metadata
  - fix(hub): answer called Discord messages directly
  - fix(hub): name the Discord bot in every tokenless call
  - feat(hub): open the Discord channel window on the one-shot routes
  - feat(hub): connect many Discord channels on one sealed token

### Patch Changes

- @fungi.computer/approvals@0.10.1
  - @fungi.computer/puffball@0.30.9

## 0.66.0

### Minor Changes

- Changes since 0.65.0:

  - fix: finish hosted channel choices and disclose saved refusals
  - fix(channels): remove daily web-search quota and counter
  - feat(bonsai): allow owner-consented direct Agent pushes
  - fix(hub): discover selected Bonsai Git repositories

## 0.65.0

### Minor Changes

- Changes since 0.64.1:

  - feat(hub): choose a Fungi model per hosted Agent
  - fix(hub): remove canceled Discord cutover notices
  - fix(hub): disclose Discord text calling-rule cutover once
  - fix(hub): complete shared Discord text-channel calling

## 0.64.1

### Patch Changes

- Changes since 0.64.0:

  - fix(hub): preserve file refusal and cancellation causes
  - fix(agents): report linked status and invalid send fields

## 0.64.0

### Minor Changes

- Changes since 0.63.0:

  - fix(channels): keep measured tokens independent of guest probes
  - fix(media): shrink pickup recovery and bound artifact reads
  - fix(media): bound pickup and preserve occupied destinations
  - fix(media): bring completed videos home with Watchdog
  - fix(credits): refresh open cards with the shared balance
  - fix(credits): bind previews to approval authority and clarify costs
  - feat(credits): preview open approval ceilings in the credit bar

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.10.0

## 0.63.0

### Minor Changes

- Changes since 0.62.1:

  - feat(hub): support Discord forum and media posts
  - fix(repository): align guest-room gate declarations and fixtures
  - fix(inkcap): stream saved-file downloads through the browser
  - fix(guest-room): close App policy writes and finalize the door contract
  - feat(channels): publish owner guest room fields and measured view contract
  - feat(nacre): offer and explain the guest-room channel choice

## 0.62.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.30.8

## 0.62.0

### Minor Changes

- Changes since 0.61.2:

  - fix(hub): preserve existing Discord connections in token setup
  - fix(agents): share the sandbox send input contract
  - fix(shiitake): let a member claim unknown work on Resume
  - feat(hub): connect and resume own bots through sealed token custody
  - feat(hub): discover own Discord bots and enforce application custody
  - fix(discord): reserve a daily channel ceiling before paid starts and sends
  - feat(discord): let the owner have a followed channel answer by itself
  - feat(discord): make an approval show the question and always work or say why
  - feat(discord): tell the owner of a draft or a failed reply and list cases
  - feat(discord): let the Team owner approve a followed reply and post it
  - feat(discord): keep following behind a release switch that is off by default
  - fix(discord): take "Answer automatically" out of the first version
  - feat(channels): add owner-only Discord following controls
  - fix(channels): keep the instructions notice out of the first Team page load
  - fix(channels): close the conversation a lowered channel replaces
  - fix(channels): treat every outside writer as a stranger to the owner
  - feat(channels): choose outside access without private prompt context

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.9.0

## 0.61.2

### Patch Changes

- Changes since 0.61.1:

  - fix(prints): close refused reads, never reuse an ended pull, and offer Retry
    on a saved picture
  - fix(link): refuse a letter a linked computer can never accept
  - fix(prints): end reads in time and leave ordinary reads as they were
  - fix(link): tell the sender once when held work is refused
  - fix(prints): let only showing reads take an early saved copy

- Updated dependencies
  - @fungi.computer/puffball@0.30.7

## 0.61.1

### Patch Changes

- Changes since 0.61.0:

  - fix(computer): let fungi computer ssh take a hosted Computer's host alias
  - fix(shed): say only what is true about a file that cannot be saved
  - fix(shed): say when a file cannot be saved, before it is lost
  - fix(agar): keep the RPC transport out of the first page download
  - fix(agar): hold a window only for text no draft owner has stored
  - fix(hub): preserve unconfirmed App work across updates
  - fix(windows): preserve automatic recovery and close ownership
  - fix(desktop): recheck manual page updates behind an input barrier
  - fix(agar): preserve native selection changes across computer requests
  - fix(agar): keep busy windows and unsaved work open silently on polls
  - fix(hub): move open app windows safely across releases

- Updated dependencies
  - @fungi.computer/puffball@0.30.6

## 0.61.0

### Minor Changes

- Changes since 0.60.0:

  - fix(hub): name Team door failures and retry a lost Agent Home read once
  - fix(chat): send a message that carries several pictures
  - feat(chat): attach ordinary files and save them on the Agent's Computer

## 0.60.0

### Minor Changes

- Changes since 0.59.5:

  - fix(hub): bound a Workflow push by length, Team and provider time
  - fix(hub): bound what parallel Workflow pushes hold
  - fix(hub): close the gaps in Workflow pushes to Bonsai
  - feat(hub): let your own workflows push to Bonsai repositories
  - fix(connections): close the security review's gaps before Agents use them
  - feat(hub): let agents only read through a team's connections

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.30.5

## 0.59.5

### Patch Changes

- Changes since 0.59.4:

  - fix(computer): say a removed service's copy may still run, with a closed
    reason
  - fix: satisfy package checks for the fitted header
  - fix: limit every App call by its route and fit the header to the host
  - fix: decide the App call input limit at dispatch and keep the header in
    bounds
  - fix(hub): bound an Agent message while it arrives and name what is too big
  - fix(hub): keep the large body limit for a signed-in member's own call
  - fix(agar): send messages with pictures from an App up to the message limit
  - fix(agar): say a message is too big instead of that the connection was lost
  - fix(agar): carry app calls up to 240 KiB and name the size when refused

- Updated dependencies
  - @fungi.computer/puffball@0.30.4

## 0.59.4

### Patch Changes

- Changes since 0.59.3:

  - fix(hub): wait out the whole move, and say it once

## 0.59.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.30.3

## 0.59.2

### Patch Changes

- Changes since 0.59.1:

  - fix(agar): regenerate the api page the abort fix reordered
  - fix(agar): keep a caller's abort reaching its live stream after gc

## 0.59.1

### Patch Changes

- Changes since 0.59.0:

  - fix(agar): keep the last release's header buttons, and move Bonsai's first
    run
  - fix(caps): keep title bar text and targets full size, and mark the main
    command
  - fix(caps): draw window title bar tabs and commands quiet

## 0.59.0

### Minor Changes

- Changes since 0.58.0:

  - fix(tourtois): follow Agent work only when seen, and keep the open chat
  - fix(approvals): show the exact price on a paid card and hold approve to it
  - fix(grove): keep the top bar on the chat the person opened, and show its
    state
  - feat(tourtois): wear the last opened chat's Agent in the top bar
  - feat(tourtois): move the top bar avatar with the open chat

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.8.2

## 0.58.0

### Minor Changes

- Changes since 0.57.2:

  - fix(billing): keep the released plan field and price every step per tile
  - feat(billing): raise the AI markup to 1.20 and publish actual prices

## 0.57.2

### Patch Changes

- @fungi.computer/approvals@0.8.1
  - @fungi.computer/puffball@0.30.2

## 0.57.1

### Patch Changes

- Changes since 0.57.0:

  - fix(hub): name a visitor leaving and a failed instructions read

- Updated dependencies
  - @fungi.computer/puffball@0.30.1

## 0.57.0

### Minor Changes

- Changes since 0.56.0:

  - fix(approvals): show an app's grouped input on its card, in an order we set
  - fix(approvals): keep the real input on an app's card beside the app's words
  - feat(approvals): let an app say in plain words what its approval card asks
  - fix(hub): keep setup refusals and account ids away from people

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.8.0

## 0.56.0

### Minor Changes

- Changes since 0.55.0:

  - fix(hub): never let an App nobody chose take a job another App asks for
  - fix(hub): give a job one holder that settings and calls agree on
  - feat(apps): ask for the job an App does, not for our App by name

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.30.0

## 0.55.0

### Minor Changes

- Changes since 0.54.2:

  - fix(hub): let only admins decide which code does a job for the Team
  - fix(apps): keep private code out of an App copy
  - feat(hub): open a new Team's first chat with one question
  - feat(shiitake): let a host open a conversation as the Agent

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/gills@0.4.3
  - @fungi.computer/puffball@0.29.1

## 0.54.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/whistle@0.8.0

## 0.54.1

### Patch Changes

- Changes since 0.54.0:

  - fix(nacre): keep older shells opening Apps under the new host
  - fix(nacre): say who every App open is for

## 0.54.0

### Minor Changes

- Changes since 0.53.0:

  - fix(settings): name no wallet and promise no credit to a paid seat
  - feat(settings): link wallets from Billing in a Hub window
  - feat(settings): holder Pro row in Billing

## 0.53.0

### Minor Changes

- Changes since 0.52.0:

  - fix(approvals): satisfy lint, types and API docs for waiting work
  - fix(approvals): keep asking a pending app method until it settles
  - fix(agar): state the disposal law's stub target and refresh source links
  - fix(agar): close RPC handles whose stubs have no has trap
  - feat(grove): open a new team's first conversation with something to make

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.7.3

## 0.52.0

### Minor Changes

- Changes since 0.51.0:

  - fix(hub): name the database when it is what is away
  - fix(agar): keep a terminal's later error an App error
  - fix(agar): never make a host's error of what an App's backend throws
  - fix: word Selling's failed reads for a person
  - fix(agar): give an App the desktop's own error
  - fix(agar): keep a page away from the keyboard while the mouse only rests on
    it
  - fix(apps): name the true cause in three refusals
  - fix(grove): call the phone's way back Chats
  - fix: keep Selling's listings when a next-step read fails
  - fix(apps): say what happened when an App refuses
  - fix(tourtois): say who lacks access when a restored editor is refused
  - fix(grove): show conversations on the phone's way back
  - fix(agar): open a page in the room its App has left by then
  - fix(tourtois): name each file hand-off's real cause and replay it
  - fix(hub): keep the open-a-site cause, and align stop and paused words
  - fix(agents): say why an Agent was not archived
  - fix(tourtois): give each refused window request its own cause
  - fix(billing): name each included credit line and keep the credit rows
    current
  - feat(hub): let paying teams go first when the server is full
  - fix(hub): plain words for failures and styled pages where a person lands
  - fix(billing): name the cause when an earlier Checkout goes unanswered
  - fix(billing): say only what is certain when a payment call fails
  - fix(tourtois): say why the editor's window did not open
  - fix(billing): list every open grant so the Credit rows add up
  - fix(errors): a blocked copy or a dropped stream is not a page bug
  - fix: lead from a forked App to its next step
  - fix(agar): keep a refused method's words into the App's frame
  - fix(billing): keep Billing and paid purchases whole when Stripe fails
  - fix(pages): keep the header on a desktop from before open columns
  - fix(agar): document the refused method code and its decoder
  - feat(settings): show a computer being deleted and why it is stuck
  - fix(tourtois): keep what an App opens in front of a floating window
  - fix: type and doc the shared owners the two hosts now call
  - fix(hub): show the person the words an app method refused with
  - fix(settings): keep a private page's domain where its payer can remove it
  - fix(tourtois): settle lint and declare the proof bundler
  - fix(errors): say why a failure happened and whether it was charged
  - fix(oyster): let a save follow the writer's own unanswered write
  - fix(billing): keep an older Pro plan cancellable and refuse a wrong price
  - feat(holder): the holder perk is Pro
  - fix(agar): carry the starter credit words to computers, apps and chat
  - fix(hub): keep a member's page through approvals, and say when a chat can't
  - fix(billing): say when the starter credit ended
  - fix(agar): show an approval's short notice in the chat again
  - fix(hub): keep a member's page from an agent others write to
  - fix(hub): show admins that an Agent's access ended
  - fix(apps): say what a new person reads in plain words
  - fix: give oyster and the hub one owner where they behaved differently
  - fix(inkcap): store macOS screenshot names as they can be typed
  - fix(inkcap): put focus on Restore, and regenerate the guard's reference
  - fix(hub): stop calling an unsent invitation sent
  - fix(marketplace): keep sending seller ids until the new Bazaar Release is
    live
  - fix(settings): show Restore only to people who may bring an Agent back
  - fix(prints): always show the price; a slow video is not a failed video
  - fix(inkcap): keep unsaved writing across a reload; say why a save can't
    happen
  - fix(bazaar): only people who can install see Install
  - fix(marketplace): keep seller Team ids out of gallery listings
  - fix(computer): keep a shell and its job until the Computer stops
  - fix(readmes): drop internal notes and narrow two claims
  - fix(readmes): commands that work and claims that are true
  - fix(publisher): keep a comparison of long pages from holding up others
  - feat(grove): archive and restore Agents from the web
  - fix(hub): settle the Manage Computers checks and regenerate the docs
  - fix(caps): say what a form field needs in plain words
  - feat(pages): let whoever asked for a page keep it to themselves
  - fix(oyster): let credit decide how much Apps save
  - fix(shed): ask for Manage Computers before changing a Computer's internet
  - feat(apps): let an App create a project beside its other calls
  - fix(agar): let no page win the keyboard by taking it again at once
  - feat(apps): let an App take in pushes beside its other calls
  - fix(hub): keep an app on the selling page while it is still listed
  - feat(apps): fork an app from the desktop and the bazaar
  - fix(agar): drop old release news from the README
  - feat(marketplace): change the version and price of a listed app
  - fix(agar): give the keyboard back wherever a page took it from
  - feat(settings): buy and turn off Site packs in Billing
  - feat(hub): connect a model from the chat and go on with the message
  - fix(agar): keep the keyboard from a page nobody went into
  - fix(pages): give both pages room while someone compares them
  - fix(hub): show pages from before versions and forget ended views
  - feat(settings): add the own-domain panel to Sites
  - feat(agar): show up to two pages inside an App's own window
  - feat(hub): open one version of a page to one member's App window
  - feat(agar): give Apps a typed contract for a Team's pages
  - fix(settings): keep a slow App behind Settings and tidy four pages
  - fix(hub): promise more holder credit only when it is due
  - fix(hub): show holder credit on a Team's own address
  - fix(settings): show image setup only until it is done
  - feat(settings): let every Team invite people from its Team page
  - feat(settings): move Connections into the Settings App
  - feat(billing): say what a day's usage went to
  - feat(oyster): answer Channels, model keys and API keys for the Settings App
  - feat(settings): choose an Agent's model on a host that keeps one per Agent
  - feat(hub): carry the ownership and leaving changes into the settings app
  - feat(settings): show an Oyster's own website chats and Discord applications
  - feat(hub): move model keys into the settings app
  - feat(hub): let an owner keep pro after cancelling it
  - fix(settings): open the unpaid invoice that keeps a team from closing
  - fix(hub): say what holds when a settings window loses an answer
  - feat(settings): say why a site stopped
  - feat(hub): move API keys into the settings app
  - feat(marketplace): take an app off the bazaar and put it back
  - fix(settings): tell what an invitation or an unpaid invoice needs
  - feat(hub): move selling into the settings app
  - feat(oyster): answer the Computers page of the Settings App
  - feat(hub): move default apps into the settings app
  - fix(hub): tell a Settings App only what a finished question declares
  - feat(settings): show Billing in the Settings App
  - feat(hub): move the team, computers and avatar pages into the settings app
  - feat(hub): make Settings an App with its own team.settings capability
  - feat(apps): add installed fork actions to tourtois and bazaar
  - fix(marketplace): keep an open checkout reachable after its app comes off

### Patch Changes

- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.7.2
  - @fungi.computer/cairn@0.1.3
  - @fungi.computer/issues@0.4.3
  - @fungi.computer/puffball@0.29.0
  - @fungi.computer/sigils@0.5.0
  - @fungi.computer/sprite@0.2.7
  - @fungi.computer/whistle@0.7.1

## 0.51.0

### Minor Changes

- Changes since 0.50.0:

  - fix(apps): name the wrong field of an App call, and the way out of a rebuild
  - fix(oyster): tell a package.json's text from a too large one
  - feat(bonsai): show a project's build on merge
  - feat(bonsai): read a project's build on merge from the Hub
  - fix(tourtois): leave Zod's language files out of the backend
  - feat(hub): make a Bonsai project an App of the Team
  - feat(hub): build, check and install what is merged to main
  - feat(oyster): install only the newest main commit after a merge
  - feat(hub): build an App from a linked project's main commit
  - fix(bonsai): wait only for the project being read
  - fix(agar): say in fewer words that a needed App is missing or doubled
  - fix(hub): keep trying a push its App could not take in, and say so
  - fix(bonsai): save files through jobs only, and show the ones refused
  - fix(git): name a Git outage instead of blaming the App host
  - fix(agar): keep the no credit error typed when an App makes an Agent
  - fix(bonsai): save a project file where no background work runs
  - fix(apps): enforce method approval and explain project file limits
  - fix(ui): fence claimed actions and qualify project file opening
  - feat(hub): open project files through approved app calls

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.28.0
  - @fungi.computer/approvals@0.7.1

## 0.50.0

### Minor Changes

- Changes since 0.49.6:

  - fix(approvals): let a newer Grove work on a host from 0.163
  - fix(marketplace): say when payouts wait for us and who can sell
  - fix(marketplace): say an app can't be paid for and alert us
  - fix(bazaar): tell the truth about a payment that is still checked
  - feat(billing): list included credit and let a free Team add credit only
  - fix(marketplace): sell no paid App of a seller its host locked out
  - fix(hub): keep an App's raw answer out of the chat after an approval
  - fix(billing): keep asking until a paid plan or purchase has its credit
  - fix(marketplace): ask stripe about an open checkout before selling an app
    again
  - fix(computer): stop restarting a Computer after 23 hours
  - fix(computer): keep open files and list what only the disk misses
  - fix(approvals): let whoever may give an app its always allow take it back
  - feat(hub): let credit decide how many Computers run
  - fix(hub): count an unusable image against the agent's allowance but not the
    team's credit
  - fix(hub): ask billing whether a team can spend instead of reading a raw
    balance
  - feat(agar): let an app ask to read the team's billing
  - feat(approvals): bind every answer to what the person was shown
  - fix(hub): show truthful Team membership screens
  - fix(agents): keep private guidance with originating work
  - fix(hub): end a shared print with its file and spend invites at sign-up
  - fix(computer): ask before every file an owner's stop would lose
  - fix(computer): never report a failed save as saved
  - fix(computer): name the files a stop or restart would lose
  - fix(oyster): offer a restart without saving only after a refused restart

### Patch Changes

- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.7.0
  - @fungi.computer/puffball@0.27.0
  - @fungi.computer/whistle@0.7.0

## 0.49.6

### Patch Changes

- Changes since 0.49.5:

  - fix(tourtois): keep the last window change when tabs compete or close
  - fix(agents): know who started a chat made with a key, by forking or over ACP
  - fix(prints): bound an unanswered stop and never start an unsent request by
    itself
  - fix(marketplace): offer install, not a second purchase, after paying
  - fix(prints): keep a paid video when prints closes and let retry start after
    a stop

- Updated dependencies
  - @fungi.computer/approvals@0.6.14

## 0.49.5

### Patch Changes

- @fungi.computer/approvals@0.6.13
  - @fungi.computer/puffball@0.26.15

## 0.49.4

### Patch Changes

- Changes since 0.49.3:

  - fix(agents): preserve approval channel labels and origin proofs
  - fix(agar): give Team owners a useful storage remedy
  - fix(shed): read credit from released hosts, open billing through the host
    and read it again
  - fix(apps): preserve storage and capacity refusal recovery
  - fix(agar): take no Inbox row of an unknown kind for a chat
  - fix(shed): put the main key above the quiet rows and follow the hub proof
  - fix(shed): open on the terminal and offer New Computer where there is none
  - fix(agar): keep the Inbox readable when it holds a row of an unknown kind
  - fix(agar): do not name a cause for an issue problem of an unknown kind
  - fix(agar): show a conversation whose state this App does not know
  - fix(agar): keep an Agent with a new look or right, and a recorded answer
  - fix(agar): show an issue of a later host as needing triage
  - fix(grove): say when a Team notice could not be read
  - fix(agent): preserve outside causes in replies and approval receipts
  - fix(agar): read answers of a later host without the fields we do not know
  - fix(agent): retain host provenance across durable work

- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.6.12
  - @fungi.computer/puffball@0.26.14
  - @fungi.computer/sprite@0.2.6

## 0.49.3

### Patch Changes

- Changes since 0.49.2:

  - fix(media): explain missing gateway configuration truthfully

## 0.49.2

### Patch Changes

- Changes since 0.49.1:

  - fix(hub): say why credit is missing on /v1, in Media and in Apps
  - fix(shed): keep shell recovery on its original session
  - fix(agar): carry the saved-copy fact to pages and Agent read tools
  - fix(agar): document withdrawn approval outcomes
  - fix(agar): explain non-executed approval withdrawals
  - fix(agar): retry a read its Computer refused for now
  - fix(hub): say a refill is on its way wherever credit runs short

- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.6.11
  - @fungi.computer/puffball@0.26.13

## 0.49.1

### Patch Changes

- Changes since 0.49.0:

  - fix(agents): name an unavailable home computer
  - fix(oyster): open setup once and explain computer failures
  - fix(agar): say an unknown failure in plain words

- Updated dependencies
  - @fungi.computer/puffball@0.26.12

## 0.49.0

### Minor Changes

- Changes since 0.48.1:

  - fix(darkroom): separate platform causes from App method pins
  - fix(oyster): distinguish read-only actions from missing approval
  - fix(caps): align compact controls and lifecycle feedback
  - fix(agar): reserve app opening origin for host execution
  - perf(agar): keep app opening metadata out of the first view
  - fix(nacre): scope agent opening to its selected app window
  - fix(agar): admit native opening through shared agent authority
  - fix(agents): expose open_app and retain human authority fencing
  - feat(agents): open apps and files through the live browser

### Patch Changes

- @fungi.computer/sigils@0.4.1

## 0.48.1

### Patch Changes

- Changes since 0.48.0:

  - fix(computer): require confirmed restart to discard startup writes

- Updated dependencies
  - @fungi.computer/approvals@0.6.10

## 0.48.0

### Minor Changes

- Changes since 0.47.0:

  - fix(oyster): keep computer choices within the app contract
  - feat(grove): select agents and computers from the footer

### Patch Changes

- Updated dependencies
  - @fungi.computer/whistle@0.6.1

## 0.47.0

### Minor Changes

- Changes since 0.46.9:

  - fix(whistle): guard native agent execution and form schemas
  - feat(whistle): expose mounted forms through agent ui tools
  - fix(prints): move library controls into window chrome

### Patch Changes

- Updated dependencies
  - @fungi.computer/whistle@0.6.0

## 0.46.9

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.26.11

## 0.46.8

### Patch Changes

- Changes since 0.46.7:

  - fix(oyster): expose an in-progress home repair
  - fix(oyster): repair existing starters without a home computer

## 0.46.7

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/puffball@0.26.10

## 0.46.6

### Patch Changes

- Changes since 0.46.5:

  - fix(oyster): upgrade stored authors and scope pending lookup by author kind
  - fix(hub): type every Session author so setup completes for the signed-in
    member

## 0.46.5

### Patch Changes

- Changes since 0.46.4:

  - fix(package-docs): make package quick starts compile

## 0.46.4

### Patch Changes

- Changes since 0.46.3:

  - fix(tourtois): decode child navigation with Agar's shared contract

- @fungi.computer/approvals@0.6.9
  - @fungi.computer/puffball@0.26.8

## 0.46.3

### Patch Changes

- Changes since 0.46.2:

  - fix(tooling): pack each package once for every stranger proof

- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.6.8
  - @fungi.computer/cairn@0.1.2
  - @fungi.computer/gills@0.4.2
  - @fungi.computer/issues@0.4.2
  - @fungi.computer/puffball@0.26.7
  - @fungi.computer/sigils@0.4.1
  - @fungi.computer/sprite@0.2.5
  - @fungi.computer/whistle@0.5.0

## 0.46.2

### Patch Changes

- Changes since 0.46.1:

  - fix(prints): identify AI characters and keep Seedance on the gateway

## 0.46.1

### Patch Changes

- @fungi.computer/approvals@0.6.7
  - @fungi.computer/puffball@0.26.6

## 0.46.0

### Minor Changes

- Changes since 0.45.15:

  - fix(chrome): finish compact header props and proof fixtures
  - fix(chrome): preserve measured overflow within shell budget
  - feat(chrome): publish App views in one window bar

### Patch Changes

- Updated dependencies
  - @fungi.computer/sigils@0.4.0

## 0.45.15

### Patch Changes

- Changes since 0.45.14:

  - fix(prints): retain failed videos and explain reference refusals

- @fungi.computer/approvals@0.6.6
  - @fungi.computer/puffball@0.26.5

## 0.45.14

### Patch Changes

- Changes since 0.45.13:

  - fix(trellis): import refusals through the backend definition
  - fix(apps): refresh stale method selections before retrying

## 0.45.13

### Patch Changes

- Changes since 0.45.12:

  - fix(agar): end a storage watch with the typed refusal when the events port
    throws
  - fix(agar): share app storage validation and lifetime

## 0.45.12

### Patch Changes

- Changes since 0.45.11:

  - fix(agar): keep a host's capability denial quiet

## 0.45.11

### Patch Changes

- Changes since 0.45.10:

  - perf(agar): keep the http failure status table out of page first views
  - fix(darkroom): state each media host failure by a closed reason

- @fungi.computer/approvals@0.6.5
  - @fungi.computer/puffball@0.26.4

## 0.45.10

### Patch Changes

- Changes since 0.45.9:

  - fix(agar): carry host media and bazaar reasons and refs on the wire

## 0.45.9

### Patch Changes

- Changes since 0.45.8:

  - fix(agar): reach the Computer list handle inside the watcher's promise
  - fix(agar): ask a busy Computer for file changes once more later
  - fix(oyster): tell an open Explorer when its Computer's files change

- @fungi.computer/approvals@0.6.4
  - @fungi.computer/puffball@0.26.3

## 0.45.8

### Patch Changes

- Changes since 0.45.7:

  - fix(hub): state a hub app surface failure's reason and ref, never host
    silence

## 0.45.7

### Patch Changes

- Changes since 0.45.6:

  - fix(agar): let a released handle's own refusal win over DISCONNECTED
  - fix(hub): state refused app method calls instead of sealing them as bugs
  - fix(trellis): keep Retry working after permissions are approved
  - fix(agar): word an app failure's real cause on the page

## 0.45.6

### Patch Changes

- Changes since 0.45.5:

  - perf(agar): build failure schemas on first use, not at isolate start
  - fix(agar): say a host bug is ours in plain words, never internal error
  - fix(agar): keep an app crash's ref and restore rpc failures statically
  - fix(agar): name the failure shape describeFailure accepts
  - fix(agar): word an http failure from the body it shows
  - fix(agar): keep host-owned failure reasons out of the app envelope
  - fix(agar): preserve opaque host failure references
  - fix(agar): finish shared failure wire consumers
  - fix(agar): preserve typed failures across owned transports

## 0.45.5

### Patch Changes

- Changes since 0.45.4:

  - fix(hub): refuse oversized Git blobs before reading their bodies

## 0.45.4

### Patch Changes

- @fungi.computer/approvals@0.6.3
  - @fungi.computer/puffball@0.26.2

## 0.45.3

### Patch Changes

- @fungi.computer/approvals@0.6.2
  - @fungi.computer/puffball@0.26.1

## 0.45.2

### Patch Changes

- Changes since 0.45.1:

  - fix(agents): bind descriptor transports to page lifetime and validate agent
    data
  - fix(apps): report a full unfunded shard at delivery
  - fix(agents): share page handles and restore granted oyster actions
  - fix(agar-browser): read a command's availability when its key is pressed
  - fix(packages): list the packed files that drifted from the stranger
    inventories
  - fix(agar): keep a failure notice's title and cause apart
  - fix(hub): keep an attached machine's name from apps
  - fix(agar): split a long failure notice at its colon
  - fix(computer): preserve running guests and process history across upgrades
  - fix(computer): delete, sync and save without losing linked or newer files
  - fix(computer): name why a save was refused
  - fix(tourtois): offer restart when a computer stops responding
  - fix(computer): retry cold launches and preserve restart identity
  - fix(agar): an App copies in its own frame and proves the press behind a save
  - fix(approvals): refuse a denied origin, name the App on its card, regenerate
    Agar docs
  - fix(apps): hold an update that asks for more access until a person accepts
    it
  - fix(computer): delete folders whole and create files without replacing
  - fix(approvals): derive guidance and defer sqlite decoders
  - fix(oyster): explain each preview configuration refusal
  - fix(oyster): serve git changes through shared computer owner
  - fix(shed): explain disabled oyster previews
  - fix(apps): carry default app approval across upgrades
  - fix(oyster): share package staging and preserve setup failures

- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.6.1
  - @fungi.computer/gills@0.4.1
  - @fungi.computer/issues@0.4.1
  - @fungi.computer/puffball@0.26.0

## 0.45.1

### Patch Changes

- Changes since 0.45.0:

  - fix(agar): name the code and command in a refused command sync

## 0.45.0

### Minor Changes

- Changes since 0.44.4:

  - fix(approvals): truthful Full access, audit, human-only methods
  - feat(approvals): per-Agent Full access on Hub and Oyster

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.6.0
  - @fungi.computer/puffball@0.25.3

## 0.44.4

### Patch Changes

- Changes since 0.44.3:

  - fix(apps): serialize unfunded pack decoding and recheck funding
  - fix(apps): close unfunded git refusal checks
  - fix(apps): bound git inflation before unfunded admission
  - fix(apps): defer pack admission and align git boundary proofs
  - fix(apps): own pack refusal in the typed error module
  - fix(apps): refuse thin packs before unfunded git ingress
  - fix(apps): reconcile git quota evidence and report push refusals
  - fix(apps): cap canonical installation git storage
  - fix(apps): cap unfunded App event facts

## 0.44.3

### Patch Changes

- @fungi.computer/approvals@0.5.5
  - @fungi.computer/puffball@0.25.2

## 0.44.2

### Patch Changes

- Changes since 0.44.1:

  - fix(agar): accept an optional app mount signal
  - fix(agar): share app opening validation and lifetime

## 0.44.1

### Patch Changes

- @fungi.computer/approvals@0.5.4
  - @fungi.computer/puffball@0.25.1

## 0.44.0

### Minor Changes

- Changes since 0.43.8:

  - fix(prints): keep presentation converters out of backend artifacts
  - fix(media): release refused assemblies and preserve voice facts
  - feat(prints): assemble character dialogue with retained media

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.25.0
  - @fungi.computer/approvals@0.5.3

## 0.43.8

### Patch Changes

- Changes since 0.43.7:

  - fix(approvals): share app handles across hub and oyster

## 0.43.7

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.24.0

## 0.43.6

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.23.1

## 0.43.5

### Patch Changes

- Changes since 0.43.4:

  - fix(computer): isolate caller replay and explain terminal refusals
  - fix(computer): finish page capability refusals

## 0.43.4

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.5.2

## 0.43.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.5.1

## 0.43.2

### Patch Changes

- Changes since 0.43.1:

  - fix(files): keep originals and preview refusals uncached

## 0.43.1

### Patch Changes

- Changes since 0.43.0:

  - fix(hub): preserve Team App invocation refusals
  - fix(hub): preserve staging failure causes

## 0.43.0

### Minor Changes

- Changes since 0.42.1:

  - feat(agents): require a pinned approval for every App build
  - fix(approvals): migrate records and disclose complete reviewed input

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.5.0
  - @fungi.computer/whistle@0.4.1

## 0.42.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.23.0

## 0.42.0

### Minor Changes

- Changes since 0.41.3:

  - feat(apps): cap unfunded App SQLite storage

## 0.41.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.22.7

## 0.41.2

### Patch Changes

- Changes since 0.41.1:

  - fix(hub): read fresh app delivery receipts after capacity retry
  - fix(hub): explain app capacity by team funding and offer credit
  - fix(hub): name capacity refusals when app delivery cannot start
  - fix(agar): keep failed original reads out of automatic retries
  - fix(agar): fall back when image previews are busy or time out

## 0.41.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.22.6

## 0.41.0

### Minor Changes

- Changes since 0.40.5:

  - fix(media): bound computer image preview resources
  - feat(media): resize private computer image previews

## 0.40.5

### Patch Changes

- Changes since 0.40.4:

  - fix(agar): keep App error restoration out of the Team route's RPC closure
  - fix(trellis): wait out a pending App delivery on first open and state the
    cause once

## 0.40.4

### Patch Changes

- @fungi.computer/approvals@0.4.4
  - @fungi.computer/puffball@0.22.5

## 0.40.3

### Patch Changes

- Changes since 0.40.2:

  - fix(agar): deliver a watch failure to its owner instead of printing it

## 0.40.2

### Patch Changes

- Changes since 0.40.1:

  - fix(hub): say a starting shard is starting, not restoring
  - fix(grove): keep the Team shell in budget and wait for retries by state
  - fix(grove): satisfy the dead-code, docs and suppression checks
  - fix(grove): show why a conversation or list is not loading

## 0.40.1

### Patch Changes

- Changes since 0.40.0:

  - fix(hub): say plainly when every exec slot is in use

## 0.40.0

### Minor Changes

- Changes since 0.39.0:

  - fix(agar): accept Quick chat's empty compose request
  - feat(tourtois): show a failed desktop refresh as a notice and add the
    notices bell
  - fix(hub): confine the early first read to the shell and bound its wait
  - perf(hub): start a shell's declared first read when its lease is prepared

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.22.4

## 0.39.0

### Minor Changes

- Changes since 0.38.4:

  - fix(agar): bound error floods at the desktop door and keep their history
  - fix(agar): never drop an error at the desktop door
  - fix(agar): bound failure notices and rate-limit App notices at the desktop
  - feat(agar): add the notice center and protocol 5 notices

## 0.38.4

### Patch Changes

- Changes since 0.38.3:

  - fix(hub): say a pending Team permission change plainly

## 0.38.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/sprite@0.2.4

## 0.38.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.22.3

## 0.38.1

### Patch Changes

- Changes since 0.38.0:

  - fix(agar): keep a Computer host's stated cause across RPC

## 0.38.0

### Minor Changes

- Changes since 0.37.1:

  - fix(agar): connect at the highest ready offer in a batch
  - fix(agar): move setup completion and a queued computer to protocol 4
  - fix(hub): give hosted apps the team's setup facts
  - fix(hub): keep service stop's 503 and drop the unreachable stop_exhausted
  - fix(hub): answer every Stop 503 with JSON and name a refusal truthfully
  - fix(agar): decode Stop failure causes with a schema
  - feat(agar): word a Computer's typed 503 state and keep the cause it states
  - fix(agar): read a Computer 503 body without a dropped catch
  - fix(prints): offer Retry only where it can help and word an interruption
    neutrally
  - fix(agar): carry the cause a Computer states when it will not answer
  - fix(repository): attach only a closed projection where a failure can carry a
    credential
  - fix(repository): count Effect.try catches and bare mapper calls, keep
    secrets out of causes
  - fix(darkroom): name a video generation that was interrupted or could not be
    stored
  - feat(repository): count errors rebuilt without their cause
  - fix(shed): preserve Computer Stop failure causes
  - feat(bonsai): bring files diff and merge readiness together

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.22.2
  - @fungi.computer/approvals@0.4.3

## 0.37.1

### Patch Changes

- @fungi.computer/approvals@0.4.2
  - @fungi.computer/puffball@0.22.1

## 0.37.0

### Minor Changes

- Changes since 0.36.0:

  - feat(grove): retire the chat widget; Grove is one window

## 0.36.0

### Minor Changes

- Changes since 0.35.0:

  - fix(shed): gate New Computer as its own App permission
  - feat(shed): compact Computer page and add New Computer

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.22.0

## 0.35.0

### Minor Changes

- Changes since 0.34.2:

  - fix(shed): preserve recorded usage and native host facts
  - feat(shed): read Computer facts and usage through both hosts

## 0.34.2

### Patch Changes

- @fungi.computer/approvals@0.4.1
  - @fungi.computer/puffball@0.21.1

## 0.34.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/issues@0.4.0

## 0.34.0

### Minor Changes

- Changes since 0.33.0:

  - fix(bonsai): keep review commands safe and repository tabs contained
  - feat(bonsai): share window chrome with Trellis and move review commands into
    it

## 0.33.0

### Minor Changes

- Changes since 0.32.0:

  - refactor(agar)!: move app browser imports to agar-browser
  - fix(apps): give agent connector results schema headroom
  - fix(tracker): require consent for provisioned issue-index reads
  - perf(agar): separate inbox transport from generic queries
  - perf(hub): import preparation data without the capability entry
  - perf(agar): separate query cache from inbox transport
  - perf(agar): drop unused fetch handle initialization
  - feat(tracker): expose member-admitted issue index reads
  - fix(agar): keep error declarations free of effect schemas
  - perf(agar): separate browser data from rpc admission
  - feat(tracker): record provider-confirmed human pushes
  - feat(oyster): restrict keys to their repositories and changes
  - feat(computer): stop the largest scratch writer under pool pressure
  - fix(setup): complete capability and public contract integration
  - feat(setup): record team hand-off without ending credit
  - feat(hub): send named Computer refusals only to a release dated at the
    cutover

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/issues@0.3.0
  - @fungi.computer/puffball@0.21.0

## 0.32.0

### Minor Changes

- Changes since 0.31.3:

  - fix: show owner-only shell refusal in permission editor
  - fix(apps): guard absent shell authority before mounting
  - feat(apps): require an approved shell role for full access

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/puffball@0.20.0
  - @fungi.computer/whistle@0.4.0

## 0.31.3

### Patch Changes

- Changes since 0.31.2:

  - fix(agar): keep backend contracts runtime-neutral
  - fix(agar): cancel disposed app work without masking live failures

## 0.31.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.19.0

## 0.31.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.18.4

## 0.31.0

### Minor Changes

- Changes since 0.30.3:

  - fix(tourtois): draw the chat's Agent during setup and record visits only
    when seen
  - fix(computers): own the idle-sleep window in agar so Tourtois needs no
    Computer dependency
  - fix(agar): mark contract construction pure so unused schemas drop from App
    backends
  - feat(setup): show a queued first Computer as a place in line, never a
    failure
  - feat(computers): say how many starts are ahead of a queued Computer in
    Tourtois and the Hub card

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/puffball@0.18.3
  - @fungi.computer/whistle@0.3.1

## 0.30.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.18.2

## 0.30.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.18.1

## 0.30.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.18.0

## 0.30.0

### Minor Changes

- Changes since 0.29.4:

  - fix(hub): send identity signals only to readers that ask, and catch up after
    a reconnect
  - feat(hub): push an Agent's name and avatar changes on the Inbox feed

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.17.0

## 0.29.4

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.4.0

## 0.29.3

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.3.0

## 0.29.2

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.16.0

## 0.29.1

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/cairn@0.1.1
  - @fungi.computer/puffball@0.15.2
  - @fungi.computer/sprite@0.2.3
  - @fungi.computer/approvals@0.2.9

## 0.29.0

### Minor Changes

- Changes since 0.28.5:

  - feat(marketplace): let a Team owner manage and cancel a subscription
  - feat(agar): report the schedules Stop all paused, in parallel under one
    budget
  - feat(marketplace): add monthly subscription access

## 0.28.5

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.2.8

## 0.28.4

### Patch Changes

- @fungi.computer/approvals@0.2.7
  - @fungi.computer/puffball@0.15.1

## 0.28.3

### Patch Changes

- Changes since 0.28.2:

  - fix(prints): say a Team's Apps are being restored

## 0.28.2

### Patch Changes

- Changes since 0.28.1:

  - fix(grove): keep a failed draft save from covering send

## 0.28.1

### Patch Changes

- Changes since 0.28.0:

  - fix(agar): keep storage watches and the inbox alive across a reconnect

## 0.28.0

### Minor Changes

- Changes since 0.27.2:

  - fix(oyster): preserve page refusal causes instead of missing support
  - feat(hub): control commands per computer

## 0.27.2

### Patch Changes

- Changes since 0.27.1:

  - fix(agar): distinguish unsupported host features from permission denials
  - fix(prints): enable proof bindings and explain generation refusals

- Updated dependencies
  - @fungi.computer/approvals@0.2.6

## 0.27.1

### Patch Changes

- Changes since 0.27.0:

  - fix(shed): let the port change result carry its failure through the stories
    and tests
  - fix(hub): show sign-in and account failures as toasts that name their cause
  - fix(agar): end a failure message with a period
  - fix(hub): name the cause on the pages the first pass left, and never print a
    schema's issue list
  - fix(agar): one source of failure wording that punctuates once and names a
    dropped request
  - fix(grove): every launch App failure toast names its real cause

## 0.27.0

### Minor Changes

- Changes since 0.26.0:

  - fix(agar): reject invisible label characters and drop the unbacked undo
    claim
  - feat(agar): approval cards read a method's own short label
  - fix(hub): refuse a widget placement that cannot work before asking anyone to
    approve it

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.15.0

## 0.26.0

### Minor Changes

- Changes since 0.25.1:

  - feat(agar): add the agent.extensions capability for attaching hosted
    extensions

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.14.0

## 0.25.1

### Patch Changes

- @fungi.computer/approvals@0.2.5
  - @fungi.computer/puffball@0.13.1

## 0.25.0

### Minor Changes

- Changes since 0.24.0:

  - fix(agar): say which Agents may still be running and why
  - fix(hub): stop four Agents at once and count helpers a key may not stop
  - feat(agar): add the agent.stop capability for stop all

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.13.0

## 0.24.0

### Minor Changes

- Changes since 0.23.2:

  - fix(agar): export the focus window type
  - fix(agar,hub,oyster): keep one pending focus check per mount and require
    page focus
  - fix(hub): keep released computer refusal shapes on the wire
  - fix(apps): send named Computer refusals only to Apps that opt in
  - fix(agar): accept any host window for the frame focus check
  - fix(agar,hub,oyster): do not hold an App's focus call and wire its browser
    proof
  - fix(agar,hub,oyster): raise an App window only for focus the host sees
  - feat(agar): name the connection and field of an unreadable reply
  - fix(apps): name each Computer refusal in plain words
  - fix(agar): keep an App focused while focus is in its child frame
  - feat(agar): say when an App request was cancelled, too large or not offered
  - fix(agar): report an App window gaining focus after a stale blur
  - feat(agar): word a failed App request by the cause its host states

## 0.23.2

### Patch Changes

- Changes since 0.23.1:

  - fix(hub): send a failed start's reason only to readers that decode it
  - fix(hub): keep the reason a start failed on the alarm path

## 0.23.1

### Patch Changes

- Changes since 0.23.0:

  - fix(prints): name media service failures and say what the share prompt
    switch does

## 0.23.0

### Minor Changes

- Changes since 0.22.1:

  - fix(test): keep agar and Oyster source out of foreign type programs
  - feat(agar): claim an absent App storage layer in every host

## 0.22.1

### Patch Changes

- Changes since 0.22.0:

  - fix(agar): stop minting host-set X-Agar identity headers

## 0.22.0

### Minor Changes

- Changes since 0.21.0:

  - fix(apps): keep the Region grammar and host off App backend bundles
  - fix(apps): satisfy lint and type surfaces for the Region profile
  - fix(agents): own the Agent name shape in Agar, where Oyster core can reach
    it
  - feat(shed): observe and listProcesses report processes as RunObservation
  - fix(prints): serve every operation through declared App methods
  - feat(agar): connect an App to its Region through the host page
  - feat(puffball): reserve the onRegion entry on every host
  - feat(agar): let a region backend handle its supervisor events

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.12.0

## 0.21.0

### Minor Changes

- Changes since 0.20.0:

  - feat(gills): declare surface Gills beside row Gills

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/gills@0.4.0
  - @fungi.computer/puffball@0.11.0

## 0.20.0

### Minor Changes

- Changes since 0.19.0:

  - feat(apps): require one host-derived caller scope

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.10.0

## 0.19.0

### Minor Changes

- Changes since 0.18.2:

  - fix(agar): negotiate new Apps down to published protocol-2 hosts
  - fix(agar): serve published protocol-2 Apps without new context fields
  - feat(agar): expose the host-selected Computer name in App context

## 0.18.2

### Patch Changes

- Changes since 0.18.1:

  - fix(oyster): open reusable preview links through owner admission

- Updated dependencies
  - @fungi.computer/approvals@0.2.4
  - @fungi.computer/puffball@0.9.1

## 0.18.1

### Patch Changes

- Changes since 0.18.0:

  - fix(darkroom): export the provider reason type from agar
  - fix(agar): keep the provider reason list private to its schema
  - fix(prints): say why a generation failed and keep the library order stable

## 0.18.0

### Minor Changes

- Changes since 0.17.0:

  - fix(darkroom): make erasure durable, scoped and safe for reused destination
    paths
  - fix(darkroom): regenerate agar docs and template pins for guidance
  - feat(darkroom): carry per-model guidance for workers ai image models

## 0.17.0

### Minor Changes

- Changes since 0.16.0:

  - feat(prints): remove background and upscale from Image info
  - fix(prints): keep source-image operations out of the generator picker
  - feat(darkroom): add background removal and upscale as catalog operations
  - feat(darkroom): expose each model's billing unit in the public model list

## 0.16.0

### Minor Changes

- Changes since 0.15.0:

  - feat(oyster): app callers carry owner, admin or member from the shared role
  - feat(oyster): carry the shared TeamRole through Apps and Oyster

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.9.0

## 0.15.0

### Minor Changes

- Changes since 0.14.0:

  - fix(prints): regenerate Agar docs and raise the Prints backend budget for
    audio
  - feat(agar,prints): carry audio models, voices and MP3 results through the
    Media contract

## 0.14.0

### Minor Changes

- Changes since 0.13.0:

  - fix(darkroom): repair the gate after merging integration
  - feat(darkroom): generate speech and music through ElevenLabs on Unified
    Billing

## 0.13.0

### Minor Changes

- Changes since 0.12.1:

  - fix(hub): fill the agents instructionsUrl in the quote test host; regenerate
    API docs
  - fix(media): split the quote request out of the Hub JSON caller
  - feat(media): price one exact generation through the host
  - fix(darkroom): document the daily meter and regenerate API docs
  - feat(agents): an Agent's instructions are AGENTS.md on its Home Computer
  - feat(prints): add the Library UI
  - feat(prints): add the Library backend and share the Computer tree model
  - feat(oyster): daily media hard stop with a plain spending-limit message
  - feat(prints): add the Library backend and share the Computer tree model

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.8.0

## 0.12.1

### Patch Changes

- Changes since 0.12.0:

  - fix(agar): keep the transient read check internal
  - fix(agar): retry a read that failed in transit

- Updated dependencies
  - @fungi.computer/puffball@0.7.0

## 0.12.0

### Minor Changes

- Changes since 0.11.0:

  - feat(oyster): give each Agent standing owner instructions, set from Grove

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.6.0

## 0.11.0

### Minor Changes

- Changes since 0.10.1:

  - feat(computer): say a command ended because the Computer went to sleep

## 0.10.1

### Patch Changes

- Changes since 0.10.0:

  - fix(darkroom): regenerate API docs and the Prints catalog pin for reference
    fields
  - fix(darkroom): fit GPT Image 2 references at 1024 px as WebP with a body
    bound

## 0.10.0

### Minor Changes

- Changes since 0.9.1:

  - fix(inkcap): keep the window alive on Save As and keep the File menu across
    tabs
  - feat(window): add in-App Forward to the window contract and title bar

## 0.9.1

### Patch Changes

- Changes since 0.9.0:

  - fix(oyster): run trial Computers in a workspace sandbox

## 0.9.0

### Minor Changes

- Changes since 0.8.0:

  - feat(agar): publish which declared rights an App holds, and sharpen error
    copy
  - fix(agar): keep the setup open schema apart from the setup need schema
  - feat(computer): retain process output and serve the last lines
  - feat(agar): first-run setup facts, openSetup, more permission families

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/gills@0.3.0
  - @fungi.computer/sprite@0.2.2
  - @fungi.computer/puffball@0.5.5

## 0.8.0

### Minor Changes

- Changes since 0.7.3:

  - feat(agar): classify a Computer readout refusal with its cause and fix
  - feat(agar): add a setup-required error that names what to set up
  - fix(docs): build each package before its own docs check
  - fix(docs): build agar before its docs check

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/sprite@0.2.1
  - @fungi.computer/stipe@0.1.1
  - @fungi.computer/approvals@0.2.3
  - @fungi.computer/puffball@0.5.4

## 0.7.3

### Patch Changes

- @fungi.computer/approvals@0.2.2
  - @fungi.computer/puffball@0.5.3

## 0.7.2

### Patch Changes

- Changes since 0.7.1:

  - fix(apps): preserve disabled foreground outcomes
  - fix(agar): cancel keyboard commands with their registration

- Updated dependencies
  - @fungi.computer/gills@0.2.2
  - @fungi.computer/puffball@0.5.2
  - @fungi.computer/approvals@0.2.1

## 0.7.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/gills@0.2.1
  - @fungi.computer/puffball@0.5.1

## 0.7.0

### Minor Changes

- Changes since 0.6.1:

  - feat(prints): share one Print with a public, read-only link
  - fix(docs): remove the Oyster public demo from public docs; correct landing
    subscription claims
  - feat(grove): choose the new Agent's Computer in New Agent
  - fix(hub): keep a queued Computer start until it runs or visibly fails
  - perf(agar): read a real-git log page in one git process

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.5.0

## 0.6.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.4.0

## 0.6.0

### Minor Changes

- Changes since 0.5.0:

  - fix(prints): map provider failures to one error toast
  - fix(forage): retain load-on-request App catalogs on current Integration
  - fix(oyster): close window bridge qualification gaps
  - fix(oyster)!: remove owner consent for anonymous App methods
  - fix(oyster): report new Sessions and release cancelled RPC streams
  - feat(prints): add authorized Agent media parity
  - feat(agents): adopt delegated goals on recipient admission
  - fix(darkroom): retain a typed provider credits exhaustion reason
  - fix(prints): merge video recovery and charge-safe failures
  - fix(prints): reconcile Agent media parity with integration

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.3.0

## 0.5.0

### Minor Changes

- Changes since 0.4.0:

  - feat(agar): status buttons carry a status light
  - feat(shiitake): route a child's waiting items to the Agent that sent the
    work
  - fix(delegation): every idle Session reports to whoever sent it work

### Patch Changes

- Updated dependencies
  - @fungi.computer/whistle@0.3.0

## 0.4.0

### Minor Changes

- Changes since 0.3.1:

  - feat(prints): choose video frame roles and audio from the model's documented
    capabilities
  - feat(prints): widescreen presets within a documented maximum
  - feat(prints): reference images per model, GPT Image 2 takes up to 16
  - feat(approval): carry bounded denial feedback and optional rule coverage
  - feat(prints): enforce a documented prompt limit per model
  - fix(mesh): reply after carrier dead letters

### Patch Changes

- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.2.0
  - @fungi.computer/whistle@0.2.0

## 0.3.1

### Patch Changes

- Updated dependencies
  - @fungi.computer/approvals@0.1.0

## 0.3.0

### Minor Changes

- Changes since 0.2.0:

  - feat(stranger): typecheck each public entry in its own environment
  - test(agar): align packed inventory with shipped modules
  - fix(agar): keep Promise error declarations schema-independent
  - test: migrate Workflow capture examples and declare Agar artifact dependency
  - fix(tourtois): wait for pending delivery during preparation
  - refactor(apps): remove public Workflow Git credential issuance
  - fix(apps): stop in-flight App work on disable
  - feat(docs): consolidate package documentation under one site
  - fix(trellis): offer header variant A with status beads and icon Run
  - test(agar): prove missing hosts and forbidden ancestors in Chromium
  - fix(agar): discover the parent host without a referrer
  - fix(stranger): unblock B4 machine-link package closure
  - feat(agar): expose member-bound approval capability
  - fix(media): expose diagnostic grammar to API document consumers
  - fix(media): preserve safe provider diagnostics through replay
  - docs(agar): refresh current public API contracts
  - fix(hub): preserve caller identity through request withdrawal
  - fix(agent-message): one author shape, agent wording for a failed Agent
    message
  - feat(session): show another Agent's message as a compact block
  - feat(oyster): public release 0.2.0

### Patch Changes

- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/approvals@0.0.2
  - @fungi.computer/cairn@0.1.0
  - @fungi.computer/gills@0.2.0
  - @fungi.computer/puffball@0.2.0
  - @fungi.computer/sprite@0.2.0
  - @fungi.computer/stipe@0.1.0
  - @fungi.computer/whistle@0.1.0

## 0.2.0

### Minor Changes

- Changes since 0.1.0:

  - fix(agar): keep the result-row decoder out of Apps that do not present
  - feat(agents): make the avatar a property of the Agent, not the conversation
  - fix(caps): keep header status as beads on a phone and space it from commands
  - test(bonsai): cheaper real-git tests and a real-git vitest project
  - perf(agar): build schemas on first use, not at import
  - feat(agar): carry crumbs, header commands and status in the navigation
    contract
  - feat(agar): let App methods declare how a finished call reads
  - feat(oyster): public release 0.1.0

### Patch Changes

- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/gills@0.1.0
  - @fungi.computer/puffball@0.1.0
  - @fungi.computer/sprite@0.1.0
  - @fungi.computer/whistle@0.0.2

## 0.1.0

### Minor Changes

- Changes since 0.0.1:

  - feat(trellis): rename the Workflows App to Trellis
  - fix(oyster): clear the post-move fallow findings
  - docs(agar): clarify storage absence preconditions

### Patch Changes

- Updated dependencies
  - @fungi.computer/puffball@0.0.2

## 0.0.1

### Patch Changes

- Inaugural public release of @fungi.computer/agar.
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @fungi.computer/cairn@0.0.1
  - @fungi.computer/gills@0.0.1
  - @fungi.computer/puffball@0.0.1
  - @fungi.computer/stipe@0.0.1
  - @fungi.computer/whistle@0.0.1
