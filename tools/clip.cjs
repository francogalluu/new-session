// Frame-exact clip segment with sound: node tools/clip.cjs name estado/camara seconds [w] [h] [actions.json] [query]
// actions: [[second, "js run in the page with g = game"], ...]. Sound is rendered offline from the very same snapshots and one-shots.
const { open } = require('./captura.cjs'), fs = require('fs'), { spawnSync } = require('child_process'); const FPS = 24;
(async () => {
  const [name, where, sec, w = 960, h = 540, acts = '[]', query = 'webgl=1&limpio=1&calidad=media'] = process.argv.slice(2), [estado, camara] = where.split('/'), dir = `/tmp/asador-clip-${name}`, A = JSON.parse(acts), t0 = Date.now();
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync('shots', { recursive: true });
  const { b, p } = await open(query, +w, +h);
  await p.evaluate(async ([e, c]) => {
    const a = window.asador; await a.preset(e); if (a.game.phase === 'titulo') { a.game.phase = 'previa'; a.game.view3 = c; } a.camera(c); window.REC = { snaps: [], shots: [], lis: [], n: -1 };
    a.game.audio = { play: (...q) => { if (REC.n >= 0) REC.shots.push([REC.n, q]); }, setListener: (...q) => { if (REC.n >= 0) REC.lis[REC.n] = q; }, update() {}, setVolume() {}, setMuted() {}, resume() {} };
  }, [estado, camara]);
  const N = Math.round(+sec * FPS); for (let i = 0; i < 3; i++) await p.evaluate(() => window.asador.frame(1 / 24)); console.log(name, 'listo', ((Date.now() - t0) / 1000).toFixed(0) + 's');
  for (let i = 0; i < N; i++) {
    for (const [s, js] of A) if (Math.round(s * FPS) === i) await p.evaluate(async (js) => { await new Function("g", "a", "return (async () => {" + js + "})()")(window.asador.game, window.asador); }, js);
    await p.evaluate(async ([i, dt]) => {
      REC.n = i; const g = window.asador.game, up = g.update; g.update = function (d, s, f) { if (f) REC.snaps.push({ ...s, embers: new Float32Array(0), heat: new Float32Array(0), skinA: new Uint8Array(0), skinB: new Uint8Array(0), gridFlux: s.gridFlux.slice(), events: [...s.events] }); return up.call(this, d, s, f); }; await window.asador.frame(dt); g.update = up;
    }, [i, 1 / FPS]);
    await p.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.png`, timeout: 60000 }); if (i % 24 === 23) console.log(name, i + 1, '/', N, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  const pcm = await p.evaluate(async ([n, fps]) => {
    const { AudioEngine } = await import('/src/audio/engine.ts'), sr = 48000, ctx = new OfflineAudioContext(2, Math.ceil((n / fps) * sr), sr), e = new AudioEngine(ctx);
    for (let i = 0; i < n; i++) { const t = i / fps; if (REC.lis[i]) e.setListener(...REC.lis[i], t); if (REC.snaps[i]) e.update(REC.snaps[i], t); for (const [k, q] of REC.shots) if (k === i) { const a = [...q]; while (a.length < 5) a.push(undefined); a[4] ??= 0.8; a[5] = t; e.play(...a); } }
    const buf = await ctx.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), o = new Int16Array(L.length * 2); let pk = 0; for (let i = 0; i < L.length; i++) { pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); o[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; o[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
    let s = ''; const u = new Uint8Array(o.buffer); for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return { b: btoa(s), pk, shots: REC.shots.map((x) => x[1][0]) };
  }, [N, FPS]);
  fs.writeFileSync(`${dir}/a.pcm`, Buffer.from(pcm.b, 'base64')); await b.close(); console.log(name, 'pico', pcm.pk.toFixed(3), 'sonidos', [...new Set(pcm.shots)].join(','));
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${dir}/%04d.png`, '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', `${dir}/a.pcm`, '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', `shots/clip_${name}.mp4`], { stdio: 'inherit' }); console.log(name, 'mp4', r.status, ((Date.now() - t0) / 1000).toFixed(0) + 's');
})().catch((e) => { console.error('CLIP FALLO', e.message.slice(0, 500)); process.exit(1); });
