// Offline smoke for src/vfx/smoke.ts: a small 3D gas solver (MAC grid, MacCormack advection, buoyancy, red-black SOR pressure).
// The smoke itself is carried on a grid twice as fine as the wind, so threads stay thin. Two shots:
//   columna  steady sheet off a hot patch (meat, logs): laminar threads that merge, curl and break up. Loops.
//   bocanada one short breath of smoke (fat on an ember): a stirred hot ball that rolls up and thins out. One shot, camera follows.
// g++ -O3 -march=native -fopenmp humo.cpp -o humo && ./humo columna out.raw [scale=1]      then humo_atlas.py packs it
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
using namespace std; typedef vector<float> F;
static float hsh(int a, int b, int c) { unsigned h = a * 374761393u + b * 668265263u + c * 2147483647u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; return (h & 0xffffff) / 16777216.f; }
static float vnoise(float x, float y, float z, int s) { int i = floorf(x), j = floorf(y), k = floorf(z); float u = x - i, v = y - j, w = z - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w); float r = 0; for (int c = 0; c < 8; c++) r += hsh(i + (c & 1) + s * 57, j + ((c >> 1) & 1) + s * 131, k + (c >> 2)) * ((c & 1) ? u : 1 - u) * (((c >> 1) & 1) ? v : 1 - v) * ((c >> 2) ? w : 1 - w); return r * 2 - 1; }
struct Grid { int x, y, z; F d; void init(int a, int b, int c) { x = a; y = b; z = c; d.assign((size_t)a * b * c, 0.f); } size_t at(int i, int j, int k) const { return i + (size_t)x * (j + (size_t)y * k); } float& operator()(int i, int j, int k) { return d[at(i, j, k)]; } float operator()(int i, int j, int k) const { return d[at(i, j, k)]; }
  float s(float a, float b, float c, float* lo = 0, float* hi = 0) const { a = min(max(a, 0.f), x - 1.001f); b = min(max(b, 0.f), y - 1.001f); c = min(max(c, 0.f), z - 1.001f); int i = a, j = b, k = c; float u = a - i, v = b - j, w = c - k; const float* p = &d[at(i, j, k)]; size_t X = x, Z = (size_t)x * y; float a0 = p[0], a1 = p[1], b0 = p[X], b1 = p[X + 1], c0 = p[Z], c1 = p[Z + 1], e0 = p[Z + X], e1 = p[Z + X + 1]; if (lo) { *lo = min(min(min(a0, a1), min(b0, b1)), min(min(c0, c1), min(e0, e1))); *hi = max(max(max(a0, a1), max(b0, b1)), max(max(c0, c1), max(e0, e1))); }
    float r0 = (a0 + (a1 - a0) * u) * (1 - v) + (b0 + (b1 - b0) * u) * v, r1 = (c0 + (c1 - c0) * u) * (1 - v) + (e0 + (e1 - e0) * u) * v; return r0 + (r1 - r0) * w; } };
