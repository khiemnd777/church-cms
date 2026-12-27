import type { accountDto, Role, Scope } from "../api/identity/accounts-model";
import { scopeLabels } from "../api/workbook/account-columns";

export { roleLabels } from "../api/workbook/account-columns";

import { type Intent, ownerRequest } from "./api";
export type AccountDto = ReturnType<typeof accountDto>;
export type { Role, Scope };
export const scopeLabel = (scope: Scope) => scopeLabels[scope.kind];
export interface CredentialInfo {
  password: string;
  expiresAt: string;
  loginPath: string;
}
export interface AccountMutation {
  account: AccountDto;
  operationId: string;
  temporaryCredential?: CredentialInfo | null;
  credentialReplay?: string;
}
export interface AccountPage {
  items: AccountDto[];
  nextCursor: string | null;
}
export const accountList = (churchId: string, query: URLSearchParams, signal?: AbortSignal) =>
  ownerRequest<AccountPage>(`owner/churches/${churchId}/accounts?${query}`, { signal });
export const account = (churchId: string, id: string) =>
  ownerRequest<AccountDto>(`owner/churches/${churchId}/accounts/${id}`);
export const sendAccountIntent = (intent: Intent) =>
  ownerRequest<AccountMutation>(intent.path, {
    method: intent.method,
    body: intent.body,
    headers: {
      "Idempotency-Key": intent.key,
      ...(intent.version ? { "If-Match": `"${intent.version}"` } : {}),
    },
  });
export const accountOperation = (id: string) =>
  ownerRequest<{ operationId: string; safeResult: AccountMutation }>(`owner/operations/${id}`);
export interface ResumeReset {
  accountId: string;
  supportReference: string;
}
