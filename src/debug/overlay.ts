import * as THREE from 'three/webgpu';
/** ?debug=1. CPU, GPU, draw calls, triangles, memory. */
export class Overlay {
  private el = document.createElement('pre'); private n = 0; private acc = 0; private cpu = 0; private gpu: number | null = null; private busy = false; private timer: THREE.GPUTimer;
  constructor(private r: THREE.WebGPURenderer) { this.timer = new THREE.GPUTimer(r); this.el.style.cssText = 'position:fixed;left:8px;top:8px;margin:0;font:11px/1.35 ui-monospace,monospace;color:#ffd9a0;background:#000a;padding:6px 8px;z-index:99;pointer-events:none'; document.body.append(this.el); }
  begin(): boolean { if (this.busy) return false; this.timer.begin(); return true; }
  end(started: boolean): void { if (!started) return; this.busy = true; void this.timer.end().then((g) => { this.gpu = g ? g.delta : null; this.busy = false; }); }
  frame(dt: number, cpuMs: number, simMs: number, ratio: number): void {
    this.n++; this.acc += dt; this.cpu += cpuMs; if (this.acc < 0.5) return; const i = this.r.info, m = i.memory as unknown as Record<string, number>, h = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    this.el.textContent = `cuadros/s ${(this.n / this.acc).toFixed(0)}  (${((this.acc / this.n) * 1000).toFixed(1)} ms)\nCPU ${(this.cpu / this.n).toFixed(1)} ms   GPU ${this.gpu === null ? 's/d' : this.gpu.toFixed(1) + ' ms'}   sim ${simMs.toFixed(2)} ms\ndibujos ${this.last.d}   triángulos ${(this.last.t / 1e6).toFixed(2)} M\ntexturas ${m.textures}   geometrías ${m.geometries}   memoria ${h ? (h.usedJSHeapSize / 1048576).toFixed(0) + ' MB' : 's/d'}\nescala ${ratio.toFixed(2)}   ${(this.r.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2'}`;
    this.n = 0; this.acc = 0; this.cpu = 0;
  }
  last = { d: 0, t: 0 }; sample(): void { this.last.d = this.r.info.render.drawCalls; this.last.t = this.r.info.render.triangles; }
}
