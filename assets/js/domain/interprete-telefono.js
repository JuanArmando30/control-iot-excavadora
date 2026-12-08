/**
 * Intérprete de GESTOS DEL TELÉFONO (modo Giroscopio). No sabe nada de la página
 * ni de los eventos del navegador: recibe muestras de los sensores y avisa por
 * callbacks, así se puede probar con datos simulados.
 *
 * Conducir sigue siendo INCLINAR DESPACIO (lo resuelve ui/giroscopio.js). Aquí,
 * un control de 4 direcciones moviendo el teléfono DE GOLPE (sin girarlo):
 *
 *     · Levantarlo ↑ / bajarlo ↓ de golpe                  → subir / bajar brazo
 *     · Empujarlo de golpe a la izquierda ← / derecha →    → cabina izquierda / derecha
 *   Luz, sonido, encendido y DETENER van con botones.
 *
 * Solo usa el ACELERÓMETRO (todos los teléfonos lo tienen; el giroscopio de
 * rotación falta en muchos).
 *
 * Cómo se distinguen de la conducción y entre sí:
 *  - Inclinar para conducir es lento; un golpe es brusco. Mientras hay movimiento
 *    brusco (y CALMA_MS después) la inclinación no cambia la conducción: `quieto()`.
 *  - La aceleración lineal se separa en: VERTICAL (sobre la gravedad) → brazo;
 *    LATERAL (horizontal, hacia la derecha de la PANTALLA) → pala; el resto
 *    (hacia adelante / atrás) no se usa. Gana la componente que domine por DOMINIO.
 *  - Los ejes se corrigen con la orientación: si el navegador reporta la
 *    aceleración con el signo invertido (diferencias entre Android e iOS), la
 *    gravedad apunta al revés y se voltea todo; la «derecha» es la de la pantalla
 *    (vertical u horizontal).
 *  - La DIRECCIÓN no se toma del pico más fuerte: al empujar, el arranque suele
 *    ser suave y la frenada brusca (apunta al lado contrario). Se integra la
 *    aceleración desde que empezó el movimiento y gana el sentido en que el
 *    teléfono alcanzó más VELOCIDAD, que es hacia donde se movió de verdad.
 *    Tras VENTANA_MS se decide qué fue y se ignora el rebote durante REFRACTARIO_MS.
 *  - Tras una pala, el empujón contrario durante REGRESO_MS es regresar el teléfono
 *    a su lugar, no la otra pala.
 */

export const AJUSTES_TELEFONO = Object.freeze({
  BRUSCO_ACC: 3,          // m/s² de aceleración lineal = movimiento brusco
  BRUSCO_ROT: 90,         // °/s de rotación = movimiento brusco (si el teléfono tiene giroscopio)
  CALMA_MS: 350,          // sin movimiento brusco este tiempo → la inclinación vuelve a conducir
  GOLPE: 6.5,             // m/s² en vertical para «levantar / bajar de golpe»
  EMPUJON: 6,             // m/s² hacia la izquierda / derecha de la pantalla para «empujar de golpe»
  DOMINIO: 1.25,          // la componente del gesto debe superar a las otras por este factor
  VENTANA_MS: 160,        // tras el primer pico, tiempo para decidir qué gesto fue
  INICIO: 1,              // m/s²: por debajo de esto el teléfono está quieto (inicio del movimiento)
  ATRAS_MS: 400,          // hasta cuánto antes del primer pico se busca el inicio del movimiento
  REFRACTARIO_MS: 800,    // tras un gesto se ignora el rebote
  REGRESO_MS: 1500,       // tras una pala, el empujón contrario en este tiempo es regresar el teléfono
  SUAVE_GRAVEDAD: 0.1,    // filtro para estimar la gravedad si el navegador no la separa
});

const punto = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const largo = (a) => Math.sqrt(punto(a, a));
const escala = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const resta = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const vec = (v) => (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) ? { x: v.x, y: v.y, z: v.z } : null);

export class InterpreteTelefono {
  /**
   * @param {{onGesto:(g:{tipo:"brazo"|"pala", dir:string})=>void}} cb
   * @param {{ajustes?:object}} [op]
   */
  constructor(cb, { ajustes = {} } = {}) {
    this.cb = cb;
    this.a = { ...AJUSTES_TELEFONO, ...ajustes };
    this.reiniciar();
  }

  reiniciar() {
    this.gravedad = null;        // estimada (solo si el navegador no da la aceleración sin gravedad)
    this.ultimoBrusco = -Infinity;
    this.candidato = null;
    this.refractarioHasta = -Infinity;
    this.ultimaPala = null;      // {signo, t}: para ignorar el regreso del teléfono
    this.historial = [];         // últimas muestras {t, aV, aL} para calcular la velocidad del gesto
    this.ultimaLectura = null;   // para pruebas y depuración: {aV, aL, aF}
  }

  /** ¿Sin movimientos bruscos recientes? (la inclinación puede conducir) */
  quieto(t) {
    return !this.candidato && t - this.ultimoBrusco > this.a.CALMA_MS;
  }

