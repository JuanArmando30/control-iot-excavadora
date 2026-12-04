# Casos de prueba

Requisitos: parche CORS aplicado, clave de operador a la mano, página abierta en GitHub Pages. Abre también **Monitoreo** en otra pestaña o dispositivo para observar los eventos.

## J · Joystick (modo Joystick)

| # | Pasos | Resultado esperado |
|---|---|---|
| J1 | Arrastra la perilla hacia arriba y mantén | Un `POST` con el código de AVANZAR (origen `WEB_JOYSTICK`); flecha superior iluminada; luego como máximo un reenvío cada 2.4 s |
| J2 | Sin soltar, gira hacia la derecha | Un solo `POST` con DERECHA al cruzar el límite (no uno por píxel; DevTools → Red) |
| J3 | Mueve en la zona central | No se envía nada; texto «Neutral» |
| J4 | Suelta | La perilla vuelve al centro y se envía DETENER |
| J5 | Arrastra y saca el dedo/ratón fuera de la página o cambia de pestaña | DETENER (pointercancel / lostpointercapture / blur) |
| J6 | Movimientos rápidos arriba ↔ abajo | Nunca dos órdenes a la vez; si una está en vuelo, la siguiente queda en cola y gana la última |
| J7 | Teclado: Tab hasta el joystick, mantén ↑, suelta | Igual que J1 y J4 |
| J8 | Joystick derecho (Brazo y pala): arrastra arriba, luego a un lado, suelta | `POST` SUBIR_BRAZO, luego GIRAR_PALA_… (origen `WEB_JOYSTICK`); al soltar, DETENER |
| J9 | Mantén un joystick y toca el otro (multitáctil) | El segundo no responde: solo un joystick sostenido a la vez |

## B · Botones y crucetas (modo Pulso)

| # | Pasos | Resultado esperado |
|---|---|---|
| B1 | Toca «Avanzar» | Estado *Enviando* (borde ámbar) → *Aceptado* (verde); mensaje «registrado» |
| B2 | Toca «Avanzar» dos veces muy rápido | Un solo `POST` (duplicado ignorado mientras el primero viaja) |
| B3 | Revisa los botones del centro (Luz, Sonido, On / Off) | Solo aparecen comandos **activos** del catálogo; desactiva uno en Administración y recarga: desaparece |
| B3b | Cruceta derecha: Subir, Bajar, Pala izq., Pala der. | `POST` con los códigos 5, 6, 7 y 8 (origen `WEB_PULSO`); si desactivas uno en Administración, su botón queda «No disponible» |
| B3c | Teclado en modo Pulso: `I`, `K`, `J`, `L` | SUBIR_BRAZO, BAJAR_BRAZO, GIRAR_PALA_IZQUIERDA, GIRAR_PALA_DERECHA (origen `WEB_TECLADO`) |
| B4 | Mantén un joystick y toca un botón del centro (multitáctil) | Botones centrales deshabilitados mientras hay una dirección sostenida; DETENER sigue activo |
| B5 | Servidor con `CONTROL_ABIERTO=false` y navegador sin clave | Pide la clave; controles deshabilitados y aviso «Falta la clave» |
| B6 | Toca Luz, luego Sonido, luego Luz | Aviso centrado (~3 s, con icono y barra de tiempo): «Luz encendida», «Sonido activado», «Luz apagada». Cada botón queda en ámbar sólido con luz piloto y texto «Luz ON» / «Sonido ON» / «Encendida» (en horizontal: icono + «ON») hasta que se vuelve a tocar; entonces vuelve a normal. El estado se conserva al recargar. En horizontal el aviso no tapa DETENER |
| B7 | Servidor con `CONTROL_ABIERTO=true`, **otro dispositivo** sin clave guardada | No pide clave; el botón superior dice «Control abierto»; mover y la DEMO funcionan (en el historial se ven sin clave) |
| B8 | Igual que B7, en Administración intenta crear, editar o eliminar | Pide la clave de operador (crear/editar) o de admin (eliminar); sin ella la API responde 401 |
| B9 | Con Control abierto en pantalla, cambia el servidor a `CONTROL_ABIERTO=false` y pulsa un movimiento | 401 → aparece el diálogo «El servidor ya no permite controlar sin clave» |

## D · DETENER

