/**
 * Excavadora 3D armada con piezas de three.js (sin archivos de modelo). Recibe el módulo
 * THREE ya cargado (se descarga solo al abrir la vista AR/3D).
 *
 * Unidades en metros, origen en el piso al centro de las orugas, frente hacia +Z, arriba +Y.
 * A escala 1 mide ~45 cm de largo con el brazo, como la excavadora real.
 *
 * Piezas articuladas: orugas (las zapatas recorren su contorno), torre (gira sobre la base),
 * brazo (sube y baja), antebrazo y pala (se recoge o se abre). Los pistones se estiran solos
 * entre sus dos anclajes. Luz: faros y haces. Encendido: baliza, humo y vibración. Sonido:
 * ondas sobre la cabina.
 */

const COLORES = {
  amarillo: 0xf2b200, amarilloOsc: 0xc98c00, acero: 0x8d96a8, oscuro: 0x272c36, goma: 0x15181e,
  cristal: 0x1b2a45, cromo: 0xdfe4ec, faro: 0xfff4cc, baliza: 0xff8a1f, onda: 0x46d3ff, acento: 0x46d3ff,
};
const VEL = { avance: 0.09, giro: 0.7, brazo: 0.55, pala: 1.2, torre: 0.8 };       // m/s y rad/s
const LIM = { brazo: [-0.45, 0.55], pala: [-0.9, 1.3] };
const BASE = { brazo: 0.75, antebrazo: 1.85, pala: 0.55 };
const ORUGA = { r: 0.03, largo: 0.24, ancho: 0.07, x: 0.1, zapatas: 16 };

const limitar = (v, [a, b]) => Math.min(Math.max(v, a), b);

