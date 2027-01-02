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

import { ChangeDetectorRef, Component, CUSTOM_ELEMENTS_SCHEMA, EventEmitter, Input, OnDestroy, OnInit, Output, ViewEncapsulation, inject } from '@angular/core';
import { Subscription, combineLatest } from 'rxjs';
import { AppEvent } from '../../constants';
import { TranslatePipe } from '../../i18n';
import { Extension, Repository } from '../../models';
import { AccessService, EasyExtensionService, ExtensionAction, ExtensionProcessService, ListState, PageAddressService, RunningEventsService } from '../../services';
import { ExtensionStoreService } from '../../stores';
import { getCSRFHeaders, getContextPath, handleApiError } from '../../utils';
import { ExtensionDetailsComponent } from '../extension-details/extension-details.component';
import { ExtensionListComponent } from '../extension-list/extension-list.component';

/** The extensions of all repositories, or of the one that the address names */
@Component({
  selector: 'app-extensions',
  standalone: true,
  imports: [ExtensionListComponent, ExtensionDetailsComponent, TranslatePipe],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  encapsulation: ViewEncapsulation.None,
  templateUrl: './extensions.component.html',
})
export class ExtensionsComponent implements OnInit, OnDestroy {
  repositories: Repository[] = [];
  /** By their codes. Without them if there is only one repository */
  repositoryNames: Record<string, string> = {};

  @Input({ alias: 'repositories' }) set knownRepositories(repositories: Repository[]) {
    this.repositories = repositories;
    this.repositoryNames = repositories.length > 1 ? Object.fromEntries(repositories.map(({ code, name }) => [code, name || code])) : {};
  }
  /** The repositories in which an action is running */
  @Input() busyRepositories: ReadonlySet<string> = new Set();
  /** The number of the repository that is being fetched, while all are checked for updates */
  @Input() checking = 0;

  @Output() readonly check = new EventEmitter<void>();

  protected readonly access = inject(AccessService);
  protected readonly address = inject(PageAddressService);
  private readonly extensionStore = inject(ExtensionStoreService);
  private readonly extensionService = inject(EasyExtensionService);
  private readonly process = inject(ExtensionProcessService);
  private readonly running = inject(RunningEventsService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly subscriptions = new Subscription();
  private readonly refreshHandler = this.handleRefreshExtension.bind(this);

  repository = '';
  state: ListState = { search: '', filter: '', sort: '' };
  /** Those of the chosen repository */
  extensions: Extension[] = [];
  chosen: Extension | null = null;
  hasExtensions = false;
  busy = false;

  ngOnInit(): void {
    this.subscriptions.add(
      combineLatest([this.extensionStore.extensions$, this.address.state$]).subscribe(([all, { repository, extension, search, filter, sort }]) => {
        this.repository = repository;
        this.state = { search, filter, sort };
        this.hasExtensions = all.length > 0;
        this.extensions = repository ? all.filter((ext) => ext.repoCode === repository) : all;
        this.chosen = all.find(({ id, repoCode }) => id === extension?.id && repoCode === extension.repository) ?? null;
        this.cdr.markForCheck();
      })
    );
    this.subscriptions.add(
      this.extensionStore.globalEventRunning$.subscribe((running) => {
        this.busy = running;
        this.cdr.markForCheck();
      })
    );
    document.addEventListener(AppEvent.EXTENSION_REFRESH, this.refreshHandler);
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    document.removeEventListener(AppEvent.EXTENSION_REFRESH, this.refreshHandler);
  }

  chooseRepository(event: Event): void {
    this.address.change({ repository: (event.target as HTMLSelectElement).value });
  }

  showAll(): void {
    this.address.change({ search: '', filter: '', repository: '' });
  }

  async performAction(repoCode: string | undefined, action: ExtensionAction): Promise<void> {
    if (!repoCode || this.busyNow) return;
    this.busyNow = true;
    this.busy = true;
    this.cdr.detectChanges();
    await this.process.perform(repoCode, action, () => this.refresh(repoCode));
    this.busyNow = false;
    this.busy = this.extensionStore.isAnyEventRunning;
    this.cdr.detectChanges();
  }

  /** A second click must not start the action again */
  private busyNow = false;

  private async refresh(repoCode: string): Promise<void> {
    try {
      const extensions = await this.extensionService.getExtensionsForRepository(repoCode, getContextPath(), getCSRFHeaders()) as Extension[];
      this.extensionStore.setExtensions(extensions, repoCode);
    } catch (error: any) {
      handleApiError(error, `Extensions ${repoCode}`, 'Failed to retrieve extensions', `refresh:${repoCode}`);
    }
    this.cdr.detectChanges();
  }

  /** A dialog has started an action for an extension */
  private async handleRefreshExtension(event: Event): Promise<void> {
    const repoCode = (event as CustomEvent).detail?.repoCode;
    if (!repoCode) return;
    await this.refresh(repoCode);
    this.running.askAgain();
  }
}
