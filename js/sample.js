// A procedurally drawn sample "photo" (an apple on a table) for trying the app.
export function makeSample() {
  const c = document.createElement('canvas');
  c.width = 800; c.height = 600;
  const g = c.getContext('2d');
  // wall + table
  let grd = g.createLinearGradient(0, 0, 0, 380);
  grd.addColorStop(0, '#dfe7ee'); grd.addColorStop(1, '#c9d4de');
  g.fillStyle = grd; g.fillRect(0, 0, 800, 380);
  grd = g.createLinearGradient(0, 380, 0, 600);
  grd.addColorStop(0, '#c89a6a'); grd.addColorStop(1, '#a8794c');
  g.fillStyle = grd; g.fillRect(0, 380, 800, 220);
  // shadow
  g.fillStyle = 'rgba(60,35,15,.35)';
  g.beginPath(); g.ellipse(410, 505, 170, 30, 0, 0, Math.PI * 2); g.fill();
  // apple body
  const body = new Path2D();
  body.moveTo(400, 200);
  body.bezierCurveTo(470, 150, 590, 180, 580, 330);
  body.bezierCurveTo(572, 440, 490, 520, 430, 500);
  body.bezierCurveTo(415, 495, 385, 495, 370, 500);
  body.bezierCurveTo(310, 520, 228, 440, 220, 330);
  body.bezierCurveTo(210, 180, 330, 150, 400, 200);
  grd = g.createRadialGradient(330, 270, 20, 400, 340, 230);
  grd.addColorStop(0, '#ff6b5e'); grd.addColorStop(0.45, '#d8261c'); grd.addColorStop(1, '#7d0f0c');
  g.fillStyle = grd; g.fill(body);
  // highlight
  g.fillStyle = 'rgba(255,255,255,.35)';
  g.beginPath(); g.ellipse(310, 270, 28, 48, -0.5, 0, Math.PI * 2); g.fill();
  // stem
  g.strokeStyle = '#5a3412'; g.lineWidth = 14; g.lineCap = 'round';
  g.beginPath(); g.moveTo(400, 215); g.quadraticCurveTo(398, 160, 420, 120); g.stroke();
  // leaf
  g.fillStyle = '#3f9b2f';
  g.beginPath(); g.moveTo(415, 150);
  g.bezierCurveTo(450, 100, 520, 100, 545, 120);
  g.bezierCurveTo(515, 165, 455, 175, 415, 150); g.fill();
  g.strokeStyle = '#2b6e20'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(420, 150); g.quadraticCurveTo(480, 130, 540, 121); g.stroke();
  // light noise so it looks a bit like a photo
  const id = g.getImageData(0, 0, 800, 600);
  for (let i = 0; i < id.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 10;
    id.data[i] += n; id.data[i + 1] += n; id.data[i + 2] += n;
  }
  g.putImageData(id, 0, 0);
  return c;
}
