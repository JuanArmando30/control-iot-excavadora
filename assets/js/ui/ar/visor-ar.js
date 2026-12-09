/**
 * Vista del GEMELO DIGITAL a pantalla completa, sin importar el modo de manejo:
 *  - Con WebXR (Android + Chrome + Servicios de Google Play para AR): la cámara es el fondo,
 *    se detecta el piso (hit-test), se toca para colocar la excavadora y el mando de la página
 *    queda encima (dom-overlay).
 *  - Sin AR (iPhone, PC): el mismo diseño con un escenario 3D de fondo (arrastrar = girar la
 *    cámara, pellizcar o rueda = acercar).
 * El mando (#mando) se MUEVE a la capa mientras está abierta y vuelve a su lugar al cerrar:
 * conserva sus eventos y su estado. three.js se descarga solo la primera vez que se abre.
 * `embebido` (Monitoreo): solo 3D, dentro de una tarjeta de la página, sin mando ni pantalla completa.
 */
import { CONFIG } from "../../config.js";
import { ETIQUETA_ACCION } from "../../domain/gemelo.js";
import { crearExcavadora } from "./modelo-excavadora.js";

let promesaThree = null;
/** Descarga three.js (una vez). Si falla, el siguiente intento vuelve a descargar. */
export function cargarThree() {
  promesaThree ??= import(CONFIG.ar.libreria).catch((e) => { promesaThree = null; throw e; });
  return promesaThree;
}

/** ¿Este navegador puede abrir una sesión de realidad aumentada inmersiva? */
export async function soportaAR() {
  try { return !!navigator.xr && await navigator.xr.isSessionSupported("immersive-ar"); } catch { return false; }
}

/** Cámara inicial de la vista 3D: desde el lado de la cabina, un poco por detrás (se ve el brazo de perfil). */
const ORBITA_INICIAL = { az: Math.PI - 1.35, el: 0.42, dist: 0.95 };

const PISTAS = {
  buscar: "Apunta la cámara al piso y muévela despacio hasta que aparezca el aro.",
  colocar: "Toca la pantalla (fuera de los controles) para colocar la excavadora.",
  tresd: "Vista 3D: arrastra para girar la cámara; pellizca o usa la rueda para acercar.",
  embebido: "Arrastra para girar la cámara; pellizca o usa la rueda para acercar.",
};

export class VisorAR {
  /**
   * @param {{ui: {capa:HTMLElement, escena:HTMLElement, ranura:HTMLElement, mando:HTMLElement, tipo:HTMLElement,
   *   accion:HTMLElement, pista:HTMLElement, btnSalir:HTMLElement, btnTamano:HTMLElement,
   *   btnRecolocar:HTMLElement, btnMando?:HTMLElement}, gemelo: import("../../domain/gemelo.js").Gemelo,
   *   embebido?: boolean, onEntrar?: (tipo:"ar"|"3d") => void, onSalir?: () => void,
   *   onAviso?: (texto:string, tipo?:string) => void}} op  Con `embebido` no hacen falta ranura, mando ni btnMando.
   */
  constructor({ ui, gemelo, embebido = false, onEntrar = () => {}, onSalir = () => {}, onAviso = () => {} }) {
    Object.assign(this, { ui, gemelo, embebido, onEntrar, onSalir, onAviso });
    this.estado = "cerrado";             // cerrado | abriendo | ar | 3d
    this.ar = false;                     // se sabe al arrancar (soportaAR)
    this.escalaIdx = 0;
    this._cuadro = this._cuadro.bind(this);

    ui.btnSalir.addEventListener("click", () => this.cerrar());
    ui.btnTamano.addEventListener("click", () => this._cambiarTamano());
    ui.btnRecolocar.addEventListener("click", () => this._recolocar());
    ui.btnMando?.addEventListener("click", () => {
      const min = ui.capa.classList.toggle("mando-min");
      ui.btnMando.setAttribute("aria-pressed", String(!min));
      if (!min) {                  // fuerza a recalcular las cruceta/joystick (miden su hueco con container queries)
        ui.mando.style.display = "none";
        void ui.mando.offsetHeight;
        ui.mando.style.display = "";
      }
    });
    // En AR, tocar los controles NO debe colocar la excavadora: solo cuenta el toque sobre la cámara.
    document.addEventListener("beforexrselect", (e) => {
      const t = e.target;
      if (t === document.body || t === document.documentElement || t === ui.capa || t === ui.escena) return;
      e.preventDefault();
    });
  }

