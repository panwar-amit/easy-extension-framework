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

import { createMockExtension } from '../../test-utils';
import { Extension } from '../models';
import { FILTERS, matchesFilter, nextStepOf, readSort, sortExtensions, statusKey, statusOf, versionsOf } from './extension-status.util';

const extension = (more: Partial<Extension>) => createMockExtension({ installed: false, orphaned: false, updateAvailable: false, lastEventStatus: undefined, configurationSchema: null, system: false, ...more });

describe('extension status', () => {
  const combinations = (['FAILED', 'RUNNING', 'WARNING', 'SUCCESS', undefined] as const).flatMap((lastEventStatus) =>
    [true, false].flatMap((installed) => [true, false].flatMap((updateAvailable) => [true, false].map((orphaned) => ({ lastEventStatus, installed, updateAvailable, orphaned }))))
  );

  it.each(combinations)('is the first one that is true for $lastEventStatus, installed $installed, update $updateAvailable, gone $orphaned', (state) => {
    const { lastEventStatus, installed, updateAvailable, orphaned } = state;
    const expected = [
      ['failed', lastEventStatus === 'FAILED'],
      ['running', lastEventStatus === 'RUNNING'],
      ['update', installed && updateAvailable && !orphaned],
      ['warning', installed && lastEventStatus === 'WARNING'],
      ['gone', orphaned],
      ['notInstalled', !installed],
      ['upToDate', true],
    ].find(([, applies]) => applies)?.[0];
    expect(statusOf(extension(state))).toBe(expected);
  });

  it.each([
    [{ lastEventType: 'INSTALL_EXTENSION' }, 'status.running.install'],
    [{ lastEventType: 'INSTALL_EXTENSION', installed: true }, 'status.running.upgrade'],
    [{ lastEventType: 'REINSTALL_EXTENSION', installed: true }, 'status.running.reload'],
    [{ lastEventType: 'REINSTALL_EXTENSION', installed: true, lastEventStartup: true }, 'status.running.startup'],
    [{ lastEventType: 'UNINSTALL_EXTENSION', installed: true }, 'status.running.uninstall'],
    [{}, 'status.running'],
  ])('names what is running for %o', (more, key) => expect(statusKey(extension({ lastEventStatus: 'RUNNING', ...more }))).toBe(key));

  it.each([
    [{ lastEventStatus: 'FAILED' }, 'seeFailure', 'seeFailure'],
    [{ lastEventStatus: 'RUNNING' }, 'follow', 'follow'],
    [{ installed: true, updateAvailable: true }, 'upgrade', null],
    [{ installed: true, updateAvailable: true, configurationSchema: {} }, 'askUpgrade', null],
    [{ installed: true, updateAvailable: true, system: true }, 'askUpgrade', null],
    [{ installed: true, lastEventStatus: 'WARNING' }, 'seeWarning', 'seeWarning'],
    [{ installed: true, orphaned: true }, null, null],
    [{ orphaned: true }, null, null],
    [{}, 'install', null],
    [{ configurationSchema: {} }, 'askInstall', null],
    [{ missingRequirements: ['x'] }, 'seeRequirements', 'seeRequirements'],
    [{ missingRequirements: [] }, 'install', null],
    [{ installed: true }, null, null],
  ] as [Partial<Extension>, string | null, string | null][])('offers the next step for %o', (more, step, readOnly) => {
    expect(nextStepOf(extension(more), false)).toBe(step);
    expect(nextStepOf(extension(more), true)).toBe(readOnly);
  });

  it('counts for the filters', () => {
    const all = [
      extension({ installed: true, updateAvailable: true, lastEventStatus: 'FAILED' }),
      extension({ installed: true, updateAvailable: true }),
      extension({ installed: true, lastEventStatus: 'WARNING' }),
      extension({ installed: true, orphaned: true }),
      extension({}),
    ];
    expect(FILTERS.map((filter) => all.filter((one) => matchesFilter(one, filter)).length)).toEqual([5, 3, 2, 4, 1]);
  });

  it.each([
    [{ installed: true }, '1.0.0', '1.1.0'],
    [{}, '', '1.1.0'],
    [{ installed: true, orphaned: true }, '1.0.0', ''],
    [{ installed: true, system: true }, 'v1', 'v2'],
  ])('shows the versions of %o', (more, installed, available) => {
    const shown = versionsOf(extension({ version: { installed: '1.0.0', available: '1.1.0' }, revision: { installed: 'v1', available: 'v2' }, ...more }));
    expect(shown).toEqual({ installed, available });
  });

  it('tells two states of the same version apart by their commits', () => {
    const same = { installed: true, version: { installed: '1.0.0', available: '1.0.0' }, revision: { installed: 'aaaaaaaaaa', available: 'bbbbbbbbbb' } };
    expect(versionsOf(extension({ ...same, updateAvailable: true }))).toEqual({ installed: '1.0.0 (aaaaaaa)', available: '1.0.0 (bbbbbbb)' });
    expect(versionsOf(extension(same))).toEqual({ installed: '1.0.0', available: '1.0.0' });
  });

  describe('sort', () => {
    const all = [
      extension({ name: 'Beta', repoCode: 'b' }),
      extension({ name: 'Alpha', repoCode: 'a', installed: true }),
      extension({ name: 'Gamma', repoCode: 'b', lastEventStatus: 'FAILED' }),
      extension({ name: 'Delta', repoCode: 'a', installed: true, updateAvailable: true }),
      extension({ name: 'Eta', repoCode: 'b', installed: true, orphaned: true }),
    ];
    it.each([
      ['', 'Gamma Eta Delta Alpha Beta'],
      ['<b>', 'Gamma Eta Delta Alpha Beta'],
      ['-status', 'Beta Alpha Delta Eta Gamma'],
      ['name', 'Alpha Beta Delta Eta Gamma'],
      ['-name', 'Gamma Eta Delta Beta Alpha'],
      ['repository', 'Beta Eta Gamma Alpha Delta'],
    ])('by "%s"', (sort, names) => {
      expect(sortExtensions(all, sort, { a: 'Zoo', b: 'Ark' }).map(({ name }) => name).join(' ')).toBe(names);
      expect(all[0].name).toBe('Beta');
    });
    it('reads the address', () => {
      expect(readSort('-name')).toEqual({ column: 'name', descending: true });
      expect(readSort('--name')).toEqual({ column: 'status', descending: false });
    });
  });
});
