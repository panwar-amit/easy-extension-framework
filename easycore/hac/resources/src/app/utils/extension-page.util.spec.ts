/*
 * [y] hybris Platform
 *
 * Copyright (c) 2027 SAP SE or an SAP affiliate company. All rights reserved.
 *
 * This software is the confidential and proprietary information of SAP
 * ("Confidential Information"). You shall not disclose such Confidential
 * Information and shall use it only in accordance with the terms of the
 * license agreement you entered into with SAP.
 */

import { describe, expect, it } from 'vitest';
import type { Extension, ExtensionDetails, ExtensionNode, LastEvent, Requirement } from '../models';
import { actionsOf, failureOf, releaseChange, webAddress } from './extension-page.util';

const notInstalled = (more: Partial<Extension> = {}): Extension => ({ code: 'points', id: 'points', name: 'Points', installed: false, version: { available: '1.2.0' }, revision: { available: 'new' }, ...more });
const installed = (more: Partial<Extension> = {}): Extension => notInstalled({ installed: true, version: { installed: '1.1.0', available: '1.1.0' }, revision: { installed: 'old', available: 'old' }, ...more });
const update = (more: Partial<Extension> = {}): Extension => installed({ updateAvailable: true, version: { installed: '1.1.0', available: '1.2.0' }, revision: { installed: 'old', available: 'new' }, ...more });
const node = (id: string, status: string, more: Partial<ExtensionNode> = {}): ExtensionNode => ({ id, name: `backend-${id}`, status, ...more });
const event = (type: string, status: string, nodes: ExtensionNode[], more: Partial<LastEvent> = {}): LastEvent => ({ eventId: 'e', type, status, start: 0, version: '1.2.0', nodes, ...more });
const details = (extension: Extension, lastEvent: LastEvent | null = null, requirements: Requirement[] = []): ExtensionDetails =>
  ({ extension: lastEvent ? { ...extension, lastEventStatus: lastEvent.status as any } : extension, lastEvent, requirements, requiredBy: [] });
const missing: Requirement = { kind: 'EASY', id: 'tax', state: 'NOT_INSTALLED' };
const failedFirst = event('INSTALL_EXTENSION', 'FAILED', [node('0', 'FAILED', { task: 'LOADBEANS', step: 5, steps: 10 }), node('1', 'NOT_STARTED')]);
const schema = { configurationSchema: {} };
const system = { system: true, systemLocked: true };
const releases = ['v3', 'v2', 'v1'];

describe('actionsOf', () => {
  const keys = (shown: ExtensionDetails, ...more: [string[]?, string?]) => actionsOf(shown, false, ...more).map(({ key }) => key);

  it.each<[string, ExtensionDetails, string[]]>([
    ['not installed', details(notInstalled()), ['action.install']],
    ['not installed, with settings', details(notInstalled(schema)), ['action.ask.install']],
    ['not installed and gone', details(notInstalled({ orphaned: true })), []],
    ['update', details(update()), ['action.upgrade', 'action.reload', 'action.uninstall']],
    ['update, with settings', details(update(schema)), ['action.ask.upgrade', 'action.reload', 'action.uninstall']],
    ['up to date', details(installed()), ['action.reload', 'action.uninstall']],
    ['warning', details(installed(), event('INSTALL_EXTENSION', 'WARNING', [node('0', 'WARNING')])), ['action.reload', 'action.uninstall']],
    ['gone', details(installed({ orphaned: true })), ['action.reload', 'action.uninstall']],
    ['local', details(installed({ localRepo: true })), ['action.installAgain', 'action.reload', 'action.uninstall']],
    ['running', details(update(), event('INSTALL_EXTENSION', 'RUNNING', [])), ['step.follow']],
    ['failed installation', details(notInstalled(), failedFirst), ['action.tryInstall']],
    ['failed upgrade', details(update(), failedFirst), ['action.tryUpgrade', 'action.uninstall']],
    ['failed upgrade, and a newer version since then', details(update({ version: { installed: '1.1.0', available: '1.3.0' } }), failedFirst), ['action.upgrade', 'action.uninstall']],
    ['failed upgrade that was taken back in the repository', details(installed(), failedFirst), ['action.reload', 'action.uninstall']],
    ['failed on another node', details(installed(), event('INSTALL_EXTENSION', 'FAILED', [node('0', 'SUCCESS'), node('1', 'FAILED')])), ['action.reload', 'action.uninstall']],
    ['failed reload with an update', details(update(), event('REINSTALL_EXTENSION', 'FAILED', [node('0', 'FAILED')])), ['action.reload', 'action.upgrade', 'action.uninstall']],
    ['failed uninstallation', details(update(), event('UNINSTALL_EXTENSION', 'FAILED', [node('0', 'FAILED')])), ['action.uninstall', 'action.upgrade', 'action.reload']],
    ['failed at the start of a node', details(update(), event('INSTALL_EXTENSION', 'FAILED', [node('0', 'FAILED')], { startup: true })), ['action.reload', 'action.upgrade', 'action.uninstall']],
  ])('%s', (_, shown, expected) => {
    expect(keys(shown)).toEqual(expected);
  });

  it('follows the chosen release of a system repository', () => {
    const shown = details(installed({ ...system, revision: { installed: 'v2', available: 'v2' } }));
    expect(actionsOf(shown, false, releases, 'v3').map(({ key, params }) => [key, params['version']])).toEqual([['action.upgrade', 'v3'], ['action.reload', 'v3']]);
    expect(keys(shown, releases, 'v2')).toEqual(['action.reload']);
    expect(keys(shown, releases, 'v1')).toEqual(['action.downgrade', 'action.reload']);
    expect(keys(details(notInstalled(system)), releases, 'v3')).toEqual(['action.install']);
  });

  it('turns off only what needs the missing requirement', () => {
    expect(actionsOf(details(notInstalled(), null, [missing]), false).map(({ blocked }) => blocked)).toEqual([true]);
    expect(actionsOf(details(update(), null, [missing]), false).map(({ blocked }) => blocked)).toEqual([true, false, false]);
    expect(actionsOf(details(notInstalled(), null, [{ ...missing, state: 'DONE' }]), false)[0].blocked).toBe(false);
  });

  it('does not judge a release that was not fetched yet', () => {
    const shown = details(notInstalled({ ...system, revision: { available: 'v2' } }), null, [missing]);
    expect(actionsOf(shown, false, releases, 'v2')[0].blocked).toBe(true);
    expect(actionsOf(shown, false, releases, 'v3')[0].blocked).toBe(false);
  });

  it('offers nothing to a user who may only look, except to follow', () => {
    expect(actionsOf(details(update()), true)).toEqual([]);
    expect(actionsOf(details(update(), event('INSTALL_EXTENSION', 'RUNNING', [])), true).map(({ action }) => action)).toEqual(['follow']);
  });
});

