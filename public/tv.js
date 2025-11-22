//
// ===============================
//  IPTV VIEWER – tv.js（統合修正版）
// ===============================
//

// プレイリストのプリセットURL
const PLAYLIST_URLS = {
  // 日本ソースいろいろ
  jp_takelab: "https://raw.githubusercontent.com/take2560/takelab/main/jp.m3u",
  jp_muzipacdn: "https://raw.githubusercontent.com/muzipacdn/Japan-IPTV/main/jp.m3u",
  jp_luongz: "https://raw.githubusercontent.com/luongz/Japan-IPTV/main/jp.m3u",
  jp_iptvorg: "https://iptv-org.github.io/iptv/countries/jp.m3u",

  // 台湾・全世界（従来どおり）
  tw: "https://iptv-org.github.io/iptv/countries/tw.m3u",
  world: "https://iptv-org.github.io/iptv/index.m3u"
};

// DOM要素
const playlistSelect = document.getElementById("playlist-select");
const customUrlInput = document.getElementById("custom-playlist-url");
const loadPlaylistBtn = document.getElementById("load-playlist-btn");
const channelListEl = document.getElementById("channel-list");
const videoEl = document.getElementById("video-player");
const fullscreenBtn = document.getElementById("fullscreen-btn");
const currentChannelLabel = document.getElementById("current-channel-label");

// マイチャンネル関連のDOM
const myChannelNameInput = document.getElementById("my-channel-name");
const myChannelUrlInput = document.getElementById("my-channel-url");
const addMyChannelBtn = document.getElementById("add-my-channel-btn");
const myChannelListEl = document.getElementById("my-channel-list");

// チャンネル検索用
const channelFilterInput = document.getElementById("channel-filter");

// 現在の HLS インスタンス
let hls = null;

// マイチャンネル一覧（ブラウザに保存もする）
let myChannels = [];
const MY_CHANNELS_STORAGE_KEY = "my_iptv_channels_v1";

// 現在読み込んでいるプレイリスト情報
let currentChannels = [];        // いまのチャンネル一覧
let currentPlaylistUrl = null;   // いま使っているプレイリストURL
let lastChannel = null;          // 最後に再生しようとしたチャンネル
let isRetryingOnError = false;   // エラー時の再試行中フラグ
let loadingTimeoutId = null;     // 再生待ちタイムアウト用

// -----------------------------
//  プレイリスト読み込み
// -----------------------------
async function loadPlaylist(url) {
  channelListEl.innerHTML = "読み込み中…";

  try {
    const res = await fetch(url);
    const text = await res.text();

    const channels = parseM3U(text);

    // ここで「今のプレイリスト情報」を記録しておく
    currentChannels = channels;
    currentPlaylistUrl = url;

    renderChannelList(channels);
  } catch (e) {
    console.error(e);
    channelListEl.innerHTML = "プレイリストの読み込みに失敗しました。";
  }
}

// -----------------------------
//  マイチャンネル表示・保存関連
// -----------------------------
function saveMyChannelsToStorage() {
  try {
    localStorage.setItem(
      MY_CHANNELS_STORAGE_KEY,
      JSON.stringify(myChannels)
    );
  } catch (e) {
    console.warn("マイチャンネルの保存に失敗:", e);
  }
}

function loadMyChannelsFromStorage() {
  try {
    const raw = localStorage.getItem(MY_CHANNELS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      myChannels = parsed;
    }
  } catch (e) {
    console.warn("マイチャンネルの読み込みに失敗:", e);
  }
}

function renderMyChannelList() {
  myChannelListEl.innerHTML = "";

  myChannels.forEach((ch, index) => {
    const item = document.createElement("div");
    item.className = "channel-item";

    // 行全体を横並びに
    item.style.display = "flex";
    item.style.justifyContent = "space-between";
    item.style.alignItems = "center";

    // 名前部分（クリックで再生）
    const nameSpan = document.createElement("span");
    nameSpan.textContent = ch.name || "(no name)";
    nameSpan.style.cursor = "pointer";
    nameSpan.addEventListener("click", () => {
      if (!ch.url) return;
      playChannel(ch.name, ch.url);
    });

    // 削除ボタン
    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "削除";
    deleteBtn.className = "secondary-button";
    deleteBtn.style.marginLeft = "8px";
    deleteBtn.style.flexShrink = "0";

    deleteBtn.addEventListener("click", (event) => {
      event.stopPropagation(); // 行クリックとバッティングしないように
      myChannels.splice(index, 1);
      saveMyChannelsToStorage();
      renderMyChannelList();
    });

    item.appendChild(nameSpan);
    item.appendChild(deleteBtn);
    myChannelListEl.appendChild(item);
  });
}

// -----------------------------
//  M3U パース処理
// -----------------------------
function parseM3U(text) {
  const lines = text.split("\n");

  const channels = [];
  let current = null;

  for (let line of lines) {
    line = line.trim();

    if (line.startsWith("#EXTINF")) {
      const namePart = line.split(",")[1] || "No Name";
      current = { name: namePart, url: "" };
    } else if (current && line && !line.startsWith("#")) {
      current.url = line;
      channels.push(current);
      current = null;
    }
  }

  return channels;
}

// -----------------------------
//  チャンネルリスト描画（検索フィルタ対応）
// -----------------------------
function renderChannelList(channels) {
  channelListEl.innerHTML = "";

  // フィルタ文字列
  const keyword = channelFilterInput.value.trim().toLowerCase();

  channels
    .filter((ch) => ch.name.toLowerCase().includes(keyword))
    .forEach((ch) => {
      const item = document.createElement("div");
      item.className = "channel-item";
      item.textContent = ch.name;

      item.addEventListener("click", () => {
        playChannel(ch.name, ch.url);
      });

      channelListEl.appendChild(item);
    });
}