En Monitoreo (Eventos WSS) cada caso debe mostrar **un solo** DETENER, salvo D2b.

| # | Pasos | Resultado esperado |
|---|---|---|
| D1 | Toca DETENER | `POST` con DETENER al instante (pointerdown), estado *Registrado* |
| D2 | Toca Avanzar e inmediatamente DETENER | Un solo DETENER aunque AVANZAR responda después del paro (el WSS confirma que el servidor lo aplicó antes) |
| D2b | Igual que D2, pero si el servidor aplica AVANZAR **después** del DETENER (se ve en el orden de eventos WSS) | Se reafirma DETENER automáticamente: el último evento siempre es DETENER |
| D6 | Mantén el joystick o inclina el teléfono más de 2.4 s y suelta / nivela | Un solo DETENER |
| D3 | Espacio o Esc en el teclado | DETENER |
| D4 | Di «alto» (o «detente», «frena», «quieto») en modo Voz | DETENER sin esperar el resultado final del reconocimiento; también si «alto» aparece solo en una de las alternativas del reconocedor |
| D5 | DETENER durante una DEMO | Llama a `POST …/demos/cancelar`; llega `demo_cancelada` con `detenido_con: "DETENER"` |

## G · Giroscopio (modo Giro, en un teléfono real por HTTPS)

| # | Pasos | Resultado esperado |
|---|---|---|
| G0 | Cambia entre Pulso, Joystick, Voz y Giro | Giro tiene su propio panel (indicador de teléfono con Activar · Centrar · Gestos) y **ningún botón** de brazo ni pala; Luz · Sonido · On/Off, Demo y DETENER al centro |
| G0b | Toca «Gestos» (con el giroscopio activo) | Se abre la guía (conducir, brazo, pala, centrar; luz, sonido, encendido y DETENER con botones) y el giroscopio queda en pausa |
| G1 | Toca «Activar» (en iPhone acepta el permiso de movimiento y orientación) y sostén el teléfono cómodo | El teléfono dibujado queda recto y la burbuja al centro: esa postura es la neutral. No se envía nada |
| G2 | Aleja el borde superior ~15–20° | AVANZAR (origen `WEB_GIROSCOPIO`), flecha superior iluminada; mientras sigas inclinado, un reenvío cada 2.4 s |
| G3 | Acerca el borde superior / inclina a la derecha / a la izquierda | RETROCEDER / GIRAR_DERECHA / GIRAR_IZQUIERDA (un solo `POST` por cambio) |
| G4 | Vuelve a la postura neutral (o inclina menos de ~7°) | DETENER |
| G5 | Repite G2–G4 con el teléfono en horizontal | Mismo comportamiento: los ejes siguen a la pantalla, no al teléfono |
| G6 | Inclinado (conduciendo): levanta el teléfono de golpe | No mueve el brazo (una orden a la vez): «primero nivela el teléfono»; la conducción no cambia por el golpe |
| G7 | Nivelado: levanta el teléfono de golpe (~10 cm, rápido) / bájalo de golpe | SUBIR / BAJAR brazo, **una** orden por golpe (la frenada no cuenta como el gesto contrario); vibra y el texto bajo los botones dice «Subir brazo ✓» |
| G7b | Nivelado: empuja el teléfono de golpe a la izquierda / derecha (sin girarlo, ~10 cm) y regrésalo con calma | Pala izquierda / derecha, **una** orden por empujón (regresarlo no manda la pala contraria); no conduce a los lados |
| G7g | Empújalo de golpe hacia adelante / atrás, o ladéalo despacio | No mueve la pala (adelante/atrás no es gesto; ladear despacio conduce) |
| G7h | Repite G7 y G7b con el teléfono en horizontal | Arriba/abajo y la izquierda/derecha son las de la pantalla |
| G7i | Empuja a la izquierda con un arranque suave y frenando de golpe (lo normal con la mano derecha) | Pala **izquierda** (no derecha) |
| G7j | Desliza el dedo a la izquierda / derecha sobre el teléfono dibujado (con o sin «Activar») | Pala izquierda / derecha y brilla su ícono; un toque o un deslizamiento vertical solo muestra cómo hacerlo; conduciendo pide nivelar primero |
| G7c | Con el giroscopio activo, toca Luz / Sonido / On-Off | Envían su comando como en modo Pulso y el botón queda encendido o apagado |
| G7f | En una unidad o con invitado sin algún comando (p. ej. pala bloqueada) | El gesto dice «no está disponible en esta unidad» y no envía nada |
| G8 | Inclínalo más de ~65° hacia adelante o atrás | DETENER inmediato, sin órdenes intermedias; no conduce hasta volver a la postura neutral |
| G9 | Inclinado, toca DETENER | DETENER y el giroscopio queda en pausa (hay que tocar «Activar» de nuevo) |
| G10 | Inclinado, cambia de pestaña / bloquea la pantalla / gira la pantalla | DETENER; al girar la pantalla se toma una nueva postura neutral |
| G11 | «Centrar» con el teléfono en otra postura | La nueva postura pasa a ser la neutral |
| G12 | En una PC sin sensor, toca «Activar» | «No llegan datos del sensor…»; no se envía nada |

