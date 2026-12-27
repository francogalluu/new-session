/** What machine is this? Read once, from the browser. Whatever it will not say stays empty: nobody makes anything up. */
import { cleanGpu, type Hardware } from './calidad';

let known: (Hardware & { raw: string }) | null = null;
export function hardware(): Hardware & { raw: string } {
  if (known) return known; let raw = '';
  try {
    const c = document.createElement('canvas'); c.width = c.height = 1; const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    if (gl) { const x = gl.getExtension('WEBGL_debug_renderer_info'); raw = String((x && gl.getParameter(x.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || ''); gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  } catch { /* no WebGL at all */ }
  if (/^webkit webgl$|^mozilla$/i.test(raw)) raw = ''; const n = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const ipad = /Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1, mobile = n.userAgentData?.mobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(n.userAgent) || ipad);
  return (known = { raw, gpu: cleanGpu(raw), mobile: mobile || ipad || /Android/i.test(n.userAgent), cores: n.hardwareConcurrency || 0, memory: n.deviceMemory || 0 });
}
/** The card the renderer really got: WebGPU says it its own way, often without a model name. */
export function cardOf(backend: unknown): { name: string; api: 'WebGPU' | 'WebGL2' } {
  const b = backend as { isWebGPUBackend?: boolean; device?: { adapterInfo?: { vendor?: string; architecture?: string; device?: string; description?: string } } }, web = hardware();
  if (!b.isWebGPUBackend) return { name: web.gpu, api: 'WebGL2' }; const i = b.device?.adapterInfo, own = i ? i.description || [i.vendor, i.architecture, i.device].filter(Boolean).join(' ') : '';
  return { name: /swiftshader|software|basic render/i.test(own) ? own : web.gpu || own, api: 'WebGPU' };
}
