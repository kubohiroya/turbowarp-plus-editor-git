# TurboWarp Plus Editor Git

[English](README.md) | 日本語

## ペア作業との接続

`GitHost.collaboration` は独立したペア作業パッケージの確認・記録・送信に接続します。接続がない場合の既存動作は維持します。明示した代表者は `explicitAuthor` によってそのコミットの作者・コミッターに使い、リポジトリやユーザー全体のGit設定を書き換えません。保存コミットのキューは確認済みの名義と共同作業区間を保持し、再実行時に現在の代表者から読み直しません。送信対象の祖先関係を手元のGitから読み、履歴のメニューから関連する作業区間を開けます。[Editor #883](https://github.com/kubohiroya/turbowarp-plus-editor/issues/883)

## コミット対象の選択

「コミット」の左側一覧で、項目の左端のチェックボックスを選びます。選んだ項目には「コミットに含める」と表示され、左下の対象件数に反映されます。メッセージを入力して「コミットの実行」を押すと、選択したファイルだけを記録します。

選択はファイル単位です。同じ `project.source.json` に含まれるコードや設定の項目は連動し、複数ファイルの一部が選ばれた項目は中間状態で表示されます。チェックボックスの操作自体は Git のインデックスを書き換えません。

TurboWarp Plus Editor に「ローカル Git」パネルを追加します。リポジトリルートを一度選びます。そのルートが sb3-toolchain v1 の作品フォルダです。作品の編集と保存には Editor の project-folder 接続を使います。

パネルは、Editor のメニューバーのブランチのボタンから開きます。`mountGitPanel({vm, document, host})` はパネルを組み込み、`{open(locale), refresh(), selectRepository(root, project), clearRepository(), getCommitRepository(), dispose()}` を返します。`renderBranchButton(createElement, {vm, locale})` は、`vm` に組み込んだパネルのボタンを描きます。パネルがないとき（ホストがローカル Git を出さないときなど）は何も描きません。Git の設定は下の履歴のビューで行うので、リポジトリに結び付くまでボタンは何も描きません。結び付いたあとは、ブランチのアイコン、現在のブランチ名、▾ を表示します。detached HEAD ではコミットの短い ID を、記録がまだないブランチではそのことを表示します。メニュー（`role="menu"`。矢印キー・Home・End・Enter で操作し、Escape でボタンに戻ります）には、ローカルブランチ（現在のブランチに印）、`origin` にあってローカルにないブランチの **… を作って切り替える**、**新しいブランチ…**（HEAD からブランチを作る小さな欄。既定で作ったら切り替えます）、**ローカル Git を開く** を並べます。ボタンとパネルは同じリポジトリと同じ操作を使うので、メニューからの切り替えも、パネルのボタンと同じく確かめ、同じ理由で断ります。結果はパネルを開かずに、画面下のスナックバーで示します。切り替えたときは「ブランチを切り替えました。」（パネルで作品フォルダを選んでいれば **作品を再読込** のボタン付き）、作っただけのときは「ブランチを作りました。」、断ったときはパネルと同じ理由を警告として **ローカル Git を開く** のボタン付きで示します。確認で取りやめたときは何も出しません。スナックバーは 6 秒で消えますが、ポインターを置いているときとフォーカスがあるときは残ります。Escape か閉じるボタンで閉じ、新しい結果は前のものを置き換えます。フォーカスは移さず、Tab でボタンに移れます。`localWrite` がなければ、メニューはブランチを示すだけです。ボタンは、パネルやほかのツールでのブランチの変更に追従します。パネルが見えていない間は、下のパネルの確認と同じ契機で、HEAD とブランチの参照だけを読みます。`BranchButton` は、状態をホストが持つ場合のためのボタン単体です。こちらはリポジトリを選ぶ前に **Git** と表示し、**リポジトリを選択…** に進みます。

1 つのリポジトリは 1 つの作品を、そのルートに持ちます。`project.source.json` と `sb3-source.json` はリポジトリの一番上に置き、`Repository.defaultProject` はそれらがあれば `''`、なければ `null` を返します。**互換性のない変更:** `project/` フォルダは使いません。作品を `project/` に置いたリポジトリは、ファイルをルートへ移すまで既定の作品がありません。ファイルメニューからフォルダを開くホストは、`openFolder(locale)`（ホストの **フォルダを開く…**）と、ブラウザーの中（OPFS）にフォルダを置くときは `openBrowserFolder(locale)`（ホストの **ブラウザーに保存したフォルダを開く…**）を渡します。`openFolder` があると、パネルは自分ではリポジトリを選びません。ホストが開いたフォルダに `.git` があれば、ホストが組み込みの結果の `selectRepository(root, project)` を呼んでパネルをそのリポジトリに結び付けます。`.git` がなければ `clearRepository()` を呼びます。これはリポジトリとの結び付きを外し、ブランチのボタンを隠し、リポジトリが変わったときと同じく GitHub のセッションを切ります。このようなホストには、フォルダ選択も `chooseRoot` も要りません。 `deviceFolders: false` は、`openFolder` が端末のフォルダを選べないこと（Safari、Firefox）を伝えます。このとき設定では **フォルダを開く…** を理由とともに無効にし、**ブラウザーに保存したフォルダを開く…** を使えるようにします。

フォルダを開く命令を持たないホスト（ほかのホストやテスト）では、代わりに **リポジトリを選択…** を出します。これはブラウザーのフォルダ選択を呼びます。ホストが `chooseRoot()` を渡すと、代わりにホストがリポジトリのフォルダを選びます。たとえば、Safari や Firefox のようにフォルダ選択がないブラウザーで、ブラウザーの中（OPFS）に置いたフォルダを選べます。`chooseRoot()` はフォルダを返し、取りやめたときは `null` を返します。フォルダ選択も `chooseRoot` も `openFolder` もないとき、`mountGitPanel` は `null` を返します。OPFS のフォルダでも、選んだフォルダと同じように読み、ステージし、コミットできます。

ホストの横のパネル向けに、`renderHistoryView(createElement, {vm, locale})` は同じリポジトリの履歴のグラフを描きます。ブランチが動くたびに履歴を読み直し、ホストが書き込みを許すときはグラフのブランチの操作を出し、その結果を同じスナックバーで示します。`vm` にパネルがないときは何も描きません。リポジトリに結び付く前は、ここが Git を設定する唯一の場所です。**Git の設定** に、**接続方式…**（ホストが GitHub 接続を持つときの既定の接続方式）、続いて「Git で管理している作品のフォルダを開きます。」の説明とともに **フォルダを開く…**（`openBrowserFolder` があれば **ブラウザーに保存したフォルダを開く…** も）を並べます。ホストが作品のフォルダを開いている（`projectDirectory()` がフォルダを返す）のにリポジトリに結び付いていないときは、手順の上に **開いているフォルダは Git リポジトリではありません。** と示します。`openFolder` のないホストでは、フォルダを開く命令の代わりに **リポジトリを選択…** を出します。リポジトリに結び付いたあとは、グラフの上の **GitHub に接続…** で、パネルのボタンと同じくリポジトリの GitHub 接続を開きます。`GitFileMenu` は **リリース…** だけを出します。フォルダはホストのファイルメニューから開きます。`followChangeMarks(vm, directory, listener)` は、パネルが最後に読んだ `directory` 配下のファイルの Git の状態（`added`・`modified`・`deleted`・`untracked`、`directory` からの相対パスごと）を、フォルダのツリー向けに `listener` へ渡し、止める関数を返します。`changeMarks(changes, folder)` はその対応づけ単体です。

ステージ済み・未ステージ・未追跡の変更、現在のブランチ、HEAD、ローカルブランチと履歴を表示します。ファイルを選ぶとテキスト差分またはバイナリのサイズを確認できます。作品データ（`project.source.json`）は、ホストがブロックの描画関数を渡していればステージ・スプライト別、コード別のブロックで比べ、「テキスト」に切り替えると行単位の差分を表示します。コスチュームや背景の差分に使う素材は比較する版から読みます（ステージ済みは HEAD とインデックス、未ステージはインデックスと作業ツリー、未追跡は作業ツリー、コミットは第一親とそのコミット）。素材のフォルダはその版の `sb3-source.json` の `assetsDirectory`（既定は `assets`）です。コミットを選ぶと第一親との差分を表示します。作品を選んでいるときは、変更一覧と差分をそのフォルダに絞ります。

パネルを開いている間は、2 秒ごと、ウィンドウにフォーカスが戻ったとき、対応環境では `FileSystemObserver` の通知でリポジトリを確認します。HEAD、インデックス、`packed-refs`、`config`、現在のブランチの参照、選択中の作品フォルダのファイル（作品を選んでいない場合は作業ツリー全体、5,000 件まで）のサイズと更新時刻を比べます。変更があり、差分やコミットを開いていなければ読み直します。差分・コミット・プルリクエストのレビューを開いている間は表示を保ち、**再取得** を案内します。Git がメタデータをロックしている間は確認を待ちます。**作品を再読込** では、Editor の未保存編集を確認してから同じ作品を開き直します。Git の閲覧には読み取り専用のアダプターを使い、インデックスの更新を無効にします。読み取り中にファイルや Git の状態が変わった場合は、外部操作の完了後に再取得します。

ホストが `localWrite` を渡すと、現在のブランチで、ファイルを次の記録に入れる（ステージ）、次の記録から外す（アンステージ）、入れた変更を記録する（コミット）操作も使えます。pull と同じく、Git の書き込みを先にまとめ、置き換えるファイルを確かめ直してから適用し、途中で失敗したら適用した分を戻します。書き込むのは `.git/index`、オブジェクト、現在のブランチの参照だけで、作業ツリーと `.git/config` は書きません。コミットの作者はリポジトリの `user.name` と `user.email` を使い、足りない分だけ `localWrite.author()` で補います。補った値を設定には書きません。Editor に保存していない編集があるときは、ステージを待ちます。ブラウザーからは実行権限とシンボリックリンクが見えないため、Git が `100644` 以外のモードで記録しているファイルはステージできません。ほかのツールが `index.lock` を持っているときや、マージ・cherry-pick・revert・rebase の途中では操作しません。`localWrite` があると、左側の一覧にローカルブランチと **切り替える**、HEAD から新しいブランチを作る欄（作ったら切り替えることもできます）、`origin` から取得済みでローカルにまだないブランチの **作って切り替える** が出ます。切り替えは HEAD・インデックス・作業ツリーを同じ確かめ方で書き換えるので、作品を止め、未保存の編集と作業ツリーの変更をなくしておく必要があります。切り替え先のファイルが通常の `100644` でなければ切り替えません。`origin/<名前>` から作ったブランチには追跡の設定を書きません（`.git/config` は書かないため）。fetch・pull・push は同じ名前のリモートブランチを使います。開いている作品フォルダが切り替え先にないときは、先に確かめます。切り替えた後は **作品を再読込** で、そのブランチのファイルを開けます。`localWrite` がなければ、パネルは読むだけです。

履歴は、ローカルブランチ、`origin/*`、ブランチ未選択の HEAD からたどれるコミット（タグだけからたどれるものは除く）のグラフです。コミット時刻の新しい順に、子を必ず親より上に並べ、50 件ずつ表示して **さらに表示** で続きを読みます。レーンは [DoltHub のコミットグラフ](https://www.dolthub.com/blog/2024-08-07-drawing-a-commit-graph/) の考え方でパネル内で割り当て、SVG で描きます。各コミットはボタンで、ブランチ（`main`、`origin/main`、現在のブランチの印）、作者、日時を示します。Tab で一覧に入り、上下矢印（Home・End）でコミットを移り、Enter か Space で選ぶと第一親との差分を表示します。各コミットの **⋯** ボタン（またはコンテキストメニューキー、Shift+F10）で操作を開きます。**コミットの ID をコピー** は常に、`localWrite` があれば **ここからブランチを作る…**（名前を入れ、作ったら切り替えることもできます）、そのコミットにあるローカルブランチへの **切り替える**、ローカルにまだない `origin/<名前>` の **作って切り替える** が出ます。ブランチ一覧と同じ確かめ方・確認を通ります。ほかの場所に履歴を出すホストは、`Repository.history({limit, after})` でページを読み、`HistoryGraph` で描けます。`layoutHistory` はレーンの割り当てだけを行います。

作品フォルダを開いているとき、対応ホストではコミットの **この版を開く** から、その時点の画像・音声・同梱拡張を含む作品を別のプレイヤーで確認できます。**この版に戻す…** を有効にしたホストでは、追加・変更・削除される作品ファイルを確認し、現在のブランチに復元コミットを作れます。作品の編集を保存してコミットし、ステージ済みの変更や復元先との衝突を片付けてから実行します。対象は Git で追跡された sb3-toolchain v1 の作品データ・設定と `assets/`・`extensions/` です。復元後は **作品を再読込** で開けます。

復元ファイルの書き込み前とコミット確定前に、ブランチ・HEAD・ステージ・対象作品のファイルを再確認します。復元中に外部ツールがブランチや作品を変更した場合はコミットを確定せず、適用済みの復元差分を戻します。外部ツールの変更は上書きしません。切り戻す場合はホストの `restoreProjectVersions` を `false` にし、Editor では起動時に `twPlusGitRestoreVersion=0` を指定します。作成済みの復元コミットは履歴に残ります。

File System Access に対応する Chromium 系ブラウザーが必要です。初版は通常の `.git` ディレクトリとファイル内容の変更を扱います。linked worktree、サブモジュール、シンボリックリンクは対象外です。作業ツリーの実行権限の変更はブラウザーから検出できません。Git に記録済みのファイルモードは表示します。バイナリアセットはサイズを示し、テキスト差分の生成には上限があります。

Node.js 26 で `npm ci` と `npm test` を実行します。Vite でライブラリとスタイルシート、TypeScript で型宣言を生成します。`npm pack` で Editor 用の配布物を作成します。`npm run test:browser` は、最小 editor runtime（`@kubohiroya/turbowarp-plus-editor-test-runtime`）の上で、ブランチのボタンのメニューとキーボード操作（実際のリポジトリでパネルと並べた場合も）、履歴グラフのキーボード操作と操作メニュー、比較ダイアログのブロックの描画、リモートリポジトリのダイアログ（手元の Smart HTTP の fixture に対して）を Chromium で試します。Editor が固定する VM と Scratch Blocks を使い、Editor のビルドは要りません。Editor では既定で有効です。起動 URL に `twPlusLocalGit=0` を指定するとパネルの接続を解除でき、ブランチのボタンも出ません。

パネルの構成とローカル Git の扱いは [duff](https://github.com/chigichan24/duff) を参考にしました。実装には [isomorphic-git](https://github.com/isomorphic-git/isomorphic-git) と [react-diff-view](https://github.com/otakustay/react-diff-view) を使用し、同梱依存のライセンスはビルド時の第三者ライセンス一覧に収録します。

## Smart HTTP アダプター

`test/smart-http-fixture.js` は、`git-http-backend` を IPv4 のループバックで動かす検証用のフィクスチャです。Node.js の標準モジュールだけを使い、利用側のブラウザーテストが同じ版を使えるよう配布物に含めます。

`@kubohiroya/turbowarp-plus-editor-git/smart-http` の `createGitSmartHttp` に、Git 設定から選んだ GitHub の HTTPS リモート、信頼済みの接続先（`mode` と `proxyOrigin`）、現在のプロキシセッションか `null` を返す関数を渡します。auth パッケージの `GitAuthProvider` を使えます。Git パッケージはこれらの型を auth パッケージから取り込みます。auth は省略可能な peer で、型を使う TypeScript の利用者だけがインストールすれば足ります。読み取り専用パネルとアダプターは auth パッケージが無くても動きます。

```ts
const transport = createGitSmartHttp({
    remote: configuredRemoteUrl,
    connection: provider.connection,
    getSession: () => provider.getSession()
});
await git.fetch({fs, dir, remote: remoteName, ...transport});
```

同じ接続オプションで `git.fastForward` による fast-forward 限定の pull と、明示操作での `git.push`（`force: false`）を利用できます。作業ツリーの安全確認は呼び出し元で行います。アダプターは Git の設定を書き換えず、プロキシ専用の資格情報を固定の接続先にだけ送信します。Git の探索と RPC は `/v1/git/<owner>/<repo>.git/` に変換します。要求の上限は32 MiBで、呼び出し元から引き下げられます。成功時の応答は isomorphic-git にストリームで返します。`PUSH_OUTCOME_UNKNOWN` の場合は再送前にリモートの参照を確認します。

receive-pack の POST ごとに UUID v4 を発行し、`Git-Push-Id` に設定します。ブラウザーが同じ要求を再送すると ID が維持されます。プロキシの `409 PUSH_DUPLICATE` は `PUSH_OUTCOME_UNKNOWN` に変換し、呼び出し元で fetch による参照の照合を行います。

`npm test` はローカル Git のテストと、IPv4 ループバック上の `git-http-backend` を使うヘッドレステストを実行します。一時リポジトリとテスト用の資格情報を使用します。 [プロキシ・認証・CORS の契約](https://github.com/kubohiroya/turbowarp-plus-editor/issues/315)

Editor のホストが接続設定を渡すと、ローカル Git パネルで、現在のブランチと既存の GitHub HTTPS リモート `origin` に対して fetch、fast-forward pull、push ができます。push には接続時の明示許可が必要です。fetch は Git のメタデータを更新します。pull は作品を停止し、作業ツリーがクリーンで通常の実行権限なしファイルだけを扱える場合に使えます。変更を一時領域に組み立て、ローカルの状態を再確認してから適用します。pull 後はパネルから作品を再読込できます。

### 作品の初回 push

`./initial-commit` は `prepareInitialRepository` と `pushInitialRepository` を提供します。前者は選択した空のフォルダに作品・文書ファイルと `main` の初回コミットを作り、`origin`、追跡ブランチ、指定された Git 作者をローカル設定に記録します。再開用に、ホストはフォルダハンドル、操作の UUID、確認済みの GitHub リポジトリ ID と URL、初回コミットのファイル・作者・時刻、返されたコミット ID を保持します。

push には同じ GitHub リポジトリ ID に紐づく書き込みセッションを使います。ローカルのコミットとリモートの参照を確認し、空のリポジトリでは Git の参照作成条件付きで push します。リモートに記録済みのコミットがある場合、再開時はパックを再送せずローカルの追跡参照を整えます。作成途中の状態と完了は `.git/` 内に記録します。途中からの再開には同じ入力を使います。ファイルの内容が変わった場合や一致する記録がない場合は、フォルダの内容を確認し、新しい操作には空のフォルダを選びます。

### 接続を使って PR を読む

GitHub 接続が接続済みのとき、PR レビューは PR の中身を GitHub API ではなく同じ Git Smart HTTP の経路で読みます。非公開リポジトリの PR も読め、中身の取得には API の利用上限を使いません。`repository.fetchPullRequest(number, getSession, guard, signal)` は GitHub の `refs/pull/<番号>/head` を、すべてのブランチと一緒に fetch します（広告と pack の 2 件）。フォークからの PR も base のリポジトリのこの ref で取れます。ブランチは fetch と同じく `refs/remotes/origin/*` を更新します。`repository.readPullRequest(head, {sha, branch})` は、手元の Git オブジェクトから、ベースとの merge base と head を比べます。変更されたパス（内容が同じ移動は名前の変更として対にします）、`project.source.json` ごとのブロック差分、同じコミットから読むサムネイルを返します。プロキシの経路と GitHub App の権限は変えません。

取得した head は `refs/pull/origin/<番号>/head` に置き、同じ PR を取得するたびに置き換えます（head は force-push されることがあるため）。`refs/heads`・`refs/remotes`・`refs/tags` の外にあるので、Git CLI では `git for-each-ref refs/pull` と `git log --all` に出て、`git branch -a` と `git tag` には出ません。`refs/remotes/origin/` の下に置くと GitHub のブランチに見え、`git fetch --prune` で消えます。ref を作らずに取得すると、オブジェクトがどこからも参照されず `git gc` で消えます。要らなくなった ref は `git update-ref -d refs/pull/origin/<番号>/head` で消せます。取得で書くのはオブジェクトと ref だけで、fetch・pull と同じ一時領域とロック（`tw-plus-git-mutation`）を通します。作業ツリー、インデックス、HEAD、`.git/config` は書きません。

PR は一覧の行を選んで開きます。アイコン、番号の色、状態ラベルでマージ可否やドラフトなどを見分けられます。公開リポジトリの一覧・題名・本文・ベースは公開 API から取得します。公開 API で一覧を取得できず、GitHub に接続済みの場合はプロキシを使います。公開 API も利用できないときは、接続から取得した PR の番号を一覧に表示します。ベースがわかるときはそのコミットかブランチと比べます。ベースがわからないときは GitHub の既定のブランチから比較を始め、別のブランチも選べます。選んだブランチにマージ済みの PR は、API からベースのコミットを取得できた場合に差分を表示できます。

#### PR の版を手元で動かす

`localWrite` があるとき、接続で読んだ PR に「pr/&lt;番号&gt; として手元で開く」が出ます。取得した head にローカルブランチ `pr/<番号>` を作り（`pullRequestBranch(number)`。`refs/pull/origin/<番号>/head` はそのまま残します）、ブランチ一覧と同じ確認付きの経路で切り替え、選んでいる作品フォルダをそのブランチから開き直します。これで PR の版を Editor で実行できます。作品の実行中、Editor に保存していない編集があるとき、作業ツリーに変更（ステージ済み・未ステージ・未追跡）があるときは行わず、何も書きません。開いている作品フォルダが PR にないときは、先に確かめます。`pr/<番号>` がすでに同じコミットにあるときは、それに切り替えます。別のコミットを指しているとき（そのブランチで記録した、または PR が更新された）は、ブランチを動かさずに断ります。「手元に記録（コミット）」でそのブランチに切り替えるか、Git で名前を変えるか消して（`git branch -m pr/<番号> <名前>`、`git branch -D pr/<番号>`）、もう一度開いてください。公開 API で読んだ PR は Git のオブジェクトが手元にないため、ボタンを出しません。`localWrite` がないときも出しません。

#### レビューを送る

「レビューの送信を許可する」を付けて接続したとき（auth パッケージの任意の `review` の許可。push とは別）、接続で読んだ PR では、各コードの変更の下にコメント欄が、末尾に「レビューを送る」が出ます。全体のコメントと「コメント」「承認」「修正を依頼」を選べます。ホストは `connection` に `reviewGranted()` を渡します。レビューはプロキシの GitHub API の経路（`/v1/github/<owner>/<repo>/`、`createGitHubReviewApi`）で送り、GitHub のトークンとノード ID はプロキシの中に留まります。クライアントが送るのは、プロキシのセッションの Bearer、`Review-Submit-Id`、PR 番号、取得した head、書いた内容だけです。GraphQL の経路では、1 つずつ順に送ります。取得した head への保留中のレビュー、コードのコメントごとに `project.source.json` へのファイル単位のスレッド（50 件まで）、最後に公開です。PR の変更に入っていないファイル、51 件目以降、GitHub が拒んだファイルへのコメントは、ファイルとコードの見出しを付けてレビュー本文に入れます。送る前に、どちらに何件入るかを表示します。GraphQL の経路が `404 GITHUB_API_UNAVAILABLE` のときは、全部を本文に入れて REST のレビュー 1 件で送ります。どちらの経路もなければ、送信は出しません。

公開の前に失敗したときは保留中のレビューを破棄し、何も公開しません。破棄に失敗したら「GitHub に保留中のレビューが残っています」と示し、破棄し直せます。公開を拒まれたときは、スレッド付きの保留中のレビューを残し、直して送り直すか破棄できます。結果がわからないとき（応答が届かない、重複、`502`・`504`）は自動で再送せず、「送信されたか確かめる」でプロキシの記録を読みます。利用上限では待ち時間を示し、その間ボタンを止めます。下書き（内容、結果、送信中の送信 ID）は GitHub がレビューを受け取るまで、失敗や再読み込みをまたいで `turbowarp-plus-git:review-draft:<owner/repo#番号>` に保存します。トークン、プロキシのアドレス、GitHub の ID は入れません。`sendReview`・`checkReview`・`discardReview`・`planReview` と下書きの関数は、React から分けて `./project-source-diff` から使えます。

元のブランチはそのまま残ります。戻るときは「手元に記録（コミット）」でそのブランチに切り替えます（開いた後に、パネルがブランチ名を示します）。`pr/<番号>` は追跡の設定を持たない通常のローカルブランチです。パネルは消さず、pull と push もほかのブランチと同じに扱うので、意図しない限り push しないでください。要らなくなったら `git branch -D pr/<番号>` で消せます。

## 作品ソースのブロック差分

`@kubohiroya/turbowarp-plus-editor-git/project-source-diff` の `createProjectSourceDiff` に、変更前後の `project.source.json` の文字列を渡します。戻り値を `project.diff` として保存できます。生成した unified diff には全行の文脈が入るので、ビューへ渡すときは `.diff` だけで変更前後を復元できます。既存のコンパクトな Git 差分を使う場合は、`beforeSource` に対応する変更前の JSON も渡します。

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

<ProjectSourceBlockDiff patch={patch} renderBlock={renderBlock} locale="ja" />;
```

`getBlockly` は読み込み済みの Scratch Blocks、`deserializeBlocks` と `VMBlocks` はホストの Scratch VM が提供するものを使います。表示用の VM ブロックコンテナーとワークスペースは差分ごとに新しく作ります。ホストに定義がない拡張ブロックやプレビュー非対応の mutation には描画不可と表示します。

ブロックはステージまたはスプライト名とブロック ID で照合します。変更されたブロックとその入力を読み取り専用で並べ、追加・削除・入力値などの注釈を付けます。「元のコード内で強調」を選ぶと、つながったコードの中で対象を確認できます。オレンジの枠は変更された入力欄やフィールドを示します。画像・音声など、コード以外に変更があればその旨を表示します。切り戻す場合は、このコンポーネントの呼び出しを外します。

### 編集画面のブロックと照合する

`locateBlock` に `createScratchBlocksDiffLocator(resolveWorkspace)` を渡すと、各版のプレビューに「編集画面で強調」が出ます。`resolveWorkspace` は指定された `version`、対象のステージ・スプライト、ブロック ID に対応するワークスペースを返します。ホストは作品と版を照合し、必要なら対象を切り替えてブロックが表示されるまで待ちます。一致する編集画面がなければ `null` を返します。削除済みのブロックは変更前のコードを展開して確認できます。

ロケーターは一致したブロックを中央に移動し、差分ビューと同じ入力欄やフィールドを強調します。別の差分の選択・差分ファイルの切り替え・ビューの終了で強調を解除します。

### 表示枠

変更前・変更後の各枠は読み取り専用の作業領域です。Editor のコードエリアと同じ倍率でブロックを描き、枠の高さをブロックに合わせます（160〜420 px。枠の右下をドラッグすると高くできます）。ドラッグとスクロールバーで動かし、拡大縮小ボタンと Ctrl＋ホイール（トラックパッドのピンチ）で拡大縮小します。ホイールだけの操作は、レビュー全体のスクロールに使います。同じ比較の枠は拡大率・高さ・スクロール位置を連動させ、「変更前と変更後を連動して動かす」で切り離せます。 変更箇所を背景の黄色い縦横の帯で示します。同じ横位置や高さにポインターを置くと対応する帯が濃くなります。縦横のスクロールバーには、全体での変更位置を示す黄色い目印が付きます。

`createScratchBlocksDiffRenderer` の `attachNavigation(workspace, blockly, watermark)` に、ホストのコードエリアと同じ操作部品を付ける関数を渡せます。TurboWarp Plus Editor は右下にミニマップと拡大縮小ボタンを並べます。`attachNavigation` がなければ Scratch Blocks の拡大縮小ボタンを使います。独自の描画関数は `{dispose, view}` を返すと、`createPreviewSync` による連動に加われます。

## PR 単位でレビューする

同じエントリの `ProjectSourceReview` は、作品ファイルを複数含む変更セットをまとめてレビューするためのビューです。`title`・`description`・`verification` には PR 作者が記した目的と確認観点を渡します。`files` に作品ファイルの `{path, patch, beforeSource?, loadAsset?}` や、関連ファイルの `{path, status, summary?}` を渡します。ブロックを描画する `renderBlock` は個別差分ビューと共通です。

```tsx
<ProjectSourceReview
    title="ゲーム開始の合図をそろえる"
    description="ステージからの合図を受けて、プレイヤーが動き出すようにします。"
    verification={['開始時に合図が一度だけ送られること', '合図を受けるまでプレイヤーが待機すること']}
    files={[
        {path: 'game/project.source.json', patch},
        {path: 'game/assets/start.svg', status: 'updated', summary: '開始画面の案内を更新'}
    ]}
    renderBlock={renderBlock}
    locale="ja"
/>
```

作品ファイルはステージ・スプライトごとに整理し、変更のあったコードだけを比較項目にします。ひとかたまりのブロックは Editor のタブ名と同じく「コード」と呼び、見出しには「コードの変更 · N か所」と示します。各項目は帽子ブロックの名前で呼びます。分割・結合したコードも、両版に共通するブロック ID を使って一項目にまとめます。展開すると前後のコードをブロックで表示し、編集箇所を枠で示します。変数、コスチュームなどの変更は別に示します。関連ファイルの要約はホストから渡した情報を表示します。

`loadAsset` は `({version, md5ext, signal}) => Promise<Blob | null>` の形で、`version`（`before`／`after`）の作品フォルダの素材を読みます。コスチュームや背景などの素材を表示する箇所で使います。`createGitHubPullRequests` が返す作品ファイルには、変更前（マージベース）と変更後（head）の素材を raw.githubusercontent.com から読む `loadAsset` が付きます。この読み込みは GitHub API の利用上限を消費せず、1 ファイル 10 MiB までです。

確認済みの印は、`rememberAs`（`owner/repo#42` など）を渡すと、ブラウザーのストレージにコードの内容と組で保存します。パネルを閉じても Editor を再読み込みしても残り、PR の head が変わると、内容が変わったコードの印だけが外れます。作品ファイルと Git には書きません。`rememberAs` がないときは、表示中のレビューだけの状態です。ローカル Git パネルの PR 一覧は、リポジトリ名と PR 番号を渡します。PR 本文・ファイル差分の取得は呼び出し側が担当します。`commentAs`（`owner/repo#42` など）を渡すと、コードごとにレビューの下書きへ入るコメント欄を出します。

### 2 つの版を直接比べる

`ProjectSourceComparison` は、同じ比較を 1 つの作品ファイルについて表示します。変更前と変更後の `project.source.json` の文字列を `before`・`after` に渡します。ファイルがない側は `null` とし、すべてのコードを追加または削除として示します。ローカル Git パネルは作業ツリーと履歴の差分にこのビューを使います。

```tsx
<ProjectSourceComparison before={beforeText} after={afterText} renderBlock={renderBlock} locale="ja"
    fallback={<pre>{patch}</pre>}/>
```

どちらかの版を作品として読めないときは理由を示し、`fallback` を表示します。`fallback` がなければエラーだけを示します。

### 比べてから選ぶダイアログ

`openProjectComparison(document, options)` は、見出しの付いた複数の比較を 1 つのモーダルに並べ、利用者に操作を選んでもらいます。各 `sections` は `ProjectSourceComparison` と同じ `before`・`after` を取ります。選ばれた `actions` の `id` で解決し、閉じるか Escape では `null` で解決します。最初の操作にフォーカスを置くので、失われるものが少ない操作を先に並べます。作品フォルダは、未保存の編集があるときに「あなたの未保存の編集」と「フォルダでの変更」を並べるのに使います。

```ts
const choice = await openProjectComparison(document, {
    title: '外部の変更と未保存の編集',
    sections: [{title: 'あなたの未保存の編集', before: base, after: edited}, {title: 'フォルダでの変更', before: base, after: disk}],
    actions: [{id: 'keep', label: '編集を残す'}, {id: 'discard', label: '編集を破棄してフォルダから読み込む'}],
    renderBlock, locale: 'ja'
});
```

## コミットをプルリクエストとして送る

`/pull-request-queue` の `createPullRequestQueue` に、利用者が確認したリポジトリ ID、対象ブランチ、コミット OID、PR と Issue の内容を登録します。固定したコミットは `pushPublicationCommit` でジョブ専用の `tw-plus/pr-…` ブランチに送ります。その後のローカル編集やコミットは別の変更として扱われます。

キューは処理前に進捗を記録し、Issue・PR の作成応答が途切れた場合は、本文のジョブ識別子と PR の head を照合します。`advance` は一段階進め、`watch` は CI や非同期マージを待ちます。チェックが無い場合は明示の確認を待ちます。GitHub で対象 PR のマージを確認してから、選択された Issue をクローズします。

`/github-publication-host` は、GitHub のアクセストークンを保持するホスト向けです。利用者が承認した操作ごとに、照合済みリポジトリ ID と必要な権限を持つ短期トークンを渡します。ホストはマージ直前に head、base、差分と CI・レビュー条件を照合し、GitHub へ head SHA とルールをバイパスしない設定を送ります。ネイティブのスタック PR は通常 PR の自動マージ対象外です。

Cloudflare 接続では `createGitHubReviewApi` の `publicationStatus(number, repositoryId)` が Worker から head、base、CI とレビューの状態を取得します。Worker で `checks-read` を有効にし、通常の Git セッションを同じリポジトリ ID にひもづけます。キューで利用する際は、返された head と base を登録済みの情報と照合します。

## Editor の公開とリポジトリの作成

Editor のコミット・公開・リポジトリ作成の流れも、このパッケージにあります。

| export | 内容 |
| --- | --- |
| `./project-publication` | `createProjectPublication` が、ホストの `PublicationBridge`（Desktop または Cloudflare）と照合・push を受け取り、`PreparedPublication` を返す。ダイアログを閉じても、進行中のジョブはホストが持ち続ける。`PublicationBridge` は Git パネルと同じ `PullRequestMergePort` を含み、パネルの `PullRequestPublication.prepare` もこの `PreparedPublication` を返す |
| `./cloudflare-publication` | Cloudflare 接続での `PublicationBridge`（`createCloudflarePublicationBridge`）。push に使うセッションをジョブに固定する |
| `./project-commit-dialog`・`./project-publication-dialog` | コミットを選ぶダイアログと、PR として送るダイアログ（`renderProjectCommitDialog`・`renderProjectPublicationDialog`） |
| `./project-repository-creation` | GitHub にリポジトリを作り、初回 push まで進める手順（`createProjectRepositoryWorkflow`）。手順の途中経過を IndexedDB の記録（`repositoryCreationJournal`）に残し、応答が途切れても重複して作らずに再開する。作品をルートに置いた構成で作り、できたリポジトリのルートを `openProject(root, root)` に渡す。`GitHubCreationAccount`・`GitHubRepositoryDraft` の型もここにある |
| `./project-repository-host` | その手順を画面に結び付ける（`bindProjectRepositoryCreation`）。Desktop の device code、ブラウザーの Cloudflare BFF、空のフォルダ（選んだものかブラウザーの保存領域）、初期内容と初回 push を扱う。host のビルドが用意するもの（リポジトリのクライアント、Cloudflare の認可、初期内容の作成、初回 commit と push、sb3-toolchain の版、ライセンス）は `services`（`ProjectRepositoryHostServices`）として受け取り、揃わなければ `undefined` を返す |
| `./project-version-preview` | 作品の過去版をダイアログの中の player で見せる（`openProjectVersionPreview`）。`packProjectVersion(files, {validate, zip})` は、その版の sb3-toolchain のソースから、拡張を data URL で埋め込んだ SB3 を作る（ソースの検証と JSZip は host が渡す）。`receiveProjectVersionPreview(window, player)` は player のページ側の受け渡しで、同じ origin の親から来た作品だけを読み込み、失敗はページの言語で知らせる |

ダイアログはすべて `@kubohiroya/turbowarp-plus-editor-windows` 0.3（peer dependency）の共通の枠（`createPlusDialog`・`PlusDialogFrame`・`confirmDialog`）で開き、操作ボタンは `dialogActions` で並べるので、ホストは windows の `styles.css` を読み込む。閉じる操作は見出し帯の右端の×だけで、Esc も同じ動きをする。背景をクリックしても閉じない。`window.confirm` で尋ねていた確認は `confirmDialog` で尋ねる。ホストの枠の中に描く内容（保存してコミット、PR の作成）は、閉じる操作をその枠に任せる。

これらは turbowarp-plus-editor の `packages/editor-ui` から移した。同じ作者が書いたもので、GPL-3.0 から MPL-2.0 にした。由来の監査は [turbowarp-plus-packages の移行計画](https://github.com/kubohiroya/turbowarp-plus-packages/blob/main/docs/editor-migration-plan.ja.md)の「由来の監査（7b）」にある。

## リモートリポジトリを開く

`./remote-repository`（メインの入口からも export）は、GitHub にある作品を開きます。既定のブランチのルートに `project.source.json` と `sb3-source.json` があるリポジトリだけを開き、それ以外はファイルを書く前に断ります。

- `cloneRemoteProject({remote, getSession, signal?, onProgress?, fetch?}): Promise<CloneRemoteProjectResult>` は、接続の Smart HTTP（上のアダプター）でメモリ上に clone します。`init`、`+refs/heads/*:refs/remotes/origin/*` を持つ `origin`、リモートの HEAD が指すブランチの全履歴（タグなし）、`origin/HEAD`、`branch.<名前>.remote`・`merge` を作ります。`remote` は `https://github.com/<owner>/<repo>`（`.git` 付きも可）で、`getSession` は `GitConnectionSettings.getSession` と同じく、正規化した `.git` の URL で `getSession(remote, false)` と呼びます。結果は `{ok: true, snapshot}` か `{ok: false, reason, path?}` で、`reason` は `'invalid-remote'`、`'not-project'`（空のリポジトリも含む。checkout しない）、`'unsupported'`（シンボリックリンク、実行ファイル、サブモジュール、フォルダに置けない名前。場所は `path`）、`'auth'`、`'forbidden'`、`'network'`、`'failed'` のどれかです。`signal` を中止すると、その理由で reject します。スナップショット（`ClonedProject`: `remote`・`branch`・`head`・`entries`）は、packfile と作業ツリーを含むリポジトリ全体をメモリに持ちます。
- `writeClonedProject(folder, snapshot, {signal?}): Promise<{branch, head}>` は、空の `FileSystemDirectoryHandle` にスナップショットを書き出します。Git の書き込みのロックを取り、オブジェクト・インデックス・作業ツリーを HEAD と ref より先に書き、最後にフォルダの HEAD を確かめます。中身のあるフォルダは、何も書かずに `GitPanelError('notEmpty')` で断ります。途中で止まると、それまでに書いたファイルが残ります。
- `openRemoteRepositoryDialog({document, locale, connectionSettings, deviceFolders?, pickDeviceFolder?, createBrowserFolder?, removeBrowserFolder?, openProject}): Promise<boolean>` は **Git のリモートリポジトリを開く…** のダイアログです。リポジトリの URL と保存先を尋ねます。保存先は **手元のフォルダ**（`deviceFolders` が `false` なら理由とともに無効）か **ブラウザー内**（`createBrowserFolder` があるとき）です。**開く** で読み取りの権限で接続し（`connect(remote, false)`。Cloudflare ではクリックの間に GitHub の認可のウィンドウを開き、Desktop ではリンクとデバイスコードを示す）、セッションを待ちます（1.5 秒ごと、10 分まで、またはウィンドウが閉じるまで）。そのあと進み具合と **キャンセル** を示しながら clone します。ルートに作品がなければ **このフォルダはプロジェクトフォルダではありません。** を出し、OK で両方のダイアログを閉じ、何も書きません。作品があれば、手元のフォルダは **フォルダを選ぶ…** で選びます（ブラウザーはクリックの間しかフォルダ選択を開けないため、2 回目のクリックにしています。`pickDeviceFolder()` は空のフォルダか `null` を返す）。ブラウザー内なら `createBrowserFolder(name)` がリポジトリ名の新しいフォルダを作ります。そこへ書き出し、`openProject(root)` を待ってから `true` で閉じます。ブラウザー内のフォルダへの書き出しに失敗したら `removeBrowserFolder(folder)` で消します。ほかのエラーはダイアログの中に出し、**再試行** できます。リポジトリを開くとパネルのリポジトリが変わり、GitHub のセッションは切れます。push するときは **GitHub に接続…** から書き込みの権限で接続し直してください。

## 作品フォルダの 3-way マージ

`./project-merge` は、作品フォルダの 3 つの版（マージベース、現在のブランチ、取り込むブランチ）から、マージした結果と競合の一覧を作ります。画面と Git には依存しない純粋な関数で、ファイルの読み書きと Git の操作は呼び出し元が行います。（[Editor #773](https://github.com/kubohiroya/turbowarp-plus-editor/issues/773) の段階 1。まだパネルには出していません。）

- `mergeProjectFolder(versions)` は、パス（フォルダからの相対パス、区切りは `/`）ごとの `{base, current, incoming}`（`Uint8Array`、ファイルが無い側は `null`）を受け取り、`{files, conflicts, problems}` を返します。`files` の各ファイルの `content` は、片方だけの変更と両方の同じ変更を取り込み、競合した箇所は base のままにした内容です（競合マーカーは書きません）。
- `resolveProjectFolder(result, choices)` は、競合の ID ごとに選んだ側（`'base'`・`'current'`・`'incoming'`）を当てた最終のファイル（`null` は削除）、残った問題、選んでいない競合を返します。

ファイルごとのマージは次のとおりです。

- `project.source.json`: スプライト・ステージを名前で対応させます（片方で名前を変えたスプライトは、ブロック ID の重なりで元のスプライトと対応させます）。ブロックはスクリプト単位で扱い、片方だけが変えたスクリプトはその側を取ります。両方が変えたスクリプトは、ブロックごとに入力・フィールドを分けてマージし、つながりが壊れない場合だけ取り込みます。それ以外はスクリプトの競合です。変数・リスト・ブロードキャスト・コメントは ID ごと、コスチューム・音は名前ごとにマージします。変数とリストは名前と値を別々にマージします。表示中のコスチュームはインデックスではなく名前でマージします。片方で消した変数・リストを、マージ後のスクリプトがまだ使っているときは、残したうえで `reference` の競合として示します。結果は `JSON.stringify(value, null, 2)` と改行で書き、キーと並びは現在のブランチの順にします。
- そのほかの JSON（`sb3-source.json`・`embedded-extensions.json` など）はキーごとにマージします。`sb3-source.json` の `archiveEntries` はマージせず、最終の素材ファイルから作り直します（作品フォルダを開くには、`project.json` と素材ファイルを過不足なく並べる必要があるため）。
- 素材ファイル（`assets/`）は、最終の作品が使うものだけを残します。
- テキストは行単位の diff3 でマージします。競合しない場合の結果は `git merge-file` と同じです。
- バイナリ、または片方で消して他方で変えたファイルは、ファイル全体の競合です。

`checkProject(project)` は、ブロックのつながり、変数・リストの参照、ブロックのコメント、表示中のコスチュームの番号を確かめます。問題のある作品はコミットしないでください。

## 外部で修正したマージ候補を取り込む

AIエージェントは読み取り専用MCPの `merge_plan_get_generation` と `merge_plan_read_file` で元の世代を取得し、修正したファイルを次の形式のJSONにまとめます。元の作品フォルダと別の場所にJSONを置き、エディタの **マージプラン → 元の世代 → 修正候補を取り込む** で選びます。変更するファイルを確認し、**新しい世代として保存** を押すと、その世代が選ばれます。

```json
{
  "formatVersion": 1,
  "baseGenerationId": "<MCPの generationId>",
  "baseContentId": "<MCPの contentId>",
  "files": [
    {
      "path": "project.source.json",
      "encoding": "utf8",
      "data": "<修正後の project.source.json 全文をJSON文字列として格納>"
    }
  ],
  "resolves": []
}
```

- `files` に含めるのは変更分だけです。`data` はファイル全体で、テキストは `utf8`、バイナリは標準の `base64` を使います。削除は `{"path":"assets/旧ファイル名.svg","delete":true}` で指定します。
- 対象パスは `project.source.json`、`sb3-source.json`、`embedded-extensions.json`、`block-palette.json`、`.tw-plus/workspace.json`、`assets/` と `extensions/` の配下です。JSONは32 MiBまで、1回の変更は256パスまでです。
- `resolves` は任意です。修正したファイルに関わる未解決競合の `conflicts[].id` を指定できます。エディタで保存を承認した項目は、その新しい世代の試遊で採用されます。ほかの競合は引き続き未確認です。
- 取り込み後は同じ候補で元の世代と新しい世代を切り替えて試遊できます。保存先は候補のジャーナルです。

## 試遊状態を共有フォルダへ保存する

保存世代を試遊し、**この試遊状態を共有** を押します。必要な変数・リスト、直近のログ、試遊メモを選び、元のGitリポジトリと重ならない共有フォルダを指定します。既存の記録は保持され、1回の保存につき `merge-playtest-<UUID>.json` が1つ作られます。試遊終了後も、共有先のエージェントはこのファイルを読めます。

形式は `formatVersion: 1`、`kind: "merge-plan-playtest-observation"` です。

- `playtest` にプランID、世代ID、内容ID、セッションIDと開始時刻が入ります。時刻はUnix時刻のミリ秒です。
- `observation` に採取時刻、実行状態、停止ブロック、選択した値、ログが入ります。ログの取得状態は `available`、`unavailable`、`omitted` です。リストは最大32項目を含み、残りがある場合は `nextOffset` が入ります。
- 試遊中だけに適用した編集がある場合は `observation.modifiedInPlayer` が立ちます。選ばれた保存世代の識別子は `playtest` に残ります。
- `latestTest.result` にその保存世代の直近テスト結果の集計が入ります。未実行は `result: null` で、ジャーナルから取得できないときは `latestTest.status: "unavailable"` です。

エージェントは `playtest.generationId` と `playtest.contentId` を、[修正候補JSON](#外部で修正したマージ候補を取り込む) の `baseGenerationId` と `baseContentId` に渡せます。試遊画面の **修正候補を取り込む** から、いまの試遊を保ったまま修正案を別世代として保存できます。MCP共有中は、同じ試遊セッションIDをMCPから取得できます。

## 保存世代のテストを実行する

マージプランで保存世代を選び、**この世代のテストを実行** を押します。その世代のファイルから作ったアーカイブで、作品内の Scratch テストが専用の VM で動きます。元の作業ツリーとインデックスには書き込みません。

専用 VM に直接アクセスできるのは、配布カタログとハッシュが一致した TurboWarp Test 拡張だけです。ほかの拡張はサンドボックスで動作できるものを利用できます。TurboWarp Test 拡張の照合には配布カタログへの接続が必要です。

完了した実行の結果を、世代IDと内容IDの組にひも付けて候補ジャーナルに保存します。候補とマージ確定の確認画面で、成功・失敗・時間切れ・エラーの集計と、失敗したチェックを確認できます。候補では過去の実行結果も確認できます。テストがない世代と未実行の世代は別の表示になります。実行を中止しても直近の完了結果は残ります。MCP の `merge_plan_get_generation` では直近の集計を取得できます。

## 試遊した世代をマージとして確定する

試遊を閉じ、マージプランで反映したい保存世代を選びます。**この世代をマージとして確定** で取り込み先と取り込み元の先端、内容ID、変更ファイルを確認します。**マージコミットを作成** を押すと、元の先端を第1親、取り込み元の先端を第2親とするローカルコミットを作り、作業ツリーとインデックスをその世代に揃えます。完了後はローカルGitの **作品を再読込** で作業を続けられます。

未確認の競合や作品の参照エラー、未保存・未コミットの変更、先端の移動、進行中のGit操作があれば確定を止めます。取り込み元に候補フォルダ外の未反映の変更がある場合も停止します。遠隔追跡ブランチは手元で最後に取得した参照で照合します。確定前の候補はジャーナルに置かれ、MCPでは引き続き読み取れます。

## リポジトリの改名

`./repository-rename` は、作品名の変更に合わせて作品の GitHub のリポジトリの名前を変えます（[Editor #681](https://github.com/kubohiroya/turbowarp-plus-editor/issues/681)）。`renameRemoteRepository({remote, name, getSession})` は、書き込みのセッションで、接続のプロキシ（keybroker の Worker または Desktop のループバックプロキシの `POST /v1/github/<owner>/<repo>/name`）に新しい名前だけを送り、新しいリモートを返します。失敗はプロキシのコードを持つ `RepositoryRenameError` です。`REPOSITORY_NAME_UNAVAILABLE`（名前が使われている）、`ADMINISTRATION_PERMISSION_REQUIRED`（GitHub App のインストール先が Administration: Read and write を承認していない）、`FORBIDDEN`（リポジトリの管理者でない、または読み取りだけのログイン）、`GITHUB_API_UNAVAILABLE`（プロキシに改名の経路がない）。`unknown` は、改名されたかどうか分からない結果を表します。同じ名前でやり直せば完了します。`isRepositoryName` は GitHub の規則を確かめます。作品の保存用の別名も同じ規則に従います。

`readOriginUrl(root)` は、パネルが接続に使う、Git の設定にあるままの origin を読みます。続いて `writeOriginUrl(root, {from, to})` が、Git の変更のロックの中で、今の origin がまだ `from` のときだけ `remote.origin.url` を書き換えます。パネルが `.git/config` に書くのはこれだけで、ほかのキーはそのまま残します。ホストは auth パッケージの `renameRemote(from, to)` で接続を移すので、ログインはやり直しません。

## リリースのダイアログ

`GitFileMenu` は、ファイルメニューに **リリース…** を足します。選んでいるリポジトリについて、3つの項目を持つダイアログを開きます。下の書き出しボタンを出すには、`GitFileMenu` に `exportProject` を渡します。

- **npm パッケージを公開** は、`npm publish --dry-run` と `npm publish` を示し、それぞれをコピーするボタンを持ちます。Editor はこれを実行しません。認証済みの端末で、パッケージのディレクトリから実行します。
- **GitHub にリビジョンタグを作成** は、今のコミット（先頭 12 文字を表示）にタグを付けて GitHub に送ります。タグ名は英数字で始まり、英数字・`.`・`-`・`_` を使えます（100 文字まで。`..`、末尾の `.` と `.lock` は不可）。例は `v1.0.0`。送るには push を許可した GitHub 接続が要り、先に確認を求めます。別のコミットに使われているタグ名は断ります。push の許可がないときは、代わりに同じ内容の `git push origin <コミット>:refs/tags/<タグ>` を示します。**GitHub Releases を開く** でリポジトリのリリースのページを開きます。
- **GitHub Pages に HTML を公開** は、**Packager で HTML を書き出す** で作った HTML などの1ファイルを、Pages の公開元に `index.html` として送ります。**公開先のブランチを取得** でブランチを読み、ブランチ、フォルダ（`/` か `/docs`）、HTML ファイル（`.html` か `.htm`、31 MB まで）を選びます。**HTML を GitHub に送る** は、確認のあと、そのリポジトリの Git の作者（`user.name` と `user.email`）でコミットして送ります。その間にブランチが動いていたら何も送らないので、ブランチを取り直します。**Pages の公開設定を開く** でリポジトリの Pages の設定を開きます。push の許可がないときは、**GitHub でファイルを追加** でリポジトリを開きます。

## 履歴の検索と拡大

`renderHistoryView(createElement, {vm, locale, query})` は、任意の `query` を受け取ります。すでに読み込んだコミットの、メッセージ・全文のメッセージ・作者・コミット ID・付いているブランチやタグの名前を、大文字小文字を区別せずに照合し、一致したものをグラフなしの一覧で示します。読み込んだコミットに一致がないときはそう伝え、**さらに表示** で検索を続けられます。`historySearchLabel(locale)` は、ホストが履歴の上に置く検索欄の文言（「コミットを検索」）です。

`renderHistoryView` が描く表示には拡大・縮小のボタン（**−**・**＋**、50〜300%）があり、見ているコミットは動かしません。パネルでは、**保存** 以外のすべての画面の上に、コミットのタイムラインを出します。コミットを等間隔に並べて日付を添え、**作業中の変更へ戻る**・**以前のコミットを表示** があり、同じボタンか Ctrl+ホイール、ピンチで拡大・縮小できます。各コミットには、取得済みの `origin/*` と比べて **push済み**・**未push**・**未確認** の印と、最後に確かめた時刻を付け、記録したばかりのコミットには **新規** も付けます。タイムラインの下の仕切りで、編集領域との大きさを変えられます。ドラッグか矢印キーで動かし、ダブルクリックで既定（3分の1）に戻ります。

## フォルダのツリーから作業ツリーを追う

`followChangeMarks` のほかに、ホストは `vm` に結び付いたパネルのリポジトリを、パネルを開かなくても、フォルダのツリー向けに追えます。どれも、止める関数を返します。

- `followFileStatuses(vm, directory, listener)` は、`directory` からの相対パスごとの `{change?, staged?, revision?}` の対応を `listener` に渡します。`change` は `added`・`modified`・`deleted`・`untracked`、`staged` は変更が index に入っているとき `true`、変更のないファイルには `revision` が付き、`committed`、`pushed`（上流のブランチと同じ内容）、`merged`（GitHub でマージされたプルリクエストと同じ内容。確認は2分に1回まで）のいずれかです。リポジトリが選ばれていないとき、`directory` がその外にあるときは、空の対応を渡します。
- `followExplorerGit(vm, directory, listener)` は、`directory` が選択中のリポジトリのもので、そのリポジトリが書き込めてブランチ上にあるあいだ、`{change(kind, entry, isCurrent), refresh()}` を、そうでないときは何も渡さずに `listener` を呼びます。`change('stage' | 'unstage', {path, kind: 'file' | 'directory'}, isCurrent)` は、そのエントリ（ファイル、またはフォルダの下のすべての変更）を次の記録に加え、または外して、結果を返します。`isCurrent()` が `false` になったあとは何もしません。
- `readProjectHeadFile(vm, directory, path, limit)` は、`directory` のファイルを、最新のローカルコミットにあるとおりに `{head, branch, bytes}` で読みます。ファイルがコミットにないとき、ブランチにコミットがまだないときは `bytes` が `null` です。`limit` バイトより大きいファイルは `GitPanelError('large')` を投げます。リポジトリがなければ `null` を返し、パネルが選んでいない、`directory` 自身がリポジトリの場合も読みます。

## 公開

npm への公開は `.github/workflows/release.yml` が行う。`package.json` の版と同じ `v<版>` のタグを
`main` のコミットに push すると、テストを通したうえで npm に入れるアーカイブを作り、GitHub Release に
添付してから npm に公開し、`latest` と `next` をその版に向ける。認証はトークンではなく npm の
Trusted Publisher（OIDC）で、provenance を付けて公開する。npm 側の設定にはこのワークフローの
ファイル名をそのまま登録するため、改名するときは npm の設定も合わせる。


### 保存コミットと公開セッション（0.32.2）

`./save-commit-workflows` がジャーナルとキューの寿命、作品・リポジトリの変更ガード、保存とcaptureの順序、接続モード別の公開セッションとリポジトリ判定を担当します。配布元の値とnativeコールバックを渡して使用します。由来・依存順・切り戻しは [移管記録](EDITOR-MIGRATION.md) を参照してください。


## 選択したアセットをPagesへ公開する（Editor #933）

`./pages-asset-publication` は `inspectPublicationRepository` と `publishPagesAssets` を公開します。既存のGitHub接続とpush許可を使い、選択した公開ブランチの `/` または `/docs` に `tw-plus-assets/<SHA-256>.<拡張子>` を追加します。ファイルごとに16 MiB、合計31 MiB、最大1024ファイルです。名前と実データのハッシュを照合し、既存の同一ファイルは再利用します。衝突する既存ファイル・ディレクトリ・シンボリックリンクは上書きしません。

一時Gitオーバーレイでコミットを作り、承認されたbaseと公開先の先端が一致することを送信直前にも確認します。ローカルのHEAD・index・作業ファイルは変更しません。中断や不明な送信結果を自動再送せず、`pushUnknown` には確認用の予定コミットとパスを付けます。

戻り値はGitへの送信結果であり、Pages配信完了やCORS成功を保証するものではありません。呼び出し側が公開URLを匿名ブラウザーGETで照合してから、作品の参照形式を変えます。Pages設定・既存HTML・Jekyll設定は変更しません。
