# Control · Excavadora IoT (frontend para GitHub Pages)

Aplicación web estática (HTML5 + CSS3 + Bootstrap 5 + JavaScript ES modules, sin compilación) para una
empresa que vende vehículos IoT: **CONTROL | MONITOREO | ADMINISTRACIÓN** y una página pública para invitados.

| Sección | Archivo | Qué hace | ¿Quién? |
|---|---|---|---|
| **Control** | `index.html` | Mando horizontal en una pantalla: **conducción**, **brazo y pala**, luz, sonido, encendido, **Demo** y DETENER; 6 modos (Pulso, Joystick, Voz, Giroscopio, IA, Táctil); estado **solicitado → aceptado → reportado por la unidad**; selector de unidad | Comprador (sus unidades) · empresa (inventario; vendida solo con soporte) |
| **Monitoreo** | `monitoreo.html` | Último movimiento en vivo (WSS) y tabla de los **10 últimos movimientos** persistidos en RDS | Igual que Control |
| **Administración** | `administracion.html` | Empresa: Panel, Inventario, Modelos, Clientes, Asignaciones, Bitácora, catálogo técnico. Comprador: **Mis vehículos** (DEMO propias con editor, soporte) | Con sesión (correo y contraseña) |
| **Invitado** | `invitado.html` | Catálogo público y **prueba de 2 min** de la unidad de exhibición (con los 6 modos de Control) cuando la empresa la abre | Cualquiera, sin cuenta |

Seguridad (Etapas 4–9): sesión con token de acceso corto en memoria + token de renovación que rota;
autorización por unidad en REST y WebSocket (ticket de un solo uso); credencial propia del ESP32;
la clave X‑API‑Key y los accesos abiertos de la transición están **retirados**.

**Documentación de la ampliación** (`docs/administracion/`): [diagnóstico](docs/administracion/01-diagnostico.md) ·
[modelo de datos y migraciones](docs/administracion/02-modelo-datos.md) · [backend](docs/administracion/03-backend-administracion.md) ·
[autenticación](docs/administracion/04-autenticacion.md) · [frontend Administración](docs/administracion/05-frontend-administracion.md) ·
[Mis vehículos y DEMO](docs/administracion/06-mis-vehiculos-y-demos.md) · [invitados](docs/administracion/07-invitados.md) ·
[tiempo real por unidad](docs/administracion/08-tiempo-real-por-unidad.md) · [pruebas y publicación](docs/administracion/09-pruebas-y-publicacion.md).

Backend: FastAPI en Amazon EC2 + Amazon RDS MySQL (los 21 procedimientos originales se conservan; 13 migraciones versionadas).

| Recurso | URL |
|---|---|
| API | `https://vehiculos-juan.duckdns.org` |
| Swagger | `https://vehiculos-juan.duckdns.org/docs` |
| WebSocket | `wss://vehiculos-juan.duckdns.org/ws/vehiculos/1` |
| Salud API | `GET /health` → `{"estado":"ok"}` |
| Salud RDS | `GET /health/db` → `{"estado":"ok"}` o `503` |

---

## 1. Arquitectura y flujo de datos

```
┌───────────────────────── Navegador (GitHub Pages, HTTPS) ─────────────────────────┐
│  pages/  control.js · monitoreo.js · administracion.js   ← conectan vista y dominio│
│     │                                                                              │
│  ui/     joystick · botonera · voz · gestos · conectividad-panel · modales         │
│     │        (solo DOM, eventos y estados visuales; nada de fetch)                 │
│  domain/ ComandoService (único envío) · Catalogo · DemoService ·                   │
│          ConectividadService · interprete-voz · palabra-clave · monitoreo-estado                   │
│     │                                                                              │
│  api/    vehiculo-api.js  (rutas reales + validación de cada respuesta)            │
│  core/   http-client (fetch, timeout, errores) · ws-client (WSS, reconexión) ·     │
│          ws-compartido (UNA conexión por navegador, compartida entre pestañas) ·   │
│          validadores (JSON no confiable) · clave-store (X-API-Key del usuario)     │
└───────────────┬──────────────────────────────────────────┬────────────────────────┘
          HTTPS │ GET consulta / POST acción              │ WSS (eventos)
                ▼                                          ▼
        Caddy (443) ──► Uvicorn/FastAPI ──► 21 SP ──► Amazon RDS MySQL
```

