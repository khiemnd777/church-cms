import { useState } from "react";
import { catalogueReviewPath, entitlementPath } from "../api/entitlements/contracts";
import { EntitlementCatalogue } from "./entitlement-catalog";
import { EntitlementPackageManager } from "./entitlement-packages";
import { Button, DialogActions, Modal, Stack, Tabs } from "./ui/components";

type EntitlementTab = "packages" | "features";

const tabs = [
  { id: "packages", label: "Gói tính năng" },
  { id: "features", label: "Danh mục tính năng" },
];

export function EntitlementWorkspace({
  dirty,
  onDirty,
  onAuthError,
}: {
  dirty: boolean;
  onDirty: (dirty: boolean) => void;
  onAuthError: (error: unknown) => void;
}) {
  const [tab, setTab] = useState<EntitlementTab>(() =>
    new URLSearchParams(location.search).get("view") === "features" ? "features" : "packages",
  );
  const [showDiscard, setShowDiscard] = useState(false);

  function open(next: EntitlementTab) {
    history.replaceState(null, "", next === "features" ? catalogueReviewPath : entitlementPath);
    onDirty(false);
    setTab(next);
  }

  return (
    <Stack>
      <Tabs
        id="entitlement-views"
        items={tabs}
        value={tab}
        onChange={(id) => {
          if (dirty && id === "features") setShowDiscard(true);
          else open(id === "features" ? "features" : "packages");
        }}
      />
      <div
        role="tabpanel"
        id={`entitlement-views-panel-${tab}`}
        aria-labelledby={`entitlement-views-tab-${tab}`}
      >
        {tab === "features" ? (
          <EntitlementCatalogue onAuthError={onAuthError} />
        ) : (
          <EntitlementPackageManager onDirty={onDirty} onAuthError={onAuthError} />
        )}
      </div>
      <Modal open={showDiscard} title="Có thay đổi chưa lưu" onClose={() => setShowDiscard(false)}>
        <Stack space="content">
          <p>Ở lại để lưu ma trận hoặc bỏ thay đổi để mở danh mục.</p>
          <DialogActions>
            <Button onClick={() => setShowDiscard(false)}>Ở lại</Button>
            <Button
              variant="danger"
              onClick={() => {
                setShowDiscard(false);
                open("features");
              }}
            >
              Bỏ thay đổi
            </Button>
          </DialogActions>
        </Stack>
      </Modal>
    </Stack>
  );
}