  /** "ar" | "3d" mientras está abierta; null si no. */
  get tipo() { return this.estado === "ar" || this.estado === "3d" ? this.estado : null; }
  get abierto() { return this.estado !== "cerrado"; }

  /** Estado de la conexión en tiempo real: punto verde o rojo en el chip «AR»/«3D». */
  conexion(enLinea) {
    const c = this.ui.tipo;
    c.dataset.nivel = enLinea ? "ok" : "mal";
    c.title = enLinea ? "En línea: el gemelo recibe los movimientos en tiempo real" : "Sin conexión en tiempo real: el gemelo no se mueve";
  }

  /** Debe llamarse dentro del toque del botón: el navegador exige un gesto del usuario para AR. */
  async abrir() {
    if (this.estado !== "cerrado") return;
    this.estado = "abriendo";
    this._montar();
    let sesion = null, motivo = "";
    if (this.ar && !this.embebido) {
      try {
        sesion = await navigator.xr.requestSession("immersive-ar", {
          requiredFeatures: ["hit-test"], optionalFeatures: ["dom-overlay"], domOverlay: { root: document.body },
        });
        if (!sesion.domOverlayState) {       // sin controles encima no se podría manejar ni salir con comodidad
          await sesion.end().catch(() => {});
          sesion = null;
          motivo = "este navegador no muestra los controles dentro de AR";
        }
      } catch (e) {
        motivo = e?.name === "NotAllowedError" || e?.name === "SecurityError" ? "no se dio permiso" : "no se pudo iniciar";
      }
    }
    let THREE;
    try {
      THREE = await cargarThree();
    } catch {
      await sesion?.end().catch(() => {});
      this.onAviso("No se pudo descargar el motor 3D (three.js). Revisa tu conexión e inténtalo de nuevo.", "error");
      this._limpiar();
      return;
    }
    if (this.estado !== "abriendo") { await sesion?.end().catch(() => {}); return; }   // se cerró mientras cargaba
    try {
      if (sesion) await this._iniciarAR(THREE, sesion);
      else this._iniciar3D(THREE);
    } catch (e) {
      await sesion?.end().catch(() => {});
      this.onAviso(`No se pudo abrir la vista: ${e?.message || "error de WebGL"}.`, "error");
      this._limpiar();
      return;
    }
    if (motivo) this.onAviso(`Realidad aumentada: ${motivo}. Te muestro el gemelo en 3D.`, "info");
    this.onEntrar(this.estado);
  }

  cerrar() {
    if (this.estado === "cerrado") return;
    if (this.sesion) { this.sesion.end().catch(() => this._limpiar()); return; }   // el evento "end" limpia
    this._limpiar();
  }

  /* ------------------------------ Montaje ------------------------------ */
  _montar() {
    const { ui } = this;
    ui.capa.hidden = false;
    ui.capa.classList.remove("en-xr", "en-3d");
    ui.accion.textContent = "Quieta";
    ui.tipo.textContent = "…";
    this._pista("");
    if (this.embebido) return;                          // tarjeta dentro de la página: nada más que mover
    this.origen = { padre: ui.mando.parentNode, sig: ui.mando.nextSibling };
    ui.ranura.append(ui.mando);
    document.documentElement.classList.add("con-ar");
    ui.btnSalir.focus({ preventScroll: true });          // el botón «AR» queda oculto con la barra superior
  }

