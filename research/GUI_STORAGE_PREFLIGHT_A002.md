# 新規GUI runの保存先確認

`application_storage_paths_v04.py`は、新しいGUI runの内部保存先を、深い
`service.storage/runs/...`からselected DATA ROOT直下の短いアプリ管理領域へ
配置するhelperです。既存run/planのpath・ID・データは移動も書換えもしません。
Python/GPU/NPU runtime、モデル、科学条件、共有資源ledgerも変更しません。

新runのIDは`r + secrets.token_urlsafe(12)`の17文字、乱数入力96bitです。
これは新しいGUI runだけのmetadata IDです。既存の`run_`＋32桁UUIDも
互換で扱います。科学seed、snapshotの完全64桁digest、phase nonceの
完全32桁表記は短縮しません。

新しい内部配置は次の通りです。

```text
DATA_ROOT/.ui/<SHA256(full_run_id)先頭12hex>/
    p.json          accepted product config
    r.json          accepted resource policy
    owner.json      full run IDを保存するexclusive slot owner
    path-check.json filesystem preflight receipt
    d/<attempt_[full32hex]>/console.log
    d/<attempt_[full32hex]>/dispatch-result.json
    s/<full_run_id>/ 実product scratch（product.Runが元どおりfull IDを付加）
    o/              実product output
```

12桁slotは保存用の名前です。`claim_control_directory`がexclusive mkdirと
full-ID ownerを使うため、slot衝突時は既存成果を上書きせず拒否します。
scratchはrunごとに分かれ、既存Quotaのscopeやlimitsを共有化・初期化しません。

`expected_accepted_config`はDBに保存済みのconfig/policyファイル位置から
new/legacyを判別します。既存runのJSONを短pathへ改変するだけでは新配置を
名乗れません。legacyは新namespaceを参照せず元pathのまま検証します。

## 開始前の確認

`path_inventory`は、現packageの実ファイル名とproduct stage IDを使い、
次のpathを計画します。

- `product.frozen_workspace`のworker workspace。
- `runner.config_identity`の完全64hex code snapshot。
- `product.export_product`による上記source/snapshot/artifactのコピー先。
- 完全32hexのprepare/sample/serialize request、CPU prepared handoff。
- primary stage artifacts、state models、archive object、JSONのatomic `.tmp`。
- 既知のworker cache directory。入力のexport basenameも呼出側が渡せます。
- control owner fileと、完全32hex attempt IDを使うdispatcher log/result/atomic `.tmp`。

親の実証は`results/precision-pair-ordinary60-preregistered-A002/SHORT_PATH_PREFLIGHT.json`
（SHA-256 `c405fdbe2773f14724e6de6714ae1016f906c67b3b26b59e38ec9cbfae553299`）です。
そこでは旧261文字pathの失敗を保持し、短い親配置で404箇所の実write/read/SHAと
最長202文字を観測しています。独立helper.pyは存在せず、stdlib inline実行でした。
今回のhelperによる新配置の確認は、この親404実行とは別の証拠です。

Windows legacy file pathは259 UTF-16 units、directoryは保守的に247 unitsまでを
事前確認します。非BMP文字は2 unitsとして数えます。OSの長path設定やdrive aliasに
依存しません。短namespaceであっても、DATA ROOT自体が深ければ計算前に拒否します。

`probe_fresh_paths`は独立した明示呼出しです。新runの未使用slotにのみ固定54Bを
write/read/SHAし、作成したfileと空directoryだけを除去します。既存file、旧run、
quota DBをprobeしません。cleanupを確認できなければdispatchしません。モデル・
runtime・sourceのbytesをコピーせず、科学的成功や新候補も作りません。

この確認は現在のfresh productで根拠のある名前群を対象にします。任意のthird-party
compiler/cache名、後日追加するtechnical repair snapshot、未登録predictor固有の
深い出力階層までを網羅したという意味ではありません。

## 共通serviceへの組込

`runs.submit`の準備中、DB writer lockの外で次を行います。

1. `new_run_id()`を生成し、保存済みplanから`config_for_new_run`で新pathだけを割り当てる。
2. `path_inventory`へ元input basename/state IDも渡す。
3. `probe_fresh_paths`を有限CPU/I/O枠で実行する。resource hold中は実行しない。
4. `claim_control_directory`をexclusiveに実行する。
5. `p.json`、`r.json`、`path-check.json`を新layoutの位置へ保存する。
6. 既存source fence、revision/control-epoch CAS、run/attempt受付、正式dispatcherを使う。

`_verify_run`の固定scratch/output組立は`expected_accepted_config`で置き換えます。
`StoragePathError`は同じcode/detailsを持つ`CommandError`へ変換して、保存先が深い・
書込不能・終了未確認を初心者向けに表示します。`benchmarks.start`も同じ
`plans.put`/`runs.submit`へ委譲するため別の科学実行経路を作りません。

dispatcher log directoryは`accepted_dispatch_directory(service,run,attempt_id)`で
claim前に解決します。旧DBconfig/policyの場合は元のdirectoryを保持します。
初期short-layout版で既に旧log directoryへ保存済みのattemptも、既存の旧directoryを
そのまま読みます。旧・新の両directoryが存在すれば曖昧なため拒否し、記録を移動・
上書きしません。どちらも存在しない新attemptだけを新しい`d/attempt_...`へ保存します。
終了確認とstore移行のreceipt照合も同じresolverを使います。

## 今回の確認範囲

既存full-UUIDと12桁slotを重ねた初案は、実work-A002 ROOT長88で最大273 unitsに
なり、共通scratch案でも260でした。この失敗する長さの見積もりを保持しています。
新規17文字IDを使った配置では同じROOTで最長254、607予定pathの実小file
write/read/SHAとcleanupを確認しました。probe自体は2.141秒、所有工程5.391秒、
sampled peak RSS29.7MBです。深いDATA ROOTの負例は最初のwrite前に拒否しました。

その後owner/dispatcher coverageを追加しました。607箇所の実probeはその追加前の
証拠として保持します。追加pathの幅、旧receipt保持、曖昧directory拒否は小さいfocused
testで確認し、新serviceの実software run/終了証拠は共通service側で別確認します。

254という値は、当時のsource名と選択ROOTに対する実例です。別保存先や将来の
source名でも必ず収まるという保証ではありません。開始するたびに実際の候補pathを
確認し、深すぎる場合は短く書込可能なアプリデータ保存先へ案内します。既存dataを
勝手に移さず、OS設定やdrive aliasも変更しません。

このpath確認は実科学計算の完走やGUI応答SLOを証明しません。新配置を使う
正式serviceのsoftware run、元run互換、実Job/worker終了は共通service側の
別検証結果と合わせて確認してください。
