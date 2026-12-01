# RFD4 Planning & Structure Viewer Preview

**独立した開発プレビュー / local-only / 科学計算・生成・AI送信なし。**

ZIPをすべて展開し、`index.html`を開いてください。全自作HTML/CSS/JSと原vendor JSを直接編集できる6ファイル構成です。

## 使い方・機能範囲

このパッケージは独立した開発プレビューです。
RFD4 / MRPG本体や科学ワーカーの完成版ではありません。

使い方
1. ZIPをすべて同じフォルダーへ展開してください。
2. index.htmlをJavaScript / WebGL対応のデスクトップブラウザーで開きます。
   Python、Microsoft.NET、科学SDK、外部インストーラー、ネット接続は不要です。
3. 「PDBを開く」で手元の.pdb / .entファイルを選択します。
   回転・拡大縮小は3Dmolの通常マウス操作、表示形式は選択欄から変更します。
4. プロジェクト名・説明・MRPG条件メモを編集し、「JSONに保存」を押します。
   保存操作の後、ご自身でブラウザーのダウンロード先を確認してください。
5. このプレビューで保存したJSONは「JSONを開く」で再読込できます。
   下書きJSONは実行用RFD4計画ではなく、科学的な条件検証も行いません。

機能と制限
・PDBのローカル立体表示（Cartoon / Stick / Line / Sphere）と表示リセット。
・プロジェクト名、説明、自由記述のMRPG条件メモのJSON保存・再読込。
・PDBは8 MiB、ATOM / HETATMレコード100,000件まで。JSONは256 KiBまで。
・構造ファイルの座標はJSONに含まれません。再表示時はPDBを再選択します。
・科学計算、タンパク質生成、RFD4/MRPG評価、AI送信、モデル推論はありません。
・このプレビュー独自のJSON schemaは rfd4.planning-structure-preview/1 です。
  本体への入力互換性、科学的妥当性、生成結果としての受理は主張しません。
・ページはファイルを自動保存しません。編集中のメモはブラウザー終了で消えます。
  保存操作はブラウザーへの要求であり、保存成功の通知ではありません。
・PDBはブラウザー内だけで扱います。外部URL入力、PDBダウンロード、CDN、
  アップロード、アクセス解析、API接続、クラウド保存は実装していません。
  connect-src 'none' のContent Security Policyも含まれます。
・ブラウザー拡張機能やホストOSの挙動は、このページの制御範囲外です。
・ブラウザーのWebGL制限・無効化・file://制限によって表示できない場合があります。
・GUI実行、ブラウザー互換性試験、PDB表示・JSON保存再読込の実操作試験は未実施。
  今回はbuild-onlyで、静的構文と資産・ライセンス・ZIP内容のみ確認しています。

ソースとライセンス
index.html / styles.css / app.js はそのまま編集できる未圧縮の全自作ソースです。
自作コードのBSD-3-Clause全文は本README末尾にあります。
3Dmol-min.jsは原3Dmol.js 2.5.5を無改変で同梱しています。
THIRD_PARTY_NOTICES.txtに収録した原34ファイルの全文には、原BSD/MIT/Zlib全文、
GLmolのMIT選択、依存ライセンスと必要なzlib由来ソースを含めています。
ヘッダーだけのライセンスで代用していません。著作権・免責を保持してください。
依存ライセンスの対応はTHIRD_PARTY_NOTICES.txtの原ATTRIBUTION_SOURCE_MAP.jsonと同全文の原資料を参照ください。
このZIP自体が自作コードのpreferred source packageを兼ねます。
第三者ライブラリ全体の未圧縮開発ソースを同梱したという主張はしません。

このパッケージにMicrosoft、科学SDK、モデル重み、サンプルPDBは含みません。
配布形式: RFD4-Browser-Development-Preview.zip

## License

自作HTML/CSS/JSには次のBSD-3-Clauseが適用されます。第三者原物は`THIRD_PARTY_NOTICES.txt`の個別条件を保持します。

```text
BSD 3-Clause License

Copyright (c) 2026, RFD4-MRPG contributors
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

Third-party models and integrations retain their own licenses and notices;
see docs/LICENSE-* and docs/upstream-pins.json.
```
