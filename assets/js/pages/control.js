/**
 * Página de CONTROL: mando horizontal con dos controles (conducción a la
 * izquierda, brazo y cabina a la derecha), bloque central (luz, sonido,
 * encendido y DETENER), seis modos de manejo (Pulso, Joystick, Voz,
 * Giroscopio, IA con gestos de la mano y Táctil) y panel
 * de conectividad, todo en una sola pantalla.
 * Botón «AR» (barra superior): gemelo digital en realidad aumentada (o en 3D sin AR) con el
 * mismo mando encima, sin importar el modo; la excavadora 3D imita lo que difunde el servidor.
 * El seguimiento (último movimiento e historial) está en Monitoreo. La DEMO se elige e inicia aquí y se
 * vigila para bloquear el mando mientras corre y para que DETENER la cancele.
 *
 * Modo INVITADO (`index.html?invitado`): con la reserva de esta pestaña, los
 * mismos seis modos sobre la unidad reservada, solo con los comandos y DEMO
 * permitidos a invitados; reloj de la reserva y latido en la barra superior.
 */
import { CONFIG } from "../config.js";
import { api } from "../api/vehiculo-api.js";
import { claveStore } from "../core/clave-store.js";
import { WS } from "../core/ws-client.js";
import { Catalogo, DIRECCIONES } from "../domain/catalogo.js";
import { ComandoService, FASE } from "../domain/comando-service.js";
import { DemoService } from "../domain/demo-service.js";
import { demoPreferida } from "../domain/demo-preferida.js";
import { interpretar, esParo, FRASES_EJEMPLO } from "../domain/interprete-voz.js";
import { buscarPalabraClave } from "../domain/palabra-clave.js";
import { Gemelo } from "../domain/gemelo.js";
import { VisorAR, soportaAR } from "../ui/ar/visor-ar.js";
import { Botonera } from "../ui/botonera.js";
import { Joystick } from "../ui/joystick.js";
import { ControlVoz, vozSoportada } from "../ui/voz.js";
import { Giroscopio } from "../ui/giroscopio.js";
import { DemoVisor } from "../ui/demo-visor.js";
import { ControlGestos } from "../ui/gestos.js";
import { Tactil } from "../ui/tactil.js";
import { abrirDialogoClave, inicializarClave } from "../ui/clave-dialog.js";
import { $, el, toast, vibrar, avisoEstado } from "../ui/dom.js";
import { abrirModal } from "../ui/modales.js";
import { mio } from "../api/auth-api.js";
import { invitado } from "../api/invitado-api.js";
import { elegirUnidad, identidadWs, resolverUnidad } from "../core/unidad-activa.js";
import { iniciarConectividad, montarSelectorUnidad, soltarAlCerrarSesion, pintarVehiculo } from "./comun.js";
import { hayReservaInvitado, navInvitado } from "../core/modo-invitado.js";

/* Etapa 8: la unidad sale de la sesión (dueño: las suyas; empresa: su inventario;
   sin sesión: la de exhibición). Con sesión, el servidor autoriza por unidad. */
const MODO_INVITADO = new URLSearchParams(location.search).has("invitado");
if (!MODO_INVITADO && hayReservaInvitado()) {     // con reserva en esta pestaña, Control es el del invitado
  location.replace("index.html?invitado");
  await new Promise(() => {});
}
const RESERVA = MODO_INVITADO ? await invitado.recuperar() : null;
if (MODO_INVITADO && !RESERVA) {                // sin reserva vigente en esta pestaña: al catálogo
  location.replace("invitado.html");
  await new Promise(() => {});
}
if (RESERVA) navInvitado(true);                 // sin Monitoreo ni Administración en el menú
const UNIDAD = RESERVA
  ? { usuario: null, opciones: [{ id: RESERVA.id_vehiculo, nombre: "" }], id: RESERVA.id_vehiculo, aviso: "" }
  : await resolverUnidad();
const V = UNIDAD.id;
const ES_DUENO = UNIDAD.usuario?.rol === "usuario" && UNIDAD.opciones.some((o) => o.id === V && o.nombre);
const O = CONFIG.origen;
/* Invitado: mismas operaciones que `api`, con el token de la reserva (solo su unidad). */
const API = RESERVA ? {
  comandos: async () => (await invitado.estado()).comandos.map((c) => ({ ...c, descripcion: null, activo: true })),
  moverPorCodigo: (v, codigo, origen) => invitado.mover(v, codigo, origen),
  interpretarVoz: (v, texto, anterior) => invitado.interpretarVoz(v, texto, anterior),
  demos: async () => (await invitado.estado()).demos.map((d) => ({ ...d, activo: true })),
  ejecucionDemo: (v) => invitado.ejecucion(v),
  iniciarDemo: (v, d) => invitado.iniciarDemo(v, d),
  cancelarDemo: (v) => invitado.cancelarDemo(v),
  movimientosDemo: async () => [],
} : api;
let reservaViva = !!RESERVA;
/** ¿Puede enviar órdenes? Sesión/clave, o el invitado mientras dure su reserva. */
const puedeControlar = () => (RESERVA ? reservaViva : claveStore.puedeControlar());
/** Sin permiso: al invitado se le explica que terminó; a los demás, iniciar sesión. */
const pedirAcceso = (op) => (RESERVA ? terminarInvitado("Tu reserva terminó.") : abrirDialogoClave(op));
const MODOS = ["pulso", "joystick", "voz", "giro", "ia", "tactil"];
const AYUDA = {
  pulso: "Pulso: cada toque envía una orden. Izquierda: conducción · derecha: brazo y cabina.",
  joystick: "Joystick: arrastra una perilla (una a la vez); al soltar vuelve al centro y se envía DETENER.",
  voz: "Voz: di «Excavadora» y luego lo que quieras (la IA lo entiende: «excavadora, haz lo contrario de reversa»). Sin la palabra clave se usan órdenes directas («avanza y luego gira»). «Alto» detiene al instante.",
  giro: "Giroscopio: inclina despacio para conducir; con el teléfono nivelado, muévelo de golpe hacia arriba o abajo (brazo) o hacia la izquierda o derecha (girar la cabina); también puedes deslizar el dedo sobre el teléfono dibujado para girar la cabina. Luz, sonido, encendido y DETENER con sus botones. «Gestos» muestra la guía.",
  tactil: "Táctil: desliza el dedo (o arrastra con el mouse) en línea recta; cada deslizamiento envía una orden. Brazo, cabina y accesorios con botones.",
  ia: "IA: ✊ puño y mueve la mano para conducir, ✌️ victoria para brazo y cabina, 👍 🤟 ☝️ sostenidos para luz, sonido y encendido. ✋ mano abierta = DETENER.",
};
const NOMBRE_MANDO = { conduccion: "Conducción", brazo: "Brazo y cabina" };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------ Estado ------------------------------ */
let catalogo = new Catalogo();
let wsAbierto = false;
let modo = leerModo();
/** Dirección sostenida (Joystick o Giroscopio). Solo un mando a la vez (una orden en vuelo). */
const mantener = { mando: null, dir: null, timer: null, origen: O.joystick };

const demo = new DemoService({ api: API, vehiculoId: V, listar: ES_DUENO ? () => mio.demos(V) : null });
const comandos = new ComandoService({
  api: API, vehiculoId: V, puedeControlar, obtenerCatalogo: () => catalogo, demoActiva: () => demo.activa, wsActivo: () => wsAbierto,
});
const { ws } = iniciarConectividad({
  barra: true, idVehiculo: V,
  identidad: RESERVA ? `invitado-${RESERVA.id_reserva}` : identidadWs(),
  obtenerTicket: RESERVA ? () => invitado.ticketWs(V) : undefined,
});
if (!RESERVA) soltarAlCerrarSesion(ws);
/** Una sola línea de retroalimentación (sustituye a la lista de mensajes). */
const log = (etq, txt) => {
  const p = $("lineaEstado");
  p.textContent = `${etq} · ${txt}`;
  p.dataset.tipo = etq === "Error" ? "error" : "";
};

/* ------------------------------ Vista ------------------------------- */
const mandoEl = $("mando");
const botonera = new Botonera({
  crucetas: { conduccion: $("cruceta"), brazo: $("crucetaBrazo"), brazoGiro: $("botonesGiro") },
  secundarios: $("secundarios"),
  onPulsar: (codigo, origenUi) => enviar(codigo, origenUi === "cruceta" ? O.pulso : O.boton),
});
const joysticks = {
  conduccion: new Joystick($("joystick"), $("joyPerilla"), { onDireccion: (d) => alCambiarDireccion("conduccion", d) }),
  brazo: new Joystick($("joystickBrazo"), $("joyPerillaBrazo"), { onDireccion: (d) => alCambiarDireccion("brazo", d) }),
};
const algunJoystickActivo = () => Object.values(joysticks).some((j) => j.activo);

