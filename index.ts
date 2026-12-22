import fs from "fs/promises";
import path from "path";
import { zip } from "zip-a-folder";
import NekoAPI from "./src/api.ts";

const zipName = "build";
const readChunkSize = 16 * 1024 * 1024; // = 16 MiB

let {
  D2N_NW_API_KEY,
  D2N_NW_DOMAIN,
  D2N_DIRECTORY,
  D2N_CLEAN_INSTALL,
} = process.env;

const cleanInstall = D2N_CLEAN_INSTALL?.trim().toLowerCase() === 'true'; // No soportan types. good.

/**
 * Valida las opciones obligatorias.
 * @throws {Error} Si falta una opción.
 */
const validateConfig = async (): Promise<void> => {
  const requiredValues = { D2N_NW_API_KEY, D2N_NW_DOMAIN, D2N_DIRECTORY };

  for (const [name, value] of Object.entries(requiredValues)) {
    if (!value?.trim()) throw new Error(`The variable ${name} is not configured..`);
  }
};

/**
 * Valida que la ruta dada sea una carpeta.
 * @throws {Error} Si la ruta no es una carpeta.
 */
const validateSource = async (): Promise<void> => {
  const sourceDirectory = path.resolve(process.cwd(), D2N_DIRECTORY!);
  const sourceInfo = await fs.stat(sourceDirectory).catch(() => null);

  if (!sourceInfo?.isDirectory()) {
    throw new Error(`D2N_DIRECTORY does not point to a directory: ${sourceDirectory}`);
  }
}

/**
 * Convierte la fecha de reinicio de la API en texto UTC legible.
 * @param resetTimestamp Timestamp de reinicio en milisegundos o `-1` (no hay reset).
 * @returns Fecha ISO en UTC o un texto indicando que no hay reset.
 */
const formatResetTime = (resetTimestamp: number): string => {
  if (resetTimestamp < 0 || !Number.isFinite(resetTimestamp)) {
    return "No reset time";
  }

  const date = new Date(resetTimestamp);

  return date.toISOString();
};

/**
 * Checkea que si el usuario esta limitado o no para usar funciones de la API.
 * @param name Nombre que se mostrara en la consola.
 * @param remaining Cantidad de operaciones que quedan.
 * @param resetTimestamp Momento en que el limite se reinicia.
 * @throws {Error} Si no quedan operaciones disponibles.
 */
const checkLimit = (name: string, remaining: number, resetTimestamp: number): void => {
  if (remaining < 1) {
    throw new Error(`The ${name} limit has been reached. You can try again in: ${formatResetTime(resetTimestamp)}.`);
  }
};

/**
 * Comprime la carpeta configurada en un ZIP temporal.
 * @returns Ruta absoluta del ZIP creado.
 */
const zipDirectory = async (): Promise<string> => {
  const workspace = process.cwd();
  const zipPath = path.join(workspace, `${zipName}.zip`);

  // NOTE: Nunca en mi vida use "zip-a-folder", espero que esto funcione por arte de magia.
  await zip(path.resolve(workspace, D2N_DIRECTORY!), zipPath, { destPath: D2N_NW_DOMAIN });

  return zipPath;
};

/**
 * Lee un archivo secuencialmente usando un buffer reutilizable.
 * @param filePath Ruta del archivo.
 * @returns Partes de hasta 16 MiB.
 */
const readFileInChunks = async function* (filePath: string): AsyncGenerator<Uint8Array> {
  const file = await fs.open(filePath, "r");

  try {
    const buffer = new Uint8Array(readChunkSize);

    while (true) {
      const { bytesRead } = await file.read(buffer, 0, buffer.byteLength, null);
      if (bytesRead === 0) return;

      yield buffer.subarray(0, bytesRead);
    }
  } finally {
    await file.close();
  }
};

/**
 * Elimina el ZIP temporal del workspace.
 * @param zipPath Ruta del ZIP que se va a borrar.
 */
const cleanUp = async (zipPath: string): Promise<void> => {
  await fs.rm(zipPath, { force: true });
  console.log("Temporal ZIP deleted.");
};

/**
 * Publicamos la pagina entera a nekoweb en un ZIP comprimido.
 * Primero consulta los limites de la API, después crea un upload que devuelve una ID para subir las partes, y al subir todas las partes, extraemos el ZIP :)
 * @throws {Error} Si Nekoweb rechaza una solicitud o una cuota está agotada.
 */
const uploadToNekoweb = async () => {
  await validateConfig();
  await validateSource();

  const neko = new NekoAPI(D2N_NW_API_KEY!);

  // Vemo' si el usuario le queda quota en la API, en caso que no, se jode todo el deploy antes de intentar hacer cambios en primer lugar.
  const limits = await neko.getLimits();
  checkLimit("General", limits.general.remaining, limits.general.reset);
  checkLimit("bigUploads", limits.bigUploads.remaining, limits.bigUploads.reset);
  checkLimit("ZIP", limits.zip.remaining, limits.zip.reset);

  // NOTE: Esto es de testeo para verificar bien la pagina, tengo que borrarlo después.
  const site = await neko.getSiteInfo(D2N_NW_DOMAIN!);
  console.log(`Destino: ${site.domain} (${site.title})`);

  try {
    // NOTE: Recuerdo que cuando use deploy2nekoweb antes y algo había fallado, el script borro toda la pagina correctamente
    // pero no pudo finalizar la subida por el mismo error que salto, creo que esto puede recrear esa misma situación, sorry :(
    if (cleanInstall) {
      console.log(`Clean install enabled. Deleting all existing content from ${D2N_NW_DOMAIN}...`);
      await neko.deleteFile(D2N_NW_DOMAIN!);
      console.log(`Deleted!`);
    }

    console.log("Uploading website to Nekoweb...");

    const zipPath = await zipDirectory();

    const upload = await neko.createUpload(); // NOTE: La API devuelve un ID en vez de enviar directamente el ZIP. Esto se hace porque los de Nekoweb no quieren que suban mi zip bomba
    const sentBytes = await neko.appendFileInChunks(upload.id, readFileInChunks(zipPath));
    console.log(`${sentBytes} bytes sended.`);

    await neko.extractZip(upload.id, "/");
    console.log("Nekoweb Finished extracting the zip file.");
  } finally {
    await cleanUp(path.join(process.cwd(), `${zipName}.zip`));
  }
};

await uploadToNekoweb();
