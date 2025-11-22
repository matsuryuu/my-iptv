const express = require('express');
const path = require('path');

const app = express();

// Render 用を想定して、PORT は環境変数優先
const PORT = process.env.PORT || 10000;

// public フォルダをそのまま静的配信
app.use(express.static(path.join(__dirname, 'public')));

// 動作確認用のシンプルなエンドポイント
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.listen(PORT, () => {
  console.log(`IPTV server listening on port ${PORT}`);
});
