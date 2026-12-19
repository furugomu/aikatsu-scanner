import { prepareZXingModule, readBarcodes, type Position } from "zxing-wasm/reader";
import wasm from "zxing-wasm/reader/zxing_reader.wasm?url";
import { createWorker, PSM } from "tesseract.js";
import { cardNumber, known } from "./cards";
prepareZXingModule({ overrides: { locateFile: () => wasm } });

function canvas(width: number, height: number) {
  const el = document.createElement("canvas");
  el.width = width;
  el.height = height;
  return el.getContext("2d", { willReadFrequently: true })!;
}

export async function detect(source: ImageBitmap | HTMLVideoElement) {
  const [w, h] =
    source instanceof HTMLVideoElement
      ? [source.videoWidth, source.videoHeight]
      : [source.width, source.height];
  if (!w || !h) return [];
  const scale = Math.min(1, 1440 / Math.max(w, h));
  const ctx = canvas(Math.round(w * scale), Math.round(h * scale));
  const { width, height } = ctx.canvas;
  ctx.drawImage(source, 0, 0, width, height);
  const results = await readBarcodes(ctx.getImageData(0, 0, width, height), {
    formats: ["QRCode"],
  });
  return results
    .filter((qr) => /^https:\/\/dcd\.aikatsu\.com\/encore\/[a-z0-9]{16}$/i.test(qr.text))
    .map((qr) => {
      const { topLeft: a, bottomRight: c } = qr.position;
      const size = Math.hypot(a.x - c.x, a.y - c.y) * 1.2;
      const x = Math.floor((a.x + c.x) / 2 - size),
        y = Math.floor((a.y + c.y) / 2 - size);
      const region = canvas(Math.ceil((2 * size) / scale), Math.ceil((2 * size) / scale));
      region.drawImage(source, -x / scale, -y / scale);
      return { code: qr.text.split("/").pop()!, ...rectify(qr.position, region, x, y, scale) };
    });
}

function rectify(
  { topLeft: a, topRight: b, bottomRight: c, bottomLeft: d }: Position,
  source: CanvasRenderingContext2D,
  left: number,
  top: number,
  scale: number,
) {
  const dx = a.x - b.x + c.x - d.x,
    dy = a.y - b.y + c.y - d.y;
  const det = (b.x - c.x) * (d.y - c.y) - (d.x - c.x) * (b.y - c.y);
  const g = (dx * (d.y - c.y) - dy * (d.x - c.x)) / det;
  const h = (dy * (b.x - c.x) - dx * (b.y - c.y)) / det;
  const { width, height } = source.canvas;
  const pixels = source.getImageData(0, 0, width, height).data;
  function project(u: number, v: number) {
    const p = (u * (1 + g)) / (1 + g * u + h * v),
      q = (v * (1 + h)) / (1 + g * u + h * v);
    const x = (a.x + p * (b.x - a.x) + q * (d.x - a.x) - left) / scale - 0.5;
    const y = (a.y + p * (b.y - a.y) + q * (d.y - a.y) - top) / scale - 0.5;
    return { x, y };
  }
  // 番号欄と著作権表示はどちらも文字を含むので、白い帯の有無を背景の明るさで比べる。
  function brightness(center: number) {
    const samples = [];
    for (let i = -10; i <= 10; i++) {
      for (let j = -3; j <= 3; j++) {
        const { x, y } = project(center + i * 0.02, 1.405 + j * 0.02);
        if (x >= 0 && y >= 0 && x < width && y < height)
          samples.push(pixels[4 * (Math.floor(y) * width + Math.floor(x)) + 1]);
      }
    }
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)] ?? 0;
  }
  const right = brightness(1) > brightness(0);
  const out = canvas(440, 140);
  const result = out.createImageData(440, 140);
  for (let j = 0; j < 140; j++)
    for (let i = 0; i < 440; i++) {
      const { x, y } = project(i / 660 + (right ? 0.675 : -0.32), j / 660 + (right ? 1.28 : 1.31));
      const k = 4 * (j * 440 + i);
      const index = 4 * (Math.floor(y) * width + Math.floor(x));
      const fx = x - Math.floor(x),
        fy = y - Math.floor(y);
      for (let t = 0; t < 3; t++) {
        const k0 = index + t,
          k1 = k0 + 4 * width;
        result.data[k + t] =
          (1 - fy) * ((1 - fx) * pixels[k0] + fx * pixels[k0 + 4]) +
          fy * ((1 - fx) * pixels[k1] + fx * pixels[k1 + 4]);
      }
      result.data[k + 3] = 255;
    }
  out.putImageData(result, 0, 0);
  return { crop: out.canvas, right };
}

async function init() {
  const root = new URL(import.meta.env.BASE_URL + "ocr/", location.href).href;
  const worker = await createWorker("eng", 1, {
    workerPath: root + "worker.min.js",
    corePath: root + "tesseract-core-lstm.wasm.js",
    langPath: root,
  });
  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-",
  });
  return worker;
}
let engine: ReturnType<typeof init> | undefined;
export async function read({ code, crop, right }: Awaited<ReturnType<typeof detect>>[number]) {
  const saved = await known(code);
  if (saved) return saved;
  const worker = await (engine ??= init().catch((e) => {
    engine = undefined;
    throw e;
  }));
  const ctx = canvas(440, 140);
  ctx.drawImage(crop, 0, 0);
  const frame = ctx.getImageData(0, 0, 440, 140);
  const values = frame.data;
  const original = values.slice();
  const levels = [];
  for (let i = 1; i < values.length; i += 4) levels.push(values[i]);
  levels.sort((a, b) => a - b);
  const low = levels[Math.floor(levels.length * 0.07)],
    high = levels[Math.floor(levels.length * 0.8)];
  for (const threshold of [right ? 0.45 : 0.52, 0]) {
    for (let i = 0; i < values.length; i += 4) {
      const value = (original[i + 1] - low) / Math.max(1, high - low);
      values[i] =
        values[i + 1] =
        values[i + 2] =
          threshold ? (value > threshold ? 255 : 0) : value * 255;
    }
    ctx.putImageData(frame, 0, 0);
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 440, 10);
    ctx.fillRect(0, 130, 440, 10);
    ctx.fillRect(375, 0, 65, 140);
    const { data } = await worker.recognize(ctx.canvas);
    const number = cardNumber(data.text.trim().replace(/^-+|-+$/g, ""));
    if (number && (!threshold || /-[0-9][0-9]/.test(number))) return number;
  }
  return "";
}