int NX, NY, NZ; float H; Grid U, V, W, P, T, D, tU, tV, tW, tT, tD, h1, h2;
static inline void vel(float x, float y, float z, float& u, float& v, float& w) { u = U.s(x, y - .5f, z - .5f); v = V.s(x - .5f, y, z - .5f); w = W.s(x - .5f, y - .5f, z); }   // cell units
static inline void back(float& x, float& y, float& z, float q) { float u, v, w; vel(x, y, z, u, v, w); float a = x - .5f * q * u, b = y - .5f * q * v, c = z - .5f * q * w; vel(a, b, c, u, v, w); x -= q * u; y -= q * v; z -= q * w; }
// MacCormack for a grid whose samples sit at (i*m+ox, ...) coarse cells
static void carry(const Grid& A, Grid& O, float m, float ox, float oy, float oz, float q, bool sparse) {
  Grid &a = h1, &b = h2; a.x = b.x = O.x = A.x; a.y = b.y = O.y = A.y; a.z = b.z = O.z = A.z; if (a.d.size() < A.d.size()) { a.d.resize(A.d.size()); b.d.resize(A.d.size()); } O.d.resize(A.d.size());
  const int B = 8; int bx = (A.x + B - 1) / B, by = (A.y + B - 1) / B, bz = (A.z + B - 1) / B; vector<char> oc(bx * by * bz, 1);
  if (sparse) { vector<char> o1(bx * by * bz, 0);
#pragma omp parallel for schedule(dynamic, 1)
    for (int K = 0; K < bz; K++) for (int J = 0; J < by; J++) for (int I = 0; I < bx; I++) { float mx = 0; for (int k = K * B; k < min(A.z, K * B + B); k++) for (int j = J * B; j < min(A.y, J * B + B); j++) for (int i = I * B; i < min(A.x, I * B + B); i++) mx = max(mx, fabsf(A(i, j, k))); o1[I + bx * (J + by * K)] = mx > 2e-5f; }
    for (int K = 0; K < bz; K++) for (int J = 0; J < by; J++) for (int I = 0; I < bx; I++) { char r = 0; for (int k = max(0, K - 1); k <= min(bz - 1, K + 1); k++) for (int j = max(0, J - 1); j <= min(by - 1, J + 1); j++) for (int i = max(0, I - 1); i <= min(bx - 1, I + 1); i++) r |= o1[i + bx * (j + by * k)]; oc[I + bx * (J + by * K)] = r; } }
  auto run = [&](auto fn) {
#pragma omp parallel for schedule(dynamic, 1)
    for (int K = 0; K < bz; K++) for (int J = 0; J < by; J++) for (int I = 0; I < bx; I++) { bool on = oc[I + bx * (J + by * K)]; for (int k = K * B; k < min(A.z, K * B + B); k++) for (int j = J * B; j < min(A.y, J * B + B); j++) for (int i = I * B; i < min(A.x, I * B + B); i++) fn(i, j, k, on); } };
  const float r = 1 / m; auto pos = [&](int i, int j, int k, float& x, float& y, float& z) { x = i * m + ox; y = j * m + oy; z = k * m + oz; };
  run([&](int i, int j, int k, bool on) { if (!on) { a(i, j, k) = 0; return; } float x, y, z; pos(i, j, k, x, y, z); back(x, y, z, q); a(i, j, k) = A.s((x - ox) * r, (y - oy) * r, (z - oz) * r); });
  run([&](int i, int j, int k, bool on) { if (!on) { b(i, j, k) = 0; return; } float x, y, z; pos(i, j, k, x, y, z); back(x, y, z, -q); b(i, j, k) = a.s((x - ox) * r, (y - oy) * r, (z - oz) * r); });
  run([&](int i, int j, int k, bool on) { if (!on) { O(i, j, k) = 0; return; } float x, y, z, lo, hi; pos(i, j, k, x, y, z); back(x, y, z, q); A.s((x - ox) * r, (y - oy) * r, (z - oz) * r, &lo, &hi); O(i, j, k) = min(hi, max(lo, a(i, j, k) + .5f * (A(i, j, k) - b(i, j, k)))); });
}
static void project(int it) {
#pragma omp parallel for
  for (int k = 0; k < NZ; k++) for (int j = 0; j < NY; j++) for (int i = 0; i < NX; i++) tT(i, j, k) = U(i + 1, j, k) - U(i, j, k) + V(i, j + 1, k) - V(i, j, k) + W(i, j, k + 1) - W(i, j, k);
  size_t X = NX, Z = (size_t)NX * NY; const float om = 1.86f;   // open sides and top (p = 0), solid floor
  for (int n = 0; n < it * 2; n++)
#pragma omp parallel for
    for (int k = 0; k < NZ; k++) for (int j = 0; j < NY; j++) { size_t o = P.at(0, j, k); float* p = &P.d[o]; const float* d = &tT.d[o]; float dg = j == 0 ? 5.f : 6.f; for (int i = (j + k + n) & 1; i < NX; i += 2) { float s = (i ? p[i - 1] : 0) + (i < NX - 1 ? p[i + 1] : 0) + (j ? p[i - (long)X] : 0) + (j < NY - 1 ? p[i + X] : 0) + (k ? p[i - (long)Z] : 0) + (k < NZ - 1 ? p[i + Z] : 0); p[i] += om * ((s - d[i]) / dg - p[i]); } }
#pragma omp parallel for
  for (int k = 0; k <= NZ; k++) for (int j = 0; j <= NY; j++) for (int i = 0; i <= NX; i++) { auto pp = [&](int a, int b, int c) { return a < 0 || b < 0 || c < 0 || a >= NX || b >= NY || c >= NZ ? 0.f : P(a, b, c); };
      if (j < NY && k < NZ) U(i, j, k) -= pp(i, j, k) - pp(i - 1, j, k); if (i < NX && k < NZ) { if (j) V(i, j, k) -= pp(i, j, k) - pp(i, j - 1, k); } if (i < NX && j < NY) W(i, j, k) -= pp(i, j, k) - pp(i, j, k - 1); }
}
static void soften(Grid& g, float c) { tD.d.resize(max(tD.d.size(), g.d.size())); float* o = tD.d.data(); size_t X = g.x, Z = (size_t)g.x * g.y;
#pragma omp parallel for
  for (int k = 0; k < g.z; k++) for (int j = 0; j < g.y; j++) for (int i = 0; i < g.x; i++) { size_t q = g.at(i, j, k); float v = g.d[q]; o[q] = v + c * ((i ? g.d[q - 1] : v) + (i < g.x - 1 ? g.d[q + 1] : v) + (j ? g.d[q - X] : v) + (j < g.y - 1 ? g.d[q + X] : v) + (k ? g.d[q - Z] : v) + (k < g.z - 1 ? g.d[q + Z] : v) - 6 * v); }
  memcpy(g.d.data(), o, g.d.size() * 4); }
