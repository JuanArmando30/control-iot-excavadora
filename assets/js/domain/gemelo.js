/**
 * Estado del GEMELO DIGITAL (lo que la excavadora 3D debe estar haciendo). No dibuja nada:
 * la vista AR/3D lo lee en cada cuadro.
 *
 * Se alimenta de lo que el servidor DIFUNDE por WSS, en el orden en que lo procesó, así que
 * refleja cualquier modo (Pulso, Joystick, Voz, Giroscopio, IA, Táctil), la DEMO y a otros
 * usuarios conectados a la misma unidad. Imita las reglas de la ESP32:
 *  - un movimiento sigue hasta DETENER, hasta otro movimiento o hasta `movimientoMs` (3 s);
 *  - un paso de DEMO dura su `duracion_ms` (tope de 10 s);
 *  - luz, sonido y encendido son interruptores (su estado lo lleva la página de Control).
 * Si la unidad reporta lo que hace (`reporte_dispositivo`), su reporte manda.
 */
import { CONFIG } from "../config.js";

/** Código del catálogo → acción del modelo (mismos códigos que los mandos). */
const ACCION = Object.freeze({
  [CONFIG.direcciones.arriba]: "avanzar",
  [CONFIG.direcciones.abajo]: "retroceder",
  [CONFIG.direcciones.izquierda]: "izquierda",
  [CONFIG.direcciones.derecha]: "derecha",
  [CONFIG.brazo.arriba]: "subir",
  [CONFIG.brazo.abajo]: "bajar",
  [CONFIG.brazo.izquierda]: "palaIzq",
  [CONFIG.brazo.derecha]: "palaDer",
});
const TOPE_PASO_MS = 10000;

export const ETIQUETA_ACCION = Object.freeze({
  avanzar: "Avanzando", retroceder: "Retrocediendo", izquierda: "Girando a la izquierda", derecha: "Girando a la derecha",
  subir: "Subiendo el brazo", bajar: "Bajando el brazo",
  ...(CONFIG.ar.giroPala === "torre"
    ? { palaIzq: "Girando la cabina a la izquierda", palaDer: "Girando la cabina a la derecha" }
    : { palaIzq: "Pala a la izquierda", palaDer: "Pala a la derecha" }),
});

export class Gemelo extends EventTarget {
  /** @param {{codigoDetener: () => (number|null), ahora?: () => number}} op */
  constructor({ codigoDetener, ahora = () => performance.now() }) {
    super();
    this.codigoDetener = codigoDetener;
    this.ahora = ahora;
    this.movimiento = null;          // {accion, codigo, hasta}
    this.interruptores = { luz: true, sonido: true, encendido: true };
  }

  /** Acción en curso ("avanzar", "subir"…) o null si está quieta. */
  accion() {
    if (this.movimiento && this.ahora() >= this.movimiento.hasta) this._fijar(null);
    return this.movimiento?.accion || null;
  }

  /** Evento del WebSocket del vehículo (el mismo que recibe la página). */
  evento(ev) {
    if (!ev || ev.codigo == null) return;
    const codigo = Number(ev.codigo);
    if (ev.evento === "movimiento_individual") this._orden(codigo, CONFIG.ar.movimientoMs);
    else if (ev.evento === "demo_movimiento") this._orden(codigo, Math.min(Number(ev.datos?.duracion_ms) || CONFIG.ar.movimientoMs, TOPE_PASO_MS));
    else if (ev.evento === "reporte_dispositivo") {
      const a = ev.datos?.accion;
      if (a === "detenido") this.parar();
      else if (a === "ejecutando" && ACCION[codigo] && Number(ev.datos?.duracion_ms) > 0) {
        this._fijar({ accion: ACCION[codigo], codigo, hasta: this.ahora() + Math.min(Number(ev.datos.duracion_ms), TOPE_PASO_MS) });
      }
    }
  }

  _orden(codigo, ms) {
    if (codigo === this.codigoDetener()) { this.parar(); return; }
    if (ACCION[codigo]) { this._fijar({ accion: ACCION[codigo], codigo, hasta: this.ahora() + ms }); return; }
    if (codigo === CONFIG.voz.sonido) this.dispatchEvent(new CustomEvent("pitido"));
    else if (codigo === CONFIG.voz.luz || codigo === CONFIG.voz.encender) this.dispatchEvent(new CustomEvent("destello", { detail: { codigo } }));
  }

  /** DETENER, fin de la DEMO o paro confirmado. */
  parar() { this._fijar(null); }

  /** Estado de luz, sonido y encendido (la página lo deduce de las órdenes difundidas). */
  setInterruptor(codigo, on) {
    const k = { [CONFIG.voz.luz]: "luz", [CONFIG.voz.sonido]: "sonido", [CONFIG.voz.encender]: "encendido" }[codigo];
    if (k) this.interruptores[k] = !!on;
  }

  _fijar(mov) {
    const antes = this.movimiento?.accion || null;
    this.movimiento = mov;
    const ahora = mov?.accion || null;
    if (antes !== ahora) this.dispatchEvent(new CustomEvent("accion", { detail: { accion: ahora } }));
  }
}
