import { expect, test, type Page } from '@playwright/test';
import { extension, installed, openPage, repository } from './shop';

const names = (page: Page) => page.locator('.ext-name a:visible');
const row = (page: Page, name: string) => page.getByRole('row', { name });
const search = (page: Page) => page.locator('ui5-input.ext-search:visible').locator('input');
const filter = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name} \\d+$`) });

const shop = () => [
  repository([
    installed('notes', { name: 'Order Notes' }),
    extension('tax', { name: 'Tax Connector', tags: ['finance'] }),
    installed('export', { name: 'Order Export', updateAvailable: true, installationNeeded: true, version: { installed: '1.1.0', available: '1.2.0' } }),
    installed('points', { name: 'Loyalty Points', lastEventStatus: 'FAILED' }),
    installed('guide', { name: 'Size Guide', orphaned: true }),
    installed('stores', { name: 'Store Locator', lastEventStatus: 'WARNING' }),
    extension('gift', { name: 'Gift Cards', missingRequirements: ["Required Easy extension 'tax' is not installed. Please install it first."] }),
  ]),
  repository([extension('hello', { name: 'Hello World', repoCode: 'samples' })], { code: 'samples', name: 'Samples' }),
];

test.describe('list of extensions', () => {
  test('shows each status in words with its next step, those that need attention first', async ({ page }) => {
    await openPage(page, shop(), {}, 'extensions/');
    await expect(names(page)).toHaveText(['Loyalty Points', 'Store Locator', 'Size Guide', 'Order Export', 'Order Notes', 'Gift Cards', 'Hello World', 'Tax Connector']);
    for (const [name, status, step] of [
      ['Loyalty Points', 'Last action failed', 'See what failed'],
      ['Size Guide', 'No longer in the repository', null],
      ['Store Locator', 'Installed, with warnings', 'See the warning'],
      ['Order Export', 'Update available', 'Upgrade'],
      ['Order Notes', 'Up to date', null],
      ['Gift Cards', 'Not installed', 'See requirements'],
      ['Tax Connector', 'Not installed', 'Install'],
    ] as const) {
      await expect(row(page, name)).toContainText(status);
      if (step) await expect(row(page, name).locator('ui5-button')).toHaveText(step);
      else await expect(row(page, name).locator('ui5-button')).toHaveCount(0);
    }
  });

  test('searches while typing, and tells the number of results', async ({ page }) => {
    await openPage(page, shop(), {}, 'extensions/');
    await search(page).pressSequentially('tax');
    await expect(names(page)).toHaveText(['Tax Connector']);
    await expect(search(page)).toBeFocused();
    await expect(page).toHaveURL(/\?search=tax$/);
    await expect(page.locator('.ext-announcement')).toHaveText('1 extension found');
    await search(page).fill('FINANCE');
    await expect(names(page)).toHaveText(['Tax Connector']);
    await page.goBack();
    await expect(names(page)).toHaveCount(8);
  });

  test('filters and sorts with the keyboard, and keeps both in the address', async ({ page }) => {
    await openPage(page, shop(), {}, 'extensions/');
    await expect(filter(page, 'All')).toHaveAttribute('aria-pressed', 'true');
    await filter(page, 'Needs attention').focus();
    await page.keyboard.press('Enter');
    await expect(names(page)).toHaveText(['Loyalty Points', 'Store Locator', 'Size Guide']);
    await expect(filter(page, 'Needs attention')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Extension', exact: true }).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await expect(names(page)).toHaveText(['Store Locator', 'Size Guide', 'Loyalty Points']);
    await expect(page.getByRole('columnheader', { name: 'Extension' })).toHaveAttribute('aria-sort', 'descending');
    await page.reload();
    await expect(names(page)).toHaveText(['Store Locator', 'Size Guide', 'Loyalty Points']);
  });

  test('upgrades at once, and only once for two clicks', async ({ page }) => {
    const { sent } = await openPage(page, shop(), {}, 'extensions/');
    await row(page, 'Order Export').locator('ui5-button').dblclick();
    await expect(page.locator('.easy-message--success')).toBeVisible();
    expect(sent).toMatchObject([{ eventType: 'INSTALL_EXTENSION', repository: 'shop', extension: 'export' }]);
  });

  test('shows what is missing for an installation, and what has failed', async ({ page }) => {
    await openPage(page, shop(), {}, 'extensions/');
    await row(page, 'Gift Cards').locator('ui5-button').click();
    await expect(page.locator('.ext-requires')).toBeVisible();
    await page.goBack();
    await row(page, 'Loyalty Points').locator('ui5-button').click();
    await expect(page.locator('.ext-note--failed')).toBeVisible();
  });

  test('shows an action of another user without a reload', async ({ page }) => {
    await page.clock.install();
    const { repositories, answers } = await openPage(page, shop(), {}, 'extensions/');
    await expect(names(page)).toHaveCount(8);
    const event = { eventId: 'event-2', type: 'INSTALL_EXTENSION', repository: 'shop', extension: 'export', user: 'admin', secondsSinceStart: 20, progress: 45, nodes: 5, nodesDone: 2 };
    answers['/event/running'] = { json: { latestEventId: 'event-2', events: [event] } };
    await page.clock.runFor(30_000);
    await expect(page.locator('.easy-running')).toContainText('Order Export is being upgraded to 1.2.0');
    await expect(page.locator('.easy-running')).toContainText('Started by admin 20 seconds ago. 2 of 5 nodes are done.');
    await expect(row(page, 'Order Export')).toContainText('Upgrading, 45 %');
    await expect(row(page, 'Tax Connector').locator('ui5-button')).toHaveAttribute('disabled', '');
    await expect(row(page, 'Hello World').locator('ui5-button')).not.toHaveAttribute('disabled', '');

    repositories[0].extensions[2] = installed('export', { name: 'Order Export' });
    answers['/event/running'] = { json: { latestEventId: 'event-2', events: [] } };
    await page.clock.runFor(3_000);
    await expect(row(page, 'Order Export')).toContainText('Up to date');
    await expect(page.locator('.easy-running')).toHaveCount(0);
  });

  test('checks all repositories for updates', async ({ page }) => {
    const { repositories, sent, answers } = await openPage(page, shop(), {}, 'extensions/');
    answers['/event/event-1'] = { json: { status: 'SUCCESS' } };
    await expect(names(page)).toHaveCount(8);
    repositories[0].extensions[0] = installed('notes', { name: 'Order Notes', updateAvailable: true, version: { installed: '1.1.0', available: '1.3.0' } });
    await page.locator('.ext-check').click();
    await expect(page.locator('.easy-message--success')).toContainText('Updates: Order Notes.');
    expect(sent.map(({ eventType, repository }) => `${eventType} ${repository}`)).toEqual(['UPDATE_REPOSITORY shop', 'UPDATE_REPOSITORY samples']);
    await expect(row(page, 'Order Notes')).toContainText('Update available');
  });

  test('stays fast with 200 extensions', async ({ page }) => {
    const many = Array.from({ length: 200 }, (_, i) => (i % 2 ? installed : extension)(`e${i}`, { name: `Extension ${String(i).padStart(3, '0')}` }));
    await openPage(page, [repository(many)], {}, 'extensions/');
    await expect(names(page)).toHaveCount(50);
    await expect(page.locator('.ext-more')).toContainText('50 of 200 shown');
    const start = Date.now();
    await search(page).pressSequentially('extension 19');
    await expect(names(page)).toHaveCount(10);
    expect(Date.now() - start).toBeLessThan(2_000);
    await search(page).fill('');
    await page.locator('.ext-more ui5-button').click();
    await expect(names(page)).toHaveCount(100);
  });
});