const giroEstado = (txt, tipo = "") => { const p = $("giroEstado"); p.textContent = txt; p.dataset.tipo = tipo; };
const giroscopio = new Giroscopio($("nivel"), {
  onDireccion: (d) => alCambiarDireccion("conduccion", d, O.giroscopio),
  onEstado: giroEstado,
  onGesto: (g) => alGestoTelefono(g),
  onCambio: (on) => {
    const b = $("btnGiro");
    b.setAttribute("aria-pressed", String(on));
    b.querySelector("use").setAttribute("href", `assets/icons/sprite.svg#${on ? "i-pause" : "i-play"}`);
    b.querySelector("span").textContent = on ? "Pausar" : "Activar";
    $("btnCentrar").disabled = !on;
  },
});
$("btnGiro").addEventListener("click", () => {
  if (giroscopio.activo) { giroscopio.pausar(); return; }
  if (!puedeMover()) { explicarBloqueo(); return; }
  giroscopio.activar();               // primera llamada dentro del toque: iOS exige gesto del usuario
});
$("btnCentrar").addEventListener("click", () => giroscopio.centrar());
$("btnGuiaGiro").addEventListener("click", abrirGuiaGiro);

/* Gestos del teléfono (modo Giroscopio): brazo y cabina sin botones. */
async function alGestoTelefono(g) {
  const cmd = catalogo.direccion(g.dir, "brazo");
  const nombre = cmd ? Catalogo.etiqueta(cmd) : (g.tipo === "brazo" ? `Brazo ${g.dir}` : `Cabina ${g.dir}`);
  if (!cmd) { giroEstado(`${nombre}: no está disponible en esta unidad.`, "aviso"); return; }
  if (!puedeMover()) { explicarBloqueo(); return; }
  if (mantener.dir) return;                          // una orden a la vez (no debería pasar: los gestos piden el teléfono nivelado)
  vibrar(25);
  if (g.tipo === "pala") marcarPala(g.dir);
  giroEstado(`${nombre}: enviando…`);
  const r = await enviar(cmd.codigo, O.giroscopio);
  if (r?.ok) giroEstado(`${nombre} ✓`, "ok");
  else if (r) giroEstado(`${nombre}: no se pudo enviar.`, "error");
}

function marcarPala(dir) {
  const m = $("nivel").querySelector(`[data-pala="${dir}"]`);
  m?.classList.add("on");
  setTimeout(() => m?.classList.remove("on"), 700);
}

/* Respaldo táctil: deslizar el dedo (o arrastrar con el mouse) sobre el teléfono dibujado gira la cabina. */
{
  const zona = $("nivel");
  let ini = null;
  zona.addEventListener("pointerdown", (e) => {
    if (modo !== "giro") return;
    ini = { x: e.clientX, y: e.clientY, id: e.pointerId };
    try { zona.setPointerCapture(e.pointerId); } catch { /* */ }
  });
  zona.addEventListener("pointerup", (e) => {
    if (!ini || e.pointerId !== ini.id) return;
    const dx = e.clientX - ini.x, dy = e.clientY - ini.y;
    ini = null;
    if (Math.abs(dx) < 40 || Math.abs(dx) < 1.5 * Math.abs(dy)) {
      giroEstado("Para girar la cabina, desliza a la izquierda o a la derecha sobre el teléfono.", "aviso");
      return;
    }
    if (giroscopio.dir || mantener.dir) { giroEstado("Para girar la cabina, primero nivela el teléfono (deja de conducir).", "aviso"); return; }
    alGestoTelefono({ tipo: "pala", dir: dx < 0 ? "izquierda" : "derecha" });
  });
  zona.addEventListener("pointercancel", () => { ini = null; });
}

/** Guía de gestos en una ventana (en el teléfono no roba espacio al indicador). Pausa el giroscopio mientras se lee. */
const GUIA_GIRO = [
  ["📱", "Conducir", "Inclina el teléfono despacio: lejos de ti avanza, hacia ti retrocede, a los lados gira. Vuelve a la postura neutral para detener."],
  ["↕️", "Brazo", "Con el teléfono nivelado, levántalo de golpe (sube) o bájalo de golpe (baja). Un golpe = una orden."],
  ["↔️", "Cabina", "Con el teléfono nivelado, empújalo de golpe hacia la izquierda o la derecha, sin girarlo (como deslizarlo unos 10 cm en el aire), y regrésalo con calma. Un empujón = una orden. También puedes deslizar el dedo a la izquierda o derecha sobre el teléfono dibujado."],
  ["🎯", "Centrar", "Toma la postura actual como neutral (por ejemplo, si cambias de posición)."],
  ["🔘", "Luz, sonido, encendido y DETENER", "Con sus botones. Inclinar de más o perder el sensor también detiene el carrito."],
];
function abrirGuiaGiro() {
  if (giroscopio.activo) giroscopio.pausar("En pausa mientras ves la guía. Toca «Activar» para seguir.");
  abrirModal({
    titulo: "Gestos del teléfono",
    cuerpo: [el("div", { class: "ia-guia guia-giro" }, GUIA_GIRO.map(([emo, nom, txt]) => el("div", { class: "ia-fila" }, [
      el("span", { class: "ia-emo", text: emo, attrs: { "aria-hidden": "true" } }),
      el("span", { class: "ia-nom", text: nom }, [el("small", { text: txt })]),
    ])))],
    acciones: [{ texto: "Entendido", clase: "btn-primary" }],
  });
}

/** Modo Táctil: cada deslizamiento (dedo o mouse) envía un pulso de conducción. */
const ETIQUETA_DIR = { arriba: "Avanzar", abajo: "Retroceder", izquierda: "Girar a la izquierda", derecha: "Girar a la derecha" };
const tactilEstado = (txt, tipo = "") => { const p = $("tactilEstado"); p.textContent = txt; p.dataset.tipo = tipo; };
const tactil = new Tactil($("tactil"), $("tactilLienzo"), {
  onDeslizar: async (dir) => {
    const cmd = catalogo.direccion(dir, "conduccion");
    if (!cmd) return;
    vibrar(15);
    tactilEstado(`${ETIQUETA_DIR[dir]}: enviando…`);
    const r = await enviar(cmd.codigo, O.tactil);
    if (r?.ok) tactilEstado(`${ETIQUETA_DIR[dir]} ✓ · desliza otra vez para la siguiente orden.`, "ok");
    else if (r) tactilEstado(`${ETIQUETA_DIR[dir]}: no se pudo enviar.`, "error");
  },
  onAviso: (txt) => tactilEstado(txt, "aviso"),
  onBloqueado: () => explicarBloqueo(),
});

/** Modo IA: gestos con la mano frente a la cámara (MediaPipe, en el dispositivo). */
const gestos = new ControlGestos({
  escena: $("iaEscena"), video: $("iaVideo"), lienzo: $("iaLienzo"), etiqueta: $("iaEtiqueta"), carga: $("iaCarga"), guia: $("guiaIA"),
}, {
  onDireccion: (mando, dir) => alCambiarDireccion(mando, dir, O.ia),
  onAccesorio: (codigo) => {
    if (mantener.dir || !puedeMover()) return;        // una orden a la vez
    vibrar(25);
    enviar(codigo, O.ia);
  },
  onEstado: (txt, tipo = "") => { const p = $("iaEstado"); p.textContent = txt; p.dataset.tipo = tipo; },
  onCambio: (on) => {
    const b = $("btnIA");
    b.setAttribute("aria-pressed", String(on));
    b.querySelector("use").setAttribute("href", `assets/icons/sprite.svg#${on ? "i-pause" : "i-play"}`);
    b.querySelector("span").textContent = on ? "Pausar cámara" : "Activar cámara";
  },
});
$("btnIA").addEventListener("click", () => {
  if (gestos.activo || gestos.cargando) { gestos.pausar(); return; }
  if (!puedeMover()) { explicarBloqueo(); return; }
  gestos.activar();                   // dentro del toque: el navegador pide permiso de cámara
});
$("btnGuiaIA")?.addEventListener("click", abrirGuiaIA);   // «?.»: un index.html viejo en caché no rompe la página

/**
 * Guía de gestos con la mano en una ventana: en el teléfono la cámara se queda con todo el espacio.
 * Se mueve el mismo nodo (no una copia) para que siga marcando gestos disponibles; al cerrar vuelve a su lugar.
 * La cámara se pausa mientras se lee (no se ve la imagen y no debe mover el carrito sin que se note).
 */
