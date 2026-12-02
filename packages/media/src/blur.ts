/**
 * Google-Meet-style webcam BACKGROUND processing for an OUTGOING video track.
 *
 * Modes:
 *   - 'off'   : pass the raw camera track through unchanged (no processing).
 *   - 'blur'  : keep the person sharp, blur the background.
 *   - 'image' : keep the person sharp, replace the background with an image.
 *
 * A per-frame person mask (MediaPipe ImageSegmenter, the selfie segmenter)
 * drives a WebGL2 compositor on a canvas, exposed as a MediaStream via
 * captureStream(). The processed track is swapped into the RTCRtpSender via
 * replaceTrack() - no renegotiation.
 *
 * The blur is weighted by the mask: the person is cut out before blurring and
 * the result renormalised, so no halo of the person smears into the background.
 * The mask is smoothed over time, and until the first mask arrives the whole
 * frame counts as background, so the raw room is never shown. WebGL2 rather
 * than Canvas2D `ctx.filter`, which Safari does not implement.
 *
 * FULLY OFFLINE / STRICT-CSP: `@mediapipe/tasks-vision` is an OPTIONAL peer dep
 * loaded lazily, and the wasm runtime + .tflite model are served SAME-ORIGIN
 * from `assetBase` (default '/mediapipe'). The host app vendors those assets;
 * nothing is fetched from a CDN. MediaPipe compiles its wasm at load time, so a
 * strict CSP needs script-src 'wasm-unsafe-eval' (does not re-open JS eval).
 *
 * GRACEFUL FALLBACK: if the model or WebGL2 fails to init, setMode() rejects and
 * the caller keeps sending the RAW track - never a black frame.
 */

// Type-only import keeps the heavy dep out of the initial chunk; the runtime
// import in ensureSegmenter() is what actually loads it, lazily.
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import type { BlurMode, VideoBlur, VideoBlurOptions } from './blur-types';

export type { BlurMode, VideoBlur, VideoBlurOptions } from './blur-types';

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;

// downscale + cut the person out: rgb premultiplied by background weight
const FS_PREP = `#version 300 es
precision mediump float; in vec2 uv; out vec4 o;
uniform sampler2D vid, mask;
void main(){ float bg = 1. - texture(mask, uv).r; o = vec4(texture(vid, uv).rgb*bg, bg); }`;

const FS_BLUR = `#version 300 es
precision mediump float; in vec2 uv; out vec4 o;
uniform sampler2D src; uniform vec2 dir;
void main(){
  vec4 c = texture(src, uv)*0.2270270270;
  c += (texture(src, uv+dir*1.3846153846)+texture(src, uv-dir*1.3846153846))*0.3162162162;
  c += (texture(src, uv+dir*3.2307692308)+texture(src, uv-dir*3.2307692308))*0.0702702703;
  o = c;
}`;

const FS_FINAL = `#version 300 es
precision mediump float; in vec2 uv; out vec4 o;
uniform sampler2D vid, mask, blurred, img;
uniform int mode; uniform vec2 edge; uniform vec2 imgScale;
void main(){
  vec3 fg = texture(vid, uv).rgb;
  float m = smoothstep(edge.x, edge.y, texture(mask, uv).r);
  vec3 bg;
  if (mode == 1) {
    vec4 b = texture(blurred, uv);
    bg = b.a > 0.02 ? b.rgb / b.a : fg;
  } else {
    bg = texture(img, (uv-0.5)*imgScale+0.5).rgb;
  }
  o = vec4(mix(bg, fg, m), 1.);
}`;

type GL = WebGL2RenderingContext;

function compile(gl: GL, fs: string) {
  const prog = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VS],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) ?? 'shader');
    }
    gl.attachShader(prog, sh);
  }
  gl.bindAttribLocation(prog, 0, 'p');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  }
  return { prog, u: (n: string) => gl.getUniformLocation(prog, n) };
}

