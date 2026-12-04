/**
 * Intérprete de GESTOS DEL TELÉFONO (modo Giroscopio). No sabe nada de la página
 * ni de los eventos del navegador: recibe muestras de los sensores y avisa por
 * callbacks, así se puede probar con datos simulados.
 *
 * Conducir sigue siendo INCLINAR DESPACIO (lo resuelve ui/giroscopio.js). Aquí:
 *
 *   Movimientos rápidos (sensor de movimiento: acelerómetro + giroscopio)
 *     · Levantar el teléfono de golpe ↑ / bajarlo de golpe ↓  → subir / bajar brazo
 *     · Girarlo rápido a la izquierda / derecha como un volante
 *       (rotar la pantalla, sin ladearlo) y regresarlo         → pala izquierda / derecha
 *   Luz, sonido, encendido y DETENER van con botones.
 *
 * Cómo se distinguen de la conducción y entre sí:
 *  - Inclinar para conducir es lento; un golpe o un giro rápido es brusco. Mientras
 *    hay movimiento brusco (y CALMA_MS después) la inclinación no cambia la
 *    conducción: `quieto()` lo indica.
 *  - Un golpe es aceleración en el eje VERTICAL del mundo (proyectada sobre la
 *    gravedad). Un giro es rotación alrededor del eje que SALE DE LA PANTALLA
 *    (rotationRate.alpha), el mismo sin importar cómo se sostenga el teléfono, y
 *    debe dominar sobre la rotación de los otros ejes: ladear rápido (eje largo)
 *    o cabecear (eje corto) no cuenta como pala.
 *  - Se lleva la cuenta de cuántos grados quedó girado el teléfono tras una pala
 *    (integrando el giroscopio): mientras siga girado, el giro contrario es la
 *    muñeca regresando a su lugar, no la otra pala (aunque tarde en regresarlo).
 *  - El signo del golpe se mide como (aceleración · gravedad): da lo mismo si el
 *    navegador reporta los ejes invertidos (hay diferencias entre Android e iOS).
 *  - Tras el primer pico se espera VENTANA_MS para ver qué domina (golpe o giro) y
 *    luego se ignora el rebote (la frenada del golpe) durante REFRACTARIO_MS.
 */

export const AJUSTES_TELEFONO = Object.freeze({
  BRUSCO_ACC: 3,          // m/s² de aceleración lineal = movimiento brusco
  BRUSCO_ROT: 90,         // °/s de rotación = movimiento brusco
  CALMA_MS: 350,          // sin movimiento brusco este tiempo → la inclinación vuelve a conducir
  GOLPE: 6.5,             // m/s² en vertical para «levantar / bajar de golpe»
  DOMINIO: 1.25,          // la componente vertical debe superar a la horizontal por este factor
  GIRO: 120,              // °/s alrededor del eje de la pantalla para «girar rápido» (como volante)
  DOMINIO_GIRO: 1,        // ese giro debe superar a la rotación de los otros dos ejes por este factor
  GIRADO: 12,             // grados: tras una pala, si sigue girado más que esto, el giro contrario es el regreso
  REGRESO_MS: 8000,       // … pero solo durante este tiempo (luego un giro contrario vuelve a contar)
  VENTANA_MS: 160,        // tras el primer pico, tiempo para decidir qué gesto fue
  REFRACTARIO_MS: 800,    // tras un gesto se ignora el rebote
  SUAVE_GRAVEDAD: 0.1,    // filtro para estimar la gravedad si el navegador no la separa
});

