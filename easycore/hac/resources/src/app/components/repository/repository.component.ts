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
import {
  Component,
  Input,
  Output,
  EventEmitter,
  OnInit,
  OnDestroy,
  ChangeDetectorRef,
  ViewEncapsulation,
  CUSTOM_ELEMENTS_SCHEMA,
  inject,
} from '@angular/core';
import { combineLatest, Subscription } from 'rxjs';
import { ExtensionStoreService } from '../../stores';
import { Extension } from '../../models';
import { EasyEventService, EasyExtensionService, EasyInstallerService, ExtensionProcessService, ExtensionAction, InstallerEventType, ListState, PageAddressService, RunningEventsService } from '../../services';
import { CONNECTION_MESSAGE, clearMessages, createLogger, getCSRFHeaders, getContextPath, getErrorMessage, handleApiError, isConnectionError, notifyConnectionLost, notifyResponse } from '../../utils';
import { AppEvent } from '../../constants';
import { ExtensionListComponent } from '../extension-list/extension-list.component';
import { ExtensionDetailsComponent } from '../extension-details/extension-details.component';
import { RepositoryOperation, RepositoryOperationDialogComponent } from '../repository-operation-dialog/repository-operation-dialog.component';
import { VALUE_STATE_BY_STATUS } from '../../ui';
import { TimePipe, TranslatePipe } from '../../i18n';

const OPERATION_POLL_INTERVAL_MS = 3_000;
const MAX_POLL_INTERVAL_MS = 30_000;

/**
 * Per-repository extension list component. Registered as the <repo-ext> custom element.
 */
@Component({
  selector: 'app-repository',
  standalone: true,
  imports: [ExtensionListComponent, RepositoryOperationDialogComponent, ExtensionDetailsComponent, TimePipe, TranslatePipe],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  encapsulation: ViewEncapsulation.None,
  templateUrl: './repository.component.html',
  styleUrl: './repository.component.scss',
})
export class RepositoryComponent implements OnInit, OnDestroy {
  @Input() repoCode = '';
  @Input() repoValidated = true;
  @Input() repoUpdateBusy = false;
  @Input() repoSystem = false;
  @Input() repoBulkOperations = false;
  /** Its extensions could not be read */
  @Input() repoUnreadable = false;
  /** The event that processes all extensions now. Somebody else can have started it */
  @Input() set repoRunningEventId(eventId: string) {
    if (eventId && !this.operationRunning) this.followOperation(eventId);
  }
  @Input() repoName = '';
  /** The user may look, but not change anything */
  @Input() repoReadOnly = false;
  /** Empty if the repository was never updated from its source */
  @Input() repoLastUpdateStatus = '';
  @Input() repoLastUpdateEventId = '';
  @Input() repoLastUpdateTime: string | number | null = null;

  /** What the address says about the list of this repository */
  @Input() state: ListState = { search: '', filter: '', sort: '' };
  /** The repositories in which an action is running */
  @Input() busyRepositories: ReadonlySet<string> = new Set();

  @Output() readonly update = new EventEmitter<void>();
  busy = false;
  /** The extension whose details the address opens */
  chosen: Extension | null = null;
  extensions: Extension[] = [];

  /** The last action for all extensions, while and after it is running */
  operationEvent: any = null;
  operationRunning = false;

  /** False until the repository is updated for the first time */
  extensionsKnown = false;
  loading = false;
  /** Why the extensions could not be read the last time */
  loadError = '';
  loadedAt: Date | null = null;
  /** The actions for all extensions that would do something */
  availableOperations: Record<string, boolean> = {};

  readonly valueStateByStatus = VALUE_STATE_BY_STATUS;
  readonly operations = [
    { eventType: InstallerEventType.INSTALL_REPOSITORY, icon: 'download', design: 'Default' },
    { eventType: InstallerEventType.RELOAD_REPOSITORY, icon: 'synchronize', design: 'Default' },
    { eventType: InstallerEventType.UNINSTALL_REPOSITORY, icon: 'delete', design: 'Negative' },
  ];

  private readonly easyExtensionService = inject(EasyExtensionService);
  private readonly easyInstallerService = inject(EasyInstallerService);
  private readonly easyEventService = inject(EasyEventService);
  protected readonly address = inject(PageAddressService);
  private readonly process = inject(ExtensionProcessService);
  private readonly extensionStore = inject(ExtensionStoreService);
  private readonly running = inject(RunningEventsService);
  private readonly cdr = inject(ChangeDetectorRef);
  private logger = createLogger('Repository');
  private readonly subscriptions = new Subscription();
  private operationFailures = 0;
  private operationTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private starting = false;
  private readonly refreshHandler = this.handleRefreshExtension.bind(this);

