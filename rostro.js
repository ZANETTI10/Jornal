// =====================================================================
//  JORNAL · reconocimiento facial en el navegador (Human, de vladmandic)
//  Lo usan la tablet de marcación (marcar.html) y el registro de rostros
//  en Empleados. Todo el análisis corre en el equipo; al servidor solo viaja
//  la "huella" numérica del rostro (embedding), nunca la foto.
// =====================================================================
(function (raiz) {
  'use strict';
  const BASE = raiz.JORNAL_HUMAN_BASE || 'https://cdn.jsdelivr.net/npm/@vladmandic/human@3.3.6';
  let human = null, cargando = null, flujo = null;

  const CONFIG = {
    debug: false, backend: 'webgl', cacheSensitivity: 0, warmup: 'none',
    face: {
      enabled: true,
      detector: { rotation: true, maxDetected: 3, minConfidence: 0.55, return: false },
      mesh: { enabled: true }, attention: { enabled: false }, iris: { enabled: false },
      description: { enabled: true }, emotion: { enabled: false },
      antispoof: { enabled: true }, liveness: { enabled: true },
    },
    body: { enabled: false }, hand: { enabled: false }, object: { enabled: false },
    gesture: { enabled: false }, segmentation: { enabled: false },
    filter: { enabled: true, equalization: true },
  };

  // Carga la librería y los modelos (unos 10 MB la primera vez; luego quedan en caché)
  function cargar() {
    if (human) return Promise.resolve(human);
    if (cargando) return cargando;
    cargando = (async () => {
      const mod = await import(BASE + '/dist/human.esm.js');
      const H = mod.Human || mod.default;
      const h = new H({ ...CONFIG, modelBasePath: BASE + '/models/' });
      await h.load();
      try { await h.warmup(); } catch (e) { /* sin calentamiento */ }
      human = h;
      return h;
    })();
    cargando.catch(() => { cargando = null; });
    return cargando;
  }

  async function camara(video) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Este navegador no permite usar la cámara. Abre la página en Chrome.');
    detener();
    flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = flujo; video.muted = true; video.playsInline = true;
    await video.play();
    return flujo;
  }
  function detener() { if (flujo) { flujo.getTracks().forEach((t) => t.stop()); flujo = null; } }

  // Revisa la calidad de la toma y devuelve qué le falta a la persona
  function evaluar(res, ancho, alto) {
    const caras = (res && res.face ? res.face : []).filter((f) => (f.score || 0) >= 0.55);
    if (!caras.length) return { listo: false, codigo: 'nadie', mensaje: 'Ponte frente a la cámara' };
    caras.sort((a, b) => b.box[2] - a.box[2]);
    const f = caras[0];
    if (caras.length > 1 && caras[1].box[2] > f.box[2] * 0.6) return { listo: false, codigo: 'varias', mensaje: 'Solo una persona frente a la cámara' };
    const [x, y, w, h] = f.box;
    const tam = w / ancho, cx = (x + w / 2) / ancho, cy = (y + h / 2) / alto;
    if (tam < 0.14) return { listo: false, codigo: 'lejos', mensaje: 'Acércate un poco', cara: f };
    if (tam > 0.8) return { listo: false, codigo: 'cerca', mensaje: 'Aléjate un poco', cara: f };
    if (Math.abs(cx - 0.5) > 0.22 || Math.abs(cy - 0.5) > 0.25) return { listo: false, codigo: 'centrar', mensaje: 'Pon la cara en el centro del círculo', cara: f };
    if ((f.faceScore || f.score || 0) < 0.7) return { listo: false, codigo: 'borrosa', mensaje: 'Quédate quieto un momento', cara: f };
    const ang = (f.rotation && f.rotation.angle) || { yaw: 0, pitch: 0, roll: 0 };
    return {
      listo: true, cara: f, yaw: ang.yaw || 0, pitch: ang.pitch || 0, roll: ang.roll || 0,
      real: typeof f.real === 'number' ? f.real : null, live: typeof f.live === 'number' ? f.live : null,
      embedding: Array.isArray(f.embedding) && f.embedding.length ? f.embedding : null,
    };
  }

  // Similitud igual a la del servidor (0 = distinto, 1 = idéntico)
  function similitud(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
    const dist = Math.round(100 * 25 * s) / 100; if (dist === 0) return 1;
    const n = (1 - Math.sqrt(dist) / 100 - 0.2) / 0.6;
    return Math.round(100 * Math.max(Math.min(n, 1), 0)) / 100;
  }
  const compacto = (e) => e.map((v) => Math.round(v * 10000) / 10000);

  async function analizar(fuente) { const h = await cargar(); return h.detect(fuente); }

  raiz.JornalRostro = { cargar, camara, detener, evaluar, analizar, similitud, compacto, BASE };
})(typeof window !== 'undefined' ? window : globalThis);
