# 寄信幫手

一個網頁查完台灣寄信要用的東西，也能裝到手機桌面當 App，離線可用。

- **查地址**：貼上中文地址，得到 3+3 郵遞區號、3+2 舊碼、英文地址。可一次貼很多行。
- **找郵筒**：全台郵筒和郵局地圖，可依地區、種類、路名篩選，也能找離自己最近的。郵局有營業時間和電話。
- **縮區號**：一碼一碼輸入郵遞區號，看地圖逐步縮小。可分享，例如 `#narrow-34`。

## 放上 GitHub Pages

1. 建一個新的 repository，把這個資料夾的全部內容推上去。
2. Settings → Pages → Source 選 **Deploy from a branch**，Branch 選 `main`、`/ (root)`。
3. 幾分鐘後開啟 `https://你的帳號.github.io/repository名稱/`。手機瀏覽器選「加到主畫面」就能當 App 用。

不需要建置步驟，也不需要 API 金鑰。在自己電腦上試：`python3 -m http.server`，再開 http://localhost:8000。

## 更新資料

GitHub Actions 每月自動執行 `scripts/update.sh`，資料有變才提交。也可以在 Actions 分頁手動執行。測試：`npm test`。改了 `index.html`、`app.js` 或 `engine.js` 之後，先執行 `node scripts/stamp.mjs` 再提交，已安裝的 App 才會自動更新。

## 資料來源與限制

| 內容 | 來源 |
| --- | --- |
| 3+3 郵遞區號 | 中華郵政，經 [t1ckbase/tw-zipcode-data](https://github.com/T1ckbase/tw-zipcode-data)（MIT）整理 |
| 3+2 舊碼 | 中華郵政 2023 年 8 月版，經 [recca0120/twzipcode](https://github.com/recca0120/twzipcode)（MIT）整理。已停止更新 |
| 英文地址 | 中華郵政路街中英對照 113/01 版，用 [menpai](https://github.com/sean1093/menpai)（MIT） |
| 郵筒 | 中華郵政[信筒（箱）設置地點](https://data.gov.tw/dataset/7964)，經 [js-taiwan-mailboxes-map](https://github.com/henryleeworld/js-taiwan-mailboxes-map) 整理 |
| 郵局 | 中華郵政[全國營業據點](https://data.gov.tw/dataset/5950) |
| 行政區界 | 內政部，經 [taiwan-atlas](https://github.com/dkaoster/taiwan-atlas)（MIT）整理 |
| 地名位置（補位） | 內政部[臺灣地區地名資料](https://data.gov.tw/dataset/53677)；仍查不到的用村里、同名設施、郵筒地址推估，畫面以空心圓表示 |
| 街道底圖、街道線形、地名位置 | © OpenStreetMap 貢獻者（ODbL），`data/streets/` 由 Geofabrik 台灣檔抽取 |

- 郵筒的更新速度取決於整理者，新設或撤除的郵筒可能還沒反映。
- 官方沒有公布每個 3+3 投遞段的地理範圍，所以「縮區號」是把該區號涵蓋的街道描出來：實線是整條路，虛線是只有部分門牌。OpenStreetMap 沒有的路名或地名無法標出。
- 不在英譯對照表的路名會用拼音推測，畫面上會標示。

玩法靈感：inuro 的 [しぼれ！郵便番号](https://zipcode.inuro.dev/)。本專案不是中華郵政官方服務。程式碼採 MIT 授權。