**Movimiento individual:** botón/joystick/voz/teclado → `ComandoService.enviar()` → valida contra el catálogo → `POST /vehiculos/1/movimientos {codigo, origen}` → 201 (registrado) → el backend difunde `movimiento_individual` por WSS → el estado de la página se actualiza **desde el evento**.

**DEMO:** `POST /vehiculos/1/demos/{id}/iniciar` → 202 → el backend emite `demo_iniciada`, N × `demo_movimiento`, `demo_finalizada` (o `demo_cancelada`). El navegador no conoce ni reproduce los pasos.

**Conectividad:** WSS = eventos `open/close/error` del socket real + latido `ping/pong` (En línea / Conectando · Reconectando / Desconectado); API AWS · 21 servicios = `GET /health` cada 30 s con timeout de 8 s (Disponible / Comprobando / No disponible); RDS = `GET /health/db` (Disponible / No disponible / Sin verificar: si la API no responde no se puede concluir). Ninguno marca al vehículo físico como conectado; una falla WSS no prueba que AWS o RDS estén caídos, y `/health` correcto no garantiza las 21 operaciones.

**Una conexión WSS compartida (`core/ws-compartido.js`):** Control y Monitoreo usan la misma conexión cuando están abiertos en pestañas del mismo navegador. Las pestañas compiten por un candado (Web Locks API); la que lo obtiene abre la conexión real y retransmite estado y eventos a las demás por `BroadcastChannel`. Si se cierra, otra pestaña toma el relevo (reconexión + resincronización por REST); si queda congelada en segundo plano (sin latidos ~7 s), una pestaña visible le quita el candado. Al navegar dentro de la misma pestaña la página se descarga y la conexión se reabre (sitio de varias páginas). Sin esas API, cada pestaña abre la suya.

**Monitoreo (`pages/monitoreo.js` + `domain/monitoreo-estado.js`):**
- *Último movimiento reportado:* `GET /estado` al entrar y al (re)conectar; después cada evento WSS válido del mismo vehículo (`movimiento_individual`, `estado_inicial`/`estado_actualizado`, `demo_movimiento`), también de otras sesiones. Solo se acepta un dato con marca temporal del servidor **más reciente** que el mostrado: un evento repetido o retrasado y una respuesta REST lenta no sobrescriben lo nuevo. «Reportado» ≠ «ejecutado físicamente» (el ESP32 no confirma). Sin datos: «Sin movimientos»; sin WSS: «Último valor conocido · sin datos actualizados»; nunca se inventa fecha/hora. Los pasos de DEMO actualizan la tarjeta (marcados como DEMO) pero no la tabla.
- *Tarjeta:* tipo del comando con color de acento (Conducción, Brazo y cabina, Accesorio, Paro, DEMO), nombre grande, hora y fecha del servidor con «hace …», y tres pasos visibles: registrado por la API → difundido por WSS → ejecución física *sin confirmación*.
- *Últimos 10 movimientos:* solo `GET /historial` (persistidos en RDS), del más reciente al más antiguo, máx. 10, sin duplicados (`id_historial`). Un `movimiento_individual` por WSS programa una consulta agrupada (600 ms) y nunca dos a la vez; respuestas fuera de orden se descartan. Estados de carga, vacío, error (con «Reintentar») y «se muestran los datos anteriores». En teléfono la tabla muestra #, Movimiento (con el código debajo), Fecha y Hora sin desplazamiento horizontal; Código y Origen aparecen desde 576 px. Lo que sale de la lista sigue en RDS.
- *Excavadora en vivo (botón «3D» de la barra superior):* abre una tarjeta con el mismo gemelo 3D de Control (`VisorAR` con `embebido: true`: solo 3D, sin mando ni pantalla completa), que se mueve con los eventos WSS. En PC queda en la columna izquierda junto a la tabla (el último movimiento pasa debajo); en teléfono, justo arriba de la tabla. Luz, sonido y encendido se leen del estado que guarda Control en el navegador. Solo muestra: no envía órdenes.
- *Cabina:* en el modelo gira como máximo `CONFIG.ar.giroCabinaGrados` (90°) a cada lado desde el frente, como la real (media vuelta en total); en el tope se queda quieta aunque la orden siga.

