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

import { EventEmitter, Injectable, inject } from '@angular/core';
import { Extension } from '../models';
import { EasyEventService } from './event';
import { EasyExtensionService } from './extension';
import { EasyInstallerService, InstallerEventType } from './installer';
import { ExtensionActionService } from './extension-action.service';
import { RunningEventsService } from './running-events.service';
import { ExtensionStoreService } from '../stores';
import { createLogger, getCSRFHeaders, getContextPath, handleApiError, notifyResponse } from '../utils';

const UPDATE_POLL_INTERVAL_MS = 1_000;
/** For two minutes, in which a server can start again */
const MAX_FAILURES = 120;
const logger = createLogger('ExtensionProcess');

/** An action that a details dialog asks for */
export interface ExtensionAction {
  extensionId: string;
  eventType: string;
  configuration?: any;
  release?: string;
}

/** Starts the actions of the details, for each page that shows them */
@Injectable({ providedIn: 'root' })
export class ExtensionProcessService {
  private readonly easyInstallerService = inject(EasyInstallerService);
  private readonly easyEventService = inject(EasyEventService);
  private readonly extensionService = inject(EasyExtensionService);
  private readonly extensionActions = inject(ExtensionActionService);
  private readonly extensionStore = inject(ExtensionStoreService);
  private readonly running = inject(RunningEventsService);

  /** Reads the extensions of the repository again. If that fails, those that are shown stay */
  async refresh(repoCode: string): Promise<void> {
    try {
      const extensions = await this.extensionService.getExtensionsForRepository(repoCode, getContextPath(), getCSRFHeaders()) as Extension[];
      this.extensionStore.setExtensions(extensions, repoCode);
    } catch (error: any) {
      handleApiError(error, `Extensions ${repoCode}`, 'Failed to retrieve extensions', `refresh:${repoCode}`);
    }
  }

  /**
   * Sends the action, tells the user the answer and reads the extensions again.
   * @param refresh reads the extensions of the repository again
   */
  async perform(repoCode: string, action: ExtensionAction, refresh: () => Promise<void>): Promise<void> {
    const messageKey = `${repoCode}:${action.extensionId}`;
    try {
      notifyResponse(await this.send(repoCode, action, refresh), messageKey);
      logger.debug(`Started ${action.eventType} for '${messageKey}'`);
    } catch (error: any) {
      handleApiError(error, `RepoExt ${repoCode}`, 'Failed to perform action', messageKey);
    } finally {
      await refresh();
      this.running.askAgain();
    }
  }

  private async send(repoCode: string, { extensionId, eventType, configuration, release }: ExtensionAction, refresh: () => Promise<void>): Promise<any> {
    switch (eventType) {
      case InstallerEventType.UPDATE_REPOSITORY:
        return this.changeRelease(repoCode, extensionId, release!, refresh);
      case InstallerEventType.INSTALL_EXTENSION:
        return this.easyInstallerService.installExtension(repoCode, extensionId, configuration, getContextPath(), getCSRFHeaders());
      case InstallerEventType.RELOAD_EXTENSION:
        return this.easyInstallerService.reinstallExtension(repoCode, extensionId, getContextPath(), getCSRFHeaders());
      case InstallerEventType.UNINSTALL_EXTENSION:
        return this.easyInstallerService.uninstallExtension(repoCode, extensionId, getContextPath(), getCSRFHeaders());
      default:
        return Promise.reject({ message: 'Unknown event type' });
    }
  }

  /** Updates the repository to the release and installs the extension from it. A reload would keep the code that is installed. */
  private async changeRelease(repoCode: string, extensionId: string, release: string, refresh: () => Promise<void>): Promise<any> {
    const update: any = await this.easyInstallerService.updateRepositoryToRelease(repoCode, release, getContextPath(), getCSRFHeaders());
    if (await this.waitForEvent(update.eventId) !== 'SUCCESS') {
      throw new Error(`The repository could not be updated, so the extension was not changed. EventId: ${update.eventId}`);
    }
    await refresh();
    const extension = this.extensionStore.extensions.find((ext) => ext.repoCode === repoCode && ext.id === extensionId);
    if (extension?.configurationSchema) {
      // The release can have new settings, so the wizard asks for them and starts the installation
      this.extensionActions.install(extension, repoCode, new EventEmitter<CustomEvent>());
      return update;
    }
    return this.easyInstallerService.installExtension(repoCode, extensionId, undefined, getContextPath(), getCSRFHeaders());
  }

  /** The other nodes of a cluster update later than the one that answers. Until then the server refuses an installation. */
  async waitForEvent(eventId: string): Promise<string> {
    let status = 'RUNNING';
    let failures = 0;
    while (status === 'RUNNING') {
      try {
        status = (await this.easyEventService.getEvent(eventId, getContextPath(), getCSRFHeaders()) as any).status;
        failures = 0;
      } catch (error: any) {
        if (++failures >= MAX_FAILURES) throw error;
        // The server can be busy, the next try shows the state
        logger.debug(`Failed to read event '${eventId}'`, error);
      }
      if (status === 'RUNNING') {
        await new Promise((resolve) => setTimeout(resolve, UPDATE_POLL_INTERVAL_MS));
      }
    }
    return status;
  }
}
