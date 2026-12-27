import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

interface ClipTheme {
  id: string;
  title: string;
  subtitle: string;
  primary: string;
  secondary: string;
  bg1: string;
  bg2: string;
  freqBase: number;
}

const THEMES: ClipTheme[] = [
  {
    id: 'clip-1',
    title: 'NEON PULSE 128 BPM',
    subtitle: '@valeria.beats · Live Modular Synth',
    primary: '#00f2ea',
    secondary: '#ff2d55',
    bg1: '#070913',
    bg2: '#1a0b2e',
    freqBase: 220,
  },
  {
    id: 'clip-2',
    title: 'CYBER SUNSET REEL',
    subtitle: '@mateo.visuals · 9:16 Anamorphic Grade',
    primary: '#f97316',
    secondary: '#ec4899',
    bg1: '#0f0718',
    bg2: '#2a1025',
    freqBase: 261.63,
  },
  {
    id: 'clip-3',
    title: 'URBAN GROOVE SESSION',
    subtitle: '@camila.dance · Studio Freestyle',
    primary: '#22d3ee',
    secondary: '#a855f7',
    bg1: '#041019',
    bg2: '#160d2e',
    freqBase: 293.66,
  },
  {
    id: 'clip-4',
    title: 'SHADER WAVE LAB',
    subtitle: '@lucas.tech · Generative Audio-Reactive',
    primary: '#34d399',
    secondary: '#06b6d4',
    bg1: '#041311',
    bg2: '#081c29',
    freqBase: 329.63,
  },
  {
    id: 'clip-5',
    title: 'AFTERHOURS LO-FI TAPE',
    subtitle: '@valeria.beats · Followers Exclusive',
    primary: '#fb7185',
    secondary: '#38bdf8',
    bg1: '#120817',
    bg2: '#0b192c',
    freqBase: 196.0,
  },
];