describe('releaseChange', () => {
  it.each([
    ['v3', 'v2', 'upgrade'], ['v1', 'v2', 'downgrade'], ['v2', 'v2', null], ['v9', 'v2', null], ['v3', 'v0', 'upgrade'],
  ])('%s after %s', (release, now, expected) => {
    expect(releaseChange(installed({ installationNeeded: true, revision: { installed: now } }), releases, release)).toBe(expected);
  });
});

describe('failureOf', () => {
  const texts = (shown: ExtensionDetails) => {
    const failure = failureOf(shown)!;
    return { title: failure.title.key, effects: failure.effects.map(({ key }) => key), ways: failure.ways.map(({ key }) => key), fetch: failure.fetch, reload: failure.reload };
  };

  it('is nothing without a failure', () => {
    expect(failureOf(details(installed()))).toBeNull();
    expect(failureOf(details(installed(), event('INSTALL_EXTENSION', 'SUCCESS', [])))).toBeNull();
  });

  it('explains an upgrade that stopped on the first node', () => {
    expect(texts(details(update(), failedFirst))).toEqual({
      title: 'failure.upgrade', effects: ['failure.stopped.one', 'failure.stillInstalled', 'failure.stays'], ways: ['failure.way.correct', 'failure.way.reloadOld'], fetch: true, reload: true,
    });
  });

  it('only says that types are taken back if they were changed', () => {
    expect(texts(details(notInstalled(), { ...failedFirst, typesTakenBack: true }))).toEqual({
      title: 'failure.install', effects: ['failure.stopped.one', 'failure.takenBack', 'failure.restStays'], ways: ['failure.way.correct'], fetch: true, reload: false,
    });
  });

  it('says that nothing was changed if a check has refused it', () => {
    const refused = event('INSTALL_EXTENSION', 'FAILED', [node('0', 'FAILED', { task: 'VALIDATION' })]);
    expect(texts(details(notInstalled(), refused)).effects).toEqual(['failure.nothingChanged']);
  });

  it('counts the nodes of the cluster if another one than the first has failed', () => {
    const elsewhere = event('INSTALL_EXTENSION', 'FAILED', [node('0', 'SUCCESS'), node('1', 'FAILED'), node('2', 'FAILED', { left: true })]);
    const failure = failureOf(details(installed(), elsewhere))!;
    expect(failure.title).toEqual({ key: 'failure.elsewhere', params: { failed: 1, nodes: 2 } });
    expect(failure.nodes.map(({ id }) => id)).toEqual(['1']);
  });

  it('names a node that has left if nothing else explains the failure', () => {
    const left = event('REINSTALL_EXTENSION', 'FAILED', [node('0', 'SUCCESS'), node('2', 'FAILED', { left: true })]);
    expect(failureOf(details(installed(), left))!.nodes.map(({ id }) => id)).toEqual(['2']);
  });

  it.each([
    ['REINSTALL_EXTENSION', false, 'failure.reload'], ['UNINSTALL_EXTENSION', false, 'failure.uninstall'], ['INSTALL_EXTENSION', true, 'failure.startup'],
  ])('%s, startup %s', (type, startup, title) => {
    const failure = failureOf(details(installed(), event(type, 'FAILED', [node('0', 'FAILED')], { startup })))!;
    expect(failure.title.key).toBe(title);
    expect(failure.fetch).toBe(false);
    expect(failure.reload).toBe(true);
  });
});

describe('webAddress', () => {
  it.each([['https://docs.example.com/a', 'https://docs.example.com/a'], [' HTTP://example.com ', 'HTTP://example.com']])('allows %s', (address, expected) => {
    expect(webAddress(address)).toBe(expected);
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', '//example.com', 'docs/index.md', 'java\nscript:alert(1)//https://x', 'https://', '', null, undefined, 5])('refuses %s', (address) => {
    expect(webAddress(address)).toBeNull();
  });
});
