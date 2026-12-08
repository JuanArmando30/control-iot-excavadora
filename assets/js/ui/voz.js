/**
 * Reconocimiento de voz (Web Speech API). Solo captura texto: la decisión
 * de qué enviar la toma la página con el mismo servicio de comandos.
 * Entrega TODAS las alternativas que propone el reconocedor (hasta 3), para
 * que el intérprete use la primera que tenga sentido.
 * Cada sesión usa un reconocedor nuevo (Chrome Android falla al reutilizarlo).
 *
 * Teléfonos:
 *  - Safari (iPhone) a veces nunca marca el resultado como final, y Chrome Android puede terminar
 *    por silencio sin resultado final: si la sesión termina con texto parcial, ese texto se usa.
 *  - Tras un silencio corto con texto parcial se pide terminar (Safari puede seguir escuchando).
 *  - iPhone no deja volver a abrir el micrófono sin un toque: si el reinicio automático falla,
 *    se pide tocar el micrófono (y no se muestra un falso «permiso denegado»).
 */
import { esParo } from "../domain/interprete-voz.js";

const MENSAJES_ERROR = {
  "not-allowed": "Permiso de micrófono denegado. Actívalo desde el candado de la barra de direcciones.",
  "service-not-allowed": "Este navegador no ofrece reconocimiento de voz. Usa Chrome o escribe la orden.",
  "audio-capture": "No se detecta un micrófono.",
  network: "El reconocimiento de voz necesita internet.",
  "no-speech": "No se oyó nada. Inténtalo de nuevo.",
  "language-not-supported": "El español no está disponible para voz en este navegador.",
};

export const vozSoportada = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

const SILENCIO_MS = 1400;          // texto parcial sin cambios este tiempo → se cierra la frase

export class ControlVoz {
  /**
   * @param {{onFrase:(alternativas:string[])=>void, onParoInmediato:()=>void,
   *          onEstado:(txt:string)=>void, onTexto:(txt:string, final:boolean)=>void,
   *          onCambio:(escuchando:boolean)=>void}} cb
   */
  constructor(cb) {
    this.cb = cb;
    this.activa = false;
    this.manosLibres = false;
    this.rec = null;
    this.ultimoParo = 0;
    this.otraVez = false;      // escuchar una frase más aunque no sea manos libres (tras la palabra clave)
  }

  /** Tras esta frase, sigue escuchando una más (se dijo solo la palabra clave). */
  escucharDeNuevo() { if (this.activa) this.otraVez = true; }

  alternar() { this.activa ? this.detener() : this.iniciar(); }

  iniciar() {
    if (!vozSoportada()) { this.cb.onEstado("Reconocimiento de voz no disponible en este navegador."); return; }
    if (!window.isSecureContext) { this.cb.onEstado("La voz solo funciona en páginas HTTPS."); return; }
    this.activa = true;
    this._sesion(false);           // dentro del toque del usuario
  }

  detener() {
    this.activa = false;
    const rec = this.rec;
    this.rec = null;
    try { rec?.abort(); } catch { /* */ }
    this.cb.onCambio(false);
  }

  /** @param {boolean} automatica reinicio sin toque del usuario (tras la palabra clave o en manos libres). */
  _sesion(automatica) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = "es-MX";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;
    this.rec = rec;
    const vigente = () => this.rec === rec;
    let parcial = [];              // últimas alternativas aún no finales de esta frase
    let entregada = false;         // ya se entregó una frase en esta sesión (sin manos libres solo va una)
    let silencio = null;
    const cerrarPorSilencio = () => {
      clearTimeout(silencio);
      silencio = setTimeout(() => { if (vigente() && parcial.length) { try { rec.stop(); } catch { /* */ } } }, SILENCIO_MS);
    };
    const entregar = (alternativas) => {
      parcial = [];
      clearTimeout(silencio);
      if (alternativas.some(esParo)) { this._paro(); return; }    // "alto" en cualquier alternativa
      entregada = true;
      this.cb.onFrase(alternativas);
    };

    rec.onstart = () => { if (vigente()) { this.cb.onCambio(true); this.cb.onEstado("Escuchando… habla ahora."); } };
    rec.onresult = (e) => {
      if (!vigente()) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const txt = res[0].transcript;
        this.cb.onTexto(txt, res.isFinal);
        const alternativas = Array.from(res, (a) => a.transcript).filter((t) => t && t.trim());
        if (!res.isFinal) {
          if (esParo(txt)) { parcial = []; this._paro(); continue; }  // "alto" sin esperar el resultado final
          parcial = alternativas;
          cerrarPorSilencio();
          continue;
        }
        if (entregada && !this.manosLibres) continue;
        entregar(alternativas);
        if (!this.manosLibres) { try { rec.stop(); } catch { /* */ } }
      }
    };
    rec.onerror = (e) => {
      if (!vigente() || e.error === "aborted") return;
      if (automatica && (e.error === "not-allowed" || e.error === "service-not-allowed")) {
        // iPhone: no se puede reabrir el micrófono sin un toque. No es un permiso denegado.
        this.activa = false;
        this.cb.onEstado("Toca el micrófono para decir la orden.");
        return;
      }
      this.cb.onEstado(MENSAJES_ERROR[e.error] || "Error de voz: " + e.error);
      if (e.error !== "no-speech") this.activa = false;
    };
    rec.onend = () => {
      if (!vigente()) return;
      clearTimeout(silencio);
      // Terminó sin resultado final (Safari en iPhone, o corte por silencio): se usa lo último que se oyó.
      if (parcial.length && !(entregada && !this.manosLibres)) {
        this.cb.onTexto(parcial[0], true);
        entregar(parcial);
      }
      this.cb.onCambio(false);
      const otraVez = this.otraVez;
      this.otraVez = false;
      if (this.activa && (this.manosLibres || otraVez) && !document.hidden) {
        setTimeout(() => { if (this.activa) this._sesion(true); }, otraVez ? 150 : 400);
      } else {
        this.activa = false;
      }
    };
    try { rec.start(); } catch (err) {
      this.activa = false;
      this.cb.onEstado(automatica ? "Toca el micrófono para decir la orden." : "No se pudo iniciar el micrófono.");
      this.cb.onCambio(false);
    }
  }

  _paro() {
    const ahora = Date.now();
    if (ahora - this.ultimoParo < 1500) return;       // parcial + final = un solo paro
    this.ultimoParo = ahora;
    this.cb.onParoInmediato();
  }
}
