import { expect, test, type Page } from '@playwright/test';
import { details, event, extension, installed, node, openPage, plan, repository } from './shop';

const action = (page: Page, name: string) => page.locator(`.ext-page-actions [data-action="${name}"]`);
const main = (page: Page) => page.locator('.ext-action--main');
const card = (page: Page, title: string) => page.locator('.ext-card', { has: page.getByRole('heading', { name: title, exact: true }) });
const DETAILS = '/export/repository/shop/details';

const notes = installed('notes', { name: 'Order Notes' });
const order = (more: Record<string, unknown> = {}) =>
  installed('export', { name: 'Order Export', updateAvailable: true, installationNeeded: true, version: { installed: '1.1.0', available: '1.2.0' }, revision: { installed: '41d90ce111', available: '8f2c1ab111' }, ...more });
const failedNode = node('0', 'FAILED', { task: 'LOADBEANS', step: 5, steps: 10, message: 'No such property: priceService' });

const open = (page: Page, shown: any, more: Record<string, unknown> = {}, answers: Parameters<typeof openPage>[2] = {}, repositoryData: Record<string, unknown> = {}) =>
  openPage(page, [repository([shown, notes], repositoryData), repository([extension('hello', { repoCode: 'samples' })], { code: 'samples', name: 'Samples' })], { [DETAILS]: { json: details(shown, more) }, ...answers }, 'extensions/?extension=shop%2Fexport');