## 2. Estructura

```
control-vehiculo-iot/
├── index.html                 Control
├── monitoreo.html             Monitoreo
├── administracion.html        Administración / Configuración
├── .nojekyll                  GitHub Pages sirve los archivos tal cual
├── assets/
│   ├── css/app.css            Estilos propios (Mobile First) sobre Bootstrap
│   ├── icons/                 favicon.ico, favicon-32, apple-touch-icon, icon-192/512, icon-maskable-512, sprite.svg
│   ├── modelos/               gesture_recognizer.task (modelo de MediaPipe para el modo IA, ~8 MB, Apache 2.0)
│   ├── site.webmanifest
│   └── js/
│       ├── config.js              URL base, WSS, rutas, vehículo, tiempos, mandos, interruptores, control abierto
│       ├── core/                  http-client · ws-client · ws-compartido · validadores · clave-store
│       ├── api/vehiculo-api.js    Una función por endpoint real
│       ├── domain/                catalogo · comando-service · demo-service · demo-preferida · conectividad-service · interprete-voz · palabra-clave · interprete-gestos · monitoreo-estado · gemelo
│       ├── ui/                    dom · joystick · giroscopio (+ domain/interprete-telefono) · gestos · tactil · botonera · voz · carga · demo-visor · conectividad-panel · modales · clave-dialog
│       │   └── ar/                visor-ar (WebXR / vista 3D) · modelo-excavadora (piezas de three.js)
│       └── pages/                 comun · control · monitoreo · administracion
└── docs/
    ├── PRUEBAS.md             Casos de prueba paso a paso
    └── CHECKLIST.md           Seguridad, accesibilidad y errores
```

Todas las rutas son **relativas** (`assets/...`, `assets/js/...`), por eso funcionan en la subruta `https://juanarmando30.github.io/<repositorio>/`.

## 3. Contrato de la API usado (validado contra el código del backend)

| Uso | Método y ruta | Respuesta usada |
|---|---|---|
| Catálogo | `GET /vehiculos/1/comandos` | `[{id_comando, nombre, codigo, descripcion, activo}]` |
| Movimiento | `POST /vehiculos/1/movimientos` `{"codigo": 1, "origen": "WEB_JOYSTICK"}` | 201 `{comando, codigo, clientes_notificados, …}` |
| DEMO (lista) | `GET /vehiculos/1/demos` | `[{id_demo, nombre, descripcion, activo}]` |
| Iniciar DEMO | `POST /vehiculos/1/demos/{id}/iniciar` | 202 `{nombre, total_movimientos, clientes_websocket, …}` |
| Cancelar DEMO | `POST /vehiculos/1/demos/cancelar` | 200 / 409 si no hay DEMO |
| ¿DEMO corriendo? | `GET /vehiculos/1/demos/ejecucion` | `{en_ejecucion, movimientos_emitidos, total_movimientos, …}` |
| Validar clave | `GET /sesion` (X-API-Key) | `{rol: "operador"|"admin"}` |
| Estado / historial | `GET /vehiculos/1/estado` · `GET /vehiculos/1/historial` | ver Swagger |
| Administración | `POST /vehiculos`, `…/actualizar`, `…/eliminar`, comandos, DEMO y pasos | ver Swagger |

