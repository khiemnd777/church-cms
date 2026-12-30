import { type ReactNode, useState } from "react";
import { Button, IconButton, Modal, Stack, useActionFeedbackHeader } from "./ui/components";
import { Icon } from "./ui/icons";

type Action = { run: () => void; disabled?: boolean };
export type WorkbookHeaderActions = {
  add?: Action;
  importFile?: Action;
  exportFile?: Action;
  settings?: Action;
};

export function WorkbookHeader({
  title,
  backLabel,
  onBack,
  locked,
  search,
  workspace,
  actions = {},
}: {
  title: string;
  backLabel: string;
  onBack?: () => void;
  locked: boolean;
  search: ReactNode;
  workspace?: (locked: boolean) => ReactNode;
  actions?: WorkbookHeaderActions;
}) {
  const feedbackHeader = useActionFeedbackHeader();
  const [toolsOpen, setToolsOpen] = useState(false);
  const { add, importFile, exportFile, settings } = actions;
  const files = [
    { label: "Nhập", icon: "upload", action: importFile },
    { label: "Xuất", icon: "download", action: exportFile },
  ] as const;
  const hasTools = !!(importFile || exportFile || settings);
  const canOpenTools = [importFile, exportFile, settings].some(
    (action) => action && !action.disabled,
  );

  function run(action: Action) {
    setToolsOpen(false);
    action.run();
  }
  function fileButtons() {
    return files.map(
      ({ label, icon, action }) =>
        action && (
          <Button
            key={label}
            className="workbook-labeled-action"
            disabled={action.disabled}
            onClick={() => run(action)}
          >
            <Icon name={icon} /> {label}
          </Button>
        ),
    );
  }

  return (
    <header className="profile-workbook-header" ref={feedbackHeader}>
      {workspace?.(locked)}
      <div className="profile-workbook-heading">
        {onBack && (
          <IconButton
            className="workbook-quiet-action"
            icon="back"
            label={backLabel}
            disabled={locked}
            onClick={onBack}
          />
        )}
        <h1 id="profile-workbook-heading" className="workbook-title">
          {title}
        </h1>
      </div>
      {search}
      {(hasTools || add) && (
        <div className="profile-workbook-header-actions">
          {hasTools && (
            <div className="profile-workbook-desktop profile-workbook-tools">
              {fileButtons()}
              {settings && (
                <IconButton
                  icon="gear"
                  label="Sắp xếp và ghim bảng"
                  disabled={settings.disabled}
                  onClick={settings.run}
                />
              )}
            </div>
          )}
          {add && (
            <Button
              className="workbook-labeled-action"
              variant="primary"
              disabled={add.disabled}
              onClick={add.run}
            >
              <Icon name="plus" /> Thêm dòng
            </Button>
          )}
          {hasTools && (
            <div className="profile-workbook-mobile profile-workbook-more">
              <IconButton
                icon="more"
                label="Thao tác bảng"
                disabled={!canOpenTools}
                onClick={() => setToolsOpen(true)}
              />
            </div>
          )}
        </div>
      )}
      <Modal open={toolsOpen} title="Thao tác bảng" onClose={() => setToolsOpen(false)}>
        <Stack space="compact">
          {fileButtons()}
          {settings && (
            <Button disabled={settings.disabled} onClick={() => run(settings)}>
              Sắp xếp
            </Button>
          )}
        </Stack>
      </Modal>
    </header>
  );
}