## T · Táctil (deslizar; teléfono con el dedo, PC con el mouse)

| # | Pasos | Resultado esperado |
|---|---|---|
| T1 | Abre el modo Táctil | Superficie «Desliza aquí» con flechas Avanzar/Atrás/Izq./Der.; brazo y pala en botones (2×2, o fila de 4 en teléfono vertical) |
| T2 | Desliza hacia arriba / abajo / izquierda / derecha y suelta | UN `POST` por deslizamiento: AVANZAR / RETROCEDER / GIRAR_IZQUIERDA / GIRAR_DERECHA (origen `WEB_TACTIL`); «… ✓» debajo |
| T3 | Mientras arrastras (sin soltar) | Trazo luminoso que sigue al dedo y la flecha de la dirección se ilumina; aún no se envía nada |
| T4 | Toque sin moverte / trazo muy corto / diagonal | No se envía nada; «Desliza un poco más largo» o «Desliza en línea recta» |
| T5 | Repite T2 con el mouse en la computadora (clic sostenido y arrastrar) | Mismo resultado |
| T6 | Sin conexión WSS o con DEMO en curso, intenta deslizar | No envía; explica el motivo |
| T7 | Durante una DEMO | Superficie atenuada; en cada paso de conducción se dibuja solo un trazo violeta y brilla su flecha |

## IA · Gestos con la mano (modo IA; teléfono, tableta o PC con cámara, por HTTPS)

| # | Pasos | Resultado esperado |
|---|---|---|
| IA0 | Cambia entre los 6 modos | IA tiene paneles propios (cámara + guía de gestos); no aparecen en los otros modos |
| IA1 | Toca «Activar cámara» y acepta el permiso | La primera vez «Descargando la IA…» (~20 MB); luego se ve la cámara en espejo. Nada se envía |
| IA2 | Muestra la mano abierta ✋ | El esqueleto de la mano aparece dibujado; estado «Listo: ✊ conduce…» |
| IA3 | Cierra el puño ✊ al centro y súbelo ~1 mano | AVANZAR (origen `WEB_IA`); flecha superior y chip ↑ iluminados, borde cian; reenvío cada 2.4 s mientras sigas arriba |
| IA4 | Con el puño: abajo / derecha / izquierda (tu derecha, como en un espejo) | RETROCEDER / GIRAR_DERECHA / GIRAR_IZQUIERDA (un `POST` por cambio) |
| IA5 | Regresa el puño al centro, o abre la mano | DETENER |
| IA6 | ✌️ victoria al centro y mueve ↑ ↓ ← → | SUBIR_BRAZO / BAJAR_BRAZO / GIRAR_PALA_IZQUIERDA / GIRAR_PALA_DERECHA; borde ámbar |
| IA7 | Puño avanzando y cambia a victoria | Primero DETENER y luego el comando del brazo (nunca dos mandos a la vez) |
| IA8 | 👍 sostenido ~1 s (anillo ámbar se llena) | LUZ una sola vez aunque lo sostengas más; para repetir abre la mano y vuelve a hacerlo |
| IA9 | 🤟 ~1 s / ☝️ ~2 s | SONIDO / ENCENDER_APAGAR; ☝️ soltado antes de 2 s no hace nada |
| IA10 | Con el puño moviendo, saca la mano de cuadro | DETENER en ~0.3 s |
| IA11 | Con el puño moviendo, toca DETENER | DETENER; «abre la mano para volver a empezar»: con el puño cerrado no vuelve a moverse |
| IA12 | Con el puño moviendo, cambia de pestaña / minimiza / cambia de ventana | DETENER (pestaña oculta pausa la cámara) |
| IA13 | «Pausar cámara» o cambia de modo | La cámara se apaga (se apaga el indicador del navegador) |
| IA14 | Niega el permiso de cámara | Mensaje «Permiso de cámara denegado…»; nada se envía |
| IA15 | 👎 u otra forma | No hace nada |