Eventos WSS (formato común `{evento, id_vehiculo, comando, codigo, timestamp, datos}`): `estado_inicial`, `estado_actualizado`, `movimiento_individual`, `demo_iniciada`, `demo_movimiento`, `demo_finalizada`, `demo_cancelada`, `error`, `pong`.

Si Swagger cambia, solo se editan `assets/js/config.js` (rutas) y `assets/js/core/validadores.js` (campos).

## 4. Configuración (sin secretos)

Todo está en `assets/js/config.js`. Si cambias el dominio, actualiza también `connect-src` en la etiqueta `Content-Security-Policy` de los tres HTML.

- `vehiculoId: 1`
- `direcciones: {arriba: 1, abajo: 2, izquierda: 3, derecha: 4}`: códigos del catálogo para el mando izquierdo (conducción). Una dirección solo se habilita si su código existe y está activo.
- `brazo: {arriba: 5, abajo: 6, izquierda: 7, derecha: 8}`: códigos del mando derecho (subir/bajar brazo, girar pala izquierda/derecha), con la misma regla.
- Cualquier otro comando activo del catálogo (hoy LUZ, SONIDO y ENCENDER_APAGAR) aparece como botón en el centro del mando.
- `etiquetasCortas` e `iconos`: texto corto e icono por código, solo estéticos; el nombre del catálogo sigue en `title` y `aria-label`.
- DETENER se identifica por **nombre** (`DETENER`), igual que el backend.
- Teclado: flechas o `WASD` = conducción · `I` `K` = subir/bajar brazo · `J` `L` = girar pala · `Espacio`/`Esc` = DETENER.
- DEMO desde Control: botón «Demo» en la fila central (visible en los 6 modos). Abre un panel para elegir la DEMO (con número de pasos y duración) e iniciarla; mientras corre muestra el avance y tocarlo de nuevo la cancela. Crear o editar DEMO se hace en Administración (enlace «Crear o editar» del panel → `administracion.html#demo`). La última elegida queda preseleccionada (`domain/demo-preferida.js`, en este navegador) y es la que inicia la voz con «inicia la demo».
- Visualización de la DEMO (`ui/demo-visor.js`): cada `demo_movimiento` del WSS se reproduce en el mando del modo abierto (botón de la cruceta, perilla del joystick, teléfono de Giro, tarjeta en Voz, gesto de la guía y flecha sobre la cámara en IA, o un deslizamiento que se dibuja solo en Táctil) durante su `duracion_ms`; el resto del mando queda atenuado y solo brilla la acción en curso. Banda superior con paso y avance. Es solo visual: no envía órdenes.
- Accesorios interruptor (`interruptores`): Luz, Sonido y On/Off alternan su estado; el botón queda «prendido» (ámbar sólido, luz piloto y «Luz ON») hasta que se vuelve a tocar, y aparece un aviso centrado («Luz encendida», «Luz apagada»…). El cliente WSS ignora copias exactas de un mismo evento (mismo timestamp) para no alternar dos veces. El estado sale de los movimientos que difunde el servidor por WSS (también los de otros clientes y de la DEMO) y se recuerda en el navegador; no hay confirmación física del ESP.
- DETENER único: si un movimiento enviado antes del paro se confirma después, se comprueba con el WSS (orden real del servidor) y solo se reafirma DETENER si hace falta. Sin WSS se reafirma por seguridad.
- Pantalla de carga (`ui/carga.js` + CSS): animación de ~3.5 s al entrar al sitio o recargar, y versión corta (~1.8 s) con el nombre de la sección al navegar entre secciones. Se oculta sola por CSS (no depende de JavaScript).
- Giroscopio (`ui/giroscopio.js` + `domain/interprete-telefono.js`), modo aislado: inclinar despacio conduce (adelante, atrás, izquierda, derecha) con el mismo envío sostenido del joystick; con el teléfono nivelado, moverlo de golpe hacia arriba o abajo mueve el brazo y hacia la izquierda o derecha de la pantalla mueve la pala (solo acelerómetro: funciona aunque el teléfono no tenga giroscopio de rotación); la dirección se decide por la velocidad alcanzada (no por el pico más fuerte, que suele ser la frenada); regresar el teléfono no cuenta como la pala contraria. Respaldo: deslizar el dedo (o arrastrar con el mouse) a la izquierda o derecha sobre el teléfono dibujado también mueve la pala (sin botones de brazo ni pala). Luz, Sonido, On/Off y DETENER siguen siendo botones. Mientras hay un gesto rápido la inclinación no cambia la conducción. La guía de gestos se abre en una ventana con el botón «Gestos» (pausa el giroscopio mientras se lee), así el indicador ocupa todo el panel. Origen `WEB_GIROSCOPIO`. Necesita HTTPS; en iPhone pide permiso de movimiento y orientación al tocar «Activar». Se detiene al nivelar, al exceder ~65°, si el sensor deja de enviar datos, al ocultar la página o con DETENER (que además lo pausa).
- Modo IA (`ui/gestos.js` + `domain/interprete-gestos.js`), aislado como Giro, para teléfonos, tabletas y computadoras con cámara: MediaPipe Gesture Recognizer corre **en el navegador** (el video no se graba ni se envía). «Joystick en el aire»: ✊ puño y mover la mano conduce, ✌️ victoria y mover la mano mueve brazo (↑ ↓) y pala (← →); el centro es donde se cierra la mano y la distancia se mide en tamaños de mano. 👍 sostenido 1 s = Luz, 🤟 1 s = Sonido, ☝️ 2 s = Encender/Apagar (con anillo de progreso; para repetir hay que abrir la mano). ✋ mano abierta, mano fuera de cuadro (~0.3 s), confianza baja, cámara congelada, pestaña oculta o ventana sin foco = DETENER. Tras DETENER no vuelve a mover hasta que se abra la mano. Mismo envío sostenido del joystick, origen `WEB_IA`. `ia: {libreria, wasm, modelo, fps, accesorios}` en `config.js`: la librería (`@mediapipe/tasks-vision@0.10.35`, ~11 MB de WebAssembly desde jsDelivr) y el modelo (`assets/modelos/`) se descargan solo al tocar «Activar cámara». Necesita HTTPS y permiso de cámara. La CSP de `index.html` incluye `'wasm-unsafe-eval'`, `connect-src 'self' https://cdn.jsdelivr.net` y `media-src blob: mediastream:` por este modo.
- Táctil (`ui/tactil.js`), modo aislado para teléfono (dedo) y computadora (mouse): cada **deslizamiento** en línea recta sobre la superficie envía **un pulso** de Avanzar (arriba), Retroceder (abajo), Girar izq. o der., origen `WEB_TACTIL`. Se decide al levantar el dedo; un toque, un trazo corto o una diagonal no envían nada y se explica en pantalla. Mientras arrastras se dibuja un trazo luminoso y se ilumina la flecha que se enviará. Brazo y pala con la botonera 2×2 (en teléfono vertical, una fila de 4 bajo la superficie); accesorios, Demo y DETENER al centro.
- Voz con IA (Gemini): di **«Excavadora»** y luego cualquier orden («excavadora, haz lo contrario de reversa», «avanza 2 segundos y toca el claxon», «ahora al revés»). `domain/palabra-clave.js` detecta la palabra (también parecida: «escavadora»); la frase va a `POST /vehiculos/{id}/voz/interpretar`, donde el **backend** llama a Gemini (la clave vive solo en su `.env`, nunca en la página) y devuelve un plan validado contra el catálogo. La página lo valida otra vez y lo ejecuta con los envíos de siempre (`origen WEB_VOZ_IA`); los pasos con duración se reenvían cada `vozIA.renovarMs` y terminan con DETENER. «Alto» nunca espera a la IA. Si la IA falla o no está configurada, la frase se interpreta localmente. Interruptor «IA» para apagarla (se recuerda en este navegador).
- Gemelo digital en AR (WebXR): botón **«AR»** de la barra superior, funciona con **cualquier modo**. En un Android con Chrome y «Servicios de Google Play para AR» abre la cámara a pantalla completa (`immersive-ar`): se apunta al piso (hit-test), se toca para colocar una excavadora 3D (~45 cm, armada con piezas de three.js en `ui/ar/modelo-excavadora.js`) y el **mismo mando** de la página queda encima, compacto y semitransparente (dom-overlay; el `#mando` se mueve a la capa y vuelve al salir, con todos sus eventos). Sin AR (iPhone, PC) el botón dice «3D» y abre el mismo diseño con un escenario 3D (arrastrar = girar la cámara, pellizcar o rueda = acercar). El gemelo (`domain/gemelo.js`) **no envía órdenes**: imita lo que el servidor difunde por WSS (cualquier modo, la DEMO, otros usuarios y los reportes de la unidad) con las reglas de la ESP32 (cada orden dura hasta DETENER, otra orden o 3 s; un paso de DEMO dura su `duracion_ms`); luz (faros), sonido (ondas) y encendido (baliza, humo) siguen los interruptores. Barra: Salir · AR/3D con punto de conexión · acción en curso · «Mando» (lo minimiza a solo DETENER) · «Tamaño» (1×, 2×, 4×) · «Recolocar»/«Centrar». Dentro de AR, Giroscopio e IA (gestos) se desactivan porque usan el movimiento del teléfono y la cámara; si estabas en uno, cambia a Pulso y regresa al salir. `ar: {libreria, giroPala, movimientoMs, escalas}` en `config.js`: three.js (`three@0.187.0`, ~190 KB comprimido, desde jsDelivr, ya permitido por la CSP) se descarga solo al abrir la vista. `giroPala: "torre"` (el valor actual, como el carrito físico) hace que GIRAR_PALA_IZQ/DER giren la cabina; `"cuchara"` hace que recojan o abran la pala. Necesita HTTPS (GitHub Pages ya lo es).
- Voz: `interprete-voz.js` entiende lenguaje natural sin IA ni servicios externos (vocabulario amplio, palabras parecidas, frases encadenadas con «y luego», repeticiones, correcciones). `voz: {pasoMs, maxPasos}` controla la pausa entre órdenes encadenadas y el tope por frase. Las palabras de paro se comparan exactas y siempre ganan.
- En modo Joystick solo se sostiene **un** joystick a la vez (una orden en vuelo); mientras tanto el otro joystick y los botones centrales no responden.
- `mantenerMs: 2400`: con el joystick sostenido se repite la **misma** orden cada 2.4 s (pensado para el firmware que se detiene a los ~3 s sin órdenes). `0` = solo en cada cambio de dirección.

