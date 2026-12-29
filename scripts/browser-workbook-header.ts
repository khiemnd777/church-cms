import type { Page } from "@playwright/test";

export async function addAfterScrolling(
  page: Page,
  name: string,
  assert: (condition: unknown, name: string) => void,
  evidence: string,
) {
  const header = page.locator(".profile-workbook-header");
  const add = header
    .getByRole("button", { name: "Thêm dòng", exact: true })
    .and(page.locator("button:enabled"));
  await add.waitFor();
  const body = page.locator(".profile-workbook-body");
  await body.evaluate((node) => {
    node.scrollTop = 0;
  });
  const before = await add.boundingBox();
  const scrolled = await body.evaluate((node) => {
    const range = node.scrollHeight - node.clientHeight;
    node.scrollTop = Math.round(range / 2);
    return { position: node.scrollTop, range };
  });
  const after = await add.boundingBox();
  assert(scrolled.position > 0 && scrolled.position < scrolled.range, `${name}-list-scrolled`);
  assert(
    !!before &&
      !!after &&
      before.y === after.y &&
      before.x === after.x &&
      (await page.getByRole("button", { name: "Thêm dòng", exact: true }).count()) === 1,
    `${name}-only-add-stays-at-header`,
  );
  assert(
    await add.evaluate((button) => {
      const bounds = button.getBoundingClientRect();
      return bounds.top >= 0 && bounds.bottom <= innerHeight && bounds.right <= innerWidth;
    }),
    `${name}-button-inside-viewport`,
  );
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${evidence}/${name}.png` });
  return add;
}
