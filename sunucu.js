// İsteğe bağlı küçük yerel sunucu: node sunucu.js  →  http://localhost:5173
// (index.html'e çift tıklamak da yeterli; mikrofon bazı tarayıcılarda yalnızca localhost'ta çalışır.)
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 5173;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(__dirname, path.normalize(p).replace(/^([\\/])+/, ''));
  if (!file.startsWith(__dirname)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Bulunamadı'); }
    res.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`Piksel Senfoni: http://localhost:${PORT}`));