function abrirGuiaIA() {
  if (gestos.activo || gestos.cargando) gestos.pausar("En pausa mientras ves la guía. Toca «Activar cámara» para seguir.");
  const guia = $("guiaIA");
  const casa = guia.parentElement;
  guia.classList.add("en-modal");
  const ctx = abrirModal({
    titulo: "Gestos con la mano",
    cuerpo: [el("p", { class: "ayuda mt-0 mb-2", text: "Primero muestra la mano abierta ✋; luego haz el gesto y muévela como un joystick." }), guia],
    acciones: [{ texto: "Entendido", clase: "btn-primary" }],
  });
  ctx.form.closest(".modal").addEventListener("hide.bs.modal", () => {
    guia.classList.remove("en-modal");
    casa.append(guia);
  }, { once: true });
}

/** Reproduce en el mando (en el modo que esté abierto) lo que hace la DEMO. */
const demoVisor = new DemoVisor({
  botonera,
  joysticks: {
    conduccion: { base: $("joystick"), perilla: $("joyPerilla") },
    brazo: { base: $("joystickBrazo"), perilla: $("joyPerillaBrazo") },
  },
  nivel: $("nivel"), tarjeta: $("demoPaso"), stop: $("btnStop"),
  marcas: [$("guiaIA"), $("iaEscena"), $("tactil")],   // IA: guía y flechas de la cámara · Táctil: flechas de la superficie
  tactil,                                              // Táctil: la DEMO dibuja su trazo
  obtenerCatalogo: () => catalogo,
});

function soltarMantenido() {
  clearInterval(mantener.timer);
  mantener.timer = null;
  mantener.dir = null;
  mantener.mando = null;
}

/* ------------------------- Envío de comandos ------------------------ */
function puedeMover() {
  return catalogo.cargado && !!puedeControlar() && !demo.activa && wsAbierto;
}

async function enviar(codigo, origen) {
  if (!puedeMover()) { explicarBloqueo(); return null; }
  const r = await comandos.enviar(codigo, origen);
  if (r.ok && r.estado === "aceptado") {
    const m = r.respuesta;
    log(m.comando, `registrado por la API · ${m.clientes_notificados} cliente(s) WSS`);
  } else if (!r.ok && r.estado === "rechazado") {
    toast(r.mensaje, "error");
  }
  return r;
}

function detenerMovimiento(origen) {
  return comandos.detener(origen);
}

/** DETENER global: cancela la DEMO si corre; si no, envía DETENER. */
async function detenerTodo(origen = O.boton) {
  vibrar(40);
  soltarMantenido();              // evita que soltar el joystick envíe un segundo DETENER
  cancelarSecuenciaVoz("cancelada con DETENER", { parar: false });   // el DETENER se envía abajo
  for (const j of Object.values(joysticks)) j.soltar();
  giroscopio.pausar("Pausado por DETENER. Toca «Activar» para seguir.");
  tactil.cancelar();
  if (gestos.activo) { gestos.bloquear(); $("iaEstado").textContent = "DETENER: abre la mano ✋ para volver a empezar."; }
  if (!puedeControlar()) { pedirAcceso({ motivo: "Escribe la clave para poder enviar DETENER." }); return; }
  if (demo.activa) {
    try {
      await demo.cancelar();
      log("DEMO", "Cancelación aceptada por la API");
      return;
    } catch (e) {
      if (e.status !== 409) { toast(e.message, "error"); log("Error", e.message); }
    }
  }
  await detenerMovimiento(origen);
}

comandos.addEventListener("fase", (e) => {
  botonera.aplicarFase(e.detail);
  if (e.detail.codigo === catalogo.detener?.codigo) pintarStop(e.detail.fase);
});
comandos.addEventListener("paro", (e) => {
  if (e.detail.ok) gemelo.parar();
  if (e.detail.ok) log("DETENER", "registrado por la API (no confirma ejecución física)");
  else { toast("DETENER falló: " + e.detail.mensaje, "error"); log("Error", "DETENER: " + e.detail.mensaje); }
});
comandos.addEventListener("fallo", (e) => {
  const err = e.detail.error;
  log("Error", err.message);
  if (err.status === 401) { perderAcceso(err.message); }
  else if (err.status === 409) demo.sincronizar().catch(() => {});
  else toast(err.message, "error");
});

function pintarStop(fase) {
  const b = $("btnStop");
  b.classList.toggle("is-sending", fase === FASE.ENVIANDO);
  b.classList.toggle("is-ok", fase === FASE.ACEPTADO);
  b.classList.toggle("is-error", fase === FASE.ERROR);
  $("stopEstado").textContent = { enviando: "Enviando…", aceptado: "Registrado", error: "Error" }[fase] || "";
  if (fase === FASE.ACEPTADO || fase === FASE.ERROR) {
    clearTimeout(pintarStop.t);
    pintarStop.t = setTimeout(() => pintarStop(""), 1500);
  }
}

/* ------------------------------ Joystick ---------------------------- */
function alCambiarDireccion(mando, dir, origen = O.joystick) {
  if (mantener.mando && mantener.mando !== mando) return;    // el otro mando tiene el control
  clearInterval(mantener.timer);
  mantener.timer = null;
  const cmd = dir ? catalogo.direccion(dir, mando) : null;
  if (modo === "joystick" || modo === "giro" || modo === "ia") log(NOMBRE_MANDO[mando], cmd ? Catalogo.etiqueta(cmd) : "neutral");

  if (!cmd) {
    if (mantener.dir) {                 // volvió al centro, se soltó, se niveló o se perdió el sensor
      const o = mantener.origen;
      soltarMantenido();
      detenerMovimiento(o);
    }
    actualizarControles();
    return;
  }
  mantener.mando = mando;
  mantener.dir = dir;
  mantener.origen = origen;
  vibrar(10);
  enviar(cmd.codigo, origen);
  if (CONFIG.tiempos.mantenerMs > 0) {
    mantener.timer = setInterval(() => {
      if (mantener.mando === mando && mantener.dir === dir && puedeMover()) comandos.enviar(cmd.codigo, origen);
    }, CONFIG.tiempos.mantenerMs);
  }
  actualizarControles();
}

/* ------------------------------- Voz -------------------------------- */
const voz = new ControlVoz({
  onFrase: (txt) => ejecutarFrase(txt),
  onParoInmediato: () => { pintarVoz("ALTO → DETENER", "ok"); log("Voz", "alto"); detenerTodo(O.voz); },
  onEstado: (txt) => { $("vozEstado").textContent = txt; },
  onTexto: (txt, final) => { const p = $("vozTexto"); p.textContent = txt; p.classList.toggle("interino", !final); },
  onCambio: (on) => {
    const b = $("btnMic");
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    $("txtMic").textContent = on ? "Escuchando… habla ahora" : "Toca el micrófono y habla";
  },
});

function pintarVoz(texto, tipo = "") {
  const r = $("vozResultado");
  r.textContent = texto;
  r.className = "voz-res " + tipo;
}

/**
 * Secuencia de voz en curso: cambiar `id` la cancela (DETENER, otra frase o cambio de modo).
 * `temporizado`: origen del paso con duración que se está sosteniendo ("avanza 3 segundos"), o null.
 */
const vozSecuencia = { id: 0, ultima: [], ultimasDuraciones: [], plan: "", temporizado: null };

/**
 * Corta la secuencia de voz en curso (si hay) y lo dice en pantalla. Si cortó un paso con duración,
 * envía DETENER (`parar`), para que el movimiento no siga: quien ya envía su propio DETENER o arranca
 * otro movimiento enseguida pasa `parar: false`.
 */
function cancelarSecuenciaVoz(motivo, { parar = true } = {}) {
  if (vozSecuencia.plan) pintarVoz(`${vozSecuencia.plan} · ${motivo}.`, "no");
  const temporizado = vozSecuencia.temporizado;
  vozSecuencia.temporizado = null;
  vozSecuencia.plan = "";
  vozSecuencia.id++;
  if (temporizado && parar && puedeControlar()) detenerMovimiento(temporizado);
  const ia = $("vozIA");
  if (ia.classList.contains("pensando")) { ia.classList.remove("pensando"); pintarIA(`🤖 Orden ${motivo}.`); }
}
const nombreCodigo = (c) => Catalogo.etiqueta(catalogo.porCodigo(c));

