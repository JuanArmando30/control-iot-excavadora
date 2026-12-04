/**
 * Intérprete de GESTOS DEL TELÉFONO (modo Giroscopio). No sabe nada de la página
 * ni de los eventos del navegador: recibe muestras de los sensores y avisa por
 * callbacks, así se puede probar con datos simulados.
 *
 * Conducir sigue siendo INCLINAR DESPACIO (lo resuelve ui/giroscopio.js). Aquí:
 *
 *   Movimientos rápidos (sensor de movimiento: acelerómetro + giroscopio)
 *     · Levantar el teléfono de golpe ↑ / bajarlo de golpe ↓  → subir / bajar brazo
 *     · Girarlo rápido a la izquierda / derecha sobre el eje
 *       vertical (como voltear a ver a un lado)                → pala izquierda / derecha
 *   Posturas sostenidas (sensor de orientación)
 *     · Ladearlo a la IZQUIERDA (casi de canto) 1 s            → luz
 *     · Ladearlo a la DERECHA 1 s                              → sonido
 *     · Ponerlo BOCA ABAJO 1.5 s y regresarlo                  → encender / apagar
 *
 * Cómo se distinguen de la conducción y entre sí:
 *  - Inclinar para conducir es lento; un golpe o un giro rápido es brusco. Mientras
 *    hay movimiento brusco (y CALMA_MS después) la inclinación no cambia la
 *    conducción: `quieto()` lo indica.
 *  - Un golpe es aceleración en el eje VERTICAL del mundo (proyectada sobre la
 *    gravedad); un giro es rotación ALREDEDOR del eje vertical. Como el giro no
 *    cambia la inclinación, nunca se confunde con conducir.
 *  - El signo del golpe se mide como (aceleración · gravedad): da lo mismo si el
 *    navegador reporta los ejes invertidos (hay diferencias entre Android e iOS).
 *  - Tras el primer pico se espera VENTANA_MS para ver qué domina (golpe o giro) y
 *    luego se ignora el rebote (la frenada del golpe) durante REFRACTARIO_MS.
 *  - Las posturas están más allá de la inclinación «excesiva» (que ya detiene el
 *    carrito), se sostienen con barra de progreso y no se repiten hasta volver a
 *    la postura neutral. Encender/apagar además exige regresar el teléfono: un
 *    teléfono que se cae boca abajo no apaga ni enciende la excavadora.
 */

export const AJUSTES_TELEFONO = Object.freeze({
  BRUSCO_ACC: 3,          // m/s² de aceleración lineal = movimiento brusco
  BRUSCO_ROT: 90,         // °/s de rotación = movimiento brusco
  CALMA_MS: 350,          // sin movimiento brusco este tiempo → la inclinación vuelve a conducir
  GOLPE: 6.5,             // m/s² en vertical para «levantar / bajar de golpe»
  DOMINIO: 1.25,          // la componente vertical debe superar a la horizontal por este factor
  GIRO: 160,              // °/s alrededor del eje vertical para «girar rápido»
  VENTANA_MS: 160,        // tras el primer pico, tiempo para decidir qué gesto fue
  REFRACTARIO_MS: 800,    // tras un gesto se ignora el rebote
  LADO: 70,               // grados de ladeo (respecto a la postura neutral) para luz / sonido
  BOCA_ABAJO: -0.55,      // componente vertical de la pantalla (−1 = pantalla al suelo)
  REGRESO: 0.35,          // … y para considerar que regresó boca arriba
  REGRESO_MS: 4000,       // tiempo para regresarlo tras sostener boca abajo
  SUAVE_GRAVEDAD: 0.1,    // filtro para estimar la gravedad si el navegador no la separa
});

/** Postura → accesorio y tiempo que hay que sostenerla. */
export const POSTURAS = Object.freeze({
  luz: Object.freeze({ ms: 1000 }),
  sonido: Object.freeze({ ms: 1000 }),
  encendido: Object.freeze({ ms: 1500, regresar: true }),
});

const punto = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const largo = (a) => Math.sqrt(punto(a, a));
const vec = (v) => (v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) ? { x: v.x, y: v.y, z: v.z } : null);

export class InterpreteTelefono {
  /**
   * @param {{onGesto:(g:{tipo:"brazo"|"pala"|"accesorio", dir?:string, cual?:string})=>void,
   *          onProgreso:(p:{cual:string, p:number, regresar?:boolean}|null)=>void}} cb
   * @param {{ajustes?:object, posturas?:object}} [op]
   */
  constructor(cb, { ajustes = {}, posturas = POSTURAS } = {}) {
    this.cb = cb;
    this.a = { ...AJUSTES_TELEFONO, ...ajustes };
    this.posturas = posturas;
    this.reiniciar();
  }

