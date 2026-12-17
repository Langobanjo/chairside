import "server-only";
import sharp from "sharp";
import { Grid, SegClass, assessQuality, decodeLabelMap, type CaptureMeta, type LabelMap, type QualityReport } from "@chairside/core";

/** Normalise any uploaded photo: auto-orient, strip EXIF/GPS metadata, cap size, re-encode JPEG. */
export async function normalizePhoto(input: Buffer): Promise<{ bytes: Buffer; width: number; height: number }> {
  const img = sharp(input, { failOn: "error" }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true });
  const { data, info } = await img.jpeg({ quality: 88, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height };
}

/** Re-run the same quality checks the device ran, on the server, so a modified client can't skip them. */
export async function serverQualityCheck(photo: Buffer, meta: CaptureMeta): Promise<QualityReport> {
  const W = 192;
  const { data, info } = await sharp(photo).resize({ width: W }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let labels: Uint8Array | undefined;
  if (meta.labelMap) {
    const src = decodeLabelMap(meta.labelMap);
    labels = new Uint8Array(info.width * info.height);
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++) {
        const sx = Math.min(meta.labelMap.width - 1, Math.floor((x / info.width) * meta.labelMap.width));
        const sy = Math.min(meta.labelMap.height - 1, Math.floor((y / info.height) * meta.labelMap.height));
        labels[y * info.width + x] = src[sy * meta.labelMap.width + sx]!;
      }
  }
  return assessQuality({ angle: meta.angle, frame: { width: info.width, height: info.height, rgba: data }, labels, landmarks: meta.landmarks, pose: meta.pose });
}

const PALETTE: Record<number, [number, number, number]> = {
  [SegClass.Background]: [24, 26, 29],
  [SegClass.Hair]: [52, 40, 33],
  [SegClass.BodySkin]: [170, 128, 100],
  [SegClass.FaceSkin]: [186, 142, 112],
  [SegClass.Clothes]: [48, 60, 74],
  [SegClass.Other]: [80, 80, 80],
};

/** Stylised "scan" image for the synthetic demo subject. Clearly not a photo of anyone. */
export async function renderDemoImage(meta: CaptureMeta): Promise<Buffer> {
  const map = meta.labelMap!;
  const labels = decodeLabelMap(map);
  const raw = Buffer.alloc(map.width * map.height * 3);
  labels.forEach((c, i) => raw.set(PALETTE[c] ?? PALETTE[0]!, i * 3));
  let img = sharp(raw, { raw: { width: map.width, height: map.height, channels: 3 } })
    .resize(meta.imageWidth, meta.imageHeight, { kernel: "cubic" })
    .blur(2.2);
  if (meta.landmarks?.length) {
    const dots = meta.landmarks
      .filter((_, i) => i % 3 === 0)
      .map((p) => `<circle cx="${(p.x * meta.imageWidth).toFixed(1)}" cy="${(p.y * meta.imageHeight).toFixed(1)}" r="1.4" fill="#e8d3a9" fill-opacity="0.55"/>`)
      .join("");
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${meta.imageWidth}" height="${meta.imageHeight}">${dots}</svg>`);
    img = sharp(await img.png().toBuffer()).composite([{ input: svg }]);
  }
  return img.jpeg({ quality: 90 }).toBuffer();
}

/**
 * Editable-region mask for hair renders, as a 1-channel image at photo resolution.
 * Editable = hair (dilated) + background above the eye line near the head (room for a
 * taller cut). Locked = face skin, ears, body, clothes: those pixels are always restored
 * from the original photo.
 */
