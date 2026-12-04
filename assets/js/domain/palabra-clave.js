/**
 * Palabra clave del modo Voz con IA («excavadora»). Busca la palabra en la frase
 * (también si el reconocedor la escribió parecida: «escavadora», «ex cavadora»,
 * «excavadores») y devuelve lo que se dijo DESPUÉS, que es la orden para la IA.
 * Lo dicho antes («oye», «hey», ruido) se ignora.
 */
import { CONFIG } from "../config.js";
import { distancia, normalizar } from "./interprete-voz.js";

const CLAVES = CONFIG.vozIA.palabrasClave.map(normalizar).filter(Boolean);

function parecida(palabra) {
  if (!palabra) return false;
  return CLAVES.some((c) => {
    if (palabra === c) return true;
    const max = c.length >= 8 ? 2 : 1;
    return palabra.length >= c.length - max && distancia(palabra, c, max) <= max;
  });
}

/**
 * @param {string} texto frase tal como la transcribió el reconocedor (o escrita).
 * @returns {{orden:string}|null} null si no aparece la palabra clave; `orden` = lo que sigue (puede ser "").
 */
export function buscarPalabraClave(texto) {
  const trozos = String(texto || "").split(/\s+/).filter(Boolean);
  const norm = trozos.map(normalizar);
  for (let i = 0; i < trozos.length; i++) {
    let usadas = 0;
    if (parecida(norm[i])) usadas = 1;
    else if (i + 1 < trozos.length && parecida(norm[i] + norm[i + 1])) usadas = 2;      // «ex cavadora»
    if (!usadas) continue;
    const orden = trozos.slice(i + usadas).join(" ").replace(/^[\s,.;:!¡?¿-]+/, "").trim();
    return { orden };
  }
  return null;
}