/** Degradado para los haces de luz: intensos junto al faro y desvanecidos al final. */
function texturaHaz(THREE) {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(1, "#000000");
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

/** Textura de sombra suave (degradado radial) para "asentar" el modelo en el piso. */
function texturaSombra(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, "rgba(0,0,0,0.75)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * @param {typeof import("three")} THREE
 * @param {{giroPala?: "cuchara"|"torre", giroTorreMax?: number}} [op] giroTorreMax: radianes que puede
 *   girar la cabina a cada lado desde el frente (la real llega a media vuelta en total: π/2).
 */
export function crearExcavadora(THREE, { giroPala = "cuchara", giroTorreMax = Math.PI / 2 } = {}) {
  const LIM_TORRE = [-giroTorreMax, giroTorreMax];
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, ...extra });
  const M = {
    amarillo: std(COLORES.amarillo, { roughness: 0.42, metalness: 0.15 }),
    amarilloOsc: std(COLORES.amarilloOsc, { roughness: 0.5 }),
    acero: std(COLORES.acero, { metalness: 0.6, roughness: 0.35 }),
    oscuro: std(COLORES.oscuro, { roughness: 0.8 }),
    goma: std(COLORES.goma, { roughness: 0.95 }),
    cristal: std(COLORES.cristal, { metalness: 0.4, roughness: 0.08, emissive: 0x0a1a33, emissiveIntensity: 0.6 }),
    cromo: std(COLORES.cromo, { metalness: 0.95, roughness: 0.18 }),
    faro: std(COLORES.faro, { emissive: COLORES.faro, emissiveIntensity: 0 }),
    baliza: std(COLORES.baliza, { emissive: COLORES.baliza, emissiveIntensity: 0, transparent: true, opacity: 0.9 }),
  };
  // Piezas que se iluminan cuando son ellas las que se mueven (copias para no teñir todo).
  const resaltables = { brazo: M.amarillo.clone(), antebrazo: M.amarilloOsc.clone(), pala: M.acero.clone(), torre: M.amarillo.clone() };
  for (const m of Object.values(resaltables)) { m.emissive = new THREE.Color(COLORES.acento); m.emissiveIntensity = 0; }

  const caja = (w, h, d, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  };
  const cilindro = (r, h, mat, seg = 20) => new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);

  const raiz = new THREE.Group();          // se desplaza y gira sobre el piso
  raiz.name = "excavadora";

  /* ----------------------------- Sombra ----------------------------- */
  const sombra = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.5),
    new THREE.MeshBasicMaterial({ map: texturaSombra(THREE), transparent: true, depthWrite: false, opacity: 0.6 }));
  sombra.rotation.x = -Math.PI / 2;
  sombra.position.y = 0.002;
  sombra.renderOrder = -1;
  raiz.add(sombra);

  /* ----------------------------- Orugas ----------------------------- */
  const { r, largo: L, ancho } = ORUGA;
  const y0 = r + 0.004;
  const perimetro = 2 * L + 2 * Math.PI * r;
  const geoZapata = new THREE.BoxGeometry(ancho + 0.004, 0.007, 0.011);
  const orugas = [-1, 1].map((lado) => {
    const g = new THREE.Group();
    g.position.x = lado * ORUGA.x;
    g.add(caja(ancho - 0.01, 2 * r - 0.012, L, M.oscuro, 0, y0, 0));            // bastidor interior
    const ruedas = [];
    for (const z of [-L / 2, L / 2]) {                                            // rueda motriz y tensora
      const w = cilindro(r - 0.007, ancho - 0.006, M.acero);
      w.rotation.z = Math.PI / 2;
      w.position.set(0, y0, z);
      g.add(w);
      ruedas.push(w);
    }
    for (const z of [-0.07, 0, 0.07]) {                                           // rodillos de apoyo
      const w = cilindro(0.012, ancho - 0.004, M.amarilloOsc, 14);
      w.rotation.z = Math.PI / 2;
      w.position.set(0, y0 - r + 0.016, z);
      g.add(w);
    }
    const zapatas = [];
    for (let i = 0; i < ORUGA.zapatas; i++) {
      const z = new THREE.Mesh(geoZapata, M.goma);
      g.add(z);
      zapatas.push(z);
    }
    raiz.add(g);
    return { g, ruedas, zapatas, s: 0, lado };
  });

  /** Coloca las zapatas sobre el contorno (estadio) de la oruga según cuánto ha rodado. */
  function colocarZapatas(o) {
    for (let i = 0; i < o.zapatas.length; i++) {
      let s = (o.s + (i * perimetro) / o.zapatas.length) % perimetro;
      if (s < 0) s += perimetro;
      const z = o.zapatas[i];
      if (s < L) { z.position.set(0, y0 - r, L / 2 - s); z.rotation.x = 0; }                               // abajo: va hacia atrás
      else if (s < L + Math.PI * r) { const f = (s - L) / r; z.position.set(0, y0 - r * Math.cos(f), -L / 2 - r * Math.sin(f)); z.rotation.x = f; }
      else if (s < 2 * L + Math.PI * r) { z.position.set(0, y0 + r, -L / 2 + (s - L - Math.PI * r)); z.rotation.x = 0; }
      else { const f = (s - 2 * L - Math.PI * r) / r; z.position.set(0, y0 + r * Math.cos(f), L / 2 + r * Math.sin(f)); z.rotation.x = f; }
    }
    for (const w of o.ruedas) w.rotation.x = o.s / (r - 0.007);
  }
  orugas.forEach(colocarZapatas);

  raiz.add(caja(0.13, 0.03, 0.18, M.oscuro, 0, 0.05, 0));                         // chasis entre orugas
  const corona = cilindro(0.075, 0.015, M.acero, 28);                             // corona de giro
  corona.position.y = 0.072;
  raiz.add(corona);

  /* ------------------------------ Torre ----------------------------- */
  const torre = new THREE.Group();
  torre.position.y = 0.08;
  raiz.add(torre);
  const cuerpo = new THREE.Group();          // lo que vibra con el motor encendido
  torre.add(cuerpo);
  cuerpo.add(caja(0.19, 0.05, 0.22, resaltables.torre, 0, 0.025, -0.015));                 // plataforma
  cuerpo.add(caja(0.19, 0.055, 0.05, M.amarilloOsc, 0, 0.032, -0.135));                    // contrapeso
  cuerpo.add(caja(0.09, 0.025, 0.1, M.amarilloOsc, -0.045, 0.0625, -0.06));                // cofre del motor
  for (const z of [-0.09, -0.07, -0.05, -0.03]) cuerpo.add(caja(0.07, 0.002, 0.006, M.oscuro, -0.045, 0.0755, z));   // rejilla
  const escape = cilindro(0.005, 0.04, M.oscuro, 10);
  escape.position.set(-0.075, 0.09, -0.04);
  cuerpo.add(escape);

  // Cabina a la izquierda (lado +X, mirando hacia +Z), como en las excavadoras reales.
  const cabina = new THREE.Group();
  cabina.position.set(0.05, 0.05, 0.045);
  cuerpo.add(cabina);
  cabina.add(caja(0.075, 0.09, 0.085, M.amarillo, 0, 0.045, 0));
  cabina.add(caja(0.077, 0.05, 0.087, M.cristal, 0, 0.06, 0));
  cabina.add(caja(0.082, 0.008, 0.092, M.amarillo, 0, 0.094, 0));
  const baliza = cilindro(0.008, 0.012, M.baliza, 14);
  baliza.position.set(0.02, 0.104, -0.02);
  cabina.add(baliza);

  // Faros en el frente de la cabina y haces de luz (solo con la luz encendida).
  const haces = [];
  const alfaHaz = texturaHaz(THREE);
  for (const x of [-0.025, 0.025]) {
    const f = caja(0.016, 0.01, 0.004, M.faro, x, 0.082, 0.0445);
    cabina.add(f);
    const geo = new THREE.ConeGeometry(0.045, 0.24, 20, 1, true);
    geo.translate(0, -0.12, 0);
    const haz = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: COLORES.faro, alphaMap: alfaHaz, transparent: true, opacity: 0.32, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    haz.position.copy(f.position).add(new THREE.Vector3(0, 0, 0.003));
    haz.rotation.x = -Math.PI / 2 + 0.22;
    haz.visible = false;
    cabina.add(haz);
    haces.push(haz);
  }

  /* -------------------------- Brazo y pala -------------------------- */
  const brazo = new THREE.Group();
  brazo.position.set(-0.012, 0.05, 0.09);
  torre.add(brazo);
  brazo.add(caja(0.03, 0.034, 0.2, resaltables.brazo, 0, 0, 0.1));
  brazo.add(caja(0.034, 0.02, 0.02, M.acero, 0, 0, 0));                     // buje del brazo

  const antebrazo = new THREE.Group();
  antebrazo.position.z = 0.2;
  brazo.add(antebrazo);
  antebrazo.add(caja(0.024, 0.028, 0.18, resaltables.antebrazo, 0, 0, 0.06));

  const pala = new THREE.Group();
  pala.position.z = 0.15;
  antebrazo.add(pala);
  pala.add(caja(0.064, 0.004, 0.052, resaltables.pala, 0, 0, 0.026));                    // fondo
  pala.add(caja(0.064, 0.036, 0.004, resaltables.pala, 0, -0.018, 0.052));               // labio
  for (const x of [-0.032, 0.032]) pala.add(caja(0.004, 0.036, 0.052, resaltables.pala, x, -0.018, 0.026));   // costados
  for (const x of [-0.022, -0.007, 0.007, 0.022]) {                                       // dientes
    const d = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.012, 8), M.oscuro);
    d.rotation.x = Math.PI;
    d.position.set(x, -0.041, 0.052);
    pala.add(d);
  }

  // Pistones: un cilindro (camisa) y un vástago entre dos anclajes de piezas distintas.
  const ancla = (padre, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); padre.add(o); return o; };
  const pistones = [
    [ancla(torre, -0.012, 0.012, 0.125), ancla(brazo, 0, -0.02, 0.1)],
    [ancla(brazo, 0, 0.022, 0.11), ancla(antebrazo, 0, 0.018, -0.025)],
    [ancla(antebrazo, 0, 0.018, 0.04), ancla(pala, 0, 0.01, -0.006)],
  ].map(([a, b]) => {
    const g = new THREE.Group();
    const camisa = cilindro(0.0065, 1, M.oscuro, 12);
    camisa.geometry.translate(0, 0.5, 0);
    const vastago = cilindro(0.0035, 1, M.cromo, 10);
    vastago.geometry.translate(0, 0.5, 0);
    g.add(camisa, vastago);
    torre.add(g);
    return { a, b, g, camisa, vastago };
  });
  antebrazo.add(caja(0.022, 0.02, 0.03, M.amarilloOsc, 0, 0.004, -0.015));     // talón del antebrazo (anclaje)

  /* ------------------------ Humo y ondas de sonido ------------------------ */
  const humo = Array.from({ length: 7 }, () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0x9aa3b5, transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false;
    cuerpo.add(m);
    return { m, vida: 0 };
  });
  const ondas = Array.from({ length: 4 }, () => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.02, 0.025, 36),
      new THREE.MeshBasicMaterial({ color: COLORES.onda, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    m.visible = false;
    m.position.set(0.05, 0.19, 0.04);
    torre.add(m);
    return { m, vida: 0, espera: 0 };
  });

  /* ------------------------------ Estado ------------------------------ */
  const st = { yaw: 0, brazo: 0, pala: 0, torre: 0, t: 0, humoT: 0, destello: 0 };
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), eje = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();

  function posar() {
    raiz.rotation.y = st.yaw;
    torre.rotation.y = st.torre;
    brazo.rotation.x = -(BASE.brazo + st.brazo);
    antebrazo.rotation.x = BASE.antebrazo;
    pala.rotation.x = BASE.pala + st.pala;
    raiz.updateMatrixWorld(true);
    torre.updateMatrixWorld(true);
    for (const p of pistones) {
      p.a.getWorldPosition(v1);
      p.b.getWorldPosition(v2);
      torre.worldToLocal(v1);
      torre.worldToLocal(v2);
      const largo = v1.distanceTo(v2);
      p.g.position.copy(v1);
      q.setFromUnitVectors(eje, v2.sub(v1).normalize());
      p.g.quaternion.copy(q);
      p.camisa.scale.set(1, largo * 0.58, 1);
      p.vastago.scale.set(1, largo, 1);
    }
  }
  posar();

  /** Reinicia posición y articulaciones (al recolocar o centrar). */
  function reiniciar() {
    Object.assign(st, { yaw: 0, brazo: 0, pala: 0, torre: 0 });
    raiz.position.set(0, 0, 0);
    for (const o of orugas) { o.s = 0; colocarZapatas(o); }
    posar();
  }

  /** Ondas sobre la cabina (claxon/sonido). */
  function pitido() {
    ondas.forEach((o, i) => { o.espera = i * 0.18; o.vida = 1; });
  }
  /** Parpadeo breve de la baliza (luz o encendido). */
  function destello() { st.destello = 0.6; }

  /**
   * Avanza la animación. @param {number} dt segundos
   * @param {{accion:string|null, luz:boolean, sonido:boolean, encendido:boolean}} e
   * @param {import("three").Camera} [camara] para que las ondas miren a la cámara
   */
  function actualizar(dt, e, camara) {
    st.t += dt;
    const a = e.accion;
    let dIzq = 0, dDer = 0;                                          // cuánto rueda cada oruga
    if (a === "avanzar" || a === "retroceder") {
      const d = (a === "avanzar" ? 1 : -1) * VEL.avance * dt;
      raiz.position.x += Math.sin(st.yaw) * d;
      raiz.position.z += Math.cos(st.yaw) * d;
      dIzq = dDer = d;
    } else if (a === "izquierda" || a === "derecha") {
      const w = (a === "izquierda" ? 1 : -1) * VEL.giro * dt;        // izquierda = hacia +X (antihorario visto desde arriba)
      st.yaw += w;
      dIzq = -w * ORUGA.x;
      dDer = w * ORUGA.x;
    } else if (a === "subir" || a === "bajar") {
      st.brazo = limitar(st.brazo + (a === "subir" ? 1 : -1) * VEL.brazo * dt, LIM.brazo);
    } else if (a === "palaIzq" || a === "palaDer") {
      const s = a === "palaIzq" ? 1 : -1;
      // La cabina se detiene en su tope (como la real), aunque la orden siga.
      if (giroPala === "torre") st.torre = limitar(st.torre + s * VEL.torre * dt, LIM_TORRE);
      else st.pala = limitar(st.pala - s * VEL.pala * dt, LIM.pala);    // izquierda = recoger la pala
    }
    // En el tope ya no se mueve: deja de brillar.
    const enTope = giroPala === "torre" && ((a === "palaIzq" && st.torre >= LIM_TORRE[1]) || (a === "palaDer" && st.torre <= LIM_TORRE[0]));
    for (const o of orugas) { o.s += o.lado > 0 ? dIzq : dDer; if (dIzq || dDer) colocarZapatas(o); }

    // Resalta la pieza que se está moviendo.
    const brillo = 0.35 + 0.15 * Math.sin(st.t * 10);
    resaltables.brazo.emissiveIntensity = resaltables.antebrazo.emissiveIntensity = (a === "subir" || a === "bajar") ? brillo : 0;
    resaltables.pala.emissiveIntensity = (a === "palaIzq" || a === "palaDer") && giroPala !== "torre" ? brillo : 0;
    resaltables.torre.emissiveIntensity = (a === "palaIzq" || a === "palaDer") && giroPala === "torre" && !enTope ? brillo * 0.6 : 0;

    // Luz: faros y haces.
    M.faro.emissiveIntensity = e.luz ? 2.2 : 0;
    for (const h of haces) h.visible = !!e.luz;

    // Encendido: baliza girando, vibración y humo.
    st.destello = Math.max(st.destello - dt, 0);
    M.baliza.emissiveIntensity = (e.encendido ? 0.6 + 0.6 * Math.max(Math.sin(st.t * 7), 0) : 0) + st.destello * 3;
    cuerpo.position.y = e.encendido ? Math.sin(st.t * 55) * 0.0006 : 0;
    st.humoT -= dt;
    if (e.encendido && st.humoT <= 0) {
      st.humoT = a ? 0.18 : 0.38;                                    // más humo al trabajar
      const libre = humo.find((h) => h.vida <= 0);
      if (libre) { libre.vida = 1; libre.m.visible = true; libre.m.position.set(-0.075, 0.115, -0.04); }
    }
    for (const h of humo) {
      if (h.vida <= 0) continue;
      h.vida -= dt / 1.4;
      h.m.position.y += 0.05 * dt;
      h.m.position.z -= 0.012 * dt;
      h.m.scale.setScalar(1 + (1 - h.vida) * 2.2);
      h.m.material.opacity = Math.max(h.vida, 0) * 0.45;
      if (h.vida <= 0) h.m.visible = false;
    }

    // Ondas del sonido, siempre de frente a la cámara.
    for (const o of ondas) {
      if (o.vida <= 0) continue;
      if (o.espera > 0) { o.espera -= dt; continue; }
      o.vida -= dt / 0.9;
      o.m.visible = o.vida > 0;
      o.m.scale.setScalar(1 + (1 - o.vida) * 4);
      o.m.material.opacity = Math.max(o.vida, 0) * 0.9;
      if (camara) {
        torre.getWorldQuaternion(q).invert();
        o.m.quaternion.copy(q.multiply(camara.quaternion));
      }
    }
    posar();
  }

  return { raiz, actualizar, reiniciar, pitido, destello };
}