const punto = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const largo = (a) => Math.sqrt(punto(a, a));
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
    this.ultimaPala = null;      // {signo, t, az0}: para ignorar el regreso de la muñeca
    this.anguloZ = 0;            // grados girados alrededor del eje de la pantalla (integrado)
    this.tPrevio = null;
    this.ultimaLectura = null;   // para pruebas y depuración: {aV, aH, giro}
  }

  /** ¿Sin movimientos bruscos recientes? (la inclinación puede conducir) */
  quieto(t) {
    return !this.candidato && t - this.ultimoBrusco > this.a.CALMA_MS;
  }

  /**
   * Una muestra del sensor de movimiento (evento devicemotion).
   * @param {number} t ms
   * @param {{acc?:{x,y,z}, accG?:{x,y,z}, rot?:{alpha,beta,gamma}}} m
   *   acc: aceleración SIN gravedad · accG: CON gravedad (m/s²) · rot: °/s
   *   (alpha = alrededor del eje de la pantalla, beta = eje corto, gamma = eje largo)
   */
  movimiento(t, { acc, accG, rot } = {}) {
    let lin = vec(acc);
    const conG = vec(accG);
    let g = null;
    if (lin && conG) {
      g = { x: conG.x - lin.x, y: conG.y - lin.y, z: conG.z - lin.z };
    } else if (conG) {
      const k = this.a.SUAVE_GRAVEDAD;
      this.gravedad = this.gravedad
        ? { x: this.gravedad.x + k * (conG.x - this.gravedad.x), y: this.gravedad.y + k * (conG.y - this.gravedad.y), z: this.gravedad.z + k * (conG.z - this.gravedad.z) }
        : conG;
      g = this.gravedad;
      lin = { x: conG.x - g.x, y: conG.y - g.y, z: conG.z - g.z };
    }

    let aV = 0, aH = 0;
    if (lin && g && largo(g) > 4) {
      const gl = largo(g);
      aV = punto(lin, g) / gl;                                    // + = hacia arriba (sin importar el signo de los ejes)
      aH = Math.sqrt(Math.max(0, punto(lin, lin) - aV * aV));
    }
    let giro = 0, rotTotal = 0;
    const w = rot && Number.isFinite(rot.alpha) && Number.isFinite(rot.beta) && Number.isFinite(rot.gamma)
      ? { x: rot.beta, y: rot.gamma, z: rot.alpha } : null;      // °/s alrededor de x, y, z del teléfono
    if (w) {
      rotTotal = largo(w);
      const dt = this.tPrevio == null ? 0 : Math.min(Math.max(t - this.tPrevio, 0), 100);
      this.anguloZ += w.z * dt / 1000;
      // + = antihorario visto de frente a la pantalla = la parte de arriba va a la izquierda
      if (Math.abs(w.z) >= this.a.DOMINIO_GIRO * Math.hypot(w.x, w.y)) giro = w.z;
    }
    this.tPrevio = t;
    this.ultimaLectura = { aV, aH, giro };

    if ((lin && largo(lin) > this.a.BRUSCO_ACC) || rotTotal > this.a.BRUSCO_ROT) this.ultimoBrusco = t;
    this._detectar(t, aV, aH, giro);
  }

  _detectar(t, aV, aH, giro) {
    const a = this.a;
    if (t < this.refractarioHasta) return;
    const golpe = Math.abs(aV) >= a.GOLPE && Math.abs(aV) >= a.DOMINIO * aH;
    const vuelta = Math.abs(giro) >= a.GIRO;
    let c = this.candidato;
    if (!c) {
      if (!golpe && !vuelta) return;
      c = this.candidato = { t0: t, az0: this.anguloZ, vSigno: 0, vPico: 0, gSigno: 0, gPico: 0 };
    }
    if (golpe && (!c.vSigno || Math.sign(aV) === c.vSigno)) {
      c.vSigno = c.vSigno || Math.sign(aV);                      // dirección = la del primer pico (el impulso, no la frenada)
      c.vPico = Math.max(c.vPico, Math.abs(aV));
    }
    if (vuelta && (!c.gSigno || Math.sign(giro) === c.gSigno)) {
      c.gSigno = c.gSigno || Math.sign(giro);
      c.gPico = Math.max(c.gPico, Math.abs(giro));
    }
    if (t - c.t0 < a.VENTANA_MS) return;

    this.candidato = null;
    this.refractarioHasta = t + a.REFRACTARIO_MS;
    this.ultimoBrusco = t;
    const puntosGolpe = c.vSigno ? c.vPico / a.GOLPE : 0;
    let puntosGiro = c.gSigno ? c.gPico / a.GIRO : 0;
    const p = this.ultimaPala;
    const sigueGirado = p && (c.az0 - p.az0) * p.signo > a.GIRADO && t - p.t < a.REGRESO_MS;
    if (puntosGiro && sigueGirado && c.gSigno === -p.signo) puntosGiro = 0;   // la muñeca regresando
    if (!puntosGolpe && !puntosGiro) return;
    if (puntosGiro >= puntosGolpe) {
      this.ultimaPala = { signo: c.gSigno, t, az0: c.az0 };
      this.cb.onGesto({ tipo: "pala", dir: c.gSigno > 0 ? "izquierda" : "derecha" });
    } else this.cb.onGesto({ tipo: "brazo", dir: c.vSigno > 0 ? "arriba" : "abajo" });
  }
}
