// What the HTTP adapters have in common.
// These headers choose a virtual host or control the connection and framing.
export const reservedHeaders = ['connection','content-length','expect','host','keep-alive','proxy-connection',
  'te','trailer','transfer-encoding','upgrade']

export async function readText(stream,maxBytes,tooLarge,notText) {
  const chunks = []
  let bytes = 0
  // Leaving the loop early cancels the stream.
  for await (const chunk of stream ?? []) {
    bytes += chunk.length
    if (bytes > maxBytes) tooLarge()
    chunks.push(chunk)
  }
  try { return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)) }
  catch { notText() }
}
