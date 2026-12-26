/** Fetches the piece model: raw bytes (.bin), or the same bytes as base64 in JSON (.json, for hosts that won't serve .bin). */
export async function fetchModel(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load the piece model (${res.status})`);
  if (!url.endsWith('.json')) return res.arrayBuffer();
  return decodeModelJson(await res.text());
}

export function decodeModelJson(text: string): ArrayBuffer {
  const j = JSON.parse(text) as { format?: string; data?: string };
  if (j.format !== 'boardshot-net-1+base64' || typeof j.data !== 'string')
    throw new Error('Not a Boardshot model file');
  const bin = atob(j.data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