/* ---------------------------- Voz con IA ---------------------------- */
const LLAVE_IA = "vehiculoIot.vozIA";
const vozIA = {
  activa: (() => { try { return localStorage.getItem(LLAVE_IA) !== "no"; } catch { return true; } })(),
  armadoHasta: 0,            // tras decir solo «excavadora»: la siguiente frase va a la IA
  timer: null,
};
const FRASES_IA = ["excavadora, haz lo contrario de reversa", "excavadora, avanza 2 segundos y toca el claxon",
  "excavadora, excava", "excavadora, ahora al revés"];
const ACCESORIOS = new Set([CONFIG.voz.luz, CONFIG.voz.sonido, CONFIG.voz.encender]);
const pintarIA = (texto = "") => { const p = $("vozIA"); p.textContent = texto; p.hidden = !texto; };
const segundosTxt = (s) => `${Number.isInteger(s) ? s : s.toFixed(1)} s`;

function desarmarIA() {
  vozIA.armadoHasta = 0;
  clearTimeout(vozIA.timer);
}
function armarIA() {
  vozIA.armadoHasta = Date.now() + CONFIG.vozIA.esperaOrdenMs;
  pintarIA("🤖 Te escucho… dime la orden.");
  voz.escucharDeNuevo();
  clearTimeout(vozIA.timer);
  vozIA.timer = setTimeout(() => { if (vozIA.armadoHasta && Date.now() >= vozIA.armadoHasta) { desarmarIA(); pintarIA(""); } },
    CONFIG.vozIA.esperaOrdenMs + 50);
}

/**
 * @param {string|string[]} entrada frase escrita o alternativas del reconocedor.
 * @param {{escrita?:boolean}} [op] escrita en el cuadro de texto: con la IA activa va directo a la IA.
 * «Alto» nunca espera a la IA. Con la IA activa, la frase con la palabra clave (o la que sigue a
 * decir solo la palabra clave) la interpreta la IA; el resto, el intérprete local de siempre.
 */
async function ejecutarFrase(entrada, { escrita = false } = {}) {
  const opciones = [].concat(entrada).map((t) => String(t).trim()).filter(Boolean);
  if (!opciones.length) return;
  if (vozIA.activa && !opciones.some(esParo)) {
    const conClave = opciones.map((t) => ({ t, c: buscarPalabraClave(t) })).find((x) => x.c);
    const armado = Date.now() < vozIA.armadoHasta;
    if (conClave || armado || escrita) {
      const orden = conClave ? conClave.c.orden : opciones[0];
      if (conClave && conClave.t !== opciones[0]) $("vozTexto").textContent = conClave.t;
      if (!orden) { armarIA(); return; }
      desarmarIA();
      await ejecutarConIA(orden);
      return;
    }
  }
  desarmarIA();
  pintarIA("");
  await ejecutarLocal(opciones);
}

/** La IA (en el backend) propone un plan; aquí se valida otra vez y se ejecuta con los envíos de siempre. */
async function ejecutarConIA(orden) {
  if (!puedeControlar()) { pedirAcceso(); return; }
  if (demo.activa) { pintarVoz("Ya hay una DEMO en ejecución. Di «alto» para cancelarla.", "no"); return; }
  cancelarSecuenciaVoz("cancelada por una orden nueva");
  const id = vozSecuencia.id;
  pintarIA(`🤖 Pensando: «${orden}»…`);
  pintarVoz("");
  $("vozIA").classList.add("pensando");
  let r;
  try {
    r = await API.interpretarVoz(V, orden.slice(0, 300), vozSecuencia.ultima);
  } catch (e) {
    if (id !== vozSecuencia.id) return;                      // DETENER u otra frase mientras pensaba
    $("vozIA").classList.remove("pensando");
    if (e.status === 401) { pintarIA(""); perderAcceso(e.message); return; }
    if ([403, 404, 409, 422].includes(e.status)) { pintarIA(""); pintarVoz(e.message, "no"); return; }
    // IA no configurada, sin cuota, lenta o sin red: se entiende con el intérprete local.
    const motivo = e.status === 429 || e.status === 503 ? e.message : "La IA no respondió.";
    pintarIA(`🤖 ${/intérprete local/.test(motivo) ? motivo : motivo.replace(/\.?$/, "; uso el intérprete local.")}`);
    await ejecutarLocal([orden]);
    return;
  }
  if (id !== vozSecuencia.id) return;
  $("vozIA").classList.remove("pensando");
  pintarIA(`🤖 ${r.respuesta}`);
  log("Voz IA", `${r.accion} · ${r.modelo} · ${r.ms} ms`);

  if (r.accion === "detener") { await detenerTodo(O.vozIA); return; }
  if (r.accion === "demo") { await iniciarDemoPorVoz(); return; }
  if (r.accion !== "mover" || !r.pasos.length) { pintarVoz("Sin movimientos.", "no"); return; }

  const pasos = r.pasos.map((p) => p.codigo);
  const faltan = pasos.filter((c) => !catalogo.esActivo(c));
  if (faltan.length) { pintarVoz(`No disponible en el catálogo: ${[...new Set(faltan)].map(nombreCodigo).join(", ")}.`, "no"); return; }
  if (!puedeMover()) { pintarVoz("Control bloqueado: " + motivoBloqueo(), "no"); return; }
  const duraciones = r.pasos.map((p) => (p.segundos ? Math.round(p.segundos * 1000) : 0));
  vozSecuencia.ultima = pasos;
  vozSecuencia.ultimasDuraciones = duraciones;
  await ejecutarSecuencia(pasos, textoPlan(pasos, duraciones), "", { origen: O.vozIA, duraciones });
}

async function iniciarDemoPorVoz() {
  const d = demoElegida();
  if (!d) { pintarVoz("No hay DEMO activas: créalas en Administración.", "no"); return; }
  if (demo.activa) { pintarVoz("Ya hay una DEMO en ejecución. Di «alto» para cancelarla.", "no"); return; }
  if (!puedeMover()) { pintarVoz("Control bloqueado: " + motivoBloqueo(), "no"); return; }
  pintarVoz(`Iniciando DEMO «${d.nombre}»…`, "ok");
  await iniciarDemoElegida(d);
}

/** Intérprete local (sin IA): se usa la primera alternativa que se entienda; "alto" en cualquiera gana. */
async function ejecutarLocal(opciones) {
  const lecturas = opciones.map((t) => ({ texto: t, i: interpretar(t) }));
  const paro = lecturas.find((l) => l.i && (l.i.tipo === "stop" || l.i.tipo === "cancelar"));
  const util = paro || lecturas.find((l) => l.i && (l.i.tipo !== "secuencia" || l.i.pasos.length)) || lecturas[0];
  const { texto, i } = util;
  if (util !== lecturas[0]) $("vozTexto").textContent = texto;     // muestra la alternativa que se usó

  if (!i) { pintarVoz(`No entendí «${texto}». Prueba: «avanza», «sube el brazo», «prende la luz».`, "no"); return; }
  if (i.tipo === "stop" || i.tipo === "cancelar") { pintarVoz("DETENER", "ok"); await detenerTodo(O.voz); return; }
  if (i.tipo === "demo") { await iniciarDemoPorVoz(); return; }

  let pasos = i.pasos || [];
  let duraciones = i.duraciones || [];
  if (i.tipo === "repetir") {
    if (!vozSecuencia.ultima.length) { pintarVoz("No hay una orden anterior para repetir.", "no"); return; }
    pasos = vozSecuencia.ultima;
    duraciones = vozSecuencia.ultimasDuraciones;
  }
  if (!pasos.length) {
    const negada = i.partes?.some((p) => p.negada);
    pintarVoz(negada ? "Entendido: no hago nada." : `No entendí «${texto}». Prueba: «gira a la izquierda» o «gira la cabina a la derecha».`, negada ? "ok" : "no");
    return;
  }

  // Valida todo contra el catálogo antes de mover nada.
  const faltan = pasos.filter((c) => !catalogo.esActivo(c));
  if (faltan.length) { pintarVoz(`No disponible en el catálogo: ${[...new Set(faltan)].map(nombreCodigo).join(", ")}.`, "no"); return; }
  if (!puedeMover()) { pintarVoz("Control bloqueado: " + motivoBloqueo(), "no"); return; }

  const ignorado = i.partes?.filter((p) => p.codigo == null && !p.negada).map((p) => `«${p.texto}»`) || [];
  const nota = ignorado.length ? ` (no entendí ${ignorado.join(", ")})` : "";
  vozSecuencia.ultima = pasos;
  vozSecuencia.ultimasDuraciones = duraciones;
  await ejecutarSecuencia(pasos, textoPlan(pasos, duraciones), nota, { duraciones });
}