function texture(gl: GL): WebGLTexture {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** draws a video frame + person mask into `canvas`: blurred or replaced background. */
function createCompositor(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
    alpha: false,
  });
  if (!gl) {
    throw new Error('WebGL2 is not available in this browser');
  }
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const prep = compile(gl, FS_PREP);
  const blurProg = compile(gl, FS_BLUR);
  const fin = compile(gl, FS_FINAL);

  const vidTex = texture(gl);
  const maskTex = texture(gl);
  const imgTex = texture(gl);
  // until the first mask arrives the whole frame is background: fully blurred, never the raw room
  gl.bindTexture(gl.TEXTURE_2D, maskTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
  gl.bindTexture(gl.TEXTURE_2D, imgTex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([24, 28, 27, 255]),
  );
  let imgW = 1;
  let imgH = 1;

  // ping-pong targets for the low-res blur
  const fb = [0, 1].map(() => ({ tex: texture(gl), fbo: gl.createFramebuffer() }));
  let fbW = 0;
  let fbH = 0;
  function sizeTargets(w: number, h: number) {
    if (w === fbW && h === fbH) {
      return;
    }
    fbW = w;
    fbH = h;
    for (const t of fb) {
      gl!.bindTexture(gl!.TEXTURE_2D, t.tex);
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, w, h, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, t.fbo);
      gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, t.tex, 0);
    }
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
  }

  // temporally smoothed mask, kept as bytes so it is linearly filterable everywhere
  let mask8 = new Uint8Array(0);
  let maskW = 0;
  let maskH = 0;
  function setMask(data: Float32Array, w: number, h: number) {
    if (w !== maskW || h !== maskH || mask8.length !== w * h) {
      mask8 = new Uint8Array(w * h);
      maskW = w;
      maskH = h;
      for (let i = 0; i < data.length; i++) {
        mask8[i] = data[i]! * 255;
      }
    } else {
      for (let i = 0; i < data.length; i++) {
        mask8[i] = mask8[i]! * 0.35 + data[i]! * 255 * 0.65;
      }
    }
    gl!.bindTexture(gl!.TEXTURE_2D, maskTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.R8, w, h, 0, gl!.RED, gl!.UNSIGNED_BYTE, mask8);
  }

  function setImage(img: HTMLImageElement | ImageBitmap) {
    gl!.bindTexture(gl!.TEXTURE_2D, imgTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, img);
    imgW = img.width || 1;
    imgH = img.height || 1;
  }

  function bind(unit: number, t: WebGLTexture, loc: WebGLUniformLocation | null) {
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D, t);
    gl!.uniform1i(loc, unit);
  }

  /** `strength` 1..10; `image` draws the replacement image instead of the blur. */
  function draw(video: HTMLVideoElement, strength: number, image: boolean) {
    const W = video.videoWidth;
    const H = video.videoHeight;
    if (!W || !H) {
      return;
    }
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    gl!.bindTexture(gl!.TEXTURE_2D, vidTex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, video);

    if (!image) {
      const s = Math.max(1, Math.min(10, strength));
      const bw = Math.max(2, Math.round(W / 4));
      const bh = Math.max(2, Math.round(H / 4));
      sizeTargets(bw, bh);
      gl!.viewport(0, 0, bw, bh);
      gl!.useProgram(prep.prog);
      bind(0, vidTex, prep.u('vid'));
      bind(1, maskTex, prep.u('mask'));
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb[0]!.fbo);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);

      gl!.useProgram(blurProg.prog);
      const passes = Math.ceil(s / 2.5) + 1;
      const step = 0.6 + s * 0.25;
      for (let i = 0; i < passes; i++) {
        for (const [from, to, dx, dy] of [
          [0, 1, step / bw, 0],
          [1, 0, 0, step / bh],
        ] as const) {
          gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb[to]!.fbo);
          bind(0, fb[from]!.tex, blurProg.u('src'));
          gl!.uniform2f(blurProg.u('dir'), dx, dy);
          gl!.drawArrays(gl!.TRIANGLES, 0, 3);
        }
      }
    }

    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, W, H);
    gl!.useProgram(fin.prog);
    bind(0, vidTex, fin.u('vid'));
    bind(1, maskTex, fin.u('mask'));
    bind(2, fb[0]!.tex, fin.u('blurred'));
    bind(3, imgTex, fin.u('img'));
    gl!.uniform1i(fin.u('mode'), image ? 2 : 1);
    gl!.uniform2f(fin.u('edge'), 0.3, 0.65);
    // object-fit: cover for the background image
    const ca = W / H;
    const ia = imgW / imgH;
    gl!.uniform2f(fin.u('imgScale'), ca > ia ? 1 : ca / ia, ca > ia ? ia / ca : 1);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
  }

  const lose = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { setMask, setImage, draw, lose };
}