// -----------------------------
//  動画再生処理（タイムアウト＆信号なし対応）
// -----------------------------
function playChannel(name, url) {
  // どのチャンネルを再生しようとしたか覚えておく
  lastChannel = { name, url };
  isRetryingOnError = false;

  // 以前のタイマーが残っていたら消す
  if (loadingTimeoutId) {
    clearTimeout(loadingTimeoutId);
    loadingTimeoutId = null;
  }

  // ラベルを「読み込み中」に
  currentChannelLabel.textContent = name + "（読み込み中…）";

  // HLS対応
  if (hls) {
    hls.destroy();
    hls = null;
  }

  if (Hls.isSupported()) {
    hls = new Hls();
    hls.loadSource(url);
    hls.attachMedia(videoEl);
  } else {
    videoEl.src = url;
  }

  // 再生を試みる
  videoEl.play().catch((err) => {
    console.warn("video play error:", err);
  });

  // 一定時間たっても再生状態にならなければ「信号なし」で諦める
  loadingTimeoutId = setTimeout(() => {
    loadingTimeoutId = null;

    // 十分なreadyStateになっていなければ「ダメ」とみなす
    if (videoEl.readyState < 2) {
      console.warn("タイムアウト：信号なしと判断します:", name);

      // 再生を止めてプレイヤーをリセット
      try {
        videoEl.pause();
        videoEl.removeAttribute("src");
        videoEl.load();
      } catch (e) {
        console.warn("動画リセット中にエラー:", e);
      }

      if (hls) {
        try {
          hls.destroy();
        } catch (e) {
          console.warn("HLS destroy中にエラー:", e);
        }
        hls = null;
      }

      currentChannelLabel.textContent = name + "（信号なし・再生不可）";
    }
  }, 7000); // 7秒くらい待ってダメなら諦める（お好みで調整OK）
}

// -----------------------------
//  再生エラー時：プレイリストを再取得してリトライ
// -----------------------------
async function reloadPlaylistAndRetry(channelName) {
  if (!currentPlaylistUrl) {
    console.warn("プレイリストURLが不明なのでリトライできません");
    isRetryingOnError = false;
    return;
  }

  channelListEl.innerHTML = "再試行中…";

  try {
    const res = await fetch(currentPlaylistUrl);
    const text = await res.text();

    const channels = parseM3U(text);
    currentChannels = channels;

    // チャンネル一覧も更新しておく
    renderChannelList(channels);

    // 同じ名前のチャンネルを探す
    const found = channels.find((ch) => ch.name === channelName);

    if (found) {
      console.log("更新されたプレイリストからチャンネル再試行:", found);
      lastChannel = found;
      playChannel(found.name, found.url);
    } else {
      currentChannelLabel.textContent =
        channelName + "（更新後プレイリストに見つかりません）";
    }
  } catch (e) {
    console.error("プレイリスト再取得中にエラー:", e);
    currentChannelLabel.textContent =
      channelName + "（プレイリストの再取得に失敗しました）";
  } finally {
    isRetryingOnError = false;
  }
}

// -----------------------------
//  UIイベント登録
// -----------------------------
loadPlaylistBtn.addEventListener("click", () => {
  const preset = playlistSelect.value;
  const url = PLAYLIST_URLS[preset];

  const custom = customUrlInput.value.trim();
  if (custom.length > 0) {
    loadPlaylist(custom);
  } else {
    loadPlaylist(url);
  }
});

fullscreenBtn.addEventListener("click", () => {
  if (videoEl.requestFullscreen) {
    videoEl.requestFullscreen();
  }
});

// マイチャンネル追加ボタン
addMyChannelBtn.addEventListener("click", () => {
  const name = myChannelNameInput.value.trim();
  const url = myChannelUrlInput.value.trim();

  if (!name || !url) {
    alert("チャンネル名とURLを入力してください。");
    return;
  }

  myChannels.push({ name, url });
  saveMyChannelsToStorage();
  renderMyChannelList();

  // 入力欄をクリア
  myChannelNameInput.value = "";
  myChannelUrlInput.value = "";
});

// チャンネル検索（入力のたびに再描画）
channelFilterInput.addEventListener("input", () => {
  renderChannelList(currentChannels);
});

// 再生が始まったらタイムアウト解除＆ラベル更新
videoEl.addEventListener("playing", () => {
  if (loadingTimeoutId) {
    clearTimeout(loadingTimeoutId);
    loadingTimeoutId = null;
  }

  if (lastChannel && lastChannel.name) {
    currentChannelLabel.textContent = lastChannel.name;
  }
});

// 動画再生エラー時の処理
videoEl.addEventListener("error", () => {
  // 再生エラー時はタイムアウトも解除
  if (loadingTimeoutId) {
    clearTimeout(loadingTimeoutId);
    loadingTimeoutId = null;
  }

  // すでにリトライ中なら何もしない（無限ループ防止）
  if (isRetryingOnError) {
    console.warn("すでにリトライ中のためスキップ");
    return;
  }

  // 再生しようとしたチャンネル情報がない場合も諦める
  if (!lastChannel || !lastChannel.name) {
    console.warn("lastChannel が不明のためリトライできません");
    return;
  }

  // プレイリストURLを知らない場合も諦める
  if (!currentPlaylistUrl) {
    console.warn("currentPlaylistUrl が不明のためリトライできません");
    return;
  }

  console.warn(
    "動画再生エラー発生。プレイリストを再取得してリトライします：",
    lastChannel.name
  );

  isRetryingOnError = true;
  reloadPlaylistAndRetry(lastChannel.name);
});

// ページ読み込み時にマイチャンネルを復元
window.addEventListener("load", () => {
  loadMyChannelsFromStorage();
  renderMyChannelList();
});