test.describe('page of an extension', () => {
  test('shows an update with its versions, requirements, nodes and documentation', async ({ page }) => {
    const shown = order({ groupId: 'com.acme', documentation: 'https://docs.example.com/export', authors: ['Platform Team'] });
    await open(page, shown, {
      requirements: [
        { kind: 'EASY', id: 'notes', name: 'Order Notes', repository: 'shop', version: '1.1.0', state: 'DONE' },
        { kind: 'FRAMEWORK', id: '2612', state: 'DONE' },
        { kind: 'COMMERCE', id: 'basecommerce', state: 'DONE' },
      ],
      requiredBy: [{ kind: 'EASY', id: 'mails', name: 'Mails', repository: 'shop', version: '2.0.0', state: 'DONE' }],
      lastEvent: event('SUCCESS', [node('0', 'SUCCESS'), node('7', 'SUCCESS', { left: true })]),
    });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Order Export');
    await expect(page.locator('.ext-page-tags')).toHaveText(/Update available/);
    await expect(main(page)).toHaveText('Upgrade to 1.2.0');
    await expect(page.locator('.ext-action--main')).toHaveCount(1);
    await expect(card(page, 'Versions')).toContainText(/1\.1\.0\s*41d90ce.*by admin/);
    await expect(card(page, 'Requires').locator('li')).toHaveText([/Done\s*Order Notes\s*installed 1\.1\.0/, /Easy Extension Framework 2612/, /SAP Commerce extension basecommerce/]);
    await expect(card(page, 'Required by')).toContainText('Mails');
    await expect(card(page, 'Nodes').locator('li')).toHaveText([/Done\s*backend-0/, /Left the cluster\s*backend-7/]);
    const link = card(page, 'About').getByRole('link', { name: 'https://docs.example.com/export' });
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
  });

  test('shows texts of an extension as text, and no script as a link', async ({ page }) => {
    const html = '<img src=x onerror=document.title=1>';
    const shown = order({ name: html, description: html, tags: [html], authors: [html], vendor: html, documentation: 'javascript:alert(1)' });
    await open(page, shown, { lastEvent: event('FAILED', [node('0', 'FAILED', { task: 'LOADBEANS', step: 1, steps: 2, message: html })]) });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(html);
    await expect(page.locator('.ext-note-message')).toHaveText(html);
    await expect(page.locator('.ext-page img')).toHaveCount(1);
    await expect(page.locator('a[href^="javascript"]')).toHaveCount(0);
    await expect(card(page, 'About')).not.toContainText('Documentation');
  });

  test('explains a failure on the first node and offers the two ways out', async ({ page }) => {
    const shown = order({ lastEventStatus: 'FAILED' });
    const { sent } = await open(page, shown, { lastEvent: event('FAILED', [failedNode, node('1', 'NOT_STARTED')], { version: '1.2.0', typesTakenBack: true }) });
    const note = page.locator('.ext-note--failed');
    await expect(note).toHaveAttribute('role', 'alert');
    await expect(note).toContainText('The upgrade to 1.2.0 failed');
    await expect(note).toContainText('backend-0, step 5 of 10: Load Beans');
    await expect(note.locator('.ext-note-message')).toHaveText('No such property: priceService');
    await expect(note).toContainText('The other node did nothing. Version 1.1.0 is still the installed one. New dynamic attributes');
    await expect(card(page, 'Nodes').locator('li')).toHaveText([/Failed\s*backend-0/, /Not started\s*backend-1/]);
    await expect(main(page)).toHaveText('Try the upgrade again');
    await page.getByRole('button', { name: 'Reload 1.1.0' }).click();
    await expect.poll(() => sent).toMatchObject([{ eventType: 'REINSTALL_EXTENSION', extension: 'export' }]);
    await page.getByRole('button', { name: 'Fetch the repository' }).click();
    await expect.poll(() => sent[1]).toMatchObject({ eventType: 'UPDATE_REPOSITORY', repository: 'shop' });
  });

  test('says that it works on the first node and failed on another one', async ({ page }) => {
    const shown = installed('export', { lastEventStatus: 'FAILED' });
    await open(page, shown, { lastEvent: event('FAILED', [node('0', 'SUCCESS'), { ...failedNode, id: '1', name: 'backend-1' }]) });
    await expect(page.locator('.ext-note--failed')).toContainText('Installed, but failed on 1 of 2 nodes');
    await expect(page.locator('.ext-note--failed')).toContainText('backend-1, step 5 of 10');
    await expect(main(page)).toHaveText('Reload');
  });

  test('shows a warning with its reason', async ({ page }) => {
    await open(page, installed('export', { lastEventStatus: 'WARNING' }), { lastEvent: event('WARNING', [node('0', 'WARNING', { task: 'IMPEXIMPORT', step: 6, steps: 10, message: 'Line 3 is wrong' })]) });
    await expect(page.locator('.ext-page-tags')).toContainText('Installed, with warnings');
    await expect(page.locator('.ext-note--warning')).toContainText('Line 3 is wrong');
  });

  test('goes to a missing requirement, installs it and comes back', async ({ page }) => {
    const gift = extension('export', { name: 'Gift Cards' });
    const base = extension('base', { name: 'Payment Base' });
    const needs = (state: string) => ({ kind: 'EASY', id: 'base', name: 'Payment Base', repository: 'shop', state });
    const { repositories, sent, answers } = await open(page, gift, { requirements: [needs('NOT_INSTALLED'), { kind: 'EASY', id: 'vouchers', state: 'UNKNOWN' }, { kind: 'COMMERCE', id: 'oldthing', state: 'NOT_DEPLOYED' }] });
    repositories[0].extensions.push(base);
    await page.reload();
    await expect(page.locator('.ext-page-tags')).toContainText('Needs 3 more');
    await expect(card(page, 'Requires')).toContainText('in no repository of this shop');
    await expect(card(page, 'Requires')).toContainText('not in the build of this shop');

    const install = action(page, 'install');
    await expect(install).toHaveAttribute('aria-disabled', 'true');
    await install.focus();
    await expect(install).toBeFocused();
    await expect(install).toHaveAccessibleDescription(/something that it requires is missing/);
    await page.keyboard.press('Enter');

    await page.getByRole('link', { name: 'Go to Payment Base' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payment Base');
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    expect(sent).toEqual([]);
    await action(page, 'install').click();
    await expect.poll(() => sent).toMatchObject([{ eventType: 'INSTALL_EXTENSION', extension: 'base' }]);

    answers[DETAILS] = { json: details(gift, { requirements: [needs('DONE')] }) };
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gift Cards');
    await expect(install).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('changes status, versions and nodes together when the event ends', async ({ page }) => {
    await page.clock.install();
    const shop = await open(page, order(), { lastEvent: event('SUCCESS', [node('0', 'SUCCESS')]) });
    await expect(main(page)).toHaveText('Upgrade to 1.2.0');
    const running = { eventId: 'event-2', type: 'INSTALL_EXTENSION', repository: 'shop', extension: 'export', user: 'admin', secondsSinceStart: 2, progress: 45, nodes: 2, nodesDone: 0 };
    shop.answers['/event/running'] = { json: { latestEventId: 'event-2', events: [running] } };
    shop.answers[DETAILS] = { json: details(order({ lastEventStatus: 'RUNNING', lastEventType: 'INSTALL_EXTENSION', progressPercentage: 45 }), { lastEvent: event('RUNNING', [node('0', 'RUNNING'), node('1', 'WAITING')], { version: '1.2.0' }) }) };
    await page.clock.runFor(30_000);
    await expect(page.locator('.ext-page-tags')).toContainText('Upgrading, 45 %');
    await expect(main(page)).toHaveText('Follow');
    await expect(page.locator('.ext-page-actions button')).toHaveCount(1);
    await expect(card(page, 'Nodes').locator('li')).toHaveText([/Running\s*backend-0/, /Waiting\s*backend-1/]);

    const done = installed('export', { version: { installed: '1.2.0', available: '1.2.0' } });
    shop.repositories[0].extensions[0] = done;
    shop.answers['/event/running'] = { json: { latestEventId: 'event-2', events: [] } };
    shop.answers[DETAILS] = { json: details(done, { lastEvent: event('SUCCESS', [node('0', 'SUCCESS'), node('1', 'SUCCESS')], { version: '1.2.0' }) }) };
    await page.clock.runFor(3_000);
    await expect(page.locator('.ext-page-tags')).toContainText('Up to date');
    await expect(page.locator('.ext-page-versions')).toHaveText(/Installed 1\.2\.0/);
    await expect(card(page, 'Nodes').locator('li')).toHaveText([/Done\s*backend-0/, /Done\s*backend-1/]);
  });

  test('moves a system repository to the chosen release', async ({ page }) => {
    const shown = installed('export', { name: 'Easy CMS', system: true, systemLocked: true, revision: { installed: 'v2', available: 'v2' } });
    const { sent, answers } = await open(page, shown, {}, { '/event/event-1': { json: { status: 'SUCCESS' } } });
    await expect(main(page)).toHaveText('Upgrade to v3');
    await expect(page.locator('.ext-page-tags')).toContainText('Update available');
    await expect(action(page, 'uninstall')).toHaveCount(0);
    await expect(page.locator('#ext-release option')).toHaveText(['v3 – the newest', 'v2 – installed', 'v1 – older than installed']);
    await expect(page.locator('.ext-note--info')).toContainText('This moves the whole repository to v3');
    await expect(page.locator('.ext-note--info')).toContainText('The other installed extension');
    await page.locator('#ext-release').selectOption('v1');
    await action(page, 'downgrade').click();
    await expect(page.locator('ui5-dialog.ext-question-dialog')).toContainText('Go back to an older release?');
    await page.keyboard.press('Escape');
    await page.locator('#ext-release').selectOption('v3');
    answers['/plan'] = { json: plan() };
    await main(page).click();
    await expect.poll(() => sent.map(({ eventType }) => eventType)).toEqual(['UPDATE_REPOSITORY', 'INSTALL_EXTENSION']);
  });

  test('a local extension can be installed again', async ({ page }) => {
    await open(page, installed('export', { localRepo: true }));
    await expect(main(page)).toHaveText('Install again');
    await expect(card(page, 'Versions')).toContainText('the files as they are on the disk');
  });

  test('an extension that is gone from its repository can only be reloaded and uninstalled', async ({ page }) => {
    await open(page, installed('export', { orphaned: true }));
    await expect(page.locator('.ext-note--warning')).toContainText('Shop extensions does not have it any more. It still works, and gets no updates.');
    await expect(page.locator('.ext-page-actions button')).toHaveText(['Reload', 'Uninstall…']);
  });

  test('a user who may only look gets no action, but the reason of a failure', async ({ page }) => {
    await open(page, order({ lastEventStatus: 'FAILED' }), { lastEvent: event('FAILED', [failedNode]) }, {}, { readOnly: true });
    await expect(page.locator('.ext-note-message')).toBeVisible();
    await expect(page.locator('.ext-page-actions button')).toHaveCount(0);
    await expect(card(page, 'What you can do')).toHaveCount(0);
  });

  test('waits for another action on the repository, and says so', async ({ page }) => {
    const running = { eventId: 'event-2', type: 'INSTALL_EXTENSION', repository: 'shop', extension: 'notes', user: 'admin', secondsSinceStart: 2, progress: 45, nodes: 1, nodesDone: 0 };
    const { sent } = await open(page, order(), {}, { '/event/running': { json: { latestEventId: 'event-2', events: [running] } } });
    await expect(main(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(main(page)).toHaveAccessibleDescription(/Another action on Shop extensions is running/);
    await main(page).dispatchEvent('click');
    expect(sent).toEqual([]);
  });

  test('says that it could not be read, and tries again', async ({ page }) => {
    const shop = await open(page, order(), {}, { [DETAILS]: { status: 500, json: { message: 'The database is not available.' } } });
    await expect(page.locator('.easy-state [role=alert]')).toContainText('The database is not available.');
    shop.answers[DETAILS] = { json: details(order()) };
    await page.locator('.easy-state-retry').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Order Export');
  });

  test('keeps its look inside the console, which has styles for whole elements', async ({ page }) => {
    await open(page, order({ lastEventStatus: 'FAILED' }), { lastEvent: event('FAILED', [failedNode]) });
    const look = () => page.locator('.ext-page').evaluate((top) => [...top.querySelectorAll('div, section, h1, h2, p, nav')].map((element) => {
      const { backgroundColor, color, marginTop, textIndent } = getComputedStyle(element);
      return [element.tagName, element.className, backgroundColor, color, marginTop, textIndent].join(' ');
    }));
    const alone = await look();
    await page.addStyleTag({ content: 'header { background: #4b5367; height: 125px; } h1, h2, h3 { color: #444; font-weight: normal; } nav { bottom: 0; position: absolute; } p + p { margin-top: -1.5em; text-indent: 2em; }' });
    expect(await look()).toEqual(alone);
    await expect(page.locator('.ext-page header')).toHaveCount(0);
  });

  test('goes back to the list as it was', async ({ page }) => {
    await openPage(page, [repository([order(), notes])], {}, 'extensions/?search=order&sort=-name');
    await page.locator('.ext-name a', { hasText: 'Order Export' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Order Export');
    await page.getByRole('navigation', { name: 'Where you are' }).getByRole('link').click();
    await expect(page).toHaveURL(/\?search=order&sort=-name$/);
    await expect(page.locator('.ext-name a')).toHaveText(['Order Notes', 'Order Export']);
  });
});