## V · Voz (modo Voz; también sirve escribir la frase en «…o escribe una orden»)

| # | Frase | Resultado esperado |
|---|---|---|
| V1 | «regresa», «échate pa'trás», «retrocede» | RETROCEDER (origen `WEB_VOZ`) |
| V2 | «voltea a la izquierda», «dale a la derecha», «hacia el lado derecho» | GIRAR_IZQUIERDA / GIRAR_DERECHA |
| V3 | «sigue derecho», «camina», «avanza un poquito» | AVANZAR («derecho» = recto, salvo «lado derecho») |
| V4 | «súbele al brazo», «bájale a la pala», «levanta la pala» | SUBIR_BRAZO / BAJAR_BRAZO |
| V5 | «gira la cuchara a la izquierda», «pala a la derecha» | GIRAR_PALA_IZQUIERDA / GIRAR_PALA_DERECHA |
| V6 | «prende la luz», «toca el claxon», «enciende el motor» | LUZ / SONIDO / ENCENDER_APAGAR (el sustantivo manda: «prende la luz» no es encendido) |
| V7 | «avanza y luego gira a la derecha» | AVANZAR y, 1.2 s después, GIRAR_DERECHA; la pantalla muestra «Avanzar → Girar derecha» |
| V8 | «avanza tres veces» y DETENER durante la secuencia | Se envía el primer AVANZAR, DETENER corta el resto; pantalla «… cancelada con DETENER» |
| V9 | «a la izquierda, no, mejor a la derecha» | Solo GIRAR_DERECHA (corrección) |
| V10 | «no avances» | No envía nada («Entendido: no hago nada») |
| V11 | «otra vez» | Repite la última orden de voz |
| V12 | Errores típicos del reconocedor: «abanza», «isquierda», «retro sede» | Se entienden como avanza, izquierda, retrocede |
| V13 | «para», «quieto», «no te muevas», «párale» | DETENER inmediato. «para atrás» **no** detiene: retrocede |
| V14 | «hola qué tal» | No envía nada y sugiere frases de ejemplo |

### VI · Voz con IA (Gemini; requiere `GEMINI_API_KEY` en el `.env` del servidor y el interruptor «IA» encendido)

| # | Frase | Resultado esperado |
|---|---|---|
| VI1 | «Excavadora, haz el movimiento contrario a reversa» | Línea «🤖 …» con la explicación y AVANZAR (origen `WEB_VOZ_IA`) |
| VI2 | «Excavadora» (sola) y luego, sin tocar nada, «sube el brazo» | «🤖 Te escucho…»; el micrófono vuelve a escuchar solo y la orden va a la IA → SUBIR_BRAZO |
| VI3 | «Excavadora, avanza 2 segundos y toca el claxon» | AVANZAR, DETENER a los ~2 s y SONIDO |
| VI4 | «Excavadora, avanza 6 segundos» | AVANZAR reenviado cada 2.5 s (la ESP32 corta cada orden a los 3 s) y DETENER a los 6 s |
| VI5 | Tras VI4: «Excavadora, ahora al revés» | RETROCEDER (la IA recibe el plan anterior) |
| VI6 | «Excavadora, excava» | Plan de varios pasos (bajar y subir el brazo) |
| VI7 | «Excavadora, alto» | DETENER **al instante, sin pasar por la IA** |
| VI8 | Escribe una orden larga y toca DETENER mientras dice «Pensando…» | Solo DETENER; la respuesta que llega después se ignora («Orden cancelada con DETENER») |
| VI9 | «Excavadora, vuela» / «Excavadora, ¿qué hora es?» | No mueve nada; la IA explica qué sí puede hacer |
| VI10 | Sin palabra clave: «avanza» | Intérprete local de siempre (origen `WEB_VOZ`), sin llamar a la IA |
| VI11 | Servidor sin `GEMINI_API_KEY` (o sin cuota) y «Excavadora, avanza» | «🤖 … intérprete local» y AVANZAR con el intérprete local |
| VI12 | Interruptor «IA» apagado | Todo como antes (sin IA); desaparecen las frases de ejemplo de IA |
| VI13 | Invitado: «Excavadora, prende la luz y sube el brazo» | Solo usa comandos de su reserva |