/** "Avanzar 3 s → Luz": nombre de cada paso y su duración, si la tiene. */
const textoPlan = (pasos, duraciones = []) =>
  pasos.map((c, k) => nombreCodigo(c) + (duraciones[k] ? ` ${segundosTxt(duraciones[k] / 1000)}` : "")).join(" → ");

/**
 * @param {{origen?:string, duraciones?:number[]}} [op] duraciones (ms, 0 = normal): el paso se reenvía cada
 *   `renovarMs` (la ESP32 corta cada orden a los 3 s) y, al cumplirse el tiempo, se envía DETENER salvo que
 *   el siguiente paso sea otro movimiento (ese lo reemplaza sin frenar). Si el paso se corta antes (otra
 *   frase, bloqueo o error de red), también se envía DETENER: un paso con duración nunca queda andando.
 */
async function ejecutarSecuencia(pasos, plan, nota, { origen = O.voz, duraciones = [] } = {}) {
  // Una frase nueva reemplaza a la anterior; si esta empieza con un accesorio, primero frena lo que hubiera.
  cancelarSecuenciaVoz("cancelada por una orden nueva", { parar: ACCESORIOS.has(pasos[0]) || !pasos.length });
  const id = vozSecuencia.id;
  vozSecuencia.plan = plan;
  /** Termina la secuencia antes de tiempo: avisa y, si había un paso con duración en curso, lo frena. */
  const cortar = (texto) => {
    vozSecuencia.plan = "";
    pintarVoz(`${plan} · ${texto}`, "no");
    if (vozSecuencia.temporizado && puedeControlar()) detenerMovimiento(origen);
    vozSecuencia.temporizado = null;
  };
  for (let k = 0; k < pasos.length; k++) {
    if (id !== vozSecuencia.id) return;                                // cancelada
    if (!puedeMover()) { cortar(`detenido: ${motivoBloqueo()}`); return; }
    const ms = duraciones[k] || 0;
    const avance = pasos.length > 1 ? ` (${k + 1}/${pasos.length})` : "";
    const durante = ms ? ` durante ${segundosTxt(ms / 1000)}` : "";
    pintarVoz(`${plan}${avance} · ${nombreCodigo(pasos[k])}${durante}…${nota}`, "ok");
    const r = await enviar(pasos[k], origen);
    if (id !== vozSecuencia.id) return;
    if (!r?.ok) { cortar(`no se pudo enviar ${nombreCodigo(pasos[k])}.`); return; }
    if (ms > 0) {
      vozSecuencia.temporizado = origen;
      const fin = performance.now() + ms;
      // Se mide contra el reloj (no se suman esperas): la latencia de la red no alarga el paso.
      for (let resta = ms; resta > 0; resta = fin - performance.now()) {
        await espera(Math.min(resta, CONFIG.vozIA.renovarMs));
        if (id !== vozSecuencia.id) return;
        if (fin - performance.now() <= 30) break;
        if (!puedeMover()) { cortar(`detenido: ${motivoBloqueo()}`); return; }
        const otra = await enviar(pasos[k], origen);
        if (id !== vozSecuencia.id) return;
        if (!otra?.ok) { cortar(`no se pudo continuar ${nombreCodigo(pasos[k])}.`); return; }
      }
      const siguiente = pasos[k + 1];
      const reemplaza = siguiente != null && !ACCESORIOS.has(siguiente);
      if (!reemplaza) {
        vozSecuencia.temporizado = null;
        const det = await detenerMovimiento(origen);
        if (id !== vozSecuencia.id) return;
        if (!det?.ok) { cortar(`no se pudo enviar DETENER: ${det?.mensaje || "error de red"}. Di «alto» o usa el botón DETENER.`); return; }
      }
    } else if (k < pasos.length - 1) await espera(CONFIG.voz.pasoMs);
  }
  if (id !== vozSecuencia.id) return;
  vozSecuencia.temporizado = null;
  vozSecuencia.plan = "";
  pintarVoz(`${plan} · registrado por la API ✓${nota}`, "ok");
}

$("btnMic").addEventListener("click", () => {
  if (!puedeControlar()) { pedirAcceso(); return; }
  voz.alternar();
});
$("chkManosLibres").addEventListener("change", (e) => { voz.manosLibres = e.target.checked; });
$("formOrden").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("txtOrden").value.trim().slice(0, 120);
  if (!t) return;
  $("txtOrden").value = "";
  $("vozTexto").textContent = t;
  ejecutarFrase(t, { escrita: true });
});
const chipVoz = (f, ia) => el("button", { class: ia ? "chip chip-ia" : "chip", text: f, attrs: { type: "button" },
  on: { click: () => { $("vozTexto").textContent = f; ejecutarFrase(f); } } });
function pintarChipsVoz() {
  $("chipsVoz").replaceChildren(...(vozIA.activa ? FRASES_IA.map((f) => chipVoz(f, true)) : []),
    ...FRASES_EJEMPLO.map((f) => chipVoz(f, false)));
}
pintarChipsVoz();
const chkIA = $("chkVozIA");
chkIA.checked = vozIA.activa;
chkIA.addEventListener("change", (e) => {
  vozIA.activa = e.target.checked;
  try { localStorage.setItem(LLAVE_IA, vozIA.activa ? "si" : "no"); } catch { /* modo privado */ }
  desarmarIA();
  pintarIA(vozIA.activa ? "🤖 IA activa: di «Excavadora» y luego tu orden." : "");
  pintarChipsVoz();
});
if (!vozSoportada()) {
  $("vozEstado").textContent = "Este navegador no tiene reconocimiento de voz. Escribe la orden o dicta con el teclado del teléfono.";
}

/* ---------------------- Gemelo digital (AR / 3D) ---------------------- */
/* Un solo botón, en la barra superior, para cualquier modo. La excavadora 3D se mueve con lo
   que el servidor difunde por WSS (este mando, la DEMO u otros usuarios): no envía órdenes. */
const gemelo = new Gemelo({ codigoDetener: () => catalogo.detener?.codigo ?? null });
/** En AR la cámara trasera y el movimiento del teléfono ya los usa la realidad aumentada. */
const MODOS_SIN_AR = new Set(["giro", "ia"]);
const AVISO_SIN_AR = "Giroscopio e IA (gestos con la cámara) no funcionan dentro de AR: úsalos fuera de la vista AR.";
let modoAntesAR = null;
const visorAR = new VisorAR({
  ui: {
    capa: $("capaAR"), escena: $("arEscena"), ranura: $("arRanura"), mando: mandoEl, tipo: $("arTipo"),
    accion: $("arAccion"), pista: $("arPista"),
    btnSalir: $("btnSalirAR"), btnTamano: $("btnTamanoAR"), btnRecolocar: $("btnRecolocarAR"), btnMando: $("btnMandoAR"),
  },
  gemelo,
  onEntrar: (tipo) => {
    $("btnAR").setAttribute("aria-pressed", "true");
    if (tipo !== "ar") return;
    if (MODOS_SIN_AR.has(modo)) {
      modoAntesAR = modo;
      setModo("pulso");
      toast("Giroscopio e IA no funcionan dentro de AR: cambié a Pulso mientras tanto.", "info");
    }
    for (const b of botonesModo) {
      if (!MODOS_SIN_AR.has(b.dataset.modo)) continue;
      b.dataset.titulo ??= b.title;
      b.disabled = true;
      b.title = "No disponible dentro de AR";
    }
  },
  onSalir: () => {
    $("btnAR").setAttribute("aria-pressed", "false");
    for (const b of botonesModo) {
      if (!MODOS_SIN_AR.has(b.dataset.modo)) continue;
      b.disabled = false;
      b.title = b.dataset.titulo || b.title;
    }
    if (modoAntesAR) { const m = modoAntesAR; modoAntesAR = null; setModo(m); }
    $("btnAR").focus();
  },
  onAviso: (texto, tipo) => toast(texto, tipo),
});
visorAR.conexion(false);
$("btnAR").addEventListener("click", () => visorAR.abrir());     // sin esperas antes: AR exige el gesto del usuario
soportaAR().then((si) => {
  visorAR.ar = si;
  const b = $("btnAR");
  b.querySelector("span").textContent = si ? "AR" : "3D";
  b.title = si ? "Ver el gemelo digital de la excavadora en realidad aumentada (funciona con cualquier modo)"
    : "Ver el gemelo digital de la excavadora en 3D (este dispositivo no tiene realidad aumentada)";
  b.setAttribute("aria-label", si ? "Ver la excavadora en realidad aumentada" : "Ver la excavadora en 3D");
});

