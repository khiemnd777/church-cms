import { createHash } from "node:crypto";
import type { Binary, ObjectId } from "mongodb";
import { AppError, requireCondition } from "../errors";
import {
  type AvatarUploadType,
  avatarFrame,
  avatarPixelLimit,
  avatarSize,
  avatarSourceDimensions,
  avatarSourceLimit,
  avatarSourceSide,
  avatarStoredLimit,
  avatarUploadLimit,
} from "./avatar-contract";

export interface MemberAvatar {
  _id: ObjectId;
  churchId: ObjectId;
  memberId: ObjectId;
  actorId: ObjectId;
  bytes: Binary;
  type: "image/webp";
  hash: string;
  edit?: { bytes: Binary; hash: string; zoom: number };
  expiresAt?: Date;
}

function animatedPng(bytes: Uint8Array) {
  const png = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset + 12 <= png.length; ) {
    const type = png.toString("ascii", offset + 4, offset + 8);
    if (type === "acTL") return true;
    if (type === "IDAT") return false;
    offset += png.readUInt32BE(offset) + 12;
  }
  return false;
}

export async function prepareAvatarSource(bytes: Uint8Array, type: AvatarUploadType) {
  requireCondition(bytes.length > 0 && bytes.length <= avatarUploadLimit, 413, "AVATAR_LIMIT");
  const format = type === "image/jpeg" ? "jpeg" : "png";
  const { default: sharp } = await import("sharp");
  try {
    const pipeline = sharp(bytes, { limitInputPixels: avatarPixelLimit, failOn: "warning" })
      .autoOrient()
      .timeout({ seconds: 5 });
    const input = await pipeline.metadata();
    requireCondition(
      input.format === format &&
        (input.pages ?? 1) === 1 &&
        (format !== "png" || !animatedPng(bytes)),
      422,
      "AVATAR_INVALID",
    );
    const dimensions = avatarSourceDimensions(input.autoOrient.width, input.autoOrient.height);
    pipeline.resize({ ...dimensions, fit: "fill" });
    for (const quality of [90, 70, 48, 28, 12]) {
      const output = await pipeline
        .clone()
        .webp({ quality, alphaQuality: Math.min(100, quality + 20) })
        .toBuffer();
      if (output.length <= avatarSourceLimit)
        return { bytes: output, hash: createHash("sha256").update(output).digest("hex") };
    }
    throw new AppError(422, "AVATAR_SOURCE_LIMIT");
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(422, "AVATAR_INVALID");
  }
}

export async function renderAvatar(source: Uint8Array, zoom: number) {
  const { default: sharp } = await import("sharp");
  try {
    const pipeline = sharp(source, {
      limitInputPixels: avatarSourceSide ** 2,
      failOn: "warning",
    }).timeout({ seconds: 5 });
    const { width, height } = await pipeline.metadata();
    const { crop, render } = avatarFrame(width, height, zoom);
    pipeline.extract(crop).resize(render.width, render.height, { fit: "fill" });
    if (render.width < avatarSize || render.height < avatarSize)
      pipeline.extend({
        top: render.top,
        bottom: avatarSize - render.top - render.height,
        left: render.left,
        right: avatarSize - render.left - render.width,
        background: "transparent",
      });
    for (const quality of [82, 68, 50]) {
      const output = await pipeline.clone().webp({ quality }).toBuffer();
      if (output.length <= avatarStoredLimit)
        return { bytes: output, hash: createHash("sha256").update(output).digest("hex") };
    }
    throw new AppError(422, "AVATAR_INVALID");
  } catch {
    throw new AppError(422, "AVATAR_INVALID");
  }
}