## AR · Gemelo digital (botón «AR» de la barra superior; con cualquier modo)

En un Android con Chrome y «Servicios de Google Play para AR» (Play Store) el botón dice **AR**; en iPhone o PC dice **3D**.

| # | Acción | Resultado esperado |
|---|---|---|
| AR1 | Android: tocar «AR» | Pide permiso de cámara la primera vez; cámara a pantalla completa, barra arriba y el mando abajo semitransparente; pista «Apunta la cámara al piso…» |
| AR2 | Mover el teléfono despacio apuntando al piso | Aparece un aro azul sobre el piso; pista «Toca la pantalla (fuera de los controles)…» |
| AR3 | Tocar la cámara (no un botón) | La excavadora 3D queda en el piso, de espaldas a ti; la pista desaparece |
| AR4 | Tocar un botón del mando con el aro visible | Solo hace lo del botón: no coloca ni mueve la excavadora 3D de lugar |
| AR5 | Pulso: Avanzar | La real y la 3D avanzan (chip «Avanzando»); las zapatas de las orugas giran; a los ~3 s sin otra orden la 3D se detiene, como la ESP32 |
| AR6 | Girar izq./der., Subir/Bajar brazo, Pala izq./der. | La 3D hace lo mismo y la pieza que se mueve brilla; con DETENER se queda quieta al instante |
| AR7 | Luz / Sonido / On-Off | Faros y haces de luz · ondas sobre la cabina · baliza, humo y vibración del motor (según el estado del botón) |
| AR8 | Cambiar a Joystick o Voz sin salir; decir «Excavadora, avanza 2 segundos» | Funciona igual; la 3D avanza ~2 s |
| AR9 | Estar en Giroscopio o IA y tocar «AR» | Cambia a Pulso con aviso; Giro e IA quedan deshabilitados dentro de AR; al salir regresa al modo anterior |
| AR10 | «Mando» | Queda solo DETENER y la cámara se ve completa; tocar otra vez lo restaura |
| AR11 | «Tamaño» y «Recolocar» | 1× → 2× → 4×; «Recolocar» vuelve a mostrar el aro para ponerla en otro lugar |
| AR12 | Iniciar una DEMO (botón Demo) dentro de AR | El panel de la DEMO se ve encima; la 3D reproduce cada paso con su duración |
| AR13 | Otra persona (otra pestaña o teléfono) mueve la misma unidad | La 3D también se mueve (sigue lo que difunde el servidor) |
| AR14 | Salir con «Salir» o con el botón «atrás» del teléfono | Vuelve la página normal con el mando en su lugar y el modo anterior |
| AR15 | iPhone o PC: tocar «3D» | Escenario 3D con cuadrícula; arrastrar gira la cámara, pellizcar/rueda acerca; la cámara sigue a la excavadora; «Centrar» la regresa al origen |
| AR16 | Sin conexión WSS | Punto rojo en el chip AR/3D; la 3D no se mueve (no inventa movimientos) |
| AR17 | Android sin «Servicios de Google Play para AR» o permiso de cámara negado | Aviso «Realidad aumentada: …» y se abre la vista 3D |

## M · DEMO

**Desde Control (botón «Demo» de la fila central, en los 6 modos):**