export function createVideoBlur(options: VideoBlurOptions = {}): VideoBlur {
  const BASE = options.assetBase ?? '/mediapipe';
  const MODEL_URL = `${BASE}/${options.modelFile ?? 'selfie_segmenter.tflite'}`;
  // blurPx predates the compositor; half of it lands on the 1..10 strength scale
  const STRENGTH = (options.blurPx ?? 10) / 2;

  let segmenter: ImageSegmenter | null = null;
  let initPromise: Promise<void> | null = null;
  let isReady = false;
  // bumped by stop(), so a model load that finishes after it is discarded
  let generation = 0;

  let currentMode: BlurMode = 'off';
  let sourceTrack: MediaStreamTrack | null = null;
  let bgImage: HTMLImageElement | ImageBitmap | null = null;

  let video: HTMLVideoElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let comp: ReturnType<typeof createCompositor> | null = null;
  let outStream: MediaStream | null = null;
  let running = false;
  // each start gets a new id, so a frame callback left over from before an
  // 'off' cannot keep a second loop alive
  let loopId = 0;
  let lastTs = -1;

  async function ensureSegmenter(): Promise<void> {
    if (isReady) {
      return;
    }
    if (initPromise) {
      return initPromise;
    }
    const gen = generation;
    initPromise = (async () => {
      // Lazy dynamic import - separate chunk, not in the initial bundle, and the
      // optional peer dep is only required if blur is actually used.
      const { FilesetResolver, ImageSegmenter: Segmenter } =
        await import('@mediapipe/tasks-vision');
      const fileset = await FilesetResolver.forVisionTasks(BASE);
      const make = (delegate: 'GPU' | 'CPU') =>
        Segmenter.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: 'VIDEO',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
      const seg = await make('GPU').catch(() => make('CPU'));
      if (gen !== generation) {
        seg.close();
        throw new Error('[zafu-media/blur] stopped while loading');
      }
      segmenter = seg;
      isReady = true;
    })();
    try {
      await initPromise;
    } catch (e) {
      initPromise = null;
      isReady = false;
      console.warn('[zafu-media/blur] segmenter init failed, falling back to raw:', e);
      throw e;
    }
  }

  async function attachVideo(track: MediaStreamTrack): Promise<HTMLVideoElement> {
    if (!video) {
      video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
    }
    const v = video;
    const current = v.srcObject instanceof MediaStream ? v.srcObject.getVideoTracks()[0] : null;
    if (current !== track) {
      // addTrack, not the constructor: some engines reject new MediaStream([track])
      const s = new MediaStream();
      s.addTrack(track);
      v.srcObject = s;
    }
    await v.play().catch(() => {});
    if (!v.videoWidth) {
      await new Promise<void>(res => {
        v.addEventListener('loadedmetadata', () => res(), { once: true });
      });
    }
    return v;
  }

  function tick(id: number) {
    if (!running || id !== loopId || !video || !comp) {
      return;
    }
    if (video.readyState >= 2) {
      const seg = segmenter;
      if (seg) {
        let ts = performance.now();
        if (ts <= lastTs) {
          ts = lastTs + 1;
        }
        lastTs = ts;
        try {
          seg.segmentForVideo(video, ts, r => {
            const m = r.confidenceMasks?.[0];
            if (m) {
              comp?.setMask(m.getAsFloat32Array(), m.width, m.height);
            }
          });
        } catch {
          // keep the previous mask for this frame; the next one usually works
        }
      }
      comp.draw(video, STRENGTH, currentMode === 'image' && !!bgImage);
    }
    schedule(id);
  }

  function schedule(id: number) {
    const v = video;
    if (!running || id !== loopId || !v) {
      return;
    }
    if ('requestVideoFrameCallback' in v) {
      v.requestVideoFrameCallback(() => tick(id));
    } else {
      requestAnimationFrame(() => tick(id));
    }
  }

  function startLoop() {
    if (running) {
      return;
    }
    running = true;
    schedule(++loopId);
  }

  async function setMode(m: BlurMode, source?: MediaStreamTrack): Promise<void> {
    if (source) {
      sourceTrack = source;
    }
    currentMode = m;

    if (m === 'off') {
      running = false;
      return;
    }
    // Held in a local: the model load below takes seconds, and stop() or a
    // newer setMode() during it replaces the field.
    const track = sourceTrack;
    if (!track) {
      throw new Error('[zafu-media/blur] no source track');
    }

    await ensureSegmenter();
    if (currentMode !== m || sourceTrack !== track) {
      return; // superseded while loading
    }
    if (track.readyState === 'ended') {
      throw new Error('[zafu-media/blur] camera stopped while loading');
    }

    const v = await attachVideo(track);
    if (currentMode !== m || sourceTrack !== track) {
      return;
    }
    if (!canvas || !comp) {
      canvas = document.createElement('canvas');
      canvas.width = v.videoWidth || 320;
      canvas.height = v.videoHeight || 240;
      comp = createCompositor(canvas);
      if (bgImage) {
        comp.setImage(bgImage);
      }
    }
    if (!outStream) {
      outStream = canvas.captureStream(track.getSettings().frameRate ?? 30);
    }
    startLoop();
  }

  function stop() {
    generation++;
    running = false;
    outStream?.getTracks().forEach(t => t.stop());
    outStream = null;
    if (video) {
      video.srcObject = null;
      video = null;
    }
    comp?.lose();
    comp = null;
    canvas = null;
    try {
      segmenter?.close();
    } catch {
      /* ignore */
    }
    segmenter = null;
    initPromise = null;
    isReady = false;
    currentMode = 'off';
    sourceTrack = null;
    lastTs = -1;
  }

  return {
    outputTrack: () => outStream?.getVideoTracks()[0] ?? null,
    mode: () => currentMode,
    setMode,
    setBackgroundImage: img => {
      bgImage = img;
      if (img) {
        comp?.setImage(img);
      }
    },
    ready: () => isReady,
    stop,
  };
}