  _limpiar() {
    const eraAbierta = this.estado === "ar" || this.estado === "3d";
    this.renderer?.setAnimationLoop(null);
    try { this.fuenteHit?.cancel(); } catch { /* ya cancelada */ }
    this.observador?.disconnect();
    this.abortar?.abort();
    clearTimeout(this.tPista);
    if (this.escena) {
      this.escena.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.alphaMap?.dispose(); m.dispose(); }
      });
    }
    this.renderer?.dispose();
    this.renderer?.domElement.remove();
    Object.assign(this, { renderer: null, escena: null, camara: null, modelo: null, sesion: null, fuenteHit: null,
      reticula: null, ancla: null, observador: null, abortar: null, tPrev: null });

    const { ui } = this;
    if (this.origen) {
      this.origen.padre.insertBefore(ui.mando, this.origen.sig);
      this.origen = null;
    }
    ui.capa.hidden = true;
    ui.capa.classList.remove("en-xr", "en-3d");
    document.documentElement.classList.remove("con-ar", "con-xr");
    this.estado = "cerrado";
    if (eraAbierta) this.onSalir();
  }

  /* ------------------------------ Escena ------------------------------- */
  _escenaBase(THREE, { conAncla }) {
    const escena = new THREE.Scene();
    escena.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3f4a, 1.6));
    const sol = new THREE.DirectionalLight(0xffffff, 1.8);
    sol.position.set(0.6, 1.2, 0.8);
    escena.add(sol);

    this.modelo = crearExcavadora(THREE, {
      giroPala: CONFIG.ar.giroPala, giroTorreMax: (CONFIG.ar.giroCabinaGrados * Math.PI) / 180,
    });
    this.ancla = new THREE.Group();          // dónde se colocó (AR) · origen del escenario (3D)
    this.ancla.add(this.modelo.raiz);
    this.ancla.scale.setScalar(this._escala());
    this.ancla.visible = !conAncla;
    escena.add(this.ancla);
    this.escena = escena;

    this.abortar = new AbortController();
    const op = { signal: this.abortar.signal };
    this.gemelo.addEventListener("pitido", () => this.modelo?.pitido(), op);
    this.gemelo.addEventListener("destello", () => this.modelo?.destello(), op);
    this.gemelo.addEventListener("accion", (e) => {
      this.ui.accion.textContent = e.detail.accion ? ETIQUETA_ACCION[e.detail.accion] : "Quieta";
      this.ui.accion.dataset.activa = e.detail.accion ? "si" : "";
    }, op);
    return escena;
  }

  async _iniciarAR(THREE, sesion) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
    this.renderer = renderer;
    this.sesion = sesion;
    sesion.addEventListener("end", () => this._limpiar(), { once: true });
    await renderer.xr.setSession(sesion);

    const escena = this._escenaBase(THREE, { conAncla: true });
    this.camara = new THREE.PerspectiveCamera(60, 1, 0.01, 40);
    const reticula = new THREE.Mesh(
      new THREE.RingGeometry(0.06, 0.08, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x46d3ff, transparent: true, opacity: 0.9 }),
    );
    reticula.matrixAutoUpdate = false;
    reticula.visible = false;
    escena.add(reticula);
    this.reticula = reticula;
    this.colocado = false;

    const vista = await sesion.requestReferenceSpace("viewer");
    this.fuenteHit = await sesion.requestHitTestSource({ space: vista });
    sesion.addEventListener("select", () => this._colocar());

    this.ui.capa.classList.add("en-xr");
    document.documentElement.classList.add("con-xr");
    this.ui.tipo.textContent = "AR";
    this.ui.btnRecolocar.querySelector("span").textContent = "Recolocar";
    this._pista(PISTAS.buscar);
    this.estado = "ar";
    renderer.setAnimationLoop(this._cuadro);
  }

  _iniciar3D(THREE) {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer = renderer;
    const escena = this._escenaBase(THREE, { conAncla: false });
    escena.background = new THREE.Color(0x0a1434);
    escena.fog = new THREE.Fog(0x0a1434, 2.2, 7);

    // Piso con cuadrícula (textura repetida: más ligera que miles de líneas).
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#0d1b45"; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#2a4590"; g.lineWidth = 2; g.strokeRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(160, 160);                                    // 40 m / 0.25 m por cuadro
    tex.anisotropy = 4;
    const piso = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    piso.rotation.x = -Math.PI / 2;
    escena.add(piso);

    this.camara = new THREE.PerspectiveCamera(50, 1, 0.01, 60);
    this.orbita = { ...ORBITA_INICIAL, dist: ORBITA_INICIAL.dist * this._escala(), objetivo: new THREE.Vector3(0, 0.08, 0) };
    this.v3 = new THREE.Vector3();
    this.ui.escena.append(renderer.domElement);
    this._controlesOrbita(renderer.domElement);
    this.observador = new ResizeObserver(() => this._ajustarTamano());
    this.observador.observe(this.ui.escena);
    this._ajustarTamano();

    this.ui.capa.classList.add("en-3d");
    this.ui.tipo.textContent = "3D";
    this.ui.btnRecolocar.querySelector("span").textContent = "Centrar";
    this._pista(this.embebido ? PISTAS.embebido : PISTAS.tresd);
    this.tPista = setTimeout(() => this._pista(""), 6000);
    this.estado = "3d";
    renderer.setAnimationLoop(this._cuadro);
  }

  _ajustarTamano() {
    const { clientWidth: w, clientHeight: h } = this.ui.escena;
    if (!this.renderer || !w || !h) return;
    this.renderer.setSize(w, h);
    // La barra de botones tapa la parte de arriba: se dibuja como si la vista midiera «barra» px más
    // y se recorta ese extra por abajo; así el centro (la excavadora) baja a la mitad de la zona libre.
    const barra = !this.embebido && h > 104 ? 52 : 0;                 // en la tarjeta la barra va fuera de la vista
    const alto = h + barra;
    const aspecto = w / alto;
    this.camara.aspect = aspecto;
    // En pantallas angostas (teléfono vertical) se abre el ángulo para que quepa a lo ancho.
    // En una franja baja y ancha (teléfono horizontal con el mando abierto) se cierra para que la excavadora no se vea diminuta.
    let fov = aspecto >= 1 ? 50 : 2 * Math.atan(Math.tan((25 * Math.PI) / 180) / aspecto) * (180 / Math.PI);
    if (h < 300 && aspecto > 2) fov = Math.max(34, (50 * 2) / aspecto);
    this.camara.fov = Math.min(fov, 65);
    if (barra) this.camara.setViewOffset(w, alto, 0, 0, w, h);
    else this.camara.clearViewOffset();
    this.camara.updateProjectionMatrix();
  }

  /** Arrastrar = girar alrededor de la excavadora · pellizcar o rueda = acercar/alejar. */
  _controlesOrbita(lienzo) {
    const op = { signal: this.abortar.signal };
    const punteros = new Map();
    let distPellizco = 0;
    lienzo.style.touchAction = "none";
    lienzo.addEventListener("pointerdown", (e) => {
      punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { lienzo.setPointerCapture(e.pointerId); } catch { /* */ }
      if (punteros.size === 2) { const [a, b] = [...punteros.values()]; distPellizco = Math.hypot(a.x - b.x, a.y - b.y); }
    }, op);
    lienzo.addEventListener("pointermove", (e) => {
      const p = punteros.get(e.pointerId);
      if (!p) return;
      const o = this.orbita;
      if (punteros.size === 1) {
        o.az -= (e.clientX - p.x) * 0.008;
        o.el = Math.min(Math.max(o.el + (e.clientY - p.y) * 0.006, 0.08), 1.45);
      }
      p.x = e.clientX; p.y = e.clientY;
      if (punteros.size === 2) {
        const [a, b] = [...punteros.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (distPellizco > 0) this._acercar(distPellizco / d);
        distPellizco = d;
      }
    }, op);
    const soltar = (e) => { punteros.delete(e.pointerId); distPellizco = 0; };
    lienzo.addEventListener("pointerup", soltar, op);
    lienzo.addEventListener("pointercancel", soltar, op);
    lienzo.addEventListener("wheel", (e) => { e.preventDefault(); this._acercar(Math.exp(e.deltaY * 0.0012)); }, { ...op, passive: false });
  }

  _acercar(f) {
    const esc = this._escala();
    this.orbita.dist = Math.min(Math.max(this.orbita.dist * f, 0.3 * esc), 4 * esc);
  }

  /* --------------------------- Cada cuadro ----------------------------- */
  _cuadro(t, frame) {
    const dt = this.tPrev == null ? 0 : Math.min((t - this.tPrev) / 1000, 0.1);
    this.tPrev = t;
    if (!this.renderer || !this.modelo) return;

    if (frame && this.fuenteHit && !this.colocado) {
      const res = frame.getHitTestResults(this.fuenteHit);
      const pose = res.length ? res[0].getPose(this.renderer.xr.getReferenceSpace()) : null;
      const antes = this.reticula.visible;
      this.reticula.visible = !!pose;
      if (pose) this.reticula.matrix.fromArray(pose.transform.matrix);
      if (antes !== this.reticula.visible) this._pista(this.reticula.visible ? PISTAS.colocar : PISTAS.buscar);
    }

    this.modelo.actualizar(dt, { accion: this.gemelo.accion(), ...this.gemelo.interruptores }, this.camara);

    if (this.estado === "3d") {                     // la cámara sigue a la excavadora
      const o = this.orbita;
      this.modelo.raiz.getWorldPosition(this.v3);
      this.v3.y = 0.08 * this._escala();
      o.objetivo.lerp(this.v3, Math.min(dt * 3, 1));
      this.camara.position.set(
        o.objetivo.x + o.dist * Math.cos(o.el) * Math.sin(o.az),
        o.objetivo.y + o.dist * Math.sin(o.el),
        o.objetivo.z + o.dist * Math.cos(o.el) * Math.cos(o.az),
      );
      this.camara.lookAt(o.objetivo);
    }
    this.renderer.render(this.escena, this.camara);
  }

  /* ---------------------------- Acciones ------------------------------- */
  _colocar() {
    if (this.colocado || !this.reticula?.visible) return;
    this.ancla.position.setFromMatrixPosition(this.reticula.matrix);
    // De espaldas a quien mira: «avanzar» se aleja de ti y «izquierda» es tu izquierda.
    const dx = this.ancla.position.x - this.camara.position.x;
    const dz = this.ancla.position.z - this.camara.position.z;
    this.ancla.rotation.set(0, Math.atan2(dx, dz), 0);
    this.modelo.reiniciar();
    this.ancla.visible = true;
    this.colocado = true;
    this.reticula.visible = false;
    this._pista("");
  }

  _recolocar() {
    if (this.estado === "ar") {
      this.colocado = false;
      this.ancla.visible = false;
      this._pista(PISTAS.buscar);
    } else if (this.estado === "3d") {
      this.modelo.reiniciar();
      Object.assign(this.orbita, { ...ORBITA_INICIAL, dist: ORBITA_INICIAL.dist * this._escala() });
    }
  }

  _escala() { return CONFIG.ar.escalas[this.escalaIdx] || 1; }

  _cambiarTamano() {
    const antes = this._escala();
    this.escalaIdx = (this.escalaIdx + 1) % CONFIG.ar.escalas.length;
    const esc = this._escala();
    this.ui.btnTamano.querySelector("span").textContent = `${esc}×`;
    if (!this.ancla) return;
    this.ancla.scale.setScalar(esc);
    if (this.orbita) this.orbita.dist *= esc / antes;
  }

  _pista(texto) {
    this.ui.pista.textContent = texto;
    this.ui.pista.hidden = !texto;
  }
}
