# TurboWarp Plus Editor Git

English | [日本語](README.ja.md)

## Connecting to pair work

`GitHost.collaboration` connects to the separate pair-programming package for checking, recording and sending. Existing behavior is kept when there is no connection. An explicitly chosen representative is used as the author and committer of that commit through `explicitAuthor`; the repository-wide or user-wide Git configuration is not rewritten. The queue of saved commits keeps the confirmed identity and the collaboration interval, and does not re-read them from the current representative when it runs again. The ancestry of what is being sent is read from the local Git, and the history menu opens the related work interval. [Editor #883](https://github.com/kubohiroya/turbowarp-plus-editor/issues/883)

## Select changes for a commit

In **Commit**, use the checkbox at the left of each changed item. Selected items show **Include in commit** and update the selected file count. Enter a message and press **Run commit** to record only the selected files.

Selection is by file: code and settings stored in the same `project.source.json` stay synchronized. An item spanning several files shows a mixed state when only some are selected. Selecting checkboxes does not itself change the Git index.

Local Git adds a panel to the TurboWarp Plus Editor. Select the repository root once; its root is the sb3-toolchain v1 project folder. Project editing and saving are supplied by the Editor's project-folder integration.

The panel opens from a branch button in the Editor's menu bar. `mountGitPanel({vm, document, host})` mounts the panel and returns `{open(locale), refresh(), selectRepository(root, project), clearRepository(), getCommitRepository(), dispose()}`; `renderBranchButton(createElement, {vm, locale})` renders the button for the panel mounted for `vm`, and renders nothing while there is none (such as when the host does not offer local Git). It renders nothing until a repository is bound, since Git is set up in the history view below; after that the button shows a branch icon, the current branch and ▾. A detached HEAD shows its short commit ID, and a branch without records yet says so. Its menu (`role="menu"`; arrow keys, Home and End, Enter, Escape back to the button) lists the local branches with the current one checked, then **Create and switch to …** for `origin` branches without a local one, **New Branch…** (a small form that creates a branch at HEAD, switching to it by default) and **Open Local Git**. The button and the panel share one repository and the same operations, so switching from the menu asks and refuses exactly as the panel's own buttons do. The result shows in a snackbar at the bottom of the window instead of opening the panel: **Switched branches.** with **Reload Project** when a project folder is selected in the panel, **Created the branch.**, or the panel's reason for a refusal (as an alert) with **Open Local Git**. A declined confirmation shows nothing. The snackbar hides after six seconds unless it is hovered or focused, Escape or its close button dismisses it, a new one replaces the old, and focus is not moved into it (Tab reaches its buttons). Without `localWrite` the menu lists the branches only. The button follows branch changes made in the panel or by other tools: while the panel is out of view, the panel's checks below read only HEAD and the branch refs. `BranchButton` is the button on its own, for hosts that keep the state themselves; before a repository is chosen it reads **Git** and offers **Choose Repository…**.

One repository holds one project, at its root: `project.source.json` and `sb3-source.json` are at the top of the repository, and `Repository.defaultProject` returns `''` when they are there and `null` otherwise. **Breaking:** a `project/` folder is no longer used; a repository that keeps its project in `project/` has no default project until its files move to the root. A host that opens folders through its own File menu passes `openFolder(locale)` (its **Open Folder…** command) and, when it keeps folders in the browser's origin private file system (OPFS), `openBrowserFolder(locale)` (its **Open Folder Saved in This Browser…** command). With `openFolder` the panel no longer chooses a repository itself: when the folder the host opened has `.git`, the host binds the panel to it by calling `selectRepository(root, project)` of the mount result, and when it has none, the host calls `clearRepository()`, which unbinds the repository, hides the branch button and disconnects the GitHub session as a change of repository does. Such a host needs neither the folder picker nor `chooseRoot`. `deviceFolders: false` tells the panel that `openFolder` cannot pick folders on the device (Safari, Firefox); the setup then shows **Open Folder…** as unavailable, with the reason, beside **Open Folder Saved in This Browser…**.

For hosts without folder commands (other hosts and tests), the panel falls back to **Choose Repository…**, which calls the browser's folder picker. A host can pass `chooseRoot()` to choose the repository folder itself instead, such as a folder kept in the browser's origin private file system (OPFS) where the browser has no folder picker, as in Safari and Firefox; it returns the folder, or `null` when the choice is cancelled. `mountGitPanel` returns `null` when there is neither the folder picker, `chooseRoot` nor `openFolder`. The panel reads, stages and commits in an OPFS folder the same way as in a picked folder.

For a side panel of the host, `renderHistoryView(createElement, {vm, locale})` draws the history graph of the same repository. It reads the history again whenever the branches move, offers the graph's branch actions when the host allows writes and tells their results in the same snackbar; it renders nothing while no panel is mounted for `vm`. Before a repository is bound it is the one place where Git is set up: **Set up Git** lists **Connection Mode…** (the default GitHub connection mode, when the host offers a GitHub connection), then **Open Folder…** and, with `openBrowserFolder`, **Open Folder Saved in This Browser…**, explained as "Open the folder of a project kept in Git.". When the host has an open project folder (`projectDirectory()` returns one) that is not bound to a repository, it says **The open folder is not a Git repository.** above the steps. A host without `openFolder` gets **Choose Repository…** in place of the folder commands. Once a repository is bound, **Connect to GitHub…** above the graph opens the repository's GitHub connection, as the panel's own button does. `GitFileMenu` offers **Releases…** only; folders are opened from the host's own File menu. `followChangeMarks(vm, directory, listener)` calls `listener` with the Git status of the files under `directory` (`added`, `modified`, `deleted` or `untracked`, by path relative to `directory`) as the panel last read them, for a folder explorer, and returns the function that stops it. `changeMarks(changes, folder)` is the mapping on its own.

The panel separates staged, unstaged, and untracked changes. It shows the current branch, HEAD, local branches, and the history. Select a file to inspect its text diff or binary size. When the host supplies a block renderer, project data (`project.source.json`) is compared as blocks by stage, sprite and code, and **Text** switches to the line diff. Costume and backdrop comparisons read assets from the compared versions: HEAD and the index for staged changes, the index and the working tree for unstaged changes, the working tree for untracked files, and the first parent and the commit for history. The assets folder is the `assetsDirectory` of that version's `sb3-source.json` (`assets` by default). Pull request reviews read assets from raw.githubusercontent.com at the merge base and head, without using the GitHub API rate limit. A review's **Reviewed** marks are kept in browser storage per repository and pull request, together with each script's content: they survive closing the panel and reloading the Editor, and only the marks of scripts whose content changed are cleared when the pull request head moves. They are never written to project files or Git. Select a commit to compare its files with its first parent. The selected project limits the file list and diffs to that folder.

While the panel is open, it checks the repository every two seconds, when the window regains focus, and on `FileSystemObserver` notifications where available. It compares the sizes and modification times of HEAD, the index, `packed-refs`, `config`, the current branch ref, and the files in the selected project folder (the whole work tree when no project is selected, up to 5,000 files). When something changed and no diff or commit is open, the panel reads the repository again. While a diff, a commit or a pull request review is open, it keeps the view and asks you to **Refresh** instead. Checks wait while Git holds a lock on its metadata. **Reload Project** opens the selected project again using the Editor's unsaved-edit confirmation. Git inspection uses a read-only adapter and isomorphic-git with index refresh disabled. If the repository changes during a read, refresh after the other operation completes.

When the host passes `localWrite`, the panel can also add files to the next record (stage), remove them from it (unstage) and record the staged changes (commit) on the current branch. Like pull, these operations collect Git's writes first and apply them only after the files they replace are checked again; a failure part way puts back what was applied. They write only `.git/index`, objects and the current branch ref; the work tree and `.git/config` are never written. Commits use the repository's `user.name` and `user.email`; `localWrite.author()` fills in only what the config lacks, and is never written to it. Staging waits until the Editor's edits are saved. The browser cannot see executable bits or symbolic links, so files that Git records with another mode than `100644` cannot be staged here. Operations stop while another tool holds `index.lock` or is in the middle of a merge, cherry-pick, revert or rebase. With `localWrite`, the side list also shows the local branches with **Switch**, a form to create a branch at HEAD (optionally switching to it), and **Create and Switch** for branches fetched from `origin` that have no local branch yet. Switching rewrites HEAD, the index and the work tree through the same checked path, so it needs a stopped project, no unsaved edits and no changes in the work tree, and refuses branches whose files are not regular `100644` files. A branch made from `origin/<name>` gets no tracking settings, since `.git/config` is never written; fetch, pull and push then use the remote branch of the same name. When the open project folder is not on the target branch, the panel asks first. After switching, **Reload Project** opens the branch's files. Without `localWrite`, the panel only reads.

The history is a graph of the commits reachable from the local branches, `origin/*` and a detached HEAD (not from tags), newest committer time first with every child above its parents, 50 at a time with **Show more**. Lanes are laid out in the panel after [DoltHub's commit graph](https://www.dolthub.com/blog/2024-08-07-drawing-a-commit-graph/) and drawn in SVG; each commit is a button showing its branches (`main`, `origin/main`, the current one marked), author and date. Tab enters the list, ArrowUp and ArrowDown (Home, End) move between commits, Enter or Space selects one to compare it with its first parent. Each commit's **⋯** button (or the context menu key, or Shift+F10) opens its actions: **Copy commit ID**, and with `localWrite` **Create branch here…** (a name, optionally switching to it), **Switch to** a local branch at that commit, and **Create and switch to** an `origin/<name>` there without a local branch. They take the same checked path, guards and confirmations as the branch list. `Repository.history({limit, after})` reads the pages and `HistoryGraph` draws them, for hosts that show the history elsewhere; `layoutHistory` is the layout alone.

While a project folder is open, on supporting hosts a commit's **Open this version** lets you check the project as it was at that point, with its images, sounds and bundled extensions, in a separate player. On hosts that enable **Restore this version…**, you can review the project files that will be added, changed or deleted, and create a restore commit on the current branch. Save and commit your edits, and resolve any staged changes and conflicts with the restore target, before running it. It covers the sb3-toolchain v1 project data and settings tracked by Git, plus `assets/` and `extensions/`. After restoring, open the result with **Reload Project**.

Before writing the restored files and before finalizing the commit, the branch, HEAD, the staged changes and the target project's files are checked again. If an external tool changes the branch or the project during the restore, the commit is not finalized and the restore diff already applied is rolled back. Changes made by external tools are never overwritten. To switch the feature off, set the host's `restoreProjectVersions` to `false`; in the Editor, start with `twPlusGitRestoreVersion=0`. Restore commits that were already created stay in the history.

A Chromium-based browser with File System Access support is required. The first version supports ordinary `.git` directories and content changes. Linked worktrees, submodules, and symbolic links are outside this scope. The browser cannot detect working-tree executable-bit changes. Recorded index and tree modes remain visible. Binary assets show sizes, and text diff generation is bounded.

Use Node.js 26, run `npm ci`, then `npm test`. Vite builds the library and stylesheet, and TypeScript emits declarations. `npm pack` prepares the artifact used by the Editor build. `npm run test:browser` runs the branch button's menu and keyboard (also beside the panel on a real repository), the history graph's keyboard and actions, and the comparison dialog's block drawing and the remote repository dialog (against the local Smart HTTP fixture), in Chromium on the minimal editor runtime (`@kubohiroya/turbowarp-plus-editor-test-runtime`), with the Editor's pinned VM and Scratch Blocks and without building the Editor. The Editor enables the panel by default. Start it with `twPlusLocalGit=0` in its URL to disable the integration; the branch button is then not shown.

The panel structure and local Git approach were informed by [duff](https://github.com/chigichan24/duff). The implementation uses [isomorphic-git](https://github.com/isomorphic-git/isomorphic-git) and [react-diff-view](https://github.com/otakustay/react-diff-view). Bundled licenses are listed in the build's third-party notices.

## Smart HTTP adapter

`test/smart-http-fixture.js` runs `git-http-backend` on the IPv4 loopback for tests. It uses only Node.js built-in modules and ships in the package so browser tests of a host use the fixture of the same version.

Import `createGitSmartHttp` from `@kubohiroya/turbowarp-plus-editor-git/smart-http`. Pass the selected GitHub HTTPS remote from Git config, a trusted connection (`mode` and `proxyOrigin`), and a function that returns the current proxy session or `null`. A `GitAuthProvider` from the auth package satisfies this contract. The Git package takes these types from the auth package, which is an optional peer: only TypeScript users need it installed, and the read-only panel and the adapter run without it.

```ts
const transport = createGitSmartHttp({
    remote: configuredRemoteUrl,
    connection: provider.connection,
    getSession: () => provider.getSession()
});
await git.fetch({fs, dir, remote: remoteName, ...transport});
```

Pass the same transport options to `git.fastForward` for fast-forward-only pulls and to `git.push` with `force: false` for explicit pushes. Keep the existing worktree safety checks in the caller. The adapter writes no Git configuration and sends only proxy credentials to the fixed proxy. It maps Git discovery and RPC requests to `/v1/git/<owner>/<repo>.git/`. Requests have a 32 MiB cap, which the caller can lower, and successful responses stream back to isomorphic-git. A `PUSH_OUTCOME_UNKNOWN` error means the remote ref must be checked before another push.

Each receive-pack POST carries a new UUID v4 in `Git-Push-Id`. A browser replay carries the same ID. The proxy's `409 PUSH_DUPLICATE` is exposed as `PUSH_OUTCOME_UNKNOWN` so the caller can reconcile the remote ref with a fetch.

`npm test` runs the local Git tests and a headless Smart HTTP fixture on IPv4 loopback using `git-http-backend`. The fixture uses disposable repositories and test credentials. [Proxy, authentication and CORS contract](https://github.com/kubohiroya/turbowarp-plus-editor/issues/315).

When the Editor host supplies connection settings, the Local Git panel offers fetch, fast-forward pull and push for the current branch and its existing GitHub HTTPS `origin`. Authorize push when connecting to enable the explicit push action. Fetch updates Git metadata. Pull requires a stopped project, a clean worktree, and regular non-executable files. Pull stages the changes, rechecks the local state, and then applies them. Reopen the project from the panel after a successful pull.

### First push of a project

`./initial-commit` provides `prepareInitialRepository` and `pushInitialRepository`. The former creates the project and document files and the first commit on `main` in an empty folder you selected, and records `origin`, the tracking branch and the specified Git author in the local configuration. To allow resuming, the host keeps the folder handle, the operation's UUID, the confirmed GitHub repository ID and URL, the first commit's files, author and time, and the returned commit ID.

The push uses a write session bound to the same GitHub repository ID. It checks the local commit and the remote refs, and in an empty repository pushes with Git's condition that the ref must not exist yet. If the remote already holds the recorded commit, resuming does not send the pack again and only sets up the local tracking ref. The in-progress state and the completion are recorded inside `.git/`. Resuming from the middle uses the same inputs. If the file contents changed or no matching record exists, check the contents of the folder, and select an empty folder for a new operation.

### Pull requests over the connection

While the connection is connected, the pull request review reads a pull request's contents over the same Git Smart HTTP route instead of the GitHub API, so private repositories work and the API rate limit is not used for contents. `repository.fetchPullRequest(number, getSession, guard, signal)` fetches GitHub's `refs/pull/<number>/head`, which the base repository also exposes for pull requests from forks, together with every branch (two requests: one advertisement and one pack). The branches update `refs/remotes/origin/*` as fetch does. `repository.readPullRequest(head, {sha, branch})` then compares the head with its merge base against the base, from local Git objects: the changed paths (with exact renames paired), each `project.source.json` as a block diff, and thumbnails from the same commits. The proxy routes and the GitHub App permissions are unchanged.

The fetched head is kept at `refs/pull/origin/<number>/head`, replaced on each fetch of that pull request (heads can be force-pushed). Outside `refs/heads`, `refs/remotes` and `refs/tags`, Git CLI shows it in `git for-each-ref refs/pull` and `git log --all` but not in `git branch -a` or `git tag`; `git fetch --prune` does not remove it, unlike a ref under `refs/remotes/origin/`, which would also read as a branch on GitHub; and `git gc` keeps its objects, which a fetch without a ref would leave unreachable. Remove the refs with `git update-ref -d refs/pull/origin/<number>/head` when they are no longer needed. The fetch writes only objects and refs through the same staging and lock (`tw-plus-git-mutation`) as fetch and pull, never the work tree, the index, HEAD or `.git/config`.

Select a pull request directly from the list. Each row shows an icon, a colored number and a status label. The public API supplies the list, title, description and base for public repositories. If the public list is unavailable and a GitHub connection is active, the panel tries the connection proxy. If neither API is available, the panel lists the PR numbers advertised over Git. It compares with the recorded base commit or branch when available. Otherwise it starts with the default branch and lets you choose another base. A pull request already merged into the chosen branch shows no changes unless the API supplied its base commit.

#### Running a pull request locally

With `localWrite`, a pull request read over the connection offers **Open here as pr/&lt;number&gt;**. It creates the local branch `pr/<number>` at the fetched head (`pullRequestBranch(number)`; `refs/pull/origin/<number>/head` stays as it is), switches to it through the same checked path as the branch list, and opens the selected project folder again from it, so the pull request's version can be run in the Editor. It is refused, and nothing is written, while the project runs, while the Editor has unsaved edits, or while the work tree has changes (staged, unstaged or untracked). It asks first when the open project folder is not in the pull request. If `pr/<number>` already exists at the same commit, the panel switches to it; if it points at another commit (you recorded on it, or the pull request moved), the panel refuses and leaves the branch unchanged. Switch to it from **Record locally**, or rename or delete it with Git (`git branch -m pr/<number> <name>`, `git branch -D pr/<number>`), and open the pull request again. The button is not shown for pull requests read from the public API, which brings no Git objects, nor without `localWrite`.

#### Sending a review

When the connection was made with **Allow sending reviews** (the auth package's optional `review` grant, separate from push), a pull request read over the connection offers a comment field under each code change and a **Send a review** box: an overall comment and **Comment**, **Approve** or **Request changes**. The host's `connection` passes `reviewGranted()`. The review goes through the proxy's GitHub API routes (`/v1/github/<owner>/<repo>/`, `createGitHubReviewApi`), which keep the GitHub token and node IDs; the client sends the Bearer of the proxy session, a `Review-Submit-Id`, the pull request number, the fetched head and the words. With the GraphQL routes, one review is sent in steps one at a time: a pending review on the fetched head, one file-level thread on the `project.source.json` per code comment (up to 50), then the submission. Comments on files outside the pull request's changes, beyond 50, or on a file GitHub refused go in the review body under their file and script; the box shows how many go where before sending. When the proxy answers `404 GITHUB_API_UNAVAILABLE` for the GraphQL routes, the whole review goes in the body of one REST review instead; when neither route is available, sending is not offered.

A failure before the submission discards the pending review, so nothing is published. If that fails, the box says a pending review remains on GitHub and offers to discard it. A refused submission keeps the pending review with its threads, to change and send again or discard. When the outcome is unknown (a lost answer, a duplicate, `502`/`504`), nothing is sent again on its own: **Check Whether It Was Sent** reads the proxy's record. A rate limit shows its wait and disables the buttons for it. The draft (words, result, and an in-progress submission ID) is kept in browser storage under `turbowarp-plus-git:review-draft:<owner/repo#number>` until GitHub has the review, through failures and reloads; it never holds tokens, the proxy address or GitHub IDs. `sendReview`, `checkReview`, `discardReview`, `planReview` and the draft functions are exported from `./project-source-diff` apart from React.

The branch you were on stays as it was. To go back, switch to it under **Record locally** (the panel names it after opening). `pr/<number>` is an ordinary local branch without tracking settings: the panel does not delete it, and pull and push treat it like any other branch, so do not push it unless you mean to. Delete it with `git branch -D pr/<number>` when it is no longer needed.

## Block diffs of project sources

Pass the before and after `project.source.json` strings to `createProjectSourceDiff` from `@kubohiroya/turbowarp-plus-editor-git/project-source-diff`. The return value can be saved as `project.diff`. The generated unified diff contains the full context of every line, so a view can restore both versions from the `.diff` alone. When you use an existing compact Git diff, also pass the matching "before" JSON as `beforeSource`.

```tsx
import {
    createProjectSourceDiff,
    createScratchBlocksDiffRenderer,
    ProjectSourceBlockDiff
} from '@kubohiroya/turbowarp-plus-editor-git/project-source-diff';
import '@kubohiroya/turbowarp-plus-editor-git/style.css';

// These adapters use the host's existing Scratch Blocks and Scratch VM.
const renderBlock = createScratchBlocksDiffRenderer({
    getBlockly,
    deserializeBlocks,
    createBlockContainer: () => new VMBlocks()
});

const patch = createProjectSourceDiff(await beforeFile.text(), await afterFile.text());
// Save a .diff by writing patch to a file or creating a Blob from it.
const diffFile = new Blob([patch], {type: 'text/x-diff'});

<ProjectSourceBlockDiff patch={patch} renderBlock={renderBlock} locale="en" />;
```

`getBlockly` is the loaded Scratch Blocks; `deserializeBlocks` and `VMBlocks` come from the host's Scratch VM. The VM block container and workspace used for display are created anew for each diff. Extension blocks the host has no definition for, and mutations that cannot be previewed, are shown as unable to render.

Blocks are matched by the stage or sprite name and the block ID. The changed blocks and their inputs are laid out read-only, with annotations such as added, removed and changed input values. Choosing "Highlight in the original code" lets you see the target within the connected code. An orange frame marks a changed input or field. When something other than code changed, such as images or sounds, that is shown too. To roll back, remove the call to this component.

### Matching blocks in the editing view

Pass `createScratchBlocksDiffLocator(resolveWorkspace)` as `locateBlock` and each version's preview offers "Highlight in the editor". `resolveWorkspace` returns the workspace for the given `version`, the target stage or sprite and the block ID. The host matches the project and the version, switches the target if needed and waits until the block is shown. It returns `null` when no matching editing view exists. A deleted block can be inspected by expanding the code as it was before.

The locator moves the matching block to the center and highlights the same inputs and fields as the diff view. The highlight is cleared when another diff is selected, the diff file is switched or the view is closed.

### Display frames

Each before and after frame is a read-only workspace. It draws blocks at the same scale as the Editor's code area and fits the frame's height to the blocks (160 to 420 px; drag the bottom-right corner of the frame to make it taller). Move it by dragging and with the scrollbars, and zoom with the zoom buttons and Ctrl+wheel (a trackpad pinch). The wheel alone scrolls the whole review. Frames of the same comparison share their zoom, height and scroll position, and **Move before and after together** detaches them. Changed areas are shown as yellow vertical and horizontal bands in the background; hovering at the same horizontal position or height makes the matching band darker. The vertical and horizontal scrollbars carry yellow marks showing where the changes are overall.

`attachNavigation(workspace, blockly, watermark)` of `createScratchBlocksDiffRenderer` accepts a function that attaches the same controls as the host's code area. TurboWarp Plus Editor places a minimap and zoom buttons at the bottom right. Without `attachNavigation`, Scratch Blocks' own zoom buttons are used. A custom renderer that returns `{dispose, view}` can take part in the synchronization done by `createPreviewSync`.

## Reviewing by pull request

`ProjectSourceReview` of the same entry is a view for reviewing a change set that contains several project files at once. Pass the purpose and review points the pull request author wrote as `title`, `description` and `verification`. Pass `files` as `{path, patch, beforeSource?, loadAsset?}` for project files and `{path, status, summary?}` for related files. `renderBlock`, which draws the blocks, is shared with the single diff view.

```tsx
<ProjectSourceReview
    title="Align the game start signal"
    description="Make the player start moving when it receives the signal from the stage."
    verification={['The signal is sent exactly once at the start', 'The player waits until it receives the signal']}
    files={[
        {path: 'game/project.source.json', patch},
        {path: 'game/assets/start.svg', status: 'updated', summary: 'Updated the start screen guide'}
    ]}
    renderBlock={renderBlock}
    locale="en"
/>
```

Project files are organized by stage and sprite, and only the code that changed becomes a comparison item. A connected group of blocks is called "code", as the Editor's tab is, and the heading reads "Code changes · N places". Each item is named after its hat block. Code that was split or merged is also grouped into one item, using the block IDs shared by both versions. Expanding an item shows the code before and after as blocks, with the edited places framed. Changes to variables, costumes and so on are shown separately. Summaries of related files show the information the host passed.

`loadAsset` has the form `({version, md5ext, signal}) => Promise<Blob | null>` and reads an asset from the project folder of `version` (`before` or `after`). It is used wherever assets such as costumes and backdrops are shown. The project files returned by `createGitHubPullRequests` get a `loadAsset` that reads the assets before (merge base) and after (head) the change from raw.githubusercontent.com. This does not use the GitHub API rate limit, and is limited to 10 MiB per file.

Pass `rememberAs` (such as `owner/repo#42`) and the Reviewed marks are kept in browser storage together with each code's content. They survive closing the panel and reloading the Editor, and when the pull request head moves only the marks of code whose content changed are cleared. Nothing is written to project files or Git. Without `rememberAs`, the state lasts only for the review being shown. The Local Git panel's pull request list passes the repository name and pull request number. Fetching the pull request body and file diffs is up to the caller. Pass `commentAs` (such as `owner/repo#42`) and each code gets a comment field that goes into the review draft.

### Comparing two versions directly

`ProjectSourceComparison` shows the same comparison for a single project file. Pass the before and after `project.source.json` strings as `before` and `after`. A side where the file does not exist is `null`, and all code is shown as added or removed. The Local Git panel uses this view for work tree and history diffs.

```tsx
<ProjectSourceComparison before={beforeText} after={afterText} renderBlock={renderBlock} locale="en"
    fallback={<pre>{patch}</pre>}/>
```

When either version cannot be read as a project, the reason is shown together with `fallback`. Without `fallback`, only the error is shown.

### Comparing before choosing

`openProjectComparison(document, options)` lays several titled comparisons of `project.source.json` texts in one modal and asks the user to choose an action. Each of `sections` takes the same `before` and `after` as `ProjectSourceComparison`. The promise resolves with the chosen action's `id`, or with `null` when the dialog is closed or Escape is pressed. The first action receives focus, so list the one that loses the least first. The project folder uses it to show "Your unsaved edits" next to "Changes in the folder" before replacing unsaved edits.

```ts
const choice = await openProjectComparison(document, {
    title: 'External changes and your unsaved edits',
    sections: [{title: 'Your unsaved edits', before: base, after: edited}, {title: 'Changes in the folder', before: base, after: disk}],
    actions: [{id: 'keep', label: 'Keep My Edits'}, {id: 'discard', label: 'Discard Edits and Load from Folder'}],
    renderBlock
});
```

## Sending commits as a pull request

Register the repository ID the user confirmed, the target branch, the commit OIDs, and the contents of the pull request and the issue with `createPullRequestQueue` from `/pull-request-queue`. The fixed commits are pushed with `pushPublicationCommit` to a `tw-plus/pr-…` branch dedicated to the job. Later local edits and commits are treated as separate changes.

The queue records progress before it processes anything, and when the response to creating an issue or pull request is lost, it matches the job identifier in the body and the pull request's head. `advance` moves one step; `watch` waits for CI or an asynchronous merge. When there are no checks, it waits for explicit confirmation. Only after confirming on GitHub that the pull request was merged does it close the selected issues.

`/github-publication-host` is for hosts that hold the GitHub access token. For each operation the user approves, it hands out a short-lived token for the matched repository ID with the permissions needed. Just before merging, the host matches the head, the base, the diff and the CI and review conditions, and sends GitHub the head SHA and a setting that does not bypass the rules. Native stacked pull requests are not eligible for the auto-merge of ordinary pull requests.

With a Cloudflare connection, `publicationStatus(number, repositoryId)` of `createGitHubReviewApi` fetches the head, base, CI and review state from the Worker. Enable `checks-read` on the Worker and bind the ordinary Git session to the same repository ID. When it is used in the queue, the returned head and base are matched against the registered information.

## Publishing and repository creation for the Editor

The Editor's commit, publication and repository creation flows live here too.

| Export | Role |
| --- | --- |
| `./project-publication` | `createProjectPublication` takes the host's `PublicationBridge` (Desktop or Cloudflare) with the inspect and push steps, and returns a `PreparedPublication`. A running job stays with the host when the dialog closes. `PublicationBridge` includes the same `PullRequestMergePort` as the Git panel, and the panel's `PullRequestPublication.prepare` returns this `PreparedPublication` |
| `./cloudflare-publication` | The `PublicationBridge` over a Cloudflare connection (`createCloudflarePublicationBridge`). It pins the push session to the job |
| `./project-commit-dialog` and `./project-publication-dialog` | The dialogs that choose commits and send them as a pull request (`renderProjectCommitDialog`, `renderProjectPublicationDialog`) |
| `./project-repository-creation` | Creates a GitHub repository and carries it through the first push (`createProjectRepositoryWorkflow`). Progress is kept in an IndexedDB journal (`repositoryCreationJournal`), so a lost answer resumes without creating a second repository. The seed is laid out with the project at the root, and the finished repository's root is passed to `openProject(root, root)`. The `GitHubCreationAccount` and `GitHubRepositoryDraft` types are here too |
| `./project-repository-host` | Binds that workflow to a window: the device-code flow on Desktop, the Cloudflare BFF in the browser, an empty folder (picked or in the browser's storage), the seed and the initial push (`bindProjectRepositoryCreation`). What the host's build supplies — the repository client, the Cloudflare authorizations, the seed composer, the initial commit and push, the sb3-toolchain version and the licenses — is passed in as `services` (`ProjectRepositoryHostServices`); without all of them it returns `undefined` |
| `./project-version-preview` | Shows a past version of the project in a player dialog (`openProjectVersionPreview`). `packProjectVersion(files, {validate, zip})` builds that version's SB3 from its sb3-toolchain source files with each extension embedded as a data URL; the host supplies the source validator and its JSZip. `receiveProjectVersionPreview(window, player)` is the player page's side of the handshake: it accepts only the parent's archive on its own origin and reports a failure in the page's language |

Every dialog opens in the shared frame of `@kubohiroya/turbowarp-plus-editor-windows` 0.3 (a peer dependency): `createPlusDialog`, `PlusDialogFrame` and `confirmDialog`, with `dialogActions` for the buttons, so the host loads the windows `styles.css`. The × in the header bar is the only close control and Esc does the same; a click on the backdrop does nothing. Questions that used `window.confirm` ask in `confirmDialog`. The dialog drawn inside the host's own shell (save and commit, pull request) leaves closing to that shell.

These moved here from `packages/editor-ui` in turbowarp-plus-editor. The same author wrote them, and they changed from GPL-3.0 to MPL-2.0 in the move. The provenance audit is in the "Provenance audit (7b)" section of the [migration plan in turbowarp-plus-packages](https://github.com/kubohiroya/turbowarp-plus-packages/blob/main/docs/editor-migration-plan.ja.md) (written in Japanese).

## Opening a remote repository

`./remote-repository` (also exported from the main entry) opens a project kept on GitHub. Only a repository whose default branch has `project.source.json` and `sb3-source.json` at its root is opened; anything else is refused before a file is written.

- `cloneRemoteProject({remote, getSession, signal?, onProgress?, fetch?}): Promise<CloneRemoteProjectResult>` clones in memory over the connection's Smart HTTP (the adapter above): `init`, `origin` with `+refs/heads/*:refs/remotes/origin/*`, the full history of the branch the remote's HEAD names (no tags), `origin/HEAD`, and `branch.<name>.remote`/`merge`. `remote` is `https://github.com/<owner>/<repo>` with or without `.git`; `getSession` is called as `getSession(remote, false)` with the normalised `.git` URL, as `GitConnectionSettings.getSession`. The result is `{ok: true, snapshot}` or `{ok: false, reason, path?}` with `reason` one of `'invalid-remote'`, `'not-project'` (also an empty repository; nothing is checked out), `'unsupported'` (a symbolic link, an executable file, a submodule or a name a folder cannot hold, at `path`), `'auth'`, `'forbidden'`, `'network'` or `'failed'`. Aborting `signal` rejects with its reason. The snapshot (`ClonedProject`: `remote`, `branch`, `head`, `entries`) holds the whole repository in memory, packfile and work tree included.
- `writeClonedProject(folder, snapshot, {signal?}): Promise<{branch, head}>` writes the snapshot into an empty `FileSystemDirectoryHandle` under the Git write lock, objects, the index and the work tree before HEAD and the refs, and checks the folder's HEAD afterwards. A folder with any entry is refused with `GitPanelError('notEmpty')` before anything is written. An interrupted write leaves the files written so far.
- `openRemoteRepositoryDialog({document, locale, connectionSettings, deviceFolders?, pickDeviceFolder?, createBrowserFolder?, removeBrowserFolder?, openProject}): Promise<boolean>` is the **Open Remote Git Repository…** dialog. It asks for the repository URL and where to save it: **A folder on this device** (unavailable, with the reason, when `deviceFolders` is `false`) or **In this browser** (when `createBrowserFolder` is given). **Open** connects with read access (`connect(remote, false)`; for Cloudflare it opens GitHub's authorization window during the click, and for Desktop it shows the link and the device code), waits for the session (every 1.5 seconds, up to 10 minutes or until the window closes), then clones with a progress bar and **Cancel**. A repository without a root project shows **This folder is not a project folder.**, and OK closes both dialogs without writing. Otherwise a device folder is picked with **Choose a Folder…** (a second click, since the browser lets a folder picker open only during a click; `pickDeviceFolder()` returns an empty folder or `null`), or `createBrowserFolder(name)` makes a new folder named after the repository. The snapshot is written there and `openProject(root)` is awaited before the dialog closes with `true`. When writing into a browser folder fails, `removeBrowserFolder(folder)` removes it. Other errors show in the dialog with **Retry**. Opening a repository changes the panel's repository, which disconnects the GitHub session: to push, connect again with write access from **Connect to GitHub…**.

## Three-way merge of project folders

`./project-merge` merges three versions of a project folder (the merge base, the current branch and the incoming branch) into a result to start from and a list of conflicts. It is made of pure functions with no user interface or Git access: the caller reads and writes the files and runs Git. (Stage 1 of [Editor #773](https://github.com/kubohiroya/turbowarp-plus-editor/issues/773); the panel does not use it yet.)

- `mergeProjectFolder(versions)` takes `{base, current, incoming}` for each path (relative to the folder, separated by `/`) as `Uint8Array`, or `null` where the file does not exist, and returns `{files, conflicts, problems}`. Each file's `content` includes changes made by only one side or by both sides in the same way, and keeps the base where the sides conflict. It never writes conflict markers.
- `resolveProjectFolder(result, choices)` applies the side chosen for each conflict ID (`'base'`, `'current'` or `'incoming'`) and returns the final files (`null` removes one), the remaining problems and the conflicts without a choice.

Each kind of file merges as follows.

- `project.source.json`: targets pair by name; a sprite renamed on one side pairs with its base sprite by shared block IDs. Blocks merge per script. A script changed on only one side takes that side. A script changed on both sides merges block by block, with inputs and fields separately, when the result keeps its links intact; otherwise it is a script conflict. Variables, lists, broadcasts and comments merge by ID, costumes and sounds by name; variable and list names merge separately from their values, and the current costume merges by name rather than index. A variable or list removed on one side but still used by the merged scripts is kept and reported as a `reference` conflict. The result is written as `JSON.stringify(value, null, 2)` plus a newline, in the current side's key and element order.
- Other JSON files (`sb3-source.json`, `embedded-extensions.json` and so on) merge key by key. `archiveEntries` in `sb3-source.json` is rebuilt from the final asset files instead, because a project folder opens only when it lists `project.json` and exactly the asset files.
- Asset files (`assets/`) stay exactly when the final project uses them.
- Text merges line by line (diff3); clean merges match `git merge-file`.
- Binary files, and files removed on one side and changed on the other, are whole-file conflicts.

`checkProject(project)` checks block links, variable and list references, block comments and the current costume index. Do not commit a project with problems.

## Importing a merge candidate fixed externally

An AI agent reads the original generation with the read-only MCP tools `merge_plan_get_generation` and `merge_plan_read_file`, and gathers the fixed files into JSON of the following form. Put the JSON in a place separate from the original project folder and choose it in the editor under **Merge plan → original generation → Import a fix candidate**. Check the files to be changed and press **Save as a new generation**; that generation is then selected.

```json
{
  "formatVersion": 1,
  "baseGenerationId": "<generationId from the MCP>",
  "baseContentId": "<contentId from the MCP>",
  "files": [
    {
      "path": "project.source.json",
      "encoding": "utf8",
      "data": "<the whole fixed project.source.json, stored as a JSON string>"
    }
  ],
  "resolves": []
}
```

- `files` contains only the changed files. `data` is the whole file: `utf8` for text and standard `base64` for binary. Specify a deletion as `{"path":"assets/old-file-name.svg","delete":true}`.
- The allowed paths are `project.source.json`, `sb3-source.json`, `embedded-extensions.json`, `block-palette.json`, `.tw-plus/workspace.json`, and everything under `assets/` and `extensions/`. The JSON is limited to 32 MiB and one change to 256 paths.
- `resolves` is optional. It can list the `conflicts[].id` of unresolved conflicts that concern the fixed files. Items whose save you approve in the editor are adopted in the playtest of that new generation. Other conflicts remain unconfirmed.
- After importing, you can switch between the original generation and the new one with the same candidate and playtest them. They are stored in the candidate's journal.

## Saving the playtest state to a shared folder

Playtest a saved generation and press **Share this playtest state**. Choose the variables and lists you need, the recent log and your playtest notes, and specify a shared folder that does not overlap the original Git repository. Existing records are kept, and each save creates one `merge-playtest-<UUID>.json`. After the playtest ends, the agent on the shared side can still read this file.

The format is `formatVersion: 1` and `kind: "merge-plan-playtest-observation"`.

- `playtest` holds the plan ID, generation ID, content ID, session ID and start time. Times are Unix time in milliseconds.
- `observation` holds the capture time, the run state, the stopped block, the chosen values and the log. The log's state is `available`, `unavailable` or `omitted`. A list includes up to 32 items, and `nextOffset` is set when more remain.
- `observation.modifiedInPlayer` is set when edits were applied only during the playtest. The identifier of the chosen saved generation stays in `playtest`.
- `latestTest.result` holds the summary of that saved generation's most recent test result. A generation never run has `result: null`, and when it cannot be fetched from the journal `latestTest.status` is `"unavailable"`.

The agent can pass `playtest.generationId` and `playtest.contentId` as `baseGenerationId` and `baseContentId` of the [fix candidate JSON](#importing-a-merge-candidate-fixed-externally). From **Import a fix candidate** on the playtest screen, you can save a fix as another generation while keeping the current playtest. While MCP is shared, the same playtest session ID can be fetched from MCP.

## Running tests on a saved generation

Choose a saved generation in the merge plan and press **Run tests for this generation**. The project's Scratch tests run in a dedicated VM, from an archive built from that generation's files. Nothing is written to the original work tree or index.

Only the TurboWarp Test extension whose hash matches the distribution catalog can access the dedicated VM directly. Other extensions can be used if they can run in the sandbox. Matching the TurboWarp Test extension requires a connection to the distribution catalog.

The result of a completed run is stored in the candidate journal, tied to the pair of generation ID and content ID. On the candidate and merge confirmation screens you can see the counts of passed, failed, timed-out and errored tests, and the failed checks. The candidate also shows earlier results. A generation without tests and one that has not been run are shown differently. Cancelling a run keeps the most recent completed result. MCP's `merge_plan_get_generation` returns the latest summary.

## Finalizing a playtested generation as a merge

Close the playtest and choose in the merge plan the saved generation you want to adopt. **Finalize this generation as a merge** shows the tips of the target and the source, the content ID and the changed files. Pressing **Create merge commit** makes a local commit whose first parent is the original tip and whose second parent is the source tip, and aligns the work tree and index with that generation. When it completes, continue with **Reload Project** of Local Git.

Finalizing stops if there are unconfirmed conflicts or project reference errors, unsaved or uncommitted changes, a moved tip or a Git operation in progress. It also stops when the source has unreflected changes outside the candidate folder. Remote-tracking branches are matched against the refs last fetched locally. Candidates before finalizing stay in the journal and remain readable through MCP.

## Renaming the repository

`./repository-rename` renames a project's GitHub repository when the project is renamed ([Editor #681](https://github.com/kubohiroya/turbowarp-plus-editor/issues/681)). `renameRemoteRepository({remote, name, getSession})` sends only the new name to the connection's proxy (`POST /v1/github/<owner>/<repo>/name` on the keybroker Worker or the Desktop loopback proxy) with the write session, and returns the new remote. Errors are `RepositoryRenameError` codes from the proxy: `REPOSITORY_NAME_UNAVAILABLE` (the name is in use), `ADMINISTRATION_PERMISSION_REQUIRED` (the GitHub App installation has not approved Administration: Read and write), `FORBIDDEN` (not an admin of the repository, or a read-only login) and `GITHUB_API_UNAVAILABLE` (the proxy has no rename route). `unknown` marks an outcome that may have renamed the repository; retrying with the same name completes it. `isRepositoryName` checks GitHub's rule, which the project's save name follows.

`readOriginUrl(root)` reads the origin as Git config holds it, the value the panel connects with. `writeOriginUrl(root, {from, to})` then rewrites `remote.origin.url`, under the Git mutation lock, only when the current origin is still `from`. It is the panel's only write to `.git/config`; every other key is kept. The host moves the connection with the auth package's `renameRemote(from, to)`, so no new login is needed.

## Releases dialog

`GitFileMenu` adds **Releases…** to the File menu. It opens a dialog with three sections for the selected repository. Pass `exportProject` to `GitFileMenu` to offer the export button below.

- **Publish an npm package** shows `npm publish --dry-run` and `npm publish`, with buttons that copy each command. The Editor does not run them; run them from an authenticated terminal in the package directory.
- **Create a GitHub revision tag** tags the current commit (its first 12 characters are shown) and sends the tag to GitHub. A tag name starts with a letter or digit and uses letters, digits, `.`, `-` and `_` (up to 100 characters; no `..`, no trailing `.` or `.lock`), such as `v1.0.0`. Sending needs a GitHub connection that allows push, and asks to confirm first. A tag name that already points to another commit is refused. Without push permission the dialog shows the equivalent `git push origin <commit>:refs/tags/<tag>` command instead. **Open GitHub Releases** opens the repository's releases page.
- **Publish HTML to GitHub Pages** sends one HTML file, such as the one **Export HTML with Packager** makes, as `index.html` to a Pages source. **Load publishing branches** reads the branches; choose one, the folder (`/` or `/docs`) and an HTML file (`.html` or `.htm`, up to 31 MB). **Send HTML to GitHub** asks to confirm and commits it with the repository's Git author (`user.name` and `user.email` must be set). If the branch moved in the meantime, nothing is sent: load the branches again. **Open Pages publishing settings** opens the repository's Pages settings; without push permission, **Add files on GitHub** opens the repository instead.

## Searching and zooming the history

`renderHistoryView(createElement, {vm, locale, query})` takes an optional `query`. It matches the commits already read, case-insensitively, against the message, the full message, the author, the commit ID and the names of the branches and tags on it, and lists the matches in a flat list without the graph. When none of the commits read matches, it says so and offers **Show more** to keep searching. `historySearchLabel(locale)` is the text for the search box the host puts above the view ("Search commits").

The view drawn by `renderHistoryView` has a zoom control (**−** and **＋**, 50% to 300%) that keeps the commit in view in place. In the panel, every view except **Save** has a commit timeline above its content: commits at equal intervals with their dates, **Back to working changes**, **Show earlier commits**, and zoom by the same buttons, Ctrl+wheel or a pinch. Each commit is marked **Pushed**, **Not pushed** or **Unknown** by comparing it with the fetched `origin/*` refs, with the time of the last check; the commit just recorded also shows **New**. A splitter below the timeline resizes it against the editing area: drag it, press the arrow keys, or double-click to restore the default (one third).

## Following the working tree from a folder explorer

Besides `followChangeMarks`, a host can follow the repository of the panel mounted for `vm` for a folder explorer, without the panel being open. Each returns the function that stops it.

- `followFileStatuses(vm, directory, listener)` calls `listener` with a map from path (relative to `directory`) to `{change?, staged?, revision?}`. `change` is `added`, `modified`, `deleted` or `untracked`; `staged` is `true` when the index holds the change; a file without changes gets `revision`: `committed`, `pushed` (the same content as the upstream branch) or `merged` (the same content as a merged pull request on GitHub, checked at most every two minutes). The map is empty while no repository is chosen or `directory` is outside it.
- `followExplorerGit(vm, directory, listener)` calls `listener` with `{change(kind, entry, isCurrent), refresh()}` while `directory` belongs to the selected repository, which is writable and on a branch, and with nothing otherwise. `change('stage' | 'unstage', {path, kind: 'file' | 'directory'}, isCurrent)` adds the entry (a file, or every change under a directory) to the next record or removes it from there, and resolves with the result; it does nothing once `isCurrent()` returns `false`.
- `readProjectHeadFile(vm, directory, path, limit)` reads a file of `directory` as the latest local commit has it, as `{head, branch, bytes}`. `bytes` is `null` when the file is not in the commit or the branch has no commit yet. A file larger than `limit` bytes throws `GitPanelError('large')`. It resolves with `null` when there is no repository, and also reads a repository at `directory` itself that the panel has not chosen.

## Release

`.github/workflows/release.yml` publishes to npm. Push a `v<version>` tag that names the
`package.json` version on a `main` commit: the workflow runs the tests, packs the archive, attaches it
to the GitHub Release, publishes it to npm and points `latest` and `next` at it. It authenticates with
npm Trusted Publishing (OIDC), not a token, and publishes with provenance. The npm settings name this
workflow file, so rename both together.

### Save commits and publication sessions (0.32.2)

`./save-commit-workflows` owns the lifetime of the journal and the queue, the guards against changes to the project and repository, the order of saving and capture, and the per-connection-mode publication session and repository detection. Use it by passing the distributor's values and the native callbacks. For the provenance, dependency order and rollback, see the [migration record](EDITOR-MIGRATION.md).

## Publishing selected assets to Pages (Editor #933)

`./pages-asset-publication` exports `inspectPublicationRepository` and `publishPagesAssets`. Using the existing GitHub connection and push permission, it adds `tw-plus-assets/<SHA-256>.<extension>` to `/` or `/docs` of the chosen publishing branch. The limits are 16 MiB per file, 31 MiB in total and at most 1024 files. Names are matched against the hash of the actual data, and an identical existing file is reused. An existing file, directory or symbolic link that collides is never overwritten.

The commit is made in a temporary Git overlay, and just before sending, it is confirmed again that the approved base matches the tip of the publishing branch. The local HEAD, index and working files are not changed. An interrupted or unknown send result is not resent automatically, and `pushUnknown` carries the planned commit and paths for checking.

The return value is the result of sending to Git; it does not guarantee that Pages delivery completed or that CORS succeeds. The caller changes the project's reference form only after matching the public URL with an anonymous browser GET. The Pages settings, existing HTML and Jekyll configuration are not changed.
