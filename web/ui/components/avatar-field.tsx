import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  avatarFrame,
  avatarPixelLimit,
  avatarSize,
  avatarSourceDimensions,
  avatarUploadLimit,
  avatarUploadTypes,
  avatarZoom,
  isAvatarUploadType,
} from "../../../api/members/avatar-contract";
import { Button, Feedback, Loading, Stack } from "./index";
import "./avatar-field.css";

export function AvatarThumbnail({ name, src }: { name: string; src?: string }) {
  const [failed, setFailed] = useState<string>();
  const initials = name
    .trim()
    .split(/\s+/u)
    .slice(-2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toLocaleUpperCase("vi");
  return (
    <span className="av avatar-thumbnail" role="img" aria-label={`Ảnh đại diện của ${name}`}>
      {src && failed !== src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} />
      ) : (
        initials || "—"
      )}
    </span>
  );
}

export function AvatarField({
  name,
  src,
  image,
  zoom,
  error,
  locked,
  busy,
  loading,
  legacy,
  changed,
  conflict,
  onChange,
  onZoom,
  onSave,
  onCancel,
}: {
  name: string;
  src?: string;
  image?: Blob;
  zoom: number;
  error?: string;
  locked: boolean;
  busy: boolean;
  loading: boolean;
  legacy: boolean;
  changed: boolean;
  conflict: boolean;
  onChange: (file: File | undefined) => void;
  onZoom: (zoom: number) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sliderId = useId();
  const [checked, setChecked] = useState<{ image: Blob; bitmap?: ImageBitmap }>();
  const [selectionError, setSelectionError] = useState("");
  useEffect(() => {
    if (!image) return;
    let current = true;
    let decoded: ImageBitmap | undefined;
    void createImageBitmap(image).then(
      (bitmap) => {
        if (!current) {
          bitmap.close();
          return;
        }
        if (bitmap.width * bitmap.height > avatarPixelLimit || !canvas.current?.getContext("2d")) {
          bitmap.close();
          setChecked({ image });
          return;
        }
        decoded = bitmap;
        setChecked({ image, bitmap });
      },
      () => {
        if (current) setChecked({ image });
      },
    );
    return () => {
      current = false;
      decoded?.close();
    };
  }, [image]);

  const bitmap = image && checked?.image === image ? checked.bitmap : undefined;
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!bitmap || !context) return;
    const source = avatarSourceDimensions(bitmap.width, bitmap.height);
    const { crop, render } = avatarFrame(source.width, source.height, zoom);
    const xRatio = bitmap.width / source.width;
    const yRatio = bitmap.height / source.height;
    context.clearRect(0, 0, avatarSize, avatarSize);
    context.drawImage(
      bitmap,
      crop.left * xRatio,
      crop.top * yRatio,
      crop.width * xRatio,
      crop.height * yRatio,
      render.left,
      render.top,
      render.width,
      render.height,
    );
  }, [bitmap, zoom]);

  const ready = !!bitmap;
  const invalidPreview = !!image && checked?.image === image && !bitmap;
  const zoomDisabled = locked || conflict;
  const zoomStep = 5;
  const message =
    selectionError ||
    (invalidPreview ? "Không đọc được ảnh hoặc ảnh vượt 20 triệu điểm ảnh." : error);
  return (
    <Stack space="content">
      <div className="avatar-field-selection">
        <div className="avatar-field-preview">
          <canvas
            ref={canvas}
            width={avatarSize}
            height={avatarSize}
            hidden={!ready}
            role="img"
            aria-label="Xem trước ảnh đại diện"
          />
          {!ready && <AvatarThumbnail name={name} src={src} />}
        </div>
        <Stack space="compact">
          <span>JPEG hoặc PNG, tối đa 5 MiB.</span>
          <input
            ref={input}
            type="file"
            accept={avatarUploadTypes.join(",")}
            aria-label="Tệp ảnh đại diện"
            hidden
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!selected) return;
              const valid =
                isAvatarUploadType(selected.type) &&
                selected.size > 0 &&
                selected.size <= avatarUploadLimit;
              setSelectionError(valid ? "" : "Chọn ảnh JPEG hoặc PNG tối đa 5 MiB.");
              if (valid) onChange(selected);
            }}
          />
          <Button disabled={locked || conflict || loading} onClick={() => input.current?.click()}>
            {image || src ? "Chọn ảnh khác" : "Chọn ảnh"}
          </Button>
        </Stack>
      </div>
      {loading && <Loading>Đang tải ảnh để chỉnh…</Loading>}
      {legacy && <span>Chọn lại ảnh để chỉnh zoom.</span>}
      {ready && (
        <Stack space="compact">
          <div className="avatar-zoom-label">
            <label htmlFor={sliderId}>Mức zoom</label>
            <output htmlFor={sliderId}>{zoom}%</output>
          </div>
          <div className="avatar-zoom-controls">
            <Button
              aria-label="Thu nhỏ"
              disabled={zoomDisabled || zoom <= avatarZoom.min}
              onClick={() => onZoom(Math.max(avatarZoom.min, zoom - zoomStep))}
            >
              −
            </Button>
            <input
              id={sliderId}
              type="range"
              min={avatarZoom.min}
              max={avatarZoom.max}
              step={1}
              value={zoom}
              aria-valuetext={`${zoom}%`}
              disabled={zoomDisabled}
              onChange={(event) => onZoom(event.currentTarget.valueAsNumber)}
            />
            <Button
              aria-label="Phóng to"
              disabled={zoomDisabled || zoom >= avatarZoom.max}
              onClick={() => onZoom(Math.min(avatarZoom.max, zoom + zoomStep))}
            >
              +
            </Button>
          </div>
        </Stack>
      )}
      {busy && <Loading>Đang lưu ảnh…</Loading>}
      {message && <Feedback tone="error">{message}</Feedback>}
      <div className="avatar-field-actions">
        <Button disabled={locked} onClick={onCancel}>
          Hủy
        </Button>
        <Button
          variant="primary"
          disabled={locked || loading || conflict || !ready || !changed || !!selectionError}
          onClick={onSave}
        >
          Lưu ảnh
        </Button>
      </div>
    </Stack>
  );
}
