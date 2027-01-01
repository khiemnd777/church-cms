import { useRef } from "react";
import type { EntitlementPackage, FeatureCatalogItem } from "../api/entitlements/contracts";
import { useMatrixCanvas } from "./entitlement-matrix-canvas";
import { Badge, Card, Choice, SectionHeader, Stack, TableFrame } from "./ui/components";
import "./entitlement-matrix.css";

type MatrixProps = {
  features: FeatureCatalogItem[];
  packages: EntitlementPackage[];
  disabled: boolean;
  toggle: (packageId: string, featureId: string) => void;
};

function MatrixChoice({
  feature,
  item,
  disabled,
  toggle,
  mobile,
}: {
  feature: FeatureCatalogItem;
  item: EntitlementPackage;
  disabled: boolean;
  toggle: MatrixProps["toggle"];
  mobile?: boolean;
}) {
  if (feature.scope === "platform") {
    return mobile ? (
      <span className="muted">Quản trị hệ thống</span>
    ) : (
      <span className="muted" title="Quản trị hệ thống">
        —
      </span>
    );
  }

  return (
    <Choice
      label={mobile ? `Có trong ${item.name}` : ""}
      aria-label={`${item.name} · ${feature.displayName}`}
      disabled={disabled}
      checked={item.featureIds.includes(feature.id)}
      onChange={() => toggle(item.id, feature.id)}
    />
  );
}

export function DesktopEntitlementMatrix({
  features,
  packages,
  toggle,
  disabled,
  canvasMode,
}: MatrixProps & { canvasMode: boolean }) {
  const table = useRef<HTMLTableElement>(null);
  const { canvas, painted } = useMatrixCanvas(canvasMode, table);
  const tableClass =
    packages.length > 3
      ? "entitlement-matrix-table entitlement-matrix-wide"
      : "entitlement-matrix-table";

  return (
    <TableFrame className="entitlement-matrix-view" label="Ma trận tính năng theo gói">
      {canvasMode && (
        <div className="entitlement-matrix-paint" aria-hidden="true" hidden={!painted}>
          <canvas ref={canvas} />
        </div>
      )}
      <table ref={table} className={tableClass} data-matrix-renderer={painted ? "canvas" : "html"}>
        <thead>
          <tr>
            <th scope="col">Nhóm</th>
            <th scope="col">Tính năng</th>
            {packages.map((item) => (
              <th scope="col" key={item.id} className="entitlement-matrix-choice">
                {item.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {features.map((feature) => (
            <tr key={feature.id}>
              <td>
                <span className="muted">{feature.group}</span>
              </td>
              <td className="entitlement-matrix-name">{feature.displayName}</td>
              {packages.map((item) => (
                <td key={item.id} className="entitlement-matrix-choice">
                  <MatrixChoice {...{ item, feature, disabled, toggle }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  );
}

export function MobileEntitlementMatrix({
  features,
  item,
  toggle,
  disabled,
}: Omit<MatrixProps, "packages"> & { item: EntitlementPackage }) {
  return (
    <Stack space="content">
      {features.map((feature) => (
        <Card key={feature.id} spacing="compact">
          <SectionHeader title={feature.displayName} />
          <div className="entitlement-labels">
            <Badge>{feature.group}</Badge>
            <Badge>{feature.surface}</Badge>
          </div>
          <MatrixChoice {...{ feature, item, toggle, disabled }} mobile />
        </Card>
      ))}
    </Stack>
  );
}
