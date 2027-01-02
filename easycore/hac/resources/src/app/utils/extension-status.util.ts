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

import type { Extension } from '../models';

/** What is shown about an extension. The first one that is true counts */
export const EXTENSION_STATUSES = ['failed', 'running', 'update', 'warning', 'gone', 'notInstalled', 'upToDate'] as const;
export type ExtensionStatus = (typeof EXTENSION_STATUSES)[number];

/** In a list, those that need attention come first */
const SORTED: ExtensionStatus[] = ['failed', 'running', 'warning', 'gone', 'update', 'upToDate', 'notInstalled'];

export const FILTERS = ['all', 'attention', 'updates', 'installed', 'notInstalled'] as const;
export type ExtensionFilter = (typeof FILTERS)[number];

/** What the user can do next. "ask" means that another page asks something before it starts */
export type NextStep = 'seeFailure' | 'follow' | 'upgrade' | 'askUpgrade' | 'seeWarning' | 'install' | 'askInstall' | 'seeRequirements' | null;

export function statusOf(extension: Extension): ExtensionStatus {
  if (extension.lastEventStatus === 'FAILED') return 'failed';
  if (extension.lastEventStatus === 'RUNNING') return 'running';
  if (extension.installed && extension.updateAvailable && !extension.orphaned) return 'update';
  if (extension.installed && extension.lastEventStatus === 'WARNING') return 'warning';
  if (extension.orphaned) return 'gone';
  return extension.installed ? 'upToDate' : 'notInstalled';
}

/** The text for a status. A running one names the action */
export function statusKey(extension: Extension): string {
  const status = statusOf(extension);
  if (status !== 'running') return `status.${status}`;
  if (extension.lastEventStartup) return 'status.running.startup';
  if (extension.lastEventType === 'INSTALL_EXTENSION') return extension.installed ? 'status.running.upgrade' : 'status.running.install';
  if (extension.lastEventType === 'UNINSTALL_EXTENSION') return 'status.running.uninstall';
  return extension.lastEventType === 'REINSTALL_EXTENSION' ? 'status.running.reload' : 'status.running';
}

export function nextStepOf(extension: Extension, readOnly: boolean): NextStep {
  // The details of an extension of a system repository offer its releases
  const asks = !!extension.configurationSchema || !!extension.system;
  switch (statusOf(extension)) {
    case 'failed':
      return 'seeFailure';
    case 'running':
      return 'follow';
    case 'warning':
      return 'seeWarning';
    case 'update':
      if (readOnly) return null;
      return asks ? 'askUpgrade' : 'upgrade';
    case 'notInstalled':
      if (extension.missingRequirements?.length) return 'seeRequirements';
      if (readOnly) return null;
      return asks ? 'askInstall' : 'install';
    default:
      return null;
  }
}

export function matchesFilter(extension: Extension, filter: ExtensionFilter): boolean {
  switch (filter) {
    case 'attention':
      return ['failed', 'warning', 'gone'].includes(statusOf(extension));
    case 'updates':
      // Also one whose last upgrade has failed
      return !!extension.installed && !!extension.updateAvailable && !extension.orphaned;
    case 'installed':
      return !!extension.installed;
    case 'notInstalled':
      return !extension.installed;
    default:
      return true;
  }
}

/** The installed and the available version. If only their content differs, the commits tell them apart */
export function versionsOf(extension: Extension): { installed: string; available: string } {
  const { version, revision } = extension;
  const label = (kind: 'installed' | 'available') => (extension.system && revision?.[kind]) || version?.[kind] || '';
  let installed = extension.installed ? label('installed') : '';
  let available = extension.orphaned ? '' : label('available');
  if (installed && installed === available && extension.updateAvailable && revision?.installed !== revision?.available) {
    installed += ` (${(revision?.installed ?? '').slice(0, 7)})`;
    available += ` (${(revision?.available ?? '').slice(0, 7)})`;
  }
  return { installed, available };
}

export const SORT_COLUMNS = ['name', 'status', 'repository'] as const;
export type SortColumn = (typeof SORT_COLUMNS)[number];

/** The sort order of the address: a column, with "-" before it for descending. Anything else is the usual order */
export function readSort(sort: string): { column: SortColumn; descending: boolean } {
  const descending = sort.startsWith('-');
  const column = SORT_COLUMNS.find((name) => name === (descending ? sort.slice(1) : sort));
  return column ? { column, descending } : { column: 'status', descending: false };
}

export function sortExtensions(extensions: Extension[], sort: string, repositoryNames: Record<string, string>): Extension[] {
  const { column, descending } = readSort(sort);
  const byName = (a: Extension, b: Extension) => a.name.localeCompare(b.name);
  const compare = {
    name: byName,
    status: (a: Extension, b: Extension) => SORTED.indexOf(statusOf(a)) - SORTED.indexOf(statusOf(b)),
    repository: (a: Extension, b: Extension) => nameOf(a).localeCompare(nameOf(b)),
  }[column];
  const nameOf = ({ repoCode = '' }: Extension) => repositoryNames[repoCode] ?? repoCode;
  return [...extensions].sort((a, b) => (descending ? -1 : 1) * compare(a, b) || byName(a, b));
}
