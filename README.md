# 五子棋網路對戰部署說明

這個版本已改成 Node.js + Socket.IO 架構，可以部署成一個網站，讓玩家用房間代碼進行網路對戰。

## 本機執行

先安裝 Node.js 20 以上版本，然後在專案資料夾執行：

```bash
npm install
npm start
```

開啟：

```text
http://localhost:3000/
```

## 網路對戰使用方式

1. 玩家 A 開啟網站，選擇「網路模式」。
2. 玩家 A 按「建立」，系統會產生房間代碼，玩家 A 是黑子。
3. 玩家 B 開啟同一個網站，選擇「網路模式」。
4. 玩家 B 輸入房間代碼後按「加入」，玩家 B 是白子。
5. 雙方輪流下棋，棋步會即時同步。

## Render 部署

這個專案已包含 `render.yaml`，可以直接用 Render 部署。

1. 把專案推到 GitHub。
2. 到 Render 建立新的 Web Service。
3. 選擇這個 GitHub repo。
4. Build Command 使用：

```bash
npm install
```

5. Start Command 使用：

```bash
npm start
```

6. 部署完成後，把 Render 提供的網址分享給朋友。

## 目前網路對戰版本範圍

- 支援建立房間、加入房間、黑白雙方同步落子。
- 支援 Free style / Renju style。
- 伺服器會驗證輪到誰、位置是否可下、勝負是否成立。
- 房間狀態目前存在伺服器記憶體中，伺服器重啟後房間會消失。
- 第一版沒有登入、排行榜、永久棋譜。

## 檔案說明

- `server.js`：Node.js + Socket.IO 對戰伺服器。
- `game.js`：前端遊戲邏輯、AI、網路同步。
- `index.html`：遊戲畫面。
- `styles.css`：遊戲樣式與勝利應援動畫。
- `assets/cheer-motion.png`：勝利應援舞輪播素材。
