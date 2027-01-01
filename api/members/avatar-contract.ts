export const avatarUploadLimit = 5 * 1024 * 1024;
export const avatarPixelLimit = 20_000_000;
export const avatarSize = 192;
export const avatarStoredLimit = 64 * 1024;
export const avatarSourceLimit = 256 * 1024;
export const avatarSourceSide = 1024;
export const avatarZoom = { min: 50, max: 200, initial: 100 } as const;
export const avatarZoomHeader = "X-Avatar-Zoom";
export const avatarUploadTypes = ["image/jpeg", "image/png"] as const;
export type AvatarUploadType = (typeof avatarUploadTypes)[number];

export function isAvatarUploadType(value: string | null): value is AvatarUploadType {
  return value === "image/jpeg" || value === "image/png";
}

export function parseAvatarZoom(header: string | null) {
  if (header === null) return avatarZoom.initial;
  if (!/^\d{2,3}$/.test(header)) return undefined;
  const zoom = Number(header);
  return zoom >= avatarZoom.min && zoom <= avatarZoom.max ? zoom : undefined;
}

export function avatarSourceDimensions(width: number, height: number) {
  const shrink = Math.min(1, avatarSourceSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * shrink)),
    height: Math.max(1, Math.round(height * shrink)),
  };
}

export function avatarFrame(width: number, height: number, zoom: number) {
  const frameSide = Math.max(1, Math.round((Math.min(width, height) * avatarZoom.initial) / zoom));
  const cropWidth = Math.min(width, frameSide);
  const cropHeight = Math.min(height, frameSide);
  const renderWidth = Math.max(1, Math.round((cropWidth * avatarSize) / frameSide));
  const renderHeight = Math.max(1, Math.round((cropHeight * avatarSize) / frameSide));

  return {
    crop: {
      left: Math.floor((width - cropWidth) / 2),
      top: Math.floor((height - cropHeight) / 2),
      width: cropWidth,
      height: cropHeight,
    },
    render: {
      left: Math.floor((avatarSize - renderWidth) / 2),
      top: Math.floor((avatarSize - renderHeight) / 2),
      width: renderWidth,
      height: renderHeight,
    },
  };
}
