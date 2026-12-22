/**
 * Este es un mini wrapper de la API de nekoweb.
 * Originalmente lo saque de este repositorio: https://github.com/indiefellas/nekoweb-api
 * Solamente lo integré en el mismo proyecto y lo actualice para que usara la version v2 de la API.
 */

const API_BASE_URL = 'https://nekoweb.org/api/2';

export interface SiteInfo {
  domain: string;
  title: string;
  updates: number;
  followers: number;
  views: number;
  createdAt: number;
  updatedAt: number;
}

export interface LimitCounter {
  limit: number;
  remaining: number;
  reset: number;
}

export interface SiteLimits {
  general: LimitCounter;
  bigUploads: LimitCounter;
  zip: LimitCounter;
  storage: {
    used: number;
    max: number;
    files: number;
    maxFiles: number;
  };
}

interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
  code?: string;
}

export default class NekowebAPI {
  /**
   * @param apiKey Key de la API de Nekoweb.
   * @throws {Error} Si no se proporciona una API key.
   */
  constructor(private readonly apiKey: string) {
    if (!apiKey.trim()) throw new Error('You forgot your Nekoweb API key.'); // i forgor :skull:
  }

  /**
   * Envía una petición autenticada y devuelve el campo `data` de la respuesta.
   * @param route Ruta relativa a la base de API v2.
   * @param init Método, headers y cuerpo opcionales de `fetch`.
   * @returns Datos de la respuesta con el tipo indicado por quien llama.
   * @throws {Error} Si la repuesta de la API no es ok o hubo un error.
   */
  private async request<T>(route: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.apiKey}`);

    const response = await fetch(`${API_BASE_URL}${route}`, { ...init, headers });
    const result = await response.json() as ApiResponse<T>;

    if (!response.ok || !result.success) throw new Error(`Nekoweb API (${response.status}): ${result.error ?? response.statusText}`);

    return result.data;
  }

  /**
   * Consulta la información de un sitio por su dominio.
   * @param domain Dominio completo, por ejemplo: `{nombre}.nekoweb.org`.
   * @returns Título, visitas, seguidores y fechas del sitio.
   */
  async getSiteInfo(domain: string): Promise<SiteInfo> {
    return this.request<SiteInfo>(`/sites/${encodeURIComponent(domain)}`);
  }

  /**
   * Consulta las cuotas actuales y el uso de almacenamiento de la cuenta.
   * @returns Contadores `general`, `bigUploads`, `zip` y datos de almacenamiento.
   */
  async getLimits(): Promise<SiteLimits> {
    return this.request<SiteLimits>('/limits');
  }

  /**
   * Elimina un archivo o una carpeta del sitio en Nekoweb.
   * @param path Ruta remota que se quiere eliminar.
   */
  async deleteFile(path: string): Promise<void> {
    const query = new URLSearchParams({ path });
    await this.request<null>(`/files?${query}`, { method: 'DELETE' });
  }

  /**
   * Abre una sesión temporal que permite cargar partes de un archivo y enviarlo.
   * @returns ID que debe acompañar todas las partes de esta carga.
   */
  async createUpload(): Promise<{ id: string }> {
    return this.request<{ id: string }>('/uploads', { method: 'POST' });
  }

  /**
   * Envía una parte de bytes a una sesión de carga existente.
   * @param uploadId Un ID devuelto por `createUpload`.
   * @param chunk Parte del archivo, tiene que ser mas de 1 byte y menos de 100 MB.
   * @returns Tamaño acumulado que informa Nekoweb después de recibir la parte.
   * @throws {Error} Si la parte está vacía, supera los 100 MB o la API rechaza la petición.
   */
  async appendChunk(uploadId: string, chunk: Uint8Array): Promise<{ size: number }> {
    if (chunk.byteLength === 0 || chunk.byteLength >= 100 * 1024 * 1024) throw new Error('Each part must be between 1 byte and less than 100 MB.');

    return this.request<{ size: number }>(`/uploads/${encodeURIComponent(uploadId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: new Blob([new Uint8Array(chunk)]),
    });
  }

  /**
   * Envía secuencialmente las partes de un buffer de un archivo.
   * @param uploadId Un ID devuelto por `createUpload`.
   * @param chunks Flujo de partes menores de 100 MB.
   * @returns Cantidad de bytes aceptados por las llamadas de carga.
   */
  async appendFileInChunks(uploadId: string, chunks: AsyncIterable<Uint8Array>): Promise<number> {
    let sentBytes = 0;

    for await (const chunk of chunks) {
      const result = await this.appendChunk(uploadId, chunk);
      const expectedSize = sentBytes + chunk.byteLength;

      // NOTE: La API devuelve el tamaño acumulado de la sesión, podríamos usar esto para verificar que la subida fue correcta?
      if (!Number.isSafeInteger(result.size) || result.size !== expectedSize) throw new Error(`Nekoweb upload size mismatch: expected ${expectedSize} bytes, received ${result.size}.`);

      sentBytes = result.size;
    }

    if (sentBytes === 0) throw new Error('Cannot upload an empty file');

    return sentBytes;
  }

  // NOTE: Si quiera hay un uso para esto??? Lo dejo por las dudas.
  // TODO: Revisar mas tarde.
  /**
   * Finaliza una carga normal y guarda el archivo completo en una ruta en Nekoweb.
   * @param uploadId Un ID devuelto por `createUpload`.
   * @param path Ruta final en Nekoweb, por ejemplo `/video.mp4`.
   * @returns Ruta confirmada por Nekoweb.
   */
  async finishUpload(uploadId: string, path: string): Promise<{ path: string }> {
    return this.request<{ path: string }>(`/uploads/${encodeURIComponent(uploadId)}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
  }

  /**
   * Extrae un ZIP que ya se envió a una sesión de carga (el 'createUpload').
   * @param uploadId ID devuelto por `createUpload`.
   * @param path Carpeta remota donde extraer; por defecto es la raíz `/`.
   * @returns Carpeta de destino confirmada por Nekoweb.
   */
  async extractZip(uploadId: string, path = '/'): Promise<{ path: string }> {
    return this.request<{ path: string }>(`/uploads/${encodeURIComponent(uploadId)}/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
  }
}
