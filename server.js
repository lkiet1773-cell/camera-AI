const http = require('http');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = process.env.PORT || 3000;
// Đổi mật khẩu mặc định này hoặc thiết lập biến môi trường AUTH_TOKEN trên Render
const AUTH_TOKEN = process.env.AUTH_TOKEN || 'ohstem123456';

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

let espSocket = null;
const viewers = new Set();

function syncEspStreaming() {
  if (espSocket && espSocket.readyState === WebSocket.OPEN) {
    espSocket.send(viewers.size > 0 ? 'START' : 'STOP');
  }
}

function broadcastStatus() {
  const payload = JSON.stringify({
    type: 'status',
    online: Boolean(espSocket && espSocket.readyState === WebSocket.OPEN),
    viewers: viewers.size
  });
  for (const client of viewers) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

// Giao diện xem camera tối ưu cho điện thoại
app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ESP32-S3 Camera Giám Sát</title>
  <style>
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; background: #0f172a; color: #f8fafc; display: flex; justify-content: center; padding: 16px; }
    .card { width: 100%; max-width: 680px; background: #1e293b; border-radius: 14px; padding: 16px; box-shadow: 0 10px 25px rgba(0,0,0,0.4); }
    .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 8px; }
    .badge { padding: 4px 10px; border-radius: 999px; font-size: 13px; font-weight: 600; background: #ef4444; }
    .badge.online { background: #22c55e; color: #052e16; }
    .video-box { width: 100%; aspect-ratio: 4/3; background: #020617; border-radius: 10px; overflow: hidden; display: flex; align-items: center; justify-content: center; }
    img { width: 100%; height: 100%; object-fit: contain; display: none; }
    .placeholder { color: #94a3b8; font-size: 14px; text-align: center; padding: 16px; }
    .controls { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    input { flex: 1; min-width: 150px; padding: 10px 12px; border-radius: 8px; border: 1px solid #334155; background: #0f172a; color: #fff; }
    button { padding: 10px 14px; border: none; border-radius: 8px; background: #3b82f6; color: #fff; font-weight: 600; cursor: pointer; }
    button.secondary { background: #475569; }
    .meta { margin-top: 10px; font-size: 13px; color: #94a3b8; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h3 style="margin:0;">ESP32-S3 Live Cam</h3>
      <span id="statusBadge" class="badge">Chưa kết nối</span>
    </div>
    <div class="video-box">
      <img id="streamImg" alt="Live Stream" />
      <div id="placeholder" class="placeholder">Nhập mật khẩu và nhấn Kết nối</div>
    </div>
    <div class="controls">
      <input id="tokenInput" type="password" placeholder="Nhập mật khẩu..." />
      <button onclick="connect()">Kết nối</button>
      <button class="secondary" onclick="takeSnapshot()">Chụp ảnh</button>
    </div>
    <div class="meta">
      <span id="fpsText">FPS: 0</span>
      <span id="viewerText">Người xem: 0</span>
    </div>
  </div>
  <script>
    let ws = null, lastUrl = null, frames = 0;
    setInterval(() => {
      document.getElementById('fpsText').textContent = 'FPS: ' + frames;
      frames = 0;
    }, 1000);

    function connect() {
      const token = document.getElementById('tokenInput').value.trim();
      if (!token) return alert('Vui lòng nhập mật khẩu!');
      if (ws) ws.close();

      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(proto + '://' + location.host + '/viewer?token=' + encodeURIComponent(token));
      ws.binaryType = 'blob';

      ws.onopen = () => {
        document.getElementById('placeholder').textContent = 'Đã kết nối server, đang chờ ESP32-S3...';
      };

      ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          const msg = JSON.parse(event.data);
          if (msg.type === 'status') {
            const badge = document.getElementById('statusBadge');
            badge.textContent = msg.online ? 'Camera Online' : 'Camera Offline';
            badge.className = 'badge' + (msg.online ? ' online' : '');
            document.getElementById('viewerText').textContent = 'Người xem: ' + msg.viewers;
            if (!msg.online) {
              document.getElementById('streamImg').style.display = 'none';
              document.getElementById('placeholder').style.display = 'block';
              document.getElementById('placeholder').textContent = 'ESP32-S3 hiện đang ngoại tuyến';
            }
          }
          return;
        }
        const img = document.getElementById('streamImg');
        const url = URL.createObjectURL(event.data);
        img.src = url;
        img.style.display = 'block';
        document.getElementById('placeholder').style.display = 'none';
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        lastUrl = url;
        frames++;
      };

      ws.onclose = () => {
        const badge = document.getElementById('statusBadge');
        badge.textContent = 'Ngắt kết nối / Sai mật khẩu';
        badge.className = 'badge';
      };
    }

    function takeSnapshot() {
      if (!lastUrl) return alert('Chưa có hình ảnh!');
      const a = document.createElement('a');
      a.href = lastUrl;
      a.download = 'esp32s3_' + Date.now() + '.jpg';
      a.click();
    }
  </script>
</body>
</html>`);
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.searchParams.get('token') !== AUTH_TOKEN) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  if (url.pathname === '/esp32' || url.pathname === '/viewer') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, url.pathname);
    });
  } else {
    socket.destroy();
  }
});

wss.on('connection', (ws, pathname) => {
  if (pathname === '/esp32') {
    if (espSocket && espSocket.readyState === WebSocket.OPEN) espSocket.close();
    espSocket = ws;
    console.log('[ESP32-S3] Connected');
    broadcastStatus();
    syncEspStreaming();

    ws.on('message', (data, isBinary) => {
      if (!isBinary) return;
      for (const client of viewers) {
        // Chống trễ hình khi điện thoại dùng 4G sóng yếu
        if (client.readyState === WebSocket.OPEN && client.bufferedAmount < 120000) {
          client.send(data, { binary: true });
        }
      }
    });

    ws.on('close', () => {
      if (espSocket === ws) espSocket = null;
      console.log('[ESP32-S3] Disconnected');
      broadcastStatus();
    });
  } else if (pathname === '/viewer') {
    viewers.add(ws);
    broadcastStatus();
    syncEspStreaming();

    ws.on('close', () => {
      viewers.delete(ws);
      broadcastStatus();
      syncEspStreaming();
    });
  }
});

server.listen(PORT, () => console.log(`Server listening on port ${PORT}`));