**Control abierto (sin clave):** se activa en el **servidor** con `CONTROL_ABIERTO=true` en su `.env`. Con `controlAbierto: true` en `config.js`, cada página pregunta `GET /sesion` sin clave: si responde `{"acceso": "abierto"}`, Control mueve el vehículo e inicia/cancela DEMO sin pedir nada (botón superior «Control abierto»). **Crear, editar** (operador) y **eliminar** (admin) siguen pidiendo la clave en Administración. No hay ninguna clave en el código publicado. Para cerrarlo: `CONTROL_ABIERTO=false` en el servidor y reiniciar la API; la página vuelve a pedir la clave sola (si se cierra con la página abierta, la siguiente orden recibe 401 y aparece el diálogo).

**Clave:** el operador la escribe en la página; se valida con `GET /sesion` y se guarda en `sessionStorage` (o `localStorage` si marca «Recordar»). Nunca está en el repositorio. Es adecuada para una práctica con usuarios de confianza; para producción conviene cambiarla por tokens de corta duración emitidos por un servicio de inicio de sesión.

## 5. Cambio obligatorio en el backend: CORS

El control anterior funcionaba porque lo servía la misma API (`/control`, mismo origen). Desde GitHub Pages el origen es `https://juanarmando30.github.io`, y **sin CORS el navegador bloquea todas las peticiones REST** (el WSS sí funciona: CORS no aplica a WebSocket).