  ngOnInit(): void {
    this.logger = createLogger(`Repository ${this.repoCode}`);
    this.logger.debug(`Initialising for repo: ${this.repoCode}`);

    // Disable all action buttons globally when any event is running
    this.subscriptions.add(
      this.extensionStore.globalEventRunning$.subscribe(running => {
        this.busy = running;
        this.cdr.markForCheck();
      })
    );

    this.subscriptions.add(
      this.extensionStore.extensions$.subscribe(extensions => {
        this.extensions = extensions.filter((ext) => ext.repoCode === this.repoCode);
        this.updateOperations(this.extensions);
        this.cdr.markForCheck();
      })
    );

    this.subscriptions.add(
      combineLatest([this.extensionStore.extensions$, this.address.state$]).subscribe(([extensions, { extension }]) => {
        this.chosen = extension?.repository === this.repoCode
          ? extensions.find(({ id, repoCode }) => id === extension.id && repoCode === this.repoCode) ?? null
          : null;
        this.cdr.markForCheck();
      })
    );

    document.addEventListener(AppEvent.EXTENSION_REFRESH, this.refreshHandler);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.operationTimer);
    this.subscriptions.unsubscribe();
    document.removeEventListener(AppEvent.EXTENSION_REFRESH, this.refreshHandler);
  }

  changeList(changes: Partial<ListState>): void {
    // The first tab is also open without a repository in the address
    this.address.change(this.address.current.repository === this.repoCode ? changes : { repository: this.repoCode, ...changes });
  }

  async getExtensions(): Promise<void> {
    this.logger.debug(`Retrieving all extensions from repository '${this.repoCode}' ...`);
    this.loading = true;
    try {
      const exts = await this.easyExtensionService.getExtensionsForRepository(
        this.repoCode,
        getContextPath(),
        getCSRFHeaders()
      );
      this.extensionStore.setExtensions(exts, this.repoCode);
      this.loadedAt = new Date();
      this.loadError = '';
      this.logger.debug(`Retrieved extensions from repository '${this.repoCode}'.`);
    } catch (error: any) {
      // The list that is shown stays, and says from when it is
      this.logger.error('Failed to retrieve extensions', error);
      this.loadError = getErrorMessage(error, 'Failed to retrieve extensions');
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async performAction(action: ExtensionAction): Promise<void> {
    // A second click must not start the action again
    if (this.starting) return;
    this.starting = true;
    this.busy = true;
    this.cdr.detectChanges();

    await this.process.perform(this.repoCode, action, () => this.getExtensions());
    this.starting = false;
    this.busy = this.extensionStore.isAnyEventRunning;
    this.cdr.detectChanges();
  }

  /** Installs, reloads or uninstalls all extensions of the repository. An installation can leave some out. */
  async processRepository({ eventType, excludedExtensions }: RepositoryOperation): Promise<void> {
    this.operationRunning = true;
    this.operationEvent = null;
    this.cdr.detectChanges();
    try {
      const response: any = await this.easyInstallerService.processRepository(eventType, this.repoCode, getContextPath(), getCSRFHeaders(), excludedExtensions);
      notifyResponse(response, this.repoCode);
      this.running.askAgain();
      await this.followOperation(response.eventId);
    } catch (error: any) {
      this.operationRunning = false;
      handleApiError(error, `RepoExt ${this.repoCode}`, 'Failed to perform action', this.repoCode);
      this.cdr.detectChanges();
    }
  }

  openEventDetails(eventId: string): void {
    document.dispatchEvent(new CustomEvent(AppEvent.EVENT_DETAILS_OPEN, { detail: { eventId } }));
  }

  /** Shows the state of the event and of the extensions until the event has ended. */
  private async followOperation(eventId: string): Promise<void> {
    this.operationRunning = true;
    let running = true;
    try {
      this.operationEvent = await this.easyEventService.getEvent(eventId, getContextPath(), getCSRFHeaders());
      running = this.operationEvent.status === 'RUNNING';
      this.operationFailures = 0;
      clearMessages(CONNECTION_MESSAGE);
    } catch (error: any) {
      this.operationFailures++;
      if (isConnectionError(error)) notifyConnectionLost();
      // The server can be busy, the next try shows the state
      this.logger.debug(`Failed to read event '${eventId}'`, error);
    }
    if (this.destroyed) return;
    if (running) {
      this.cdr.detectChanges();
      this.operationTimer = setTimeout(() => this.followOperation(eventId), Math.min(MAX_POLL_INTERVAL_MS, OPERATION_POLL_INTERVAL_MS * 2 ** Math.max(0, this.operationFailures - 1)));
    } else {
      this.operationRunning = false;
      await this.getExtensions();
    }
  }

  private updateOperations(extensions: Extension[]): void {
    const installed = extensions.some((ext) => ext.installed);
    this.extensionsKnown = extensions.length > 0;
    this.availableOperations = {
      [InstallerEventType.INSTALL_REPOSITORY]: extensions.some((ext) => ext.installationNeeded),
      [InstallerEventType.RELOAD_REPOSITORY]: installed,
      [InstallerEventType.UNINSTALL_REPOSITORY]: installed,
    };
  }

  /** A dialog has started an action for an extension. Each repository hears of it, and only its own reads the state again. */
  private async handleRefreshExtension(event: Event): Promise<void> {
    if ((event as CustomEvent).detail?.repoCode !== this.repoCode) return;
    await this.getExtensions();
    this.running.askAgain();
  }
}