static float UP = .10f;   // hot air already comes up between the bars
struct Src { float x, z, r, q, f, ph; };
int main(int c, char** v) {
  const string shot = v[1]; const float sc = c > 3 ? atof(v[3]) : 1; const bool col = shot == "columna"; const float LX = col ? .72f : .56f, LY = col ? 1.20f : 1.12f, LZ = col ? .54f : .56f; H = .005f / sc; NX = lrintf(LX / H / 8) * 8; NY = lrintf(LY / H / 8) * 8; NZ = lrintf(LZ / H / 8) * 8;
  U.init(NX + 1, NY, NZ); V.init(NX, NY + 1, NZ); W.init(NX, NY, NZ + 1); P.init(NX, NY, NZ); T.init(NX, NY, NZ); tT.init(NX, NY, NZ); const int M = 2; D.init(NX * M, NY * M, NZ * M); fill(V.d.begin(), V.d.end(), UP);
  const float dt = 1 / 60.f, loop = 64 / 15.f; const int every = col ? 4 : 3, frames = col ? 78 : 64, pre = col ? lrintf((c > 4 ? atof(v[4]) : 5.f) * 60) : 0; const int FW = col ? 192 : 128, FH = col ? 320 : 128;
  vector<Src> S; if (col) { // uneven emission: a meat smokes at its edges, its ribs and where fat runs, never as one even plate
    const float s[][4] = {{-.135, .010, .013, 1.0}, {-.085, -.035, .010, .8}, {-.050, .030, .016, 1.1}, {-.005, -.012, .009, .7}, {.030, .038, .012, 1.0}, {.070, -.028, .015, 1.15}, {.118, .015, .011, .9}, {.150, -.012, .009, .6}}; int n = 0; for (auto& q : s) { S.push_back({q[0], q[1], q[2], q[3], (float)(1 + n % 3), n * 1.7f}); n++; } }
  FILE* o = fopen(v[2], "wb"); int head[4] = {frames, FW, FH, 6}; fwrite(head, 4, 4, o); F out((size_t)FW * FH * 6);
  fprintf(stderr, "%s %dx%dx%d, humo %dx%dx%d, %d pasos\n", shot.c_str(), NX, NY, NZ, D.x, D.y, D.z, pre + frames * every);
  float cy = .06f, hw = .06f;
  for (int st = 0, fr = 0; fr < frames; st++) {
    const float t = st * dt;
    // sources: smoke and heat laid into the bottom cells
#pragma omp parallel for
    for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) { float x = (i + .5f) * H - LX / 2, z = (k + .5f) * H - LZ / 2; if (col) { float r2 = x * x / (.17f * .17f) + z * z / (.07f * .07f), plate = 14 * exp(-r2 * r2); float h = plate; for (auto& s : S) { float d2 = ((x - s.x) * (x - s.x) + (z - s.z) * (z - s.z)) / (s.r * s.r * 2.2f); h += 38 * s.q * exp(-d2); } for (int j = 0; j < 2; j++) T(i, j, k) = max(T(i, j, k), h * (1 + .15f * vnoise(x * 30, t * 3, z * 30, 3))); }
}
#pragma omp parallel for
    for (int k = 0; k < D.z; k++) for (int i = 0; i < D.x; i++) { float h = H / M, x = (i + .5f) * h - LX / 2, z = (k + .5f) * h - LZ / 2, e = 0; if (col) { for (auto& s : S) { float am = 1 + .55f * sinf(6.2832f * s.f * t / loop + s.ph), d2 = ((x - s.x) * (x - s.x) + (z - s.z) * (z - s.z)) / (s.r * s.r); e += s.q * am * exp(-d2 * d2); } float r2 = x * x / (.165f * .165f) + z * z / (.066f * .066f); e += .16f * exp(-r2 * r2 * r2) * (1 + .8f * vnoise(x * 45, t * 2.2f, z * 45, 9)); }
      for (int j = 0; j < 3; j++) D(i, j, k) = max(D(i, j, k), e); }
    // forces: buoyancy, faint restless air, a sponge near the top
#pragma omp parallel for
    for (int k = 0; k < NZ; k++) for (int j = 1; j < NY; j++) for (int i = 0; i < NX; i++) { float th = .5f * (T(i, j, k) + T(i, j - 1, k)); V(i, j, k) += dt * 9.8f * th / 320.f; }
    if (!col && !st) { // a lumpy ball of hot smoke, already stirred: what fat makes when it hits an ember
      auto ball = [&](float x, float y, float z) { x -= LX / 2; y -= .075f; z -= LZ / 2; float r = sqrtf(x * x + y * y * 1.3f + z * z) / .036f + .55f * vnoise(x * 42, y * 42, z * 42, 5) + .30f * vnoise(x * 90, y * 90, z * 90, 6); return max(0.f, min(1.f, (1.f - r) * 3)); };
#pragma omp parallel for
      for (int k = 0; k < D.z; k++) for (int j = 0; j < D.y; j++) for (int i = 0; i < D.x; i++) { float h = H / M, x = (i + .5f) * h, y = (j + .5f) * h, z = (k + .5f) * h; D(i, j, k) = ball(x, y, z) * (1 + .7f * vnoise(x * 120, y * 120, z * 120, 8)); }
#pragma omp parallel for
      for (int k = 0; k < NZ; k++) for (int j = 0; j < NY; j++) for (int i = 0; i < NX; i++) { float x = (i + .5f) * H, y = (j + .5f) * H, z = (k + .5f) * H, b = ball(x, y, z); T(i, j, k) = 95 * b; U(i, j, k) = .75f * b * vnoise(x * 48, y * 48, z * 48, 51); V(i, j, k) += .75f * b * vnoise(x * 48, y * 48, z * 48, 52); W(i, j, k) = .75f * b * vnoise(x * 48, y * 48, z * 48, 53); } }
#pragma omp parallel for
    for (int k = 0; k < NZ; k++) for (int j = 0; j < NY; j++) for (int i = 0; i < NX; i++) { float x = i * H, y = j * H, z = k * H, a = (col ? .36f : .2f) * min(1.f, .15f + y * 5), b = col ? .15f * min(1.f, y * 3) : 0; U(i, j, k) += dt * (a * vnoise(x * 13, y * 13 - t * 3, z * 13 + t * .7f, 21) + b * vnoise(x * 2, y * 2 - t * .9f, t * .5f, 71)); W(i, j, k) += dt * (a * vnoise(x * 13 + 40, y * 13 - t * 3, z * 13 + t * .7f, 33) + b * vnoise(x * 2, y * 2 - t * .9f, t * .5f, 83)); }
#pragma omp parallel for
    for (int k = 0; k <= NZ; k++) for (int j = 0; j <= NY; j++) for (int i = 0; i <= NX; i++) { float e = min(min(i, NX - i), min(k, NZ - k)) * H, s = max(max(0.f, 1 - e / .05f), max(0.f, (j * H - (LY - .10f)) / .10f)) * dt * 6; if (s <= 0) continue; if (j < NY && k < NZ) U(i, j, k) *= 1 - s; if (i < NX && j < NY) W(i, j, k) *= 1 - s; if (i < NX && k < NZ && e < .05f) V(i, j, k) += (UP - V(i, j, k)) * s; }
    project(26);
    const float q = dt / H; { static Grid n1, n2, n3; carry(U, n1, 1, 0, .5f, .5f, q, false); carry(V, n2, 1, .5f, 0, .5f, q, false); carry(W, n3, 1, .5f, .5f, 0, q, false); static Grid n4, n5; carry(T, n4, 1, .5f, .5f, .5f, q, true); const float m = 1.f / M; carry(D, n5, m, m * .5f, m * .5f, m * .5f, q, true); U.d.swap(n1.d); V.d.swap(n2.d); W.d.swap(n3.d); T.d.swap(n4.d); D.d.swap(n5.d); }
    const float nu = 1.7e-5f * dt / (H * H); soften(U, nu); soften(V, nu); soften(W, nu); soften(T, nu * 1.4f); for (int i = 0; i < NX; i++) for (int k = 0; k < NZ; k++) V(i, 0, k) = UP;
    if (st < pre || (st - pre) % every) { if (st % 30 == 0) { float mv = 0; for (float a : V.d) mv = max(mv, a); fprintf(stderr, "t %.2f  sube %.2f m/s\n", t, mv); } continue; }
    // the picture: optical depth, light that arrives from the right, the left and above, and the drift of the gas in picture widths
    float x0 = -LX / 2, x1 = LX / 2, y0 = 0, y1 = LY; if (!col) { double m = 0, my = 0; for (int k = 0; k < D.z; k += 2) for (int j = 0; j < D.y; j++) for (int i = 0; i < D.x; i += 2) { double d = D(i, j, k); d *= d; m += d; my += d * j; } float yy = m > 0 ? my / m * H / M : .05f; double s2 = 0; for (int k = 0; k < D.z; k += 2) for (int j = 0; j < D.y; j++) for (int i = 0; i < D.x; i += 2) { double d = D(i, j, k); d *= d; float y = (j + .5f) * H / M - yy, x = (i + .5f) * H / M - LX / 2; s2 += d * (y * y * .8 + x * x * 1.6); } cy = yy; float want = max(.055f, 2.5f * (float)sqrt(s2 / max(m, 1e-9))); hw = fr ? max(hw, want) : want; x0 = -hw; x1 = hw; y0 = cy - hw; y1 = cy + hw; }
    const float kap = col ? 26.f : 42.f, h = H / M; static F Lr, Ll, Lt; size_t n = D.d.size(); Lr.resize(n); Ll.resize(n); Lt.resize(n);
#pragma omp parallel for
    for (int k = 0; k < D.z; k++) { for (int j = 0; j < D.y; j++) { float s = 0; for (int i = D.x - 1; i >= 0; i--) { size_t a = D.at(i, j, k); s += D.d[a] * h; Lr[a] = exp(-kap * s); } s = 0; for (int i = 0; i < D.x; i++) { size_t a = D.at(i, j, k); s += D.d[a] * h; Ll[a] = exp(-kap * s); } } for (int i = 0; i < D.x; i++) { float s = 0; for (int j = D.y - 1; j >= 0; j--) { size_t a = D.at(i, j, k); s += D.d[a] * h; Lt[a] = exp(-kap * s); } } }
    F acc((size_t)D.x * D.y * 6, 0.f);
#pragma omp parallel for
    for (int j = 0; j < D.y; j++) for (int i = 0; i < D.x; i++) { float tau = 0, wsum = 1e-6f, a = 0, b = 0, e = 0, u = 0, w = 0, ds = 1e-6f; for (int k = D.z - 1; k >= 0; k--) { size_t q0 = D.at(i, j, k); float d = D.d[q0]; if (d < 1e-5f) continue; float g = d * exp(-kap * tau); tau += d * h; wsum += g; a += g * Lr[q0]; b += g * Ll[q0]; e += g * Lt[q0]; float cx = (i + .5f) / M, cyy = (j + .5f) / M, cz = (k + .5f) / M, vx, vy, vz; vel(cx, cyy, cz, vx, vy, vz); u += d * vx; w += d * vy; ds += d; } float* r = &acc[((size_t)j * D.x + i) * 6]; r[0] = tau; r[1] = a; r[2] = b; r[3] = e; r[4] = u / ds; r[5] = w / ds; r[1] /= wsum; r[2] /= wsum; r[3] /= wsum; }
    const int A = 3; static float pcy = 0; float vcy = fr ? (cy - pcy) / (every * dt) : 0; pcy = cy;
#pragma omp parallel for
    for (int y = 0; y < FH; y++) for (int x = 0; x < FW; x++) { float s[6] = {0}, wt = 1e-6f; for (int q = 0; q < A * A; q++) { float X = (x0 + (x1 - x0) * (x + (q % A + .5f) / A) / FW + LX / 2) / h - .5f, Y = (y1 - (y1 - y0) * (y + (q / A + .5f) / A) / FH) / h - .5f; if (X < 0 || Y < 0 || X > D.x - 2 || Y > D.y - 2) continue; int i = X, j = Y; float fx = X - i, fy = Y - j; for (int e = 0; e < 4; e++) { float w = ((e & 1) ? fx : 1 - fx) * ((e >> 1) ? fy : 1 - fy); const float* r = &acc[((size_t)(j + (e >> 1)) * D.x + i + (e & 1)) * 6]; s[0] += w * r[0]; float g = w * (r[0] + 1e-7f); wt += g; for (int l = 1; l < 6; l++) s[l] += g * r[l]; } }
        float* r = &out[((size_t)y * FW + x) * 6]; r[0] = s[0] / (A * A); for (int l = 1; l < 6; l++) r[l] = s[l] / wt; r[4] *= every * dt / (x1 - x0); r[5] = (r[5] - (col ? 0 : vcy)) * every * dt / (y1 - y0); }
    fwrite(out.data(), 4, out.size(), o); fflush(o); float mx = 0; for (size_t i = 0; i < out.size(); i += 6) mx = max(mx, out[i]); fprintf(stderr, "cuadro %d/%d  tau max %.4f  y %.2f ancho %.2f\n", ++fr, frames, mx, cy, hw);
  }
  fclose(o);
}