El paquete `backend_cors_fix.zip` agrega `CORSMiddleware` en `app/main.py` y la función `origenes_cors()` en `app/core/config.py` (lee `CORS_ORIGINS`). No cambia endpoints, lógica ni procedimientos.

```powershell
# En el servidor EC2
cd C:\vehiculo_oit
Stop-ScheduledTask VehiculoAPI
Get-Process python -ErrorAction SilentlyContinue | Stop-Process -Force
git pull                                  # tras subir el parche al repositorio
Add-Content .env "CORS_ORIGINS=https://juanarmando30.github.io"
Start-ScheduledTask VehiculoAPI
```

Comprobación desde tu PC (debe devolver `access-control-allow-origin: https://juanarmando30.github.io`):

```powershell
curl.exe -i -X OPTIONS https://vehiculos-juan.duckdns.org/vehiculos/1/movimientos `
  -H "Origin: https://juanarmando30.github.io" `
  -H "Access-Control-Request-Method: POST" `
  -H "Access-Control-Request-Headers: content-type,x-api-key"
```

Si el Caddyfile ya agrega cabeceras CORS, quita una de las dos configuraciones para no duplicarlas. CORS **no es autenticación**: solo le dice al navegador qué páginas pueden leer las respuestas; las escrituras siguen protegidas por `X-API-Key`.

## 6. Ejecución local

No requiere instalar nada. Desde la carpeta del proyecto:

```powershell
python -m http.server 5500
# abrir http://localhost:5500/
```

Para que el REST funcione en local, agrega temporalmente `http://localhost:5500` a `CORS_ORIGINS` en el servidor (separado por coma). No abras los HTML con doble clic (`file://`): los módulos ES no cargan así.