| # | Pasos | Resultado esperado |
|---|---|---|
| MC1 | Toca «Demo» | Se abre el panel «Elegir DEMO» con las DEMO activas, su número de pasos y duración; la última usada aparece seleccionada. Las DEMO sin pasos aparecen deshabilitadas |
| MC2 | Elige una DEMO y toca «Iniciar DEMO» | `POST …/demos/{id}/iniciar`; el panel se cierra; el botón muestra «Demo n/N» con barra de avance; aviso «DEMO «…» (n/N): mando bloqueado» |
| MC3 | Toca «Cancelar» en el panel | No se envía nada |
| MC4 | Durante la DEMO toca «Demo» o DETENER | `POST …/demos/cancelar`; vuelve a «Demo» |
| MC5 | En el panel toca «Crear o editar» | Abre Administración directamente en la pestaña DEMO |
| MC6 | Di (o escribe) «inicia la demo» en modo Voz | Inicia la última DEMO elegida (o la primera activa) |
| MC7 | Sin clave o sin WSS | Botón deshabilitado |
| MC9 | Inicia una DEMO y recorre los 6 modos mientras corre | El mando queda atenuado y **solo brilla lo que hace cada paso**, durante lo que dura: Pulso = el botón de la cruceta (o de brazo/pala, o el accesorio); Joystick = la perilla se desplaza hacia la dirección; Giro = el teléfono dibujado se inclina y se ilumina la etiqueta (brazo y pala: la banda superior dice la acción; accesorios: su botón); Voz = tarjeta «Paso n de N · acción»; IA = fila del gesto y su dirección en la guía, y la flecha sobre la cámara al conducir; Táctil = se dibuja solo un trazo violeta hacia la dirección y brilla su flecha. DETENER de la DEMO hace destellar el botón DETENER. La banda superior muestra «DEMO «…» · paso n/N · acción» con barra de avance. Al terminar todo vuelve a la normalidad |
| MC8 | Teléfono horizontal estrecho (p. ej. 640×360) | Si Luz · Sonido · On/Off · Demo no caben en una fila, Demo pasa abajo **centrada** |

**Vista desde Monitoreo (las DEMO se inician en Control):**

| # | Pasos | Resultado esperado |
|---|---|---|
| M1 | Inicia una DEMO en Control con Monitoreo abierto | La tarjeta muestra cada paso: «Paso n de N de la DEMO «…» · no se guarda en el historial» |
| M2 | Cuenta las filas de la tabla antes y después | No cambian: los pasos de DEMO no se guardan en el historial |

## MO · Monitoreo

| # | Pasos | Resultado esperado |
|---|---|---|
| MO1 | Abre Monitoreo | Nombre real del vehículo (GET /vehiculos/1), indicadores WSS · API AWS · RDS, tarjeta y tabla con «Cargando…» y luego datos reales |
| MO2 | Vehículo sin movimientos | Tarjeta «Sin movimientos», tabla «Sin movimientos»; ninguna fila de ejemplo ni fecha inventada |
| MO3 | Mueve el carrito desde Control en **otro dispositivo** | Sin recargar: la tarjeta cambia a ese movimiento («En vivo», origen, fecha y hora del servidor) y la fila aparece arriba resaltada; máx. 10 filas, sin duplicados |
| MO4 | Ráfaga de órdenes (joystick) | La tabla se actualiza con **una** consulta agrupada por ráfaga (pestaña Red: no hay una GET /historial por cada orden) |
| MO5 | Corta la red unos segundos | WSS «Reconectando», tarjeta «Último valor conocido · sin datos actualizados» con la fecha original; al volver: resincroniza estado y tabla |
| MO6 | DevTools → Red: bloquea `/historial` y pulsa «Actualizar» | «No se pudo actualizar…» y se conservan los datos anteriores (✕ + texto, no solo color). Sin datos previos: mensaje de error con «Reintentar» |
| MO7 | Teléfono vertical 360 px, horizontal y escritorio | Sin desplazamiento horizontal de la página; datos de la tabla centrados; en teléfono se ven #, Movimiento, Fecha y Hora; Código y Origen desde 576 px. En escritorio (≥ 992 px) la tabla tiene la misma altura que la tarjeta del último movimiento y desplaza sus filas con el encabezado fijo |
| MO11 | Tarjeta del último movimiento | Tipo (Conducción, Brazo y pala, Accesorio, Paro o DEMO · paso n de N) con su color de acento, nombre grande, hora grande, fecha y «hace …»; vehículo, código, origen y fuente; tres pasos: Registrado por la API ✓ · Difundido por WSS ✓ (– si el dato vino de GET /estado) · Ejecución física ? sin confirmación del ESP32 |
| MO8 | Solo teclado | «Saltar al contenido», menú, «Comprobar», «Actualizar» y el registro técnico con foco visible; Enter/Espacio los activan |
| MO9 | Abre Control y Monitoreo en dos pestañas | **Una sola** conexión WSS (en DevTools → Red → WS, solo una pestaña la tiene); la otra muestra «… conexión compartida con otra pestaña». Cierra la que la tiene: la otra toma el relevo en pocos segundos |
| MO10 | Lector de pantalla | Anuncia «Nuevo movimiento reportado: …» y los cambios de conectividad |