/* ------------------------------- DEMO ------------------------------- */
/* Botón «Demo» (fila central, visible en todos los modos). Abre un panel para
   elegir la DEMO e iniciarla (el panel es la confirmación). Mientras corre
   muestra el avance y tocarlo la cancela (igual que DETENER). Crear o editar
   DEMO se hace en Administración (enlace desde el panel). */
const btnDemo = $("btnDemo");

const demoElegida = () => demoPreferida.resolver(V, demo.demos);

async function cargarDemos() {
  try { await demo.cargar(); } catch (e) { log("Error", "DEMO: " + e.message); }
  pintarBotonDemo();
}

function pintarBotonDemo() {
  const e = demo.estado;
  const tieneClave = !!puedeControlar();
  btnDemo.classList.toggle("is-demo", e.activa);
  btnDemo.style.setProperty("--avance", e.activa && e.total ? `${Math.round((e.orden / e.total) * 100)}%` : "0%");
  btnDemo.querySelector("use").setAttribute("href", `assets/icons/sprite.svg#${e.activa ? "i-stop" : "i-play"}`);
  btnDemo.querySelector(".cbtn-txt").textContent = e.activa ? (e.total ? `Demo ${e.orden}/${e.total}` : "Demo…") : "Demo";
  const titulo = e.activa ? `DEMO «${e.nombre || "en curso"}» en ejecución. Toca para cancelarla.` : "Elegir e iniciar una DEMO";
  btnDemo.title = titulo;
  btnDemo.setAttribute("aria-label", titulo);
  btnDemo.setAttribute("aria-haspopup", e.activa ? "false" : "dialog");
  btnDemo.disabled = demo.solicitando
    || (e.activa ? !tieneClave : !(tieneClave && wsAbierto && catalogo.cargado && !mantener.dir));
}

async function iniciarDemoElegida(d) {
  // Nada más debe estar moviendo el carrito cuando arranca la DEMO.
  for (const j of Object.values(joysticks)) j.soltar();
  giroscopio.pausar("Pausado: DEMO en ejecución.");
  gestos.bloquear();
  cancelarSecuenciaVoz("cancelada: inicia una DEMO", { parar: false });   // la DEMO toma el control
  try {
    const r = await demo.iniciar(d.id_demo);
    demoPreferida.guardar(V, d.id_demo);                     // la próxima vez aparece preseleccionada
    log("DEMO", `«${r.nombre}» aceptada · ${r.total_movimientos} movimientos`);
    toast(`DEMO «${r.nombre}» en ejecución. DETENER la cancela.`, "ok");
    return true;
  } catch (e) {
    log("Error", "DEMO: " + e.message);
    if (e.status === 401) { perderAcceso(e.message); }
    else toast("DEMO: " + e.message, "error");
    return false;
  } finally {
    pintarBotonDemo();
  }
}

/** Panel para elegir la DEMO (radio) e iniciarla; enlace a Administración para crear o editar. */
function abrirPanelDemo() {
  const demos = demo.demos;
  const elegida = demoElegida();
  const crear = RESERVA ? null : { texto: demos.length ? "Crear o editar" : "Crear DEMO", clase: "btn-outline-light me-auto",
    alPulsar: () => { location.href = ES_DUENO ? "administracion.html" : "administracion.html#demo"; } };
  if (!demos.length) {
    abrirModal({
      titulo: "DEMO",
      cuerpo: [el("p", { class: "mb-0", text: "No hay DEMO activas para este vehículo. Créalas (y agrega sus pasos) en Administración." })],
      acciones: [crear, { texto: "Cerrar", clase: "btn-outline-secondary" }].filter(Boolean),
    });
    return;
  }
  const pasos = new Map();
  const opciones = demos.map((d) => {
    const txtPasos = el("small", { class: "demo-pasos", text: "Consultando pasos…" });
    pasos.set(d.id_demo, txtPasos);
    return el("label", { class: "demo-opcion" }, [
      el("input", { attrs: { type: "radio", name: "demo", value: d.id_demo, checked: d.id_demo === elegida?.id_demo, required: true } }),
      el("span", { class: "demo-opcion-txt" }, [
        el("strong", { text: d.nombre }),
        el("small", { text: d.descripcion || "Sin descripción" }),
        txtPasos,
      ]),
    ]);
  });
  abrirModal({
    titulo: "Elegir DEMO",
    cuerpo: [
      el("p", { class: "small text-secondary-emphasis", text: "La DEMO mueve la excavadora sola, paso a paso. DETENER la cancela en cualquier momento." }),
      el("div", { class: "demo-lista", attrs: { role: "radiogroup", "aria-label": "DEMO disponibles" } }, opciones),
    ],
    acciones: [
      ...(crear ? [crear] : []),
      { texto: "Cancelar", clase: "btn-outline-secondary" },
      {
        texto: "Iniciar DEMO", clase: "btn-primary", tipo: "submit",
        alPulsar: async ({ form }) => {
          const d = demos.find((x) => x.id_demo === Number(form.elements.demo.value));
          if (!d) throw new Error("Elige una DEMO.");
          if (!puedeMover()) throw new Error("Control bloqueado: " + motivoBloqueo());
          if (!(await iniciarDemoElegida(d))) throw new Error("No se pudo iniciar la DEMO.");
        },
      },
    ],
    alAbrir: () => {
      // Número de pasos y duración aproximada de cada DEMO (consulta sin clave).
      for (const d of demos) {
        if (d.pasos != null) {                     // la lista del dueño ya los trae (incluye sus DEMO privadas)
          const n = pasos.get(d.id_demo);
          const seg = d.duracion_total_ms / 1000;
          if (!d.pasos) { n.textContent = "Sin pasos: agrégalos en Mis vehículos"; n.closest("label").querySelector("input").disabled = true; }
          else n.textContent = `${d.pasos} paso${d.pasos === 1 ? "" : "s"} · ~${seg.toFixed(seg < 10 ? 1 : 0)} s${d.ambito === "privada" ? " · propia" : ""}`;
          continue;
        }
        API.movimientosDemo(V, d.id_demo).then((m) => {
          const seg = m.reduce((t, x) => t + x.duracion_ms + x.pausa_ms, 0) / 1000;
          const n = pasos.get(d.id_demo);
          if (!m.length) {
            n.textContent = "Sin pasos: agrégalos en Administración";
            n.closest("label").querySelector("input").disabled = true;
          } else n.textContent = `${m.length} paso${m.length === 1 ? "" : "s"} · ~${seg.toFixed(seg < 10 ? 1 : 0)} s`;
        }).catch(() => { pasos.get(d.id_demo).textContent = "No se pudieron consultar los pasos"; });
      }
    },
  });
}

btnDemo.addEventListener("click", async () => {
  if (demo.activa) { await detenerTodo(O.boton); return; }
  if (!puedeControlar()) { pedirAcceso({ motivo: "Iniciar una DEMO requiere la clave de operador." }); return; }
  abrirPanelDemo();
});
demoPreferida.alCambiar(V, pintarBotonDemo);

/* ------------------------ Accesorios interruptor ------------------------ */
/* Luz, sonido y encendido alternan su estado con cada orden. El estado se toma
   de lo que difunde el servidor por WSS (incluye órdenes de otros clientes y de
   la DEMO) y se recuerda en este navegador. No hay confirmación del ESP. */
// v3: los estados guardados antes suponían otro estado inicial (quedaron invertidos); se descartan.
const LLAVE_INTERRUPTORES = `vehiculoIot.interruptores.v3.${V}`;
try {
  localStorage.removeItem(`vehiculoIot.interruptores.${V}`);
  localStorage.removeItem(`vehiculoIot.interruptores.v2.${V}`);
} catch { /* */ }
const interruptores = (() => {
  let guardado = {};
  try { guardado = JSON.parse(localStorage.getItem(LLAVE_INTERRUPTORES) || "{}") || {}; } catch { /* */ }
  // Sin dato guardado, cada accesorio arranca con su estado inicial (luz y excavadora encendidas).
  return Object.fromEntries(Object.entries(CONFIG.interruptores)
    .map(([c, t]) => [c, typeof guardado[c] === "boolean" ? guardado[c] : !!t.inicial]));
})();
for (const [c, on] of Object.entries(interruptores)) { botonera.setInterruptor(Number(c), on); gemelo.setInterruptor(Number(c), on); }

