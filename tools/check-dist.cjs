// Before uploading the page: every file the game asks for must be in the folder that goes up.
// node tools/check-dist.cjs [dir] [--like dist]   (default dist). Exit 1 and a list when something is missing.
// --like: the folder must hold every file of that build too, byte for byte (the upload folder against the fresh build).
// Most model paths are built at run time (`models/people/${id}.glb`), so also watch the 404s that tools/captura.cjs prints during a real run.
const fs = require('fs'), path = require('path'), A = process.argv.slice(2), li = A.indexOf('--like'), like = li >= 0 ? path.resolve(A[li + 1]) : null, dir = path.resolve(A.find((a, i) => !a.startsWith('--') && (li < 0 || i !== li + 1)) || 'dist');
const files = []; (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push(path.relative(dir, p).split(path.sep).join('/')); } })(dir);
const have = new Set(files), want = new Map(), RX = /(?:^|["'`(\/\s])((?:assets|models|env|vfx|audio|fonts)\/[A-Za-z0-9_\-./]+\.(?:js|css|glb|gltf|bin|jpe?g|png|webp|hdr|json|ktx2|ogg|mp3|wav|woff2?))/g;
for (const f of files) if (/\.(html|js|css|json|gltf)$/.test(f)) { const t = fs.readFileSync(path.join(dir, f), 'utf8'); for (const m of t.matchAll(RX)) { const r = m[1].replace(/^\.\//, ''); if (!want.has(r)) want.set(r, f); } for (const m of t.matchAll(/["'`](worker-[A-Za-z0-9_-]+\.js)["'`]/g)) want.set('assets/' + m[1], f); }
// gltf files name their buffers and images relative to themselves
for (const f of files) if (f.endsWith('.gltf')) { try { const g = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); for (const u of [...(g.buffers || []), ...(g.images || [])].map((x) => x.uri).filter((u) => u && !u.startsWith('data:'))) want.set(path.posix.join(path.posix.dirname(f), u), f); } catch { /* not json */ } }
const missing = [...want].filter(([r]) => !have.has(r));
if (like) { const walk = (d, out = []) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p, out); else out.push(p); } return out; }; for (const p of walk(like)) { const r = path.relative(like, p).split(path.sep).join('/'); if (!have.has(r)) missing.push([r, 'the build']); else if (!fs.readFileSync(p).equals(fs.readFileSync(path.join(dir, r)))) missing.push([r + ' (different bytes)', 'the build']); } }
console.log(`${files.length} files, ${want.size} named by the game, ${missing.length} missing`);
for (const [r, by] of missing) console.log('  MISSING', r, '(named in', by + ')');
process.exit(missing.length ? 1 : 0);