export async function hairEditMask(map: LabelMap, width: number, height: number, eyeLineFrac = 0.45): Promise<Buffer> {
  const g = Grid.from(map);
  const box = g.bbox(SegClass.Hair, SegClass.FaceSkin);
  const m = new Uint8Array(g.w * g.h);
  if (box) {
    const padX = Math.round((box.maxX - box.minX) * 0.18);
    const padTop = Math.round((box.maxY - box.minY) * 0.25);
    const eyeY = box.minY + Math.round((box.maxY - box.minY) * eyeLineFrac);
    for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
        const c = g.at(x, y);
        let edit = c === SegClass.Hair;
        if (!edit && c === SegClass.Background && y >= box.minY - padTop && y <= eyeY && x >= box.minX - padX && x <= box.maxX + padX) edit = true;
        m[y * g.w + x] = edit ? 255 : 0;
      }
    // Dilate hair by 1 label-pixel so the new edge can sit slightly outside the old one,
    // but never into face skin.
    const d = Uint8Array.from(m);
    for (let y = 1; y < g.h - 1; y++)
      for (let x = 1; x < g.w - 1; x++)
        if (!m[y * g.w + x] && g.at(x, y) !== SegClass.FaceSkin && (m[y * g.w + x - 1] || m[y * g.w + x + 1] || m[(y - 1) * g.w + x] || m[(y + 1) * g.w + x])) d[y * g.w + x] = 255;
    m.set(d);
  }
  return sharp(Buffer.from(m), { raw: { width: g.w, height: g.h, channels: 1 } })
    .resize(width, height, { kernel: "cubic" })
    .blur(Math.max(1, width * 0.006))
    .extractChannel(0) // sharp promotes single-channel input to sRGB; keep exactly one byte per pixel
    .raw()
    .toBuffer();
}

/** out = generated·mask + original·(1−mask). Identity lock: every non-hair pixel is the user's own. */
export async function compositeThroughMask(original: Buffer, generated: Buffer, mask: Buffer, width: number, height: number): Promise<Buffer> {
  const o = await sharp(original).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const gen = await sharp(generated).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const out = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const a = mask[i]! / 255;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(gen[i * 3 + c]! * a + o[i * 3 + c]! * (1 - a));
  }
  return sharp(out, { raw: { width, height, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
}

/**
 * Registration/identity score in [0,1]: how closely the generated image's face region matches
 * the original. Low scores mean the model moved, rescaled or redrew the face, so compositing
 * would produce ghosting — the view is retried or rejected.
 */
export async function faceRegionSimilarity(original: Buffer, generated: Buffer, map: LabelMap, width: number, height: number): Promise<number | null> {
  const g = Grid.from(map);
  const W = 160,
    H = Math.round((160 * height) / width);
  const a = await sharp(original).resize(W, H, { fit: "fill" }).greyscale().raw().toBuffer();
  const b = await sharp(generated).resize(W, H, { fit: "fill" }).greyscale().raw().toBuffer();
  let sum = 0,
    n = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const lx = Math.floor((x / W) * g.w),
        ly = Math.floor((y / H) * g.h);
      // Eroded face skin only (all 4 neighbours are face skin too).
      if (g.at(lx, ly) !== SegClass.FaceSkin || g.at(lx - 1, ly) !== SegClass.FaceSkin || g.at(lx + 1, ly) !== SegClass.FaceSkin || g.at(lx, ly - 1) !== SegClass.FaceSkin || g.at(lx, ly + 1) !== SegClass.FaceSkin) continue;
      sum += Math.abs(a[y * W + x]! - b[y * W + x]!);
      n++;
    }
  if (n < 30) return null;
  return Math.max(0, Math.min(1, 1 - sum / n / 60));
}

/** Watermarked stand-in edit used when no render provider is configured. */
export async function mockHairEdit(original: Buffer, mask: Buffer, width: number, height: number, label: string, seed: number): Promise<Buffer> {
  const o = await sharp(original).resize(width, height, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const out = Buffer.from(o);
  const tint = [[184, 150, 100], [120, 150, 180], [160, 120, 170], [120, 170, 140]][seed % 4]!;
  for (let i = 0; i < width * height; i++) {
    const a = (mask[i]! / 255) * 0.42;
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(o[i * 3 + c]! * (1 - a) + tint[c]! * a);
  }
  const fs = Math.round(width * 0.035);
  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="0" y="${height - fs * 2.4}" width="${width}" height="${fs * 2.4}" fill="#000" fill-opacity="0.55"/><text x="${width / 2}" y="${height - fs * 0.9}" font-family="Helvetica, Arial, sans-serif" font-size="${fs}" fill="#f2e6cf" text-anchor="middle" letter-spacing="2">DEMO PREVIEW · ${escapeXml(label.toUpperCase())}</text></svg>`,
  );
  return sharp(out, { raw: { width, height, channels: 3 } }).composite([{ input: svg }]).jpeg({ quality: 88 }).toBuffer();
}

const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