function alternarInterruptor(codigo, { avisar }) {
  const txt = CONFIG.interruptores[codigo];
  if (!txt) return;
  interruptores[codigo] = !interruptores[codigo];
  try { localStorage.setItem(LLAVE_INTERRUPTORES, JSON.stringify(interruptores)); } catch { /* */ }
  botonera.setInterruptor(codigo, interruptores[codigo]);
  gemelo.setInterruptor(codigo, interruptores[codigo]);
  const on = interruptores[codigo];
  const mensaje = on ? txt.on : txt.off;
  log(catalogo.porCodigo(codigo)?.nombre || "Accesorio", mensaje);
  if (avisar) {
    avisoEstado({
      icono: CONFIG.iconos[codigo] || "i-bolt", titulo: mensaje, encendido: on,
      detalle: on ? "El botón queda encendido; tócalo de nuevo para apagar." : "Toca el botón de nuevo para encender.",
    });
  }
}

demo.addEventListener("cambio", (e) => {
  mandoEl.classList.toggle("en-demo", e.detail.activa);       // mando atenuado: solo brilla lo que hace la DEMO
  if (!e.detail.activa) demoVisor.fin();
  if (e.detail.evento === "demo_finalizada" || e.detail.evento === "demo_cancelada") gemelo.parar();
  else if (e.detail.evento === "demo_iniciada") demoVisor.inicio(e.detail.nombre, e.detail.total);
  pintarBotonDemo();
  if (e.detail.evento === "demo_iniciada") log("DEMO", `«${e.detail.nombre}» en ejecución`);
  if (e.detail.fin) log("DEMO", e.detail.fin);
  actualizarControles();
});

/* ---------------------------- WebSocket ----------------------------- */
ws.addEventListener("estado", (e) => {
  const antes = wsAbierto;
  wsAbierto = e.detail.estado === WS.ABIERTO;
  visorAR.conexion(wsAbierto);
  if (wsAbierto && !antes) {
    log("WSS", "En línea · " + e.detail.detalle);
    demo.sincronizar().catch(() => {});     // recupera eventos perdidos durante el corte
  } else if (!wsAbierto && antes) {
    log("WSS", "Sesión perdida · " + (e.detail.detalle || ""));
  }
  actualizarControles();
});
ws.addEventListener("registro", (e) => log("WSS", e.detail));
ws.addEventListener("mensaje", (e) => {
  const ev = e.detail;
  if (ev.evento === "pong") return;
  const deDemo = demo.procesarEvento(ev);
  gemelo.evento(ev);                                                  // la excavadora 3D imita lo que hace la real
  if (ev.evento === "movimiento_individual" && ev.codigo != null) comandos.registrarEventoServidor(ev.codigo);
  if ((ev.evento === "movimiento_individual" || ev.evento === "demo_movimiento") && CONFIG.interruptores[ev.codigo]) {
    alternarInterruptor(ev.codigo, { avisar: ev.evento === "movimiento_individual" });   // la DEMO no llena de avisos
  }
  if (ev.evento === "movimiento_individual") botonera.marcarActivo(ev.codigo);
  if (ev.evento === "catalogo_actualizado") {                     // la empresa bloqueó/desbloqueó un movimiento
    toast(ev.datos.mensaje || "El catálogo de la unidad cambió.", ev.datos.bloqueado ? "info" : "ok");
    log("Unidad", ev.datos.mensaje || "catálogo actualizado");
    cargarCatalogo();
    return;
  }
  // Etapa 8: solicitado (envío) → aceptado (API) → REPORTADO (lo dice el ESP32, no la API).
  if (ev.evento === "reporte_dispositivo") {
    if (!ev.datos.accion) return;                       // reporte desconocido: no se supone nada
    if (ev.codigo != null && ev.datos.accion === "ejecutando") botonera.marcarReportado(ev.codigo);
    const que = ev.datos.accion === "detenido" ? "detenida" : ev.datos.accion === "ignorado" ? `ignoró ${nombreCodigo(ev.codigo)}` : `ejecuta ${nombreCodigo(ev.codigo)}`;
    log("Unidad", `reporta: ${que}${ev.datos.duracion_ms ? ` (${ev.datos.duracion_ms} ms)` : ""}`);
    return;
  }
  if (ev.evento === "demo_movimiento" && ev.codigo != null) {
    demoVisor.paso({ codigo: ev.codigo, comando: ev.comando, orden: ev.datos.orden, total: ev.datos.total_movimientos, duracionMs: ev.datos.duracion_ms });
  }
  if (ev.evento === "demo_movimiento") log("DEMO", `paso ${ev.datos.orden}/${ev.datos.total_movimientos}: ${ev.comando}`);
  if (ev.evento === "error" && !deDemo) toast(ev.datos.detalle || "La API informó un error.", "error");
});

/* ---------------------------- Controles ----------------------------- */
/** 401 de la API: la clave dejó de valer, o el servidor cerró el control abierto. */
function perderAcceso(motivo) {
  if (RESERVA) { terminarInvitado("Tu reserva terminó."); return; }
  if (claveStore.esAbierto()) {
    claveStore.fijarAbierto(false);
    pedirAcceso({ motivo: "El servidor ya no permite controlar sin clave. Escribe la clave de operador." });
    return;
  }
  claveStore.olvidar();
  pedirAcceso({ motivo });
}

function motivoBloqueo() {
  if (!puedeControlar()) return "falta la clave de operador.";
  if (!catalogo.cargado) return "el catálogo de comandos no se pudo cargar.";
  if (demo.activa) return "hay una DEMO en ejecución.";
  if (!wsAbierto) return "la sesión WSS no está en línea.";
  return "";
}

function explicarBloqueo() {
  const m = motivoBloqueo();
  if (!puedeControlar()) pedirAcceso({ motivo: "Escribe la clave de operador para controlar el vehículo." });
  else if (m) toast("Control bloqueado: " + m, "error");
}

function actualizarControles() {
  const listo = puedeMover();
  const tieneClave = !!puedeControlar();

  // Si el control se bloquea con una dirección mantenida por teclado, se suelta y se detiene.
  if (!listo && mantener.dir && !algunJoystickActivo()) {
    const o = mantener.origen;
    soltarMantenido();
    if (!demo.activa && tieneClave) detenerMovimiento(o);
  }

  // Con una dirección sostenida (joystick o teléfono inclinado) no se aceptan otras órdenes: una a la vez.
  botonera.setHabilitado(listo, { bloquearSecundarios: !!mantener.dir, bloquearBrazo: !!mantener.dir });
  giroscopio.configurar(listo, new Set(DIRECCIONES.filter((d) => catalogo.direccion(d, "conduccion"))));
  if (!listo && giroscopio.activo) giroscopio.pausar("Pausado: " + motivoBloqueo());
  $("btnGiro").disabled = !listo && !giroscopio.activo;
  gestos.configurar(listo, {
    conduccion: new Set(DIRECCIONES.filter((d) => catalogo.direccion(d, "conduccion"))),
    brazo: new Set(DIRECCIONES.filter((d) => catalogo.direccion(d, "brazo"))),
  }, (c) => catalogo.esActivo(c));
  $("btnIA").disabled = !listo && !gestos.activo && !gestos.cargando;
  tactil.configurar(listo, new Set(DIRECCIONES.filter((d) => catalogo.direccion(d, "conduccion"))));
  for (const [mando, j] of Object.entries(joysticks)) {
    j.pausado = !!mantener.mando && mantener.mando !== mando;     // un joystick sostenido a la vez
    j.configurar(listo, new Set(DIRECCIONES.filter((d) => catalogo.direccion(d, mando))));
  }
  pintarBotonDemo();
  $("btnMic").disabled = !tieneClave || !vozSoportada();   // «alto» por voz funciona también durante una DEMO
  $("txtOrden").disabled = !tieneClave;
  $("btnOrden").disabled = !tieneClave;

  const est = demo.estado;

  const aviso = $("aviso");
  let texto = "", tipo = "info";
  if (!tieneClave) texto = "Falta la clave de operador: pulsa «Sin clave».";
  else if (!catalogo.cargado) { texto = "No se pudo cargar el catálogo de comandos."; tipo = "error"; }
  else if (est.activa) {
    const accion = est.comando ? Catalogo.etiqueta({ nombre: est.comando }) : "iniciando…";
    texto = `DEMO «${est.nombre || "en curso"}»${est.orden ? ` · paso ${est.orden}/${est.total}` : ""} · ${accion} · DETENER la cancela`;
    tipo = "demo";
  }
  else if (!wsAbierto) { texto = "Sin sesión WSS: mando bloqueado hasta reconectar. DETENER sigue activo."; tipo = "error"; }
  aviso.textContent = texto;
  aviso.className = `aviso aviso-linea aviso-${tipo}`;
  aviso.style.setProperty("--avance", est.activa && est.total ? `${Math.round((est.orden / est.total) * 100)}%` : "0%");
  aviso.hidden = !texto;
}

