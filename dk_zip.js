/* A minimal zip reader for the DraftKings standings download (contest-standings-<id>.zip, one CSV inside), with no
   library: the central directory gives each file's name, method and offset; stored files are read as they are and
   deflated ones through the browser's DecompressionStream("deflate-raw") (Chrome 80+, Safari 16.4+, Firefox 113+).
   DKZip.files(blob) -> [{ name, text }] for every CSV/JSON inside. */
(function (root) {
  function u16(d, o) { return d[o] | (d[o + 1] << 8); }
  function u32(d, o) { return (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0; }

  async function inflate(bytes) {
    if (typeof DecompressionStream === "undefined") throw new Error("this browser can't unzip; unzip it and load the CSV");
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function files(blob) {
    var d = new Uint8Array(await blob.arrayBuffer()), eocd = -1;
    for (var i = d.length - 22; i >= Math.max(0, d.length - 65557); i--) if (u32(d, i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("not a zip file");
    var n = u16(d, eocd + 10), at = u32(d, eocd + 16), out = [], dec = new TextDecoder("utf-8");
    for (var k = 0; k < n; k++) {
      if (u32(d, at) !== 0x02014b50) throw new Error("damaged zip directory");
      var method = u16(d, at + 10), csize = u32(d, at + 20), nlen = u16(d, at + 28), xlen = u16(d, at + 30), clen = u16(d, at + 32), loc = u32(d, at + 42);
      var name = dec.decode(d.subarray(at + 46, at + 46 + nlen));
      at += 46 + nlen + xlen + clen;
      if (!/\.(csv|json)$/i.test(name) || /(^|\/)__MACOSX\//.test(name)) continue;
      var start = loc + 30 + u16(d, loc + 26) + u16(d, loc + 28), raw = d.subarray(start, start + csize);
      var bytes = method === 0 ? raw : method === 8 ? await inflate(raw) : null;
      if (!bytes) throw new Error(name + ": compression method " + method + " not supported");
      out.push({ name: name.split("/").pop(), text: dec.decode(bytes) });
    }
    return out;
  }

  var api = { files: files };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DKZip = api;
})(this);
