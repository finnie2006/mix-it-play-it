// Icecast/Shoutcast metadata ("ICY") in an audio stream. With the request header
// Icy-MetaData: 1 the server puts a metadata block after every `metaint` bytes of audio:
// one length byte (× 16), then text such as  StreamTitle='Artist - Title';
// The player must not get those blocks, so they are taken out here and the title passed on.
// No Electron or Node specifics: tested on its own.

const decoderUtf8 = new TextDecoder('utf-8', { fatal: true });
const decoderLatin1 = new TextDecoder('latin1');

/** The StreamTitle of a metadata block, or null when it has none. */
export function parseStreamTitle(bytes) {
  // Padding with zero bytes fills the block up to a multiple of 16
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  const data = bytes.subarray(0, end);
  let text;
  try {
    text = decoderUtf8.decode(data);
  } catch {
    // Older servers send Latin-1
    text = decoderLatin1.decode(data);
  }
  const match = /StreamTitle='(.*?)';(?=\s*(?:Stream\w*=|$))/s.exec(text);
  return match ? match[1].trim() : null;
}

/**
 * Splits a stream into audio and metadata. `push` takes the next bytes and returns the
 * audio parts in them; `onTitle` is called with each new title.
 */
export class IcyStripper {
  constructor(metaint, onTitle) {
    this.metaint = metaint;
    this.onTitle = onTitle;
    this.audioLeft = metaint;
    this.metaLeft = 0;
    this.meta = null;
    this.lastTitle = null;
  }

  push(chunk) {
    const out = [];
    let offset = 0;
    while (offset < chunk.length) {
      if (this.meta) {
        // Inside a metadata block
        const take = Math.min(this.metaLeft, chunk.length - offset);
        this.meta.push(chunk.subarray(offset, offset + take));
        this.metaLeft -= take;
        offset += take;
        if (this.metaLeft === 0) {
          this.finishMeta();
          this.meta = null;
          this.audioLeft = this.metaint;
        }
      } else if (this.audioLeft > 0) {
        const take = Math.min(this.audioLeft, chunk.length - offset);
        out.push(chunk.subarray(offset, offset + take));
        this.audioLeft -= take;
        offset += take;
      } else {
        // The length byte of the next metadata block
        const length = chunk[offset] * 16;
        offset += 1;
        if (length === 0) {
          this.audioLeft = this.metaint;
        } else {
          this.meta = [];
          this.metaLeft = length;
        }
      }
    }
    return out;
  }

  finishMeta() {
    const total = this.meta.reduce((sum, part) => sum + part.length, 0);
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const part of this.meta) {
      bytes.set(part, at);
      at += part.length;
    }
    const title = parseStreamTitle(bytes);
    if (title !== null && title !== this.lastTitle) {
      this.lastTitle = title;
      this.onTitle(title);
    }
  }
}