  reiniciar() {
    this.gravedad = null;        // estimada (solo si el navegador no da la aceleración sin gravedad)
    this.ultimoBrusco = -Infinity;
    this.candidato = null;
    this.refractarioHasta = -Infinity;
    this.postura = null;         // {cual, desde, hecha}
    this.esperaRegreso = null;   // {cual, hasta}
    this.mostrando = false;
    this.ultimaLectura = null;   // para pruebas y depuración: {aV, aH, giro}
  }

  /** ¿Sin movimientos bruscos recientes? (la inclinación puede conducir) */
  quieto(t) {
    return !this.candidato && t - this.ultimoBrusco > this.a.CALMA_MS;
  }

  /**
   * Una muestra del sensor de movimiento (evento devicemotion).
   * @param {number} t ms
   * @param {{acc?:{x,y,z}, accG?:{x,y,z}, rot?:{alpha,beta,gamma}, arriba?:{x,y,z}}} m
   *   acc: aceleración SIN gravedad · accG: CON gravedad (m/s²) · rot: °/s ·
   *   arriba: vector unitario «hacia arriba» en ejes del teléfono (de la orientación)
   */
  movimiento(t, { acc, accG, rot, arriba } = {}) {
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
      const u = vec(arriba);
      if (u && largo(u) > 0.5) giro = punto(w, u) / largo(u);    // + = antihorario visto desde arriba = a la izquierda
    }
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
      c = this.candidato = { t0: t, vSigno: 0, vPico: 0, gSigno: 0, gPico: 0 };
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
    const puntosGiro = c.gSigno ? c.gPico / a.GIRO : 0;
    if (!puntosGolpe && !puntosGiro) return;
    if (puntosGiro >= puntosGolpe) this.cb.onGesto({ tipo: "pala", dir: c.gSigno > 0 ? "izquierda" : "derecha" });
    else this.cb.onGesto({ tipo: "brazo", dir: c.vSigno > 0 ? "arriba" : "abajo" });
  }

  /**
   * Una muestra de orientación.
   * @param {number} t ms
   * @param {{lado:number, pantallaArriba:number}} o lado: ladeo en grados respecto a la
   *   postura neutral (+ = derecha) · pantallaArriba: componente vertical de la normal de
   *   la pantalla (1 = boca arriba, −1 = boca abajo)
   * @returns {string|null} postura que se está sosteniendo
   */
  orientacion(t, { lado, pantallaArriba }) {
    const a = this.a;
    let cual = null;
    if (pantallaArriba <= a.BOCA_ABAJO) cual = "encendido";
    else if (lado <= -a.LADO) cual = "luz";
    else if (lado >= a.LADO) cual = "sonido";
    if (cual && !this.posturas[cual]) cual = null;

    // Encender/apagar: ya se sostuvo; falta regresarlo boca arriba a tiempo.
    if (this.esperaRegreso) {
      if (pantallaArriba >= a.REGRESO) {
        const listo = t <= this.esperaRegreso.hasta;
        const c = this.esperaRegreso.cual;
        this.esperaRegreso = null;
        this._progreso(null);
        if (listo) this.cb.onGesto({ tipo: "accesorio", cual: c });
      } else if (t > this.esperaRegreso.hasta) {
        this.esperaRegreso = null;
        this._progreso(null);
      }
      return cual;
    }

    if (!cual) {
      this.postura = null;
      this._progreso(null);
      return null;
    }
    if (!this.postura || this.postura.cual !== cual) this.postura = { cual, desde: t, hecha: false };
    if (this.postura.hecha) return cual;                         // ya se disparó: hay que soltar la postura

    const def = this.posturas[cual];
    const p = Math.min(1, (t - this.postura.desde) / def.ms);
    this._progreso({ cual, p });
    if (p >= 1) {
      this.postura.hecha = true;
      if (def.regresar) {
        this.esperaRegreso = { cual, hasta: t + a.REGRESO_MS };
        this._progreso({ cual, p: 1, regresar: true });
      } else {
        this._progreso(null);
        this.cb.onGesto({ tipo: "accesorio", cual });
      }
    }
    return cual;
  }

  _progreso(p) {
    if (!p && !this.mostrando) return;
    this.mostrando = !!p;
    this.cb.onProgreso?.(p);
  }
}