async function generateDemoMedia() {
  const outDir = path.resolve(process.cwd(), 'public', 'demo');
  await fs.mkdir(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });

  await page.setContent(`
    <!DOCTYPE html>
    <html>
      <body style="margin:0;background:#000;overflow:hidden;">
        <canvas id="stage" width="540" height="960"></canvas>
        <script>
          window.recordClip = async function(cfg) {
            const canvas = document.getElementById('stage');
            const ctx = canvas.getContext('2d');
            const width = canvas.width;
            const height = canvas.height;

            function drawFrame(t) {
              const grad = ctx.createLinearGradient(0, 0, width, height);
              grad.addColorStop(0, cfg.bg1);
              grad.addColorStop(1, cfg.bg2);
              ctx.fillStyle = grad;
              ctx.fillRect(0, 0, width, height);

              for (let i = 0; i < 4; i++) {
                const cx = width * 0.5 + Math.sin(t * 2.1 + i * 1.6) * 150;
                const cy = height * (0.28 + i * 0.14) + Math.cos(t * 1.8 + i) * 70;
                const radius = 130 + Math.sin(t * 3 + i) * 28;
                const orb = ctx.createRadialGradient(cx, cy, 8, cx, cy, radius);
                orb.addColorStop(0, (i % 2 === 0 ? cfg.primary : cfg.secondary) + '66');
                orb.addColorStop(1, 'transparent');
                ctx.fillStyle = orb;
                ctx.beginPath();
                ctx.arc(cx, cy, radius, 0, Math.PI * 2);
                ctx.fill();
              }

              ctx.strokeStyle = cfg.primary + '88';
              ctx.lineWidth = 3;
              const m = 34;
              const cLen = 28;
              ctx.beginPath();
              ctx.moveTo(m, m + cLen); ctx.lineTo(m, m); ctx.lineTo(m + cLen, m);
              ctx.moveTo(width - m - cLen, m); ctx.lineTo(width - m, m); ctx.lineTo(width - m, m + cLen);
              ctx.moveTo(m, height - m - cLen); ctx.lineTo(m, height - m); ctx.lineTo(m + cLen, height - m);
              ctx.moveTo(width - m - cLen, height - m); ctx.lineTo(width - m, height - m); ctx.lineTo(width - m, height - m - cLen);
              ctx.stroke();

              const pulse = 1 + Math.sin(t * 8) * 0.08;
              ctx.save();
              ctx.translate(width / 2, height * 0.44);
              ctx.scale(pulse, pulse);
              ctx.strokeStyle = cfg.primary;
              ctx.lineWidth = 4;
              ctx.beginPath();
              ctx.arc(0, 0, 96, 0, Math.PI * 2);
              ctx.stroke();

              ctx.strokeStyle = cfg.secondary;
              ctx.lineWidth = 3;
              ctx.beginPath();
              ctx.arc(0, 0, 68, t * 2, t * 2 + Math.PI * 1.35);
              ctx.stroke();
              ctx.restore();

              const barCount = 28;
              const barWidth = 10;
              const gap = 5;
              const totalW = barCount * (barWidth + gap);
              const startX = (width - totalW) / 2;
              for (let b = 0; b < barCount; b++) {
                const amp = 26 + Math.abs(Math.sin(t * 6.5 + b * 0.42)) * 84 + Math.abs(Math.cos(t * 4.2 - b * 0.25)) * 32;
                const x = startX + b * (barWidth + gap);
                const y = height * 0.64 - amp / 2;
                ctx.fillStyle = b % 2 === 0 ? cfg.primary : cfg.secondary;
                ctx.beginPath();
                ctx.roundRect(x, y, barWidth, amp, 5);
                ctx.fill();
              }

              ctx.fillStyle = '#ffffff';
              ctx.textAlign = 'center';
              ctx.font = 'bold 28px system-ui, sans-serif';
              ctx.fillText(cfg.title, width / 2, height * 0.2);

              ctx.fillStyle = '#cbd5e1';
              ctx.font = '500 17px system-ui, sans-serif';
              ctx.fillText(cfg.subtitle, width / 2, height * 0.24);

              ctx.fillStyle = cfg.primary;
              ctx.font = '600 14px monospace';
              ctx.fillText('PULSEREEL 9:16 STUDIO · ' + t.toFixed(1) + 's', width / 2, height * 0.78);
            }

            drawFrame(0.6);
            const posterDataUrl = canvas.toDataURL('image/png');

            const canvasStream = canvas.captureStream(24);
            const audioCtx = new AudioContext();
            const dest = audioCtx.createMediaStreamDestination();
            const gain = audioCtx.createGain();
            gain.gain.value = 0.08;
            gain.connect(dest);

            const osc = audioCtx.createOscillator();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(cfg.freqBase, audioCtx.currentTime);
            osc.frequency.setValueAtTime(cfg.freqBase * 1.25, audioCtx.currentTime + 0.75);
            osc.frequency.setValueAtTime(cfg.freqBase * 1.5, audioCtx.currentTime + 1.5);
            osc.frequency.setValueAtTime(cfg.freqBase * 1.25, audioCtx.currentTime + 2.25);
            osc.connect(gain);
            osc.start();

            const combined = new MediaStream([
              ...canvasStream.getVideoTracks(),
              ...dest.stream.getAudioTracks(),
            ]);

            const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
              ? 'video/webm;codecs=vp8,opus'
              : 'video/webm';

            const recorder = new MediaRecorder(combined, {
              mimeType,
              videoBitsPerSecond: 420000,
            });

            const chunks = [];
            recorder.ondataavailable = function(e) {
              if (e.data.size > 0) chunks.push(e.data);
            };

            const startMs = performance.now();
            let rafId = 0;
            function loop() {
              const elapsed = (performance.now() - startMs) / 1000;
              drawFrame(elapsed);
              rafId = requestAnimationFrame(loop);
            }

            const done = new Promise(function(resolve) {
              recorder.onstop = async function() {
                cancelAnimationFrame(rafId);
                osc.stop();
                await audioCtx.close();
                const blob = new Blob(chunks, { type: 'video/webm' });
                const buf = await blob.arrayBuffer();
                const bytes = new Uint8Array(buf);
                let binary = '';
                for (let i = 0; i < bytes.length; i++) {
                  binary += String.fromCharCode(bytes[i]);
                }
                resolve(btoa(binary));
              };
            });

            recorder.start(200);
            loop();
            await new Promise(function(r) { setTimeout(r, 2600); });
            recorder.stop();

            const videoBase64 = await done;
            return {
              posterBase64: posterDataUrl.replace(/^data:image\\/png;base64,/, ''),
              videoBase64: videoBase64,
            };
          };
        </script>
      </body>
    </html>
  `);

  for (const theme of THEMES) {
    console.log(`Generating 9:16 audiovisual clip & poster for ${theme.id}...`);
    const result = await page.evaluate(
      (cfg) =>
        (
          window as unknown as {
            recordClip: (c: ClipTheme) => Promise<{ posterBase64: string; videoBase64: string }>;
          }
        ).recordClip(cfg),
      theme,
    );

    await fs.writeFile(
      path.join(outDir, `${theme.id}.webm`),
      Buffer.from(result.videoBase64, 'base64'),
    );
    await fs.writeFile(
      path.join(outDir, `${theme.id}.png`),
      Buffer.from(result.posterBase64, 'base64'),
    );
  }

  await browser.close();
  console.log('All 5 vertical 9:16 demo videos and poster thumbnails generated in public/demo!');
}

generateDemoMedia().catch((err) => {
  console.error('Failed to generate demo media:', err);
  process.exit(1);
});