## 7. Publicación en GitHub Pages

1. Crea un repositorio, por ejemplo `control-vehiculo-iot`, y sube el **contenido** de esta carpeta a la raíz (incluido `.nojekyll`).
2. *Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save*.
3. Espera 1–2 minutos y abre `https://juanarmando30.github.io/control-vehiculo-iot/`.
4. Verifica: pestaña del navegador con el **favicon** de la excavadora; **pie** «Desarrollado por Juan Armando Castillo Rodríguez · 2026» visible debajo del mando; consola sin errores; panel con los tres indicadores.
5. Aplica el parche CORS (sección 5) antes de probar comandos.

Commits recomendados:

```
feat: estructura base y configuración pública del frontend
feat: cliente REST, WebSocket con reconexión y validadores
feat: dominio de comandos (servicio único, prioridad DETENER) y DEMO
feat: control con joystick, cruceta, voz y botones del catálogo
feat: panel de conectividad WSS / API AWS / Amazon RDS
feat: secciones de monitoreo y administración
feat: favicon, manifiesto y pie con créditos
docs: README, pruebas y checklist
```

## 8. Prueba independiente del WebSocket

Ver `docs/PRUEBAS.md`, sección W. Resumen: abre `wss://vehiculos-juan.duckdns.org/ws/vehiculos/1` en Postman (*New → WebSocket*), pulsa un botón en el control y verifica que llega `movimiento_individual` con el mismo `id_vehiculo`, `comando`, `codigo` y un `timestamp` UTC.

> Un 201 de la API o un evento WSS significan que el comando fue **registrado y difundido**, no que el vehículo lo ejecutó. La confirmación física llegará con el ESP32.

---

Desarrollado por **Juan Armando Castillo Rodríguez** · 2026 · *Implementación de Soluciones IoT*
