/*
 * [y] hybris Platform
 *
 * Copyright (c) 2026 SAP SE or an SAP affiliate company. All rights reserved.
 *
 * This software is the confidential and proprietary information of SAP
 * ("Confidential Information"). You shall not disclose such Confidential
 * Information and shall use it only in accordance with the terms of the
 * license agreement you entered into with SAP.
 */
import type { EventStatus } from '../ui';

export interface Extension {
  code: string;
  id: string;
  name: string;
  description?: string;
  version?: { available?: string; installed?: string };
  revision?: { available?: string; installed?: string };
  lastEventStatus?: EventStatus;
  lastEventId?: string;
  lastEventType?: string;
  /** The last event has loaded the extension while a node was starting */
  lastEventStartup?: boolean;
  progressPercentage?: string;
  thumbnail?: string;
  installed?: boolean;
  /** Not installed, or another version or commit is available */
  installationNeeded?: boolean;
  /** Installed, and its content in the repository is another one */
  updateAvailable?: boolean;
  /** Why it can't be installed yet */
  missingRequirements?: string[] | null;
  /** No longer in the repository */
  orphaned?: boolean;
  localRepo?: boolean;
  system?: boolean;
  systemLocked?: boolean;
  repoCode?: string;
  configurationSchema?: Record<string, unknown> | null;
  /** The settings of the last installation, without secret ones */
  installConfiguration?: Record<string, unknown> | null;
  /** The secret settings that have a stored value. One in another setting has the name outer.inner */
  hiddenSettings?: string[] | null;
  tags?: string[];
  authors?: string[];
  [key: string]: unknown;
}

/** An event that is running in the cluster */
export interface RunningEvent {
  eventId: string;
  type: string;
  repository: string;
  /** Nothing for an event of the repository */
  extension?: string | null;
  /** A node is starting and loads the extension */
  startup?: boolean;
  user?: string | null;
  secondsSinceStart: number;
  progress: number;
  nodes: number;
  nodesDone: number;
}

export interface RunningEvents {
  /** The event that was started last, running or not */
  latestEventId?: string | null;
  events?: RunningEvent[];
}

/** What a reload or an uninstallation of one extension would do */
export interface ExtensionOperationPlan {
  /** For a reload those that are reloaded too, for an uninstallation those that prevent it */
  dependents: { id: string; name?: string; installedVersion?: string }[];
  /** All reasons why the action is not possible */
  problems: string[];
  nodes: number;
  /** The group of the node that starts, only in a cluster */
  masterNodeGroup?: string | null;
  /** Nothing if the server does not know them */
  uninstallScripts?: string[] | null;
}
