"use strict";
(() => {
  const SCHEMA = "rfd4.planning-structure-preview/1";
  const MAX_PDB = 8 * 1024 * 1024;
  const MAX_JSON = 256 * 1024;
  const $ = (id) => document.getElementById(id);
  const fields = { name: $("project-name"), description: $("project-description"), mrpg_conditions: $("mrpg-conditions") };
  const limits = { name: 120, description: 12000, mrpg_conditions: 20000 };
  const styles = {
    cartoon: { cartoon: { color: "spectrum" } },
    stick: { stick: { radius: 0.18, colorscheme: "Jmol" } },
    line: { line: { colorscheme: "Jmol" } },
    sphere: { sphere: { scale: 0.32, colorscheme: "Jmol" } }
  };
  let viewer = null;
  let pdbLoad = 0;
  let jsonLoad = 0;
  let draftRevision = 0;
  let dirty = false;

  function status(id, text, kind = "") {
    const element = $(id);
    element.textContent = text;
    element.classList.remove("error", "success");
    if (kind) element.classList.add(kind);
  }
  function changed() {
    dirty = true;
    draftRevision += 1;
    $("draft-state").textContent = "変更あり · 未保存";
  }
  function exactKeys(value, keys) {
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
  }
  function readProject(value) {
    if (!exactKeys(value, ["schema", "project"]) || value.schema !== SCHEMA || !exactKeys(value.project, Object.keys(fields))) {
      throw new Error("このプレビュー専用の下書きJSONではありません。");
    }
    for (const key of Object.keys(fields)) {
      if (typeof value.project[key] !== "string" || value.project[key].length > limits[key]) {
        throw new Error("下書きの項目または文字数が形式に合いません。");
      }
    }
    return value.project;
  }
  function draftValue() {
    const project = {};
    for (const key of Object.keys(fields)) project[key] = fields[key].value;
    return readProject({ schema: SCHEMA, project });
  }
  function applyStyle() {
    if (!viewer) return;
    viewer.setStyle({}, styles[$("display-style").value]);
    viewer.render();
  }
  $("pdb-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const currentLoad = ++pdbLoad;
    try {
      if (!/\.(pdb|ent)$/i.test(file.name) || file.size === 0 || file.size > MAX_PDB) {
        throw new Error("空でないPDB / ENTファイル（8 MiB以下）を選択してください。");
      }
      status("pdb-status", "ローカルファイルを読み込んでいます…");
      const text = await file.text();
      if (currentLoad !== pdbLoad) return;
      if (text.includes("\0")) throw new Error("テキスト形式のPDBを選択してください。");
      const records = text.match(/^(ATOM  |HETATM)/gm);
      if (!records || records.length > 100000) throw new Error("1～100,000件のATOM / HETATMレコードが必要です。");
      if (!window.$3Dmol || typeof window.$3Dmol.createViewer !== "function") {
        throw new Error("同梱の3Dmolを読み込めません。ZIP全体を展開してindex.htmlを開いてください。");
      }
      // Replace the local canvas container; no model URL, download, callback
      // string, surface worker or remote lookup is accepted by this preview.
      const canvas = document.createElement("div");
      canvas.className = "molecule-canvas";
      $("structure-stage").replaceChildren(canvas);
      viewer = null;
      $("reset-view").disabled = true;
      const nextViewer = window.$3Dmol.createViewer(canvas, { backgroundColor: "#102330" });
      nextViewer.addModel(text, "pdb");
      nextViewer.setStyle({}, styles[$("display-style").value]);
      nextViewer.zoomTo();
      nextViewer.render();
      viewer = nextViewer;
      $("reset-view").disabled = false;
      status("pdb-status", file.name + " · " + records.length.toLocaleString() + " 原子レコード · ローカル表示", "success");
    } catch (error) {
      if (currentLoad === pdbLoad) status("pdb-status", "表示できませんでした: " + error.message, "error");
    } finally {
      event.target.value = "";
    }
  });
  $("display-style").addEventListener("change", () => {
    try { applyStyle(); } catch (error) { status("pdb-status", "表示変更に失敗しました: " + error.message, "error"); }
  });
  $("reset-view").addEventListener("click", () => {
    if (!viewer) return;
    try {
      $("display-style").value = "cartoon";
      viewer.setStyle({}, styles.cartoon);
      viewer.zoomTo();
      viewer.render();
    } catch (error) { status("pdb-status", "表示リセットに失敗しました: " + error.message, "error"); }
  });
  for (const field of Object.values(fields)) field.addEventListener("input", changed);
  $("save-draft").addEventListener("click", () => {
    try {
      const project = draftValue();
      const data = JSON.stringify({ schema: SCHEMA, project }, null, 2) + "\n";
      const url = URL.createObjectURL(new Blob([data], { type: "application/json;charset=utf-8" }));
      const anchor = document.createElement("a");
      const name = project.name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 60) || "rfd4-draft";
      anchor.href = url;
      anchor.download = name + ".rfd4-draft.json";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      // Browsers do not expose confirmation that a download reached the disk.
      // Never mark this draft as durably saved on a click acknowledgement.
      $("draft-state").textContent = "保存操作済み · ファイルを確認";
      status("draft-status", "JSONのダウンロードを開始しました。ブラウザーの保存先で実ファイルを確認してください。");
    } catch (error) { status("draft-status", "保存できませんでした: " + error.message, "error"); }
  });
  $("json-file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const currentLoad = ++jsonLoad;
    const originalRevision = draftRevision;
    try {
      if (file.size === 0 || file.size > MAX_JSON) throw new Error("空でない256 KiB以下の下書きJSONを選択してください。");
      const project = readProject(JSON.parse(await file.text()));
      if (currentLoad !== jsonLoad) return;
      if (draftRevision !== originalRevision) throw new Error("読込中にメモが編集されました。変更を確認してから再度開いてください。");
      if (dirty && !window.confirm("現在の下書きが置き換わります。保存先の実ファイルを確認済みですか？")) return;
      for (const key of Object.keys(fields)) fields[key].value = project[key];
      dirty = false;
      draftRevision += 1;
      $("draft-state").textContent = "JSONから読込";
      status("draft-status", file.name + " を読み込みました。構造の表示はPDBファイルから独立しています。", "success");
    } catch (error) { if (currentLoad === jsonLoad) status("draft-status", "読込できませんでした: " + error.message, "error"); }
    finally { event.target.value = ""; }
  });
  $("new-draft").addEventListener("click", () => {
    if (dirty && !window.confirm("下書きを空にします。保存先の実ファイルを確認済みですか？")) return;
    jsonLoad += 1;
    fields.name.value = "無題の設計メモ";
    fields.description.value = "";
    fields.mrpg_conditions.value = "";
    dirty = false;
    draftRevision += 1;
    $("draft-state").textContent = "新しい下書き";
    status("draft-status", "新しい下書きです。PDBの表示は変更していません。");
  });
  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });
})();