  /**
   * Una muestra del sensor de movimiento (evento devicemotion).
   * @param {number} t ms
   * @param {{acc?:{x,y,z}, accG?:{x,y,z}, rot?:{alpha,beta,gamma}, arriba?:{x,y,z}, derecha?:{x,y,z}}} m
   *   acc: aceleración SIN gravedad · accG: CON gravedad (m/s²) · rot: °/s ·
   *   arriba: vector «hacia arriba» del mundo en ejes del teléfono (de la orientación) ·
   *   derecha: eje «derecha» de la PANTALLA en ejes del teléfono (cambia si la pantalla está girada)
   */
  movimiento(t, { acc, accG, rot, arriba, derecha = { x: 1, y: 0, z: 0 } } = {}) {
    let lin = vec(acc);
    const conG = vec(accG);
    let g = null;
    if (lin && conG) {
      g = resta(conG, lin);
    } else if (conG) {
      const k = this.a.SUAVE_GRAVEDAD;
      this.gravedad = this.gravedad ? { x: this.gravedad.x + k * (conG.x - this.gravedad.x), y: this.gravedad.y + k * (conG.y - this.gravedad.y), z: this.gravedad.z + k * (conG.z - this.gravedad.z) } : conG;
      g = this.gravedad;
      lin = resta(conG, g);
    }

    let aV = 0, aL = 0, aF = 0;
    if (lin && g && largo(g) > 4) {
      // Normaliza el signo de los ejes: la «gravedad» del sensor debe apuntar hacia arriba (como la orientación).
      const u = vec(arriba);
      if (u && punto(g, u) < 0) { g = escala(g, -1); lin = escala(lin, -1); }
      const gu = escala(g, 1 / largo(g));
      aV = punto(lin, gu);                                          // + = hacia arriba
      const h = resta(lin, escala(gu, aV));                         // parte horizontal
      const d = vec(derecha) || { x: 1, y: 0, z: 0 };
      const dh = resta(d, escala(gu, punto(d, gu)));                // «derecha» de la pantalla, en horizontal
      const ld = largo(dh);
      if (ld > 0.35) {                                              // si no, la pantalla apunta casi hacia arriba/abajo
        aL = punto(h, escala(dh, 1 / ld));                          // + = hacia la derecha
        aF = Math.sqrt(Math.max(0, punto(h, h) - aL * aL));         // adelante / atrás (no se usa)
      } else {
        aF = largo(h);
      }
    }
    const w = rot && Number.isFinite(rot.alpha) && Number.isFinite(rot.beta) && Number.isFinite(rot.gamma)
      ? { x: rot.beta, y: rot.gamma, z: rot.alpha } : null;
    this.ultimaLectura = { aV, aL, aF };
    this.historial.push({ t, aV, aL });
    while (this.historial.length && this.historial[0].t < t - this.a.ATRAS_MS - this.a.VENTANA_MS - 200) this.historial.shift();

    if ((lin && largo(lin) > this.a.BRUSCO_ACC) || (w && largo(w) > this.a.BRUSCO_ROT)) this.ultimoBrusco = t;
    this._detectar(t, aV, aL, aF);
  }

  _detectar(t, aV, aL, aF) {
    const a = this.a;
    if (t < this.refractarioHasta) return;
    const golpe = Math.abs(aV) >= a.GOLPE && Math.abs(aV) >= a.DOMINIO * Math.hypot(aL, aF);
    const empujon = Math.abs(aL) >= a.EMPUJON && Math.abs(aL) >= a.DOMINIO * Math.hypot(aV, aF);
    let c = this.candidato;
    if (!c) {
      if (!golpe && !empujon) return;
      c = this.candidato = { t0: t, vPico: 0, lPico: 0 };
    }
    if (golpe) c.vPico = Math.max(c.vPico, Math.abs(aV));        // qué eje domina (la dirección se decide abajo)
    if (empujon) c.lPico = Math.max(c.lPico, Math.abs(aL));
    if (t - c.t0 < a.VENTANA_MS) return;
    c.vSigno = c.vPico ? this._sentido("aV", c.t0) : 0;
    c.lSigno = c.lPico ? this._sentido("aL", c.t0) : 0;

    this.candidato = null;
    this.refractarioHasta = t + a.REFRACTARIO_MS;
    this.ultimoBrusco = t;
    const puntosGolpe = c.vSigno ? c.vPico / a.GOLPE : 0;
    let puntosEmpujon = c.lSigno ? c.lPico / a.EMPUJON : 0;
    const p = this.ultimaPala;
    if (puntosEmpujon && p && c.lSigno === -p.signo && t - p.t < a.REGRESO_MS) puntosEmpujon = 0;   // regresar el teléfono
    if (!puntosGolpe && !puntosEmpujon) return;
    if (puntosEmpujon >= puntosGolpe) {
      this.ultimaPala = { signo: c.lSigno, t };
      this.cb.onGesto({ tipo: "pala", dir: c.lSigno > 0 ? "derecha" : "izquierda" });
    } else this.cb.onGesto({ tipo: "brazo", dir: c.vSigno > 0 ? "arriba" : "abajo" });
  }

  /**
   * Sentido real del movimiento en un eje: integra la aceleración desde que el
   * teléfono empezó a moverse y devuelve el signo de la mayor velocidad alcanzada.
   */
  _sentido(eje, t0) {
    const h = this.historial;
    let i = h.findIndex((m) => m.t >= t0);
    if (i < 0) i = h.length - 1;
    while (i > 0 && h[i - 1].t >= t0 - this.a.ATRAS_MS && Math.abs(h[i - 1][eje]) >= this.a.INICIO) i--;   // inicio del movimiento
    let v = 0, vMax = 0, vMin = 0;
    for (let k = i; k < h.length; k++) {
      const dt = k > i ? Math.min(h[k].t - h[k - 1].t, 50) / 1000 : 0;
      v += h[k][eje] * dt;
      vMax = Math.max(vMax, v); vMin = Math.min(vMin, v);
    }
    if (vMax === 0 && vMin === 0) return Math.sign(h[i]?.[eje] || 0);
    return vMax >= -vMin ? 1 : -1;
  }
}
