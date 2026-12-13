※AssemblyFlowは生成AI(gemini)を使って作られました。

# AssemblyFlow

**Minecraft Modpack 向けの工場ライン・レシピ工程設計ツール（Tauri + React）**  
ゲーム内のコンパニオンMod **AssemblyFlow Bridge** と連携し、Modpack内の全アイテム・流体・ガス・タグ・レシピデータを自動取得して、視覚的な生産フローチャートを作成・管理できます。

*(A visual production-line and recipe flowchart planner for Minecraft Modpacks. Syncs directly with the **AssemblyFlow Bridge** companion mod to import items, fluids, gases, tags, and recipes.)*

---

## 主な機能 / Features

- **ゲーム内データ自動同期 / Live Registry & Recipe Sync**  
  起動中の Minecraft（`AssemblyFlow Bridge` 導入済み）からアイテム・液体・ガス・タグ・機械タイプ・全レシピと実テクスチャをワンクリックで同期・キャッシュします。
- **JEI / REI ライクなレシピ検索 & 自動接続 / Recipe Lookup & Auto-Connect**  
  スロットにカーソルを合わせて `R`（レシピ検索）・`U`（使い道検索）で関連工程を即座に配置・置換できます。複数ノードを選択して `Ctrl + L` で入出力を自動接続します。
- **ライン整理・図解ツール / Visual Organization Tools**  
  - **グループ枠 (`Alt + G`)**・**付箋メモ (`Alt + M`)**・**画像貼り付け (`Ctrl + V`)**
  - **階層自動整列 (`Alt + L`)** と調整可能な方眼グリッド（8px / 16px / 32px / 64px / OFF）
  - **キャンバス内検索 (`Ctrl + F`)**・**Undo / Redo (`Ctrl + Z` / `Ctrl + Y`)**・**3秒自動保存**
- **カスタム要素・機械の追加 / Custom Items, Tags & Recipe Types**  
  Modpack 独自のレシピや未実装要素も、カスタムテクスチャ（PNG/JPEG/WebP）付きで独自追加・保存できます。
- **高精細 PNG エクスポート / High-Res PNG Export**  
  設計した工程ライン全体を 2x 解像度の PNG 画像としてワンクリックで書き出せます。
- **マルチタブ・多言語対応 / Multi-Tab & Bilingual UI**  
  1つの Modpack プロジェクト内に複数の工程タブを作成でき、日本語・英語の切り替えやキーバインドのカスタマイズに対応しています。

---

## 導入・使い方 / Getting Started

### 1. ダウンロード / Download
[Releases](https://github.com/kokeyan/AssemblyFlow/releases) ページから以下の2つをダウンロードします：
1. **AssemblyFlow 本体**（Windows 用 `.exe` / インストーラー）
2. **AssemblyFlow Bridge**（Minecraft Forge 用 `.jar`）

### 2. セットアップ / Setup
1. `assemblyflow_bridge-*.jar` を Minecraft の `mods` フォルダに入れて起動し、ワールドに入ります。
2. AssemblyFlow アプリを起動し、新規プロジェクトを作成して同期を実行します。
3. 左サイドバーからアイテムや機械をキャンバスへドラッグ＆ドロップして工程を組み立てます。

---

## デフォルトのショートカットキー / Default Keybinds

上部ツールバーの **「キー設定」** からすべて自由にカスタマイズできます。

| 操作 / Action | デフォルトキー / Default |
| :--- | :--- |
| レシピ検索（ホバー中 / `Shift` 併用で新規配置） | `R` |
| 使い道検索（ホバー中） | `U` |
| 選択ノードを一括自動接続 | `Ctrl + L` |
| ノード階層を自動整列 | `Alt + L` |
| グループ枠を追加 | `Alt + G` |
| 付箋メモを追加 | `Alt + M` |
| キャンバス内ノード検索 | `Ctrl + F` |
| 工程ラインを保存 | `Ctrl + S` |
| 元に戻す / やり直し | `Ctrl + Z` / `Ctrl + Y` |
| コピー / 切り取り / 貼り付け（画像も対応） | `Ctrl + C` / `Ctrl + X` / `Ctrl + V` |

---

## リポジトリ構成 / Repository Structure

- **`main` ブランチ:** AssemblyFlow デスクトップアプリ本体（Tauri / Rust / React / TypeScript）
- **`bridge` ブランチ:** Minecraft 用コンパニオンMod `AssemblyFlow Bridge`（Java / Forge）

---

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
