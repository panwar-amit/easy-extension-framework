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

import type { Extension, ExtensionDetails, ExtensionNode, LastEvent, Requirement } from '../models';
import { statusOf } from './extension-status.util';

export type PageAction = 'install' | 'installAgain' | 'upgrade' | 'downgrade' | 'reload' | 'uninstall' | 'follow';

export interface OfferedAction {
  action: PageAction;
  /** The text of its button */
  key: string;
  params: Record<string, string>;
  /** Something that it requires is missing, so it is shown, but off */
  blocked: boolean;
}

/** A text with its values */
export interface Text {
  key: string;
  params?: Record<string, string | number>;
}

export interface Failure {
  title: Text;
  nodes: ExtensionNode[];
  /** What the other nodes and the steps before have done */
  effects: Text[];
  /** What the user can do, the best way first */
  ways: Text[];
  /** The repository can be fetched here after a correction */
  fetch: boolean;
  /** The installed version can be loaded again */
  reload: boolean;
}

const INSTALL = 'INSTALL_EXTENSION';
const UNINSTALL = 'UNINSTALL_EXTENSION';
const DONE = ['SUCCESS', 'WARNING'];

export const missingOf = (details: ExtensionDetails): Requirement[] => details.requirements.filter(({ state }) => state !== 'DONE');

/** The first node has installed it, because the others only get the event then */
const installedSomewhere = ({ nodes }: LastEvent): boolean => nodes.some(({ status }) => DONE.includes(status));

/** The installation has stopped on the first node, so the version before is still the installed one */
const stoppedAtFirst = (event: LastEvent | null | undefined): boolean => event?.status === 'FAILED' && event.type === INSTALL && !event.startup && !installedSomewhere(event);

/** What the chosen release of a system repository is for the installed extension. The first release is the newest one */
export function releaseChange(extension: Extension, releases: string[], release: string): 'upgrade' | 'downgrade' | null {
  const installed = extension.revision?.installed;
  const chosen = releases.indexOf(release);
  if (!extension.installed || !installed || chosen < 0 || release === installed) return null;
  const current = releases.indexOf(installed);
  // Installed from a release that is not known any more: only a new installation brings the available code
  if (current < 0) return extension.installationNeeded ? 'upgrade' : null;
  return chosen < current ? 'upgrade' : 'downgrade';
}

/**
 * What can be done with the extension now. The first one is the main action.
 * @param releases those of a system repository
 * @param release the chosen one of them
 */
export function actionsOf(details: ExtensionDetails, readOnly: boolean, releases: string[] = [], release = ''): OfferedAction[] {
  const { extension, lastEvent } = details;
  if (statusOf(extension) === 'running') return [{ action: 'follow', key: 'step.follow', params: {}, blocked: false }];
  if (readOnly) return [];
  // The requirements of another release are only known after it was fetched
  const blocked = missingOf(details).length > 0 && (!release || release === extension.revision?.available);
  const dots = extension.configurationSchema ? 'ask.' : '';
  const version = (extension.system && (release || extension.revision?.available)) || extension.version?.available || '';
  const offer = (action: PageAction, key: string = action): OfferedAction => ({ action, key: `action.${key}`, params: { version }, blocked: false });
  const again = stoppedAtFirst(lastEvent) && lastEvent?.version === extension.version?.available;

  if (!extension.installed) return extension.orphaned ? [] : [{ ...offer('install', `${dots}${again ? 'tryInstall' : 'install'}`), blocked }];

  const actions: OfferedAction[] = [];
  const change = extension.system ? releaseChange(extension, releases, release) : extension.updateAvailable && !extension.orphaned ? 'upgrade' : null;
  if (change === 'downgrade') actions.push({ ...offer('downgrade'), blocked });
  else if (change === 'upgrade') actions.push({ ...offer('upgrade', `${dots}${again ? 'tryUpgrade' : 'upgrade'}`), blocked });
  // Its files can be changed without a new version
  else if (extension.localRepo && !extension.orphaned) actions.push({ ...offer('installAgain', `${dots}installAgain`), blocked });
  // After a failed upgrade this is one of the ways out, which the page explains
  if (!stoppedAtFirst(lastEvent) || !actions.length) actions.push(offer('reload'));
  if (!extension.systemLocked) actions.push(offer('uninstall'));

  if (statusOf(extension) === 'failed' && lastEvent && !stoppedAtFirst(lastEvent)) {
    const first = lastEvent.type === UNINSTALL && !extension.systemLocked ? 'uninstall' : 'reload';
    actions.sort((a, b) => Number(b.action === first) - Number(a.action === first));
  }
  return actions;
}

/** What has failed, where, what that means, and what to do. Nothing if the last event has not failed */
export function failureOf({ extension, lastEvent: event }: ExtensionDetails): Failure | null {
  if (event?.status !== 'FAILED') return null;
  const failed = event.nodes.filter(({ status }) => status === 'FAILED');
  const present = failed.filter(({ left }) => !left);
  // A node that has left the cluster is only named if no other one explains the failure
  const nodes = present.length ? present : failed;
  const installed = extension.version?.installed ?? '';
  const version = event.version ?? '';
  const ways = (...keys: string[]): Text[] => keys.map((key) => ({ key: `failure.way.${key}`, params: { version: installed } }));
  const base = { nodes, fetch: false, reload: !!extension.installed };

  if (event.startup) return { ...base, title: { key: 'failure.startup' }, effects: [], ways: ways('reloadAfterCorrection') };
  if (event.type === INSTALL && installedSomewhere(event)) {
    return {
      ...base,
      title: { key: 'failure.elsewhere', params: { failed: nodes.length, nodes: event.nodes.filter(({ left }) => !left).length } },
      effects: [],
      ways: ways('reloadEverywhere'),
    };
  }
  if (event.type !== INSTALL) {
    const uninstall = event.type === UNINSTALL;
    return { ...base, title: { key: uninstall ? 'failure.uninstall' : 'failure.reload' }, effects: refused(nodes), ways: ways(uninstall ? 'uninstallAgain' : 'reloadAfterCorrection') };
  }

  const idle = event.nodes.filter(({ status }) => status === 'NOT_STARTED').length;
  const effects: Text[] = [];
  if (nodes.length && idle) effects.push({ key: idle === 1 ? 'failure.stopped.one' : 'failure.stopped', params: { node: nodes[0].name, count: idle } });
  if (extension.installed) effects.push({ key: 'failure.stillInstalled', params: { version: installed } });
  const nothing = refused(nodes);
  effects.push(...nothing);
  if (!nothing.length && nodes.length) effects.push(...(event.typesTakenBack ? [{ key: 'failure.takenBack' }] : []), { key: event.typesTakenBack ? 'failure.restStays' : 'failure.stays' });
  return {
    ...base,
    fetch: !extension.system,
    title: { key: extension.installed ? 'failure.upgrade' : 'failure.install', params: { version } },
    effects,
    ways: [...ways(extension.system ? 'otherRelease' : 'correct'), ...(extension.installed ? ways('reloadOld') : [])],
  };
}

/** A check has refused it before the first step */
const refused = (nodes: ExtensionNode[]): Text[] => (nodes.length && nodes.every(({ task, step }) => task && !step) ? [{ key: 'failure.nothingChanged' }] : []);

/** The address of the documentation comes from the extension, so it could also be a script */
export function webAddress(address: unknown): string | null {
  if (typeof address !== 'string') return null;
  const trimmed = address.trim();
  return /^https?:\/\//i.test(trimmed) && URL.canParse(trimmed) ? trimmed : null;
}