## E · Errores y resiliencia

| # | Pasos | Resultado esperado |
|---|---|---|
| E1 | Clave incorrecta | 401 → mensaje «Clave X-API-Key faltante o incorrecta» y se pide de nuevo |
| E2 | Clave de operador y eliminar en Administración | 403 «requiere administrador» |
| E3 | Modo avión 10 s y luego reconectar | WSS: Desconectado → Reconectando → En línea; API: No disponible → Disponible; RDS: Sin verificar → Disponible; el control se bloquea y se reactiva solo |
| E4 | Detén la instancia RDS (o simula) | API Disponible, RDS **No disponible** (503) |
| E5 | Sin el parche CORS | API «Sin respuesta (… o CORS)», RDS Sin verificar, WSS En línea |
| E6 | DevTools → Red → Lenta 3G | Peticiones >8 s se cancelan con «La API no respondió a tiempo» |

## R · Diseño responsivo

| # | Dispositivo | Verificar |
|---|---|---|
| R1 | Teléfono vertical (360–412 px) | Control completo sin scroll: menú con indicadores WSS · AWS · RDS integrados (tocarlos comprueba al instante; el detalle está en el texto emergente), los dos mandos lado a lado, Luz · Sonido · On/Off, DETENER y pie visibles a la vez |
| R2 | Teléfono horizontal | Como un control real: conducción a la izquierda, centro con modos, Luz · Sonido · On/Off y DETENER, brazo y pala a la derecha; indicadores dentro del menú; sin scroll |
| R3 | Tableta y escritorio | Misma distribución mando · centro · mando; indicadores en una fila |
| R4 | Teclado solo | Foco visible en todo; modos con Tab + Enter; flechas/WASD conducen, IJKL mueven brazo y pala |
| R5 | Modo Giro en vertical y horizontal | Vertical: indicador grande a todo el ancho y debajo Luz · Sonido · On/Off, Demo y DETENER. Horizontal: indicador a la izquierda y el centro a la derecha. Sin panel de brazo y pala; sin scroll |
| R7 | Administración en teléfono vertical (360–412 px), horizontal y escritorio | Sin scroll de página: menú con indicadores WSS · AWS · RDS, pestañas Vehículos · Comandos · DEMO · Configuración visibles y pie abajo; las tablas se desplazan por dentro con el encabezado fijo. En DEMO, lista y pasos lado a lado desde 900 px |
| R6 | Pantalla de carga | Al entrar o recargar: animación completa ~3.5 s. Al navegar entre Control, Monitoreo y Administración: versión corta ~1.8 s con «Abriendo <sección>». Siempre desaparece sola. Con «reducir movimiento» activado en el sistema no se muestra |

## W · Verificación independiente del WebSocket

**Postman:** *New → WebSocket* → `wss://vehiculos-juan.duckdns.org/ws/vehiculos/1` → *Connect*.
**Chrome:** cualquier extensión cliente WebSocket (p. ej. «Simple WebSocket Client»), misma URL.

1. Al conectar llega `estado_inicial`.
2. Escribe `ping` y envía → llega `pong`.
3. En el Control, toca «Avanzar». En Postman debe llegar:
   ```json
   {"evento":"movimiento_individual","id_vehiculo":1,"comando":"AVANZAR","codigo":1,
    "timestamp":"2026-…+00:00","datos":{"origen":"WEB_PULSO","registrado_en_historial":true,…}}
   ```
   Compara `comando`/`codigo` con el botón pulsado, y `origen` con el modo (`WEB_PULSO`, `WEB_JOYSTICK`, `WEB_BOTON`, `WEB_VOZ`, `WEB_TECLADO`).
4. Inicia una DEMO: llega `demo_iniciada` (con `total_movimientos` = N), luego N mensajes `demo_movimiento` con `orden` 1…N y `registrado_en_historial: false`, y por último `demo_finalizada` con `movimientos_ejecutados: N`.
5. Repite e interrumpe con DETENER: llega `demo_cancelada` con `movimientos_ejecutados` < N.

Recuerda: estos mensajes confirman registro y difusión en el servidor, **no** ejecución física.