/* ---------------------------- Modos --------------------------------- */
const botonesModo = [...document.querySelectorAll(".mando-modos [data-modo]")];

function leerModo() {
  try { const m = localStorage.getItem("vehiculoIot.modo"); return MODOS.includes(m) ? m : "pulso"; } catch { return "pulso"; }
}

function setModo(nuevo) {
  if (!MODOS.includes(nuevo)) nuevo = "pulso";
  if (visorAR.tipo === "ar" && MODOS_SIN_AR.has(nuevo)) { toast(AVISO_SIN_AR, "info"); return; }
  if (modo === "voz" && nuevo !== "voz") { voz.detener(); desarmarIA(); cancelarSecuenciaVoz("cancelada al cambiar de modo"); }
  if (nuevo !== "giro") giroscopio.pausar();
  if (nuevo !== "ia") gestos.pausar();
  tactil.cancelar();
  for (const j of Object.values(joysticks)) j.soltar();
  modo = nuevo;
  try { localStorage.setItem("vehiculoIot.modo", nuevo); } catch { /* */ }
  mandoEl.dataset.modo = nuevo;
  for (const b of botonesModo) b.setAttribute("aria-pressed", String(b.dataset.modo === nuevo));
  for (const n of mandoEl.querySelectorAll("[data-vista]")) n.hidden = !n.dataset.vista.split(" ").includes(nuevo);
  $("ayudaModo").textContent = AYUDA[nuevo];
  $("lineaEstado").textContent = AYUDA[nuevo];
  actualizarControles();
}

for (const b of botonesModo) b.addEventListener("click", () => setModo(b.dataset.modo));

/* ------------------------- Teclado y seguridad ---------------------- */
/** Flechas y WASD: conducción. IJKL: brazo (I/K) y cabina (J/L). */
const TECLAS_DIR = {
  arrowup: ["conduccion", "arriba"], w: ["conduccion", "arriba"],
  arrowdown: ["conduccion", "abajo"], s: ["conduccion", "abajo"],
  arrowleft: ["conduccion", "izquierda"], a: ["conduccion", "izquierda"],
  arrowright: ["conduccion", "derecha"], d: ["conduccion", "derecha"],
  i: ["brazo", "arriba"], k: ["brazo", "abajo"], j: ["brazo", "izquierda"], l: ["brazo", "derecha"],
};
const presionadas = new Set();

document.addEventListener("keydown", (e) => {
  if (document.querySelector(".modal.show")) return;
  const t = e.target;
  if (t.closest?.("input,select,textarea,.joy") || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === "escape" || (k === " " && !t.closest?.("button,a"))) {
    e.preventDefault();
    detenerTodo(O.teclado);
    return;
  }
  if (!TECLAS_DIR[k] || e.repeat || presionadas.has(k)) return;
  if (t.closest?.("button,a") && k.startsWith("arrow")) return;
  const [mando, dir] = TECLAS_DIR[k];
  e.preventDefault();
  presionadas.add(k);
  const cmd = catalogo.direccion(dir, mando);
  if (!cmd) return;
  if (modo === "joystick") { if (puedeMover()) alCambiarDireccion(mando, dir); }
  else enviar(cmd.codigo, O.teclado);
});
document.addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (!presionadas.delete(k)) return;
  const [mando, dir] = TECLAS_DIR[k];
  if (modo === "joystick" && mantener.mando === mando && mantener.dir === dir) alCambiarDireccion(mando, null);
});
window.addEventListener("blur", () => {
  presionadas.clear();
  gestos.bloquear();                     // ventana sin foco: suelta y espera la mano abierta
  if (mantener.dir && !algunJoystickActivo()) alCambiarDireccion(mantener.mando, null);
});

const btnStop = $("btnStop");
btnStop.addEventListener("pointerdown", (e) => { e.preventDefault(); detenerTodo(O.boton); });
btnStop.addEventListener("click", (e) => { if (e.detail === 0) detenerTodo(O.boton); });

claveStore.alCambiar(actualizarControles);
window.addEventListener("unhandledrejection", (e) => {
  e.preventDefault();
  toast("Error inesperado: " + (e.reason?.message || "sin detalle"), "error");
});

/* ------------------------------ Arranque ---------------------------- */
async function cargarCatalogo() {
  try {
    catalogo = new Catalogo(await API.comandos(V));
    if (!catalogo.detener) toast("El catálogo no tiene un comando DETENER activo.", "error");
  } catch (e) {
    catalogo = new Catalogo();
    log("Error", "Catálogo: " + e.message);
  }
  botonera.render(catalogo);
  actualizarControles();
}

async function sincronizarDemo() {
  try { await demo.sincronizar(); } catch (e) { log("Error", "DEMO: " + e.message); }
  actualizarControles();
}

/* ------------------------------ Invitado ---------------------------- */
const tInv = { latido: 0, reloj: 0 };
let finInvitado = 0;

function mmss(seg) { const x = Math.max(seg, 0); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, "0")}`; }

function pintarRelojInvitado() {
  const resta = Math.max(Math.round((finInvitado - Date.now()) / 1000), 0);
  const b = $("btnClave");
  b.querySelector("span").textContent = `Invitado · ${mmss(resta)}`;
  b.classList.toggle("btn-outline-danger", resta <= 15);
  b.setAttribute("aria-label", `Prueba como invitado: quedan ${mmss(resta)}. Pulsa para terminar o volver.`);
  if (resta <= 0) terminarInvitado("Se acabó tu tiempo. ¡Gracias por probarla!");
}

async function latirInvitado() {
  try {
    const r = await invitado.latido();
    finInvitado = Date.now() + r.segundos_restantes * 1000;
  } catch (e) {
    if (e.status === 401) terminarInvitado("Tu reserva terminó.");
  }
}

function terminarInvitado(mensaje) {
  if (!reservaViva) return;
  reservaViva = false;
  clearInterval(tInv.latido);
  clearInterval(tInv.reloj);
  invitado.olvidar();
  ws.cambiar(null, "Sin reserva: los eventos en vivo empiezan al reservar una unidad");
  actualizarControles();
  toast(`${mensaje} Volviendo al catálogo…`, "info");
  setTimeout(() => { location.href = "invitado.html"; }, 2500);
}

function menuInvitado() {
  abrirModal({
    titulo: "Prueba como invitado",
    cuerpo: [el("p", { class: "mb-0", text: "Puedes volver a la vista sencilla (tu reserva sigue) o terminar la prueba ahora. Al terminar se detiene la unidad." })],
    acciones: [
      { texto: "Vista sencilla", clase: "btn-outline-light me-auto", alPulsar: () => { location.href = "invitado.html"; } },
      { texto: "Seguir", clase: "btn-outline-secondary" },
      { texto: "Terminar prueba", clase: "btn-danger", alPulsar: async () => {
        try { await detenerTodo(O.boton); await invitado.terminar(); } catch { /* el servidor la cierra igual */ }
        terminarInvitado("Reserva terminada.");
      } },
    ],
  });
}

async function iniciarInvitado() {
  finInvitado = Date.now() + RESERVA.segundos_restantes * 1000;
  const b = $("btnClave");
  b.classList.remove("btn-outline-warning");
  b.classList.add("btn-outline-info");
  b.addEventListener("click", menuInvitado);
  pintarRelojInvitado();
  tInv.reloj = setInterval(pintarRelojInvitado, 500);
  tInv.latido = setInterval(latirInvitado, CONFIG.tiempos.latidoInvitadoMs);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && reservaViva) latirInvitado(); });
  latirInvitado();
  let nombre = `Unidad #${V}`;
  try { nombre = (await invitado.catalogo()).find((u) => u.id_vehiculo === V)?.nombre || nombre; } catch { /* */ }
  $("vehiculoNombre").textContent = `${nombre} · invitado`;
}

(async function iniciar() {
  setModo(modo);
  botonera.render(catalogo);
  if (RESERVA) await iniciarInvitado();
  else await inicializarClave();
  montarSelectorUnidad(UNIDAD, elegirUnidad);
  if (UNIDAD.aviso) toast(UNIDAD.aviso, "info");
  await Promise.all([RESERVA ? null : pintarVehiculo(V), cargarCatalogo(), sincronizarDemo(), cargarDemos()]);
  ws.conectar();
  if (!puedeControlar()) pedirAcceso({ motivo: "Para mover el vehículo necesitas la clave de operador." });
})();
