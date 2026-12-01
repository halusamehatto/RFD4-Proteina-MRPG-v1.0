# 実装と開発記録

[サンプル入りビューワー](../RFD4-Preview-with-NEO-RubisC-B108.zip?raw=true)で使うデータと、開発の経緯を確かめられる資料をまとめました。

## NEO-RubisC B108のサンプル

| ファイル | 中身 |
| --- | --- |
| [配列（FASTA）](../NEO-RubisC_X15_B108_latest.fasta) | X-15で最後に記録された222残基の配列。元の見出しと改行を保存しています。 |
| [予測構造（PDB）](NEO-RubisC_B108.pdb) | 同じ配列のRF3予測から、チェーンAの座標をPDBに変換しました。ビューワーで回転や表示切り替えを試せます。 |
| [観察メモ（JSON）](NEO-RubisC_B108_notes.json) | ビューワーの「JSONを開く」から読み込んで編集できる下書きです。 |
| [評価記録](B108-evaluation.json) | B108の元の計算記録から、評価値、採用判定、照合用のハッシュを抜粋しました。 |
| [構造図](B108-backbone.png) | PDBと同じ座標から描いたCα主鎖の二方向の投影図です。色は配列に沿って変化します。 |

B108の実験的な酵素活性は未確認です。11月29日のLinux/NVIDIAでの記録は、開発版GUIの操作と成果物の保存を調べるための別のベンチマークです。

## 日付をたどる

- [研究の節目](research-milestones.json)には、著者による開始日の記録（2026年7月9日）、8月の研究資料の作成・更新日、X-14とX-15の終了時点の集計を収録しています。
- [X-15 計算記録一覧](x15-run-index.tsv)はB001からB108までの各作業の記録名・状態・原記録のSHA-256です。B003は中断時の記録を使用しました。108は作業の件数で、採用された候補の数は0件です。
- [開発コミットの抜粋](development-commits.tsv)は、11月の開発リポジトリの元コミットID、日時、件名です。GitHubでの初回公開は12月1日です。
- [11月29日の開発版GUI実行記録](linux-nvidia-gui-observation.json)は、Linux/NVIDIA A4000での画面操作と成果物の記録から公開用に抜粋しました。記録上のジョブ時間は約414秒です。GPUで生成し、別のCPU評価を経て、同じ作業のFASTAとCIFを保存しています。公開ブラウザー版の所要時間や酵素活性を測った値ではありません。

## 本体ソースの読みどころ

以下は[公開ソースZIP](../RFD4-MRPG-v1.0-Development-Control-Source.zip?raw=true)から、そのまま取り出した9ファイルです。手元で全体を読むときは、[897ファイルの索引](source-index.tsv)でZIP内の元の位置とSHA-256を確認できます。収録元の開発コミットは `060fb7a7091ef69f87be2575c4713caa649c8728` です。

| 関心のある部分 | 資料とコード |
| --- | --- |
| 計算結果を画面でどう読むか | [GUIの操作設計](GUI_BATCH_AND_RESULTS_V04.md)、[構造の読込と表示](molecule_viewer.js)、[評価値の出典と未計算値の扱い](structure_metrics.js)、[評価表示の試験コード](structure_metrics.test.cjs) |
| FASTAや評価値がどの計算から来たか | [計算と結果ファイルを結ぶ実装](run_evidence.js)、[結果の取り違えを防ぐ試験コード](results_fasta_metadata.test.cjs) |
| 長いパスや履歴の混同をどう防ぐか | [保存先の設計](GUI_STORAGE_PREFLIGHT_A002.md)、[保存先を決める実装](application_storage_paths_v04.py)、[保存先の試験コード](test_application_storage_paths_v04.py) |

### MRPGの実装を読む

ソースZIPを展開すると、GUI、生成側の評価、独立した構造評価のコードを同じ版で読めます。

| ZIP内の位置 | 読みどころ |
| --- | --- |
| `desktop/renderer.js` | 利用者が入力した条件と、実行後に選んだ結果をGUIでどう扱うか。 |
| `src/rfd4_mrpg/objective.py` | 反応の各段階に置いた幾何条件を、設計時の評価値としてどうまとめるか。 |
| `src/rfd4_mrpg/prediction_evaluation_v04.py` | 予測後の評価をどの情報に基づいて記録するか。 |
| `tests/test_research_scenario_gateway_v04.py` | 画面で編集した幾何条件と、計算側が受け取る条件の対応を検査する例。 |

11月29日の開発用ベンチマークでは、3状態とその間の2つの遷移を定義し、GPUでの生成結果と独立に予測した構造を同じ作業から読み出しました。これは人工的に設定した状態間の関係を扱う機能の検証です。NEO-RubisCの触媒反応全体が再現できたことを示す測定ではありません。

開発版の操作設計書には科学ランタイムを必要とする機能も載っています。今回のブラウザー配布物で使える操作は[トップページ](../README.md)にまとめています。
